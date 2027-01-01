//! App-scoped online package install jobs (ZP-2026-0153).
//!
//! One persisted job owns one immutable payload snapshot, a stable operation
//! identity and the committed result. The running app is the only online writer:
//! callers submit and query, the `main` webview claims and executes, and every
//! terminal write is epoch-checked so a reloaded executor can never overwrite a
//! newer execution.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use super::assistant::inbox;
use super::policy;

pub(crate) const INSTALL_JOB_SCHEMA_VERSION: u8 = 1;
pub(crate) const INSTALL_PROTOCOL_VERSION: u64 = 1;
/// Bumped whenever the import content policy changes, so a job never reuses a
/// snapshot planned under older persona/lore rules.
pub(crate) const CONTENT_POLICY_VERSION: u64 = 1;

const MAX_PENDING_JOBS: usize = 16;
const MAX_ATTEMPTS: u32 = 3;
const MAX_RESULT_TEXT: usize = 400;
const JOBS_DIRECTORY: &str = "install-jobs";

pub(crate) const INSTALL_JOB_WAKE_EVENT: &str = "install-job-wake";
pub(crate) const INSTALL_JOB_CHANGED_EVENT: &str = "install-job-changed";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallJobResult {
    pub suite_id: String,
    pub suite_name: String,
    pub asset_count: u64,
    pub committed_revision: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content_summary: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallJob {
    pub schema_version: u8,
    pub operation_id: String,
    pub request_id: String,
    pub instance_id: String,
    /// `console` / `assistant` / `hatch` / `external`; routing evidence only and
    /// never re-interpreted from the current active suite.
    pub origin: String,
    pub source_kind: String,
    pub payload_sha256: String,
    pub payload_bytes: u64,
    /// Payload path relative to the job directory.
    pub payload: String,
    pub content_policy_version: u64,
    pub planned_suite_id: String,
    pub package_instance_id: String,
    #[serde(default = "default_operation_kind")]
    pub operation_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_revision: Option<u64>,
    /// `received` → `validating` → `queued` → `installing` → `committed` | `failed`.
    pub status: String,
    pub attempt: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub executor_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub execution_epoch: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<InstallJobResult>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallJobSummary {
    pub operation_id: String,
    pub request_id: String,
    pub instance_id: String,
    pub origin: String,
    pub source_kind: String,
    pub payload_sha256: String,
    pub payload_bytes: u64,
    pub content_policy_version: u64,
    pub planned_suite_id: String,
    pub package_instance_id: String,
    pub operation_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_revision: Option<u64>,
    pub status: String,
    pub attempt: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<InstallJobResult>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallJobSnapshot {
    #[serde(flatten)]
    pub summary: InstallJobSummary,
    /// Absolute payload path handed to the claiming executor.
    pub payload_path: String,
    pub execution_epoch: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallEvidence {
    pub schema_version: u8,
    pub operation_id: String,
    pub instance_id: String,
    pub suite_id: String,
    pub committed_revision: u64,
    pub committed_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExecutorRegistration {
    executor_id: String,
    epoch: u64,
    instance_id: String,
    updated_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct InstanceDescriptor {
    schema_version: u8,
    protocol_version: u64,
    instance_id: String,
    identifier: String,
    app_version: String,
    pid: u32,
    exec_path: String,
    drop_directory: String,
    jobs_directory: String,
    updated_at: u64,
    /// Optional package operation capabilities; absence means install-new only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    package_operations: Option<Vec<String>>,
    /// ZP-2026-0155：可选管理能力扩展（协议版本、运行代次、命令白名单与投递目录）。
    /// 缺省时描述保持安装 v1 形状，旧客户端不受影响。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    management: Option<Value>,
}

/// 管理能力描述扩展：由 `pet_management` 在启动准备阶段注入，随实例描述一并发布。
static DESCRIPTOR_MANAGEMENT_EXTENSION: std::sync::Mutex<Option<Value>> =
    std::sync::Mutex::new(None);

pub(crate) fn set_descriptor_management_extension(value: Option<Value>) {
    if let Ok(mut guard) = DESCRIPTOR_MANAGEMENT_EXTENSION.lock() {
        *guard = value;
    }
}

fn descriptor_management_extension() -> Option<Value> {
    DESCRIPTOR_MANAGEMENT_EXTENSION
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn default_operation_kind() -> String {
    "install".to_owned()
}

fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339()
}

pub(crate) fn job_root(app_local_data_root: &Path) -> PathBuf {
    app_local_data_root.join(JOBS_DIRECTORY)
}

fn jobs_directory(root: &Path) -> PathBuf {
    root.join("jobs")
}

fn payloads_directory(root: &Path) -> PathBuf {
    root.join("payloads")
}

pub(crate) fn evidence_directory(root: &Path) -> PathBuf {
    root.join("evidence")
}

pub(crate) fn drop_directory(root: &Path) -> PathBuf {
    root.join("drop")
}

fn job_path(root: &Path, operation_id: &str) -> Option<PathBuf> {
    is_valid_id(operation_id).then(|| jobs_directory(root).join(format!("{operation_id}.json")))
}

fn payload_directory(root: &Path, operation_id: &str) -> PathBuf {
    payloads_directory(root).join(operation_id)
}

fn evidence_path(root: &Path, operation_id: &str) -> Option<PathBuf> {
    is_valid_id(operation_id).then(|| evidence_directory(root).join(format!("{operation_id}.json")))
}

pub(crate) fn is_valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 160
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
}

fn valid_suite_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
}

fn valid_package_instance_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '~' | '_' | '-')
        })
        && value.starts_with(|character: char| character.is_ascii_alphanumeric())
}

fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "io-error".to_owned())?;
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|_| "io-error".to_owned())?;
    let temporary = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&temporary, &bytes).map_err(|_| "io-error".to_owned())?;
    fs::rename(&temporary, path).map_err(|_| {
        let _ = fs::remove_file(&temporary);
        "io-error".to_owned()
    })
}

fn read_job(root: &Path, operation_id: &str) -> Option<InstallJob> {
    let path = job_path(root, operation_id)?;
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn write_job(root: &Path, job: &InstallJob) -> Result<(), String> {
    let path =
        job_path(root, &job.operation_id).ok_or_else(|| "invalid-operation-id".to_owned())?;
    write_json_atomic(&path, job)
}

fn all_jobs(root: &Path) -> Vec<InstallJob> {
    let Ok(entries) = fs::read_dir(jobs_directory(root)) else {
        return Vec::new();
    };
    let mut jobs: Vec<InstallJob> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let operation_id = name.strip_suffix(".json")?;
            read_job(root, operation_id)
        })
        .collect();
    jobs.sort_by(|left, right| {
        left.created_at
            .cmp(&right.created_at)
            .then_with(|| left.operation_id.cmp(&right.operation_id))
    });
    jobs
}

pub(crate) fn is_terminal(status: &str) -> bool {
    matches!(status, "committed" | "failed")
}

/// A job owned by a live executor: claimed for validation or already writing.
fn is_executing(status: &str) -> bool {
    matches!(status, "validating" | "installing")
}

fn pending_count(root: &Path) -> usize {
    all_jobs(root)
        .iter()
        .filter(|job| !is_terminal(&job.status))
        .count()
}

fn summary_of(job: &InstallJob) -> InstallJobSummary {
    InstallJobSummary {
        operation_id: job.operation_id.clone(),
        request_id: job.request_id.clone(),
        instance_id: job.instance_id.clone(),
        origin: job.origin.clone(),
        source_kind: job.source_kind.clone(),
        payload_sha256: job.payload_sha256.clone(),
        payload_bytes: job.payload_bytes,
        content_policy_version: job.content_policy_version,
        planned_suite_id: job.planned_suite_id.clone(),
        package_instance_id: job.package_instance_id.clone(),
        operation_kind: job.operation_kind.clone(),
        expected_revision: job.expected_revision,
        status: job.status.clone(),
        attempt: job.attempt,
        result: job.result.clone(),
        error_code: job.error_code.clone(),
        created_at: job.created_at,
        updated_at: job.updated_at,
    }
}

fn read_evidence(root: &Path, operation_id: &str) -> Option<InstallEvidence> {
    let path = evidence_path(root, operation_id)?;
    let bytes = fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Durable commit association written by the native preferences commit path.
/// It survives the rolling 256-entry envelope receipt window, so a job whose
/// own terminal write failed can still be reconciled to its suite identity.
pub(crate) fn write_evidence(
    root: &Path,
    operation_id: &str,
    instance_id: &str,
    suite_id: &str,
    committed_revision: u64,
) -> Result<(), String> {
    if !is_valid_id(operation_id) {
        return Err("invalid-operation-id".to_owned());
    }
    let evidence = InstallEvidence {
        schema_version: INSTALL_JOB_SCHEMA_VERSION,
        operation_id: operation_id.to_owned(),
        instance_id: instance_id.to_owned(),
        suite_id: suite_id.to_owned(),
        committed_revision,
        committed_at: now_rfc3339(),
    };
    let path =
        evidence_path(root, operation_id).ok_or_else(|| "invalid-operation-id".to_owned())?;
    write_json_atomic(&path, &evidence)
}

fn apply_evidence(job: &mut InstallJob, evidence: &InstallEvidence) {
    job.status = "committed".to_owned();
    job.error_code = None;
    let existing = job.result.clone();
    job.result = Some(InstallJobResult {
        suite_id: evidence.suite_id.clone(),
        suite_name: existing
            .as_ref()
            .map(|result| result.suite_name.clone())
            .unwrap_or_else(|| evidence.suite_id.clone()),
        asset_count: existing
            .as_ref()
            .map(|result| result.asset_count)
            .unwrap_or(0),
        committed_revision: evidence.committed_revision,
        content_summary: existing.and_then(|result| result.content_summary),
    });
    job.updated_at = now_ms();
}

fn remove_payload(root: &Path, operation_id: &str) {
    let directory = payload_directory(root, operation_id);
    let _ = fs::remove_dir_all(directory);
}

fn read_executor(root: &Path) -> Option<ExecutorRegistration> {
    let bytes = fs::read(root.join("executor.json")).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn write_executor(root: &Path, registration: &ExecutorRegistration) -> Result<(), String> {
    write_json_atomic(&root.join("executor.json"), registration)
}

/// Stable per-data-root instance identity. Created once and persisted so every
/// job, evidence record and external descriptor can be matched to one profile.
pub(crate) fn ensure_instance_id(root: &Path) -> Result<String, String> {
    let path = root.join("instance-id");
    if let Ok(existing) = fs::read_to_string(&path) {
        let existing = existing.trim().to_owned();
        if is_valid_id(&existing) {
            return Ok(existing);
        }
    }
    let seed = format!(
        "{}-{}-{}",
        std::process::id(),
        now_ms(),
        std::hint::black_box(0x2545_f491_4f6c_dd1du64)
    );
    let digest = inbox::hash_file_bytes(seed.as_bytes());
    let instance_id = format!("instance-{}", &digest[..16]);
    fs::create_dir_all(root).map_err(|_| "io-error".to_owned())?;
    fs::write(&path, &instance_id).map_err(|_| "io-error".to_owned())?;
    Ok(instance_id)
}

pub(crate) fn read_instance_id(root: &Path) -> String {
    ensure_instance_id(root).unwrap_or_else(|_| "instance-unknown".to_owned())
}

/// Publishes the instance description external clients must verify before
/// delivering anything. It carries no credentials and no application state.
pub(crate) fn publish_instance_descriptor(
    root: &Path,
    identifier: &str,
    app_version: &str,
    exec_path: &str,
) -> Result<(), String> {
    let descriptor = InstanceDescriptor {
        schema_version: INSTALL_JOB_SCHEMA_VERSION,
        protocol_version: INSTALL_PROTOCOL_VERSION,
        instance_id: read_instance_id(root),
        identifier: identifier.to_owned(),
        app_version: app_version.to_owned(),
        pid: std::process::id(),
        exec_path: exec_path.to_owned(),
        drop_directory: drop_directory(root).to_string_lossy().into_owned(),
        jobs_directory: jobs_directory(root).to_string_lossy().into_owned(),
        updated_at: now_ms(),
        package_operations: Some(vec![
            "install".to_owned(),
            "upgrade".to_owned(),
            "restore".to_owned(),
        ]),
        management: descriptor_management_extension(),
    };
    write_json_atomic(&root.join("instance.json"), &descriptor)
}

/// Result of one submit/restore step: the job plus whether it was newly created.
pub(crate) struct SubmittedJob {
    pub job: InstallJob,
    pub created: bool,
}

#[derive(Clone, Copy)]
pub(crate) struct SubmitRequest<'a> {
    pub operation_id: &'a str,
    pub planned_suite_id: &'a str,
    pub package_instance_id: &'a str,
    pub operation_kind: &'a str,
    pub expected_revision: Option<u64>,
    pub expected_payload_sha256: Option<&'a str>,
    pub origin: &'a str,
    pub source: &'a Path,
}

/// Copies one user/agent-submitted package into the job store, hashes what
/// actually landed on disk and persists the queued job before returning.
pub(crate) fn submit(root: &Path, request: SubmitRequest<'_>) -> Result<SubmittedJob, String> {
    submit_checked(root, request, None)
}

/// Pin an official release to the same on-disk digest used to verify the copied
/// snapshot. No caller-supplied path or checksum is accepted for hub downloads.
pub(super) fn submit_checked(
    root: &Path,
    request: SubmitRequest<'_>,
    release: Option<(&str, u64)>,
) -> Result<SubmittedJob, String> {
    if !is_valid_id(request.operation_id) {
        return Err("invalid-operation-id".to_owned());
    }
    if !valid_suite_id(request.planned_suite_id) {
        return Err("invalid-suite-id".to_owned());
    }
    if request.planned_suite_id == crate::BUILTIN_PET_SUITE_ID {
        return Err("suite-protected".to_owned());
    }
    if !valid_package_instance_id(request.package_instance_id) {
        return Err("invalid-package-instance-id".to_owned());
    }
    if !matches!(request.operation_kind, "install" | "upgrade")
        || (request.operation_kind == "upgrade" && request.expected_revision.is_none())
        || (request.operation_kind == "upgrade" && request.expected_payload_sha256.is_none())
        || (request.operation_kind == "install"
            && (request.expected_revision.is_some() || request.expected_payload_sha256.is_some()))
    {
        return Err("invalid-arguments".to_owned());
    }

    let checked_source = || {
        let (kind, hash, bytes) = hash_source(request.source)?;
        if release.is_some_and(|(digest, size)| digest != hash || size != bytes) {
            return Err("hub-integrity".to_owned());
        }
        Ok((kind, hash, bytes))
    };
    if let Some(existing) = read_job(root, request.operation_id) {
        // Same operation identity: reuse it only when the input really matches.
        let (source_kind, payload_sha256, payload_bytes) = checked_source()?;
        if existing.payload_sha256 != payload_sha256
            || request
                .expected_payload_sha256
                .is_some_and(|hash| hash != payload_sha256)
            || existing.payload_bytes != payload_bytes
            || existing.source_kind != source_kind
            || existing.content_policy_version != CONTENT_POLICY_VERSION
            || existing.planned_suite_id != request.planned_suite_id
            || existing.package_instance_id != request.package_instance_id
            || existing.operation_kind != request.operation_kind
            || existing.expected_revision != request.expected_revision
        {
            return Err("operation-identity-mismatch".to_owned());
        }
        let mut job = existing;
        if let Some(evidence) = read_evidence(root, request.operation_id) {
            if !is_terminal(&job.status) {
                apply_evidence(&mut job, &evidence);
                write_job(root, &job)?;
            }
        }
        return Ok(SubmittedJob {
            job,
            created: false,
        });
    }

    if pending_count(root) >= MAX_PENDING_JOBS {
        return Err("install-queue-full".to_owned());
    }

    let (source_kind, expected_hash, expected_bytes) = checked_source()?;
    if request
        .expected_payload_sha256
        .is_some_and(|hash| hash != expected_hash)
    {
        return Err("payload-hash-mismatch".to_owned());
    }
    let directory = payload_directory(root, request.operation_id);
    let _ = fs::remove_dir_all(&directory);
    fs::create_dir_all(&directory).map_err(|_| "io-error".to_owned())?;

    let payload_name = if request.source.is_dir() {
        let payload = directory.join("package");
        inbox::copy_directory(request.source, &payload)?;
        "package".to_owned()
    } else {
        let extension = request
            .source
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase)
            .filter(|value| matches!(value.as_str(), "zpet" | "zip"))
            .ok_or_else(|| "invalid-extension".to_owned())?;
        let payload = directory.join(format!("payload.{extension}"));
        fs::copy(request.source, &payload).map_err(|_| "io-error".to_owned())?;
        format!("payload.{extension}")
    };

    // Re-hash the copied snapshot: `request.json`/the job record may only claim
    // bytes that are really on disk.
    let payload_path = directory.join(&payload_name);
    let (copied_kind, copied_hash, copied_bytes) = hash_source(&payload_path)?;
    if copied_kind != source_kind || copied_hash != expected_hash || copied_bytes != expected_bytes
    {
        let _ = fs::remove_dir_all(&directory);
        return Err("payload-changed-during-submit".to_owned());
    }
    if copied_bytes == 0 {
        let _ = fs::remove_dir_all(&directory);
        return Err("invalid-payload".to_owned());
    }

    let now = now_ms();
    let job = InstallJob {
        schema_version: INSTALL_JOB_SCHEMA_VERSION,
        operation_id: request.operation_id.to_owned(),
        request_id: format!("install-{}", &copied_hash[..16]),
        instance_id: read_instance_id(root),
        origin: request.origin.to_owned(),
        source_kind: copied_kind,
        payload_sha256: copied_hash,
        payload_bytes: copied_bytes,
        payload: payload_name,
        content_policy_version: CONTENT_POLICY_VERSION,
        planned_suite_id: request.planned_suite_id.to_owned(),
        package_instance_id: request.package_instance_id.to_owned(),
        operation_kind: request.operation_kind.to_owned(),
        expected_revision: request.expected_revision,
        status: "queued".to_owned(),
        attempt: 0,
        executor_id: None,
        execution_epoch: None,
        result: None,
        error_code: None,
        created_at: now,
        updated_at: now,
    };
    write_job(root, &job)?;
    Ok(SubmittedJob { job, created: true })
}

fn submit_restore(
    root: &Path,
    operation_id: &str,
    suite_id: &str,
    package_instance_id: &str,
    origin: &str,
    expected_revision: Option<u64>,
) -> Result<SubmittedJob, String> {
    if suite_id == crate::BUILTIN_PET_SUITE_ID {
        return Err("suite-protected".to_owned());
    }
    if !is_valid_id(operation_id)
        || !valid_suite_id(suite_id)
        || !valid_package_instance_id(package_instance_id)
    {
        return Err("invalid-arguments".to_owned());
    }
    let expected_revision = expected_revision.ok_or_else(|| "invalid-arguments".to_owned())?;
    if let Some(existing) = read_job(root, operation_id) {
        if existing.operation_kind != "restore"
            || existing.planned_suite_id != suite_id
            || existing.package_instance_id != package_instance_id
            || existing.expected_revision != Some(expected_revision)
        {
            return Err("operation-identity-mismatch".to_owned());
        }
        let mut job = existing;
        if let Some(evidence) = read_evidence(root, operation_id) {
            if !is_terminal(&job.status) {
                apply_evidence(&mut job, &evidence);
                write_job(root, &job)?;
            }
        }
        return Ok(SubmittedJob {
            job,
            created: false,
        });
    }
    if pending_count(root) >= MAX_PENDING_JOBS {
        return Err("install-queue-full".to_owned());
    }
    let now = now_ms();
    let job = InstallJob {
        schema_version: INSTALL_JOB_SCHEMA_VERSION,
        operation_id: operation_id.to_owned(),
        request_id: format!("restore-{operation_id}"),
        instance_id: read_instance_id(root),
        origin: origin.to_owned(),
        source_kind: "recovery".to_owned(),
        payload_sha256: String::new(),
        payload_bytes: 0,
        payload: String::new(),
        content_policy_version: CONTENT_POLICY_VERSION,
        planned_suite_id: suite_id.to_owned(),
        package_instance_id: package_instance_id.to_owned(),
        operation_kind: "restore".to_owned(),
        expected_revision: Some(expected_revision),
        status: "queued".to_owned(),
        attempt: 0,
        executor_id: None,
        execution_epoch: None,
        result: None,
        error_code: None,
        created_at: now,
        updated_at: now,
    };
    write_job(root, &job)?;
    Ok(SubmittedJob { job, created: true })
}

/// Validates and hashes a package source without copying it.
pub(crate) fn hash_source(source: &Path) -> Result<(String, String, u64), String> {
    if inbox::is_symlink(source) {
        return Err("unsafe-path".to_owned());
    }
    let metadata = fs::metadata(source).map_err(|_| "not-found".to_owned())?;
    if metadata.is_dir() {
        let (hash, bytes) = inbox::hash_directory(source)?;
        Ok(("directory".to_owned(), hash, bytes))
    } else if metadata.is_file() {
        let extension = source
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase)
            .ok_or_else(|| "invalid-extension".to_owned())?;
        if !matches!(extension.as_str(), "zpet" | "zip") {
            return Err("invalid-extension".to_owned());
        }
        let bytes = metadata.len();
        let hash = inbox::hash_file(source)?;
        Ok((extension, hash, bytes))
    } else {
        Err("unsupported-file-type".to_owned())
    }
}

/// Registers the single live executor (`main` webview). A new registration
/// advances the epoch: any job still owned by an older epoch was executed by a
/// page that no longer exists and returns to the queue without being replayed
/// over possibly-recovered work.
pub(crate) fn register_executor(
    root: &Path,
    executor_id: &str,
) -> Result<ExecutorRegistration, String> {
    if !is_valid_id(executor_id) {
        return Err("invalid-executor-id".to_owned());
    }
    let previous = read_executor(root);
    let epoch = previous.as_ref().map(|value| value.epoch).unwrap_or(0) + 1;
    let registration = ExecutorRegistration {
        executor_id: executor_id.to_owned(),
        epoch,
        instance_id: read_instance_id(root),
        updated_at: now_ms(),
    };
    write_executor(root, &registration)?;

    for mut job in all_jobs(root) {
        if is_executing(&job.status) {
            if let Some(evidence) = read_evidence(root, &job.operation_id) {
                apply_evidence(&mut job, &evidence);
                let _ = write_job(root, &job);
                continue;
            }
            // The previous executor page is gone; nothing of its native side
            // effect can still be in flight once a new page registered.
            if job.attempt >= MAX_ATTEMPTS {
                job.status = "failed".to_owned();
                job.error_code = Some("execution-interrupted".to_owned());
                remove_payload(root, &job.operation_id);
            } else {
                job.status = "queued".to_owned();
            }
            job.executor_id = None;
            job.execution_epoch = None;
            job.updated_at = now_ms();
            let _ = write_job(root, &job);
        }
    }
    Ok(registration)
}

pub(crate) fn claim(root: &Path, executor_id: &str) -> Result<Option<InstallJobSnapshot>, String> {
    let registration = read_executor(root).ok_or_else(|| "executor-not-registered".to_owned())?;
    if registration.executor_id != executor_id {
        return Err("executor-not-registered".to_owned());
    }
    let jobs = all_jobs(root);
    if jobs
        .iter()
        .any(|job| is_executing(&job.status) && job.execution_epoch == Some(registration.epoch))
    {
        // Serial scheduling: one live install at a time keeps asset namespaces
        // and canonical writes ordered.
        return Ok(None);
    }

    for mut job in jobs {
        if job.status != "queued" && job.status != "received" {
            continue;
        }
        if job.attempt >= MAX_ATTEMPTS {
            job.status = "failed".to_owned();
            job.error_code = Some("retry-exhausted".to_owned());
            job.updated_at = now_ms();
            let _ = write_job(root, &job);
            remove_payload(root, &job.operation_id);
            continue;
        }
        let payload = payload_directory(root, &job.operation_id).join(&job.payload);
        if job.operation_kind != "restore" {
            if let Err(code) = verify_payload(&payload, &job) {
                job.status = "failed".to_owned();
                job.error_code = Some(code);
                job.updated_at = now_ms();
                let _ = write_job(root, &job);
                remove_payload(root, &job.operation_id);
                continue;
            }
        }
        job.status = "validating".to_owned();
        job.attempt += 1;
        job.executor_id = Some(executor_id.to_owned());
        job.execution_epoch = Some(registration.epoch);
        job.error_code = None;
        job.updated_at = now_ms();
        write_job(root, &job)?;
        return Ok(Some(InstallJobSnapshot {
            summary: summary_of(&job),
            payload_path: if job.operation_kind == "restore" {
                String::new()
            } else {
                payload.to_string_lossy().into_owned()
            },
            execution_epoch: registration.epoch,
        }));
    }
    Ok(None)
}

fn verify_payload(payload: &Path, job: &InstallJob) -> Result<(), String> {
    if inbox::is_symlink(payload) {
        return Err("unsafe-path".to_owned());
    }
    let metadata = fs::metadata(payload).map_err(|_| "payload-missing".to_owned())?;
    if metadata.is_dir() {
        let (hash, bytes) = inbox::hash_directory(payload)?;
        if hash != job.payload_sha256 || bytes != job.payload_bytes {
            return Err("payload-hash-mismatch".to_owned());
        }
    } else if metadata.is_file() {
        if metadata.len() != job.payload_bytes {
            return Err("payload-hash-mismatch".to_owned());
        }
        if inbox::hash_file(payload)? != job.payload_sha256 {
            return Err("payload-hash-mismatch".to_owned());
        }
    } else {
        return Err("unsupported-file-type".to_owned());
    }
    Ok(())
}

fn owned_job(
    root: &Path,
    operation_id: &str,
    executor_id: &str,
) -> Result<(InstallJob, ExecutorRegistration), String> {
    if !is_valid_id(executor_id) {
        return Err("invalid-executor-id".to_owned());
    }
    let registration = read_executor(root).ok_or_else(|| "executor-not-registered".to_owned())?;
    if registration.executor_id != executor_id {
        return Err("executor-not-registered".to_owned());
    }
    let job = read_job(root, operation_id).ok_or_else(|| "install-job-not-found".to_owned())?;
    if job.executor_id.as_deref() != Some(executor_id)
        || job.execution_epoch != Some(registration.epoch)
    {
        return Err("execution-ownership-lost".to_owned());
    }
    Ok((job, registration))
}

pub(crate) fn mark_installing(
    root: &Path,
    operation_id: &str,
    executor_id: &str,
) -> Result<InstallJobSummary, String> {
    let (mut job, _) = owned_job(root, operation_id, executor_id)?;
    if job.status != "validating" && job.status != "installing" {
        return Err("invalid-job-state".to_owned());
    }
    job.status = "installing".to_owned();
    job.updated_at = now_ms();
    write_job(root, &job)?;
    Ok(summary_of(&job))
}

pub(crate) enum Completion {
    Committed(InstallJobResult),
    Failed {
        error_code: String,
        retryable_payload_removed: bool,
    },
}

pub(crate) fn complete(
    root: &Path,
    operation_id: &str,
    executor_id: &str,
    completion: Completion,
) -> Result<InstallJobSummary, String> {
    let (mut job, _) = owned_job(root, operation_id, executor_id)?;
    job.executor_id = None;
    job.execution_epoch = None;
    job.updated_at = now_ms();
    match completion {
        Completion::Committed(result) => {
            job.status = "committed".to_owned();
            job.error_code = None;
            job.result = Some(InstallJobResult {
                suite_id: result.suite_id,
                suite_name: take_text(&result.suite_name),
                asset_count: result.asset_count,
                committed_revision: result.committed_revision,
                content_summary: result.content_summary.map(|value| take_text(&value)),
            });
            remove_payload(root, &job.operation_id);
        }
        Completion::Failed {
            error_code,
            retryable_payload_removed,
        } => {
            job.status = "failed".to_owned();
            job.error_code = Some(take_text(&error_code));
            if retryable_payload_removed {
                remove_payload(root, &job.operation_id);
            }
        }
    }
    write_job(root, &job)?;
    Ok(summary_of(&job))
}

fn take_text(value: &str) -> String {
    value.chars().take(MAX_RESULT_TEXT).collect()
}

/// Reads a job, reconciling it against the durable commit evidence when the
/// terminal write never landed. Never resurrects a deleted suite.
pub(crate) fn status(root: &Path, operation_id: &str) -> Result<InstallJobSummary, String> {
    let mut job = read_job(root, operation_id).ok_or_else(|| "install-job-not-found".to_owned())?;
    if !is_terminal(&job.status) {
        if let Some(evidence) = read_evidence(root, operation_id) {
            apply_evidence(&mut job, &evidence);
            let _ = write_job(root, &job);
        }
    }
    Ok(summary_of(&job))
}

pub(crate) fn list(root: &Path) -> Vec<InstallJobSummary> {
    all_jobs(root).iter().map(summary_of).collect()
}

/// Read authorization for the immutable payload snapshot owned by one job.
/// Only the job store root qualifies; nothing else on disk is widened.
pub(crate) fn verify_job_payload_path(app: &AppHandle, path: &Path) -> Result<(), String> {
    let local_data = crate::profile::app_support::local_data_dir(app)
        .map_err(|_| "install-root-unavailable".to_owned())?;
    let root = payloads_directory(&job_root(&local_data));
    verify_path_within_root(&root, path)
}

fn verify_path_within_root(root: &Path, path: &Path) -> Result<(), String> {
    let canonical_root = root
        .canonicalize()
        .map_err(|_| "install-root-unavailable".to_owned())?;
    let canonical_path = path
        .canonicalize()
        .map_err(|_| "payload-missing".to_owned())?;
    if canonical_path.starts_with(&canonical_root) {
        Ok(())
    } else {
        Err("path-not-authorized".to_owned())
    }
}

fn emit_changed(app: &AppHandle, job: &InstallJob) {
    let _ = app.emit(
        INSTALL_JOB_CHANGED_EVENT,
        json!({
            "operationId": job.operation_id,
            "status": job.status,
            "suiteId": job.result.as_ref().map(|result| result.suite_id.clone()),
        }),
    );
    let _ = app.emit_to(
        "main",
        INSTALL_JOB_WAKE_EVENT,
        json!({ "operationId": job.operation_id }),
    );
}

pub(super) fn install_root(app: &AppHandle) -> Result<PathBuf, String> {
    crate::profile::app_support::local_data_dir(app)
        .map(|path| job_root(&path))
        .map_err(|_| "install-root-unavailable".to_owned())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallJobSubmitInput {
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub hatch_task_id: Option<String>,
    pub operation_id: String,
    pub planned_suite_id: String,
    pub package_instance_id: String,
    #[serde(default)]
    pub operation_kind: Option<String>,
    #[serde(default)]
    pub expected_revision: Option<u64>,
    #[serde(default)]
    pub expected_payload_sha256: Option<String>,
    #[serde(default)]
    pub origin: Option<String>,
}

fn authorize_install_source(window: &WebviewWindow, source: &Path) -> Result<(), String> {
    if policy::require_selected_path(window, source).is_ok() {
        return Ok(());
    }
    if window.label() == "pet-chat" && super::assistant::verify_inbox_package_path(source).is_ok() {
        return Ok(());
    }
    let app = window.app_handle();
    if let Ok(local_data) = crate::profile::app_support::local_data_dir(app) {
        let job_payloads = payloads_directory(&job_root(&local_data));
        if source.starts_with(&job_payloads) {
            return Ok(());
        }
        let hatch_root = super::hatch_tasks::hatch_task_root_for_app_data(&local_data);
        if source.starts_with(&hatch_root) {
            return Ok(());
        }
    }
    Err("path-not-authorized".to_owned())
}

#[tauri::command]
pub(crate) fn install_job_submit(
    app: AppHandle,
    window: WebviewWindow,
    input: InstallJobSubmitInput,
) -> Result<InstallJobSummary, String> {
    policy::require_window_label(
        &window,
        &["main", "pet-console", "pet-chat", "pet-lab"],
        "install_job_submit",
    )?;
    let operation_kind = input.operation_kind.as_deref().unwrap_or("install");
    let source = if operation_kind == "restore" {
        if input.path.is_some() || input.hatch_task_id.is_some() {
            return Err("invalid-arguments".to_owned());
        }
        None
    } else {
        Some(match (&input.path, &input.hatch_task_id) {
            (Some(path), _) => {
                let path = super::suite_package::normalize_package_path_separators(path.clone());
                let path = PathBuf::from(path);
                authorize_install_source(&window, &path)?;
                path
            }
            (None, Some(task_id)) => {
                let local_data = crate::profile::app_support::local_data_dir(&app)
                    .map_err(|_| "install-root-unavailable".to_owned())?;
                let root = super::hatch_tasks::hatch_task_root_for_app_data(&local_data);
                super::hatch_tasks::app_tool_hatch_package_path(&root, task_id).map_err(
                    |error| {
                        let lowered = error.to_lowercase();
                        if lowered.contains("package is not ready") {
                            "hatch-package-not-ready".to_owned()
                        } else if lowered.contains("not found") {
                            "hatch-task-not-found".to_owned()
                        } else {
                            "hatch-command-failed".to_owned()
                        }
                    },
                )?
            }
            (None, None) => return Err("invalid-arguments".to_owned()),
        })
    };
    let origin = input.origin.unwrap_or_else(|| "console".to_owned());
    if !matches!(
        origin.as_str(),
        "console" | "assistant" | "hatch" | "external"
    ) {
        return Err("invalid-arguments".to_owned());
    }
    let root = install_root(&app)?;
    if operation_kind == "restore" {
        let submitted = submit_restore(
            &root,
            &input.operation_id,
            &input.planned_suite_id,
            &input.package_instance_id,
            &origin,
            input.expected_revision,
        )?;
        return Ok(finish_submission(&app, submitted));
    }
    let submitted = submit(
        &root,
        SubmitRequest {
            operation_id: &input.operation_id,
            planned_suite_id: &input.planned_suite_id,
            package_instance_id: &input.package_instance_id,
            operation_kind,
            expected_revision: input.expected_revision,
            expected_payload_sha256: input.expected_payload_sha256.as_deref(),
            origin: &origin,
            source: source
                .as_deref()
                .ok_or_else(|| "invalid-arguments".to_owned())?,
        },
    )?;
    Ok(finish_submission(&app, submitted))
}

pub(super) fn finish_submission(app: &AppHandle, submitted: SubmittedJob) -> InstallJobSummary {
    if submitted.created {
        emit_changed(app, &submitted.job);
    }
    summary_of(&submitted.job)
}

#[tauri::command]
pub(crate) fn install_job_status(
    app: AppHandle,
    window: WebviewWindow,
    operation_id: String,
) -> Result<InstallJobSummary, String> {
    policy::require_window_label(
        &window,
        &["main", "pet-console", "pet-chat", "pet-lab"],
        "install_job_status",
    )?;
    status(&install_root(&app)?, &operation_id)
}

#[tauri::command]
pub(crate) fn install_job_list(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Vec<InstallJobSummary>, String> {
    policy::require_window_label(
        &window,
        &["main", "pet-console", "pet-chat"],
        "install_job_list",
    )?;
    let mut jobs = list(&install_root(&app)?);
    jobs.sort_by(|left, right| right.updated_at.cmp(&left.updated_at));
    jobs.truncate(64);
    Ok(jobs)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExecutorRegistrationDto {
    pub executor_id: String,
    pub epoch: u64,
}

#[tauri::command]
pub(crate) fn install_job_register_executor(
    app: AppHandle,
    window: WebviewWindow,
    executor_id: String,
) -> Result<ExecutorRegistrationDto, String> {
    policy::require_window_label(&window, &["main"], "install_job_register_executor")?;
    let registration = register_executor(&install_root(&app)?, &executor_id)?;
    Ok(ExecutorRegistrationDto {
        executor_id: registration.executor_id,
        epoch: registration.epoch,
    })
}

#[tauri::command]
pub(crate) fn install_job_claim(
    app: AppHandle,
    window: WebviewWindow,
    executor_id: String,
) -> Result<Option<InstallJobSnapshot>, String> {
    policy::require_window_label(&window, &["main"], "install_job_claim")?;
    claim(&install_root(&app)?, &executor_id)
}

#[tauri::command]
pub(crate) fn install_job_mark_installing(
    app: AppHandle,
    window: WebviewWindow,
    operation_id: String,
    executor_id: String,
) -> Result<InstallJobSummary, String> {
    policy::require_window_label(&window, &["main"], "install_job_mark_installing")?;
    mark_installing(&install_root(&app)?, &operation_id, &executor_id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallJobCompleteInput {
    pub operation_id: String,
    pub executor_id: String,
    pub status: String,
    #[serde(default)]
    pub suite_id: Option<String>,
    #[serde(default)]
    pub suite_name: Option<String>,
    #[serde(default)]
    pub asset_count: Option<u64>,
    #[serde(default)]
    pub committed_revision: Option<u64>,
    #[serde(default)]
    pub content_summary: Option<String>,
    #[serde(default)]
    pub error_code: Option<String>,
}

#[tauri::command]
pub(crate) fn install_job_complete(
    app: AppHandle,
    window: WebviewWindow,
    input: InstallJobCompleteInput,
) -> Result<InstallJobSummary, String> {
    policy::require_window_label(&window, &["main"], "install_job_complete")?;
    let root = install_root(&app)?;
    let completion = match input.status.as_str() {
        "committed" => Completion::Committed(InstallJobResult {
            suite_id: input
                .suite_id
                .ok_or_else(|| "invalid-arguments".to_owned())?,
            suite_name: input.suite_name.unwrap_or_default(),
            asset_count: input.asset_count.unwrap_or(0),
            committed_revision: input
                .committed_revision
                .ok_or_else(|| "invalid-arguments".to_owned())?,
            content_summary: input.content_summary,
        }),
        "failed" => Completion::Failed {
            error_code: input
                .error_code
                .unwrap_or_else(|| "install-failed".to_owned()),
            retryable_payload_removed: true,
        },
        _ => return Err("invalid-arguments".to_owned()),
    };
    let summary = complete(&root, &input.operation_id, &input.executor_id, completion)?;
    if let Some(job) = read_job(&root, &input.operation_id) {
        emit_changed(&app, &job);
    }
    Ok(summary)
}

/// Startup scan: publish the instance, clear interrupted executions left by a
/// previous process, and wake the executor when work is ready.
pub(crate) fn startup_scan(app: &AppHandle) -> Result<(), String> {
    let root = install_root(app)?;
    fs::create_dir_all(jobs_directory(&root)).map_err(|_| "io-error".to_owned())?;
    ensure_instance_id(&root)?;
    let exec_path = std::env::current_exe()
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_default();
    publish_instance_descriptor(
        &root,
        app.config().identifier.as_str(),
        env!("CARGO_PKG_VERSION"),
        &exec_path,
    )?;
    let previous = read_executor(&root);
    if let Some(previous) = previous {
        for mut job in all_jobs(&root) {
            if !is_executing(&job.status) {
                continue;
            }
            if let Some(evidence) = read_evidence(&root, &job.operation_id) {
                apply_evidence(&mut job, &evidence);
                write_job(&root, &job)?;
                continue;
            }
            job.status = if job.attempt >= MAX_ATTEMPTS {
                remove_payload(&root, &job.operation_id);
                job.error_code = Some("execution-interrupted".to_owned());
                "failed".to_owned()
            } else {
                "queued".to_owned()
            };
            job.executor_id = None;
            job.execution_epoch = Some(previous.epoch);
            job.updated_at = now_ms();
            write_job(&root, &job)?;
        }
    }
    if all_jobs(&root).iter().any(|job| !is_terminal(&job.status)) {
        let _ = app.emit_to(
            "main",
            INSTALL_JOB_WAKE_EVENT,
            json!({ "reason": "startup" }),
        );
    }
    Ok(())
}

/// Wake hint from a second instance launch. The persistent drop directory is
/// the authoritative input, so a lost wake only delays the job.
pub(crate) fn wake(app: &AppHandle) {
    let Ok(root) = install_root(app) else {
        return;
    };
    let mut changed = false;
    if let Ok(entries) = fs::read_dir(drop_directory(&root)) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_valid_id(&name) {
                continue;
            }
            let marker = entry.path().join("request.json");
            if !marker.is_file() {
                continue;
            }
            if accept_drop(&root, &entry.path()).is_ok() {
                changed = true;
            }
        }
    }
    if changed {
        let _ = app.emit_to("main", INSTALL_JOB_WAKE_EVENT, json!({ "reason": "drop" }));
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DropRequest {
    schema_version: u8,
    operation_id: String,
    planned_suite_id: String,
    package_instance_id: String,
    #[serde(default)]
    operation_kind: Option<String>,
    #[serde(default)]
    expected_revision: Option<u64>,
    payload: String,
    payload_sha256: String,
    payload_bytes: u64,
    created_at: u64,
}

/// Imports one fully written external drop into the job store. The ready marker
/// is written last by the client, so an incomplete delivery never installs.
fn accept_drop(root: &Path, directory: &Path) -> Result<(), String> {
    let marker = directory.join("request.json");
    let metadata = fs::metadata(&marker).map_err(|_| "request-not-found".to_owned())?;
    if metadata.len() == 0 || metadata.len() > 16 * 1024 {
        return Err("invalid-request".to_owned());
    }
    let bytes = fs::read(&marker).map_err(|_| "io-error".to_owned())?;
    let request: DropRequest =
        serde_json::from_slice(&bytes).map_err(|_| "invalid-request".to_owned())?;
    if request.schema_version != INSTALL_JOB_SCHEMA_VERSION
        || !is_valid_id(&request.operation_id)
        || !valid_suite_id(&request.planned_suite_id)
        || !valid_package_instance_id(&request.package_instance_id)
        || !matches!(
            request.operation_kind.as_deref().unwrap_or("install"),
            "install" | "upgrade"
        )
        || (request.operation_kind.as_deref() == Some("upgrade")
            && request.expected_revision.is_none())
        || (request.operation_kind.as_deref().unwrap_or("install") == "install"
            && request.expected_revision.is_some())
        || request.payload.contains("..")
        || request.payload.contains('/')
        || request.payload.contains('\\')
        || request.payload_sha256.len() != 64
        || !request
            .payload_sha256
            .chars()
            .all(|character| character.is_ascii_hexdigit())
        || request.payload_bytes == 0
        || request.created_at == 0
    {
        return Err("invalid-request".to_owned());
    }
    let payload = directory.join(&request.payload);
    let (_source_kind, hash, bytes) = hash_source(&payload)?;
    if hash != request.payload_sha256 || bytes != request.payload_bytes {
        return Err("payload-hash-mismatch".to_owned());
    }
    submit(
        root,
        SubmitRequest {
            operation_id: &request.operation_id,
            planned_suite_id: &request.planned_suite_id,
            package_instance_id: &request.package_instance_id,
            operation_kind: request.operation_kind.as_deref().unwrap_or("install"),
            expected_revision: request.expected_revision,
            expected_payload_sha256: if request.operation_kind.as_deref() == Some("upgrade") {
                Some(request.payload_sha256.as_str())
            } else {
                None
            },
            origin: "external",
            source: &payload,
        },
    )?;
    fs::remove_dir_all(directory).map_err(|_| "io-error".to_owned())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "z-pet-install-jobs-{}-{}-{}",
            std::process::id(),
            name,
            now_ms()
        ));
        fs::create_dir_all(&root).expect("test root");
        root
    }

    fn write_package(root: &Path, name: &str, bytes: &[u8]) -> PathBuf {
        let path = root.join(name);
        fs::write(&path, bytes).expect("package");
        path
    }

    #[cfg(windows)]
    #[test]
    fn canonicalized_payload_and_root_match_for_windows_paths() {
        let root = test_root("windows-path-authorization");
        let payload_root = root.join("payloads");
        let payload_dir = payload_root.join("op-1");
        fs::create_dir_all(&payload_dir).expect("payload directory");
        let payload = write_package(&payload_dir, "pet.zpet", b"package-bytes");

        assert_eq!(verify_path_within_root(&payload_root, &payload), Ok(()));
    }

    fn submit_package(root: &Path, source: &Path, operation_id: &str) -> InstallJob {
        submit(
            root,
            SubmitRequest {
                operation_id,
                planned_suite_id: "suite-planned",
                package_instance_id: "pkg-1",
                operation_kind: "install",
                expected_revision: None,
                expected_payload_sha256: None,
                origin: "console",
                source,
            },
        )
        .expect("submit")
        .job
    }

    #[test]
    fn builtin_identity_is_refused_before_jobs_or_payloads_are_created() {
        let root = test_root("protected");
        let source = write_package(&root, "pet.zpet", b"package-v2");
        let hash = inbox::hash_file(&source).expect("payload hash");
        for operation_kind in ["install", "upgrade"] {
            let request = SubmitRequest {
                operation_id: "op-protected",
                planned_suite_id: crate::BUILTIN_PET_SUITE_ID,
                package_instance_id: "pkg-protected",
                operation_kind,
                expected_revision: (operation_kind == "upgrade").then_some(1),
                expected_payload_sha256: (operation_kind == "upgrade").then_some(hash.as_str()),
                origin: "external",
                source: &source,
            };
            assert_eq!(
                submit(&root, request).err().as_deref(),
                Some("suite-protected")
            );
        }
        let result = submit_restore(
            &root,
            "op-protected",
            crate::BUILTIN_PET_SUITE_ID,
            "restore-abc",
            "assistant",
            Some(1),
        );
        assert_eq!(result.err().as_deref(), Some("suite-protected"));
        assert!(!payload_directory(&root, "op-protected").exists());
        assert!(read_job(&root, "op-protected").is_none());
    }

    #[test]
    fn submit_snapshots_the_payload_and_persists_a_queued_job() {
        let root = test_root("submit");
        let source = write_package(&root, "pet.zpet", b"package-bytes");
        let job = submit_package(&root, &source, "op-1");

        assert_eq!(job.status, "queued");
        assert_eq!(job.source_kind, "zpet");
        assert_eq!(job.payload_bytes, 13);
        assert_eq!(job.content_policy_version, CONTENT_POLICY_VERSION);
        let snapshot = payload_directory(&root, "op-1").join(&job.payload);
        assert_eq!(fs::read(snapshot).expect("snapshot"), b"package-bytes");
        assert_eq!(read_job(&root, "op-1").expect("persisted").status, "queued");
    }

    #[test]
    fn resubmitting_the_same_identity_reuses_the_job_and_rejects_other_input() {
        let root = test_root("identity");
        let source = write_package(&root, "pet.zpet", b"one");
        submit_package(&root, &source, "op-1");

        let again = submit_package(&root, &source, "op-1");
        assert_eq!(again.status, "queued");

        let other = write_package(&root, "other.zpet", b"two");
        let mismatch = submit(
            &root,
            SubmitRequest {
                operation_id: "op-1",
                planned_suite_id: "suite-planned",
                package_instance_id: "pkg-1",
                operation_kind: "install",
                expected_revision: None,
                expected_payload_sha256: None,
                origin: "console",
                source: &other,
            },
        );
        assert_eq!(
            mismatch.err().as_deref(),
            Some("operation-identity-mismatch")
        );
    }

    #[test]
    fn upgrade_job_identity_binds_target_and_expected_revision() {
        let root = test_root("upgrade-identity");
        let source = write_package(&root, "pet.zpet", b"package-v2");
        let payload_hash = inbox::hash_file(&source).expect("payload hash");
        let request = SubmitRequest {
            operation_id: "op-upgrade-1",
            planned_suite_id: "suite-target",
            package_instance_id: "upgrade-identity-1",
            operation_kind: "upgrade",
            expected_revision: Some(17),
            expected_payload_sha256: Some(&payload_hash),
            origin: "console",
            source: &source,
        };
        let created = submit(&root, request).expect("submit upgrade").job;
        assert_eq!(created.operation_kind, "upgrade");
        assert_eq!(created.expected_revision, Some(17));
        assert_eq!(
            submit(&root, request)
                .expect("same retry")
                .job
                .payload_sha256,
            created.payload_sha256
        );

        let other_target = SubmitRequest {
            planned_suite_id: "suite-other",
            ..request
        };
        assert_eq!(
            submit(&root, other_target).err().as_deref(),
            Some("operation-identity-mismatch")
        );
        let other_revision = SubmitRequest {
            expected_revision: Some(18),
            ..request
        };
        assert_eq!(
            submit(&root, other_revision).err().as_deref(),
            Some("operation-identity-mismatch")
        );
        let mismatched_hash = "b".repeat(64);
        let other_hash = SubmitRequest {
            expected_payload_sha256: Some(&mismatched_hash),
            ..request
        };
        assert_eq!(
            submit(&root, other_hash).err().as_deref(),
            Some("operation-identity-mismatch")
        );
    }

    #[test]
    fn restore_job_is_persisted_without_payload_and_reuses_its_identity() {
        let root = test_root("restore-job");
        let created = submit_restore(
            &root,
            "op-restore-1",
            "suite-target",
            "restore-abc",
            "console",
            Some(9),
        )
        .expect("submit restore");
        assert_eq!(created.job.operation_kind, "restore");
        assert_eq!(created.job.source_kind, "recovery");
        assert!(created.job.payload.is_empty());
        assert_eq!(created.job.expected_revision, Some(9));
        assert!(created.job.payload_sha256.is_empty());
        assert!(
            !submit_restore(
                &root,
                "op-restore-1",
                "suite-target",
                "restore-abc",
                "console",
                Some(9)
            )
            .expect("same retry")
            .created
        );
        assert_eq!(
            submit_restore(
                &root,
                "op-restore-1",
                "suite-target",
                "restore-abc",
                "console",
                Some(10)
            )
            .err()
            .as_deref(),
            Some("operation-identity-mismatch")
        );
        register_executor(&root, "executor-restore").expect("register executor");
        let claimed = claim(&root, "executor-restore")
            .expect("claim restore")
            .expect("restore job");
        assert!(claimed.payload_path.is_empty());
    }

    #[test]
    fn queue_limit_counts_only_non_terminal_jobs() {
        let root = test_root("queue");
        let source = write_package(&root, "pet.zpet", b"x");
        for index in 0..MAX_PENDING_JOBS {
            submit_package(&root, &source, &format!("op-{index}"));
        }
        let full = submit(
            &root,
            SubmitRequest {
                operation_id: "op-overflow",
                planned_suite_id: "suite-planned",
                package_instance_id: "pkg-1",
                operation_kind: "install",
                expected_revision: None,
                expected_payload_sha256: None,
                origin: "console",
                source: &source,
            },
        );
        assert_eq!(full.err().as_deref(), Some("install-queue-full"));

        let mut job = read_job(&root, "op-0").expect("job");
        job.status = "committed".to_owned();
        write_job(&root, &job).expect("write");
        let accepted = submit(
            &root,
            SubmitRequest {
                operation_id: "op-after-terminal",
                planned_suite_id: "suite-planned",
                package_instance_id: "pkg-1",
                operation_kind: "install",
                expected_revision: None,
                expected_payload_sha256: None,
                origin: "console",
                source: &source,
            },
        );
        assert!(accepted.is_ok());
    }

    #[test]
    fn claim_verifies_the_snapshot_and_requires_a_registered_executor() {
        let root = test_root("claim");
        let source = write_package(&root, "pet.zpet", b"payload");
        submit_package(&root, &source, "op-1");

        assert_eq!(
            claim(&root, "executor-1").err().as_deref(),
            Some("executor-not-registered")
        );
        let registration = register_executor(&root, "executor-1").expect("register");
        let claimed = claim(&root, "executor-1").expect("claim").expect("job");
        assert_eq!(claimed.summary.operation_id, "op-1");
        assert_eq!(claimed.execution_epoch, registration.epoch);
        assert_eq!(claimed.summary.attempt, 1);
        assert!(Path::new(&claimed.payload_path).is_file());

        // One live install at a time.
        assert!(claim(&root, "executor-1").expect("second claim").is_none());
    }

    #[test]
    fn tampered_payloads_fail_the_claim_without_installing() {
        let root = test_root("tamper");
        let source = write_package(&root, "pet.zpet", b"payload");
        let job = submit_package(&root, &source, "op-1");
        fs::write(
            payload_directory(&root, "op-1").join(&job.payload),
            b"swapped",
        )
        .expect("tamper");
        register_executor(&root, "executor-1").expect("register");

        assert!(claim(&root, "executor-1").expect("claim").is_none());
        let failed = read_job(&root, "op-1").expect("job");
        assert_eq!(failed.status, "failed");
        assert_eq!(failed.error_code.as_deref(), Some("payload-hash-mismatch"));
    }

    #[test]
    fn completions_require_the_current_execution_ownership() {
        let root = test_root("ownership");
        let source = write_package(&root, "pet.zpet", b"payload");
        submit_package(&root, &source, "op-1");
        register_executor(&root, "executor-1").expect("register");
        claim(&root, "executor-1").expect("claim");

        // A new page load advances the epoch; the old executor must not commit.
        register_executor(&root, "executor-2").expect("second register");
        let stale = complete(
            &root,
            "op-1",
            "executor-1",
            Completion::Committed(InstallJobResult {
                suite_id: "suite-planned".to_owned(),
                suite_name: "Pet".to_owned(),
                asset_count: 2,
                committed_revision: 5,
                content_summary: None,
            }),
        );
        assert_eq!(stale.err().as_deref(), Some("executor-not-registered"));

        // Re-registering reset the interrupted job so the new executor can run it.
        let reclaimed = claim(&root, "executor-2").expect("claim").expect("job");
        assert_eq!(reclaimed.summary.operation_id, "op-1");
        assert_eq!(reclaimed.summary.attempt, 2);
    }

    #[test]
    fn committed_evidence_reconciles_a_lost_terminal_write() {
        let root = test_root("evidence");
        let source = write_package(&root, "pet.zpet", b"payload");
        submit_package(&root, &source, "op-1");
        register_executor(&root, "executor-1").expect("register");
        claim(&root, "executor-1").expect("claim");
        write_evidence(&root, "op-1", "instance-1", "suite-planned", 12).expect("evidence");

        // Simulate the job write failing: the stored job still says validating.
        let summary = status(&root, "op-1").expect("status");
        assert_eq!(summary.status, "committed");
        assert_eq!(
            summary.result.as_ref().expect("result").suite_id,
            "suite-planned"
        );
        assert_eq!(
            summary.result.as_ref().expect("result").committed_revision,
            12
        );

        // Evidence survives even when the job file is unreadable.
        fs::remove_file(job_path(&root, "op-1").expect("path")).expect("remove job");
        assert!(status(&root, "op-1").is_err());
    }

    #[test]
    fn failed_jobs_drop_the_payload_but_keep_the_operation_record() {
        let root = test_root("failed");
        let source = write_package(&root, "pet.zpet", b"payload");
        let job = submit_package(&root, &source, "op-1");
        register_executor(&root, "executor-1").expect("register");
        claim(&root, "executor-1").expect("claim");
        complete(
            &root,
            "op-1",
            "executor-1",
            Completion::Failed {
                error_code: "invalid-manifest".to_owned(),
                retryable_payload_removed: true,
            },
        )
        .expect("complete");

        assert!(!payload_directory(&root, "op-1").join(job.payload).exists());
        let summary = status(&root, "op-1").expect("status");
        assert_eq!(summary.status, "failed");
        assert_eq!(summary.error_code.as_deref(), Some("invalid-manifest"));
    }

    #[test]
    fn external_drops_require_a_verified_ready_marker() {
        let root = test_root("drop");
        let drop = drop_directory(&root).join("req-1");
        fs::create_dir_all(&drop).expect("drop dir");
        fs::write(drop.join("payload.zpet"), b"payload").expect("payload");
        let hash = inbox::hash_file(&drop.join("payload.zpet")).expect("hash");
        let request = json!({
            "schemaVersion": INSTALL_JOB_SCHEMA_VERSION,
            "operationId": "op-drop",
            "plannedSuiteId": "suite-drop",
            "packageInstanceId": "pkg-drop",
            "payload": "payload.zpet",
            "payloadSha256": hash,
            "payloadBytes": 7,
            "createdAt": now_ms(),
        });
        fs::write(drop.join("request.json"), request.to_string()).expect("marker");

        accept_drop(&root, &drop).expect("accept");
        assert_eq!(read_job(&root, "op-drop").expect("job").origin, "external");
        assert!(!drop.exists());
    }

    #[test]
    fn external_upgrade_drop_preserves_explicit_target_and_revision() {
        let root = test_root("upgrade-drop");
        let drop = drop_directory(&root).join("req-upgrade");
        fs::create_dir_all(&drop).expect("drop dir");
        fs::write(drop.join("payload.zpet"), b"upgrade").expect("payload");
        let hash = inbox::hash_file(&drop.join("payload.zpet")).expect("hash");
        let request = json!({
            "schemaVersion": INSTALL_JOB_SCHEMA_VERSION,
            "operationId": "op-upgrade-drop",
            "plannedSuiteId": "suite-target",
            "packageInstanceId": "upgrade-package-1",
            "operationKind": "upgrade",
            "expectedRevision": 19,
            "payload": "payload.zpet",
            "payloadSha256": hash,
            "payloadBytes": 7,
            "createdAt": now_ms(),
        });
        fs::write(drop.join("request.json"), request.to_string()).expect("marker");

        accept_drop(&root, &drop).expect("accept upgrade");
        let job = read_job(&root, "op-upgrade-drop").expect("upgrade job");
        assert_eq!(job.operation_kind, "upgrade");
        assert_eq!(job.planned_suite_id, "suite-target");
        assert_eq!(job.expected_revision, Some(19));
    }

    #[test]
    fn external_drops_with_swapped_payloads_are_rejected() {
        let root = test_root("drop-swap");
        let drop = drop_directory(&root).join("req-1");
        fs::create_dir_all(&drop).expect("drop dir");
        fs::write(drop.join("payload.zpet"), b"payload").expect("payload");
        let request = json!({
            "schemaVersion": INSTALL_JOB_SCHEMA_VERSION,
            "operationId": "op-drop",
            "plannedSuiteId": "suite-drop",
            "packageInstanceId": "pkg-drop",
            "payload": "payload.zpet",
            "payloadSha256": "a".repeat(64),
            "payloadBytes": 7,
            "createdAt": now_ms(),
        });
        fs::write(drop.join("request.json"), request.to_string()).expect("marker");

        assert_eq!(
            accept_drop(&root, &drop).err().as_deref(),
            Some("payload-hash-mismatch")
        );
        assert!(read_job(&root, "op-drop").is_none());
    }

    #[test]
    fn paths_outside_the_job_root_are_rejected_by_id_validation() {
        assert!(!is_valid_id("../escape"));
        assert!(!is_valid_id(""));
        assert!(is_valid_id("op-0123456789abcdef"));
        assert!(job_path(Path::new("/tmp"), "../escape").is_none());
    }
}
