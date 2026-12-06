mod browser;
mod chat;
mod git;
mod hooks;
mod mac;
mod pty;

use base64::Engine;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectInfo {
    name: String,
    path: String,
    /// Logo encontrada na pasta, já como data URL.
    logo: Option<String>,
    /// Caminho da logo relativo à pasta do projeto.
    logo_src: Option<String>,
}

const SKIP_DIRS: &[&str] = &[
    "node_modules", "dist", "build", "out", "target", "venv", "vendor", "Pods",
    "staticfiles", "coverage", "__pycache__",
];
const MAX_DEPTH: u32 = 6;
const MAX_DIRS: u32 = 5000;
const MAX_LOGO_BYTES: u64 = 512 * 1024;

/// Quanto menor, melhor candidato a logo. `None` quando o arquivo não parece uma logo.
fn rank(file_name: &str) -> Option<u32> {
    let lower = file_name.to_ascii_lowercase();
    let (stem, ext) = lower.rsplit_once('.')?;
    let ext_rank = match ext {
        "svg" => 0,
        "png" => 1,
        "webp" | "jpg" | "jpeg" => 2,
        "ico" => 3,
        _ => return None,
    };
    let name_rank = match stem {
        "favicon" | "icon" | "logo" | "app-icon" => 0,
        s if s.starts_with("apple-touch-icon") => 10,
        s if s.starts_with("favicon") || s.starts_with("logo") || s.starts_with("icon") => 20,
        _ => return None,
    };
    Some(name_rank + ext_rank)
}

/// Procura a melhor logo dentro da pasta: nome e formato contam mais, profundidade desempata.
fn find_logo(root: &Path) -> Option<PathBuf> {
    let mut best: Option<(PathBuf, u32)> = None;
    let mut stack = vec![(root.to_path_buf(), 0u32)];
    let mut visited = 0;
    while let Some((dir, depth)) = stack.pop() {
        visited += 1;
        if visited > MAX_DIRS {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                if depth < MAX_DEPTH && !name.starts_with('.') && !SKIP_DIRS.contains(&name.as_str()) {
                    stack.push((entry.path(), depth + 1));
                }
                continue;
            }
            let Some(rank) = rank(&name) else { continue };
            let score = rank + depth * 2;
            let fits = entry.metadata().is_ok_and(|m| m.len() > 0 && m.len() <= MAX_LOGO_BYTES);
            if fits && best.as_ref().is_none_or(|(_, s)| score < *s) {
                best = Some((entry.path(), score));
            }
        }
    }
    best.map(|(path, _)| path)
}

fn mime_of(file: &Path) -> &'static str {
    match file.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    }
}

/// Lê a pasta escolhida e devolve o nome do projeto e a logo, se houver uma.
#[tauri::command]
async fn detect_project(path: String) -> Result<ProjectInfo, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err(format!("{path} não é uma pasta"));
    }
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());
    let (logo, logo_src) = match find_logo(&root) {
        Some(file) => {
            let bytes = fs::read(&file).map_err(|e| e.to_string())?;
            let data = base64::engine::general_purpose::STANDARD.encode(bytes);
            let rel = file.strip_prefix(&root).unwrap_or(&file).to_string_lossy().into_owned();
            (Some(format!("data:{};base64,{data}", mime_of(&file))), Some(rel))
        }
        None => (None, None),
    };
    Ok(ProjectInfo { name, path, logo, logo_src })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FoundProject {
    name: String,
    path: String,
    logo: Option<String>,
    logo_src: Option<String>,
    modified: u64,
}

/// Repositórios git nas pastas de sempre (~/dev, ~/Developer, ~/Projects…), os mexidos há menos tempo primeiro.
#[tauri::command]
async fn scan_projects() -> Vec<FoundProject> {
    tauri::async_runtime::spawn_blocking(|| {
        let home = expand_home("~");
        let roots = ["dev", "Developer", "Projects", "projetos", "code", "Code", "src", "workspace", "repos", "Documents/GitHub", "GitHub"];
        let skip = |n: &str| n.starts_with('.') || matches!(n, "node_modules" | "vendor" | "target" | "dist" | "build" | "Library");
        let mut found: Vec<(PathBuf, u64)> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut stack: Vec<(PathBuf, u32)> = roots.iter().map(|r| (home.join(r), 0)).filter(|(p, _)| p.is_dir()).collect();
        while let Some((dir, depth)) = stack.pop() {
            let Ok(canon) = dir.canonicalize() else { continue };
            if !seen.insert(canon) {
                continue;
            }
            let git = dir.join(".git");
            if depth > 0 && git.exists() {
                let stamp = [git.join("index"), git.join("HEAD"), git.clone()]
                    .iter()
                    .find_map(|f| f.metadata().and_then(|m| m.modified()).ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_secs());
                found.push((dir, stamp));
                continue;
            }
            if depth >= 3 {
                continue;
            }
            if let Ok(entries) = fs::read_dir(&dir) {
                for e in entries.flatten() {
                    let name = e.file_name().to_string_lossy().into_owned();
                    if !skip(&name) && e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                        stack.push((e.path(), depth + 1));
                    }
                }
            }
        }
        found.sort_by(|a, b| b.1.cmp(&a.1));
        found.truncate(60);
        found
            .into_iter()
            .map(|(dir, modified)| {
                let (logo, logo_src) = find_logo(&dir)
                    .and_then(|f| {
                        let bytes = fs::read(&f).ok().filter(|b| b.len() < 400_000)?;
                        let rel = f.strip_prefix(&dir).unwrap_or(&f).to_string_lossy().into_owned();
                        Some((format!("data:{};base64,{}", mime_of(&f), base64::engine::general_purpose::STANDARD.encode(bytes)), rel))
                    })
                    .map_or((None, None), |(l, r)| (Some(l), Some(r)));
                FoundProject {
                    name: dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                    path: dir.to_string_lossy().into_owned(),
                    logo,
                    logo_src,
                    modified,
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Imagem colada numa tarefa: vira um arquivo temporário, e o caminho vai para o agente.
#[tauri::command]
fn save_paste(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("imagem vazia".into()) };
    let ext = request.headers().get("x-ext").and_then(|v| v.to_str().ok()).unwrap_or("png");
    let ext: String = ext.chars().filter(|c| c.is_ascii_alphanumeric()).take(5).collect();
    let dir = std::env::temp_dir().join("dayshift-paste");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let file = dir.join(format!("colado-{stamp}.{ext}"));
    fs::write(&file, bytes).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().into_owned())
}

#[derive(Serialize)]
struct AgentInfo {
    id: &'static str,
    path: String,
}

/// Agentes que o Dayshift sabe iniciar: id e nome do executável.
const AGENTS: &[(&str, &str)] = &[
    ("claude", "claude"),
];

/// O PATH que o usuário tem no terminal. Um app aberto pelo Finder não herda o PATH do shell,
/// então pergunta ao shell de login dele (zsh com mise, Homebrew etc.).
pub(crate) fn login_path() -> String {
    static CACHE: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    CACHE.get_or_init(read_login_path).clone()
}

fn read_login_path() -> String {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let out = Command::new(shell)
        .args(["-lic", "printf '__DAYSHIFT__%s__DAYSHIFT__' \"$PATH\""])
        .output();
    let from_shell = out.ok().and_then(|o| {
        let text = String::from_utf8_lossy(&o.stdout).into_owned();
        let start = text.find("__DAYSHIFT__")? + "__DAYSHIFT__".len();
        let end = start + text[start..].find("__DAYSHIFT__")?;
        Some(text[start..end].to_string())
    });
    let home = std::env::var("HOME").unwrap_or_default();
    let extra = [
        format!("{home}/.local/bin"),
        "/opt/homebrew/bin".into(),
        "/usr/local/bin".into(),
    ];
    let mut path = from_shell.unwrap_or_else(|| std::env::var("PATH").unwrap_or_default());
    for dir in extra {
        path.push(':');
        path.push_str(&dir);
    }
    path
}

fn is_executable(file: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(file).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

/// Lista os agentes instalados, na ordem de preferência.
#[tauri::command]
async fn detect_agents() -> Vec<AgentInfo> {
    let path = login_path();
    AGENTS
        .iter()
        .filter_map(|(id, bin)| {
            path.split(':')
                .filter(|dir| !dir.is_empty())
                .map(|dir| Path::new(dir).join(bin))
                .find(|file| is_executable(file))
                .map(|file| AgentInfo { id, path: file.to_string_lossy().into_owned() })
        })
        .collect()
}

/// Aceita caminhos com `~/` no começo.
pub(crate) fn expand_home(path: &str) -> PathBuf {
    match path.strip_prefix("~/") {
        Some(rest) => PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(rest),
        None => PathBuf::from(path),
    }
}

const MAX_FILES: usize = 50_000;
const MAX_TEXT_BYTES: u64 = 4 * 1024 * 1024;

/// Arquivos do projeto, relativos à pasta, respeitando .gitignore e ignorando pastas ocultas.
#[tauri::command]
async fn list_files(root: String) -> Result<Vec<String>, String> {
    let root = expand_home(&root);
    if !root.is_dir() {
        return Err(format!("{} não é uma pasta", root.display()));
    }
    let mut files = Vec::new();
    let walker = ignore::WalkBuilder::new(&root)
        .hidden(true)
        .git_ignore(true)
        .require_git(false)
        .filter_entry(|e| !SKIP_DIRS.contains(&e.file_name().to_string_lossy().as_ref()))
        .build();
    for entry in walker.flatten() {
        if entry.file_type().is_some_and(|t| t.is_file()) {
            if let Ok(rel) = entry.path().strip_prefix(&root) {
                files.push(rel.to_string_lossy().into_owned());
            }
            if files.len() >= MAX_FILES {
                break;
            }
        }
    }
    files.sort_by(|a, b| a.matches('/').count().cmp(&b.matches('/').count()).then_with(|| a.cmp(b)));
    Ok(files)
}

/// Resolve `rel` dentro de `root` e recusa qualquer caminho que saia da pasta do projeto.
fn inside(root: &str, rel: &str) -> Result<PathBuf, String> {
    let root = expand_home(root).canonicalize().map_err(|e| format!("pasta do projeto: {e}"))?;
    let file = root.join(rel);
    let real = match file.canonicalize() {
        Ok(p) => p,
        Err(_) => file.parent().and_then(|d| d.canonicalize().ok()).map(|d| d.join(file.file_name().unwrap_or_default())).ok_or("arquivo não encontrado")?,
    };
    if real.starts_with(&root) { Ok(real) } else { Err("caminho fora do projeto".into()) }
}

#[tauri::command]
async fn read_text_file(root: String, rel: String) -> Result<String, String> {
    let file = inside(&root, &rel)?;
    let size = fs::metadata(&file).map_err(|e| e.to_string())?.len();
    if size > MAX_TEXT_BYTES {
        return Err(format!("arquivo grande demais para o editor ({} MB)", size / 1024 / 1024));
    }
    let bytes = fs::read(&file).map_err(|e| e.to_string())?;
    String::from_utf8(bytes).map_err(|_| "não é um arquivo de texto".into())
}

#[tauri::command]
async fn write_text_file(root: String, rel: String, text: String) -> Result<(), String> {
    let file = inside(&root, &rel)?;
    fs::write(&file, text).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct SearchHit {
    path: String,
    line: u64,
    /// Primeiro trecho na linha inteira, em caracteres: onde começa e quanto mede.
    col: usize,
    len: usize,
    text: String,
    /// Trechos encontrados, em posições de caractere dentro de `text`.
    ranges: Vec<(usize, usize)>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchResult {
    hits: Vec<SearchHit>,
    truncated: bool,
}

const MAX_HITS: usize = 1000;
const MAX_PREVIEW: usize = 240;

/// Busca em todos os arquivos do projeto, respeitando o .gitignore.
#[tauri::command]
async fn search_project(root: String, query: String, case_sensitive: bool, regex: bool) -> Result<SearchResult, String> {
    use grep_matcher::Matcher;
    use grep_regex::RegexMatcherBuilder;
    use grep_searcher::{sinks::UTF8, BinaryDetection, SearcherBuilder};

    if query.is_empty() {
        return Ok(SearchResult { hits: vec![], truncated: false });
    }
    let root = expand_home(&root);
    let matcher = RegexMatcherBuilder::new()
        .case_insensitive(!case_sensitive)
        .fixed_strings(!regex)
        .build(&query)
        .map_err(|e| format!("expressão inválida: {e}"))?;
    let mut searcher = SearcherBuilder::new().binary_detection(BinaryDetection::quit(0)).line_number(true).build();
    let walker = ignore::WalkBuilder::new(&root)
        .hidden(true)
        .git_ignore(true)
        .require_git(false)
        .filter_entry(|e| !SKIP_DIRS.contains(&e.file_name().to_string_lossy().as_ref()))
        .build();
    let mut hits = Vec::new();
    let mut truncated = false;
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if entry.metadata().is_ok_and(|m| m.len() > MAX_TEXT_BYTES) {
            continue;
        }
        let rel = entry.path().strip_prefix(&root).unwrap_or(entry.path()).to_string_lossy().into_owned();
        let _ = searcher.search_path(&matcher, entry.path(), UTF8(|line, text| {
            let text = text.trim_end_matches(['\n', '\r']);
            let mut spans = Vec::new();
            let _ = matcher.find_iter(text.as_bytes(), |m| {
                spans.push((m.start(), m.end()));
                true
            });
            // Recorta linhas longas em volta do primeiro trecho encontrado.
            let first = spans.first().map_or(0, |s| s.0);
            let (col, len) = spans.first().map_or((0, 0), |&(a, b)| (text[..a].chars().count(), text[a..b].chars().count()));
            let mut start = first.saturating_sub(60);
            while !text.is_char_boundary(start) { start -= 1; }
            let mut end = (start + MAX_PREVIEW).min(text.len());
            while !text.is_char_boundary(end) { end -= 1; }
            let slice = &text[start..end];
            let to_chars = |b: usize| slice[..b.clamp(0, slice.len())].chars().count();
            let ranges: Vec<(usize, usize)> = spans
                .iter()
                .filter(|(a, b)| *a >= start && *b <= end)
                .map(|(a, b)| (to_chars(a - start), to_chars(b - start)))
                .collect();
            let lead = if start > 0 { "…" } else { "" };
            let shift = lead.chars().count();
            hits.push(SearchHit {
                path: rel.clone(),
                line,
                col,
                len,
                text: format!("{lead}{}", slice.trim_end()),
                ranges: if shift > 0 { ranges.into_iter().map(|(a, b): (usize, usize)| (a + shift, b + shift)).collect() } else { ranges },
            });
            Ok(hits.len() < MAX_HITS)
        }));
        if hits.len() >= MAX_HITS {
            truncated = true;
            break;
        }
    }
    Ok(SearchResult { hits, truncated })
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum LineChange {
    Add { from: u64, to: u64 },
    Mod { from: u64, to: u64 },
    Del { line: u64 },
}

/// Linhas que mudaram no arquivo desde o último commit (git diff), para marcar no editor.
#[tauri::command]
async fn file_changes(root: String, rel: String) -> Result<Vec<LineChange>, String> {
    let file = inside(&root, &rel)?;
    let dir = file.parent().ok_or("arquivo sem pasta")?;
    let out = Command::new("git")
        .arg("-C").arg(dir)
        .args(["diff", "--no-color", "--no-ext-diff", "--unified=0", "HEAD", "--"])
        .arg(&file)
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Ok(vec![]);
    }
    let parse = |s: &str| -> (u64, u64) {
        let mut it = s.splitn(2, ',');
        let start = it.next().and_then(|n| n.parse().ok()).unwrap_or(0);
        let count = it.next().map_or(1, |n| n.parse().unwrap_or(1));
        (start, count)
    };
    let mut changes = Vec::new();
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        let Some(rest) = line.strip_prefix("@@ -") else { continue };
        let mut parts = rest.split_whitespace();
        let (Some(old), Some(new)) = (parts.next(), parts.next()) else { continue };
        let (_, old_count) = parse(old);
        let (new_start, new_count) = parse(new.trim_start_matches('+'));
        changes.push(match (old_count, new_count) {
            (_, 0) => LineChange::Del { line: new_start },
            (0, n) => LineChange::Add { from: new_start, to: new_start + n - 1 },
            (_, n) => LineChange::Mod { from: new_start, to: new_start + n - 1 },
        });
    }
    Ok(changes)
}

/// Editores externos conhecidos, na ordem de preferência: nome do app e o comando de linha que abre na linha certa.
const EDITORS: &[(&str, &str, &str)] = &[
    ("cursor", "Cursor", "Contents/Resources/app/bin/cursor"),
    ("vscode", "Visual Studio Code", "Contents/Resources/app/bin/code"),
    ("zed", "Zed", "Contents/MacOS/cli"),
    ("sublime", "Sublime Text", "Contents/SharedSupport/bin/subl"),
];

fn app_bundle(name: &str) -> Option<PathBuf> {
    let home = std::env::var("HOME").unwrap_or_default();
    [PathBuf::from("/Applications"), PathBuf::from(home).join("Applications")]
        .into_iter()
        .map(|dir| dir.join(format!("{name}.app")))
        .find(|p| p.is_dir())
}

#[derive(Serialize)]
struct EditorInfo {
    id: &'static str,
    name: &'static str,
}

#[tauri::command]
async fn detect_editors() -> Vec<EditorInfo> {
    EDITORS
        .iter()
        .filter(|(_, name, _)| app_bundle(name).is_some())
        .map(|(id, name, _)| EditorInfo { id, name })
        .collect()
}

/// Abre o arquivo no editor externo, na linha indicada quando o editor permite.
#[tauri::command]
async fn open_external(root: String, rel: String, editor: String, line: Option<u64>) -> Result<(), String> {
    let file = inside(&root, &rel)?;
    let (_, name, cli) = EDITORS.iter().find(|(id, ..)| *id == editor).ok_or("editor desconhecido")?;
    let bundle = app_bundle(name).ok_or(format!("{name} não está instalado"))?;
    let cli = bundle.join(cli);
    let target = format!("{}:{}", file.display(), line.unwrap_or(1));
    let status = if cli.is_file() {
        let mut cmd = Command::new(&cli);
        match editor.as_str() {
            "cursor" | "vscode" => cmd.arg("--goto").arg(&target),
            _ => cmd.arg(&target),
        };
        cmd.status()
    } else {
        Command::new("open").arg("-a").arg(&bundle).arg(&file).status()
    };
    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!("{name} saiu com {s}")),
        Err(e) => Err(e.to_string()),
    }
}

/// Links dayshift:// que chegaram (do comando `dayshift` no terminal) e a tela ainda não tratou.
#[derive(Default)]
struct OpenUrls(Mutex<Vec<String>>);

/// A tela pega os links pendentes quando abre e a cada evento `open-url`.
#[tauri::command]
fn take_open_urls(urls: State<'_, OpenUrls>) -> Vec<String> {
    std::mem::take(&mut *urls.0.lock().unwrap())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(pty::Ptys::default())
        .manage(chat::Chats::default())
        .manage(browser::Browser::default())
        .manage(OpenUrls::default())
        .menu(mac::menu)
        .on_menu_event(|app, e| mac::on_menu(app, e.id().as_ref()))
        .on_window_event(|w, e| {
            // Fechar a janela só a esconde: os agentes continuam, e o ícone na barra de menus avisa.
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.label() == "main" {
                    api.prevent_close();
                    let _ = w.hide();
                }
            }
        })
        .setup(|app| {
            let server = hooks::start(app.handle());
            app.manage(server);
            mac::tray(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            detect_project, detect_agents, list_files, read_text_file, write_text_file,
            search_project, file_changes, detect_editors, open_external,
            scan_projects, save_paste, mac::set_attention,
            pty::pty_spawn, pty::pty_attach, pty::pty_detach, pty::pty_forget, pty::pty_write, pty::pty_resize, pty::pty_kill, pty::pty_stats,
            chat::chat_spawn, chat::chat_send, chat::chat_history, chat::chat_image, chat::chat_sessions, chat::chat_meta, chat::chat_usage, git::task_pr_status, git::task_pr_merge,
            git::task_create, git::task_diff, git::task_file_diff, git::task_pr, git::task_remove, git::task_merge,
            take_open_urls,
            browser::browser_open, browser::browser_bounds, browser::browser_hide, browser::browser_go,
            browser::browser_source, browser::browser_close
        ])
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Dayshift")
        .run(|app, event| {
            match event {
                tauri::RunEvent::Exit => pty::kill_all(app),
                tauri::RunEvent::Reopen { .. } => mac::show_main(app),
                tauri::RunEvent::Opened { urls } => {
                    let urls: Vec<String> = urls.into_iter().filter(|u| u.scheme() == "dayshift").map(|u| u.to_string()).collect();
                    if !urls.is_empty() {
                        app.state::<OpenUrls>().0.lock().unwrap().extend(urls);
                        mac::show_main(app);
                        let _ = app.emit("open-url", ());
                    }
                }
                _ => {}
            }
        });
}
