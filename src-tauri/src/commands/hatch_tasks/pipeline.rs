use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    thread,
};

use serde_json::Value;

use super::{
    executor::{CommandHatchTaskExecutor, HatchTaskExecutor},
    load_task_snapshot_from_run,
    markers::{hatch_task_cancel_requested, write_hatch_task_pipeline_state},
    snapshot::CleanupSnapshotState,
    task_root::{reject_symlink_path, resolve_hatch_run_dir, resolve_hatch_task_package_output},
};

static HATCH_TASK_PIPELINES: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

pub(super) fn is_pipeline_active(task_id: &str) -> bool {
    HATCH_TASK_PIPELINES.get().is_some_and(|registry| {
        registry
            .lock()
            .map(|tasks| tasks.contains(task_id))
            .unwrap_or(true)
    })
}

pub(super) fn has_active_pipelines() -> bool {
    HATCH_TASK_PIPELINES
        .get()
        .map(|registry| {
            registry
                .lock()
                .map(|tasks| !tasks.is_empty())
                .unwrap_or(true)
        })
        .unwrap_or(false)
}

pub(super) fn execute_hatch_task_from_resolved_task_dir(
    task_dir: &Path,
    stage: &str,
    executor: &dyn HatchTaskExecutor,
) -> Result<Value, String> {
    let task_dir = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    reject_symlink_path(&task_dir, "Hatch task directory must not be a symlink")?;
    let run_dir = resolve_hatch_run_dir(
        task_dir
            .join("run")
            .to_str()
            .ok_or_else(|| "Invalid hatch task run directory".to_string())?,
    )?;
    if !run_dir.starts_with(&task_dir) {
        return Err("Hatch task run directory escaped the task directory".to_string());
    }
    let request = super::read_required_run_json(&run_dir, "zpet_request.json")?;
    super::generation_plan::validate_run(&run_dir, &request)?;
    super::action_plan::validate_run_action_plan(&request)
        .map_err(|_| "Hatch task action plan is invalid".to_string())?;
    if let Some(profile) = request.get("pet").and_then(|pet| pet.get("interaction")) {
        super::interaction::validate_interaction_profile(profile)
            .map_err(|_| "Hatch task interaction profile is invalid".to_string())?;
        if let Some(plan) = request.get("actionPlan") {
            super::action_plan::validate_plan_interaction(profile, plan)
                .map_err(|_| "Hatch task interaction profile is invalid".to_string())?;
        }
    }
    if hatch_task_cancel_requested(&task_dir)? {
        return load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted);
    }
    let package_output = resolve_hatch_task_package_output(&task_dir)?;

    match stage {
        "generate" => match executor.run_generate(&task_dir, &run_dir) {
            Ok(()) => load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted),
            Err(error) => load_failed_or_cancelled_snapshot_after_executor_error(&run_dir, error),
        },
        "bgremove" => match executor.run_bgremove(&task_dir, &run_dir) {
            Ok(()) => load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted),
            Err(error) => load_failed_or_cancelled_snapshot_after_executor_error(&run_dir, error),
        },
        "qa" => match executor.run_qa(&run_dir) {
            Ok(()) => load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted),
            Err(error) => load_failed_or_cancelled_snapshot_after_executor_error(&run_dir, error),
        },
        "package" => match executor.run_package(&run_dir, &package_output) {
            Ok(()) => load_task_snapshot_from_run(
                &run_dir,
                Some(&package_output),
                CleanupSnapshotState::NotStarted,
            ),
            Err(error) => load_failed_or_cancelled_snapshot_after_executor_error(&run_dir, error),
        },
        _ => Err("Unsupported hatch task execution stage".to_string()),
    }
}

fn load_failed_or_cancelled_snapshot_after_executor_error(
    run_dir: &Path,
    error: String,
) -> Result<Value, String> {
    match load_task_snapshot_from_run(run_dir, None, CleanupSnapshotState::NotStarted) {
        Ok(snapshot)
            if matches!(
                snapshot.get("status").and_then(Value::as_str),
                Some("failed" | "cancelled")
            ) =>
        {
            Ok(snapshot)
        }
        _ => Err(error),
    }
}

pub(super) fn start_hatch_task_pipeline_from_resolved_task_dir(
    task_dir: &Path,
    task_id: &str,
) -> Result<Value, String> {
    if crate::commands::update_quiesce::is_install_active() {
        return Err("update-busy: installation is preparing".to_string());
    }
    let task_dir = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    reject_symlink_path(&task_dir, "Hatch task directory must not be a symlink")?;
    let run_dir = resolve_hatch_run_dir(
        task_dir
            .join("run")
            .to_str()
            .ok_or_else(|| "Invalid hatch task run directory".to_string())?,
    )?;
    if !run_dir.starts_with(&task_dir) {
        return Err("Hatch task run directory escaped the task directory".to_string());
    }

    let initial = super::get_hatch_task_status_from_resolved_task_dir(&task_dir)?;
    if initial["status"] == "needs-review" && initial["artifact"]["available"] == true {
        return Ok(initial);
    }
    {
        let registry = HATCH_TASK_PIPELINES.get_or_init(|| Mutex::new(HashSet::new()));
        let mut pipelines = registry
            .lock()
            .map_err(|_| "Hatch task pipeline registry could not be locked".to_string())?;
        if !pipelines.insert(task_id.to_string()) {
            return load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted);
        }
    }

    write_hatch_task_pipeline_state(&task_dir, "running", Some("generate"), None)?;
    let task_dir_for_thread = task_dir.clone();
    let task_id_for_thread = task_id.to_string();
    thread::spawn(move || {
        run_hatch_task_pipeline_background(task_dir_for_thread, task_id_for_thread);
    });

    load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted)
}

fn run_hatch_task_pipeline_background(task_dir: PathBuf, task_id: String) {
    let result: Result<(), String> = (|| {
        let executor = CommandHatchTaskExecutor::from_environment()?;
        for stage in ["generate", "bgremove", "qa", "package"] {
            if hatch_task_cancel_requested(&task_dir)? {
                write_hatch_task_pipeline_state(&task_dir, "cancelled", Some("cleanup"), None)?;
                return Ok(());
            }
            write_hatch_task_pipeline_state(&task_dir, "running", Some(stage), None)?;
            let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, stage, &executor)?;
            if snapshot.get("status").and_then(Value::as_str) == Some("failed") {
                write_hatch_task_pipeline_state(&task_dir, "failed", Some(stage), None)?;
                return Ok(());
            }
            if snapshot.get("status").and_then(Value::as_str) == Some("needs-review") {
                write_hatch_task_pipeline_state(&task_dir, "completed", Some("package"), None)?;
                return Ok(());
            }
        }
        write_hatch_task_pipeline_state(&task_dir, "completed", Some("package"), None)
    })();

    if let Err(error) = result {
        let _ = write_hatch_task_pipeline_state(&task_dir, "failed", None, Some(&error));
    }

    if let Some(registry) = HATCH_TASK_PIPELINES.get() {
        if let Ok(mut pipelines) = registry.lock() {
            pipelines.remove(&task_id);
        }
    }
}
