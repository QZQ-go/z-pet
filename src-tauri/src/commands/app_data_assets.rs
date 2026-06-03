use std::{
    fs,
    path::{Component, Path, PathBuf},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tauri::ipc::Response;
use tauri::Manager;

use super::diagnostics;

const APP_DATA_ASSET_ROOT_DIRECTORY: &str = "pet-images";
const APP_DATA_ASSET_INDEX_FILE: &str = "installed-assets.json";
const APP_DATA_ASSET_STAGING_DIRECTORY: &str = ".staging";

const MAX_APP_DATA_ASSET_FILE_BYTES: u64 = 25 * 1024 * 1024;

#[tauri::command]
pub(crate) fn read_app_data_asset_index(
    app_handle: tauri::AppHandle,
) -> Result<Option<String>, String> {
    let started_at = Instant::now();
    let result: Result<Option<String>, String> = (|| {
        let index_path = app_data_asset_index_path(&app_handle)?;

        if !index_path.exists() {
            return Ok(None);
        }

        fs::read_to_string(index_path)
            .map(Some)
            .map_err(|error| error.to_string())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "read_app_data_asset_index",
            started_at,
            error,
            None,
        );
    }

    result
}

#[tauri::command]
pub(crate) fn write_app_data_asset_index(
    app_handle: tauri::AppHandle,
    json: String,
) -> Result<(), String> {
    let started_at = Instant::now();
    let json_len = json.len();
    let result: Result<(), String> = (|| {
        let root = app_data_asset_root(&app_handle)?;
        fs::create_dir_all(&root).map_err(|error| error.to_string())?;
        fs::write(root.join(APP_DATA_ASSET_INDEX_FILE), json).map_err(|error| error.to_string())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "write_app_data_asset_index",
            started_at,
            error,
            Some(serde_json::json!({ "jsonLength": json_len })),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn write_app_data_asset_file(
    app_handle: tauri::AppHandle,
    path: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let started_at = Instant::now();
    let byte_len = bytes.len();
    let result: Result<String, String> = (|| {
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
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "write_app_data_asset_file",
            started_at,
            error,
            Some(serde_json::json!({ "byteLength": byte_len })),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn create_app_data_asset_staging_directory(
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    let started_at = Instant::now();
    let result: Result<String, String> = (|| {
        let root = app_data_asset_root(&app_handle)?;
        let staging_parent = ensure_app_data_asset_staging_parent(&root)?;

        for attempt in 0..100 {
            let staging_id = create_app_data_asset_staging_id(attempt);
            let staging_path = staging_parent.join(&staging_id);

            match fs::create_dir(&staging_path) {
                Ok(()) => return Ok(staging_id),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error.to_string()),
            }
        }

        Err("Could not create app data asset staging directory".to_string())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "create_app_data_asset_staging_directory",
            started_at,
            error,
            None,
        );
    }

    result
}

#[tauri::command]
pub(crate) fn write_app_data_staged_asset_file(
    app_handle: tauri::AppHandle,
    staging_id: String,
    path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let started_at = Instant::now();
    let byte_len = bytes.len();
    let result: Result<(), String> = (|| {
        if bytes.is_empty()
            || bytes.len() as u64 > MAX_APP_DATA_ASSET_FILE_BYTES
            || !is_safe_app_data_asset_path(&path)
            || !is_safe_app_data_asset_staging_id(&staging_id)
        {
            return Err("Invalid app data staged asset path or empty asset payload".to_string());
        }

        let root = app_data_asset_root(&app_handle)?;
        let staged_path = resolve_app_data_staged_asset_write_path(&root, &staging_id, &path)?;
        fs::write(&staged_path, bytes).map_err(|error| error.to_string())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "write_app_data_staged_asset_file",
            started_at,
            error,
            Some(serde_json::json!({ "byteLength": byte_len })),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn commit_app_data_staged_asset_file(
    app_handle: tauri::AppHandle,
    staging_id: String,
    path: String,
) -> Result<String, String> {
    let started_at = Instant::now();
    let result: Result<String, String> = (|| {
        if !is_safe_app_data_asset_path(&path) || !is_safe_app_data_asset_staging_id(&staging_id) {
            return Err("Invalid app data staged asset path".to_string());
        }

        let root = app_data_asset_root(&app_handle)?;
        let asset_path = commit_app_data_staged_asset_path(&root, &staging_id, &path)?;

        Ok(asset_path.to_string_lossy().into_owned())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "commit_app_data_staged_asset_file",
            started_at,
            error,
            None,
        );
    }

    result
}

#[tauri::command]
pub(crate) fn delete_app_data_asset_staging_directory(
    app_handle: tauri::AppHandle,
    staging_id: String,
) -> Result<(), String> {
    let started_at = Instant::now();
    let result: Result<(), String> = (|| {
        if !is_safe_app_data_asset_staging_id(&staging_id) {
            return Err("Invalid app data asset staging id".to_string());
        }

        let root = app_data_asset_root(&app_handle)?;
        let staging_path = root
            .join(APP_DATA_ASSET_STAGING_DIRECTORY)
            .join(&staging_id);
        ensure_app_data_asset_staging_parent(&root)?;

        if staging_path
            .symlink_metadata()
            .map(|metadata| metadata.file_type().is_symlink())
            .unwrap_or(false)
        {
            return Err("App data asset staging directory must not be a symlink".to_string());
        }

        if staging_path.exists() {
            fs::remove_dir_all(&staging_path).map_err(|error| error.to_string())?;
        }
        remove_empty_app_data_asset_parent_dirs(&root, staging_path.parent());

        Ok(())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "delete_app_data_asset_staging_directory",
            started_at,
            error,
            None,
        );
    }

    result
}

#[tauri::command]
pub(crate) fn delete_app_data_asset_file(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<(), String> {
    let started_at = Instant::now();
    let result: Result<(), String> = (|| {
        if !is_safe_app_data_asset_path(&path) {
            return Err("Invalid app data asset path".to_string());
        }

        let root = app_data_asset_root(&app_handle)?;
        let asset_path = resolve_app_data_asset_delete_path(&root, &path)?;

        if let Some(asset_path) = asset_path {
            fs::remove_file(&asset_path).map_err(|error| error.to_string())?;
            remove_empty_app_data_asset_parent_dirs(&root, asset_path.parent());
        }

        Ok(())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "delete_app_data_asset_file",
            started_at,
            error,
            None,
        );
    }

    result
}

#[tauri::command]
pub(crate) fn read_app_data_asset_file(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<Response, String> {
    let started_at = Instant::now();
    let result: Result<Response, String> = (|| {
        if !is_safe_app_data_asset_path(&path) {
            return Err("Invalid app data asset path".to_string());
        }

        let root = app_data_asset_root(&app_handle)?;
        let asset_path = resolve_app_data_asset_read_path(&root, &path)?;

        let bytes = fs::read(asset_path).map_err(|error| error.to_string())?;
        Ok(Response::new(bytes))
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "read_app_data_asset_file",
            started_at,
            error,
            None,
        );
    }

    result
}

#[tauri::command]
pub(crate) fn resolve_app_data_asset_file_path(
    app_handle: tauri::AppHandle,
    path: String,
) -> Result<String, String> {
    let started_at = Instant::now();
    let result: Result<String, String> = (|| {
        if !is_safe_app_data_asset_path(&path) {
            return Err("Invalid app data asset path".to_string());
        }

        let root = app_data_asset_root(&app_handle)?;
        let asset_path = resolve_app_data_asset_read_path(&root, &path)?;
        Ok(asset_path.to_string_lossy().into_owned())
    })();

    if let Err(error) = &result {
        record_app_data_asset_command_diagnostic(
            "resolve_app_data_asset_file_path",
            started_at,
            error,
            None,
        );
    }

    result
}

fn record_app_data_asset_command_diagnostic(
    command: &str,
    started_at: Instant,
    error: &str,
    payload: Option<serde_json::Value>,
) {
    diagnostics::append_native_command_failure_diagnostic(
        "app-data-asset-command",
        "app data asset command failed",
        command,
        started_at,
        error,
        classify_app_data_asset_error(error),
        payload,
    );
}

fn classify_app_data_asset_error(error: &str) -> &'static str {
    if error.starts_with("Invalid app data") {
        "invalid-input"
    } else if error.contains("symlink") || error.contains("escaped") {
        "unsafe-path"
    } else if error.contains("not found") {
        "not-found"
    } else if error.contains("too large") || error.contains("empty asset payload") {
        "invalid-size"
    } else {
        "io"
    }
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

fn create_app_data_asset_staging_id(attempt: u8) -> String {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);

    format!("stage-{}-{}-{}", timestamp, std::process::id(), attempt)
}

fn is_safe_app_data_asset_staging_id(staging_id: &str) -> bool {
    !staging_id.is_empty()
        && staging_id.len() <= 128
        && staging_id.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '~' | '-')
        })
        && !staging_id.contains("..")
}

fn ensure_app_data_asset_staging_parent(root: &Path) -> Result<PathBuf, String> {
    fs::create_dir_all(root).map_err(|error| error.to_string())?;

    let staging_parent = root.join(APP_DATA_ASSET_STAGING_DIRECTORY);
    match staging_parent.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data asset staging directory must not be a symlink".to_string());
        }
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => return Err("App data asset staging path must be a directory".to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir(&staging_parent).map_err(|error| error.to_string())?;
        }
        Err(error) => return Err(error.to_string()),
    }

    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let canonical_staging_parent = staging_parent
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_staging_parent.starts_with(&canonical_root) {
        return Err("App data asset staging directory escaped the asset root".to_string());
    }

    Ok(staging_parent)
}

fn ensure_app_data_asset_staging_root(root: &Path, staging_id: &str) -> Result<PathBuf, String> {
    if !is_safe_app_data_asset_staging_id(staging_id) {
        return Err("Invalid app data asset staging id".to_string());
    }

    let staging_parent = ensure_app_data_asset_staging_parent(root)?;
    let staging_root = staging_parent.join(staging_id);

    match staging_root.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data asset staging directory must not be a symlink".to_string());
        }
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => return Err("App data asset staging path must be a directory".to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            fs::create_dir(&staging_root).map_err(|error| error.to_string())?;
        }
        Err(error) => return Err(error.to_string()),
    }

    let canonical_staging_parent = staging_parent
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let canonical_staging_root = staging_root
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_staging_root.starts_with(&canonical_staging_parent) {
        return Err("App data asset staging directory escaped the staging root".to_string());
    }

    Ok(staging_root)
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

fn resolve_app_data_staged_asset_write_path(
    root: &Path,
    staging_id: &str,
    path: &str,
) -> Result<PathBuf, String> {
    if !is_safe_app_data_asset_staging_id(staging_id) || !is_safe_app_data_asset_path(path) {
        return Err("Invalid app data staged asset path".to_string());
    }

    let staging_root = ensure_app_data_asset_staging_root(root, staging_id)?;
    let staged_path = staging_root.join(path);
    let parent = staged_path
        .parent()
        .ok_or_else(|| "Invalid app data staged asset parent".to_string())?;

    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let canonical_staging_root = staging_root
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let canonical_parent = parent.canonicalize().map_err(|error| error.to_string())?;
    if !canonical_parent.starts_with(&canonical_staging_root) {
        return Err("App data staged asset path escaped the staging root".to_string());
    }

    if staged_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("App data staged asset path must not be a symlink".to_string());
    }

    Ok(staged_path)
}

fn commit_app_data_staged_asset_path(
    root: &Path,
    staging_id: &str,
    path: &str,
) -> Result<PathBuf, String> {
    if !is_safe_app_data_asset_staging_id(staging_id) || !is_safe_app_data_asset_path(path) {
        return Err("Invalid app data staged asset path".to_string());
    }

    let staging_root = ensure_app_data_asset_staging_root(root, staging_id)?;
    let staged_path = staging_root.join(path);

    match staged_path.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data staged asset path must not be a symlink".to_string());
        }
        Ok(metadata) if metadata.is_file() => {}
        Ok(_) => return Err("App data staged asset file was not found".to_string()),
        Err(error) => return Err(error.to_string()),
    }

    let canonical_staging_root = staging_root
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let canonical_staged_path = staged_path
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_staged_path.starts_with(&canonical_staging_root) {
        return Err("App data staged asset path escaped the staging root".to_string());
    }

    let asset_path = resolve_app_data_asset_write_path(root, path)?;
    fs::rename(&staged_path, &asset_path).map_err(|error| error.to_string())?;
    if staging_root.exists() {
        fs::remove_dir_all(&staging_root).map_err(|error| error.to_string())?;
    }
    remove_empty_app_data_asset_parent_dirs(root, staging_root.parent());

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

fn resolve_app_data_asset_delete_path(root: &Path, path: &str) -> Result<Option<PathBuf>, String> {
    let canonical_root = root.canonicalize().map_err(|error| error.to_string())?;
    let asset_path = root.join(path);

    match asset_path.symlink_metadata() {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err("App data asset path must not be a symlink".to_string());
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(None);
        }
        Err(error) => return Err(error.to_string()),
    }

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

    Ok(Some(canonical_asset_path))
}

fn remove_empty_app_data_asset_parent_dirs(root: &Path, parent: Option<&Path>) {
    let Ok(canonical_root) = root.canonicalize() else {
        return;
    };
    let mut current_parent = parent.map(Path::to_path_buf);

    while let Some(directory) = current_parent {
        if directory == canonical_root || !directory.starts_with(&canonical_root) {
            break;
        }

        match fs::remove_dir(&directory) {
            Ok(()) => {
                current_parent = directory.parent().map(Path::to_path_buf);
            }
            Err(_) => break,
        }
    }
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
    fn app_data_asset_delete_path_accepts_files_inside_root_and_cleans_empty_parents() {
        let root = create_test_root();
        let package_dir = root.join("imported").join("pkg-1");
        fs::create_dir_all(&package_dir).expect("package directory should be created");
        let asset_path = package_dir.join("idle.webp");
        fs::write(&asset_path, b"asset").expect("asset should be written");

        let resolved = resolve_app_data_asset_delete_path(&root, "imported/pkg-1/idle.webp")
            .expect("delete path should resolve")
            .expect("asset should exist");

        assert_eq!(
            resolved,
            asset_path
                .canonicalize()
                .expect("asset should canonicalize before deletion")
        );

        fs::remove_file(&resolved).expect("asset should be deleted");
        remove_empty_app_data_asset_parent_dirs(&root, resolved.parent());

        assert!(!package_dir.exists());
        assert!(!root.join("imported").exists());
        assert!(root.exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_delete_path_ignores_missing_files() {
        let root = create_test_root();

        let resolved = resolve_app_data_asset_delete_path(&root, "uploads/missing.webp")
            .expect("missing asset should not fail path resolution");

        assert!(resolved.is_none());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_delete_path_rejects_symlink_escape() {
        let root = create_test_root();
        let outside_file = root.with_file_name("z-pet-outside-delete-secret.webp");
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

        let result = resolve_app_data_asset_delete_path(&root, "uploads/idle.webp");

        assert!(result.is_err());
        assert!(outside_file.exists());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_staging_commit_moves_file_inside_root_and_cleans_staging() {
        let root = create_test_root();
        let staged_path =
            resolve_app_data_staged_asset_write_path(&root, "stage-1", "imported/pkg-1/idle.webp")
                .expect("staged asset path should resolve");
        fs::write(&staged_path, b"asset").expect("staged asset should be written");

        let committed_path =
            commit_app_data_staged_asset_path(&root, "stage-1", "imported/pkg-1/idle.webp")
                .expect("staged asset should commit");
        let final_path = root.join("imported").join("pkg-1").join("idle.webp");

        assert_eq!(committed_path, final_path);
        assert_eq!(
            fs::read(&final_path).expect("final asset should be readable"),
            b"asset"
        );
        assert!(!staged_path.exists());
        assert!(!root.join(".staging").join("stage-1").exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_staging_commit_rejects_symlink_escape() {
        let root = create_test_root();
        let outside_file = root.with_file_name("z-pet-outside-staging-secret.webp");
        fs::write(&outside_file, b"secret").expect("outside file should be written");
        let staged_dir = root.join(".staging").join("stage-1").join("uploads");
        fs::create_dir_all(&staged_dir).expect("staged directory should be created");
        let symlink_path = staged_dir.join("idle.webp");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        let result = commit_app_data_staged_asset_path(&root, "stage-1", "uploads/idle.webp");

        assert!(result.is_err());
        assert!(outside_file.exists());
        assert!(!root.join("uploads").join("idle.webp").exists());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_data_asset_staging_write_rejects_symlinked_staging_root() {
        let root = create_test_root();
        let outside_dir = root.with_file_name("z-pet-outside-staging-root");
        fs::create_dir_all(&outside_dir).expect("outside staging root should be created");
        let staging_parent = root.join(".staging");
        fs::create_dir_all(&staging_parent).expect("staging parent should be created");
        let staging_symlink = staging_parent.join("stage-1");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_dir, &staging_symlink)
            .expect("staging symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(&outside_dir, &staging_symlink)
            .expect("staging symlink should be created");

        let result =
            resolve_app_data_staged_asset_write_path(&root, "stage-1", "uploads/idle.webp");

        assert!(result.is_err());
        assert!(!outside_dir.join("uploads").join("idle.webp").exists());

        let _ = fs::remove_dir_all(outside_dir);
        let _ = fs::remove_dir_all(root);
    }
}
