// Run against the bundled page in a fresh webview. Expose no credential
// commands, and keep planner configuration and scene history ephemeral.
#[path = "../src/servo.rs"]
mod servo;
use tauri::{WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
fn smoke_result(app: tauri::AppHandle, ok: bool, report: String) {
    println!("servo smoke {ok}: {report}");
    app.exit(if ok { 0 } else { 1 });
}

fn main() {
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![servo::servo_batch, smoke_result])
        .setup(|app| {
            WebviewWindowBuilder::new(app, "motion-test", WebviewUrl::App("index.html".into()))
                .title("RUA SIM · Offline motion test")
                .inner_size(1150., 760.)
                .incognito(true)
                .initialization_script(include_str!("servo_smoke.js"))
                .build()?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(75));
                eprintln!("Timeout waiting for smoke test");
                handle.exit(2);
            });
            Ok(())
        })
        .run(context)
        .expect("Unable to run motion test");
}
