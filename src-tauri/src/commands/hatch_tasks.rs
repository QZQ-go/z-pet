use std::{
    collections::{hash_map::DefaultHasher, HashSet},
    fs,
    hash::{Hash, Hasher},
    io::Read,
    path::{Path, PathBuf},
    process::{Command, ExitStatus},
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, Instant, UNIX_EPOCH},
};

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use tauri::Manager;

#[cfg(test)]
use super::ai::credentials::ai_get_local_credential_by_ref_from_file;
use super::ai::credentials::{
    ai_get_local_credential_by_ref, HATCH_PROVIDER_EMAIL_CREDENTIAL_REF,
    HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF,
};
use super::diagnostics;

const TASK_SNAPSHOT_FORMAT: &str = "z-pet-hatch-task-snapshot";
const TASK_SNAPSHOT_VERSION: u8 = 1;
const DEFAULT_PROFILE_ID: &str = "single-image-suite";
const HATCH_TASK_ROOT_DIRECTORY: &str = "hatch-tasks";
const HATCH_TASK_PACKAGE_FILE_NAME: &str = "package.zpet";
const HATCH_TASK_PACKAGE_MAX_BYTES: u64 = 100 * 1024 * 1024;
const HATCH_TASK_CANCEL_FILE_NAME: &str = "cancel-request.json";
const HATCH_TASK_PIPELINE_STATE_FILE_NAME: &str = "pipeline-state.json";
const HATCH_TASK_PROGRESS_FILE_NAME: &str = "progress.json";
const HATCH_TASK_CANCEL_POLL_INTERVAL: Duration = Duration::from_millis(250);
const DEFAULT_HATCH_EXECUTOR_COMMAND: &str = "zpet-hatch";
const PACKAGE_PREVIEW_RUN_PATH: &str = "qa/package-preview.webp";
const HATCH_REFERENCE_DIRECTORY: &str = "reference";
const HATCH_REFERENCE_MAX_BYTES: u64 = 20 * 1024 * 1024;
const CLEANUP_TRANSIENT_DIRECTORIES: &[&str] = &["raw", "transparent"];
const CLEANUP_TRANSIENT_FILES: &[&str] = &["qa/package-preview.webp"];
const HATCH_QA_TRANSIENT_FILES: &[&str] = &[
    "qa/asset-review.json",
    "qa/contact-sheet.png",
    "qa/slot-coverage.json",
    "qa/run-summary.json",
    "qa/package-preview.webp",
];
const HATCH_RUN_SUBDIRECTORIES: &[&str] = &["prompts", "raw", "transparent", "qa", "final"];
const HATCH_SINGLE_IMAGE_SLOTS: &[(&str, &str, bool, &str)] = &[
    ("idle", "触发态-打招呼", true, "active"),
    ("working", "工作态-普通", true, "active"),
    ("rest-phone", "休息态-玩手机", true, "active"),
    ("rest-tiptoe", "休息态-踮脚观察", true, "active"),
    ("rest-popsicle", "休息态-吃冰棍", true, "active"),
    ("rest-looking", "触发态-收到提醒", true, "active"),
    ("feedback-head-pat", "触发态-摸头", true, "active"),
    ("feedback-shy", "触发态-害羞", true, "active"),
    ("feedback-phone-call", "触发态-打电话", true, "active"),
    ("expression", "表情-星星眼", true, "active"),
    ("expression-singing", "表情-唱歌", true, "active"),
    ("expression-crying", "表情-大哭", true, "active"),
    ("expression-angry", "表情-生气", true, "active"),
    ("expression-happy", "表情-开心", true, "active"),
    ("expression-sleepy", "表情-困倦打哈欠", true, "active"),
    ("expression-smug", "表情-得意叉腰", true, "active"),
    ("expression-confused", "表情-疑惑歪头", true, "active"),
    (
        "gallery-working-research",
        "工作态-认真查资料",
        false,
        "gallery-candidate",
    ),
];

static HATCH_TASK_PIPELINES: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

#[tauri::command]
pub(crate) fn hatch_task_create(
    app_handle: tauri::AppHandle,
    request: Value,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let root = hatch_task_root(&app_handle)?;
        create_hatch_task_in_root(&root, &request)
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_create", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_get_status(
    app_handle: tauri::AppHandle,
    run_dir: Option<String>,
    task_id: Option<String>,
    package_output: Option<String>,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        if let Some(task_id) = task_id.as_deref().filter(|_| run_dir.is_none()) {
            if package_output.is_none() {
                let task_dir = resolve_hatch_task_dir_for_task_id(&app_handle, task_id)?;
                return get_hatch_task_status_from_resolved_task_dir(&task_dir);
            }
        }

        let run_dir =
            resolve_hatch_status_run_dir(&app_handle, run_dir.as_deref(), task_id.as_deref())?;
        get_hatch_task_status_from_resolved_run(&run_dir, package_output.as_deref())
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_get_status", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_execute(
    app_handle: tauri::AppHandle,
    task_id: String,
    stage: String,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let task_dir = resolve_hatch_task_dir_for_task_id(&app_handle, &task_id)?;
        let executor = CommandHatchTaskExecutor::from_environment()?;
        execute_hatch_task_from_resolved_task_dir(&task_dir, &stage, &executor)
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_execute", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_start_pipeline(
    app_handle: tauri::AppHandle,
    task_id: String,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let task_dir = resolve_hatch_task_dir_for_task_id(&app_handle, &task_id)?;
        start_hatch_task_pipeline_from_resolved_task_dir(&task_dir, &task_id)
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_start_pipeline", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_cleanup(
    app_handle: tauri::AppHandle,
    run_dir: Option<String>,
    task_id: Option<String>,
    package_output: Option<String>,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let run_dir =
            resolve_hatch_status_run_dir(&app_handle, run_dir.as_deref(), task_id.as_deref())?;
        cleanup_hatch_task_from_resolved_run(&run_dir, package_output.as_deref())
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_cleanup", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_retry(
    app_handle: tauri::AppHandle,
    task_id: String,
    slot_id: Option<String>,
    retry_kind: Option<String>,
    package_output: Option<String>,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let run_dir = resolve_hatch_run_dir_for_task_id(&app_handle, &task_id)?;
        retry_hatch_task_from_resolved_run(
            &run_dir,
            RetryHatchTaskRequest {
                slot_id: slot_id.as_deref(),
                retry_kind: retry_kind.as_deref(),
                package_output: package_output.as_deref(),
            },
        )
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_retry", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_open_package(
    app_handle: tauri::AppHandle,
    task_id: String,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let task_dir = resolve_hatch_task_dir_for_task_id(&app_handle, &task_id)?;
        open_hatch_task_package_from_resolved_task_dir(&task_dir)
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_open_package", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_cancel(
    app_handle: tauri::AppHandle,
    task_id: String,
) -> Result<Value, String> {
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let task_dir = resolve_hatch_task_dir_for_task_id(&app_handle, &task_id)?;
        cancel_hatch_task_from_resolved_task_dir(&task_dir)
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_cancel", started_at, error);
    }

    result
}

#[derive(Clone, Copy)]
enum CleanupSnapshotState {
    NotStarted,
    Completed,
}

trait HatchTaskExecutor {
    fn run_generate(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String>;
    fn run_bgremove(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String>;
    fn run_qa(&self, run_dir: &Path) -> Result<(), String>;
    fn run_package(&self, run_dir: &Path, package_output: &Path) -> Result<(), String>;
}

struct CommandHatchTaskExecutor {
    command: String,
    allow_insecure_http: bool,
    provider_credentials: HatchProviderCredentials,
}

#[derive(Default)]
struct HatchProviderCredentials {
    email: Option<String>,
    password: Option<String>,
}

impl CommandHatchTaskExecutor {
    fn from_environment() -> Result<Self, String> {
        Ok(Self {
            command: std::env::var("ZPET_HATCH_COMMAND")
                .ok()
                .filter(|command| !command.trim().is_empty())
                .unwrap_or_else(|| DEFAULT_HATCH_EXECUTOR_COMMAND.to_string()),
            allow_insecure_http: std::env::var("ZPET_HATCH_ALLOW_INSECURE_HTTP")
                .ok()
                .is_some_and(|value| {
                    matches!(value.as_str(), "1" | "true" | "TRUE" | "yes" | "YES")
                }),
            provider_credentials: resolve_hatch_provider_credentials()?,
        })
    }
}

impl HatchTaskExecutor for CommandHatchTaskExecutor {
    fn run_generate(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String> {
        let mut command = Command::new(&self.command);
        command
            .arg("generate")
            .arg("--run-dir")
            .arg(run_dir)
            .arg("--resume")
            .arg("--cancel-file")
            .arg(task_dir.join(HATCH_TASK_CANCEL_FILE_NAME))
            .arg("--progress-file")
            .arg(task_dir.join(HATCH_TASK_PROGRESS_FILE_NAME));
        if let Some(email) = self.provider_credentials.email.as_deref() {
            command.env("ZPET_API_EMAIL", email);
        }
        if let Some(password) = self.provider_credentials.password.as_deref() {
            command.env("ZPET_API_PASSWORD", password);
        }
        if self.allow_insecure_http {
            command.arg("--allow-insecure-http");
        }

        run_hatch_command(command, Some(task_dir))
    }

    fn run_qa(&self, run_dir: &Path) -> Result<(), String> {
        let mut command = Command::new(&self.command);
        command.arg("qa").arg("--run-dir").arg(run_dir);
        run_hatch_command(command, run_dir.parent())
    }

    fn run_bgremove(&self, task_dir: &Path, run_dir: &Path) -> Result<(), String> {
        let mut command = Command::new(&self.command);
        command
            .arg("bgremove")
            .arg("--run-dir")
            .arg(run_dir)
            .arg("--resume")
            .arg("--cancel-file")
            .arg(task_dir.join(HATCH_TASK_CANCEL_FILE_NAME))
            .arg("--progress-file")
            .arg(task_dir.join(HATCH_TASK_PROGRESS_FILE_NAME));
        run_hatch_command(command, Some(task_dir))
    }

    fn run_package(&self, run_dir: &Path, package_output: &Path) -> Result<(), String> {
        let mut command = Command::new(&self.command);
        command
            .arg("package")
            .arg("--run-dir")
            .arg(run_dir)
            .arg("--output")
            .arg(package_output)
            .arg("--overwrite");
        run_hatch_command(command, run_dir.parent())
    }
}

fn run_hatch_command(mut command: Command, task_dir: Option<&Path>) -> Result<(), String> {
    let mut child = command
        .spawn()
        .map_err(|_| "Hatch task executor could not be started".to_string())?;

    wait_for_hatch_child(&mut child, task_dir, HATCH_TASK_CANCEL_POLL_INTERVAL)
}

trait HatchCommandChild {
    fn try_wait(&mut self) -> Result<Option<ExitStatus>, String>;
    fn kill(&mut self) -> Result<(), String>;
    fn wait(&mut self) -> Result<ExitStatus, String>;
}

impl HatchCommandChild for std::process::Child {
    fn try_wait(&mut self) -> Result<Option<ExitStatus>, String> {
        self.try_wait()
            .map_err(|_| "Hatch task executor status could not be read".to_string())
    }

    fn kill(&mut self) -> Result<(), String> {
        self.kill()
            .map_err(|_| "Hatch task executor could not be cancelled".to_string())
    }

    fn wait(&mut self) -> Result<ExitStatus, String> {
        self.wait()
            .map_err(|_| "Hatch task executor status could not be read".to_string())
    }
}

fn wait_for_hatch_child(
    child: &mut dyn HatchCommandChild,
    task_dir: Option<&Path>,
    poll_interval: Duration,
) -> Result<(), String> {
    let status = loop {
        match child.try_wait()? {
            Some(status) => break status,
            None => {
                if let Some(task_dir) = task_dir {
                    if hatch_task_cancel_requested(task_dir)? {
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err("Hatch task executor was cancelled".to_string());
                    }
                }
                thread::sleep(poll_interval);
            }
        }
    };

    hatch_command_status_result(status)
}

fn hatch_command_status_result(status: ExitStatus) -> Result<(), String> {
    if status.success() {
        Ok(())
    } else {
        Err("Hatch task executor failed".to_string())
    }
}

fn resolve_hatch_provider_credentials() -> Result<HatchProviderCredentials, String> {
    Ok(HatchProviderCredentials {
        email: ai_get_local_credential_by_ref(HATCH_PROVIDER_EMAIL_CREDENTIAL_REF)?,
        password: ai_get_local_credential_by_ref(HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF)?,
    })
}

#[cfg(test)]
fn resolve_hatch_provider_credentials_from_file(
    path: &Path,
) -> Result<HatchProviderCredentials, String> {
    Ok(HatchProviderCredentials {
        email: ai_get_local_credential_by_ref_from_file(path, HATCH_PROVIDER_EMAIL_CREDENTIAL_REF)?,
        password: ai_get_local_credential_by_ref_from_file(
            path,
            HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF,
        )?,
    })
}

fn create_hatch_task_in_root(root: &Path, request: &Value) -> Result<Value, String> {
    let create_request = read_hatch_create_request(request)?;
    fs::create_dir_all(root).map_err(|_| "Hatch task root could not be created".to_string())?;
    reject_symlink_path(root, "Hatch task root must not be a symlink")?;

    for attempt in 0..100 {
        let task_id = create_hatch_task_id(&create_request, attempt);
        let task_dir = root.join(&task_id);
        match fs::create_dir(&task_dir) {
            Ok(()) => {
                let run_dir = task_dir.join("run");
                write_prepared_hatch_run(&run_dir, &task_id, &create_request)?;
                return load_task_snapshot_from_run(
                    &run_dir,
                    None,
                    CleanupSnapshotState::NotStarted,
                );
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("Hatch task directory could not be created".to_string()),
        }
    }

    Err("Hatch task id could not be allocated".to_string())
}

fn execute_hatch_task_from_resolved_task_dir(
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

fn start_hatch_task_pipeline_from_resolved_task_dir(
    task_dir: &Path,
    task_id: &str,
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

fn get_hatch_task_status_from_resolved_run(
    run_dir: &Path,
    package_output: Option<&str>,
) -> Result<Value, String> {
    let package_output = resolve_hatch_package_output(package_output)?;
    load_task_snapshot_from_run(
        run_dir,
        package_output.as_deref(),
        CleanupSnapshotState::NotStarted,
    )
}

fn get_hatch_task_status_from_resolved_task_dir(task_dir: &Path) -> Result<Value, String> {
    let task_dir = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    let run_dir = resolve_hatch_run_dir(
        task_dir
            .join("run")
            .to_str()
            .ok_or_else(|| "Invalid hatch task run directory".to_string())?,
    )?;
    if !run_dir.starts_with(&task_dir) {
        return Err("Hatch task run directory escaped the task directory".to_string());
    }
    let package_output = resolve_hatch_task_package_output(&task_dir)?;
    let package_output = if package_output.exists() {
        Some(package_output)
    } else {
        None
    };

    load_task_snapshot_from_run(
        &run_dir,
        package_output.as_deref(),
        CleanupSnapshotState::NotStarted,
    )
}

fn cleanup_hatch_task_from_resolved_run(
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

struct RetryHatchTaskRequest<'a> {
    slot_id: Option<&'a str>,
    retry_kind: Option<&'a str>,
    package_output: Option<&'a str>,
}

fn retry_hatch_task_from_resolved_run(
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

fn open_hatch_task_package_from_resolved_task_dir(task_dir: &Path) -> Result<Value, String> {
    let package_path = resolve_hatch_task_package_output(task_dir)?;
    let metadata = package_path
        .metadata()
        .map_err(|_| "Hatch task package output was not found".to_string())?;
    if metadata.len() == 0 || metadata.len() > HATCH_TASK_PACKAGE_MAX_BYTES {
        return Err("Hatch task package output payload is invalid".to_string());
    }
    let package_id = package_artifact_id(&package_path)
        .ok_or_else(|| "Hatch task package output could not be identified".to_string())?;
    let bytes = fs::read(&package_path)
        .map_err(|_| "Hatch task package output could not be read".to_string())?;

    Ok(json!({
        "packageId": package_id,
        "bytes": bytes,
    }))
}

fn cancel_hatch_task_from_resolved_task_dir(task_dir: &Path) -> Result<Value, String> {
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
    write_hatch_task_cancel_marker(&task_dir)?;
    load_task_snapshot_from_run(&run_dir, None, CleanupSnapshotState::NotStarted)
}

fn build_task_snapshot_with_status_override(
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

struct HatchCreateRequest {
    pet_name: String,
    description: String,
    style: String,
    reference: Option<HatchCreateReference>,
}

struct HatchCreateReference {
    source_path: PathBuf,
}

fn read_hatch_create_request(value: &Value) -> Result<HatchCreateRequest, String> {
    let profile_id = value
        .get("profileId")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_PROFILE_ID);
    if profile_id != DEFAULT_PROFILE_ID {
        return Err("Unsupported hatch task profile".to_string());
    }

    let pet_name = value
        .get("petName")
        .and_then(Value::as_str)
        .map(normalize_hatch_task_text)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "Hatch task pet name is required".to_string())?;
    if pet_name.len() > 80 || contains_sensitive_hatch_task_text(&pet_name) {
        return Err("Invalid hatch task pet name".to_string());
    }

    let description = optional_hatch_create_text(value.get("description"), 500)?;
    let style = optional_hatch_create_text(value.get("style"), 240)?;
    let reference = read_hatch_create_reference(value.get("reference"))?;

    Ok(HatchCreateRequest {
        pet_name,
        description,
        style,
        reference,
    })
}

fn read_hatch_create_reference(
    value: Option<&Value>,
) -> Result<Option<HatchCreateReference>, String> {
    let Some(value) = value else {
        return Ok(None);
    };
    let Some(reference) = value.as_object() else {
        return Ok(None);
    };
    let Some(source_path) = reference
        .get("sourcePath")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Ok(None);
    };
    if source_path.contains('\0') {
        return Err("Invalid hatch task reference image".to_string());
    }

    Ok(Some(HatchCreateReference {
        source_path: PathBuf::from(source_path),
    }))
}

fn optional_hatch_create_text(value: Option<&Value>, max_len: usize) -> Result<String, String> {
    let Some(value) = value else {
        return Ok(String::new());
    };
    let Some(text) = value.as_str() else {
        return Ok(String::new());
    };
    let normalized = normalize_hatch_task_text(text);
    if normalized.len() > max_len || contains_sensitive_hatch_task_text(&normalized) {
        return Err("Invalid hatch task request text".to_string());
    }

    Ok(normalized)
}

fn normalize_hatch_task_text(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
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
        .filter(|task_id| is_safe_hatch_task_id(task_id))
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

fn is_safe_hatch_task_id(task_id: &str) -> bool {
    task_id.starts_with("hatch-")
        && task_id.len() <= 96
        && task_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-')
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

fn create_hatch_task_id(request: &HatchCreateRequest, attempt: u8) -> String {
    let modified = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let mut hasher = DefaultHasher::new();
    request.pet_name.hash(&mut hasher);
    request.description.hash(&mut hasher);
    request.style.hash(&mut hasher);
    modified.hash(&mut hasher);
    std::process::id().hash(&mut hasher);
    attempt.hash(&mut hasher);

    format!("hatch-{:016x}", hasher.finish())
}

fn hatch_task_root(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|_| "Hatch task app data directory could not be resolved".to_string())?
        .join(HATCH_TASK_ROOT_DIRECTORY))
}

fn write_prepared_hatch_run(
    run_dir: &Path,
    task_id: &str,
    request: &HatchCreateRequest,
) -> Result<(), String> {
    fs::create_dir_all(run_dir)
        .map_err(|_| "Hatch task run directory could not be created".to_string())?;
    reject_symlink_path(run_dir, "Hatch task run directory must not be a symlink")?;
    for relative_path in HATCH_RUN_SUBDIRECTORIES {
        let subdir = run_dir.join(relative_path);
        fs::create_dir_all(&subdir)
            .map_err(|_| "Hatch task run directory could not be created".to_string())?;
        reject_symlink_path(&subdir, "Hatch task run directory must not be a symlink")?;
    }
    let reference_manifest = stage_hatch_reference(run_dir, request.reference.as_ref())?;

    let request_manifest = json!({
        "format": "z-pet-hatch-run",
        "version": TASK_SNAPSHOT_VERSION,
        "pet": {
            "name": request.pet_name,
            "description": request.description,
            "style": request.style,
        },
        "profile": {
            "id": DEFAULT_PROFILE_ID,
            "asset_mode": "single-image",
            "slots": HATCH_SINGLE_IMAGE_SLOTS
                .iter()
                .map(|&(slot_id, prompt_title, required, binding)| {
                    json!({
                        "id": slot_id,
                        "prompt_title": prompt_title,
                        "required": required,
                        "binding": binding,
                    })
                })
                .collect::<Vec<_>>(),
        },
        "reference": reference_manifest,
        "prompts": HATCH_SINGLE_IMAGE_SLOTS
            .iter()
            .map(|&(slot_id, prompt_title, required, binding)| {
                json!({
                    "slot_id": slot_id,
                    "prompt_title": prompt_title,
                    "prompt_path": format!("prompts/{slot_id}.txt"),
                    "required": required,
                    "binding": binding,
                })
            })
            .collect::<Vec<_>>(),
        "provider": {
            "id": "app-native-cli",
        },
        "paths": {
            "prompts_dir": "prompts",
            "raw_dir": "raw",
            "transparent_dir": "transparent",
            "qa_dir": "qa",
            "final_dir": "final",
            "jobs": "jobs.json",
        },
        "created_by": "z-pet-app",
        "appTaskId": task_id,
    });
    let jobs_manifest = json!({
        "format": "z-pet-hatch-jobs",
        "version": TASK_SNAPSHOT_VERSION,
        "profile_id": DEFAULT_PROFILE_ID,
        "jobs": HATCH_SINGLE_IMAGE_SLOTS
            .iter()
            .map(|&(slot_id, prompt_title, required, binding)| {
                let slot_path = safe_hatch_task_segment(slot_id);
                json!({
                    "id": format!("{slot_id}:1"),
                    "slot_id": slot_id,
                    "prompt_title": prompt_title,
                    "prompt_path": format!("prompts/{slot_path}.txt"),
                    "binding": binding,
                    "required": required,
                    "repeat_index": 1,
                    "status": "pending",
                    "attempts": 0,
                    "raw_output_path": format!("raw/{slot_path}.png"),
                    "transparent_output_path": format!("transparent/{slot_path}.webp"),
                    "final_output_path": format!("final/{slot_path}.webp"),
                    "repair": {
                        "suggested_action": "generate",
                        "last_error": "",
                    },
                })
            })
            .collect::<Vec<_>>(),
    });

    write_hatch_run_json(&run_dir.join("zpet_request.json"), &request_manifest)?;
    write_hatch_run_json(&run_dir.join("jobs.json"), &jobs_manifest)?;
    for (slot_id, prompt_title, _, _) in HATCH_SINGLE_IMAGE_SLOTS {
        let prompt_path = run_dir
            .join("prompts")
            .join(format!("{}.txt", safe_hatch_task_segment(slot_id)));
        fs::write(prompt_path, format!("{prompt_title}\n"))
            .map_err(|_| "Hatch task prompt file could not be written".to_string())?;
    }

    Ok(())
}

fn stage_hatch_reference(
    run_dir: &Path,
    reference: Option<&HatchCreateReference>,
) -> Result<Value, String> {
    let Some(reference) = reference else {
        return Ok(Value::Null);
    };
    let source = resolve_hatch_reference_source(&reference.source_path)?;
    let file_name = source
        .file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "Invalid hatch task reference image".to_string())?
        .to_string();
    let suffix = source
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .filter(|value| matches!(value.as_str(), "png" | "jpg" | "jpeg" | "webp"))
        .ok_or_else(|| "Unsupported hatch task reference image".to_string())?;
    let metadata = source
        .metadata()
        .map_err(|_| "Hatch task reference image could not be read".to_string())?;
    if metadata.len() == 0 || metadata.len() > HATCH_REFERENCE_MAX_BYTES {
        return Err("Invalid hatch task reference image".to_string());
    }

    let reference_dir = run_dir.join(HATCH_REFERENCE_DIRECTORY);
    fs::create_dir_all(&reference_dir)
        .map_err(|_| "Hatch task reference image could not be staged".to_string())?;
    reject_symlink_path(
        &reference_dir,
        "Hatch task reference directory must not be a symlink",
    )?;
    let staged_path = reference_dir.join(format!("reference.{suffix}"));
    fs::copy(&source, &staged_path)
        .map_err(|_| "Hatch task reference image could not be staged".to_string())?;
    reject_symlink_path(
        &staged_path,
        "Hatch task reference image must not be a symlink",
    )?;
    let sha256 = sha256_file_hex(&staged_path)?;

    Ok(json!({
        "file_name": file_name,
        "path": staged_path
            .strip_prefix(run_dir)
            .map_err(|_| "Hatch task reference image could not be staged".to_string())?
            .to_string_lossy()
            .replace('\\', "/"),
        "sha256": sha256,
        "size_bytes": metadata.len(),
    }))
}

fn resolve_hatch_reference_source(source_path: &Path) -> Result<PathBuf, String> {
    if !source_path.is_absolute() {
        return Err("Hatch task reference image must be absolute".to_string());
    }
    let metadata = source_path
        .symlink_metadata()
        .map_err(|_| "Hatch task reference image was not found".to_string())?;
    if metadata.file_type().is_symlink() {
        return Err("Hatch task reference image must not be a symlink".to_string());
    }
    if !metadata.is_file() {
        return Err("Hatch task reference path must be a file".to_string());
    }

    source_path
        .canonicalize()
        .map_err(|_| "Hatch task reference image could not be resolved".to_string())
}

fn sha256_file_hex(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path)
        .map_err(|_| "Hatch task reference image could not be read".to_string())?;
    let mut digest = Sha256::new();
    let mut buffer = [0_u8; 1024 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|_| "Hatch task reference image could not be read".to_string())?;
        if read == 0 {
            break;
        }
        digest.update(&buffer[..read]);
    }

    Ok(format!("{:x}", digest.finalize()))
}

fn write_hatch_run_json(path: &Path, value: &Value) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Hatch task file parent is invalid".to_string())?;
    fs::create_dir_all(parent).map_err(|_| "Hatch task file could not be written".to_string())?;
    let text = serde_json::to_string_pretty(value)
        .map_err(|_| "Hatch task JSON could not be serialized".to_string())?;
    fs::write(path, format!("{text}\n"))
        .map_err(|_| "Hatch task file could not be written".to_string())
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

fn load_task_snapshot_from_run(
    run_dir: &Path,
    package_output: Option<&Path>,
    cleanup_state: CleanupSnapshotState,
) -> Result<Value, String> {
    let run_dir = run_dir
        .canonicalize()
        .map_err(|_| "Hatch task run directory could not be resolved".to_string())?;
    let task_dir = run_dir
        .parent()
        .ok_or_else(|| "Hatch task directory could not be resolved".to_string())?;
    let package_available = package_output.is_some();
    let package_id = package_output.and_then(package_artifact_id);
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
    let pipeline_state = read_hatch_task_pipeline_state(task_dir)?;
    let task_progress = read_hatch_task_progress(task_dir)?;
    let pipeline_status = pipeline_state
        .as_ref()
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str);
    let status_override =
        if hatch_task_cancel_requested(task_dir)? || pipeline_status == Some("cancelled") {
            Some(("cancelled", "cleanup"))
        } else if pipeline_status == Some("running") {
            Some(("running", pipeline_phase_for_state(pipeline_state.as_ref())))
        } else if pipeline_status == Some("failed") {
            Some(("failed", pipeline_phase_for_state(pipeline_state.as_ref())))
        } else {
            None
        };
    let progress_override = if let Some(progress) = task_progress.as_ref() {
        Some(build_task_progress_marker_override(
            progress,
            jobs,
            coverage.as_ref(),
            summary.as_ref(),
        ))
    } else {
        pipeline_state
            .as_ref()
            .filter(|value| value.get("status").and_then(Value::as_str) == Some("running"))
            .map(|value| {
                build_task_progress_override(value, jobs, coverage.as_ref(), summary.as_ref())
            })
    };

    Ok(build_task_snapshot_with_status_override(
        &request,
        jobs,
        coverage.as_ref(),
        summary.as_ref(),
        package_available,
        package_has_preview,
        package_id.as_deref(),
        cleanup_state,
        status_override,
        progress_override,
    ))
}

fn reject_symlink_path(path: &Path, message: &str) -> Result<(), String> {
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(message.to_string());
    }

    Ok(())
}

fn safe_hatch_task_segment(value: &str) -> String {
    value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_') {
                character
            } else {
                '-'
            }
        })
        .collect()
}

fn is_safe_hatch_slot_id(slot_id: &str) -> bool {
    !slot_id.is_empty()
        && slot_id.len() <= 96
        && slot_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
}

fn contains_sensitive_hatch_task_text(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    lower.contains("api key")
        || lower.contains("authorization")
        || lower.contains("bearer ")
        || lower.contains("sk-")
        || lower.contains("file://")
        || lower.contains("blob:")
        || lower.contains("http://")
        || lower.contains("https://")
        || value.contains("/Users/")
        || value.contains("/home/")
        || value.contains("/var/folders/")
        || value.contains(":\\")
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

fn hatch_task_cancel_requested(task_dir: &Path) -> Result<bool, String> {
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

fn write_hatch_task_cancel_marker(task_dir: &Path) -> Result<(), String> {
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

fn read_hatch_task_pipeline_state(task_dir: &Path) -> Result<Option<Value>, String> {
    read_hatch_task_marker_json(
        task_dir,
        HATCH_TASK_PIPELINE_STATE_FILE_NAME,
        "Hatch task pipeline state",
    )
}

fn read_hatch_task_progress(task_dir: &Path) -> Result<Option<Value>, String> {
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

fn write_hatch_task_pipeline_state(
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

fn pipeline_phase_for_state(state: Option<&Value>) -> &'static str {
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

fn build_task_progress_override(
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

fn build_task_progress_marker_override(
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

fn resolve_hatch_status_run_dir(
    app_handle: &tauri::AppHandle,
    run_dir: Option<&str>,
    task_id: Option<&str>,
) -> Result<PathBuf, String> {
    match (run_dir, task_id) {
        (Some(run_dir), None) => resolve_hatch_run_dir(run_dir),
        (None, Some(task_id)) => resolve_hatch_run_dir_for_task_id(app_handle, task_id),
        (Some(_), Some(_)) => Err("Hatch task status accepts either runDir or taskId".to_string()),
        (None, None) => Err("Hatch task status requires runDir or taskId".to_string()),
    }
}

fn resolve_hatch_task_dir_for_task_id(
    app_handle: &tauri::AppHandle,
    task_id: &str,
) -> Result<PathBuf, String> {
    if !is_safe_hatch_task_id(task_id) {
        return Err("Invalid hatch task id".to_string());
    }

    let root = hatch_task_root(app_handle)?;
    let task_dir = root.join(task_id);
    let metadata = task_dir
        .symlink_metadata()
        .map_err(|_| "Hatch task directory was not found".to_string())?;
    if metadata.file_type().is_symlink() {
        return Err("Hatch task directory must not be a symlink".to_string());
    }
    if !metadata.is_dir() {
        return Err("Hatch task path must be a directory".to_string());
    }

    let canonical_root = root
        .canonicalize()
        .map_err(|_| "Hatch task root could not be resolved".to_string())?;
    let canonical_task_dir = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    if !canonical_task_dir.starts_with(&canonical_root) {
        return Err("Hatch task directory escaped the task root".to_string());
    }

    Ok(canonical_task_dir)
}

fn resolve_hatch_run_dir_for_task_id(
    app_handle: &tauri::AppHandle,
    task_id: &str,
) -> Result<PathBuf, String> {
    if !is_safe_hatch_task_id(task_id) {
        return Err("Invalid hatch task id".to_string());
    }

    let root = hatch_task_root(app_handle)?;
    let run_dir = root.join(task_id).join("run");
    resolve_hatch_run_dir(
        run_dir
            .to_str()
            .ok_or_else(|| "Invalid hatch task run directory".to_string())?,
    )
}

fn resolve_hatch_task_package_output(task_dir: &Path) -> Result<PathBuf, String> {
    let package_path = task_dir.join(HATCH_TASK_PACKAGE_FILE_NAME);
    let canonical_parent = task_dir
        .canonicalize()
        .map_err(|_| "Hatch task directory could not be resolved".to_string())?;
    if let Ok(metadata) = package_path.symlink_metadata() {
        if metadata.file_type().is_symlink() {
            return Err("Hatch task package output must not be a symlink".to_string());
        }
        if !metadata.is_file() {
            return Err("Hatch task package output must be a file".to_string());
        }
        let canonical_package = package_path
            .canonicalize()
            .map_err(|_| "Hatch task package output could not be resolved".to_string())?;
        if !canonical_package.starts_with(&canonical_parent) {
            return Err("Hatch task package output escaped the task directory".to_string());
        }
    }

    Ok(package_path)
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
    use std::cell::RefCell;
    use std::os::unix::process::ExitStatusExt;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);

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
                let raw_path = run_dir.join(format!("raw/{slot_id}.png"));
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

    #[test]
    fn hatch_task_create_prepares_queued_run_without_paths() {
        let root = create_test_root();
        let snapshot = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "single-image-suite",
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
        assert_eq!(snapshot["profileId"], DEFAULT_PROFILE_ID);
        assert_eq!(snapshot["petName"], "Hatch 小Z");
        assert!(snapshot["taskId"]
            .as_str()
            .expect("task id should be present")
            .starts_with("hatch-"));
        assert_eq!(snapshot["progress"]["requiredCovered"], 0);
        assert_eq!(snapshot["progress"]["requiredTotal"], 17);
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
        assert!(run_dir.join("prompts/idle.txt").exists());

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
    fn hatch_task_create_stages_reference_without_source_path() {
        let root = create_test_root();
        let source = root.join("source-ref.png");
        fs::write(&source, b"reference-bytes").expect("reference should be written");

        let snapshot = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
                "petName": "Hatch 小Z",
                "description": "source file:///Users/qzq/private/ref.png",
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

    #[test]
    fn hatch_task_execute_runs_generate_stage_without_paths() {
        let root = create_test_root();
        let created = create_hatch_task_in_root(
            &root,
            &json!({
                "profileId": "single-image-suite",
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
        assert_eq!(snapshot["progress"]["assetOk"], 18);
        assert!(task_dir.join("run/raw/idle.png").exists());
        assert_eq!(jobs["jobs"][0]["status"], "completed");
        assert_eq!(jobs["jobs"][0]["provider_job_id"], "job-idle");
        assert_eq!(jobs["jobs"][0]["provider_asset_id"], "asset-idle");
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
        assert_eq!(snapshot["progress"]["assetOk"], 18);
        assert!(task_dir.join("run/final/idle.webp").exists());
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
                "profileId": "single-image-suite",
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
    fn hatch_task_retry_repackage_only_clears_package_preview() {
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

        assert_eq!(snapshot["status"], "needs-review");
        assert_eq!(snapshot["artifact"]["available"], true);
        assert_eq!(snapshot["artifact"]["hasPreview"], false);
        assert!(run_dir.join("qa/run-summary.json").exists());
        assert!(!run_dir.join(PACKAGE_PREVIEW_RUN_PATH).exists());
        assert!(package_output.exists());

        let _ = fs::remove_dir_all(root);
    }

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
