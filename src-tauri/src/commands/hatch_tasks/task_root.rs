use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

use tauri::Manager;

use super::constants::{HATCH_TASK_PACKAGE_FILE_NAME, HATCH_TASK_ROOT_DIRECTORY};

pub(super) fn create_hatch_task_id(
    pet_name: &str,
    description: &str,
    style: &str,
    attempt: u8,
) -> String {
    let modified = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let mut hasher = DefaultHasher::new();
    pet_name.hash(&mut hasher);
    description.hash(&mut hasher);
    style.hash(&mut hasher);
    modified.hash(&mut hasher);
    std::process::id().hash(&mut hasher);
    attempt.hash(&mut hasher);

    format!("hatch-{:016x}", hasher.finish())
}

pub(super) fn hatch_task_root(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|_| "Hatch task app data directory could not be resolved".to_string())?
        .join(HATCH_TASK_ROOT_DIRECTORY))
}

pub(super) fn reject_symlink_path(path: &Path, message: &str) -> Result<(), String> {
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(message.to_string());
    }

    Ok(())
}

pub(super) fn safe_hatch_task_segment(value: &str) -> String {
    value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_') {
                character
            } else {
                '-'
            }
        })
        .collect()
}

pub(super) fn is_safe_hatch_slot_id(slot_id: &str) -> bool {
    !slot_id.is_empty()
        && slot_id.len() <= 96
        && slot_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
}

pub(super) fn is_safe_hatch_task_id(task_id: &str) -> bool {
    task_id.starts_with("hatch-")
        && task_id.len() <= 96
        && task_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-')
}

pub(super) fn resolve_optional_run_directory(
    run_dir: &Path,
    relative_path: &str,
) -> Result<Option<PathBuf>, String> {
    let candidate = run_dir.join(relative_path);
    let metadata = match candidate.symlink_metadata() {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("Hatch task directory could not be inspected".to_string()),
    };

    if metadata.file_type().is_symlink() {
        return Err("Hatch task directory must not be a symlink".to_string());
    }
    if !metadata.is_dir() {
        return Err("Hatch task cleanup path must be a directory".to_string());
    }

    let canonical = candidate
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    if !canonical.starts_with(run_dir) {
        return Err("Hatch task directory escaped the run directory".to_string());
    }

    Ok(Some(canonical))
}

pub(super) fn resolve_required_run_file(
    run_dir: &Path,
    relative_path: &str,
) -> Result<PathBuf, String> {
    resolve_run_file(run_dir, relative_path, true)?
        .ok_or_else(|| "Hatch task file was not found".to_string())
}

pub(super) fn resolve_optional_run_file(
    run_dir: &Path,
    relative_path: &str,
) -> Result<Option<PathBuf>, String> {
    resolve_run_file(run_dir, relative_path, false)
}

fn resolve_run_file(
    run_dir: &Path,
    relative_path: &str,
    required: bool,
) -> Result<Option<PathBuf>, String> {
    let candidate = run_dir.join(relative_path);
    let metadata = match candidate.symlink_metadata() {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound && !required => {
            return Ok(None);
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err("Hatch task file was not found".to_string());
        }
        Err(_) => return Err("Hatch task file could not be inspected".to_string()),
    };

    if metadata.file_type().is_symlink() {
        return Err("Hatch task file must not be a symlink".to_string());
    }
    if !metadata.is_file() {
        return Err("Hatch task path must be a file".to_string());
    }

    let canonical = candidate
        .canonicalize()
        .map_err(|_| "Hatch task file could not be resolved".to_string())?;
    if !canonical.starts_with(run_dir) {
        return Err("Hatch task file escaped the run directory".to_string());
    }

    Ok(Some(canonical))
}

pub(super) fn resolve_hatch_run_dir(path: &str) -> Result<PathBuf, String> {
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid hatch task run directory".to_string());
    }

    let run_dir = Path::new(path);
    if !run_dir.is_absolute() {
        return Err("Hatch task run directory must be absolute".to_string());
    }

    let metadata = run_dir
        .symlink_metadata()
        .map_err(|_| "Hatch task run directory was not found".to_string())?;
    if metadata.file_type().is_symlink() {
        return Err("Hatch task run directory must not be a symlink".to_string());
    }
    if !metadata.is_dir() {
        return Err("Hatch task run path must be a directory".to_string());
    }

    run_dir
        .canonicalize()
        .map_err(|_| "Hatch task run directory could not be resolved".to_string())
}

pub(super) fn resolve_hatch_status_run_dir(
    app_handle: &tauri::AppHandle,
    run_dir: Option<&str>,
    task_id: Option<&str>,
) -> Result<PathBuf, String> {
    match (run_dir, task_id) {
        (Some(run_dir), None) => {
            resolve_managed_hatch_run_dir(&hatch_task_root(app_handle)?, run_dir)
        }
        (None, Some(task_id)) => resolve_hatch_run_dir_for_task_id(app_handle, task_id),
        (Some(_), Some(_)) => Err("Hatch task status accepts either runDir or taskId".to_string()),
        (None, None) => Err("Hatch task status requires runDir or taskId".to_string()),
    }
}

pub(super) fn resolve_managed_hatch_run_dir(root: &Path, path: &str) -> Result<PathBuf, String> {
    if let Some(parent) = Path::new(path).parent() {
        reject_symlink_path(parent, "Hatch task directory must not be a symlink")?;
    }
    let run = resolve_hatch_run_dir(path)?;
    let canonical_root = root
        .canonicalize()
        .map_err(|_| "Hatch task root could not be resolved".to_string())?;
    reject_symlink_path(root, "Hatch task root must not be a symlink")?;
    let relative = run
        .strip_prefix(&canonical_root)
        .map_err(|_| "Hatch run directory escaped the managed task root".to_string())?;
    let parts: Vec<_> = relative.components().collect();
    if parts.len() != 2 || parts[1].as_os_str() != "run" {
        return Err("Hatch run directory must be a managed task run".to_string());
    }
    let task_id = parts[0]
        .as_os_str()
        .to_str()
        .ok_or_else(|| "Invalid hatch task id".to_string())?;
    let task = resolve_hatch_task_dir_in_root(root, task_id)?;
    if run != task.join("run") {
        return Err("Hatch run directory escaped the managed task root".to_string());
    }
    Ok(run)
}

pub(super) fn validate_hatch_package_output_for_run(
    run: &Path,
    output: Option<&str>,
) -> Result<(), String> {
    let Some(output) = output else {
        return Ok(());
    };
    let output = Path::new(output);
    let task = run
        .parent()
        .ok_or_else(|| "Invalid hatch task run directory".to_string())?;
    if !output.is_absolute()
        || output.extension().and_then(|ext| ext.to_str()) != Some("zpet")
        || output
            .parent()
            .and_then(|parent| parent.canonicalize().ok())
            .as_deref()
            != Some(task)
    {
        return Err("Hatch package output must be inside its managed task directory".to_string());
    }
    reject_symlink_path(output, "Hatch task package output must not be a symlink")?;
    Ok(())
}

pub(super) fn resolve_hatch_task_dir_for_task_id(
    app_handle: &tauri::AppHandle,
    task_id: &str,
) -> Result<PathBuf, String> {
    let root = hatch_task_root(app_handle)?;
    resolve_hatch_task_dir_in_root(&root, task_id)
}

/// Root-explicit variant used by the assistant app-tool broker, which holds
/// the app data root instead of an `AppHandle`.
pub(super) fn resolve_hatch_task_dir_in_root(
    root: &Path,
    task_id: &str,
) -> Result<PathBuf, String> {
    reject_symlink_path(root, "Hatch task root must not be a symlink")?;
    if !is_safe_hatch_task_id(task_id) {
        return Err("Invalid hatch task id".to_string());
    }

    let task_dir = root.join(task_id);
    let metadata = task_dir
        .symlink_metadata()
        .map_err(|_| "Hatch task directory was not found".to_string())?;
    if metadata.file_type().is_symlink() {
        return Err("Hatch task directory must not be a symlink".to_string());
    }
    if !metadata.is_dir() {
        return Err("Hatch task path must be a directory".to_string());
    }

    let canonical_root = root
        .canonicalize()
        .map_err(|_| "Hatch task root could not be resolved".to_string())?;
    let canonical_task_dir = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    if !canonical_task_dir.starts_with(&canonical_root) {
        return Err("Hatch task directory escaped the task root".to_string());
    }

    Ok(canonical_task_dir)
}

pub(super) fn resolve_hatch_run_dir_for_task_id(
    app_handle: &tauri::AppHandle,
    task_id: &str,
) -> Result<PathBuf, String> {
    if !is_safe_hatch_task_id(task_id) {
        return Err("Invalid hatch task id".to_string());
    }

    let task_dir = resolve_hatch_task_dir_for_task_id(app_handle, task_id)?;
    let run_dir = task_dir.join("run");
    resolve_hatch_run_dir(
        run_dir
            .to_str()
            .ok_or_else(|| "Invalid hatch task run directory".to_string())?,
    )
}

pub(super) fn resolve_hatch_task_package_output(task_dir: &Path) -> Result<PathBuf, String> {
    let package_path = task_dir.join(HATCH_TASK_PACKAGE_FILE_NAME);
    let canonical_parent = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    if let Ok(metadata) = package_path.symlink_metadata() {
        if metadata.file_type().is_symlink() {
            return Err("Hatch task package output must not be a symlink".to_string());
        }
        if !metadata.is_file() {
            return Err("Hatch task package output must be a file".to_string());
        }
        let canonical_package = package_path
            .canonicalize()
            .map_err(|_| "Hatch task package output could not be resolved".to_string())?;
        if !canonical_package.starts_with(&canonical_parent) {
            return Err("Hatch task package output escaped the task directory".to_string());
        }
    }

    Ok(package_path)
}

pub(super) fn resolve_hatch_package_output(path: Option<&str>) -> Result<Option<PathBuf>, String> {
    let Some(path) = path else {
        return Ok(None);
    };
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid hatch task package output".to_string());
    }

    let package_path = Path::new(path);
    if !package_path.is_absolute() {
        return Err("Hatch task package output must be absolute".to_string());
    }
    if !matches!(
        package_path
            .extension()
            .and_then(|extension| extension.to_str()),
        Some("zpet")
    ) {
        return Err("Hatch task package output must end with .zpet".to_string());
    }

    let metadata = match package_path.symlink_metadata() {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("Hatch task package output could not be inspected".to_string()),
    };
    if metadata.file_type().is_symlink() {
        return Err("Hatch task package output must not be a symlink".to_string());
    }
    if !metadata.is_file() {
        return Err("Hatch task package output must be a file".to_string());
    }

    package_path
        .canonicalize()
        .map(Some)
        .map_err(|_| "Hatch task package output could not be resolved".to_string())
}
