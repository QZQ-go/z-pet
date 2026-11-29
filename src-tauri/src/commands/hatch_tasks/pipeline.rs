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

pub(super) fn set_pipeline_start_stage(
    run_dir: &Path,
    stage: &str,
    slot_id: Option<&str>,
) -> Result<(), String> {
    stages_from(stage)?;
    if slot_id
        .is_some_and(|slot| stage != "generate" || !super::task_root::is_safe_hatch_slot_id(slot))
    {
        return Err("Invalid hatch pipeline retry slot".to_owned());
    }
    let mut request =
        json!({"format":"z-pet-hatch-pipeline-request","version":1,"startStage":stage});
    if let Some(slot) = slot_id {
        request["slotId"] = json!(slot);
    }
    super::write_hatch_run_json(&run_dir.join(PIPELINE_REQUEST), &request)
}

pub(super) fn set_pipeline_resume_submission(run_dir: &Path, slot_id: &str) -> Result<(), String> {
    if !super::task_root::is_safe_hatch_slot_id(slot_id) {
        return Err("Invalid hatch pipeline retry slot".to_owned());
    }
    super::write_hatch_run_json(
        &run_dir.join(PIPELINE_REQUEST),
        &json!({"format":"z-pet-hatch-pipeline-request","version":1,"startStage":"generate","slotId":slot_id,"resumeOnly":true}),
    )
}

fn pipeline_request(run_dir: &Path) -> Result<Option<Value>, String> {
    let Some(request) = super::read_optional_run_json(run_dir, PIPELINE_REQUEST)? else {
        return Ok(None);
    };
    let has_slot = request.get("slotId").is_some();
    let resume_only = request.get("resumeOnly").is_some();
    let expected_keys = match (has_slot, resume_only) {
        (false, false) => 3,
        (true, false) => 4,
        (true, true) => 5,
        (false, true) => return Err("Invalid hatch pipeline request".to_owned()),
    };
    if request["format"] != "z-pet-hatch-pipeline-request"
        || request["version"].as_u64() != Some(1)
        || request
            .as_object()
            .is_none_or(|object| object.len() != expected_keys)
        || (resume_only && (request["resumeOnly"] != true || request["startStage"] != "generate"))
        || (has_slot
            && (request["startStage"] != "generate"
                || !request["slotId"]
                    .as_str()
                    .is_some_and(super::task_root::is_safe_hatch_slot_id)))
    {
        return Err("Invalid hatch pipeline request".to_owned());
    }
    stages_from(request["startStage"].as_str().unwrap_or(""))?;
    Ok(Some(request))
}

pub(super) fn is_resume_submission(run_dir: &Path) -> Result<bool, String> {
    Ok(pipeline_request(run_dir)?.is_some_and(|request| request["resumeOnly"] == true))
}

fn requested_pipeline_stages(run_dir: &Path) -> Result<&'static [&'static str], String> {
    let request = pipeline_request(run_dir)?;
    stages_from(
        request
            .as_ref()
            .and_then(|request| request["startStage"].as_str())
            .unwrap_or("generate"),
    )
}

/// The paid stage and normalization share this durable selector. Reading it
/// again on restart must preserve a single-output repair's reviewed scope.
pub(super) fn generation_job_indices(
    run_dir: &Path,
    manifest: &Value,
) -> Result<Vec<usize>, String> {
    let request = pipeline_request(run_dir)?;
    let slot = request
        .as_ref()
        .and_then(|request| request["slotId"].as_str());
    let jobs = manifest["jobs"]
        .as_array()
        .ok_or_else(|| "Hatch task jobs manifest is invalid".to_owned())?;
    let selected: Vec<_> = jobs
        .iter()
        .enumerate()
        .filter(|(_, job)| slot.is_none_or(|slot| job["slot_id"] == slot))
        .map(|(index, _)| index)
        .collect();
    if slot.is_some() && selected.is_empty() {
        return Err("Hatch task retry slot was not found".to_owned());
    }
    Ok(selected)
}

pub(super) fn normalization_job_indices(
    run_dir: &Path,
    manifest: &Value,
) -> Result<Vec<usize>, String> {
    if is_resume_submission(run_dir)? {
        return manifest["jobs"]
            .as_array()
            .map(|jobs| (0..jobs.len()).collect())
            .ok_or_else(|| "Hatch task jobs manifest is invalid".to_owned());
    }
    generation_job_indices(run_dir, manifest)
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
    super::reference::validate_persisted_idle_motion_style(&request)?;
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
    ai_settings_path: Option<PathBuf>,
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
    if pipeline_request(&run_dir)?
        .and_then(|request| request["slotId"].as_str().map(str::to_owned))
        .is_some()
        && !super::read_required_run_json(&run_dir, "zpet_request.json")?
            .get("generationPlan")
            .is_some()
    {
        // The legacy external CLI has no reviewed slot selector. Refuse
        // before starting it; silently running all pending jobs would widen
        // a single-output retry into unapproved paid work.
        return Err("Hatch task scoped retry unsupported for legacy executor".to_owned());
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

    write_hatch_task_pipeline_state(&task_dir, "running", Some(stages[0]), None)?;
    let task_dir_for_thread = task_dir.clone();
    let task_id_for_thread = task_id.to_string();
    thread::spawn(move || {
        run_hatch_task_pipeline_background(
            task_dir_for_thread,
            task_id_for_thread,
            stages,
            ai_settings_path,
        );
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
    ai_settings_path: Option<PathBuf>,
) {
    let result: Result<(), String> = (|| {
        let executor = CommandHatchTaskExecutor::from_environment(ai_settings_path)?;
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

    #[test]
    fn target_retry_generation_scope_excludes_other_pending_slots() {
        let root = tempfile::tempdir().unwrap();
        let action = json!({"format":"z-pet-action-plan","version":1,"groups":[{"id":"rest","behavior":{"stateGroupId":"idle"},"visual":{"slotRef":"idle","materials":[{"id":"a","prompt":"Rest A"},{"id":"b","prompt":"Rest B"}]}}]});
        let outputs = action["groups"][0]["visual"]["materials"]
            .as_array()
            .unwrap()
            .iter()
            .map(|material| json!({"groupId":"rest","materialId":material["id"],"prompt":material["prompt"]}))
            .collect::<Vec<_>>();
        let plan = json!({"format":"z-pet-generation-plan","version":1,"packageVersion":"1.0.0","provider":{"id":"grsai","model":"gpt-image-2.5-sunburst","endpoint":"https://grsai.dakka.com.cn","credentialRef":"ai-connection:fixture"},"parameters":{"quality":"xhigh","dimensions":"2880x2880","background":"transparent","outputFormat":"png"},"references":[],"outputs":outputs,"budget":{"maxRequests":4,"maxAttemptsPerOutput":2}});
        let created = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"单张重试范围","actionPlan":action,"generationPlan":plan}),
        )
        .unwrap();
        let task = root
            .path()
            .join(created["taskId"].as_str().unwrap())
            .canonicalize()
            .unwrap();
        let run = task.join("run");
        let mut jobs = super::super::read_required_run_json(&run, "jobs.json").unwrap();
        jobs["jobs"][0]["status"] = json!("failed");
        jobs["jobs"][0]["attempts"] = json!(1);
        jobs["jobs"][0]["submission_state"] = json!("failed");
        assert_eq!(jobs["jobs"][1]["status"], "pending");
        assert_eq!(jobs["jobs"][1]["attempts"], 0);
        super::super::write_hatch_run_json(&run.join("jobs.json"), &jobs).unwrap();
        super::super::cleanup::retry_hatch_task_from_resolved_run(
            &run,
            super::super::cleanup::RetryHatchTaskRequest {
                slot_id: jobs["jobs"][0]["slot_id"].as_str(),
                retry_kind: Some("retry-slot"),
                package_output: None,
            },
        )
        .unwrap();

        let reloaded = super::super::read_required_run_json(&run, "jobs.json").unwrap();
        assert_eq!(reloaded["jobs"][0]["status"], "pending");
        assert_eq!(reloaded["jobs"][1]["status"], "pending");
        assert_eq!(reloaded["jobs"][1]["attempts"], 0);
        assert_eq!(generation_job_indices(&run, &reloaded).unwrap(), vec![0]);
        assert_eq!(
            generation_job_indices(
                &run,
                &json!({"jobs":[{"slot_id":"unknown","status":"pending","attempts":0}]})
            )
            .unwrap_err(),
            "Hatch task retry slot was not found"
        );
    }

    #[test]
    fn scoped_retry_refuses_legacy_executor_before_pipeline_starts() {
        let root = tempfile::tempdir().unwrap();
        let action = json!({"format":"z-pet-action-plan","version":1,"groups":[{"id":"rest","behavior":{"stateGroupId":"idle"},"visual":{"slotRef":"idle","materials":[{"id":"a","prompt":"Rest A"},{"id":"b","prompt":"Rest B"}]}}]});
        let created = super::super::create_hatch_task_in_root(
            root.path(),
            &json!({"petName":"旧执行器单张重试","actionPlan":action}),
        )
        .unwrap();
        let task_id = created["taskId"].as_str().unwrap();
        let task = root.path().join(task_id).canonicalize().unwrap();
        let run = task.join("run");
        super::super::cleanup::retry_hatch_task_from_resolved_run(
            &run,
            super::super::cleanup::RetryHatchTaskRequest {
                slot_id: Some("rest:a"),
                retry_kind: Some("retry-slot"),
                package_output: None,
            },
        )
        .unwrap();
        assert_eq!(
            start_hatch_task_pipeline_from_resolved_task_dir(&task, task_id, None).unwrap_err(),
            "Hatch task scoped retry unsupported for legacy executor"
        );
        assert!(!is_pipeline_active(task_id));
        assert!(!task
            .join(super::super::constants::HATCH_TASK_PIPELINE_STATE_FILE_NAME)
            .exists());
    }

    #[test]
    fn resume_submission_marker_is_durable_and_strictly_scoped() {
        let root = tempfile::tempdir().unwrap();
        let run = root.path().join("run");
        std::fs::create_dir_all(&run).unwrap();
        let run = run.canonicalize().unwrap();
        set_pipeline_resume_submission(&run, "idle:a").unwrap();
        assert!(is_resume_submission(&run).unwrap());
        assert_eq!(requested_pipeline_stages(&run).unwrap()[0], "generate");
        assert_eq!(
            generation_job_indices(
                &run,
                &json!({"jobs":[{"slot_id":"idle:a"},{"slot_id":"idle:b"}]})
            )
            .unwrap(),
            vec![0]
        );
        super::super::write_hatch_run_json(
            &run.join(PIPELINE_REQUEST),
            &json!({"format":"z-pet-hatch-pipeline-request","version":1,"startStage":"generate","slotId":"idle:a","resumeOnly":false}),
        )
        .unwrap();
        assert!(pipeline_request(&run).is_err());
    }
}
