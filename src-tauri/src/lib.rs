use base64::Engine;
use keyring::Entry;
use serde::Serialize;
use std::{
    fs,
    path::{Component, Path, PathBuf},
};
use tauri::ipc::Response;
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
const FIREFLY_SUITE_IMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出";
const APP_DATA_ASSET_ROOT_DIRECTORY: &str = "pet-images";
const APP_DATA_ASSET_INDEX_FILE: &str = "installed-assets.json";
const MAX_APP_DATA_ASSET_FILE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_SUITE_PACKAGE_FILE_BYTES: usize = 100 * 1024 * 1024;
const AI_KEYCHAIN_SERVICE: &str = "z-pet.ai";
const AI_PROVIDER_IDS: [&str; 5] = [
    "openai",
    "anthropic",
    "gemini",
    "openrouter",
    "openai-compatible",
];

#[tauri::command]
fn reimport_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GALLERY_REIMPORT_DIRECTORY), false)
}

#[tauri::command]
fn reimport_ganyu_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GANYU_SUITE_IMPORT_DIRECTORY), true)
}

#[tauri::command]
fn reimport_firefly_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(FIREFLY_SUITE_IMPORT_DIRECTORY), true)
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
    if bytes.is_empty()
        || bytes.len() as u64 > MAX_APP_DATA_ASSET_FILE_BYTES
        || !is_safe_app_data_asset_path(&path)
    {
        return Err("Invalid app data asset path or empty asset payload".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = resolve_app_data_asset_write_path(&root, &path)?;
    let parent = asset_path
        .parent()
        .ok_or_else(|| "Invalid app data asset parent".to_string())?;

    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    fs::write(&asset_path, bytes).map_err(|error| error.to_string())?;

    Ok(asset_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn read_app_data_asset_file(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<Response, String> {
    if !is_safe_app_data_asset_path(&path) {
        return Err("Invalid app data asset path".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = resolve_app_data_asset_read_path(&root, &path)?;

    let bytes = fs::read(asset_path).map_err(|error| error.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn resolve_app_data_asset_file_path(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<String, String> {
    if !is_safe_app_data_asset_path(&path) {
        return Err("Invalid app data asset path".to_string());
    }

    let root = app_data_asset_root(&app_handle)?;
    let asset_path = resolve_app_data_asset_read_path(&root, &path)?;
    Ok(asset_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn write_suite_package_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    let package_path = resolve_suite_package_write_path(&path, bytes.len())?;
    fs::write(package_path, bytes).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_suite_package_file(path: String) -> Result<Response, String> {
    let package_path = resolve_suite_package_read_path(&path)?;
    let bytes = fs::read(package_path).map_err(|error| error.to_string())?;
    Ok(Response::new(bytes))
}

fn validate_ai_provider_id(provider_id: &str) -> Result<&str, String> {
    if AI_PROVIDER_IDS.contains(&provider_id) {
        Ok(provider_id)
    } else {
        Err("Unsupported AI provider".to_string())
    }
}

fn ai_keychain_entry(provider_id: &str) -> Result<Entry, String> {
    Entry::new(AI_KEYCHAIN_SERVICE, validate_ai_provider_id(provider_id)?)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn ai_get_credential(provider_id: String) -> Result<Option<String>, String> {
    match ai_keychain_entry(&provider_id)?.get_password() {
        Ok(credential) => Ok(Some(credential)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn ai_set_credential(provider_id: String, credential: String) -> Result<(), String> {
    let normalized = credential.trim();

    if normalized.is_empty() {
        return ai_delete_credential(provider_id);
    }

    ai_keychain_entry(&provider_id)?
        .set_password(normalized)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn ai_delete_credential(provider_id: String) -> Result<(), String> {
    match ai_keychain_entry(&provider_id)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn resolve_suite_package_write_path(path: &str, byte_len: usize) -> Result<PathBuf, String> {
    if path.is_empty()
        || path.contains('\0')
        || byte_len == 0
        || byte_len > MAX_SUITE_PACKAGE_FILE_BYTES
    {
        return Err("Invalid suite package export path or payload".to_string());
    }

    let package_path = Path::new(path);
    if !matches!(
        package_path
            .extension()
            .and_then(|extension| extension.to_str()),
        Some("zpet")
    ) {
        return Err("Suite package export path must end with .zpet".to_string());
    }

    let parent = package_path
        .parent()
        .ok_or_else(|| "Invalid suite package export parent".to_string())?;
    let canonical_parent = parent.canonicalize().map_err(|error| error.to_string())?;
    if !canonical_parent.is_dir() {
        return Err("Suite package export parent was not found".to_string());
    }

    if package_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Suite package export path must not be a symlink".to_string());
    }

    let file_name = package_path
        .file_name()
        .ok_or_else(|| "Invalid suite package export file name".to_string())?;
    Ok(canonical_parent.join(file_name))
}

fn resolve_suite_package_read_path(path: &str) -> Result<PathBuf, String> {
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid suite package import path".to_string());
    }

    let package_path = Path::new(path);
    if !matches!(
        package_path
            .extension()
            .and_then(|extension| extension.to_str()),
        Some("zpet")
    ) {
        return Err("Suite package import path must end with .zpet".to_string());
    }

    let metadata = package_path.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file()
        || metadata.len() == 0
        || metadata.len() as usize > MAX_SUITE_PACKAGE_FILE_BYTES
    {
        return Err("Invalid suite package import file".to_string());
    }

    if package_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Suite package import path must not be a symlink".to_string());
    }

    package_path
        .canonicalize()
        .map_err(|error| error.to_string())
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

fn resolve_app_data_asset_write_path(root: &Path, path: &str) -> Result<PathBuf, String> {
    let asset_path = root.join(path);
    let parent = asset_path
        .parent()
        .ok_or_else(|| "Invalid app data asset parent".to_string())?;

    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let canonical_parent = parent.canonicalize().map_err(|error| error.to_string())?;
    if !canonical_parent.starts_with(&canonical_root) {
        return Err("App data asset path escaped the asset root".to_string());
    }

    if asset_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("App data asset path must not be a symlink".to_string());
    }

    Ok(asset_path)
}

fn resolve_app_data_asset_read_path(root: &Path, path: &str) -> Result<PathBuf, String> {
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let asset_path = root.join(path);
    let canonical_asset_path = asset_path
        .canonicalize()
        .map_err(|error| error.to_string())?;

    if !canonical_asset_path.starts_with(&canonical_root) {
        return Err("App data asset path escaped the asset root".to_string());
    }

    let metadata = fs::metadata(&canonical_asset_path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("App data asset file was not found".to_string());
    }

    if metadata.len() > MAX_APP_DATA_ASSET_FILE_BYTES {
        return Err("App data asset file is too large".to_string());
    }

    Ok(canonical_asset_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn create_test_root() -> PathBuf {
        let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
        let unique_name = format!(
            "z-pet-test-{}-{}-{}",
            std::process::id(),
            counter,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("system time should be after unix epoch")
                .as_nanos()
        );
        let root = std::env::temp_dir().join(unique_name);
        fs::create_dir_all(&root).expect("test root should be created");
        root
    }

    #[test]
    fn app_data_asset_read_path_rejects_symlink_escape() {
        let root = create_test_root();
        let outside_file = root.with_file_name("z-pet-outside-secret.webp");
        fs::write(&outside_file, b"secret").expect("outside file should be written");
        let uploads = root.join("uploads");
        fs::create_dir_all(&uploads).expect("uploads directory should be created");
        let symlink_path = uploads.join("idle.webp");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        let result = resolve_app_data_asset_read_path(&root, "uploads/idle.webp");

        assert!(result.is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_read_path_rejects_oversized_files() {
        let root = create_test_root();
        let uploads = root.join("uploads");
        fs::create_dir_all(&uploads).expect("uploads directory should be created");
        fs::write(
            uploads.join("idle.webp"),
            vec![0; (MAX_APP_DATA_ASSET_FILE_BYTES + 1) as usize],
        )
        .expect("oversized file should be written");

        let result = resolve_app_data_asset_read_path(&root, "uploads/idle.webp");

        assert!(result.is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_write_path_accepts_zpet_files_in_existing_directories() {
        let root = create_test_root();
        let package_path = root.join("Default Pet.zpet");

        let result = resolve_suite_package_write_path(
            package_path
                .to_str()
                .expect("test path should be valid unicode"),
            3,
        )
        .expect("zpet export path should resolve");

        assert_eq!(
            result.parent(),
            Some(
                root.canonicalize()
                    .expect("test root should canonicalize")
                    .as_path()
            )
        );
        assert_eq!(result.file_name(), package_path.file_name());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_write_path_rejects_missing_extension_and_symlink() {
        let root = create_test_root();
        let missing_extension_path = root.join("Default Pet");
        assert!(resolve_suite_package_write_path(
            missing_extension_path
                .to_str()
                .expect("test path should be valid unicode"),
            3,
        )
        .is_err());

        let outside_file = root.with_file_name("z-pet-outside-export.zpet");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        let symlink_path = root.join("linked.zpet");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        assert!(resolve_suite_package_write_path(
            symlink_path
                .to_str()
                .expect("test path should be valid unicode"),
            3,
        )
        .is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_read_path_accepts_existing_zpet_file() {
        let root = create_test_root();
        let package_path = root.join("pet.zpet");
        fs::write(&package_path, b"package").expect("package file should be written");

        let resolved = resolve_suite_package_read_path(
            package_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .expect("valid zpet package should resolve");

        assert_eq!(
            resolved,
            package_path
                .canonicalize()
                .expect("package should canonicalize")
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_read_path_rejects_invalid_import_targets() {
        let root = create_test_root();
        let missing_extension_path = root.join("pet");
        fs::write(&missing_extension_path, b"package").expect("package file should be written");

        assert!(resolve_suite_package_read_path(
            missing_extension_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let empty_path = root.join("empty.zpet");
        fs::write(&empty_path, b"").expect("empty package file should be written");
        assert!(resolve_suite_package_read_path(
            empty_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let outside_file = root.with_file_name("z-pet-outside-import.zpet");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        let symlink_path = root.join("linked-import.zpet");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        assert!(resolve_suite_package_read_path(
            symlink_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }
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
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            cursor_position,
            activate_native_app,
            exit_app,
            reimport_gallery_items,
            reimport_ganyu_gallery_items,
            reimport_firefly_gallery_items,
            read_app_data_asset_index,
            write_app_data_asset_index,
            write_app_data_asset_file,
            read_app_data_asset_file,
            resolve_app_data_asset_file_path,
            write_suite_package_file,
            read_suite_package_file,
            ai_get_credential,
            ai_set_credential,
            ai_delete_credential
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
