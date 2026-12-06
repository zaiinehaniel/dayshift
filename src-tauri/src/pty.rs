//! O terminal de cada tarefa: um shell de login num PTY próprio, no worktree dela. O Claude Code roda
//! à parte, como chat (veja chat.rs).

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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnArgs {
    id: String,
    cwd: String,
    agent: String,
    cols: u16,
    rows: u16,
}

/// As opções do Claude Code para um modo de permissão. Só valores fixos daqui entram no comando.
pub(crate) fn perm_flags(perm: Option<&str>) -> &'static str {
    match perm.unwrap_or("") {
        "manual" => " --permission-mode manual",
        "acceptEdits" => " --permission-mode acceptEdits",
        "auto" => " --permission-mode auto",
        "plan" => " --permission-mode plan",
        "bypassPermissions" => " --permission-mode bypassPermissions",
        _ => "",
    }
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
    if args.agent != "shell" {
        return Err(format!("o terminal só abre o shell, não {}", args.agent));
    }
    let script = "exec \"$SHELL\" -l";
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
pub fn pty_kill(ptys: State<'_, Ptys>, chats: State<'_, crate::chat::Chats>, id: String) -> Result<(), String> {
    if chats.kill(&id) {
        return Ok(());
    }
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
    app.state::<crate::chat::Chats>().kill_all();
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
        let mut v: Vec<(String, u32)> = map.iter().filter_map(|(id, s)| s.pid.map(|p| (id.clone(), p))).collect();
        v.extend(app.state::<crate::chat::Chats>().pids());
        v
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
