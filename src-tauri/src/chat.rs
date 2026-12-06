//! Claude Code sem o TUI: roda em modo stream-json e o Dayshift desenha a conversa como chat.
//! Cada linha da saída vira um evento `chat`; os pedidos de permissão chegam como `control_request`
//! e a interface responde pelo stdin. Quando o processo sai, o evento é o mesmo `pty-exit` dos terminais.

use crate::hooks::HookServer;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::process::CommandExt;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

pub struct ChatSession {
    stdin: ChildStdin,
    child: Child,
}

#[derive(Default)]
pub struct Chats {
    sessions: Mutex<HashMap<String, ChatSession>>,
}

impl Chats {
    /// Encerra o Claude Code e tudo o que ele abriu. Diz se havia uma sessão com esse id.
    pub fn kill(&self, id: &str) -> bool {
        let mut map = self.sessions.lock().unwrap();
        let Some(s) = map.get_mut(id) else { return false };
        kill_group(s);
        true
    }
    pub fn kill_all(&self) {
        for s in self.sessions.lock().unwrap().values_mut() {
            kill_group(s);
        }
    }
    pub fn pids(&self) -> Vec<(String, u32)> {
        self.sessions.lock().unwrap().iter().map(|(id, s)| (id.clone(), s.child.id())).collect()
    }
}

fn kill_group(s: &mut ChatSession) {
    let _ = Command::new("kill").args(["-HUP", &format!("-{}", s.child.id())]).status();
    let _ = s.child.kill();
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatArgs {
    id: String,
    cwd: String,
    prompt: Option<String>,
    /// Id da sessão para retomar, ou "last" para a mais recente deste worktree.
    resume: Option<String>,
    perm: Option<String>,
    /// Modelo escolhido na tarefa (alias como "sonnet" ou id completo); vazio usa o padrão.
    model: Option<String>,
    /// Retoma a sessão só até esta mensagem (voltar no tempo), numa cópia nova da conversa.
    resume_at: Option<String>,
    /// Esforço da sessão (low, medium, high, xhigh, max); vazio usa o das configurações.
    effort: Option<String>,
}

fn user_line(text: &str) -> String {
    serde_json::json!({ "type": "user", "message": { "role": "user", "content": [{ "type": "text", "text": text }] } }).to_string()
}

#[tauri::command]
pub fn chat_spawn(app: AppHandle, chats: State<'_, Chats>, hooks: State<'_, HookServer>, args: ChatArgs) -> Result<u32, String> {
    if chats.sessions.lock().unwrap().contains_key(&args.id) {
        return Err("esta tarefa já está rodando".into());
    }
    let flags = crate::pty::perm_flags(args.perm.as_deref());
    let resume = match args.resume.as_deref() {
        Some("last") => " --continue",
        Some(_) => " --resume \"$DAYSHIFT_SESSION\"",
        None => "",
    };
    let resume_at = args.resume_at.as_deref().filter(|r| !r.is_empty() && args.resume.as_deref().is_some_and(|x| x != "last"));
    let resume = if resume_at.is_some() { format!("{resume} --resume-session-at \"$DAYSHIFT_RESUME_AT\" --fork-session") } else { resume.to_string() };
    let model = args.model.as_deref().filter(|m| !m.is_empty() && *m != "default");
    let model_flag = if model.is_some() { " --model \"$DAYSHIFT_MODEL\"" } else { "" };
    let effort = args.effort.as_deref().filter(|e| ["low", "medium", "high", "xhigh", "max"].contains(e));
    let effort_flag = if effort.is_some() { " --effort \"$DAYSHIFT_EFFORT\"" } else { "" };
    // Os valores vêm por variável de ambiente, então nada precisa de escape.
    let script = format!(
        "exec claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages \
         --replay-user-messages --permission-prompt-tool stdio --chrome --settings \"$DAYSHIFT_SETTINGS\"{flags}{model_flag}{effort_flag}{resume}"
    );
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut cmd = Command::new(&shell);
    cmd.args(["-lc", &script])
        .current_dir(crate::expand_home(&args.cwd))
        .env("PATH", crate::login_path())
        .env("DAYSHIFT_TASK", &args.id)
        .env("DAYSHIFT_PORT", hooks.port.to_string())
        .env("DAYSHIFT_TOKEN", &hooks.token)
        .env("DAYSHIFT_SETTINGS", hooks.settings.to_string_lossy().as_ref())
        // Ponto de restauração dos arquivos a cada mensagem, para o "voltar para aqui".
        .env("CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    if std::env::var("LANG").is_err() {
        cmd.env("LANG", "pt_BR.UTF-8");
    }
    if let Some(r) = args.resume.as_deref().filter(|r| *r != "last") {
        cmd.env("DAYSHIFT_SESSION", r);
    }
    if let Some(r) = resume_at {
        cmd.env("DAYSHIFT_RESUME_AT", r);
    }
    if let Some(m) = model {
        cmd.env("DAYSHIFT_MODEL", m);
    }
    if let Some(e) = effort {
        cmd.env("DAYSHIFT_EFFORT", e);
    }
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let pid = child.id();
    let mut stdin = child.stdin.take().ok_or("sem stdin")?;
    let stdout = child.stdout.take().ok_or("sem stdout")?;
    let stderr = child.stderr.take().ok_or("sem stderr")?;
    // Pede a lista de comandos, modelos e a conta; a resposta volta como control_response "init".
    let init = serde_json::json!({ "type": "control_request", "request_id": "init", "request": { "subtype": "initialize" } });
    writeln!(stdin, "{init}").map_err(|e| e.to_string())?;
    if let Some(p) = args.prompt.as_deref().filter(|p| !p.trim().is_empty()) {
        writeln!(stdin, "{}", user_line(p)).map_err(|e| e.to_string())?;
    }
    chats.sessions.lock().unwrap().insert(args.id.clone(), ChatSession { stdin, child });

    let (id, app2) = (args.id.clone(), app.clone());
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if !line.trim().is_empty() {
                let line = serde_json::json!({ "type": "stderr", "text": line }).to_string();
                let _ = app2.emit("chat", serde_json::json!({ "id": id, "line": line }));
            }
        }
    });
    let id = args.id;
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if !line.trim().is_empty() {
                let _ = app.emit("chat", serde_json::json!({ "id": id, "line": line }));
            }
        }
        let session = app.state::<Chats>().sessions.lock().unwrap().remove(&id);
        let code = session.and_then(|mut s| s.child.wait().ok()).and_then(|st| st.code());
        let _ = app.emit("pty-exit", serde_json::json!({ "id": id, "code": code }));
    });
    Ok(pid)
}

/// Uma linha JSON para o stdin do Claude Code: mensagem, resposta de permissão ou interrupção.
#[tauri::command]
pub fn chat_send(chats: State<'_, Chats>, id: String, line: String) -> Result<(), String> {
    let mut map = chats.sessions.lock().unwrap();
    let s = map.get_mut(&id).ok_or("a tarefa não está rodando")?;
    writeln!(s.stdin, "{line}").and_then(|_| s.stdin.flush()).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
pub struct History {
    lines: Vec<String>,
    more: bool,
}

/// A conversa já gravada de uma sessão (as linhas de usuário e do assistente), para redesenhar o chat
/// depois de reabrir o app. Com `limit`, só as últimas linhas, a partir de um pedido seu.
#[tauri::command]
pub async fn chat_history(session: String, limit: Option<usize>) -> Result<History, String> {
    if session.is_empty() || !session.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("sessão inválida".into());
    }
    let root = std::env::var("CLAUDE_CONFIG_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| crate::expand_home("~/.claude"))
        .join("projects");
    let file = std::fs::read_dir(&root)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|d| d.path().join(format!("{session}.jsonl")))
        .find(|p| p.is_file())
        .ok_or("conversa não encontrada")?;
    let text = std::fs::read_to_string(file).map_err(|e| e.to_string())?;
    let limit = limit.unwrap_or(3000).min(3000);
    // De trás para frente, e só decodifica as linhas que vão voltar: em sessões grandes
    // o arquivo tem milhares de linhas que nunca chegam à tela.
    let mut out: Vec<String> = Vec::new();
    let mut more = false;
    for l in text.lines().rev() {
        if !(l.contains("\"type\":\"user\"") || l.contains("\"type\":\"assistant\"")) {
            continue;
        }
        let Ok(v) = serde_json::from_str::<serde_json::Value>(l) else { continue };
        let ty = v.get("type").and_then(|x| x.as_str()).unwrap_or("");
        let side = v.get("isSidechain").and_then(|x| x.as_bool()).unwrap_or(false);
        if !(ty == "user" || ty == "assistant") || side {
            continue;
        }
        if out.len() >= limit {
            more = true;
            break;
        }
        out.push(l.to_string());
    }
    // Começa num pedido seu, para não abrir com um resultado de ferramenta sem a chamada.
    if more {
        while let Some(l) = out.last() {
            if l.contains("\"type\":\"user\"") && !l.contains("\"tool_result\"") {
                break;
            }
            out.pop();
        }
    }
    out.reverse();
    Ok(History { lines: out, more })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatImage {
    media_type: &'static str,
    data: String,
}

/// Uma imagem do disco (arrastada para o chat) em base64, para ir como anexo na mensagem.
#[tauri::command]
pub async fn chat_image(path: String) -> Result<ChatImage, String> {
    use base64::Engine;
    let p = crate::expand_home(&path);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let media_type = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return Err("não é uma imagem".into()),
    };
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > 10 * 1024 * 1024 {
        return Err("imagem maior que 10 MB".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(ChatImage { media_type, data: base64::engine::general_purpose::STANDARD.encode(bytes) })
}

#[derive(serde::Serialize)]
pub struct ChatSessionInfo {
    id: String,
    title: String,
    modified: u64,
}

/// As conversas do Claude Code feitas nesta pasta, da mais recente para a mais antiga.
#[tauri::command]
pub async fn chat_sessions(cwd: String) -> Result<Vec<ChatSessionInfo>, String> {
    let cwd = crate::expand_home(&cwd).to_string_lossy().into_owned();
    let enc: String = cwd.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let dir = std::env::var("CLAUDE_CONFIG_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| crate::expand_home("~/.claude"))
        .join("projects")
        .join(enc);
    let Ok(entries) = std::fs::read_dir(&dir) else { return Ok(vec![]) };
    let mut out = Vec::new();
    for e in entries.flatten() {
        let path = e.path();
        if path.extension().and_then(|x| x.to_str()) != Some("jsonl") {
            continue;
        }
        let id = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        let modified = e
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_millis() as u64);
        let Ok(f) = std::fs::File::open(&path) else { continue };
        let mut title = String::new();
        for line in BufReader::new(f).lines().map_while(Result::ok).take(400) {
            if !line.contains("\"type\":\"user\"") {
                continue;
            }
            let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
            if v.get("isMeta").and_then(|x| x.as_bool()).unwrap_or(false) || v.get("isSidechain").and_then(|x| x.as_bool()).unwrap_or(false) {
                continue;
            }
            let c = &v["message"]["content"];
            let text = c.as_str().map(str::to_string).or_else(|| {
                c.as_array()?.iter().find_map(|b| (b["type"] == "text").then(|| b["text"].as_str().unwrap_or("").to_string()))
            });
            if let Some(t) = text.filter(|t| !t.trim().is_empty() && !t.trim_start().starts_with('<') && !t.starts_with("Base directory")) {
                title = t.trim().lines().next().unwrap_or("").chars().take(90).collect();
                break;
            }
        }
        if !title.is_empty() {
            out.push(ChatSessionInfo { id, title, modified });
        }
    }
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    out.truncate(40);
    Ok(out)
}

/// Comandos, skills e modelos desta pasta, sem abrir conversa: o Claude Code responde ao
/// `initialize` sem chamar o modelo, e o processo é encerrado logo depois.
#[tauri::command]
pub async fn chat_meta(cwd: String) -> Result<serde_json::Value, String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut child = Command::new(&shell)
        .args(["-lc", "exec claude -p --input-format stream-json --output-format stream-json --verbose"])
        .current_dir(crate::expand_home(&cwd))
        .env("PATH", crate::login_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("sem stdin")?;
    let stdout = child.stdout.take().ok_or("sem stdout")?;
    let init = serde_json::json!({ "type": "control_request", "request_id": "init", "request": { "subtype": "initialize" } });
    writeln!(stdin, "{init}").map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
            if v["type"] == "control_response" && v["response"]["request_id"] == "init" {
                let _ = tx.send(v["response"]["response"].clone());
                return;
            }
        }
    });
    let out = rx.recv_timeout(std::time::Duration::from_secs(30));
    drop(stdin);
    let _ = Command::new("kill").args(["-TERM", &format!("-{}", child.id())]).status();
    let _ = child.kill();
    let _ = child.wait();
    out.map_err(|_| "o Claude Code não respondeu".to_string())
}

/// O texto do `/usage` do Claude Code (uso da sessão de 5 h e da semana). É um comando local:
/// não chama o modelo nem gasta do limite.
#[tauri::command]
pub async fn chat_usage() -> Result<String, String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut child = Command::new(&shell)
        .args(["-lc", "exec claude -p --input-format stream-json --output-format stream-json --verbose"])
        .current_dir(std::env::var("HOME").unwrap_or_else(|_| "/".into()))
        .env("PATH", crate::login_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("sem stdin")?;
    let stdout = child.stdout.take().ok_or("sem stdout")?;
    writeln!(stdin, "{}", user_line("/usage")).map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
            if v["type"] == "result" {
                let _ = tx.send(v["result"].as_str().unwrap_or("").to_string());
                return;
            }
        }
    });
    let out = rx.recv_timeout(std::time::Duration::from_secs(40));
    drop(stdin);
    let _ = Command::new("kill").args(["-TERM", &format!("-{}", child.id())]).status();
    let _ = child.kill();
    let _ = child.wait();
    out.map_err(|_| "o Claude Code não respondeu".to_string())
}
