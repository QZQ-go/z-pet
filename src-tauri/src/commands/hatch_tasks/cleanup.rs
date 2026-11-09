use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde_json::{json, Value};

use super::{
    constants::{
        CLEANUP_TRANSIENT_DIRECTORIES, CLEANUP_TRANSIENT_FILES, HATCH_QA_TRANSIENT_FILES,
        HATCH_TASK_CANCEL_FILE_NAME, HATCH_TASK_PIPELINE_STATE_FILE_NAME,
        HATCH_TASK_PROGRESS_FILE_NAME, PACKAGE_PREVIEW_RUN_PATH,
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
    let task_dir = run_dir
        .parent()
        .ok_or_else(|| "Invalid hatch task directory".to_owned())?;
    if super::pipeline::is_pipeline_active(
        task_dir
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(""),
    ) {
        return Err("Hatch task is still running".to_owned());
    }
    let package_output = resolve_hatch_package_output(request.package_output)?;
    if package_output
        .as_ref()
        .is_some_and(|path| path.parent() != Some(task_dir))
    {
        return Err("Hatch task package escaped its task directory".to_owned());
    }
    let retry_kind = resolve_retry_kind(request.retry_kind, request.slot_id)?;
    if retry_kind == "resume-submission" {
        let slot_id = request
            .slot_id
            .filter(|slot_id| is_safe_hatch_slot_id(slot_id))
            .ok_or_else(|| "Hatch task retry slot id is invalid".to_string())?;
        return resume_submitted_hatch_slot(&run_dir, task_dir, slot_id);
    }
    // Persist a narrowed scope before touching outputs. A restart must never
    // broaden a QA/package-only confirmation into a paid generation pass.
    if retry_kind != "retry-slot" {
        super::pipeline::set_pipeline_start_stage(
            &run_dir,
            if retry_kind == "rerun-qa" {
                "qa"
            } else {
                "package"
            },
            None,
        )?;
    }
    match retry_kind {
        "resume-submission" => return Err("Unsupported hatch task retry kind".to_owned()),
        "retry-slot" => {
            let slot_id = request
                .slot_id
                .filter(|slot_id| is_safe_hatch_slot_id(slot_id))
                .ok_or_else(|| "Hatch task retry slot id is invalid".to_string())?;
            super::pipeline::set_pipeline_start_stage(&run_dir, "generate", Some(slot_id))?;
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

    // Keep the previous export as history, but never offer it as the result
    // of a newly requested repair. A fresh package must pass QA again.
    let package = package_output
        .clone()
        .unwrap_or_else(|| task_dir.join("package.zpet"));
    archive_files(&run_dir, &[(package, "package.zpet".to_owned())])?;
    for marker in [
        HATCH_TASK_CANCEL_FILE_NAME,
        HATCH_TASK_PIPELINE_STATE_FILE_NAME,
        HATCH_TASK_PROGRESS_FILE_NAME,
    ] {
        remove_optional_run_file(task_dir, marker)?;
    }
    load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted)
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
        "retry-slot" | "resume-submission" | "rerun-qa" | "repackage" => Ok(retry_kind),
        _ => Err("Unsupported hatch task retry kind".to_string()),
    }
}

fn resume_submitted_hatch_slot(
    run_dir: &Path,
    task_dir: &Path,
    slot_id: &str,
) -> Result<Value, String> {
    let request = read_required_run_json(run_dir, "zpet_request.json")?;
    super::generation_plan::validate_run(run_dir, &request)?;
    if request["generationPlan"]["provider"]["id"] != "grsai" {
        return Err("hatch-generation-provider-unsupported".to_owned());
    }
    let manifest = read_required_run_json(run_dir, "jobs.json")?;
    let matches: Vec<_> = manifest["jobs"]
        .as_array()
        .ok_or_else(|| "Hatch task jobs manifest is invalid".to_owned())?
        .iter()
        .filter(|job| job["slot_id"] == slot_id)
        .collect();
    let [job] = matches.as_slice() else {
        return Err("hatch-generation-submission-unresolved".to_owned());
    };
    if job["submission_state"] != "submitted"
        || job["status"] == "completed"
        || !job["provider_job_id"].as_str().is_some_and(|id| {
            !id.is_empty() && id.len() <= 256 && !id.chars().any(char::is_control)
        })
    {
        return Err("hatch-generation-submission-unresolved".to_owned());
    }

    // Write the no-resubmit marker before lifting cancellation. The adapter
    // will only poll this slot's persisted provider ID, including after a restart.
    super::pipeline::set_pipeline_resume_submission(run_dir, slot_id)?;
    for marker in [
        HATCH_TASK_CANCEL_FILE_NAME,
        HATCH_TASK_PIPELINE_STATE_FILE_NAME,
        HATCH_TASK_PROGRESS_FILE_NAME,
    ] {
        remove_optional_run_file(task_dir, marker)?;
    }
    load_task_snapshot_from_run(run_dir, None, CleanupSnapshotState::NotStarted)
}

fn reset_hatch_slot_jobs(run_dir: &Path, slot_id: &str) -> Result<(), String> {
    let jobs_path = resolve_required_run_file(run_dir, "jobs.json")?;
    let mut jobs_manifest = read_required_run_json(run_dir, "jobs.json")?;
    let jobs = jobs_manifest
        .get_mut("jobs")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| "Hatch task jobs manifest is invalid".to_string())?;
    let run_request = read_required_run_json(run_dir, "zpet_request.json")?;
    super::generation_plan::validate_run(run_dir, &run_request)?;
    let generation_plan = run_request.get("generationPlan");
    if let Some(plan) = generation_plan {
        if jobs
            .iter()
            .filter(|job| job["slot_id"] == slot_id)
            .any(|job| {
                matches!(
                    job["submission_state"].as_str(),
                    Some("uncertain" | "submitting" | "submitted")
                )
            })
        {
            return Err("hatch-generation-submission-unresolved".to_owned());
        }
        let consumed: u64 = jobs
            .iter()
            .map(|job| job["attempts"].as_u64().unwrap_or(0))
            .sum();
        if consumed >= plan["budget"]["maxRequests"].as_u64().unwrap_or(0) {
            return Err("hatch-generation-budget-exhausted".to_owned());
        }
        if jobs
            .iter()
            .filter(|job| job["slot_id"] == slot_id)
            .any(|job| {
                job["attempts"].as_u64().unwrap_or(0)
                    >= plan["budget"]["maxAttemptsPerOutput"].as_u64().unwrap_or(0)
            })
        {
            return Err("hatch-generation-attempts-exhausted".to_owned());
        }
    }
    let mut outputs = Vec::new();
    for job in jobs.iter().filter(|job| job["slot_id"] == slot_id) {
        for key in [
            "raw_output_path",
            "transparent_output_path",
            "final_output_path",
        ] {
            if let Some(path) = job[key].as_str() {
                let relative = Path::new(path);
                if relative
                    .components()
                    .any(|component| !matches!(component, std::path::Component::Normal(_)))
                    || !matches!(
                        relative
                            .components()
                            .next()
                            .and_then(|component| component.as_os_str().to_str()),
                        Some("raw" | "transparent" | "final")
                    )
                {
                    return Err("Invalid hatch output path".to_owned());
                }
                if let Some(source) = resolve_optional_run_file(run_dir, path)? {
                    outputs.push((source, path.to_owned()));
                }
            }
        }
    }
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
        if generation_plan.is_none() {
            job.insert("attempts".to_string(), json!(0));
        }
        for key in ["raw_exists", "transparent_exists", "final_exists"] {
            job.insert(key.to_owned(), json!(false));
        }
        for key in [
            "provider_job_id",
            "provider_asset_id",
            "final_width",
            "final_height",
            "final_size_bytes",
            "final_format",
            "submission_state",
            "request_sha256",
            "raw_sha256",
        ] {
            job.remove(key);
        }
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

    archive_files(run_dir, &outputs)?;
    write_hatch_run_json(&jobs_path, &jobs_manifest)
}

/// Move only the selected output's files out of the active resume paths. Keep
/// prior candidates for review instead of overwriting them during a repair.
fn archive_files(run_dir: &Path, files: &[(PathBuf, String)]) -> Result<(), String> {
    let mut existing = Vec::new();
    for (source, relative) in files {
        match source.symlink_metadata() {
            Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
                existing.push((source, relative))
            }
            Ok(_) => return Err("Invalid hatch output file".to_owned()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err("Hatch output could not be inspected".to_owned()),
        }
    }
    if existing.is_empty() {
        return Ok(());
    }
    let history = run_dir.join("history");
    fs::create_dir_all(&history).map_err(|_| "Hatch history could not be created".to_owned())?;
    super::task_root::reject_symlink_path(&history, "Hatch history must not be a symlink")?;
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Hatch history clock unavailable".to_owned())?
        .as_nanos();
    let destination = history.join(format!("repair-{nonce}"));
    fs::create_dir(&destination).map_err(|_| "Hatch history could not be created".to_owned())?;
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    for (source, relative) in existing {
        let target = destination.join(relative);
        let result = fs::create_dir_all(
            target
                .parent()
                .ok_or_else(|| "Invalid hatch history path".to_owned())?,
        )
        .and_then(|_| fs::rename(source, &target));
        if result.is_err() {
            for (original, archived) in moved.iter().rev() {
                let _ = fs::rename(archived, original);
            }
            return Err("Hatch output could not be archived".to_owned());
        }
        moved.push((source.clone(), target));
    }
    Ok(())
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

#[cfg(test)]
mod continuation_tests {
    use super::*;

    #[test]
    fn slot_scope_write_failure_preserves_jobs_outputs_and_cancellation() {
        let root = tempfile::tempdir().unwrap();
        let created = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"中断范围测试"}),
        )
        .unwrap();
        let task = root
            .path()
            .join(created["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run = task.join("run");
        let mut jobs = read_required_run_json(&run, "jobs.json").unwrap();
        let job = &mut jobs["jobs"][0];
        let slot_id = job["slot_id"].as_str().unwrap().to_owned();
        job["status"] = json!("completed");
        job["final_exists"] = json!(true);
        let raw = run.join(job["raw_output_path"].as_str().unwrap());
        let final_path = run.join(job["final_output_path"].as_str().unwrap());
        fs::write(&raw, b"previous raw candidate").unwrap();
        fs::write(&final_path, b"previous final candidate").unwrap();
        write_hatch_run_json(&run.join("jobs.json"), &jobs).unwrap();
        fs::write(task.join("package.zpet"), b"previous package").unwrap();
        super::super::markers::write_hatch_task_cancel_marker(&task).unwrap();
        // Force the atomic selector publication to fail before any reset or
        // archival can change the previously authorized run.
        fs::create_dir(run.join("pipeline-request.json")).unwrap();
        assert!(retry_hatch_task_from_resolved_run(
            &run,
            RetryHatchTaskRequest {
                slot_id: Some(&slot_id),
                retry_kind: Some("retry-slot"),
                package_output: None,
            },
        )
        .is_err());
        assert_eq!(read_required_run_json(&run, "jobs.json").unwrap(), jobs);
        assert_eq!(fs::read(raw).unwrap(), b"previous raw candidate");
        assert_eq!(fs::read(final_path).unwrap(), b"previous final candidate");
        assert_eq!(
            fs::read(task.join("package.zpet")).unwrap(),
            b"previous package"
        );
        assert!(super::super::markers::hatch_task_cancel_requested(&task).unwrap());
        assert!(!run.join("history").exists());
    }

    #[test]
    fn single_output_repair_archives_only_target_and_clears_terminal_markers() {
        let root = tempfile::tempdir().unwrap();
        let action_plan = json!({"format":"z-pet-action-plan","version":1,"groups":[{
            "id":"rest", "behavior":{"stateGroupId":"idle"},
            "visual":{"slotRef":"idle","materials":[{"id":"a","prompt":"Rest A"},{"id":"b","prompt":"Rest B"}]}
        }]});
        let snapshot = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"续作验收","actionPlan":action_plan}),
        )
        .unwrap();
        let task_dir = root
            .path()
            .join(snapshot["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run_dir = task_dir.join("run");
        let mut manifest = read_required_run_json(&run_dir, "jobs.json").unwrap();
        for (index, job) in manifest["jobs"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .enumerate()
        {
            job["status"] = json!("completed");
            job["attempts"] = json!(1);
            for key in [
                "raw_output_path",
                "transparent_output_path",
                "final_output_path",
            ] {
                fs::write(
                    run_dir.join(job[key].as_str().unwrap()),
                    format!("candidate-{index}-{key}"),
                )
                .unwrap();
            }
            job["final_exists"] = json!(true);
        }
        let untouched = manifest["jobs"][1].clone();
        let target = manifest["jobs"][0].clone();
        write_hatch_run_json(&run_dir.join("jobs.json"), &manifest).unwrap();
        fs::write(task_dir.join("package.zpet"), b"previous export").unwrap();
        super::super::markers::write_hatch_task_cancel_marker(&task_dir).unwrap();
        super::super::markers::write_hatch_task_pipeline_state(
            &task_dir,
            "failed",
            Some("generate"),
            None,
        )
        .unwrap();
        let snapshot = retry_hatch_task_from_resolved_run(
            &run_dir,
            RetryHatchTaskRequest {
                slot_id: Some("rest:a"),
                retry_kind: Some("retry-slot"),
                package_output: None,
            },
        )
        .unwrap();
        assert_eq!(snapshot["status"], "queued");
        assert_eq!(snapshot["artifact"]["available"], false);
        let after = read_required_run_json(&run_dir, "jobs.json").unwrap();
        assert_eq!(after["jobs"][1], untouched);
        assert_eq!(after["jobs"][0]["final_exists"], false);
        for key in [
            "raw_output_path",
            "transparent_output_path",
            "final_output_path",
        ] {
            assert!(!run_dir.join(target[key].as_str().unwrap()).exists());
            assert!(run_dir.join(untouched[key].as_str().unwrap()).exists());
        }
        assert!(!task_dir.join("package.zpet").exists());
        assert!(!task_dir.join(HATCH_TASK_CANCEL_FILE_NAME).exists());
        assert!(!task_dir.join(HATCH_TASK_PIPELINE_STATE_FILE_NAME).exists());
        let history: Vec<_> = fs::read_dir(run_dir.join("history"))
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        assert_eq!(history.len(), 2);
        assert!(history.iter().any(|path| path
            .join(target["final_output_path"].as_str().unwrap())
            .is_file()));
        assert!(history
            .iter()
            .any(|path| path.join("package.zpet").is_file()));
    }
}
