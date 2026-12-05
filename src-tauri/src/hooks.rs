//! Como o Dayshift sabe o estado de cada agente: um servidor HTTP local só para os ganchos.
//! O Claude Code chama os ganchos (via --settings, sem mexer na configuração do usuário);
//! o Codex chama o `notify` ao terminar cada vez.
//! O pedido de permissão do Claude Code (PermissionRequest) fica esperando aqui até você responder na
//! interface; se ninguém responder, a resposta vai vazia e o Claude Code mostra o pedido no terminal.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

type Pending = Arc<Mutex<HashMap<String, Sender<String>>>>;

/// Quanto um pedido de permissão espera pela interface antes de voltar para o terminal.
const WAIT: u64 = 3600;

pub struct HookServer {
    pub port: u16,
    pub token: String,
    pub settings: PathBuf,
    pending: Pending,
}

/// A resposta da interface a um pedido de permissão: o JSON que o gancho devolve ao Claude Code,
/// ou vazio para deixar o pedido aparecer no terminal.
#[tauri::command]
pub fn hook_answer(server: State<'_, HookServer>, req: String, body: String) -> bool {
    match server.pending.lock().unwrap().remove(&req) {
        Some(tx) => tx.send(body).is_ok(),
        None => false,
    }
}

impl HookServer {
    fn url(&self, task: &str, src: &str) -> String {
        format!("http://127.0.0.1:{}/hook/{task}?t={}&src={src}", self.port, self.token)
    }
    /// Valor TOML do `notify` do Codex: ele acrescenta o JSON do evento como último argumento.
    pub fn codex_notify(&self, task: &str) -> String {
        format!(r#"["curl","-s","-m","2","-X","POST","{}","--data-binary"]"#, self.url(task, "codex"))
    }
}

fn random_token() -> String {
    let mut b = [0u8; 16];
    if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
        let _ = f.read_exact(&mut b);
    }
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn start(app: &AppHandle) -> HookServer {
    let listener = TcpListener::bind("127.0.0.1:0").expect("porta local para os ganchos");
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
    let token = random_token();
    let dir = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir());
    let _ = std::fs::create_dir_all(&dir);
    let settings = dir.join("claude-hooks.json");
    let cmd = r#"curl -s -m 2 -X POST --data-binary @- "http://127.0.0.1:${DAYSHIFT_PORT}/hook/${DAYSHIFT_TASK}?t=${DAYSHIFT_TOKEN}&src=claude" >/dev/null 2>&1 || true"#;
    let hook = serde_json::json!([{ "hooks": [{ "type": "command", "command": cmd, "timeout": 5 }] }]);
    let tool = serde_json::json!([{ "matcher": "*", "hooks": [{ "type": "command", "command": cmd, "timeout": 5 }] }]);
    let ask = format!(
        r#"curl -s -m {} -X POST --data-binary @- "http://127.0.0.1:${{DAYSHIFT_PORT}}/hook/${{DAYSHIFT_TASK}}?t=${{DAYSHIFT_TOKEN}}&src=claude&wait=1" 2>/dev/null || true"#,
        WAIT + 5
    );
    let permission = serde_json::json!([{ "matcher": "*", "hooks": [{ "type": "command", "command": ask, "timeout": WAIT + 10 }] }]);
    let json = serde_json::json!({ "hooks": {
        "SessionStart": hook, "UserPromptSubmit": hook, "Notification": hook, "Stop": hook,
        "PreToolUse": tool, "PostToolUse": tool, "PermissionRequest": permission
    }});
    let _ = std::fs::write(&settings, serde_json::to_vec_pretty(&json).unwrap_or_default());

    let app = app.clone();
    let tok = token.clone();
    let pending: Pending = Arc::default();
    let waiting = pending.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            let tok = tok.clone();
            let waiting = waiting.clone();
            std::thread::spawn(move || handle(stream, &app, &tok, &waiting));
        }
    });
    HookServer { port, token, settings, pending }
}

fn reply(stream: &TcpStream, body: &str) {
    let mut out = stream;
    let head = if body.is_empty() {
        "HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
    } else {
        format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len())
    };
    let _ = out.write_all(head.as_bytes()).and_then(|_| out.write_all(body.as_bytes()));
}

fn handle(stream: TcpStream, app: &AppHandle, token: &str, pending: &Pending) {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(3)));
    let mut reader = BufReader::new(&stream);
    let mut first = String::new();
    if reader.read_line(&mut first).is_err() {
        return;
    }
    let mut len = 0usize;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("content-length") {
                len = v.trim().parse().unwrap_or(0);
            }
        }
    }
    let mut body = vec![0u8; len.min(1 << 20)];
    let _ = reader.read_exact(&mut body);

    // POST /hook/<tarefa>?t=<token>&src=<agente> HTTP/1.1
    let Some(target) = first.split_whitespace().nth(1) else { return };
    let Some(rest) = target.strip_prefix("/hook/") else { return };
    let (task, query) = rest.split_once('?').unwrap_or((rest, ""));
    let param = |k: &str| query.split('&').find_map(|kv| kv.strip_prefix(&format!("{k}="))).unwrap_or("");
    if param("t") != token {
        return reply(&stream, "");
    }
    let payload: serde_json::Value = serde_json::from_slice(&body)
        .unwrap_or_else(|_| serde_json::Value::String(String::from_utf8_lossy(&body).into_owned()));
    if param("wait") != "1" {
        reply(&stream, "");
        let _ = app.emit("agent-hook", serde_json::json!({ "task": task, "src": param("src"), "payload": payload }));
        return;
    }
    // Pedido de permissão: segura a conexão até a interface responder.
    let req = crate::hooks::random_token();
    let (tx, rx) = channel();
    pending.lock().unwrap().insert(req.clone(), tx);
    let _ = app.emit("agent-hook", serde_json::json!({ "task": task, "src": param("src"), "payload": payload, "req": req }));
    let answer = rx.recv_timeout(Duration::from_secs(WAIT)).unwrap_or_default();
    if pending.lock().unwrap().remove(&req).is_some() {
        let _ = app.emit("hook-expired", serde_json::json!({ "req": req }));
    }
    reply(&stream, &answer);
}
