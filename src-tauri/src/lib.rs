use serde::Serialize;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[derive(Serialize)]
struct CursorPosition {
    x: f64,
    y: f64,
}

#[tauri::command]
fn cursor_position(app_handle: tauri::AppHandle) -> Result<CursorPosition, String> {
    let position = app_handle
        .cursor_position()
        .map_err(|error| error.to_string())?;

    Ok(CursorPosition {
        x: position.x,
        y: position.y,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![greet, cursor_position])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
