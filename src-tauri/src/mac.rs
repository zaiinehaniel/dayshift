//! O que faz o Dayshift parecer um app de Mac: barra de menus, ícone na barra de menus com quem precisa
//! de você, número no ícone do Dock, e fechar a janela sem parar os agentes.

use serde::Deserialize;
use tauri::image::Image;
use tauri::menu::{Menu, MenuBuilder, MenuItem, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, Runtime, Wry};

const TRAY: &str = "dayshift";

fn item<R: Runtime>(app: &AppHandle<R>, id: &str, text: &str, key: Option<&str>) -> tauri::Result<MenuItem<R>> {
    let b = MenuItemBuilder::with_id(id, text);
    match key {
        Some(k) => b.accelerator(k).build(app),
        None => b.build(app),
    }
}

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let about = PredefinedMenuItem::about(app, Some("Sobre o Dayshift"), None)?;
    let app_menu = SubmenuBuilder::new(app, "Dayshift")
        .item(&about)
        .separator()
        .item(&item(app, "settings", "Ajustes…", Some("CmdOrCtrl+,"))?)
        .item(&item(app, "update", "Procurar atualizações…", None)?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&PredefinedMenuItem::quit(app, Some("Sair do Dayshift"))?)
        .build()?;
    let file = SubmenuBuilder::new(app, "Arquivo")
        .item(&item(app, "new", "Nova tarefa…", Some("CmdOrCtrl+N"))?)
        .item(&item(app, "proj-add", "Adicionar projeto…", Some("CmdOrCtrl+Shift+N"))?)
        .separator()
        .item(&item(app, "quick-open", "Abrir arquivo…", Some("CmdOrCtrl+P"))?)
        .item(&item(app, "grep", "Buscar no projeto…", Some("CmdOrCtrl+Shift+F"))?)
        .build()?;
    let edit = SubmenuBuilder::new(app, "Editar")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "Ver")
        .item(&item(app, "toggle-sidebar", "Barra lateral", Some("CmdOrCtrl+Ctrl+S"))?)
        .item(&item(app, "toggle-companion", "Painel de apoio", Some("CmdOrCtrl+Alt+0"))?)
        .separator()
        .item(&item(app, "tab-browser", "Navegador", Some("CmdOrCtrl+1"))?)
        .item(&item(app, "tab-diff", "Alterações", Some("CmdOrCtrl+2"))?)
        .item(&item(app, "tab-editor", "Arquivo", Some("CmdOrCtrl+3"))?)
        .separator()
        .item(&item(app, "shell", "Terminal da tarefa", Some("Ctrl+Backquote"))?)
        .separator()
        .fullscreen()
        .build()?;
    let task = SubmenuBuilder::new(app, "Tarefa")
        .item(&item(app, "next", "Próxima pendência", Some("CmdOrCtrl+J"))?)
        .item(&item(app, "palette", "Comandos…", Some("CmdOrCtrl+K"))?)
        .separator()
        .item(&item(app, "resume", "Retomar agente", None)?)
        .item(&item(app, "stop", "Parar agente", None)?)
        .item(&item(app, "rename", "Renomear…", None)?)
        .item(&item(app, "archive", "Arquivar", None)?)
        .build()?;
    let window = SubmenuBuilder::new(app, "Janela").minimize().maximize().separator().close_window().build()?;
    MenuBuilder::new(app).items(&[&app_menu, &file, &edit, &view, &task, &window]).build()
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Itens do menu da barra de menus e da barra de menus do macOS chegam aqui.
pub fn on_menu(app: &AppHandle, id: &str) {
    if let Some(task) = id.strip_prefix("task:") {
        show_main(app);
        let _ = app.emit("menu", format!("select:{task}"));
    } else if id == "open" {
        show_main(app);
    } else if id == "quit" {
        app.exit(0);
    } else {
        if id == "tray-new" {
            show_main(app);
        }
        let _ = app.emit("menu", id.strip_prefix("tray-").unwrap_or(id));
    }
}

#[derive(Deserialize)]
pub struct Waiting {
    id: String,
    title: String,
    project: String,
}

fn tray_menu(app: &AppHandle, waiting: &[Waiting], running: usize) -> tauri::Result<Menu<Wry>> {
    let mut b = MenuBuilder::new(app);
    let head = if waiting.is_empty() { "Nada precisa de você".to_string() } else { "Precisa de você".to_string() };
    b = b.item(&MenuItemBuilder::new(head).enabled(false).build(app)?);
    for w in waiting.iter().take(12) {
        let mut title: String = w.title.chars().take(48).collect();
        if w.title.chars().count() > 48 {
            title.push('…');
        }
        b = b.item(&MenuItemBuilder::with_id(format!("task:{}", w.id), format!("{title}  ·  {}", w.project)).build(app)?);
    }
    let run = match running {
        0 => "Nenhum agente rodando".to_string(),
        1 => "1 agente rodando".to_string(),
        n => format!("{n} agentes rodando"),
    };
    b.separator()
        .item(&MenuItemBuilder::new(run).enabled(false).build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("tray-new", "Nova tarefa…").build(app)?)
        .item(&MenuItemBuilder::with_id("open", "Abrir o Dayshift").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("quit", "Sair do Dayshift").build(app)?)
        .build()
}

pub fn tray(app: &AppHandle) -> tauri::Result<()> {
    let icon = Image::from_bytes(include_bytes!("../icons/tray.png"))?;
    TrayIconBuilder::with_id(TRAY)
        .icon_templated(icon)
        .tooltip("Dayshift")
        .menu(&tray_menu(app, &[], 0)?)
        .show_menu_on_left_click(true)
        .build(app)?;
    Ok(())
}

/// Atualiza o número no Dock e o menu da barra de menus com as tarefas que precisam de você.
#[tauri::command]
pub fn set_attention(app: AppHandle, waiting: Vec<Waiting>, running: usize) {
    let n = waiting.len();
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count(if n > 0 { Some(n as i64) } else { None });
    }
    if let Some(t) = app.tray_by_id(TRAY) {
        let _ = t.set_title(if n > 0 { Some(n.to_string()) } else { None::<String> });
        if let Ok(m) = tray_menu(&app, &waiting, running) {
            let _ = t.set_menu(Some(m));
        }
    }
}
