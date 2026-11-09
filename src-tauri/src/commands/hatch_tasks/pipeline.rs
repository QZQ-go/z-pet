use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    thread,
};

use serde_json::{json, Value};

use super::{
    executor::{CommandHatchTaskExecutor, HatchTaskExecutor},
    load_task_snapshot_from_run,
    markers::{hatch_task_cancel_requested, write_hatch_task_pipeline_state},
    snapshot::CleanupSnapshotState,
    task_root::{reject_symlink_path, resolve_hatch_run_dir, resolve_hatch_task_package_output},
};

static HATCH_TASK_PIPELINES: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
const PIPELINE_REQUEST: &str = "pipeline-request.json";

fn stages_from(start_stage: &str) -> Result<&'static [&'static str], String> {
    match start_stage {
        "generate" => Ok(&["generate", "bgremove", "qa", "package"]),
        "qa" => Ok(&["qa", "package"]),
        "package" => Ok(&["package"]),
        _ => Err("Invalid hatch pipeline starting stage".to_owned()),
    }
}

pub(super) fn set_pipeline_start_stage(run_dir: &Path, stage: &str) -> Result<(), String> {
    stages_from(stage)?;
    super::write_hatch_run_json(
        &run_dir.join(PIPELINE_REQUEST),
        &json!({"format":"z-pet-hatch-pipeline-request","version":1,"startStage":stage}),
    )
}

fn requested_pipeline_stages(run_dir: &Path) -> Result<&'static [&'static str], String> {
    let Some(request) = super::read_optional_run_json(run_dir, PIPELINE_REQUEST)? else {
        return stages_from("generate");
    };
    if request["format"] != "z-pet-hatch-pipeline-request"
        || request["version"].as_u64() != Some(1)
        || request.as_object().is_none_or(|object| object.len() != 3)
    {
        return Err("Invalid hatch pipeline request".to_owned());
    }
    stages_from(request["startStage"].as_str().unwrap_or(""))
}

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
    let stages = requested_pipeline_stages(&run_dir)?;
    {
        let registry = HATCH_TASK_PIPELINES.get_or_init(|| Mutex::new(HashSet::new()));
        let mut pipelines = registry
            .lock()
            .map_err(|_| "Hatch task pipeline registry could not be locked".to_string())?;
        if !pipelines.insert(task_id.to_string()) {
            return load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted);
        }
    }

    write_hatch_task_pipeline_state(&task_dir, "running", Some(stages[0]), None)?;
    let task_dir_for_thread = task_dir.clone();
    let task_id_for_thread = task_id.to_string();
    thread::spawn(move || {
        run_hatch_task_pipeline_background(task_dir_for_thread, task_id_for_thread, stages);
    });

    load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted)
}

fn run_hatch_task_pipeline_stages(
    task_dir: &Path,
    stages: &[&str],
    executor: &dyn HatchTaskExecutor,
) -> Result<(), String> {
    for stage in stages {
        if hatch_task_cancel_requested(task_dir)? {
            write_hatch_task_pipeline_state(task_dir, "cancelled", Some("cleanup"), None)?;
            return Ok(());
        }
        write_hatch_task_pipeline_state(task_dir, "running", Some(stage), None)?;
        let snapshot = execute_hatch_task_from_resolved_task_dir(task_dir, stage, executor)?;
        if snapshot.get("status").and_then(Value::as_str) == Some("failed") {
            write_hatch_task_pipeline_state(task_dir, "failed", Some(stage), None)?;
            return Ok(());
        }
        if snapshot.get("status").and_then(Value::as_str) == Some("needs-review") {
            write_hatch_task_pipeline_state(task_dir, "completed", Some("package"), None)?;
            return Ok(());
        }
    }
    write_hatch_task_pipeline_state(task_dir, "completed", Some("package"), None)
}

fn run_hatch_task_pipeline_background(
    task_dir: PathBuf,
    task_id: String,
    stages: &'static [&'static str],
) {
    let result: Result<(), String> = (|| {
        let executor = CommandHatchTaskExecutor::from_environment()?;
        run_hatch_task_pipeline_stages(&task_dir, stages, &executor)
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

#[cfg(test)]
mod retry_scope_tests {
    use super::*;
    use std::cell::RefCell;

    #[derive(Default)]
    struct MissingImagesExecutor(RefCell<Vec<&'static str>>);

    impl HatchTaskExecutor for MissingImagesExecutor {
        fn run_generate(&self, _: &Path, _: &Path) -> Result<(), String> {
            panic!("QA/package-only retry must never submit pending images")
        }
        fn run_bgremove(&self, _: &Path, _: &Path) -> Result<(), String> {
            panic!("QA/package-only retry must not process missing raw images")
        }
        fn run_qa(&self, _: &Path) -> Result<(), String> {
            self.0.borrow_mut().push("qa");
            Err("missing-final-image".to_owned())
        }
        fn run_package(&self, _: &Path, _: &Path) -> Result<(), String> {
            self.0.borrow_mut().push("package");
            Err("missing-final-image".to_owned())
        }
    }

    #[test]
    fn qa_and_package_retries_keep_pending_native_material_unsubmitted_after_reload() {
        for (retry_kind, expected_stage) in [("rerun-qa", "qa"), ("repackage", "package")] {
            let root = tempfile::tempdir().unwrap();
            let request = json!({"petName":"仅本地复检",
                "actionPlan":{"format":"z-pet-action-plan","version":1,"groups":[{"id":"idle","behavior":{"stateGroupId":"idle"},"visual":{"slotRef":"idle","materials":[{"id":"main","prompt":"Original lantern"}]}}]},
                "generationPlan":{"format":"z-pet-generation-plan","version":1,"packageVersion":"1.0.0","provider":{"id":"grsai","model":"gpt-image-2.5-sunburst","endpoint":"https://grsai.dakka.com.cn","credentialRef":"ai-connection:not-accessed"},"parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},"references":[],"outputs":[{"groupId":"idle","materialId":"main","prompt":"Original lantern"}],"budget":{"maxRequests":2,"maxAttemptsPerOutput":2}}});
            let created = super::super::create_hatch_task_in_root(root.path(), &request).unwrap();
            let task = root
                .path()
                .join(created["taskId"].as_str().unwrap())
                .canonicalize()
                .unwrap();
            let run = task.join("run");
            let before = super::super::read_required_run_json(&run, "jobs.json").unwrap();
            assert_eq!(before["jobs"][0]["attempts"], 0);
            super::super::cleanup::retry_hatch_task_from_resolved_run(
                &run,
                super::super::cleanup::RetryHatchTaskRequest {
                    slot_id: None,
                    retry_kind: Some(retry_kind),
                    package_output: None,
                },
            )
            .unwrap();
            // Reload the durable scope as a fresh pipeline start does. Missing
            // assets must fail locally, with no fallback to the generate stage.
            let stages = requested_pipeline_stages(&run).unwrap();
            assert_eq!(stages[0], expected_stage);
            let executor = MissingImagesExecutor::default();
            assert_eq!(
                run_hatch_task_pipeline_stages(&task, stages, &executor).unwrap_err(),
                "missing-final-image"
            );
            assert_eq!(*executor.0.borrow(), vec![expected_stage]);
            let after = super::super::read_required_run_json(&run, "jobs.json").unwrap();
            assert_eq!(after, before);
            assert_eq!(after["jobs"][0]["status"], "pending");
            assert_eq!(after["jobs"][0]["attempts"], 0);
            assert!(after["jobs"][0].get("provider_job_id").is_none());
            assert!(!run
                .join(after["jobs"][0]["raw_output_path"].as_str().unwrap())
                .exists());
        }
    }
}
