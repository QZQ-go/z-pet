use std::{fs, path::Path};

use serde_json::{json, Value};

use super::{
    constants::{
        CLEANUP_TRANSIENT_DIRECTORIES, CLEANUP_TRANSIENT_FILES, HATCH_QA_TRANSIENT_FILES,
        PACKAGE_PREVIEW_RUN_PATH,
    },
    load_task_snapshot_from_run, read_required_run_json,
    snapshot::CleanupSnapshotState,
    task_root::{
        is_safe_hatch_slot_id, resolve_hatch_package_output, resolve_optional_run_directory,
        resolve_optional_run_file, resolve_required_run_file,
    },
    write_hatch_run_json,
};

pub(super) fn cleanup_hatch_task_from_resolved_run(
    run_dir: &Path,
    package_output: Option<&str>,
) -> Result<Value, String> {
    let run_dir = run_dir
        .canonicalize()
        .map_err(|_| "Hatch task run directory could not be resolved".to_string())?;
    let package_output = resolve_hatch_package_output(package_output)?;
    cleanup_hatch_task_intermediates(&run_dir)?;
    load_task_snapshot_from_run(
        &run_dir,
        package_output.as_deref(),
        CleanupSnapshotState::Completed,
    )
}

pub(super) struct RetryHatchTaskRequest<'a> {
    pub(super) slot_id: Option<&'a str>,
    pub(super) retry_kind: Option<&'a str>,
    pub(super) package_output: Option<&'a str>,
}

pub(super) fn retry_hatch_task_from_resolved_run(
    run_dir: &Path,
    request: RetryHatchTaskRequest<'_>,
) -> Result<Value, String> {
    let run_dir = run_dir
        .canonicalize()
        .map_err(|_| "Hatch task run directory could not be resolved".to_string())?;
    let retry_kind = resolve_retry_kind(request.retry_kind, request.slot_id)?;
    match retry_kind {
        "retry-slot" => {
            let slot_id = request
                .slot_id
                .filter(|slot_id| is_safe_hatch_slot_id(slot_id))
                .ok_or_else(|| "Hatch task retry slot id is invalid".to_string())?;
            reset_hatch_slot_jobs(&run_dir, slot_id)?;
            remove_hatch_task_qa_outputs(&run_dir)?;
        }
        "rerun-qa" => {
            remove_hatch_task_qa_outputs(&run_dir)?;
        }
        "repackage" => {
            remove_optional_run_file(&run_dir, PACKAGE_PREVIEW_RUN_PATH)?;
        }
        _ => return Err("Unsupported hatch task retry kind".to_string()),
    }

    let package_output = resolve_hatch_package_output(request.package_output)?;
    load_task_snapshot_from_run(
        &run_dir,
        package_output.as_deref(),
        CleanupSnapshotState::NotStarted,
    )
}

fn resolve_retry_kind<'a>(
    retry_kind: Option<&'a str>,
    slot_id: Option<&str>,
) -> Result<&'a str, String> {
    let retry_kind = retry_kind.unwrap_or(if slot_id.is_some() {
        "retry-slot"
    } else {
        "rerun-qa"
    });
    match retry_kind {
        "retry-slot" | "rerun-qa" | "repackage" => Ok(retry_kind),
        _ => Err("Unsupported hatch task retry kind".to_string()),
    }
}

fn reset_hatch_slot_jobs(run_dir: &Path, slot_id: &str) -> Result<(), String> {
    let jobs_path = resolve_required_run_file(run_dir, "jobs.json")?;
    let mut jobs_manifest = read_required_run_json(run_dir, "jobs.json")?;
    let jobs = jobs_manifest
        .get_mut("jobs")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| "Hatch task jobs manifest is invalid".to_string())?;
    let mut matched = false;
    for job in jobs {
        let is_target = job
            .get("slot_id")
            .and_then(Value::as_str)
            .map(|value| value == slot_id)
            .unwrap_or(false);
        if !is_target {
            continue;
        }

        matched = true;
        let Some(job) = job.as_object_mut() else {
            continue;
        };
        job.insert("status".to_string(), json!("pending"));
        job.insert("attempts".to_string(), json!(0));
        job.insert(
            "repair".to_string(),
            json!({
                "suggested_action": "generate",
                "last_error": "",
            }),
        );
    }

    if !matched {
        return Err("Hatch task retry slot was not found".to_string());
    }

    write_hatch_run_json(&jobs_path, &jobs_manifest)
}

fn remove_hatch_task_qa_outputs(run_dir: &Path) -> Result<(), String> {
    for relative_path in HATCH_QA_TRANSIENT_FILES {
        remove_optional_run_file(run_dir, relative_path)?;
    }

    Ok(())
}

fn remove_optional_run_file(run_dir: &Path, relative_path: &str) -> Result<(), String> {
    let Some(path) = resolve_optional_run_file(run_dir, relative_path)? else {
        return Ok(());
    };
    fs::remove_file(path).map_err(|_| "Hatch task file could not be removed".to_string())
}

fn cleanup_hatch_task_intermediates(run_dir: &Path) -> Result<(), String> {
    for relative_path in CLEANUP_TRANSIENT_DIRECTORIES {
        let Some(path) = resolve_optional_run_directory(run_dir, relative_path)? else {
            continue;
        };
        fs::remove_dir_all(&path)
            .map_err(|_| "Hatch task cleanup could not remove transient directory".to_string())?;
    }

    for relative_path in CLEANUP_TRANSIENT_FILES {
        let Some(path) = resolve_optional_run_file(run_dir, relative_path)? else {
            continue;
        };
        fs::remove_file(&path)
            .map_err(|_| "Hatch task cleanup could not remove transient file".to_string())?;
    }

    Ok(())
}
