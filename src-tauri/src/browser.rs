//! Navegador embutido: um WKWebView dentro da janela, com os cookies do navegador padrão do usuário.
//! Os cookies são importados por site, na primeira visita, direto do banco do Chrome (ou Brave, Edge, Arc,
//! Vivaldi), decifrados com a chave que o macOS guarda no Keychain.

use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
use serde::Serialize;
use std::collections::HashSet;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;
use tauri::webview::{Cookie, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, WebviewUrl};

const LABEL: &str = "browser";
const SAFARI_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

#[derive(Default)]
pub struct Browser {
    imported: Mutex<HashSet<String>>,
    key: Mutex<Option<[u8; 16]>>,
}

struct Source {
    name: &'static str,
    dir: &'static str,
    service: &'static str,
    account: &'static str,
}

const SOURCES: &[(&str, Source)] = &[
    ("com.google.chrome", Source { name: "Chrome", dir: "Google/Chrome", service: "Chrome Safe Storage", account: "Chrome" }),
    ("com.brave.browser", Source { name: "Brave", dir: "BraveSoftware/Brave-Browser", service: "Brave Safe Storage", account: "Brave" }),
    ("com.microsoft.edgemac", Source { name: "Edge", dir: "Microsoft Edge", service: "Microsoft Edge Safe Storage", account: "Microsoft Edge" }),
    ("company.thebrowser.browser", Source { name: "Arc", dir: "Arc/User Data", service: "Arc Safe Storage", account: "Arc" }),
    ("com.vivaldi.vivaldi", Source { name: "Vivaldi", dir: "Vivaldi", service: "Vivaldi Safe Storage", account: "Vivaldi" }),
];

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default())
}

/// O navegador que abre links https nesta máquina.
fn default_browser() -> Option<String> {
    let plist = home().join("Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist");
    let out = Command::new("plutil").args(["-convert", "json", "-o", "-"]).arg(plist).output().ok()?;
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
    v["LSHandlers"].as_array()?.iter().find(|h| h["LSHandlerURLScheme"] == "https")?["LSHandlerRoleAll"]
        .as_str()
        .map(|s| s.to_ascii_lowercase())
}

/// De onde vêm os cookies: o navegador padrão se for da família Chromium; senão, o primeiro instalado.
fn source() -> Option<(&'static Source, bool)> {
    let installed = |s: &Source| home().join("Library/Application Support").join(s.dir).join("Local State").is_file();
    let def = default_browser();
    if let Some(s) = SOURCES.iter().find(|(id, _)| Some(*id) == def.as_deref()).map(|(_, s)| s) {
        if installed(s) {
            return Some((s, true));
        }
    }
    SOURCES.iter().map(|(_, s)| s).find(|s| installed(s)).map(|s| (s, false))
}

fn cookies_db(src: &Source) -> Option<PathBuf> {
    let base = home().join("Library/Application Support").join(src.dir);
    let state: serde_json::Value = serde_json::from_slice(&std::fs::read(base.join("Local State")).ok()?).ok()?;
    let profile = state["profile"]["last_used"].as_str().unwrap_or("Default").to_string();
    [base.join(&profile).join("Network/Cookies"), base.join(&profile).join("Cookies"), base.join("Default/Network/Cookies"), base.join("Default/Cookies")]
        .into_iter()
        .find(|p| p.is_file())
}

fn chromium_key(src: &Source) -> Result<[u8; 16], String> {
    let out = Command::new("security")
        .args(["find-generic-password", "-w", "-s", src.service, "-a", src.account])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!("o macOS não liberou a chave de cookies do {}", src.name));
    }
    let password = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let mut key = [0u8; 16];
    pbkdf2::pbkdf2_hmac::<sha1::Sha1>(password.as_bytes(), b"saltysalt", 1003, &mut key);
    Ok(key)
}

/// O host e todos os domínios acima dele, com e sem ponto, como o Chromium grava em host_key.
fn host_keys(host: &str) -> Vec<String> {
    let parts: Vec<&str> = host.split('.').collect();
    let mut keys = vec![host.to_string(), format!(".{host}")];
    for i in 1..parts.len().saturating_sub(1) {
        let d = parts[i..].join(".");
        keys.push(d.clone());
        keys.push(format!(".{d}"));
    }
    keys
}

fn read_cookies(state: &Browser, host: &str) -> Result<Vec<Cookie<'static>>, String> {
    let (src, _) = source().ok_or("nenhum navegador com cookies encontrado")?;
    let db = cookies_db(src).ok_or("banco de cookies não encontrado")?;
    let key = {
        let mut k = state.key.lock().unwrap();
        if k.is_none() {
            *k = Some(chromium_key(src)?);
        }
        k.unwrap()
    };
    // O navegador mantém o banco aberto: lê uma cópia, com o WAL junto.
    let tmp = std::env::temp_dir().join(format!("dayshift-cookies-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&tmp);
    let copy = tmp.join("Cookies");
    std::fs::copy(&db, &copy).map_err(|e| e.to_string())?;
    for ext in ["-wal", "-shm"] {
        let side = PathBuf::from(format!("{}{ext}", db.display()));
        let _ = if side.is_file() { std::fs::copy(&side, tmp.join(format!("Cookies{ext}"))).map(|_| ()) } else { std::fs::remove_file(tmp.join(format!("Cookies{ext}"))) };
    }
    let conn = rusqlite::Connection::open(&copy).map_err(|e| e.to_string())?;
    let version: i64 = conn
        .query_row("SELECT value FROM meta WHERE key = 'version'", [], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let keys = host_keys(host);
    let marks = vec!["?"; keys.len()].join(",");
    let sql = format!("SELECT host_key, name, value, encrypted_value, path, expires_utc, is_secure, is_httponly, samesite FROM cookies WHERE host_key IN ({marks})");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(keys.iter()), |r| {
            Ok((
                r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Vec<u8>>(3)?,
                r.get::<_, String>(4)?, r.get::<_, i64>(5)?, r.get::<_, bool>(6)?, r.get::<_, bool>(7)?, r.get::<_, i64>(8)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let mut out = Vec::new();
    for (domain, name, plain, enc, path, expires, secure, http_only, same_site) in rows.flatten() {
        let value = if !plain.is_empty() {
            plain
        } else if enc.starts_with(b"v10") {
            let mut buf = enc[3..].to_vec();
            let Ok(dec) = cbc::Decryptor::<aes::Aes128>::new(&key.into(), &[b' '; 16].into()).decrypt_padded_mut::<Pkcs7>(&mut buf) else { continue };
            let dec = if version >= 24 && dec.len() >= 32 { &dec[32..] } else { dec };
            match std::str::from_utf8(dec) {
                Ok(s) => s.to_string(),
                Err(_) => continue,
            }
        } else {
            continue;
        };
        let unix = if expires > 0 { expires / 1_000_000 - 11_644_473_600 } else { 0 };
        if unix != 0 && unix < now {
            continue;
        }
        let mut c = Cookie::build((name, value)).domain(domain).path(path).secure(secure).http_only(http_only);
        c = match same_site {
            0 => c.same_site(cookie::SameSite::None),
            1 => c.same_site(cookie::SameSite::Lax),
            2 => c.same_site(cookie::SameSite::Strict),
            _ => c,
        };
        if unix > 0 {
            if let Ok(t) = time::OffsetDateTime::from_unix_timestamp(unix) {
                c = c.expires(t);
            }
        }
        out.push(c.build());
    }
    let _ = std::fs::remove_dir_all(&tmp);
    Ok(out)
}

/// Traz os cookies do site para o navegador embutido, uma vez por site e por execução do app.
fn import_for(app: &AppHandle, url: &Url) -> Option<String> {
    let host = url.host_str()?.to_string();
    let state = app.state::<Browser>();
    if !state.imported.lock().unwrap().insert(host.clone()) {
        return None;
    }
    let webview = app.get_webview(LABEL)?;
    match read_cookies(&state, &host) {
        Ok(list) => {
            for c in list {
                let _ = webview.set_cookie(c);
            }
            None
        }
        Err(e) => Some(e),
    }
}

fn parse_url(raw: &str) -> Result<Url, String> {
    let raw = raw.trim();
    let with_scheme = if raw.contains("://") {
        raw.to_string()
    } else if raw.starts_with("localhost") || raw.starts_with("127.") || raw.starts_with("0.0.0.0") {
        format!("http://{raw}")
    } else {
        format!("https://{raw}")
    };
    Url::parse(&with_scheme).map_err(|_| "endereço inválido".into())
}

#[derive(Serialize)]
pub struct SourceInfo {
    name: Option<&'static str>,
    default: bool,
}

/// Qual navegador fornece a sessão, para mostrar ao usuário.
#[tauri::command]
pub fn browser_source() -> SourceInfo {
    match source() {
        Some((s, d)) => SourceInfo { name: Some(s.name), default: d },
        None => SourceInfo { name: None, default: false },
    }
}

#[tauri::command]
pub async fn browser_open(app: AppHandle, url: String, x: f64, y: f64, w: f64, h: f64) -> Result<String, String> {
    let url = parse_url(&url)?;
    let webview = match app.get_webview(LABEL) {
        Some(v) => v,
        None => {
            let window = app.get_window("main").ok_or("janela principal não encontrada")?;
            let nav_app = app.clone();
            let load_app = app.clone();
            let builder = WebviewBuilder::new(LABEL, WebviewUrl::External("about:blank".parse().unwrap()))
                .user_agent(SAFARI_UA)
                .on_navigation(move |u| {
                    // Primeira visita a um site: busca os cookies dele e só então carrega.
                    let host = u.host_str().unwrap_or("").to_string();
                    let known = host.is_empty() || nav_app.state::<Browser>().imported.lock().unwrap().contains(&host);
                    if known || !matches!(u.scheme(), "http" | "https") {
                        return true;
                    }
                    let (app, u) = (nav_app.clone(), u.clone());
                    std::thread::spawn(move || {
                        let err = import_for(&app, &u);
                        if let Some(v) = app.get_webview(LABEL) {
                            let _ = v.navigate(u);
                        }
                        if let Some(e) = err {
                            let _ = app.emit("browser-error", e);
                        }
                    });
                    false
                })
                .on_page_load(move |v, p| {
                    if let PageLoadEvent::Finished = p.event() {
                        let _ = load_app.emit("browser-nav", serde_json::json!({ "url": p.url().as_str() }));
                        let _ = v.url();
                    }
                });
            window
                .add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(w.max(1.0), h.max(1.0)))
                .map_err(|e| e.to_string())?
        }
    };
    let err = import_for(&app, &url);
    let _ = webview.set_position(LogicalPosition::new(x, y));
    let _ = webview.set_size(LogicalSize::new(w.max(1.0), h.max(1.0)));
    let _ = webview.show();
    webview.navigate(url.clone()).map_err(|e| e.to_string())?;
    if let Some(e) = err {
        let _ = app.emit("browser-error", e);
    }
    Ok(url.to_string())
}

#[tauri::command]
pub fn browser_bounds(app: AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    if let Some(v) = app.get_webview(LABEL) {
        let _ = v.set_position(LogicalPosition::new(x, y));
        let _ = v.set_size(LogicalSize::new(w.max(1.0), h.max(1.0)));
        let _ = v.show();
    }
    Ok(())
}

#[tauri::command]
pub fn browser_hide(app: AppHandle) -> Result<(), String> {
    if let Some(v) = app.get_webview(LABEL) {
        let _ = v.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn browser_go(app: AppHandle, action: String) -> Result<(), String> {
    let v = app.get_webview(LABEL).ok_or("nenhuma página aberta")?;
    match action.as_str() {
        "back" => v.eval("history.back()"),
        "forward" => v.eval("history.forward()"),
        _ => v.reload(),
    }
    .map_err(|e| e.to_string())
}


/// Fecha o navegador embutido para liberar memória; ele reabre na próxima página.
#[tauri::command]
pub fn browser_close(app: AppHandle) {
    if let Some(v) = app.get_webview(LABEL) {
        let _ = v.close();
    }
}
