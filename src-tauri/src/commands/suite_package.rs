#[cfg(unix)]
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::{
    fs::{self, File},
    io::Read,
    path::{Component, Path, PathBuf},
    time::Instant,
};

use serde::Serialize;
use tauri::{ipc::Response, Manager, WebviewWindow};

use super::{diagnostics, policy};

const MAX_SUITE_PACKAGE_FILE_BYTES: usize = 100 * 1024 * 1024;
const ALLOWED_DIRECTORY_ENTRY_ROOTS: [&str; 2] = ["assets", "thumbnails"];
const IGNORED_DIRECTORY_METADATA_FILES: [&str; 2] = [".DS_Store", ".localized"];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SuitePackageDirectoryEntry {
    path: String,
    bytes: Vec<u8>,
}

#[tauri::command]
pub(crate) fn write_suite_package_file(
    window: WebviewWindow,
    path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    policy::require_window_label(&window, &["pet-console"], "write_suite_package_file")?;
    policy::require_selected_path(&window, Path::new(&path))?;
    write_suite_package_file_at_path(path, bytes)
}

fn write_suite_package_file_at_path(path: String, bytes: Vec<u8>) -> Result<(), String> {
    let started_at = Instant::now();
    let byte_len = bytes.len();
    let result: Result<(), String> = (|| {
        let package_path = resolve_suite_package_write_path(&path, byte_len)?;
        fs::write(package_path, bytes).map_err(|error| error.to_string())
    })();

    if let Err(error) = &result {
        record_suite_package_command_diagnostic(
            "write_suite_package_file",
            started_at,
            error,
            Some(byte_len),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn read_suite_package_file(
    window: WebviewWindow,
    path: String,
) -> Result<Response, String> {
    let path = normalize_package_path_separators(path);
    policy::require_window_label(
        &window,
        &[
            "main",
            "pet-console",
            "pet-chat",
            "pet-story",
            "pet-gallery-preview",
        ],
        "read_suite_package_file",
    )?;
    authorize_package_read_path(&window, &path)?;
    let started_at = Instant::now();
    let result: Result<Response, String> = (|| {
        let package_path = resolve_suite_package_read_path(&path)?;
        let bytes = fs::read(package_path).map_err(|error| error.to_string())?;
        Ok(Response::new(bytes))
    })();

    if let Err(error) = &result {
        record_suite_package_command_diagnostic("read_suite_package_file", started_at, error, None);
    }

    result
}

#[tauri::command]
pub(crate) fn read_suite_package_directory(
    window: WebviewWindow,
    path: String,
) -> Result<Vec<SuitePackageDirectoryEntry>, String> {
    let path = normalize_package_path_separators(path);
    policy::require_window_label(
        &window,
        &["main", "pet-console", "pet-chat"],
        "read_suite_package_directory",
    )?;
    authorize_package_read_path(&window, &path)?;
    let started_at = Instant::now();
    let result: Result<Vec<SuitePackageDirectoryEntry>, String> = (|| {
        let package_path = resolve_suite_package_directory_path(&path)?;
        read_suite_package_directory_entries(&package_path)
    })();

    if let Err(error) = &result {
        record_suite_package_command_diagnostic(
            "read_suite_package_directory",
            started_at,
            error,
            None,
        );
    }

    result
}

/// ZP-2026-0153：安装入口需要区分文件包与目录包，而不必先读取整个载荷。
#[tauri::command]
pub(crate) fn suite_package_source_kind(
    window: WebviewWindow,
    path: String,
) -> Result<String, String> {
    let path = normalize_package_path_separators(path);
    policy::require_window_label(
        &window,
        &["main", "pet-console", "pet-chat", "pet-lab"],
        "suite_package_source_kind",
    )?;
    authorize_package_read_path(&window, &path)?;
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid suite package path".to_string());
    }
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.is_dir() {
        Ok("directory".to_string())
    } else if metadata.is_file() {
        Ok("file".to_string())
    } else {
        Err("Invalid suite package path".to_string())
    }
}

pub(crate) fn normalize_package_path_separators(path: String) -> String {
    // Renderer joins use '/', including after a canonical Windows \\?\ root.
    // Verbatim paths require backslashes. Normalize before both authorization
    // and I/O so the same file still passes the existing scope/hash checks.
    #[cfg(windows)]
    {
        path.replace('/', "\\")
    }
    #[cfg(not(windows))]
    {
        path
    }
}

fn authorize_package_read_path(window: &WebviewWindow, path: &str) -> Result<(), String> {
    let candidate = Path::new(path);
    if window.label() == "pet-chat"
        && super::assistant::verify_inbox_package_path(window.app_handle(), candidate).is_ok()
    {
        return Ok(());
    }
    // ZP-2026-0153：安装 job 的不可变快照由 main 执行器读取。
    if super::install_jobs::verify_job_payload_path(window.app_handle(), candidate).is_ok() {
        return Ok(());
    }
    policy::require_selected_path(window, candidate)
}

fn record_suite_package_command_diagnostic(
    command: &str,
    started_at: Instant,
    error: &str,
    byte_len: Option<usize>,
) {
    let mut payload = serde_json::Map::new();

    if let Some(byte_len) = byte_len {
        payload.insert("byteLength".to_string(), serde_json::json!(byte_len));
    }

    diagnostics::append_native_command_failure_diagnostic(
        "suite-package-command",
        "suite package command failed",
        command,
        started_at,
        error,
        classify_suite_package_error(error),
        Some(serde_json::Value::Object(payload)),
    );
}

fn classify_suite_package_error(error: &str) -> &'static str {
    if error.starts_with("Invalid suite package") {
        "invalid-input"
    } else if error.contains("must end with .zpet") || error.contains("must end with .zpet or .zip")
    {
        "invalid-extension"
    } else if error.contains("symlink") || error.contains("escaped") {
        "unsafe-path"
    } else if error.contains("not found") {
        "not-found"
    } else {
        "io"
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
    if !is_supported_suite_package_import_extension(package_path) {
        return Err("Suite package import path must end with .zpet or .zip".to_string());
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

fn resolve_suite_package_directory_path(path: &str) -> Result<PathBuf, String> {
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid suite package directory path".to_string());
    }

    let package_path = Path::new(path);
    let metadata = package_path.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_dir() {
        return Err("Invalid suite package directory".to_string());
    }

    if package_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Suite package directory path must not be a symlink".to_string());
    }

    package_path
        .canonicalize()
        .map_err(|error| error.to_string())
}

fn is_supported_suite_package_import_extension(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|extension| extension.to_str())
            .map(|extension| extension.to_ascii_lowercase()),
        Some(extension) if extension == "zpet" || extension == "zip"
    )
}

fn read_suite_package_directory_entries(
    package_path: &Path,
) -> Result<Vec<SuitePackageDirectoryEntry>, String> {
    validate_package_directory_root_entries(package_path)?;

    let mut entries = Vec::new();
    read_allowed_package_file(package_path, Path::new("manifest.json"), &mut entries)?;

    for root in ALLOWED_DIRECTORY_ENTRY_ROOTS {
        let directory = package_path.join(root);
        if !directory.exists() {
            continue;
        }

        validate_package_directory_child(package_path, Path::new(root))?;
        read_package_directory_recursive(package_path, Path::new(root), &mut entries)?;
    }

    if entries.is_empty() {
        return Err("Invalid suite package directory".to_string());
    }

    Ok(entries)
}

fn validate_package_directory_root_entries(package_path: &Path) -> Result<(), String> {
    for entry in fs::read_dir(package_path).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_name = entry.file_name();
        let root_name = file_name
            .to_str()
            .ok_or_else(|| "Invalid suite package directory entry".to_string())?;

        if is_ignored_package_directory_metadata_file(root_name) {
            continue;
        }

        if root_name != "manifest.json" && !ALLOWED_DIRECTORY_ENTRY_ROOTS.contains(&root_name) {
            return Err("Invalid suite package directory entry".to_string());
        }

        validate_package_directory_child(package_path, Path::new(root_name))?;
    }

    Ok(())
}

fn read_package_directory_recursive(
    package_path: &Path,
    relative_directory: &Path,
    entries: &mut Vec<SuitePackageDirectoryEntry>,
) -> Result<(), String> {
    let directory = package_path.join(relative_directory);
    let mut has_child = false;
    for entry in fs::read_dir(&directory).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_name = entry.file_name();
        if is_ignored_package_directory_metadata_file_name(&file_name) {
            continue;
        }

        has_child = true;
        let relative_path = relative_directory.join(file_name);
        let metadata = validate_package_directory_child(package_path, &relative_path)?;

        if metadata.is_dir() {
            read_package_directory_recursive(package_path, &relative_path, entries)?;
        } else if metadata.is_file() {
            read_allowed_package_file(package_path, &relative_path, entries)?;
        } else {
            return Err("Suite package directory contains a special file".to_string());
        }
    }

    if !has_child {
        return Err("Suite package directory contains an empty directory".to_string());
    }

    Ok(())
}

fn validate_package_directory_child(
    package_path: &Path,
    relative_path: &Path,
) -> Result<fs::Metadata, String> {
    let normalized_path = normalize_package_directory_entry_path(relative_path)?;
    if !is_allowed_package_directory_entry_path(&normalized_path) {
        return Err("Invalid suite package directory entry".to_string());
    }

    let full_path = package_path.join(&normalized_path);
    let symlink_metadata = full_path
        .symlink_metadata()
        .map_err(|error| error.to_string())?;
    if symlink_metadata.file_type().is_symlink() {
        return Err("Suite package directory entries must not be symlinks".to_string());
    }

    if is_hardlink(&symlink_metadata) {
        return Err("Suite package directory entries must not be hardlinks".to_string());
    }

    let canonical_path = full_path
        .canonicalize()
        .map_err(|error| error.to_string())?;
    if !canonical_path.starts_with(package_path) {
        return Err("Suite package directory entry escaped package root".to_string());
    }

    Ok(symlink_metadata)
}

fn read_allowed_package_file(
    package_path: &Path,
    relative_path: &Path,
    entries: &mut Vec<SuitePackageDirectoryEntry>,
) -> Result<(), String> {
    validate_package_directory_child(package_path, relative_path)?;
    let normalized_path = normalize_package_directory_entry_path(relative_path)?;
    let full_path = package_path.join(&normalized_path);
    let mut file = open_package_directory_file_without_following_symlinks(&full_path)?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() == 0 {
        return Err("Invalid suite package directory file".to_string());
    }
    if is_hardlink(&metadata) {
        return Err("Suite package directory entries must not be hardlinks".to_string());
    }

    let byte_len = usize::try_from(metadata.len())
        .map_err(|_| "Invalid suite package directory file".to_string())?;
    if byte_len > MAX_SUITE_PACKAGE_FILE_BYTES {
        return Err("Invalid suite package directory file".to_string());
    }

    let bytes = read_bounded_package_directory_file(&mut file, byte_len)?;
    entries.push(SuitePackageDirectoryEntry {
        path: normalized_path
            .to_str()
            .ok_or_else(|| "Invalid suite package directory entry".to_string())?
            .replace('\\', "/"),
        bytes,
    });

    let total_bytes = entries
        .iter()
        .try_fold(0usize, |total, entry| total.checked_add(entry.bytes.len()))
        .ok_or_else(|| "Invalid suite package directory".to_string())?;
    if total_bytes > MAX_SUITE_PACKAGE_FILE_BYTES {
        return Err("Invalid suite package directory".to_string());
    }

    Ok(())
}

fn read_bounded_package_directory_file(
    file: &mut File,
    expected_len: usize,
) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::with_capacity(expected_len);
    let byte_limit = u64::try_from(expected_len)
        .map_err(|_| "Invalid suite package directory file".to_string())?
        .saturating_add(1);
    let read_len = file
        .take(byte_limit)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;

    if read_len != expected_len || bytes.len() != expected_len {
        return Err("Invalid suite package directory file".to_string());
    }

    Ok(bytes)
}

#[cfg(unix)]
fn open_package_directory_file_without_following_symlinks(path: &Path) -> Result<File, String> {
    fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
        .map_err(|error| error.to_string())
}

#[cfg(not(unix))]
fn open_package_directory_file_without_following_symlinks(path: &Path) -> Result<File, String> {
    File::open(path).map_err(|error| error.to_string())
}

fn normalize_package_directory_entry_path(relative_path: &Path) -> Result<PathBuf, String> {
    let mut normalized = PathBuf::new();
    for component in relative_path.components() {
        match component {
            Component::Normal(segment) => normalized.push(segment),
            _ => return Err("Invalid suite package directory entry".to_string()),
        }
    }

    if normalized.as_os_str().is_empty() {
        return Err("Invalid suite package directory entry".to_string());
    }

    Ok(normalized)
}

fn is_allowed_package_directory_entry_path(relative_path: &Path) -> bool {
    if relative_path == Path::new("manifest.json") {
        return true;
    }

    relative_path
        .components()
        .next()
        .and_then(|component| match component {
            Component::Normal(segment) => segment.to_str(),
            _ => None,
        })
        .map(|root| ALLOWED_DIRECTORY_ENTRY_ROOTS.contains(&root))
        .unwrap_or(false)
}

#[cfg(unix)]
fn is_hardlink(metadata: &fs::Metadata) -> bool {
    metadata.is_file() && metadata.nlink() > 1
}

#[cfg(not(unix))]
fn is_hardlink(_metadata: &fs::Metadata) -> bool {
    false
}

fn is_ignored_package_directory_metadata_file_name(file_name: &std::ffi::OsStr) -> bool {
    file_name
        .to_str()
        .map(is_ignored_package_directory_metadata_file)
        .unwrap_or(false)
}

fn is_ignored_package_directory_metadata_file(file_name: &str) -> bool {
    IGNORED_DIRECTORY_METADATA_FILES.contains(&file_name)
        || (file_name.starts_with("._") && file_name.len() > 2)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::diagnostics::{
        diagnostics_list_recent_buffer_events, lock_diagnostic_tests,
    };
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);

    #[cfg(windows)]
    #[test]
    fn mixed_renderer_separators_preserve_windows_namespace_for_real_package_reads() {
        let root = tempfile::tempdir().unwrap();
        let canonical = root.path().canonicalize().unwrap();
        let package = canonical.join("pet.zpet");
        fs::write(&package, b"scoped package").unwrap();
        let renderer_path = format!("{}/pet.zpet", canonical.to_str().unwrap());
        let normalized = normalize_package_path_separators(renderer_path);
        let resolved = resolve_suite_package_read_path(&normalized).unwrap();
        assert_eq!(resolved, package);
        assert_eq!(fs::read(resolved).unwrap(), b"scoped package");
        assert_eq!(
            normalize_package_path_separators(
                r"\\?\UNC\server\share/workspace/inbox/payload.zpet".to_owned()
            ),
            r"\\?\UNC\server\share\workspace\inbox\payload.zpet"
        );
    }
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
    fn suite_package_read_path_accepts_existing_zpet_and_zip_files() {
        let root = create_test_root();
        let package_path = root.join("pet.zpet");
        fs::write(&package_path, b"package").expect("package file should be written");
        let zip_path = root.join("pet.zip");
        fs::write(&zip_path, b"package").expect("zip package file should be written");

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

        let resolved_zip = resolve_suite_package_read_path(
            zip_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .expect("valid zip package should resolve");

        assert_eq!(
            resolved_zip,
            zip_path
                .canonicalize()
                .expect("zip package should canonicalize")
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

    #[test]
    fn suite_package_directory_read_returns_allowed_entries() {
        let root = create_test_root();
        fs::create_dir_all(root.join("assets")).expect("assets directory should be created");
        fs::create_dir_all(root.join("thumbnails"))
            .expect("thumbnails directory should be created");
        fs::write(root.join("manifest.json"), br#"{"format":"zpet"}"#)
            .expect("manifest should be written");
        fs::write(root.join("assets").join("idle.webp"), b"asset")
            .expect("asset should be written");
        fs::write(root.join("thumbnails").join("preview.webp"), b"preview")
            .expect("preview should be written");

        let entries = read_suite_package_directory_entries(
            &root.canonicalize().expect("test root should canonicalize"),
        )
        .expect("valid directory should read");

        let mut paths = entries
            .iter()
            .map(|entry| entry.path.as_str())
            .collect::<Vec<_>>();
        paths.sort_unstable();
        assert_eq!(
            paths,
            vec![
                "assets/idle.webp",
                "manifest.json",
                "thumbnails/preview.webp"
            ]
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_directory_read_rejects_extra_root_entries_and_empty_directories() {
        let root = create_test_root();
        fs::write(root.join("manifest.json"), br#"{"format":"zpet"}"#)
            .expect("manifest should be written");
        fs::write(root.join("README.md"), b"extra").expect("extra file should be written");

        assert!(read_suite_package_directory_entries(
            &root.canonicalize().expect("test root should canonicalize"),
        )
        .is_err());

        let _ = fs::remove_file(root.join("README.md"));
        fs::create_dir_all(root.join("assets").join("empty"))
            .expect("empty directory should be created");

        assert!(read_suite_package_directory_entries(
            &root.canonicalize().expect("test root should canonicalize"),
        )
        .is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_directory_read_ignores_finder_metadata_files() {
        let root = create_test_root();
        fs::create_dir_all(root.join("assets")).expect("assets directory should be created");
        fs::create_dir_all(root.join("thumbnails"))
            .expect("thumbnails directory should be created");
        fs::write(root.join("manifest.json"), br#"{"format":"zpet"}"#)
            .expect("manifest should be written");
        fs::write(root.join(".DS_Store"), b"finder")
            .expect("root finder metadata should be written");
        fs::write(root.join("._manifest.json"), b"appledouble")
            .expect("root appledouble metadata should be written");
        fs::write(root.join("assets").join("idle.webp"), b"asset")
            .expect("asset should be written");
        fs::write(root.join("assets").join(".DS_Store"), b"finder")
            .expect("asset finder metadata should be written");
        fs::write(root.join("assets").join("._idle.webp"), b"appledouble")
            .expect("asset appledouble metadata should be written");
        fs::write(root.join("thumbnails").join("preview.webp"), b"preview")
            .expect("preview should be written");
        fs::write(root.join("thumbnails").join(".localized"), b"localized")
            .expect("localized metadata should be written");

        let entries = read_suite_package_directory_entries(
            &root.canonicalize().expect("test root should canonicalize"),
        )
        .expect("valid directory with finder metadata should read");

        let mut paths = entries
            .iter()
            .map(|entry| entry.path.as_str())
            .collect::<Vec<_>>();
        paths.sort_unstable();
        assert_eq!(
            paths,
            vec![
                "assets/idle.webp",
                "manifest.json",
                "thumbnails/preview.webp"
            ]
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_directory_read_rejects_symlink_entries() {
        let root = create_test_root();
        fs::create_dir_all(root.join("assets")).expect("assets directory should be created");
        fs::write(root.join("manifest.json"), br#"{"format":"zpet"}"#)
            .expect("manifest should be written");

        let outside_file = root.with_file_name("z-pet-outside-directory-entry.webp");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        let symlink_path = root.join("assets").join("linked.webp");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        assert!(read_suite_package_directory_entries(
            &root.canonicalize().expect("test root should canonicalize"),
        )
        .is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn suite_package_directory_file_open_does_not_follow_symlinks() {
        let root = create_test_root();
        let outside_file = root.with_file_name("z-pet-outside-open-entry.webp");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        let symlink_path = root.join("linked.webp");

        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");

        assert!(open_package_directory_file_without_following_symlinks(&symlink_path).is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(unix)]
    #[test]
    fn suite_package_directory_read_rejects_hardlink_entries() {
        let root = create_test_root();
        fs::create_dir_all(root.join("assets")).expect("assets directory should be created");
        fs::write(root.join("manifest.json"), br#"{"format":"zpet"}"#)
            .expect("manifest should be written");
        let outside_file = root.with_file_name("z-pet-hardlink-source.webp");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        std::fs::hard_link(&outside_file, root.join("assets").join("idle.webp"))
            .expect("hardlink should be created");

        assert!(read_suite_package_directory_entries(
            &root.canonicalize().expect("test root should canonicalize"),
        )
        .is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_commands_record_low_sensitivity_failure_diagnostics() {
        let _guard = lock_diagnostic_tests();
        let root = create_test_root();
        let invalid_extension_path = root.join("pet.txt");

        let result = write_suite_package_file_at_path(
            invalid_extension_path
                .to_str()
                .expect("test path should be valid unicode")
                .to_string(),
            vec![1, 2, 3],
        );

        assert!(result.is_err());
        let events = diagnostics_list_recent_buffer_events(None);
        let event = events
            .iter()
            .rev()
            .find(|event| event.category == "suite-package-command")
            .expect("suite package command failure should be recorded");
        let serialized = serde_json::to_string(event).expect("event should serialize");

        assert_eq!(event.source, "tauri");
        assert_eq!(event.severity, "warn");
        assert_eq!(event.message, "suite package command failed");
        assert_eq!(
            event.reason.as_deref(),
            Some("Suite package export path must end with .zpet")
        );
        assert!(serialized.contains("\"command\":\"write_suite_package_file\""));
        assert!(serialized.contains("\"result\":\"error\""));
        assert!(serialized.contains("\"errorKind\":\"invalid-extension\""));
        assert!(serialized.contains("\"byteLength\":3"));
        assert!(!serialized.contains(
            invalid_extension_path
                .to_str()
                .expect("test path should be valid unicode")
        ));

        let _ = fs::remove_dir_all(root);
    }
}
