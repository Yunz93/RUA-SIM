#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod servo;

use std::{io::Write, path::Path};
use tauri::{
    menu::{Menu, MenuItem},
    Manager,
};

fn write_export(path: &Path, content: &[u8]) -> std::io::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
    tmp.write_all(content)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

#[tauri::command]
async fn save_export(
    window: tauri::WebviewWindow,
    name: String,
    content: String,
) -> Result<bool, String> {
    let ext = match name.as_str() {
        "RUA-SIM.json" | "experiment.json" | "runs.json" | "episode.json" | "joint-map.json" => {
            "json"
        }
        "G2.urdf" => "urdf",
        "RUA-SIM-G2.xml" => "xml",
        _ => return Err("不支持的文件类型".into()),
    };
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_file_name(&name)
        .add_filter(ext, &[ext])
        .save_file()
        .await
    else {
        return Ok(false);
    };
    write_export(file.path(), content.as_bytes()).map_err(|e| e.to_string())?;
    Ok(true)
}

fn planner_entry(mode: &str) -> Result<keyring::Entry, &'static str> {
    let account = match mode {
        "chat" => "planner-chat",
        "deepseek" => "planner-deepseek",
        "anthropic" => "planner-anthropic",
        "gemini" => "planner-gemini",
        "http" => "planner-http",
        _ => return Err("未知规划方式"),
    };
    keyring::Entry::new("com.yunz93.rua-sim", account).map_err(|_| "无法访问系统凭据库")
}

#[tauri::command]
async fn read_planner_key(mode: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || match planner_entry(&mode)?.get_password() {
        Ok(value) => Ok(value),
        Err(keyring::Error::NoEntry) => Ok(String::new()),
        Err(_) => Err("无法读取系统凭据库".to_owned()),
    })
    .await
    .map_err(|_| "无法读取系统凭据库")?
}

#[tauri::command]
async fn write_planner_key(mode: String, value: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let entry = planner_entry(&mode)?;
        if value.is_empty() {
            match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(_) => Err("无法清除系统凭据".to_owned()),
            }
        } else {
            entry
                .set_password(&value)
                .map_err(|_| "无法保存系统凭据".to_owned())
        }
    })
    .await
    .map_err(|_| "无法写入系统凭据库")?
}

#[tauri::command]
fn set_ui_locale(app: tauri::AppHandle, locale: String) -> Result<(), String> {
    let english = locale == "en";
    if let Some(menu) = app.menu() {
        for item in menu.items().map_err(|err| err.to_string())? {
            if let Some(sub) = item.as_submenu() {
                if let Some(entry) = sub.get("settings") {
                    if let Some(settings) = entry.as_menuitem() {
                        settings.set_text(if english { "Workbench settings…" } else { "工作台配置…" })
                            .map_err(|err| err.to_string())?;
                        #[cfg(not(target_os = "macos"))]
                        sub.set_text(if english { "Workbench" } else { "工作台" })
                            .map_err(|err| err.to_string())?;
                    }
                }
            }
        }
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .menu(|app| {
            let menu = Menu::default(app)?;
            let settings = MenuItem::with_id(app, "settings", "工作台配置…", true, Some("CmdOrCtrl+,"))?;
            #[cfg(target_os = "macos")]
            if let Some(sub) = menu.items()?[0].as_submenu() {
                sub.insert(&settings, 2)?;
            }
            #[cfg(not(target_os = "macos"))]
            menu.prepend(&tauri::menu::Submenu::with_items(app, "工作台", true, &[&settings])?)?;
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if event.id() == "settings" {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval("if (!document.querySelector('dialog[open],header[inert]')) document.querySelector('header [data-action=settings]')?.click()");
                }
            }
        })
        .invoke_handler(tauri::generate_handler![servo::servo_batch, set_ui_locale, save_export, read_planner_key, write_planner_key])
        .run(tauri::generate_context!())
        .expect("RUA SIM failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires an unlocked system credential store"]
    fn temporary_key_roundtrip() {
        let account = format!(
            "planner-check-{}-{:?}",
            std::process::id(),
            std::time::SystemTime::now()
        );
        let entry = keyring::Entry::new("com.yunz93.rua-sim.tests", &account).unwrap();
        entry.set_password("temporary-fixture").unwrap();
        let value = entry.get_password();
        entry.delete_credential().unwrap();
        assert_eq!(value.unwrap(), "temporary-fixture");
        assert!(matches!(entry.get_password(), Err(keyring::Error::NoEntry)));
    }

    #[test]
    fn export_replaces_existing_file_and_cleans_up_after_failure() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("project.json");
        write_export(&path, b"old").unwrap();
        write_export(&path, b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        let folder = dir.path().join("folder");
        std::fs::create_dir(&folder).unwrap();
        assert!(write_export(&folder, b"invalid").is_err());
        assert!(folder.is_dir());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }
}
