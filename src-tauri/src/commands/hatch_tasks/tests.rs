use super::executor::{
    resolve_hatch_provider_credentials_from_file, wait_for_hatch_child, HatchCommandChild,
    HatchProviderCredentials, HatchTaskExecutor,
};
use super::markers::{write_hatch_task_cancel_marker, write_hatch_task_pipeline_state};
use super::*;
use crate::commands::diagnostics::{diagnostics_list_recent_buffer_events, lock_diagnostic_tests};
use serde_json::json;
use std::cell::RefCell;
#[cfg(unix)]
use std::os::unix::process::ExitStatusExt;
#[cfg(windows)]
use std::os::windows::process::ExitStatusExt;
use std::path::PathBuf;
use std::process::ExitStatus;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);

#[test]
fn cancelled_submitted_job_projects_slot_only_resume_action() {
    let provider_job_id = "private-provider-job-id";
    let snapshot = snapshot::build_task_snapshot_with_status_override(
        &json!({"taskId":"hatch-abc123","petName":"已提交任务","generationPlan":{"provider":{"id":"grsai"}}}),
        &[
            json!({"slot_id":"rest:main","status":"running","submission_state":"submitted","provider_job_id":provider_job_id}),
        ],
        None,
        None,
        false,
        false,
        None,
        snapshot::CleanupSnapshotState::NotStarted,
        Some(("cancelled", "cleanup")),
        None,
    );
    assert_eq!(
        snapshot["retryActions"],
        json!([{"id":"resume-submission:rest:main","kind":"resume-submission","slotId":"rest:main"}])
    );
    assert!(!snapshot.to_string().contains(provider_job_id));
}

#[test]
fn ipc_hatch_paths_are_bound_to_one_managed_task() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("hatch-tasks");
    let task = root.join("hatch-abc123");
    let run = task.join("run");
    fs::create_dir_all(&run).unwrap();
    let canonical_run = run.canonicalize().unwrap();
    assert_eq!(
        resolve_managed_hatch_run_dir(&root, run.to_str().unwrap()).unwrap(),
        canonical_run
    );
    let outside = temp.path().join("outside");
    fs::create_dir(&outside).unwrap();
    assert!(resolve_managed_hatch_run_dir(&root, outside.to_str().unwrap()).is_err());
    assert!(resolve_managed_hatch_run_dir(&root, task.to_str().unwrap()).is_err());
    assert!(validate_hatch_package_output_for_run(
        &canonical_run,
        Some(task.join("pet.zpet").to_str().unwrap())
    )
    .is_ok());
    assert!(validate_hatch_package_output_for_run(
        &canonical_run,
        Some(temp.path().join("other.zpet").to_str().unwrap())
    )
    .is_err());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&outside, task.join("pet.zpet")).unwrap();
        assert!(validate_hatch_package_output_for_run(
            &canonical_run,
            Some(task.join("pet.zpet").to_str().unwrap())
        )
        .is_err());
        std::os::unix::fs::symlink(&task, root.join("hatch-alias")).unwrap();
        assert!(resolve_managed_hatch_run_dir(
            &root,
            root.join("hatch-alias/run").to_str().unwrap()
        )
        .is_err());
    }
}

struct WaitingFakeChild {
    killed: bool,
    waited: bool,
}

impl HatchCommandChild for WaitingFakeChild {
    fn try_wait(&mut self) -> Result<Option<ExitStatus>, String> {
        Ok(None)
    }

    fn kill(&mut self) -> Result<(), String> {
        self.killed = true;
        Ok(())
    }

    fn wait(&mut self) -> Result<ExitStatus, String> {
        self.waited = true;
        Ok(ExitStatus::from_raw(15))
    }
}

#[derive(Default)]
struct FakeHatchTaskExecutor {
    calls: RefCell<Vec<String>>,
    provider_credentials: HatchProviderCredentials,
    fail_package: bool,
    fail_without_snapshot: bool,
}

impl HatchTaskExecutor for FakeHatchTaskExecutor {
    fn run_generate(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String> {
        self.calls.borrow_mut().push(format!(
            "generate:{}:cancel={}:progress={}:email={}:password={}",
            run_dir.display(),
            task_dir.join(HATCH_TASK_CANCEL_FILE_NAME).exists(),
            task_dir.join(HATCH_TASK_PROGRESS_FILE_NAME).exists(),
            self.provider_credentials.email.is_some(),
            self.provider_credentials.password.is_some()
        ));
        let jobs_path = run_dir.join("jobs.json");
        let mut jobs_manifest = read_required_run_json(run_dir, "jobs.json")?;
        let jobs = jobs_manifest
            .get_mut("jobs")
            .and_then(Value::as_array_mut)
            .ok_or_else(|| "Hatch task jobs manifest is invalid".to_string())?;
        for job in jobs.iter_mut() {
            let Some(job) = job.as_object_mut() else {
                continue;
            };
            let slot_id = job
                .get("slot_id")
                .and_then(Value::as_str)
                .unwrap_or("slot")
                .to_string();
            let raw_output_path = job
                .get("raw_output_path")
                .and_then(Value::as_str)
                .unwrap_or("raw/slot.png")
                .to_string();
            job.insert("status".to_string(), json!("completed"));
            job.insert("attempts".to_string(), json!(1));
            job.insert(
                "provider_job_id".to_string(),
                json!(format!("job-{slot_id}")),
            );
            job.insert(
                "provider_asset_id".to_string(),
                json!(format!("asset-{slot_id}")),
            );
            job.insert("raw_exists".to_string(), json!(true));
            job.insert(
                "repair".to_string(),
                json!({
                    "suggested_action": "bgremove",
                    "last_error": "",
                }),
            );
            let raw_path = run_dir.join(raw_output_path);
            if let Some(parent) = raw_path.parent() {
                fs::create_dir_all(parent).expect("raw parent should be created");
            }
            fs::write(raw_path, b"raw").expect("raw output should be written");
        }
        write_hatch_run_json(&jobs_path, &jobs_manifest)?;
        Ok(())
    }

    fn run_bgremove(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String> {
        self.calls.borrow_mut().push(format!(
            "bgremove:{}:cancel={}:progress={}",
            run_dir.display(),
            task_dir.join(HATCH_TASK_CANCEL_FILE_NAME).exists(),
            task_dir.join(HATCH_TASK_PROGRESS_FILE_NAME).exists()
        ));
        let jobs_path = run_dir.join("jobs.json");
        let mut jobs_manifest = read_required_run_json(run_dir, "jobs.json")?;
        let jobs = jobs_manifest
            .get_mut("jobs")
            .and_then(Value::as_array_mut)
            .ok_or_else(|| "Hatch task jobs manifest is invalid".to_string())?;
        for job in jobs.iter_mut() {
            let Some(job) = job.as_object_mut() else {
                continue;
            };
            let final_output_path = job
                .get("final_output_path")
                .and_then(Value::as_str)
                .unwrap_or("final/slot.webp")
                .to_string();
            let transparent_output_path = job
                .get("transparent_output_path")
                .and_then(Value::as_str)
                .unwrap_or("transparent/slot.webp")
                .to_string();
            for relative_path in [&transparent_output_path, &final_output_path] {
                let output = run_dir.join(relative_path);
                if let Some(parent) = output.parent() {
                    fs::create_dir_all(parent).expect("asset parent should be created");
                }
                fs::write(output, b"asset").expect("asset should be written");
            }
            job.insert("status".to_string(), json!("completed"));
            job.insert("transparent_exists".to_string(), json!(true));
            job.insert("final_exists".to_string(), json!(true));
            job.insert("final_format".to_string(), json!("webp"));
            job.insert("final_size_bytes".to_string(), json!(5));
            job.insert(
                "repair".to_string(),
                json!({
                    "suggested_action": "qa",
                    "last_error": "",
                }),
            );
        }
        write_hatch_run_json(&jobs_path, &jobs_manifest)?;
        Ok(())
    }

    fn run_qa(&self, run_dir: &Path) -> Result<(), String> {
        self.calls
            .borrow_mut()
            .push(format!("qa:{}", run_dir.display()));
        write_json_file(
            &run_dir.join("qa/slot-coverage.json"),
            json!({
                "required_total": 2,
                "required_covered": 2,
                "slots": [
                    {"slot_id": "idle", "required": true, "covered": true},
                    {"slot_id": "working", "required": true, "covered": true}
                ],
            }),
        );
        write_json_file(
            &run_dir.join("qa/run-summary.json"),
            json!({
                "status": "pass",
                "asset_total": 3,
                "asset_ok": 2,
                "required_total": 2,
                "required_covered": 2,
                "blocking_asset_failed": 0,
            }),
        );
        Ok(())
    }

    fn run_package(&self, run_dir: &Path, package_output: &Path) -> Result<(), String> {
        self.calls
            .borrow_mut()
            .push(format!("package:{}", package_output.display()));
        if self.fail_without_snapshot {
            return Err("Hatch task executor failed".to_string());
        }
        if self.fail_package {
            write_json_file(
                &run_dir.join("qa/slot-coverage.json"),
                json!({
                    "required_total": 2,
                    "required_covered": 1,
                    "slots": [
                        {"slot_id": "idle", "required": true, "covered": true},
                        {"slot_id": "working", "required": true, "covered": false}
                    ],
                }),
            );
            write_json_file(
                &run_dir.join("qa/run-summary.json"),
                json!({
                    "status": "fail",
                    "asset_total": 3,
                    "asset_ok": 1,
                    "required_total": 2,
                    "required_covered": 1,
                    "blocking_asset_failed": 0,
                }),
            );
            return Err("Hatch task executor failed".to_string());
        }

        self.run_qa(run_dir)?;
        fs::write(run_dir.join(PACKAGE_PREVIEW_RUN_PATH), b"preview")
            .expect("preview should be written");
        fs::write(package_output, b"package").expect("package should be written");
        Ok(())
    }
}

fn create_test_root() -> PathBuf {
    let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
    let unique_name = format!(
        "z-pet-hatch-task-test-{}-{}-{}",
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

fn write_json_file(path: &Path, value: Value) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).expect("test parent should be created");
    }
    fs::write(
        path,
        serde_json::to_string_pretty(&value).expect("test JSON should serialize"),
    )
    .expect("test JSON should be written");
}

fn write_minimal_run(run_dir: &Path) {
    write_json_file(
        &run_dir.join("zpet_request.json"),
        json!({
            "format": "z-pet-hatch-run",
            "version": 1,
            "pet": {"name": "小Z"},
            "profile": {"id": "single-image-suite"},
        }),
    );
    write_json_file(
        &run_dir.join("jobs.json"),
        json!({
            "format": "z-pet-hatch-jobs",
            "version": 1,
            "jobs": [
                {"slot_id": "idle", "required": true, "status": "pending"},
                {"slot_id": "working", "required": true, "status": "pending"},
                {"slot_id": "gallery-working-research", "required": false, "status": "pending"}
            ],
        }),
    );
}

mod reference_staging {
    use super::*;

    #[test]
    fn hatch_task_create_persists_interaction_profile() {
        let root = create_test_root();
        let snapshot = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "守夜人",
                "interactionProfile": {
                    "relationship": "  高冷的男性守夜人，公事公办  ",
                    "upperBodyClick": "observe",
                    "lowerBodyClick": "none",
                    "freeActivity": [],
                    "forbiddenStates": ["shy"],
                },
            }),
        )
        .expect("task with valid profile should be created");

        assert_eq!(snapshot["interaction"]["origin"], "hatch-profile");
        assert_eq!(
            snapshot["interaction"]["relationship"],
            "高冷的男性守夜人，公事公办"
        );
        assert_eq!(snapshot["interaction"]["upperBodyClick"], "observe");
        assert_eq!(snapshot["interaction"]["lowerBodyClick"], "none");
        assert_eq!(snapshot["interaction"]["forbiddenStates"], json!(["shy"]));

        let task_id = snapshot["taskId"]
            .as_str()
            .expect("task id should be present");
        let run_dir = root
            .join(task_id)
            .join("run")
            .canonicalize()
            .expect("run dir should resolve");
        let request =
            read_required_run_json(&run_dir, "zpet_request.json").expect("request should read");
        assert_eq!(request["pet"]["interaction"]["upperBodyClick"], "observe");
        assert_eq!(request["pet"]["interaction"]["lowerBodyClick"], "none");
        assert_eq!(
            request["pet"]["interaction"]["forbiddenStates"],
            json!(["shy"])
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_create_persists_idle_motion_style_for_package_assembly() {
        let root = create_test_root();
        let snapshot = create_hatch_task_in_root(
            &root,
            &json!({
                "petName": "砂金",
                "idleMotionStyle": "vertical",
            }),
        )
        .expect("task with a vertical idle style should be created");
        let task_id = snapshot["taskId"].as_str().unwrap();
        let run_dir = root.join(task_id).join("run").canonicalize().unwrap();
        let request = read_required_run_json(&run_dir, "zpet_request.json").unwrap();
        assert_eq!(request["pet"]["idleMotionStyle"], "vertical");
        assert!(super::reference::validate_persisted_idle_motion_style(&request).is_ok());

        // An explicit sway is kept in the request so the assembler does not
        // apply its vertical default over the author's choice.
        let sway_snapshot = create_hatch_task_in_root(
            &root,
            &json!({
                "petName": "轻摆",
                "idleMotionStyle": "sway",
            }),
        )
        .expect("task with a sway idle style should be created");
        let sway_run_dir = root
            .join(sway_snapshot["taskId"].as_str().unwrap())
            .join("run")
            .canonicalize()
            .unwrap();
        let sway_request = read_required_run_json(&sway_run_dir, "zpet_request.json").unwrap();
        assert_eq!(sway_request["pet"]["idleMotionStyle"], "sway");
        assert!(super::reference::validate_persisted_idle_motion_style(&sway_request).is_ok());

        let default_snapshot =
            create_hatch_task_in_root(&root, &json!({"petName": "缺省"})).unwrap();
        let default_run_dir = root
            .join(default_snapshot["taskId"].as_str().unwrap())
            .join("run")
            .canonicalize()
            .unwrap();
        let default_request =
            read_required_run_json(&default_run_dir, "zpet_request.json").unwrap();
        assert!(default_request["pet"].get("idleMotionStyle").is_none());

        let invalid = read_hatch_create_request(&json!({
            "petName": "错拼",
            "idleMotionStyle": "vertical-breathing",
        }));
        assert!(invalid.is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn persisted_idle_motion_style_rejects_unknown_values() {
        for value in [json!(null), json!("vertical-breathing"), json!(1)] {
            let request = json!({"pet": {"idleMotionStyle": value}});
            assert!(super::reference::validate_persisted_idle_motion_style(&request).is_err());
        }
        assert!(
            super::reference::validate_persisted_idle_motion_style(&json!({"pet": {}})).is_ok()
        );
    }

    #[test]
    fn hatch_task_create_rejects_invalid_interaction_profiles() {
        let root = create_test_root();
        let invalid_profiles = [
            json!({"salute": "always"}),
            json!({"relationship": "长".repeat(201)}),
            json!({"relationship": "bad\u{7f}value"}),
            json!({"relationship": "bad\u{0}value"}),
            json!({"upperBodyClick": "flirt"}),
            json!({"relationship": "see https://example.test/key"}),
            json!({"freeActivity": ["rest-phone", "rest-phone"]}),
            json!({"freeActivity": ["../unsafe"]}),
            json!({"forbiddenStates": []}),
            json!({"forbiddenStates": ["shy", "shy"]}),
            json!({}),
            json!({"lowerBodyClick": "shy", "forbiddenStates": ["shy"]}),
            json!({"upperBodyClick": "smug", "forbiddenStates": ["smug"]}),
        ];
        for profile in invalid_profiles {
            let result = create_hatch_task_in_root(
                &root,
                &json!({
                    "profileId": "neutral-minimal",
                    "petName": "小Z",
                    "interactionProfile": profile,
                }),
            );
            assert!(
                result.is_err(),
                "expected profile to be rejected: {profile}"
            );
        }

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn corrupt_persisted_interaction_is_rejected_before_snapshot_and_executor() {
        let root = create_test_root();
        let snapshot = create_hatch_task_in_root(&root, &json!({"petName": "fixture"})).unwrap();
        let task_dir = root.join(snapshot["taskId"].as_str().unwrap());
        let run_dir = task_dir.join("run").canonicalize().unwrap();
        let mut request = read_required_run_json(&run_dir, "zpet_request.json").unwrap();
        request["pet"]["interaction"] = json!({"upperBodyClick": "unknown-route"});
        write_hatch_run_json(&run_dir.join("zpet_request.json"), &request).unwrap();
        assert!(
            load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted).is_err()
        );
        let executor = FakeHatchTaskExecutor::default();
        assert!(
            execute_hatch_task_from_resolved_task_dir(&task_dir, "generate", &executor).is_err()
        );
        assert!(executor.calls.borrow().is_empty());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_create_prepares_queued_run_without_paths() {
        let root = create_test_root();
        let snapshot = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "  Hatch 小Z  ",
                "description": "  会提醒我休息\n也会吐槽 bug  ",
                "style": "  Q版动漫  ",
            }),
        )
        .expect("task should be created");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["format"], TASK_SNAPSHOT_FORMAT);
        assert_eq!(snapshot["status"], "queued");
        assert_eq!(snapshot["phase"], "prepare");
        assert_eq!(snapshot["profileId"], "neutral-minimal");
        assert_eq!(snapshot["petName"], "Hatch 小Z");
        assert!(snapshot["taskId"]
            .as_str()
            .expect("task id should be present")
            .starts_with("hatch-"));
        assert_eq!(snapshot["progress"]["requiredCovered"], 0);
        assert_eq!(snapshot["progress"]["requiredTotal"], 1);
        assert_eq!(snapshot["artifact"]["available"], false);
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));

        let task_id = snapshot["taskId"]
            .as_str()
            .expect("task id should be a string");
        let run_dir = root
            .join(task_id)
            .join("run")
            .canonicalize()
            .expect("run dir should resolve");
        assert!(run_dir.join("zpet_request.json").exists());
        assert!(run_dir.join("jobs.json").exists());
        assert!(run_dir.join("prompts/0-idle--0-idle-image.txt").exists());
        let request = read_required_run_json(&run_dir, "zpet_request.json").unwrap();
        assert_eq!(request["profile"]["id"], "neutral-minimal");
        assert_eq!(request["actionPlan"]["groups"].as_array().unwrap().len(), 1);
        assert_eq!(
            request["actionPlan"]["groups"][0]["behavior"]["stateGroupId"],
            "idle"
        );

        let loaded = load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted)
            .expect("created run should be loadable");
        let request =
            read_required_run_json(&run_dir, "zpet_request.json").expect("request should read");
        assert_eq!(loaded["taskId"], task_id);
        assert_eq!(loaded["status"], "queued");
        assert_eq!(request["provider"]["id"], "app-native-cli");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_create_uses_only_declared_action_plan_jobs_and_prompts() {
        let root = create_test_root();
        let plan = json!({
            "format": "z-pet-action-plan",
            "version": 1,
            "groups": [
                {"id": "idle-cat", "display": {"name": "自然休息", "description": "四足猫自然静息"}, "behavior": {"stateGroupId": "idle"}, "visual": {"slotRef": "idle", "materials": [{"id": "idle-pose", "promptTitle": "自然休息", "prompt": "A four-legged cat rests naturally.", "required": true}]}},
                {"id": "grooming", "display": {"name": "理毛", "description": "整理脸颊和耳朵"}, "behavior": {"stateGroupId": "free-activity", "duration": {"durationMs": 4200}, "returnTarget": {"type": "previous"}}, "visual": {"slotRef": "free-activity", "materials": [{"id": "groom-cheeks", "promptTitle": "理毛", "prompt": "A four-legged cat grooms its cheeks with a paw."}]}},
                {"id": "stretch", "display": {"name": "伸懒腰", "description": "前肢伸展"}, "behavior": {"stateGroupId": "free-activity"}, "visual": {"slotRef": "free-activity", "materials": [{"id": "stretch-front", "promptTitle": "伸懒腰", "prompt": "A four-legged cat stretches its front legs."}]}}
            ]
        });
        let created =
            create_hatch_task_in_root(&root, &json!({"petName": "猫", "actionPlan": plan}))
                .unwrap();
        let task_id = created["taskId"].as_str().unwrap();
        let run_dir = root.join(task_id).join("run").canonicalize().unwrap();
        let request = read_required_run_json(&run_dir, "zpet_request.json").unwrap();
        let jobs = read_required_run_json(&run_dir, "jobs.json").unwrap();
        assert_eq!(created["profileId"], "role-action-plan");
        assert_eq!(request["profile"]["id"], "role-action-plan");
        assert_eq!(jobs["profile_id"], "role-action-plan");
        assert_eq!(jobs["jobs"].as_array().unwrap().len(), 3);
        assert_eq!(request["profile"]["slots"].as_array().unwrap().len(), 3);
        assert_eq!(
            fs::read_to_string(run_dir.join("prompts/1-grooming--0-groom-cheeks.txt")).unwrap(),
            "A four-legged cat grooms its cheeks with a paw.\n"
        );
        assert_eq!(
            request["actionPlan"]["groups"][1]["behavior"]["duration"]["durationMs"],
            4200
        );
        assert_eq!(
            request["actionPlan"]["groups"][1]["behavior"]["returnTarget"]["type"],
            "previous"
        );
        let serialized = serde_json::to_string(&created).unwrap();
        assert!(!serialized.contains("grooms its cheeks"));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_create_rejects_plan_that_interaction_references_outside_free_groups() {
        let root = create_test_root();
        let result = create_hatch_task_in_root(
            &root,
            &json!({
                "petName": "猫",
                "interactionProfile": {"freeActivity": ["rest-phone"]},
                "actionPlan": {"format": "z-pet-action-plan", "version": 1, "groups": [
                    {"id": "idle-cat", "behavior": {"stateGroupId": "idle"}, "visual": {"slotRef": "idle", "materials": [{"id": "rest", "prompt": "Rest"}]}}
                ]}
            }),
        );
        assert!(result.is_err());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_create_stages_reference_without_source_path() {
        let root = create_test_root();
        let source = root.join("source-ref.png");
        fs::write(&source, b"reference-bytes").expect("reference should be written");

        let snapshot = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
                "reference": {
                    "kind": "image",
                    "displayName": "source-ref.png",
                    "sourcePath": source.to_string_lossy(),
                },
            }),
        )
        .expect("task should be created");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");
        let task_id = snapshot["taskId"]
            .as_str()
            .expect("task id should be present");
        let run_dir = root
            .join(task_id)
            .join("run")
            .canonicalize()
            .expect("run dir should resolve");
        let request =
            read_required_run_json(&run_dir, "zpet_request.json").expect("request should read");
        let reference = request["reference"]
            .as_object()
            .expect("reference should be staged");

        assert_eq!(snapshot["reference"]["kind"], "image");
        assert_eq!(snapshot["reference"]["displayName"], "source-ref.png");
        assert_eq!(snapshot["reference"]["mime"], "image/png");
        assert_eq!(snapshot["reference"]["size"], 15);
        assert_eq!(reference["file_name"], "source-ref.png");
        assert_eq!(reference["path"], "reference/reference.png");
        assert_eq!(reference["size_bytes"], 15);
        assert_eq!(
            reference["sha256"],
            "5c5922f2e2a3670b5f87238715463594e30b45b6c1cfcbb51c349ab3acb35deb"
        );
        assert_eq!(
            snapshot["reference"]["sha256"],
            "5c5922f2e2a3670b5f87238715463594e30b45b6c1cfcbb51c349ab3acb35deb"
        );
        assert!(run_dir.join("reference/reference.png").exists());
        assert!(!serialized.contains(source.to_str().expect("source path should be unicode")));
        assert!(!serialized.contains(root.to_str().expect("root path should be unicode")));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_create_rejects_sensitive_request_text() {
        let root = create_test_root();
        let result = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
                "description": "source file:///Users/demo/private/ref.png",
            }),
        );

        assert!(result.is_err());
        assert_eq!(
            fs::read_dir(&root)
                .expect("root should be readable")
                .count(),
            0
        );

        let _ = fs::remove_dir_all(root);
    }
}

mod executor_pipeline {
    use super::*;

    #[test]
    fn hatch_task_execute_runs_generate_stage_without_paths() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor::default();

        let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, "generate", &executor)
            .expect("generate execute should return snapshot");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");
        let canonical_run_dir = task_dir
            .join("run")
            .canonicalize()
            .expect("run dir should resolve");
        let jobs =
            read_required_run_json(&canonical_run_dir, "jobs.json").expect("jobs should read");

        assert_eq!(snapshot["taskId"], task_id);
        assert_eq!(snapshot["status"], "running");
        assert_eq!(snapshot["phase"], "background-removal");
        assert_eq!(snapshot["progress"]["assetOk"], 1);
        assert!(task_dir.join("run/raw/0-idle--0-idle-image.png").exists());
        assert_eq!(jobs["jobs"][0]["status"], "completed");
        assert_eq!(jobs["jobs"][0]["provider_job_id"], "job-idle:idle-image");
        assert_eq!(
            jobs["jobs"][0]["provider_asset_id"],
            "asset-idle:idle-image"
        );
        assert_eq!(jobs["jobs"][0]["repair"]["suggested_action"], "bgremove");
        assert!(executor.calls.borrow()[0].starts_with("generate:"));
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_generate_can_use_local_provider_credentials_without_snapshot_leakage() {
        let root = create_test_root();
        let credentials_path = root.join("credentials.json");
        fs::write(
            &credentials_path,
            json!({
                "version": 1,
                "providers": {
                    "hatch-provider:email": {
                        "type": "apiKey",
                        "value": "account@example.test"
                    },
                    "hatch-provider:password": {
                        "type": "apiKey",
                        "value": "super-secret-password"
                    }
                }
            })
            .to_string(),
        )
        .expect("credentials fixture should write");
        let provider_credentials = resolve_hatch_provider_credentials_from_file(&credentials_path)
            .expect("hatch credentials should resolve");
        assert_eq!(
            provider_credentials.email.as_deref(),
            Some("account@example.test")
        );
        assert_eq!(
            provider_credentials.password.as_deref(),
            Some("super-secret-password")
        );
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor {
            provider_credentials,
            ..FakeHatchTaskExecutor::default()
        };

        let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, "generate", &executor)
            .expect("generate execute should return snapshot");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert!(executor.calls.borrow()[0].contains("email=true:password=true"));
        assert!(!serialized.contains("account@example.test"));
        assert!(!serialized.contains("super-secret-password"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_execute_runs_qa_stage_without_paths() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor::default();

        let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, "qa", &executor)
            .expect("qa execute should return snapshot");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["taskId"], task_id);
        assert_eq!(snapshot["status"], "running");
        assert_eq!(snapshot["phase"], "package");
        assert_eq!(snapshot["progress"]["requiredCovered"], 2);
        assert_eq!(snapshot["artifact"]["available"], false);
        assert!(task_dir.join("run/qa/run-summary.json").exists());
        assert!(executor.calls.borrow()[0].starts_with("qa:"));
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_execute_runs_bgremove_stage_without_paths() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor::default();

        execute_hatch_task_from_resolved_task_dir(&task_dir, "generate", &executor)
            .expect("generate should prepare raw assets");
        let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, "bgremove", &executor)
            .expect("bgremove execute should return snapshot");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");
        let canonical_run_dir = task_dir
            .join("run")
            .canonicalize()
            .expect("run dir should resolve");
        let jobs =
            read_required_run_json(&canonical_run_dir, "jobs.json").expect("jobs should read");

        assert_eq!(snapshot["taskId"], task_id);
        assert_eq!(snapshot["status"], "running");
        assert_eq!(snapshot["phase"], "qa");
        assert_eq!(snapshot["progress"]["assetOk"], 1);
        assert!(task_dir
            .join("run/final/0-idle--0-idle-image.webp")
            .exists());
        assert_eq!(jobs["jobs"][0]["status"], "completed");
        assert_eq!(jobs["jobs"][0]["final_exists"], true);
        assert_eq!(jobs["jobs"][0]["final_format"], "webp");
        assert_eq!(jobs["jobs"][0]["repair"]["suggested_action"], "qa");
        assert!(executor.calls.borrow()[1].starts_with("bgremove:"));
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_execute_packages_to_private_task_artifact() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor::default();

        let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, "package", &executor)
            .expect("package execute should return snapshot");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["taskId"], task_id);
        assert_eq!(snapshot["status"], "needs-review");
        assert_eq!(snapshot["phase"], "package");
        assert_eq!(snapshot["artifact"]["available"], true);
        assert_eq!(snapshot["artifact"]["hasPreview"], true);
        assert!(snapshot["artifact"]["packageId"]
            .as_str()
            .expect("package id should be present")
            .starts_with("hatch-package-"));
        assert!(task_dir.join(HATCH_TASK_PACKAGE_FILE_NAME).exists());
        assert!(executor.calls.borrow()[0].starts_with("package:"));
        assert!(executor.calls.borrow()[0].ends_with(HATCH_TASK_PACKAGE_FILE_NAME));
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));
        assert!(!serialized.contains(HATCH_TASK_PACKAGE_FILE_NAME));

        let refreshed = get_hatch_task_status_from_resolved_task_dir(&task_dir)
            .expect("task id status should find private package");
        assert_eq!(refreshed["status"], "needs-review");
        assert_eq!(refreshed["artifact"]["available"], true);
        assert!(refreshed["artifact"]["packageId"]
            .as_str()
            .expect("package id should be present")
            .starts_with("hatch-package-"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_open_package_returns_bytes_with_opaque_id_only() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        fs::write(task_dir.join(HATCH_TASK_PACKAGE_FILE_NAME), b"package")
            .expect("package should be written");

        let opened = open_hatch_task_package_from_resolved_task_dir(&task_dir)
            .expect("package should be opened");
        let serialized = serde_json::to_string(&opened).expect("opened package should serialize");

        assert!(opened["packageId"]
            .as_str()
            .expect("package id should be present")
            .starts_with("hatch-package-"));
        assert_eq!(
            opened["bytes"]
                .as_array()
                .expect("bytes should serialize")
                .len(),
            7
        );
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));
        assert!(!serialized.contains(HATCH_TASK_PACKAGE_FILE_NAME));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_open_package_rejects_missing_or_empty_package() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);

        assert_eq!(
            open_hatch_task_package_from_resolved_task_dir(&task_dir).unwrap_err(),
            "Hatch task package output was not found"
        );

        fs::write(task_dir.join(HATCH_TASK_PACKAGE_FILE_NAME), [])
            .expect("empty package should be written");
        assert_eq!(
            open_hatch_task_package_from_resolved_task_dir(&task_dir).unwrap_err(),
            "Hatch task package output payload is invalid"
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_cancel_marks_task_without_paths() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);

        let snapshot =
            cancel_hatch_task_from_resolved_task_dir(&task_dir).expect("task should be cancelled");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["taskId"], task_id);
        assert_eq!(snapshot["status"], "cancelled");
        assert_eq!(snapshot["phase"], "cleanup");
        assert!(task_dir.join(HATCH_TASK_CANCEL_FILE_NAME).exists());
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));
        assert!(!serialized.contains(HATCH_TASK_CANCEL_FILE_NAME));

        let refreshed = get_hatch_task_status_from_resolved_task_dir(&task_dir)
            .expect("cancelled task status should load");
        assert_eq!(refreshed["status"], "cancelled");
        assert_eq!(refreshed["phase"], "cleanup");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_execute_stops_when_cancel_was_requested() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        write_hatch_task_cancel_marker(&task_dir).expect("cancel marker should be written");
        let executor = FakeHatchTaskExecutor::default();

        let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, "generate", &executor)
            .expect("cancelled execute should return snapshot");

        assert_eq!(snapshot["status"], "cancelled");
        assert!(executor.calls.borrow().is_empty());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_command_wait_kills_child_when_cancel_is_requested() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        write_hatch_task_cancel_marker(&task_dir).expect("cancel marker should be written");
        let mut child = WaitingFakeChild {
            killed: false,
            waited: false,
        };

        let result = wait_for_hatch_child(&mut child, Some(&task_dir), Duration::from_millis(0));

        assert_eq!(result.unwrap_err(), "Hatch task executor was cancelled");
        assert!(child.killed);
        assert!(child.waited);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_status_reports_background_pipeline_stage_without_paths() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        write_hatch_task_pipeline_state(&task_dir, "running", Some("bgremove"), None)
            .expect("pipeline state should be written");

        let snapshot = get_hatch_task_status_from_resolved_task_dir(&task_dir)
            .expect("pipeline status should load");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["status"], "running");
        assert_eq!(snapshot["phase"], "background-removal");
        assert_eq!(snapshot["progress"]["stage"], "background-removal");
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));
        assert!(!serialized.contains(HATCH_TASK_PIPELINE_STATE_FILE_NAME));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_status_reports_cli_progress_without_paths() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        write_hatch_run_json(
            &task_dir.join(HATCH_TASK_PROGRESS_FILE_NAME),
            &json!({
                "format": "z-pet-hatch-task-progress",
                "version": 1,
                "status": "running",
                "stage": "bgremove",
                "completed": 3,
                "total": 18,
                "providerPending": 1,
                "providerCompleted": 2,
                "providerTotal": 3,
                "message": "Background removal asset exported",
            }),
        )
        .expect("progress marker should be written");

        let snapshot = get_hatch_task_status_from_resolved_task_dir(&task_dir)
            .expect("progress status should load");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["progress"]["stage"], "background-removal");
        assert_eq!(snapshot["progress"]["requiredCovered"], 3);
        assert_eq!(snapshot["progress"]["requiredTotal"], 18);
        assert_eq!(snapshot["progress"]["providerPending"], 1);
        assert_eq!(snapshot["progress"]["providerCompleted"], 2);
        assert_eq!(snapshot["progress"]["providerTotal"], 3);
        assert_eq!(
            snapshot["progress"]["message"],
            "Background removal asset exported"
        );
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));
        assert!(!serialized.contains(HATCH_TASK_PROGRESS_FILE_NAME));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_execute_package_returns_failed_snapshot_after_qa_block() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor {
            fail_package: true,
            ..Default::default()
        };

        let snapshot = execute_hatch_task_from_resolved_task_dir(&task_dir, "package", &executor)
            .expect("package execute should return qa snapshot");

        assert_eq!(snapshot["status"], "failed");
        assert_eq!(snapshot["phase"], "qa");
        assert_eq!(snapshot["failure"]["code"], "missing-required-slot");
        assert_eq!(snapshot["failure"]["slotId"], "working");
        assert_eq!(snapshot["artifact"]["available"], false);
        assert!(!task_dir.join(HATCH_TASK_PACKAGE_FILE_NAME).exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_execute_package_failure_without_qa_snapshot_returns_error() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor {
            fail_without_snapshot: true,
            ..Default::default()
        };

        let result = execute_hatch_task_from_resolved_task_dir(&task_dir, "package", &executor);

        assert_eq!(
            result.expect_err("executor failure should be returned"),
            "Hatch task executor failed"
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_execute_rejects_unsupported_stage() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "neutral-minimal",
                "petName": "Hatch 小Z",
            }),
        )
        .expect("task should be created");
        let task_id = created["taskId"]
            .as_str()
            .expect("task id should be present");
        let task_dir = root.join(task_id);
        let executor = FakeHatchTaskExecutor::default();

        let result = execute_hatch_task_from_resolved_task_dir(&task_dir, "import", &executor);

        assert_eq!(
            result.expect_err("import stage should be rejected"),
            "Unsupported hatch task execution stage"
        );
        assert!(executor.calls.borrow().is_empty());

        let _ = fs::remove_dir_all(root);
    }
}

mod snapshot_path_safety {
    use super::*;

    #[test]
    fn hatch_task_status_reports_packaged_run_without_paths() {
        let root = create_test_root();
        let run_dir = root.join("run");
        let package_output = root.join("pet.zpet");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        write_minimal_run(&run_dir);
        write_json_file(
            &run_dir.join("qa/slot-coverage.json"),
            json!({
                "required_total": 2,
                "required_covered": 2,
                "slots": [
                    {"slot_id": "idle", "required": true, "covered": true},
                    {"slot_id": "working", "required": true, "covered": true}
                ],
            }),
        );
        write_json_file(
            &run_dir.join("qa/run-summary.json"),
            json!({
                "status": "pass",
                "asset_total": 3,
                "asset_ok": 2,
                "required_total": 2,
                "required_covered": 2,
                "blocking_asset_failed": 0,
            }),
        );
        fs::write(&run_dir.join(PACKAGE_PREVIEW_RUN_PATH), b"preview")
            .expect("preview should be written");
        fs::write(&package_output, b"package").expect("package should be written");

        let snapshot = get_hatch_task_status_from_resolved_run(
            &run_dir,
            Some(
                package_output
                    .to_str()
                    .expect("test package path should be valid unicode"),
            ),
        )
        .expect("status should be returned");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["format"], TASK_SNAPSHOT_FORMAT);
        assert_eq!(snapshot["status"], "needs-review");
        assert_eq!(snapshot["phase"], "package");
        assert_eq!(snapshot["profileId"], "single-image-suite");
        assert_eq!(snapshot["petName"], "小Z");
        assert_eq!(snapshot["progress"]["requiredCovered"], 2);
        assert_eq!(snapshot["progress"]["assetTotal"], 3);
        assert_eq!(snapshot["artifact"]["available"], true);
        assert_eq!(snapshot["artifact"]["hasPreview"], true);
        assert!(snapshot["artifact"]["packageId"]
            .as_str()
            .expect("package id should be present")
            .starts_with("hatch-package-"));
        assert!(snapshot.get("failure").is_none());
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));
        assert!(!serialized.contains("pet.zpet"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_status_reports_missing_required_slot_retry_action() {
        let root = create_test_root();
        let run_dir = root.join("run");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        write_minimal_run(&run_dir);
        write_json_file(
            &run_dir.join("qa/slot-coverage.json"),
            json!({
                "required_total": 2,
                "required_covered": 1,
                "slots": [
                    {"slot_id": "idle", "required": true, "covered": true},
                    {"slot_id": "working", "required": true, "covered": false}
                ],
            }),
        );
        write_json_file(
            &run_dir.join("qa/run-summary.json"),
            json!({
                "status": "fail",
                "asset_total": 3,
                "asset_ok": 1,
                "required_total": 2,
                "required_covered": 1,
                "blocking_asset_failed": 0,
            }),
        );

        let snapshot = get_hatch_task_status_from_resolved_run(&run_dir, None)
            .expect("status should be returned");

        assert_eq!(snapshot["status"], "failed");
        assert_eq!(snapshot["phase"], "qa");
        assert_eq!(snapshot["failure"]["code"], "missing-required-slot");
        assert_eq!(snapshot["failure"]["slotId"], "working");
        assert_eq!(snapshot["retryActions"][0]["kind"], "retry-slot");
        assert_eq!(snapshot["retryActions"][0]["slotId"], "working");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_status_rejects_symlink_run_files() {
        let root = create_test_root();
        let run_dir = root.join("run");
        let outside = root.join("outside.json");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        fs::write(&outside, "{}").expect("outside file should be written");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, run_dir.join("zpet_request.json"))
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside, run_dir.join("zpet_request.json"))
            .expect("symlink should be created");

        write_json_file(&run_dir.join("jobs.json"), json!({"jobs": []}));

        let result = get_hatch_task_status_from_resolved_run(&run_dir, None);

        assert!(result.is_err());

        let _ = fs::remove_dir_all(root);
    }
}

mod cleanup_package {
    use super::*;

    #[test]
    fn hatch_task_cleanup_removes_only_transient_intermediates() {
        let root = create_test_root();
        let run_dir = root.join("run");
        let package_output = root.join("pet.zpet");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        write_minimal_run(&run_dir);
        write_json_file(
            &run_dir.join("qa/slot-coverage.json"),
            json!({
                "required_total": 2,
                "required_covered": 2,
                "slots": [
                    {"slot_id": "idle", "required": true, "covered": true},
                    {"slot_id": "working", "required": true, "covered": true}
                ],
            }),
        );
        write_json_file(
            &run_dir.join("qa/run-summary.json"),
            json!({
                "status": "pass",
                "asset_total": 3,
                "asset_ok": 2,
                "required_total": 2,
                "required_covered": 2,
                "blocking_asset_failed": 0,
            }),
        );
        fs::create_dir_all(run_dir.join("raw")).expect("raw dir should be created");
        fs::create_dir_all(run_dir.join("transparent")).expect("transparent dir should be created");
        fs::create_dir_all(run_dir.join("final")).expect("final dir should be created");
        fs::write(run_dir.join("raw/idle.png"), b"raw").expect("raw should be written");
        fs::write(run_dir.join("transparent/idle.webp"), b"transparent")
            .expect("transparent should be written");
        fs::write(run_dir.join("final/idle.webp"), b"final").expect("final should be written");
        fs::write(run_dir.join("qa/contact-sheet.png"), b"sheet").expect("sheet should be written");
        fs::write(run_dir.join(PACKAGE_PREVIEW_RUN_PATH), b"preview")
            .expect("preview should be written");
        fs::write(&package_output, b"package").expect("package should be written");

        let snapshot = cleanup_hatch_task_from_resolved_run(
            &run_dir,
            Some(
                package_output
                    .to_str()
                    .expect("test package path should be valid unicode"),
            ),
        )
        .expect("cleanup should return snapshot");
        let serialized = serde_json::to_string(&snapshot).expect("snapshot should serialize");

        assert_eq!(snapshot["status"], "needs-review");
        assert_eq!(snapshot["cleanup"]["status"], "completed");
        assert_eq!(snapshot["artifact"]["available"], true);
        assert_eq!(snapshot["artifact"]["hasPreview"], false);
        assert!(snapshot["artifact"]["packageId"]
            .as_str()
            .expect("package id should be present")
            .starts_with("hatch-package-"));
        assert!(!run_dir.join("raw").exists());
        assert!(!run_dir.join("transparent").exists());
        assert!(!run_dir.join(PACKAGE_PREVIEW_RUN_PATH).exists());
        assert!(run_dir.join("final/idle.webp").exists());
        assert!(run_dir.join("qa/contact-sheet.png").exists());
        assert!(run_dir.join("qa/run-summary.json").exists());
        assert!(package_output.exists());
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_cleanup_rejects_symlink_transient_directory() {
        let root = create_test_root();
        let run_dir = root.join("run");
        let outside = root.join("outside");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        fs::create_dir_all(&outside).expect("outside dir should be created");
        write_minimal_run(&run_dir);

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, run_dir.join("raw"))
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(&outside, run_dir.join("raw"))
            .expect("symlink should be created");

        let result = cleanup_hatch_task_from_resolved_run(&run_dir, None);

        assert!(result.is_err());
        assert!(outside.exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_retry_slot_resets_target_job_and_qa_outputs() {
        let root = create_test_root();
        let run_dir = root.join("run");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        write_minimal_run(&run_dir);
        write_json_file(
            &run_dir.join("jobs.json"),
            json!({
                "format": "z-pet-hatch-jobs",
                "version": 1,
                "jobs": [
                    {"slot_id": "idle", "required": true, "status": "completed", "attempts": 1},
                    {"slot_id": "working", "required": true, "status": "failed", "attempts": 2, "repair": {"suggested_action": "review", "last_error": "bad hands"}},
                    {"slot_id": "gallery-working-research", "required": false, "status": "completed", "attempts": 1}
                ],
            }),
        );
        write_json_file(
            &run_dir.join("qa/slot-coverage.json"),
            json!({
                "required_total": 2,
                "required_covered": 1,
                "slots": [
                    {"slot_id": "idle", "required": true, "covered": true},
                    {"slot_id": "working", "required": true, "covered": false}
                ],
            }),
        );
        write_json_file(
            &run_dir.join("qa/run-summary.json"),
            json!({
                "status": "fail",
                "asset_total": 3,
                "asset_ok": 1,
                "required_total": 2,
                "required_covered": 1,
                "blocking_asset_failed": 1,
            }),
        );
        write_json_file(&run_dir.join("qa/asset-review.json"), json!({"assets": []}));
        fs::write(run_dir.join(PACKAGE_PREVIEW_RUN_PATH), b"preview")
            .expect("preview should be written");

        let snapshot = retry_hatch_task_from_resolved_run(
            &run_dir,
            RetryHatchTaskRequest {
                slot_id: Some("working"),
                retry_kind: Some("retry-slot"),
                package_output: None,
            },
        )
        .expect("retry should return snapshot");
        let canonical_run_dir = run_dir.canonicalize().expect("run dir should resolve");
        let jobs =
            read_required_run_json(&canonical_run_dir, "jobs.json").expect("jobs should read");
        let jobs = jobs["jobs"].as_array().expect("jobs should be an array");

        assert_eq!(snapshot["status"], "queued");
        assert_eq!(snapshot["phase"], "prepare");
        assert_eq!(jobs[0]["status"], "completed");
        assert_eq!(jobs[1]["status"], "pending");
        assert_eq!(jobs[1]["attempts"], 0);
        assert_eq!(jobs[1]["repair"]["suggested_action"], "generate");
        assert_eq!(jobs[2]["status"], "completed");
        assert!(!run_dir.join("qa/slot-coverage.json").exists());
        assert!(!run_dir.join("qa/run-summary.json").exists());
        assert!(!run_dir.join("qa/asset-review.json").exists());
        assert!(!run_dir.join(PACKAGE_PREVIEW_RUN_PATH).exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_retry_rerun_qa_keeps_jobs_and_clears_reports() {
        let root = create_test_root();
        let run_dir = root.join("run");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        write_minimal_run(&run_dir);
        write_json_file(
            &run_dir.join("jobs.json"),
            json!({
                "format": "z-pet-hatch-jobs",
                "version": 1,
                "jobs": [
                    {"slot_id": "idle", "required": true, "status": "completed", "attempts": 1},
                    {"slot_id": "working", "required": true, "status": "completed", "attempts": 1}
                ],
            }),
        );
        write_json_file(
            &run_dir.join("qa/run-summary.json"),
            json!({
                "status": "fail",
                "asset_total": 2,
                "asset_ok": 1,
                "required_total": 2,
                "required_covered": 1,
                "blocking_asset_failed": 0,
            }),
        );
        write_json_file(&run_dir.join("qa/asset-review.json"), json!({"assets": []}));

        let snapshot = retry_hatch_task_from_resolved_run(
            &run_dir,
            RetryHatchTaskRequest {
                slot_id: None,
                retry_kind: Some("rerun-qa"),
                package_output: None,
            },
        )
        .expect("retry should return snapshot");
        let canonical_run_dir = run_dir.canonicalize().expect("run dir should resolve");
        let jobs =
            read_required_run_json(&canonical_run_dir, "jobs.json").expect("jobs should read");

        assert_eq!(snapshot["status"], "running");
        assert_eq!(snapshot["phase"], "background-removal");
        assert_eq!(jobs["jobs"][0]["status"], "completed");
        assert_eq!(jobs["jobs"][1]["status"], "completed");
        assert!(!run_dir.join("qa/run-summary.json").exists());
        assert!(!run_dir.join("qa/asset-review.json").exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_retry_repackage_preserves_history_without_returning_stale_package() {
        let root = create_test_root();
        let run_dir = root.join("run");
        let package_output = root.join("pet.zpet");
        fs::create_dir_all(&run_dir).expect("run dir should be created");
        write_minimal_run(&run_dir);
        write_json_file(
            &run_dir.join("qa/run-summary.json"),
            json!({
                "status": "pass",
                "asset_total": 3,
                "asset_ok": 2,
                "required_total": 2,
                "required_covered": 2,
                "blocking_asset_failed": 0,
            }),
        );
        fs::write(run_dir.join(PACKAGE_PREVIEW_RUN_PATH), b"preview")
            .expect("preview should be written");
        fs::write(&package_output, b"package").expect("package should be written");

        let snapshot = retry_hatch_task_from_resolved_run(
            &run_dir,
            RetryHatchTaskRequest {
                slot_id: None,
                retry_kind: Some("repackage"),
                package_output: package_output.to_str(),
            },
        )
        .expect("retry should return snapshot");

        assert_eq!(snapshot["status"], "running");
        assert_eq!(snapshot["phase"], "package");
        assert_eq!(snapshot["artifact"]["available"], false);
        assert_eq!(snapshot["artifact"]["hasPreview"], false);
        assert!(run_dir.join("qa/run-summary.json").exists());
        assert!(!run_dir.join(PACKAGE_PREVIEW_RUN_PATH).exists());
        assert!(!package_output.exists());
        let histories: Vec<_> = fs::read_dir(run_dir.join("history")).unwrap().collect();
        assert_eq!(histories.len(), 1);
        assert_eq!(
            fs::read(histories[0].as_ref().unwrap().path().join("package.zpet")).unwrap(),
            b"package"
        );

        let _ = fs::remove_dir_all(root);
    }
}

mod diagnostics_contract {
    use super::*;

    #[test]
    fn hatch_task_status_records_low_sensitivity_failure_diagnostics() {
        let _guard = lock_diagnostic_tests();
        let root = create_test_root();
        let relative_path = "relative-run";

        record_hatch_task_command_diagnostic(
            "hatch_task_get_status",
            Instant::now(),
            "Hatch task run directory must be absolute",
        );
        let events = diagnostics_list_recent_buffer_events(None);
        let event = events
            .iter()
            .rev()
            .find(|event| event.category == "hatch-task-command")
            .expect("hatch task command failure should be recorded");
        let serialized = serde_json::to_string(event).expect("event should serialize");

        assert_eq!(event.source, "tauri");
        assert_eq!(event.severity, "warn");
        assert_eq!(event.message, "hatch task command failed");
        assert_eq!(
            event.reason.as_deref(),
            Some("Hatch task run directory must be absolute")
        );
        assert!(serialized.contains("\"command\":\"hatch_task_get_status\""));
        assert!(serialized.contains("\"result\":\"error\""));
        assert!(serialized.contains("\"errorKind\":\"invalid-input\""));
        assert!(!serialized.contains(relative_path));
        assert!(!serialized.contains(root.to_str().expect("test path should be valid unicode")));

        let _ = fs::remove_dir_all(root);
    }
}

mod app_tool_bridge {
    use super::*;

    #[test]
    fn app_tool_status_reports_low_sensitive_snapshot() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({"profileId": "neutral-minimal", "petName": "桥接小宠"}),
        )
        .expect("task should be created");
        let task_id = created["taskId"].as_str().expect("task id").to_owned();

        let status = app_tool_hatch_status(&root, &task_id).expect("status should load");
        assert_eq!(status["taskId"], json!(task_id));
        assert_eq!(status["status"], json!("queued"));
        assert!(status.get("runDir").is_none() || status["runDir"].is_null());

        let missing = app_tool_hatch_status(&root, "hatch-doesnotexist");
        assert!(missing.is_err());
        let invalid = app_tool_hatch_status(&root, "../escape");
        assert!(invalid.is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_tool_cancel_writes_the_marker_and_reports_cancelled() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({"profileId": "neutral-minimal", "petName": "取消小宠"}),
        )
        .expect("task should be created");
        let task_id = created["taskId"].as_str().expect("task id").to_owned();

        let snapshot = app_tool_hatch_cancel(&root, &task_id).expect("cancel should succeed");
        assert_eq!(snapshot["status"], json!("cancelled"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn app_tool_package_path_requires_a_finished_package() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({"profileId": "neutral-minimal", "petName": "打包小宠"}),
        )
        .expect("task should be created");
        let task_id = created["taskId"].as_str().expect("task id").to_owned();

        let early = app_tool_hatch_package_path(&root, &task_id);
        assert!(early.is_err());

        let package = root.join(&task_id).join(HATCH_TASK_PACKAGE_FILE_NAME);
        fs::write(&package, b"fake-zpet-bytes").expect("package should be written");
        let resolved = app_tool_hatch_package_path(&root, &task_id).expect("package resolves");
        assert!(resolved.ends_with(HATCH_TASK_PACKAGE_FILE_NAME));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_root_for_app_data_joins_the_directory() {
        let root = hatch_task_root_for_app_data(std::path::Path::new("/app-data"));
        assert_eq!(root, std::path::PathBuf::from("/app-data/hatch-tasks"));
    }
}
