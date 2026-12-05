//! Terminais reais: cada tarefa roda o agente (Claude Code, Codex…) num PTY próprio, no worktree dela.

use crate::hooks::HookServer;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::Command;
use std::sync::{Arc, Mutex};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    pid: Option<u32>,
}

/// Saída de cada terminal. Fica guardada no lado nativo, então só a tarefa aberta precisa de um terminal
/// desenhado na tela: as outras são redesenhadas a partir daqui quando você volta para elas.
#[derive(Default)]
struct Out {
    buf: Vec<u8>,
    chan: Option<Channel<InvokeResponseBody>>,
}

const KEEP: usize = 2 << 20;

#[derive(Default)]
pub struct Ptys {
    sessions: Mutex<HashMap<String, Session>>,
    out: Arc<Mutex<HashMap<String, Out>>>,
}

impl Out {
    fn push(&mut self, bytes: &[u8]) {
        self.buf.extend_from_slice(bytes);
        if self.buf.len() > KEEP {
            // Corta a metade mais antiga numa quebra de linha, para não começar no meio de uma sequência.
            let from = self.buf.len() - KEEP / 2;
            let cut = self.buf[from..].iter().position(|&b| b == b'\n').map_or(from, |i| from + i + 1);
            self.buf.drain(..cut);
        }
    }
}

/// O texto de um aviso OSC 9 (`ESC ] 9 ; texto BEL`), que o Codex manda quando quer aprovação.
fn osc9(bytes: &[u8]) -> Option<String> {
    let start = bytes.windows(4).position(|w| w == b"\x1b]9;")? + 4;
    let rest = &bytes[start..];
    let end = rest.iter().position(|&b| b == 7 || b == 0x1b).unwrap_or(rest.len());
    Some(String::from_utf8_lossy(&rest[..end]).into_owned())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnArgs {
    id: String,
    cwd: String,
    agent: String,
    prompt: Option<String>,
    /// Id da sessão do agente para retomar, ou "last" para a mais recente deste worktree.
    resume: Option<String>,
    /// Modo de permissão: manual, acceptEdits, auto, plan ou bypassPermissions; vazio usa o do agente.
    perm: Option<String>,
    cols: u16,
    rows: u16,
}

/// As opções de cada agente para um modo de permissão. Só valores fixos daqui entram no comando.
fn perm_flags(agent: &str, perm: Option<&str>) -> &'static str {
    match (agent, perm.unwrap_or("")) {
        ("claude", "manual") => " --permission-mode manual",
        ("claude", "acceptEdits") => " --permission-mode acceptEdits",
        ("claude", "auto") => " --permission-mode auto",
        ("claude", "plan") => " --permission-mode plan",
        ("claude", "bypassPermissions") => " --permission-mode bypassPermissions",
        ("codex", "manual") => " -s read-only -a on-request",
        ("codex", "acceptEdits") => " -s workspace-write -a on-request",
        ("codex", "auto") => " --approve-for-me",
        ("codex", "plan") => " -s read-only -a never",
        ("codex", "bypassPermissions") => " --dangerously-bypass-approvals-and-sandbox",
        ("gemini", "acceptEdits" | "auto") => " --approval-mode auto_edit",
        ("gemini", "bypassPermissions") => " --approval-mode yolo",
        _ => "",
    }
}

/// O que o shell de login roda. Os valores vêm por variável de ambiente, então nada precisa de escape.
fn agent_script(agent: &str, has_prompt: bool, resume: Option<&str>, perm: Option<&str>) -> Result<String, String> {
    let prompt = if has_prompt { " \"$DAYSHIFT_PROMPT\"" } else { "" };
    let flags = perm_flags(agent, perm);
    Ok(match agent {
        "claude" => {
            let base = format!("exec claude --settings \"$DAYSHIFT_SETTINGS\"{flags}");
            match resume {
                Some("last") => format!("{base} --continue"),
                Some(_) => format!("{base} --resume \"$DAYSHIFT_SESSION\""),
                None => format!("{base}{prompt}"),
            }
        }
        "codex" => {
            let base = "exec codex -c \"notify=$DAYSHIFT_NOTIFY\" -c tui.notifications=true";
            match resume {
                Some("last") => format!("{base} resume --last{flags}"),
                Some(_) => format!("{base} resume{flags} \"$DAYSHIFT_SESSION\""),
                None => format!("{base}{flags}{prompt}"),
            }
        }
        "gemini" => format!("exec gemini{flags}{}", if has_prompt { " -i \"$DAYSHIFT_PROMPT\"" } else { "" }),
        "shell" => "exec \"$SHELL\" -l".to_string(),
        "opencode" => format!("exec opencode{}", if has_prompt { " --prompt \"$DAYSHIFT_PROMPT\"" } else { "" }),
        other => return Err(format!("agente desconhecido: {other}")),
    })
}

#[tauri::command]
pub fn pty_spawn(
    app: AppHandle,
    ptys: State<'_, Ptys>,
    hooks: State<'_, HookServer>,
    args: SpawnArgs,
) -> Result<u32, String> {
    if ptys.sessions.lock().unwrap().contains_key(&args.id) {
        return Err("esta tarefa já está rodando".into());
    }
    let prompt = args.prompt.clone().filter(|p| !p.trim().is_empty());
    let script = agent_script(&args.agent, prompt.is_some(), args.resume.as_deref(), args.perm.as_deref())?;
    let pair = native_pty_system()
        .openpty(PtySize { rows: args.rows.max(5), cols: args.cols.max(20), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())?;

    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut cmd = CommandBuilder::new(&shell);
    cmd.args(["-lic", &script]);
    cmd.cwd(crate::expand_home(&args.cwd));
    cmd.env("PATH", crate::login_path());
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("TERM_PROGRAM", "Dayshift");
    if std::env::var("LANG").is_err() {
        cmd.env("LANG", "pt_BR.UTF-8");
    }
    cmd.env("DAYSHIFT_TASK", &args.id);
    cmd.env("DAYSHIFT_PORT", hooks.port.to_string());
    cmd.env("DAYSHIFT_TOKEN", &hooks.token);
    cmd.env("DAYSHIFT_SETTINGS", hooks.settings.to_string_lossy().as_ref());
    cmd.env("DAYSHIFT_NOTIFY", hooks.codex_notify(&args.id));
    if let Some(p) = &prompt {
        cmd.env("DAYSHIFT_PROMPT", p);
    }
    if let Some(r) = args.resume.as_deref().filter(|r| *r != "last") {
        cmd.env("DAYSHIFT_SESSION", r);
    }

    let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave);
    let pid = child.process_id();
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    ptys.sessions.lock().unwrap().insert(args.id.clone(), Session { master: pair.master, writer, child, pid });
    // Uma sessão nova começa do zero; quem estiver olhando continua recebendo.
    ptys.out.lock().unwrap().entry(args.id.clone()).or_default().buf.clear();

    let id = args.id.clone();
    let outs = ptys.out.clone();
    std::thread::spawn(move || {
        let mut buf = vec![0u8; 64 * 1024];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let chunk = &buf[..n];
                    if let Some(text) = osc9(chunk) {
                        let _ = app.emit("pty-osc", serde_json::json!({ "id": id, "text": text }));
                    }
                    let mut map = outs.lock().unwrap();
                    let out = map.entry(id.clone()).or_default();
                    out.push(chunk);
                    if let Some(c) = &out.chan {
                        if c.send(InvokeResponseBody::Raw(chunk.to_vec())).is_err() {
                            out.chan = None;
                        }
                    }
                }
            }
        }
        let session = app.state::<Ptys>().sessions.lock().unwrap().remove(&id);
        let code = session.and_then(|mut s| s.child.wait().ok()).map(|st| st.exit_code());
        let _ = app.emit("pty-exit", serde_json::json!({ "id": id, "code": code }));
    });
    Ok(pid.unwrap_or(0))
}

/// Liga um terminal da tela à saída: primeiro o que já saiu, depois o que vier.
#[tauri::command]
pub fn pty_attach(ptys: State<'_, Ptys>, id: String, on_data: Channel<InvokeResponseBody>) -> Result<bool, String> {
    let mut map = ptys.out.lock().unwrap();
    let out = map.entry(id.clone()).or_default();
    if !out.buf.is_empty() {
        on_data.send(InvokeResponseBody::Raw(out.buf.clone())).map_err(|e| e.to_string())?;
    }
    out.chan = Some(on_data);
    Ok(ptys.sessions.lock().unwrap().contains_key(&id))
}

#[tauri::command]
pub fn pty_detach(ptys: State<'_, Ptys>, id: String) {
    if let Some(out) = ptys.out.lock().unwrap().get_mut(&id) {
        out.chan = None;
    }
}

/// Esquece a saída guardada de uma tarefa removida.
#[tauri::command]
pub fn pty_forget(ptys: State<'_, Ptys>, id: String) {
    ptys.out.lock().unwrap().remove(&id);
}

#[tauri::command]
pub fn pty_write(ptys: State<'_, Ptys>, id: String, data: String) -> Result<(), String> {
    let mut map = ptys.sessions.lock().unwrap();
    let s = map.get_mut(&id).ok_or("a tarefa não está rodando")?;
    s.writer.write_all(data.as_bytes()).and_then(|_| s.writer.flush()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pty_resize(ptys: State<'_, Ptys>, id: String, cols: u16, rows: u16) -> Result<(), String> {
    let map = ptys.sessions.lock().unwrap();
    let s = map.get(&id).ok_or("a tarefa não está rodando")?;
    s.master
        .resize(PtySize { rows: rows.max(5), cols: cols.max(20), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())
}

/// Encerra o agente e tudo o que ele abriu (o grupo de processos inteiro).
#[tauri::command]
pub fn pty_kill(ptys: State<'_, Ptys>, id: String) -> Result<(), String> {
    let mut map = ptys.sessions.lock().unwrap();
    if let Some(s) = map.get_mut(&id) {
        if let Some(pid) = s.pid {
            let _ = Command::new("kill").args(["-HUP", &format!("-{pid}")]).status();
        }
        let _ = s.child.kill();
    }
    Ok(())
}

pub fn kill_all(app: &AppHandle) {
    let state = app.state::<Ptys>();
    let mut map = state.sessions.lock().unwrap();
    for s in map.values_mut() {
        if let Some(pid) = s.pid {
            let _ = Command::new("kill").args(["-HUP", &format!("-{pid}")]).status();
        }
        let _ = s.child.kill();
    }
}

#[derive(Serialize)]
pub struct TaskStats {
    mem: u64,
    ports: Vec<u16>,
}

/// Memória (MB) e portas abertas por cada tarefa, somando o agente e tudo o que ele iniciou.
#[tauri::command]
pub async fn pty_stats(app: AppHandle) -> HashMap<String, TaskStats> {
    let roots: Vec<(String, u32)> = {
        let state = app.state::<Ptys>();
        let map = state.sessions.lock().unwrap();
        map.iter().filter_map(|(id, s)| s.pid.map(|p| (id.clone(), p))).collect()
    };
    let mut out = HashMap::new();
    if roots.is_empty() {
        return out;
    }
    let ps = Command::new("ps").args(["-A", "-o", "pid=,ppid=,rss="]).output().ok();
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    let mut rss: HashMap<u32, u64> = HashMap::new();
    if let Some(o) = ps {
        for line in String::from_utf8_lossy(&o.stdout).lines() {
            let v: Vec<u64> = line.split_whitespace().filter_map(|x| x.parse().ok()).collect();
            if let [pid, ppid, kb] = v[..] {
                children.entry(ppid as u32).or_default().push(pid as u32);
                rss.insert(pid as u32, kb);
            }
        }
    }
    let mut listen: HashMap<u32, Vec<u16>> = HashMap::new();
    if let Ok(o) = Command::new("lsof").args(["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]).output() {
        let mut pid = 0;
        for line in String::from_utf8_lossy(&o.stdout).lines() {
            if let Some(p) = line.strip_prefix('p') {
                pid = p.parse().unwrap_or(0);
            } else if let Some(n) = line.strip_prefix('n') {
                if let Some(port) = n.rsplit(':').next().and_then(|p| p.parse().ok()) {
                    listen.entry(pid).or_default().push(port);
                }
            }
        }
    }
    for (id, root) in roots {
        let (mut kb, mut ports, mut stack) = (0, Vec::new(), vec![root]);
        while let Some(p) = stack.pop() {
            kb += rss.get(&p).copied().unwrap_or(0);
            ports.extend(listen.get(&p).cloned().unwrap_or_default());
            stack.extend(children.get(&p).cloned().unwrap_or_default());
        }
        ports.sort_unstable();
        ports.dedup();
        out.insert(id, TaskStats { mem: kb / 1024, ports });
    }
    out
}
