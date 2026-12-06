//! Como o Dayshift sabe o estado de cada agente: um servidor HTTP local só para os ganchos.
//! O Claude Code chama os ganchos (via --settings, sem mexer na configuração do usuário). A permissão
//! não passa por aqui: no chat ela chega pelo próprio stream-json.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager};

pub struct HookServer {
    pub port: u16,
    pub token: String,
    /// O arquivo de --settings com os ganchos do Dayshift.
    pub settings: PathBuf,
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
    let settings = dir.join("claude-hooks-chat.json");
    let cmd = r#"curl -s -m 2 -X POST --data-binary @- "http://127.0.0.1:${DAYSHIFT_PORT}/hook/${DAYSHIFT_TASK}?t=${DAYSHIFT_TOKEN}&src=claude" >/dev/null 2>&1 || true"#;
    let hook = serde_json::json!([{ "hooks": [{ "type": "command", "command": cmd, "timeout": 5 }] }]);
    let tool = serde_json::json!([{ "matcher": "*", "hooks": [{ "type": "command", "command": cmd, "timeout": 5 }] }]);
    let json = serde_json::json!({ "hooks": {
        "SessionStart": hook, "UserPromptSubmit": hook, "Notification": hook, "Stop": hook,
        "PreToolUse": tool, "PostToolUse": tool
    }});
    let _ = std::fs::write(&settings, serde_json::to_vec_pretty(&json).unwrap_or_default());

    let app = app.clone();
    let tok = token.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            let tok = tok.clone();
            std::thread::spawn(move || handle(stream, &app, &tok));
        }
    });
    HookServer { port, token, settings }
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

fn handle(stream: TcpStream, app: &AppHandle, token: &str) {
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
    reply(&stream, "");
    let _ = app.emit("agent-hook", serde_json::json!({ "task": task, "src": param("src"), "payload": payload }));
}
