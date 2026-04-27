use base64::Engine;
use serde::Serialize;
use std::{
    fs,
    path::{Component, Path, PathBuf},
};
use tauri::Manager;

#[cfg(target_os = "macos")]
use objc2::MainThreadMarker;
#[cfg(target_os = "macos")]
use objc2_app_kit::NSApplication;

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

#[tauri::command]
fn activate_native_app(_app_handle: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    _app_handle
        .run_on_main_thread(|| {
            let mtm = MainThreadMarker::new()
                .expect("run_on_main_thread should execute on the main thread");
            let app = NSApplication::sharedApplication(mtm);
            #[allow(deprecated)]
            app.activateIgnoringOtherApps(true);
        })
        .map_err(|error| error.to_string())?;

    Ok(())
}

#[tauri::command]
fn exit_app(app_handle: tauri::AppHandle) {
    app_handle.exit(0);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GalleryImportItem {
    id: String,
    name: String,
    original_image_name: String,
    user_image_name: String,
    src: String,
}

const GALLERY_REIMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/素材导出";
const GANYU_SUITE_IMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出";
const APP_DATA_ASSET_ROOT_DIRECTORY: &str = "pet-images";
const APP_DATA_ASSET_INDEX_FILE: &str = "installed-assets.json";

#[tauri::command]
fn reimport_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GALLERY_REIMPORT_DIRECTORY), false)
}

#[tauri::command]
fn reimport_ganyu_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GANYU_SUITE_IMPORT_DIRECTORY), true)
}

fn import_gallery_items_from_directory(
    directory: &Path,
    webp_only: bool,
) -> Result<Vec<GalleryImportItem>, String> {
    let entries = fs::read_dir(directory).map_err(|error| error.to_string())?;
    let mut items = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();

        if !path.is_file() || !is_supported_gallery_image(&path) {
            continue;
        }

        let original_image_name = entry.file_name().to_string_lossy().into_owned();
        let bytes = fs::read(&path).map_err(|error| error.to_string())?;
        let mime_type = infer_image_mime_type(&path)
            .ok_or_else(|| format!("Unsupported image type: {}", path.display()))?;

        if webp_only && mime_type != "image/webp" {
            continue;
        }

        items.push(GalleryImportItem {
            id: format!(
                "gallery-import-{}",
                stable_gallery_id_fragment(&original_image_name)
            ),
            name: format_gallery_item_name(&original_image_name),
            original_image_name,
            user_image_name: String::new(),
            src: format!(
                "data:{};base64,{}",
                mime_type,
                base64::engine::general_purpose::STANDARD.encode(bytes)
            ),
        });
    }

    items.sort_by(|left, right| left.original_image_name.cmp(&right.original_image_name));

    Ok(items)
}

#[tauri::command]
fn read_app_data_asset_index(app_handle: tauri::AppHandle) -> Result<Option<String>, String> {
    let index_path = app_data_asset_index_path(&app_handle)?;

    if !index_path.exists() {
        return Ok(None);
    }

    fs::read_to_string(index_path)
        .map(Some)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn write_app_data_asset_index(app_handle: tauri::AppHandle, json: String) -> Result<(), String> {
    let root = app_data_asset_root(&app_handle)?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    fs::write(root.join(APP_DATA_ASSET_INDEX_FILE), json).map_err(|error| error.to_string())
}

#[tauri::command]
fn write_app_data_asset_file(
    app_handle: tauri::AppHandle,
    path: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    if bytes.is_empty() || !is_safe_app_data_asset_path(&path) {
        return Err("Invalid app data asset path or empty asset payload".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = root.join(&path);
    let parent = asset_path
        .parent()
        .ok_or_else(|| "Invalid app data asset parent".to_string())?;

    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    fs::write(&asset_path, bytes).map_err(|error| error.to_string())?;

    Ok(asset_path.to_string_lossy().into_owned())
}

fn app_data_asset_index_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_asset_root(app_handle)?.join(APP_DATA_ASSET_INDEX_FILE))
}

fn app_data_asset_root(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join(APP_DATA_ASSET_ROOT_DIRECTORY))
}

fn is_safe_app_data_asset_path(path: &str) -> bool {
    if path.is_empty() || path.len() > 512 || path.contains('\0') {
        return false;
    }

    let candidate = Path::new(path);
    if candidate.is_absolute() {
        return false;
    }

    let mut has_components = false;
    for component in candidate.components() {
        match component {
            Component::Normal(_) => {
                has_components = true;
            }
            _ => return false,
        }
    }

    has_components
        && matches!(
            candidate
                .extension()
                .and_then(|extension| extension.to_str()),
            Some("png" | "webp")
        )
}

fn format_gallery_item_name(file_name: &str) -> String {
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("Uploaded image");

    stem.to_string()
}

fn infer_image_mime_type(path: &Path) -> Option<&'static str> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();

    match extension.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn is_supported_gallery_image(path: &Path) -> bool {
    infer_image_mime_type(path).is_some()
}

fn stable_gallery_id_fragment(file_name: &str) -> String {
    let mut value = String::new();

    for character in file_name.chars() {
        if character.is_ascii_alphanumeric() {
            value.push(character.to_ascii_lowercase());
        } else if !value.ends_with('-') {
            value.push('-');
        }
    }

    value.trim_matches('-').to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            greet,
            cursor_position,
            activate_native_app,
            exit_app,
            reimport_gallery_items,
            reimport_ganyu_gallery_items,
            read_app_data_asset_index,
            write_app_data_asset_index,
            write_app_data_asset_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
