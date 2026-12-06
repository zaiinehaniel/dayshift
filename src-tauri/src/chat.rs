//! A conversa do Claude Code em forma de chat. O agente continua no PTY; daqui só lemos o transcript (JSONL)
//! que ele grava enquanto trabalha, em `~/.claude/projects/<pasta>/<sessão>.jsonl`, um bloco por linha.

use serde::Serialize;
use serde_json::{json, Map, Value};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;

/// Texto mais longo que isso chega cortado na tela (saída de comando, arquivo escrito…).
const MAX_STR: usize = 6000;
/// Linhas de diff por edição.
const MAX_PATCH_LINES: usize = 400;

#[derive(Serialize)]
pub struct ChatChunk {
    path: String,
    offset: u64,
    /// O arquivo encolheu ou mudou: a tela deve recomeçar do zero.
    reset: bool,
    entries: Vec<Value>,
}

/// Onde o Claude Code guarda a sessão: a pasta do projeto com tudo que não é letra ou número trocado por `-`.
fn session_path(cwd: &str, session: &str) -> Option<PathBuf> {
    if session.is_empty() || !session.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let dir: String = crate::expand_home(cwd)
        .to_string_lossy()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let home = PathBuf::from(std::env::var("HOME").ok()?);
    Some(home.join(".claude/projects").join(dir).join(format!("{session}.jsonl")))
}

fn clip(v: Value) -> Value {
    match v {
        Value::String(s) if s.chars().count() > MAX_STR => {
            Value::String(s.chars().take(MAX_STR).collect::<String>() + "\n…")
        }
        Value::Array(a) => Value::Array(a.into_iter().map(clip).collect()),
        Value::Object(o) => {
            // Imagens viram só a marca: o base64 não serve para a tela.
            if o.get("type").and_then(Value::as_str) == Some("image") {
                return json!({ "type": "image" });
            }
            Value::Object(o.into_iter().map(|(k, v)| (k, clip(v))).collect::<Map<_, _>>())
        }
        v => v,
    }
}

fn clip_patch(p: &Value) -> Value {
    let mut left = MAX_PATCH_LINES;
    let mut hunks = Vec::new();
    for h in p.as_array().map(|a| a.as_slice()).unwrap_or_default() {
        if left == 0 {
            break;
        }
        let lines: Vec<Value> = h.get("lines").and_then(Value::as_array).map(|l| l.as_slice()).unwrap_or_default()
            .iter().take(left).cloned().map(clip).collect();
        left -= lines.len();
        hunks.push(json!({ "oldStart": h.get("oldStart"), "newStart": h.get("newStart"), "lines": lines }));
    }
    Value::Array(hunks)
}

/// Só o que a conversa mostra; o resto do transcript (pedidos à API, snapshots…) fica de fora.
fn slim(line: &str) -> Option<Value> {
    // Descarta sem ler o JSON as linhas que nunca aparecem na tela.
    if let Some(rest) = line.strip_prefix(r#"{"type":""#) {
        if !["user\"", "assistant\"", "system\""].iter().any(|k| rest.starts_with(k)) {
            return None;
        }
    }
    let v: Value = serde_json::from_str(line).ok()?;
    if v.get("isSidechain").and_then(Value::as_bool) == Some(true) {
        return None;
    }
    let kind = v.get("type")?.as_str()?;
    match kind {
        "user" | "assistant" => {
            let msg = v.get("message")?;
            let mut out = json!({
                "k": kind,
                "id": v.get("uuid"),
                "content": clip(msg.get("content")?.clone()),
            });
            if kind == "assistant" {
                out["mid"] = msg.get("id").cloned().unwrap_or(Value::Null);
            }
            for (from, to) in [("isMeta", "meta"), ("isCompactSummary", "compact")] {
                if v.get(from).and_then(Value::as_bool) == Some(true) {
                    out[to] = Value::Bool(true);
                }
            }
            if let Some(r) = v.get("toolUseResult").filter(|r| r.is_object()) {
                if let Some(p) = r.get("structuredPatch").filter(|p| p.is_array()) {
                    out["patch"] = clip_patch(p);
                }
                if r.get("type").and_then(Value::as_str) == Some("create") {
                    out["created"] = Value::Bool(true);
                }
            }
            Some(out)
        }
        "system" if v.get("subtype").and_then(Value::as_str) == Some("compact_boundary") => Some(json!({ "k": "compact" })),
        _ => None,
    }
}

/// Os comandos de barra que o Claude Code aceita nesta pasta (embutidos, skills, plugins e os seus), do mesmo
/// jeito que a extensão do VS Code pega: o pedido `initialize` do modo SDK, que não chama a API. Os ganchos
/// ficam desligados nessa consulta.
#[tauri::command]
pub async fn claude_commands(cwd: String) -> Result<Value, String> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::{Command, Stdio};
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let script = r#"exec claude -p --input-format stream-json --output-format stream-json --verbose --settings '{"disableAllHooks":true}'"#;
    let mut child = Command::new(shell)
        .args(["-lic", script])
        .current_dir(crate::expand_home(&cwd))
        .env("PATH", crate::login_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("sem stdin")?;
    let stdout = child.stdout.take().ok_or("sem stdout")?;
    let _ = writeln!(stdin, r#"{{"type":"control_request","request_id":"dayshift","request":{{"subtype":"initialize"}}}}"#);
    let _ = stdin.flush();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
            if v.get("type").and_then(Value::as_str) == Some("control_response") {
                let _ = tx.send(v);
                return;
            }
        }
    });
    let got = rx.recv_timeout(std::time::Duration::from_secs(30));
    drop(stdin);
    let _ = child.kill();
    let _ = child.wait();
    let v = got.map_err(|_| "o Claude Code não respondeu")?;
    let cmds = v.pointer("/response/response/commands").and_then(Value::as_array).ok_or("resposta sem comandos")?;
    Ok(Value::Array(
        cmds.iter()
            .map(|c| json!({ "name": c.get("name"), "description": c.get("description"), "argumentHint": c.get("argumentHint"), "aliases": c.get("aliases") }))
            .collect(),
    ))
}

/// O que entrou no transcript desde `offset`. Só linhas completas: a que ainda está sendo escrita fica
/// para a próxima leitura.
#[tauri::command]
pub async fn chat_read(cwd: String, path: Option<String>, session: Option<String>, offset: u64) -> Result<ChatChunk, String> {
    let file = match path.filter(|p| p.ends_with(".jsonl")) {
        Some(p) => crate::expand_home(&p),
        None => session.as_deref().and_then(|s| session_path(&cwd, s)).ok_or("sessão desconhecida")?,
    };
    let shown = file.to_string_lossy().into_owned();
    let Ok(mut f) = std::fs::File::open(&file) else {
        return Ok(ChatChunk { path: shown, offset: 0, reset: offset > 0, entries: vec![] });
    };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let (start, reset) = if len < offset { (0, true) } else { (offset, false) };
    if len == start {
        return Ok(ChatChunk { path: shown, offset: start, reset, entries: vec![] });
    }
    f.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity((len - start) as usize);
    f.take(len - start).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let done = buf.iter().rposition(|&b| b == b'\n').map_or(0, |i| i + 1);
    let entries = String::from_utf8_lossy(&buf[..done]).lines().filter_map(slim).collect();
    Ok(ChatChunk { path: shown, offset: start + done as u64, reset, entries })
}
