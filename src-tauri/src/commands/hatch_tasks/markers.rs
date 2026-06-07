use std::{fs, path::Path};

use serde_json::{json, Value};

use super::{
    constants::{
        HATCH_TASK_CANCEL_FILE_NAME, HATCH_TASK_PIPELINE_STATE_FILE_NAME,
        HATCH_TASK_PROGRESS_FILE_NAME,
    },
    write_hatch_run_json,
};

pub(super) fn hatch_task_cancel_requested(task_dir: &Path) -> Result<bool, String> {
    let marker_path = task_dir.join(HATCH_TASK_CANCEL_FILE_NAME);
    let metadata = match marker_path.symlink_metadata() {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(_) => return Err("Hatch task cancel marker could not be inspected".to_string()),
    };
    if metadata.file_type().is_symlink() {
        return Err("Hatch task cancel marker must not be a symlink".to_string());
    }
    if !metadata.is_file() {
        return Err("Hatch task cancel marker must be a file".to_string());
    }
    let canonical_task_dir = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    let canonical_marker = marker_path
        .canonicalize()
        .map_err(|_| "Hatch task cancel marker could not be resolved".to_string())?;
    if !canonical_marker.starts_with(&canonical_task_dir) {
        return Err("Hatch task cancel marker escaped the task directory".to_string());
    }

    Ok(true)
}

pub(super) fn write_hatch_task_cancel_marker(task_dir: &Path) -> Result<(), String> {
    let marker_path = task_dir.join(HATCH_TASK_CANCEL_FILE_NAME);
    if marker_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Hatch task cancel marker must not be a symlink".to_string());
    }
    write_hatch_run_json(
        &marker_path,
        &json!({
            "format": "z-pet-hatch-task-cancel-request",
            "version": 1,
        }),
    )
}

pub(super) fn read_hatch_task_pipeline_state(task_dir: &Path) -> Result<Option<Value>, String> {
    read_hatch_task_marker_json(
        task_dir,
        HATCH_TASK_PIPELINE_STATE_FILE_NAME,
        "Hatch task pipeline state",
    )
}

pub(super) fn read_hatch_task_progress(task_dir: &Path) -> Result<Option<Value>, String> {
    read_hatch_task_marker_json(
        task_dir,
        HATCH_TASK_PROGRESS_FILE_NAME,
        "Hatch task progress",
    )
}

fn read_hatch_task_marker_json(
    task_dir: &Path,
    file_name: &str,
    label: &str,
) -> Result<Option<Value>, String> {
    let marker_path = task_dir.join(file_name);
    let metadata = match marker_path.symlink_metadata() {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(format!("{label} could not be inspected")),
    };
    if metadata.file_type().is_symlink() {
        return Err(format!("{label} must not be a symlink"));
    }
    if !metadata.is_file() {
        return Err(format!("{label} must be a file"));
    }
    let canonical_task_dir = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    let canonical_marker = marker_path
        .canonicalize()
        .map_err(|_| format!("{label} could not be resolved"))?;
    if !canonical_marker.starts_with(&canonical_task_dir) {
        return Err(format!("{label} escaped the task directory"));
    }

    let text =
        fs::read_to_string(canonical_marker).map_err(|_| format!("{label} could not be read"))?;
    serde_json::from_str(&text)
        .map(Some)
        .map_err(|_| format!("{label} JSON is invalid"))
}

pub(super) fn write_hatch_task_pipeline_state(
    task_dir: &Path,
    status: &str,
    stage: Option<&str>,
    error: Option<&str>,
) -> Result<(), String> {
    let marker_path = task_dir.join(HATCH_TASK_PIPELINE_STATE_FILE_NAME);
    if marker_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Hatch task pipeline state must not be a symlink".to_string());
    }
    write_hatch_run_json(
        &marker_path,
        &json!({
            "format": "z-pet-hatch-task-pipeline-state",
            "version": 1,
            "status": status,
            "stage": stage,
            "error": error,
        }),
    )
}
