use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    path::Path,
    time::UNIX_EPOCH,
};

use serde_json::{json, Value};

use super::{
    constants::HATCH_TASK_PACKAGE_MAX_BYTES, task_root::resolve_hatch_task_package_output,
};

pub(super) fn open_hatch_task_package_from_resolved_task_dir(
    task_dir: &Path,
) -> Result<Value, String> {
    let package_path = resolve_hatch_task_package_output(task_dir)?;
    let metadata = package_path
        .metadata()
        .map_err(|_| "Hatch task package output was not found".to_string())?;
    if metadata.len() == 0 || metadata.len() > HATCH_TASK_PACKAGE_MAX_BYTES {
        return Err("Hatch task package output payload is invalid".to_string());
    }
    let package_id = package_artifact_id(&package_path)
        .ok_or_else(|| "Hatch task package output could not be identified".to_string())?;
    let bytes = fs::read(&package_path)
        .map_err(|_| "Hatch task package output could not be read".to_string())?;

    Ok(json!({
        "packageId": package_id,
        "bytes": bytes,
    }))
}

pub(super) fn package_artifact_id(package_path: &Path) -> Option<String> {
    let metadata = package_path.metadata().ok()?;
    let modified = metadata
        .modified()
        .ok()
        .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let mut hasher = DefaultHasher::new();
    metadata.len().hash(&mut hasher);
    modified.hash(&mut hasher);

    Some(format!("hatch-package-{:016x}", hasher.finish()))
}
