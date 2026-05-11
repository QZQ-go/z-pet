use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::ipc::Response;

const MAX_SUITE_PACKAGE_FILE_BYTES: usize = 100 * 1024 * 1024;

#[tauri::command]
pub(crate) fn write_suite_package_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    let package_path = resolve_suite_package_write_path(&path, bytes.len())?;
    fs::write(package_path, bytes).map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn read_suite_package_file(path: String) -> Result<Response, String> {
    let package_path = resolve_suite_package_read_path(&path)?;
    let bytes = fs::read(package_path).map_err(|error| error.to_string())?;
    Ok(Response::new(bytes))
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
