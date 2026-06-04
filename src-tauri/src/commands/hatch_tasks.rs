use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    time::{Instant, UNIX_EPOCH},
};

use serde_json::{json, Map, Value};

use super::diagnostics;

const TASK_SNAPSHOT_FORMAT: &str = "z-pet-hatch-task-snapshot";
const TASK_SNAPSHOT_VERSION: u8 = 1;
const DEFAULT_PROFILE_ID: &str = "single-image-suite";
const PACKAGE_PREVIEW_RUN_PATH: &str = "qa/package-preview.webp";
const CLEANUP_TRANSIENT_DIRECTORIES: &[&str] = &["raw", "transparent"];
const CLEANUP_TRANSIENT_FILES: &[&str] = &["qa/package-preview.webp"];

#[tauri::command]
pub(crate) fn hatch_task_get_status(
    run_dir: String,
    package_output: Option<String>,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let run_dir = resolve_hatch_run_dir(&run_dir)?;
        let package_output = resolve_hatch_package_output(package_output.as_deref())?;
        let package_available = package_output.is_some();
        let package_id = package_output
            .as_ref()
            .and_then(|path| package_artifact_id(path));
        let request = read_required_run_json(&run_dir, "zpet_request.json")?;
        let jobs_manifest = read_required_run_json(&run_dir, "jobs.json")?;
        let jobs = jobs_manifest
            .get("jobs")
            .and_then(Value::as_array)
            .ok_or_else(|| "Hatch task jobs manifest is invalid".to_string())?;
        let coverage = read_optional_run_json(&run_dir, "qa/slot-coverage.json")?;
        let summary = read_optional_run_json(&run_dir, "qa/run-summary.json")?;
        let package_has_preview = package_available
            && resolve_optional_run_file(&run_dir, PACKAGE_PREVIEW_RUN_PATH)?.is_some();
        Ok(build_task_snapshot(
            &request,
            jobs,
            coverage.as_ref(),
            summary.as_ref(),
            package_available,
            package_has_preview,
            package_id.as_deref(),
        ))
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_get_status", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_cleanup(
    run_dir: String,
    package_output: Option<String>,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let run_dir = resolve_hatch_run_dir(&run_dir)?;
        let package_output = resolve_hatch_package_output(package_output.as_deref())?;
        let package_available = package_output.is_some();
        let package_id = package_output
            .as_ref()
            .and_then(|path| package_artifact_id(path));
        cleanup_hatch_task_intermediates(&run_dir)?;
        let request = read_required_run_json(&run_dir, "zpet_request.json")?;
        let jobs_manifest = read_required_run_json(&run_dir, "jobs.json")?;
        let jobs = jobs_manifest
            .get("jobs")
            .and_then(Value::as_array)
            .ok_or_else(|| "Hatch task jobs manifest is invalid".to_string())?;
        let coverage = read_optional_run_json(&run_dir, "qa/slot-coverage.json")?;
        let summary = read_optional_run_json(&run_dir, "qa/run-summary.json")?;
        Ok(build_task_snapshot_with_cleanup(
            &request,
            jobs,
            coverage.as_ref(),
            summary.as_ref(),
            package_available,
            false,
            package_id.as_deref(),
            CleanupSnapshotState::Completed,
        ))
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_cleanup", started_at, error);
    }

    result
}

#[derive(Clone, Copy)]
enum CleanupSnapshotState {
    NotStarted,
    Completed,
}

fn build_task_snapshot(
    request: &Value,
    jobs: &[Value],
    coverage: Option<&Value>,
    summary: Option<&Value>,
    package_available: bool,
    package_has_preview: bool,
    package_id: Option<&str>,
) -> Value {
    build_task_snapshot_with_cleanup(
        request,
        jobs,
        coverage,
        summary,
        package_available,
        package_has_preview,
        package_id,
        CleanupSnapshotState::NotStarted,
    )
}

fn build_task_snapshot_with_cleanup(
    request: &Value,
    jobs: &[Value],
    coverage: Option<&Value>,
    summary: Option<&Value>,
    package_available: bool,
    package_has_preview: bool,
    package_id: Option<&str>,
    cleanup_state: CleanupSnapshotState,
) -> Value {
    let (status, phase) = resolve_task_status_phase(jobs, coverage, summary, package_available);
    let failure = if status == "failed" {
        build_task_failure(coverage, summary, jobs)
    } else {
        None
    };
    let retry_actions = build_task_retry_actions(failure.as_ref());
    let mut snapshot = Map::new();
    snapshot.insert("format".to_string(), json!(TASK_SNAPSHOT_FORMAT));
    snapshot.insert("version".to_string(), json!(TASK_SNAPSHOT_VERSION));
    snapshot.insert("taskId".to_string(), json!(task_id_for_request(request)));
    snapshot.insert("status".to_string(), json!(status));
    snapshot.insert("phase".to_string(), json!(phase));
    snapshot.insert(
        "profileId".to_string(),
        json!(profile_id_for_request(request)),
    );
    snapshot.insert("petName".to_string(), json!(pet_name_for_request(request)));
    snapshot.insert(
        "progress".to_string(),
        build_task_progress(jobs, coverage, summary),
    );
    if let Some(failure) = failure {
        snapshot.insert("failure".to_string(), failure);
    }
    snapshot.insert("retryActions".to_string(), json!(retry_actions));
    snapshot.insert(
        "artifact".to_string(),
        artifact_snapshot(package_available, package_has_preview, package_id),
    );
    snapshot.insert(
        "cleanup".to_string(),
        json!({
            "status": match cleanup_state {
                CleanupSnapshotState::NotStarted => "not-started",
                CleanupSnapshotState::Completed => "completed",
            },
            "canCleanIntermediates": true,
            "canDeleteTask": true,
            "retention": "delete-transient-artifacts",
        }),
    );

    Value::Object(snapshot)
}

fn artifact_snapshot(
    package_available: bool,
    package_has_preview: bool,
    package_id: Option<&str>,
) -> Value {
    let mut artifact = Map::new();
    artifact.insert("kind".to_string(), json!("zpet-package"));
    artifact.insert("available".to_string(), json!(package_available));
    artifact.insert("hasPreview".to_string(), json!(package_has_preview));
    if let Some(package_id) = package_id.filter(|value| !value.is_empty()) {
        artifact.insert("packageId".to_string(), json!(package_id));
    }

    Value::Object(artifact)
}

fn resolve_task_status_phase(
    jobs: &[Value],
    coverage: Option<&Value>,
    summary: Option<&Value>,
    package_available: bool,
) -> (&'static str, &'static str) {
    if summary
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str)
        == Some("fail")
    {
        return ("failed", "qa");
    }
    if package_available {
        return ("needs-review", "package");
    }
    if summary
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str)
        == Some("pass")
    {
        return ("running", "package");
    }
    if jobs
        .iter()
        .any(|job| job.get("status").and_then(Value::as_str) == Some("running"))
    {
        return ("running", "generate");
    }
    if coverage.is_some() {
        return ("failed", "qa");
    }
    ("queued", "prepare")
}

fn build_task_progress(jobs: &[Value], coverage: Option<&Value>, summary: Option<&Value>) -> Value {
    let required_total = read_usize(
        coverage
            .and_then(|value| value.get("required_total"))
            .or_else(|| summary.and_then(|value| value.get("required_total"))),
    )
    .unwrap_or_else(|| {
        jobs.iter()
            .filter(|job| job.get("required").and_then(Value::as_bool) == Some(true))
            .count()
    });
    let required_covered = read_usize(
        coverage
            .and_then(|value| value.get("required_covered"))
            .or_else(|| summary.and_then(|value| value.get("required_covered"))),
    )
    .unwrap_or(0);
    let asset_total = read_usize(summary.and_then(|value| value.get("asset_total")))
        .unwrap_or_else(|| jobs.len());
    let asset_ok = read_usize(summary.and_then(|value| value.get("asset_ok")))
        .unwrap_or_else(|| count_completed_jobs(jobs));

    json!({
        "requiredCovered": required_covered,
        "requiredTotal": required_total,
        "assetOk": asset_ok,
        "assetTotal": asset_total,
    })
}

fn build_task_failure(
    coverage: Option<&Value>,
    summary: Option<&Value>,
    jobs: &[Value],
) -> Option<Value> {
    if let Some(slot_id) = first_missing_required_slot(coverage) {
        return Some(json!({
            "stage": "qa",
            "code": "missing-required-slot",
            "slotId": slot_id,
            "retryAction": "retry-slot",
        }));
    }

    if read_usize(summary.and_then(|value| value.get("blocking_asset_failed"))).unwrap_or(0) > 0 {
        if let Some(slot_id) = first_failed_required_job_slot(jobs) {
            return Some(json!({
                "stage": "qa",
                "code": "blocking-asset-failed",
                "slotId": slot_id,
                "retryAction": "retry-slot",
            }));
        }

        return Some(json!({
            "stage": "qa",
            "code": "blocking-asset-failed",
            "retryAction": "rerun-qa",
        }));
    }

    Some(json!({
        "stage": "qa",
        "code": "qa-failed",
        "retryAction": "rerun-qa",
    }))
}

fn build_task_retry_actions(failure: Option<&Value>) -> Vec<Value> {
    let Some(failure) = failure else {
        return Vec::new();
    };

    match failure.get("retryAction").and_then(Value::as_str) {
        Some("retry-slot") => failure
            .get("slotId")
            .and_then(Value::as_str)
            .filter(|slot_id| !slot_id.is_empty())
            .map(|slot_id| {
                vec![json!({
                    "id": format!("retry-slot:{slot_id}"),
                    "kind": "retry-slot",
                    "slotId": slot_id,
                })]
            })
            .unwrap_or_default(),
        Some("rerun-qa") => vec![json!({"id": "rerun-qa", "kind": "rerun-qa"})],
        Some("repackage") => vec![json!({"id": "repackage", "kind": "repackage"})],
        _ => Vec::new(),
    }
}

fn first_missing_required_slot(coverage: Option<&Value>) -> Option<String> {
    coverage
        .and_then(|value| value.get("slots"))
        .and_then(Value::as_array)?
        .iter()
        .find(|slot| {
            slot.get("required").and_then(Value::as_bool) == Some(true)
                && slot.get("covered").and_then(Value::as_bool) != Some(true)
        })
        .and_then(|slot| slot.get("slot_id"))
        .and_then(Value::as_str)
        .filter(|slot_id| !slot_id.is_empty())
        .map(ToOwned::to_owned)
}

fn first_failed_required_job_slot(jobs: &[Value]) -> Option<String> {
    jobs.iter()
        .find(|job| {
            job.get("required").and_then(Value::as_bool) == Some(true)
                && job.get("status").and_then(Value::as_str) == Some("failed")
        })
        .and_then(|job| job.get("slot_id"))
        .and_then(Value::as_str)
        .filter(|slot_id| !slot_id.is_empty())
        .map(ToOwned::to_owned)
}

fn count_completed_jobs(jobs: &[Value]) -> usize {
    jobs.iter()
        .filter(|job| job.get("status").and_then(Value::as_str) == Some("completed"))
        .count()
}

fn profile_id_for_request(request: &Value) -> &str {
    request
        .get("profile")
        .and_then(|profile| profile.get("id"))
        .and_then(Value::as_str)
        .filter(|profile_id| !profile_id.is_empty())
        .unwrap_or(DEFAULT_PROFILE_ID)
}

fn pet_name_for_request(request: &Value) -> &str {
    request
        .get("pet")
        .and_then(|pet| pet.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or("Hatched Pet")
}

fn task_id_for_request(request: &Value) -> String {
    let mut hasher = DefaultHasher::new();
    profile_id_for_request(request).hash(&mut hasher);
    pet_name_for_request(request).hash(&mut hasher);
    request
        .get("reference")
        .and_then(|reference| reference.get("sha256"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .hash(&mut hasher);

    format!("hatch-{:016x}", hasher.finish())
}

fn package_artifact_id(package_path: &Path) -> Option<String> {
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

fn read_usize(value: Option<&Value>) -> Option<usize> {
    value
        .and_then(Value::as_u64)
        .and_then(|value| usize::try_from(value).ok())
}

fn read_required_run_json(run_dir: &Path, relative_path: &str) -> Result<Value, String> {
    let path = resolve_required_run_file(run_dir, relative_path)?;
    let text =
        fs::read_to_string(path).map_err(|_| "Hatch task file could not be read".to_string())?;
    serde_json::from_str(&text).map_err(|_| "Hatch task JSON is invalid".to_string())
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

fn read_optional_run_json(run_dir: &Path, relative_path: &str) -> Result<Option<Value>, String> {
    let Some(path) = resolve_optional_run_file(run_dir, relative_path)? else {
        return Ok(None);
    };
    let text =
        fs::read_to_string(path).map_err(|_| "Hatch task file could not be read".to_string())?;
    serde_json::from_str(&text)
        .map(Some)
        .map_err(|_| "Hatch task JSON is invalid".to_string())
}

fn resolve_optional_run_directory(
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

fn resolve_required_run_file(run_dir: &Path, relative_path: &str) -> Result<PathBuf, String> {
    resolve_run_file(run_dir, relative_path, true)?
        .ok_or_else(|| "Hatch task file was not found".to_string())
}

fn resolve_optional_run_file(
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

fn resolve_hatch_run_dir(path: &str) -> Result<PathBuf, String> {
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

fn resolve_hatch_package_output(path: Option<&str>) -> Result<Option<PathBuf>, String> {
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

fn record_hatch_task_command_diagnostic(command: &str, started_at: Instant, error: &str) {
    diagnostics::append_native_diagnostic_event_with_payload(
        "hatch-task-command",
        "warn",
        "hatch task command failed",
        Some(error),
        Some(json!({
            "command": command,
            "result": "error",
            "durationMs": started_at.elapsed().as_millis().min(u128::from(u32::MAX)) as u64,
            "errorKind": classify_hatch_task_error(error),
        })),
    );
}

fn classify_hatch_task_error(error: &str) -> &'static str {
    if error.contains("absolute")
        || error.contains("Invalid")
        || error.contains("must end with .zpet")
    {
        "invalid-input"
    } else if error.contains("symlink") || error.contains("escaped") {
        "unsafe-path"
    } else if error.contains("not found") {
        "not-found"
    } else if error.contains("JSON") || error.contains("manifest") {
        "invalid-json"
    } else {
        "io"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::diagnostics::{diagnostics_list_events, lock_diagnostic_tests};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);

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

        let snapshot = hatch_task_get_status(
            run_dir
                .to_str()
                .expect("test path should be valid unicode")
                .to_string(),
            Some(
                package_output
                    .to_str()
                    .expect("test package path should be valid unicode")
                    .to_string(),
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

        let snapshot = hatch_task_get_status(
            run_dir
                .to_str()
                .expect("test path should be valid unicode")
                .to_string(),
            None,
        )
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

        let result = hatch_task_get_status(
            run_dir
                .to_str()
                .expect("test path should be valid unicode")
                .to_string(),
            None,
        );

        assert!(result.is_err());

        let _ = fs::remove_dir_all(root);
    }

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

        let snapshot = hatch_task_cleanup(
            run_dir
                .to_str()
                .expect("test path should be valid unicode")
                .to_string(),
            Some(
                package_output
                    .to_str()
                    .expect("test package path should be valid unicode")
                    .to_string(),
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

        let result = hatch_task_cleanup(
            run_dir
                .to_str()
                .expect("test path should be valid unicode")
                .to_string(),
            None,
        );

        assert!(result.is_err());
        assert!(outside.exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn hatch_task_status_records_low_sensitivity_failure_diagnostics() {
        let _guard = lock_diagnostic_tests();
        let root = create_test_root();
        let relative_path = "relative-run";

        let result = hatch_task_get_status(relative_path.to_string(), None);

        assert!(result.is_err());
        let events = diagnostics_list_events(None);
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
