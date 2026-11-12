use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    path::Path,
};

use serde_json::{json, Map, Value};

use super::constants::{DEFAULT_PROFILE_ID, TASK_SNAPSHOT_FORMAT, TASK_SNAPSHOT_VERSION};

#[derive(Clone, Copy)]
pub(super) enum CleanupSnapshotState {
    NotStarted,
    Completed,
}

pub(super) fn build_task_snapshot_with_status_override(
    request: &Value,
    jobs: &[Value],
    coverage: Option<&Value>,
    summary: Option<&Value>,
    package_available: bool,
    package_has_preview: bool,
    package_id: Option<&str>,
    cleanup_state: CleanupSnapshotState,
    status_override: Option<(&'static str, &'static str)>,
    progress_override: Option<Value>,
) -> Value {
    let (status, phase) = status_override
        .unwrap_or_else(|| resolve_task_status_phase(jobs, coverage, summary, package_available));
    let failure = if status == "failed" {
        build_task_failure(coverage, summary, jobs)
    } else {
        None
    };
    let mut retry_actions = build_task_retry_actions(failure.as_ref());
    if matches!(status, "failed" | "cancelled")
        && request["generationPlan"]["provider"]["id"] == "grsai"
    {
        retry_actions.extend(jobs.iter().filter_map(|job| {
            let slot_id = job["slot_id"].as_str()?;
            (job["submission_state"] == "submitted"
                && job["status"] != "completed"
                && job["provider_job_id"]
                    .as_str()
                    .is_some_and(|id| !id.is_empty() && id.len() <= 256 && !id.chars().any(char::is_control))
                && super::task_root::is_safe_hatch_slot_id(slot_id))
            .then(|| {
                json!({
                    "id": format!("resume-submission:{slot_id}"),
                    "kind": "resume-submission",
                    "slotId": slot_id,
                })
            })
        }));
    }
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
    if let Some(interaction) = super::interaction::interaction_snapshot(request) {
        snapshot.insert("interaction".to_string(), interaction);
    }
    if let Some(reference) = reference_snapshot_for_request(request) {
        snapshot.insert("reference".to_string(), reference);
    }
    snapshot.insert(
        "progress".to_string(),
        progress_override.unwrap_or_else(|| build_task_progress(jobs, coverage, summary)),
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
    if jobs
        .iter()
        .any(|job| job.get("status").and_then(Value::as_str) == Some("pending"))
    {
        return ("queued", "prepare");
    }
    if jobs.iter().any(|job| {
        job.get("status").and_then(Value::as_str) == Some("completed")
            && job.get("final_exists").and_then(Value::as_bool) == Some(true)
    }) {
        return ("running", "qa");
    }
    if jobs
        .iter()
        .any(|job| job.get("status").and_then(Value::as_str) == Some("completed"))
    {
        return ("running", "background-removal");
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

fn reference_snapshot_for_request(request: &Value) -> Option<Value> {
    let reference = request.get("reference")?.as_object()?;
    let display_name = reference
        .get("file_name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())?;
    let path = reference.get("path").and_then(Value::as_str).unwrap_or("");
    let mut snapshot = Map::new();
    snapshot.insert("kind".to_string(), json!("image"));
    snapshot.insert("displayName".to_string(), json!(display_name));
    if let Some(mime) = mime_for_reference_path(path) {
        snapshot.insert("mime".to_string(), json!(mime));
    }
    if let Some(size) = reference.get("size_bytes").and_then(Value::as_u64) {
        snapshot.insert("size".to_string(), json!(size));
    }
    if let Some(sha256) = reference
        .get("sha256")
        .and_then(Value::as_str)
        .filter(|value| is_sha256_hex(value))
    {
        snapshot.insert("sha256".to_string(), json!(sha256));
    }

    Some(Value::Object(snapshot))
}

fn mime_for_reference_path(path: &str) -> Option<&'static str> {
    let extension = Path::new(path)
        .extension()
        .and_then(|value| value.to_str())?
        .to_ascii_lowercase();
    match extension.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn is_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.chars().all(|character| character.is_ascii_hexdigit())
}

fn task_id_for_request(request: &Value) -> String {
    if let Some(task_id) = request
        .get("appTaskId")
        .and_then(Value::as_str)
        .filter(|task_id| super::is_safe_hatch_task_id(task_id))
    {
        return task_id.to_string();
    }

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

pub(super) fn pipeline_phase_for_state(state: Option<&Value>) -> &'static str {
    match state
        .and_then(|value| value.get("stage"))
        .and_then(Value::as_str)
    {
        Some("bgremove") => "background-removal",
        Some("qa") => "qa",
        Some("package") => "package",
        _ => "generate",
    }
}

pub(super) fn build_task_progress_override(
    state: &Value,
    jobs: &[Value],
    coverage: Option<&Value>,
    summary: Option<&Value>,
) -> Value {
    let mut progress = build_task_progress(jobs, coverage, summary);
    if let Some(progress) = progress.as_object_mut() {
        progress.insert(
            "stage".to_string(),
            json!(pipeline_phase_for_state(Some(state))),
        );
        progress.insert(
            "message".to_string(),
            json!("Hatch pipeline is running in the background"),
        );
    }

    progress
}

pub(super) fn build_task_progress_marker_override(
    state: &Value,
    jobs: &[Value],
    coverage: Option<&Value>,
    summary: Option<&Value>,
) -> Value {
    let mut progress = build_task_progress(jobs, coverage, summary);
    if let Some(progress) = progress.as_object_mut() {
        progress.insert(
            "stage".to_string(),
            json!(pipeline_phase_for_state(Some(state))),
        );
        if let Some(completed) = state.get("completed").and_then(Value::as_u64) {
            progress.insert("requiredCovered".to_string(), json!(completed));
        }
        if let Some(total) = state.get("total").and_then(Value::as_u64) {
            progress.insert("requiredTotal".to_string(), json!(total));
        }
        if let Some(message) = state.get("message").and_then(Value::as_str) {
            progress.insert("message".to_string(), json!(message));
        }
        for key in ["providerPending", "providerCompleted", "providerTotal"] {
            if let Some(value) = state.get(key).and_then(Value::as_u64) {
                progress.insert(key.to_string(), json!(value));
            }
        }
    }

    progress
}

fn read_usize(value: Option<&Value>) -> Option<usize> {
    value
        .and_then(Value::as_u64)
        .and_then(|value| usize::try_from(value).ok())
}
