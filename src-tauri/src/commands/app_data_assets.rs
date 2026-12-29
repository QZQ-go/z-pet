use std::{
    fs,
    path::{Component, Path, PathBuf},
    sync::Mutex,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tauri::ipc::{Request, Response};
use tauri::WebviewWindow;

use super::{binary_write, diagnostics, policy};

const APP_DATA_ASSET_INDEX_FILE: &str = "installed-assets.json";
const APP_DATA_ASSET_STAGING_DIRECTORY: &str = ".staging";

const MAX_APP_DATA_ASSET_FILE_BYTES: u64 = 25 * 1024 * 1024;
const MAX_APP_DATA_ASSET_INDEX_BYTES: usize = 8 * 1024 * 1024;
static ASSET_INDEX_WRITE_LOCK: Mutex<()> = Mutex::new(());

fn asset_store_owner(window: &WebviewWindow, command: &str) -> Result<(), String> {
    policy::require_command_window(window, command)
}

#[tauri::command]
pub(crate) fn read_app_data_asset_index(window: WebviewWindow) -> Result<Option<String>, String> {
    asset_store_owner(&window, "read_app_data_asset_index")?;
    let started_at = Instant::now();
    let result: Result<Option<String>, String> = (|| read_asset_index(&app_data_asset_root()?))();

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
    window: WebviewWindow,
    json: String,
    expected_revision: Option<u64>,
) -> Result<(), String> {
    asset_store_owner(&window, "write_app_data_asset_index")?;
    let started_at = Instant::now();
    let json_len = json.len();
    let result: Result<(), String> =
        (|| write_asset_index(&app_data_asset_root()?, &json, expected_revision))();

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

fn atomic_write_app_data_asset_file(path: &Path, contents: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid app data asset index parent".to_string())?;
    if path
        .symlink_metadata()
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("App data asset index must not be a symlink".to_string());
    }
    let mut temporary =
        tempfile::NamedTempFile::new_in(parent).map_err(|error| error.to_string())?;
    use std::io::Write;
    temporary
        .write_all(contents)
        .map_err(|error| error.to_string())?;
    temporary
        .as_file()
        .sync_all()
        .map_err(|error| error.to_string())?;
    temporary.persist(path).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    fs::File::open(parent)
        .and_then(|file| file.sync_all())
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn checked_asset_store_root(root: &Path) -> Result<(), String> {
    match root.symlink_metadata() {
        Ok(metadata) if metadata.is_dir() && !metadata.file_type().is_symlink() => Ok(()),
        Ok(_) => Err("App data asset root must be a directory without symlink".to_owned()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn ensure_private_asset_store_root(root: &Path) -> Result<(), String> {
    checked_asset_store_root(root)?;
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(root).map_err(|error| error.to_string())?;
    checked_asset_store_root(root)
}

fn parse_asset_index(json: &str) -> Result<serde_json::Value, String> {
    if json.len() > MAX_APP_DATA_ASSET_INDEX_BYTES {
        return Err("App data asset index is too large".to_owned());
    }
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|_| "App data asset index is corrupt".to_owned())?;
    if value.get("version") != Some(&serde_json::json!(1)) {
        return Err("App data asset index schema is unsupported".to_owned());
    }
    if !value.get("assets").is_some_and(serde_json::Value::is_array)
        || value
            .get("revision")
            .is_some_and(|r| r.as_u64().is_none_or(|r| r > 9_007_199_254_740_991))
    {
        return Err("App data asset index is corrupt".to_owned());
    }
    Ok(value)
}

fn read_asset_index(root: &Path) -> Result<Option<String>, String> {
    checked_asset_store_root(root)?;
    let path = root.join(APP_DATA_ASSET_INDEX_FILE);
    let metadata = match path.symlink_metadata() {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("App data asset index must be a regular file without symlink".to_owned());
    }
    if metadata.len() > MAX_APP_DATA_ASSET_INDEX_BYTES as u64 {
        return Err("App data asset index is too large".to_owned());
    }
    use std::io::Read;
    let mut json = String::new();
    fs::File::open(&path)
        .and_then(|file| {
            file.take(MAX_APP_DATA_ASSET_INDEX_BYTES as u64 + 1)
                .read_to_string(&mut json)
        })
        .map_err(|error| error.to_string())?;
    parse_asset_index(&json)?;
    Ok(Some(json))
}

fn write_asset_index(
    root: &Path,
    json: &str,
    expected_revision: Option<u64>,
) -> Result<(), String> {
    let expected_revision = expected_revision
        .ok_or_else(|| "App data asset index expected revision is required".to_owned())?;
    let mut value = parse_asset_index(json)?;
    let _guard = ASSET_INDEX_WRITE_LOCK
        .lock()
        .map_err(|_| "App data asset index lock failed".to_owned())?;
    let current = read_asset_index(root)?
        .map(|json| parse_asset_index(&json))
        .transpose()?;
    let revision = current
        .as_ref()
        .and_then(|value| value["revision"].as_u64())
        .unwrap_or(0);
    if expected_revision != revision {
        return Err(format!(
            "App data asset index revision conflict: current {revision}"
        ));
    }
    if revision >= 9_007_199_254_740_991 {
        return Err("App data asset index revision exhausted".to_owned());
    }
    value["revision"] = serde_json::json!(revision + 1);
    let bytes = serde_json::to_vec_pretty(&value).map_err(|error| error.to_string())?;
    if bytes.len() > MAX_APP_DATA_ASSET_INDEX_BYTES {
        return Err("App data asset index is too large".to_owned());
    }
    ensure_private_asset_store_root(root)?;
    atomic_write_app_data_asset_file(&root.join(APP_DATA_ASSET_INDEX_FILE), &bytes)
}

#[tauri::command]
pub(crate) fn write_app_data_asset_file(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<String, String> {
    asset_store_owner(&window, "write_app_data_asset_file")?;
    let path = binary_write::metadata(request.headers())?.path;
    let bytes = binary_write::bytes(request.body(), MAX_APP_DATA_ASSET_FILE_BYTES as usize)?;
    let started_at = Instant::now();
    let byte_len = bytes.len();
    let result: Result<String, String> = (|| {
        if !is_valid_asset_write(&path, byte_len) {
            return Err("Invalid app data asset path or empty asset payload".to_string());
        }

        let root = app_data_asset_root()?;
        let asset_path = resolve_app_data_asset_write_path(&root, &path)?;
        let parent = asset_path
            .parent()
            .ok_or_else(|| "Invalid app data asset parent".to_string())?;

        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        atomic_write_app_data_asset_file(&asset_path, &bytes)?;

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
    window: WebviewWindow,
) -> Result<String, String> {
    asset_store_owner(&window, "create_app_data_asset_staging_directory")?;
    let started_at = Instant::now();
    let result: Result<String, String> = (|| {
        let root = app_data_asset_root()?;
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
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<(), String> {
    asset_store_owner(&window, "write_app_data_staged_asset_file")?;
    let metadata = binary_write::metadata(request.headers())?;
    let path = metadata.path;
    let staging_id = metadata.staging_id.unwrap_or_default();
    let bytes = binary_write::bytes(request.body(), MAX_APP_DATA_ASSET_FILE_BYTES as usize)?;
    let started_at = Instant::now();
    let byte_len = bytes.len();
    let result: Result<(), String> = (|| {
        if !is_valid_asset_write(&path, byte_len) || !is_safe_app_data_asset_staging_id(&staging_id)
        {
            return Err("Invalid app data staged asset path or empty asset payload".to_string());
        }

        let root = app_data_asset_root()?;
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
    window: WebviewWindow,
    staging_id: String,
    path: String,
) -> Result<String, String> {
    asset_store_owner(&window, "commit_app_data_staged_asset_file")?;
    let started_at = Instant::now();
    let result: Result<String, String> = (|| {
        if !is_safe_app_data_asset_path(&path) || !is_safe_app_data_asset_staging_id(&staging_id) {
            return Err("Invalid app data staged asset path".to_string());
        }

        let root = app_data_asset_root()?;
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
    window: WebviewWindow,
    staging_id: String,
) -> Result<(), String> {
    asset_store_owner(&window, "delete_app_data_asset_staging_directory")?;
    let started_at = Instant::now();
    let result: Result<(), String> = (|| {
        if !is_safe_app_data_asset_staging_id(&staging_id) {
            return Err("Invalid app data asset staging id".to_string());
        }

        let root = app_data_asset_root()?;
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
    window: WebviewWindow,
    path: String,
) -> Result<(), String> {
    asset_store_owner(&window, "delete_app_data_asset_file")?;
    let started_at = Instant::now();
    let result: Result<(), String> = (|| {
        if !is_safe_app_data_asset_path(&path) {
            return Err("Invalid app data asset path".to_string());
        }

        let root = app_data_asset_root()?;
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
    window: WebviewWindow,
    path: String,
) -> Result<Response, String> {
    asset_store_owner(&window, "read_app_data_asset_file")?;
    let started_at = Instant::now();
    let result: Result<Response, String> = (|| {
        if !is_safe_app_data_asset_path(&path) {
            return Err("Invalid app data asset path".to_string());
        }

        let root = app_data_asset_root()?;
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
    window: WebviewWindow,
    path: String,
) -> Result<String, String> {
    asset_store_owner(&window, "resolve_app_data_asset_file_path")?;
    let started_at = Instant::now();
    let result: Result<String, String> = (|| {
        if !is_safe_app_data_asset_path(&path) {
            return Err("Invalid app data asset path".to_string());
        }

        let root = app_data_asset_root()?;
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
    if error.contains("revision conflict") {
        "revision-conflict"
    } else if error.contains("corrupt") {
        "corrupt"
    } else if error.contains("unsupported") {
        "unsupported-schema"
    } else if error.starts_with("Invalid app data") {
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

/// 用户安装与创建的素材属于 profile 的 canonical data（`<profile>/data/assets`，
/// ZP-2026-0181），不再是 Tauri application support 的子目录。
fn app_data_asset_root() -> Result<PathBuf, String> {
    crate::profile::Profile::detect()
        .map(|profile| profile.assets_root())
        .map_err(str::to_owned)
}

fn is_valid_asset_write(path: &str, byte_len: usize) -> bool {
    byte_len > 0
        && byte_len as u64 <= MAX_APP_DATA_ASSET_FILE_BYTES
        && is_safe_app_data_asset_path(path)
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
    ensure_private_asset_store_root(root)?;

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
    ensure_private_asset_store_root(root)?;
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
    checked_asset_store_root(root)?;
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
    checked_asset_store_root(root)?;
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
    fn asset_write_rejects_empty_oversize_and_unsafe_targets() {
        let limit = MAX_APP_DATA_ASSET_FILE_BYTES as usize;
        assert!(is_valid_asset_write("uploads/idle.webp", limit));
        assert!(!is_valid_asset_write("uploads/idle.webp", 0));
        assert!(!is_valid_asset_write("uploads/idle.webp", limit + 1));
        for path in [
            "../idle.webp",
            "/idle.webp",
            "uploads/idle.jpg",
            "idle\0.webp",
        ] {
            assert!(!is_valid_asset_write(path, 1));
        }
        for id in ["", "../stage-1", "stage 1", "stage/1"] {
            assert!(!is_safe_app_data_asset_staging_id(id));
        }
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

    #[test]
    fn atomic_index_replacement_survives_existing_content_and_cleans_temp() {
        let root = create_test_root();
        let path = root.join(APP_DATA_ASSET_INDEX_FILE);
        fs::write(&path, b"old").expect("old index");
        atomic_write_app_data_asset_file(&path, br#"{"version":1,"assets":[]}"#)
            .expect("atomic replacement");
        assert_eq!(
            fs::read_to_string(&path).expect("index"),
            r#"{"version":1,"assets":[]}"#
        );
        assert!(!root
            .join(format!(
                ".{}.tmp-{}",
                APP_DATA_ASSET_INDEX_FILE,
                std::process::id()
            ))
            .exists());
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn atomic_index_replacement_rejects_symlink() {
        let root = create_test_root();
        let outside = root.with_file_name("z-pet-index-outside");
        fs::write(&outside, b"keep").expect("outside");
        let path = root.join(APP_DATA_ASSET_INDEX_FILE);
        std::os::unix::fs::symlink(&outside, &path).expect("symlink");
        assert!(atomic_write_app_data_asset_file(&path, b"overwrite").is_err());
        assert_eq!(fs::read(&outside).expect("outside"), b"keep");
        let _ = fs::remove_file(outside);
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn asset_root_first_install_and_staging_create_private_directories() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().expect("tempdir");
        let direct_root = directory.path().join("direct-assets");
        let asset_path =
            resolve_app_data_asset_write_path(&direct_root, "uploads/first-version.webp")
                .expect("first image path");
        atomic_write_app_data_asset_file(&asset_path, b"image").expect("first image");
        assert_eq!(
            fs::metadata(&direct_root).unwrap().permissions().mode() & 0o777,
            0o700
        );
        assert_eq!(
            fs::metadata(&asset_path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        let staged_root = directory.path().join("staged-assets");
        ensure_app_data_asset_staging_root(&staged_root, "stage-1").expect("first staging");
        assert_eq!(
            fs::metadata(staged_root).unwrap().permissions().mode() & 0o777,
            0o700
        );
    }

    #[cfg(unix)]
    #[test]
    fn asset_root_symlink_blocks_file_and_staging_access_without_side_effects() {
        let directory = tempfile::tempdir().expect("tempdir");
        let outside = directory.path().join("outside");
        fs::create_dir(&outside).expect("outside");
        fs::write(outside.join("keep.webp"), b"keep").expect("outside image");
        let root = directory.path().join("pet-assets");
        std::os::unix::fs::symlink(&outside, &root).expect("root symlink");
        assert!(resolve_app_data_asset_write_path(&root, "uploads/new.webp").is_err());
        assert!(resolve_app_data_asset_read_path(&root, "keep.webp").is_err());
        assert!(resolve_app_data_asset_delete_path(&root, "keep.webp").is_err());
        assert!(ensure_app_data_asset_staging_root(&root, "stage-1").is_err());
        assert_eq!(fs::read(outside.join("keep.webp")).unwrap(), b"keep");
        assert_eq!(fs::read_dir(outside).unwrap().count(), 1);
    }

    #[test]
    fn asset_index_cas_keeps_one_concurrent_writer_and_survives_restart() {
        let directory = tempfile::tempdir().expect("tempdir");
        let root = directory.path().to_path_buf();
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let handles: Vec<_> = (0..2)
            .map(|id| {
                let root = root.clone();
                let barrier = barrier.clone();
                std::thread::spawn(move || {
                    barrier.wait();
                    write_asset_index(
                        &root,
                        &format!(r#"{{"version":1,"assets":[{{"id":{id}}}]}}"#),
                        Some(0),
                    )
                })
            })
            .collect();
        let results: Vec<_> = handles
            .into_iter()
            .map(|handle| handle.join().expect("writer"))
            .collect();
        assert_eq!(results.iter().filter(|result| result.is_ok()).count(), 1);
        assert!(results
            .iter()
            .filter_map(|result| result.as_ref().err())
            .all(|error| error.contains("revision conflict")));
        let persisted = read_asset_index(&root)
            .expect("read after restart")
            .expect("index");
        assert_eq!(parse_asset_index(&persisted).expect("parse")["revision"], 1);
        write_asset_index(&root, r#"{"version":1,"assets":[]}"#, Some(1)).expect("next commit");
        assert_eq!(
            parse_asset_index(&read_asset_index(&root).expect("read").expect("index"))
                .expect("parse")["revision"],
            2
        );
    }

    #[test]
    fn asset_index_rejects_invalid_state_size_and_revision_without_overwrite() {
        let directory = tempfile::tempdir().expect("tempdir");
        let root = directory.path();
        let path = root.join(APP_DATA_ASSET_INDEX_FILE);
        assert!(write_asset_index(root, r#"{"version":1,"assets":[]}"#, None).is_err());
        for body in [
            "broken",
            r#"{"version":2,"assets":[]}"#,
            r#"{"version":1,"assets":[],"revision":-1}"#,
        ] {
            fs::write(&path, body).expect("invalid source");
            assert!(read_asset_index(root).is_err());
            assert!(write_asset_index(root, r#"{"version":1,"assets":[]}"#, Some(0)).is_err());
            assert_eq!(fs::read_to_string(&path).expect("source preserved"), body);
        }
        fs::remove_file(&path).expect("remove invalid source");
        assert!(write_asset_index(
            root,
            &" ".repeat(MAX_APP_DATA_ASSET_INDEX_BYTES + 1),
            Some(0)
        )
        .unwrap_err()
        .contains("too large"));
        assert!(!path.exists());
    }

    #[test]
    fn asset_index_ignores_interrupted_temp_and_replace_failure_preserves_source() {
        let directory = tempfile::tempdir().expect("tempdir");
        let root = directory.path();
        write_asset_index(root, r#"{"version":1,"assets":[]}"#, Some(0)).expect("initialize");
        fs::write(
            root.join(".installed-assets.json.interrupted"),
            b"half-json",
        )
        .expect("interrupted temp");
        assert_eq!(
            parse_asset_index(&read_asset_index(root).expect("read").expect("index"))
                .expect("parse")["revision"],
            1
        );
        let source = fs::read(root.join(APP_DATA_ASSET_INDEX_FILE)).expect("source");
        let blocker = root.join("directory-target");
        fs::create_dir(&blocker).expect("block replacement");
        assert!(atomic_write_app_data_asset_file(&blocker, b"new").is_err());
        assert_eq!(
            fs::read(root.join(APP_DATA_ASSET_INDEX_FILE)).expect("source"),
            source
        );
    }

    #[cfg(unix)]
    #[test]
    fn asset_index_sets_private_permissions_and_rejects_root_symlink() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().expect("tempdir");
        let root = directory.path().join("assets");
        write_asset_index(&root, r#"{"version":1,"assets":[]}"#, Some(0)).expect("write");
        assert_eq!(
            fs::metadata(root.join(APP_DATA_ASSET_INDEX_FILE))
                .expect("metadata")
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
        let linked = directory.path().join("linked");
        std::os::unix::fs::symlink(&root, &linked).expect("root symlink");
        assert!(read_asset_index(&linked).is_err());
        assert!(write_asset_index(&linked, r#"{"version":1,"assets":[]}"#, Some(1)).is_err());
    }
}
