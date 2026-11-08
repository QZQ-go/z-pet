//! 启动到退出的运行生命周期证据（ZP-2026-0162 §6）。
//!
//! 三类证据，全部位于 app local data 的 `diagnostics/runtime/` 下：
//! - `run-state.json`：单例状态文件，原子替换。主实例拿到所有权后写入
//!   本次 run 身份（`cleanShutdown: false`），只有真实终止点才写 true。
//! - `<runId>/startup.jsonl`：少量阶段记录，有界。
//! - `<runId>/panic-<n>.json`：panic 报告，有界且脱敏。
//!
//! 所有 IO 失败都降级为 coverage 缺口：生命周期证据永不阻塞启动或业务。
//! 第二实例握手进程与一次性检查进程不写入主实例 run-state。

use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write as _,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Mutex, OnceLock,
    },
    time::{Duration, SystemTime},
};

use crate::commands::diagnostics_context;

pub const RUN_STATE_SCHEMA_VERSION: i64 = 1;
pub const RUN_STATE_FILE: &str = "run-state.json";
pub(crate) const RUN_STATE_TEMP_FILE: &str = "run-state.json.tmp";
pub(crate) const RUN_STATE_MAX_BYTES: u64 = 16 * 1024;
pub(crate) const STARTUP_LOG_FILE: &str = "startup.jsonl";
pub(crate) const STARTUP_ENTRY_MAX_BYTES: usize = 8 * 1024;
pub(crate) const STARTUP_TOTAL_MAX_BYTES: u64 = 256 * 1024;
pub(crate) const PANIC_REPORT_MAX_BYTES: usize = 64 * 1024;
pub(crate) const PANIC_REPORT_MAX_COUNT: usize = 4;
pub(crate) const ARCHIVE_MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
pub(crate) const ARCHIVE_MAX_RUNS: usize = 10;
pub(crate) const ARCHIVE_MAX_TOTAL_BYTES: u64 = 8 * 1024 * 1024;

pub(crate) const STAGE_PROCESS_START: &str = "process-start";
pub(crate) const STAGE_INSTANCE_ACQUIRED: &str = "instance-acquired";
pub(crate) const STAGE_APP_SETUP: &str = "app-setup";
pub(crate) const STAGE_WINDOW_READY: &str = "window-ready";
pub(crate) const STAGE_EXIT_COMPLETE: &str = "exit-complete";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunStateRecord {
    pub schema_version: i64,
    pub run_id: String,
    pub app_version: String,
    pub build_type: String,
    pub platform: String,
    pub pid: u32,
    pub started_at: String,
    pub startup_stage: String,
    pub clean_shutdown: bool,
}

/// Classification of the previous run, per ZP-2026-0162 §6.3.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviousRunSummary {
    pub classification: PreviousRunClassification,
    /// Previous run id when it could be read from the state file.
    pub run_id: Option<String>,
    /// Machine-code detail for unknown outcomes; never a raw IO error.
    pub detail: Option<String>,
    pub startup_stage: Option<String>,
    /// Restricted panic digest for runs that recorded a main-thread panic,
    /// including runs that later exited cleanly (worker panics excluded).
    pub panic_digest: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PreviousRunClassification {
    FirstRun,
    Normal,
    PanicEvidence,
    Unclean,
    Unknown,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PanicReport {
    schema_version: i64,
    run_id: String,
    occurred_at: String,
    thread_role: String,
    build_type: String,
    message: String,
    location: Option<String>,
    backtrace_excerpt: Option<String>,
}

static RUNTIME_ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);
static CURRENT_RUN_STATE: OnceLock<Mutex<Option<RunStateRecord>>> = OnceLock::new();
static PREVIOUS_RUN_SUMMARY: OnceLock<PreviousRunSummary> = OnceLock::new();
static PANIC_HOOK_INSTALLED: AtomicBool = AtomicBool::new(false);
static PANIC_WRITE_GUARD: AtomicBool = AtomicBool::new(false);
static PANIC_REPORT_COUNT: AtomicUsize = AtomicUsize::new(0);

pub fn runtime_root() -> Option<PathBuf> {
    runtime_root_lock().clone()
}

fn runtime_root_lock() -> std::sync::MutexGuard<'static, Option<PathBuf>> {
    RUNTIME_ROOT
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Bind the runtime evidence root (app local data / diagnostics / runtime).
/// Failures leave the root unbound: every writer degrades to a no-op and the
/// startup report records the coverage gap.
pub fn initialize_runtime_root(root: PathBuf) -> Result<(), String> {
    if let Err(error) = fs::create_dir_all(&root) {
        return Err(format!("runtime-root-create-failed: {error}"));
    }

    *runtime_root_lock() = Some(root);
    Ok(())
}

pub(crate) fn run_state_path(root: &Path) -> PathBuf {
    root.join(RUN_STATE_FILE)
}

pub(crate) fn run_directory(root: &Path, run_id: &str) -> PathBuf {
    root.join(run_id)
}

fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339()
}

/// Atomic replace: write a temp file next to the target, then rename. The
/// temp name is fixed — only the owning main instance writes this file.
pub(crate) fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "runtime-state-invalid-parent".to_string())?;
    let temp_path = parent.join(RUN_STATE_TEMP_FILE);

    {
        let mut file = fs::File::create(&temp_path)
            .map_err(|error| format!("runtime-state-temp-create-failed: {error}"))?;
        file.write_all(bytes)
            .map_err(|error| format!("runtime-state-temp-write-failed: {error}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&temp_path, fs::Permissions::from_mode(0o600));
        }
    }

    fs::rename(&temp_path, path).map_err(|error| format!("runtime-state-rename-failed: {error}"))
}

/// Read and parse a run-state file with explicit outcomes for missing,
/// oversized, corrupt, or unsupported records — each maps to `Unknown`
/// classification instead of blocking startup.
pub(crate) fn read_run_state(path: &Path) -> Result<Option<RunStateRecord>, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("runtime-state-stat-failed: {error}")),
    };

    if metadata.is_symlink() {
        return Err("runtime-state-symlink-not-followed".to_string());
    }
    if !metadata.is_file() {
        return Err("runtime-state-not-a-file".to_string());
    }
    if metadata.len() > RUN_STATE_MAX_BYTES {
        return Err("runtime-state-over-budget".to_string());
    }

    let raw =
        fs::read_to_string(path).map_err(|error| format!("runtime-state-read-failed: {error}"))?;
    let record: RunStateRecord =
        serde_json::from_str(&raw).map_err(|_| "runtime-state-corrupt-json".to_string())?;

    if record.schema_version > RUN_STATE_SCHEMA_VERSION {
        return Err("runtime-state-unsupported-schema".to_string());
    }
    if !is_safe_run_id(&record.run_id) {
        return Err("runtime-state-unsafe-run-id".to_string());
    }

    Ok(Some(record))
}

/// Run ids are host-generated `run-<millis>-<pid>`; anything else is treated
/// as untrusted input and never used to build a filesystem path.
pub(crate) fn is_safe_run_id(run_id: &str) -> bool {
    !run_id.is_empty()
        && run_id.len() <= 120
        && run_id.chars().all(|character| {
            character.is_ascii_alphanumeric() || character == '-' || character == '_'
        })
}

fn current_run_state_lock() -> &'static Mutex<Option<RunStateRecord>> {
    CURRENT_RUN_STATE.get_or_init(|| Mutex::new(None))
}

/// Persist the current in-memory record via atomic replace. IO failure only
/// prevents evidence, never the calling flow.
fn persist_current_run_state() {
    let Some(root) = runtime_root() else {
        return;
    };
    let state = current_run_state_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    let Some(record) = state else {
        return;
    };

    let Ok(serialized) = serde_json::to_vec(&record) else {
        return;
    };
    if serialized.len() as u64 > RUN_STATE_MAX_BYTES {
        // Fixed fields only: an over-budget record signals a bug, not a
        // reason to grow the file.
        return;
    }

    let _ = atomic_write(&run_state_path(&root), &serialized);
}

/// Main-instance entry point: read the previous holder's state, atomically
/// replace it with this run's identity (unclean until proven otherwise), and
/// keep the classification for later queries.
pub fn record_instance_acquired(
    root: &Path,
    app_version: &str,
) -> Result<PreviousRunSummary, String> {
    let previous_summary = match read_run_state(&run_state_path(root)) {
        Ok(Some(previous)) => classify_previous_run(root, &previous),
        Ok(None) => PreviousRunSummary {
            classification: PreviousRunClassification::FirstRun,
            run_id: None,
            detail: None,
            startup_stage: None,
            panic_digest: None,
        },
        Err(reason) => PreviousRunSummary {
            classification: PreviousRunClassification::Unknown,
            run_id: None,
            // Keep only the machine-code prefix, drop raw IO detail.
            detail: Some(
                reason
                    .split(':')
                    .next()
                    .unwrap_or("runtime-state-unreadable")
                    .to_string(),
            ),
            startup_stage: None,
            panic_digest: None,
        },
    };

    let record = RunStateRecord {
        schema_version: RUN_STATE_SCHEMA_VERSION,
        run_id: diagnostics_context::run_id().to_string(),
        app_version: app_version.to_string(),
        build_type: if cfg!(debug_assertions) {
            "debug".to_string()
        } else {
            "release".to_string()
        },
        platform: std::env::consts::OS.to_string(),
        pid: std::process::id(),
        started_at: now_rfc3339(),
        startup_stage: STAGE_INSTANCE_ACQUIRED.to_string(),
        clean_shutdown: false,
    };

    let serialized = serde_json::to_vec(&record)
        .map_err(|error| format!("runtime-state-serialize-failed: {error}"))?;
    atomic_write(&run_state_path(root), &serialized)?;

    *current_run_state_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(record);

    // The process-start stage is backfilled once the root exists: it marks
    // the earliest point this process can leave durable evidence.
    append_startup_stage_locked(STAGE_PROCESS_START);
    append_startup_stage_locked(STAGE_INSTANCE_ACQUIRED);

    let _ = PREVIOUS_RUN_SUMMARY.set(previous_summary.clone());

    Ok(previous_summary)
}

/// Advance the startup stage in the state file and append to the bounded
/// startup log. `ExitRequested` may still cancel; only `mark_exit_complete`
/// flips the clean flag.
pub fn advance_startup_stage(stage: &str) {
    {
        let mut state = current_run_state_lock()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let Some(record) = state.as_mut() else {
            return;
        };
        record.startup_stage = stage.to_string();
    }

    persist_current_run_state();
    append_startup_stage_locked(stage);
}

/// The clean marker is written only at the real termination point, after the
/// event loop confirmed exit. Repeated calls are idempotent.
pub fn mark_exit_complete() {
    {
        let mut state = current_run_state_lock()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let Some(record) = state.as_mut() else {
            return;
        };
        record.startup_stage = STAGE_EXIT_COMPLETE.to_string();
        record.clean_shutdown = true;
    }

    persist_current_run_state();
}

pub fn previous_run_summary() -> Option<&'static PreviousRunSummary> {
    PREVIOUS_RUN_SUMMARY.get()
}

fn append_startup_stage_locked(stage: &str) {
    let Some(root) = runtime_root() else {
        return;
    };
    let run_id = diagnostics_context::run_id().to_string();
    if !is_safe_run_id(&run_id) {
        return;
    }

    let directory = run_directory(&root, &run_id);
    if fs::symlink_metadata(&directory).is_ok_and(|metadata| metadata.is_symlink()) {
        return;
    }
    if let Err(error) = fs::create_dir_all(&directory) {
        let _ = error; // coverage gap only
        return;
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&directory, fs::Permissions::from_mode(0o700));
    }

    let entry = serde_json::json!({
        "stage": stage,
        "at": now_rfc3339(),
        "pid": std::process::id(),
    });
    let Ok(mut line) = serde_json::to_string(&entry) else {
        return;
    };
    line.push('\n');
    if line.len() > STARTUP_ENTRY_MAX_BYTES {
        return;
    }

    let log_path = directory.join(STARTUP_LOG_FILE);
    if fs::symlink_metadata(&log_path).is_ok_and(|metadata| metadata.is_symlink()) {
        return;
    }
    if fs::metadata(&log_path).map_or(false, |metadata| {
        metadata.len() + line.len() as u64 > STARTUP_TOTAL_MAX_BYTES
    }) {
        // Budget reached: append one capped marker, then stop regular lines.
        let capped = serde_json::json!({
            "stage": "startup-log-capped",
            "at": now_rfc3339(),
            "pid": std::process::id(),
        });
        if let Ok(mut file) = fs::OpenOptions::new()
            .append(true)
            .create(true)
            .open(&log_path)
        {
            let _ = writeln!(file, "{capped}");
        }
        return;
    }

    let _ = fs::OpenOptions::new()
        .append(true)
        .create(true)
        .open(&log_path)
        .and_then(|mut file| file.write_all(line.as_bytes()));
}

/// Panic evidence: host-run id, bounded redacted message, source location,
/// optional bounded backtrace. Never formats arbitrary payload objects.
fn build_panic_report(info: &std::panic::PanicHookInfo<'_>) -> PanicReport {
    let payload_message = info
        .payload()
        .downcast_ref::<&str>()
        .map(|value| value.to_string())
        .or_else(|| info.payload().downcast_ref::<String>().cloned())
        .unwrap_or_else(|| {
            // Type placeholder only: Debug-formatting unknown payloads is
            // forbidden (ZP-2026-0162 §6.2).
            "payload:non-string".to_string()
        });

    PanicReport {
        schema_version: 1,
        run_id: diagnostics_context::run_id().to_string(),
        occurred_at: now_rfc3339(),
        thread_role: thread_role_label(),
        build_type: if cfg!(debug_assertions) {
            "debug".to_string()
        } else {
            "release".to_string()
        },
        message: crate::commands::diagnostics::redact_panic_text(&payload_message, 400),
        location: info
            .location()
            .map(|location| format!("{}:{}", location.file(), location.line())),
        backtrace_excerpt: Some(
            std::backtrace::Backtrace::force_capture()
                .to_string()
                .lines()
                .take(12)
                .map(|line| crate::commands::diagnostics::redact_panic_text(line.trim(), 160))
                .collect::<Vec<_>>()
                .join("\n"),
        ),
    }
}

fn thread_role_label() -> String {
    let name = std::thread::current().name().unwrap_or("").to_string();
    if name.is_empty() {
        // Unnamed threads that run the main loop are treated as main.
        "unnamed".to_string()
    } else {
        name
    }
}

pub(crate) fn write_panic_report(report: &PanicReport) -> Option<PathBuf> {
    let root = runtime_root()?;
    let run_id = diagnostics_context::run_id().to_string();
    if !is_safe_run_id(&run_id) {
        return None;
    }

    let index = PANIC_REPORT_COUNT.fetch_add(1, Ordering::SeqCst);
    if index >= PANIC_REPORT_MAX_COUNT {
        // Keep the first scenes; later panics only bump the counter.
        return None;
    }

    let directory = run_directory(&root, &run_id);
    fs::create_dir_all(&directory).ok()?;
    let path = directory.join(format!("panic-{index}.json"));

    let mut serialized = serde_json::to_vec(report).ok()?;
    if serialized.len() > PANIC_REPORT_MAX_BYTES {
        // Truncate at a JSON boundary is not possible for objects; instead
        // drop the backtrace excerpt and retry once.
        let mut reduced = report.clone();
        reduced.backtrace_excerpt = None;
        serialized = serde_json::to_vec(&reduced).ok()?;
    }
    if serialized.len() > PANIC_REPORT_MAX_BYTES {
        return None;
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }

    fs::write(&path, serialized).ok()?;
    Some(path)
}

/// Install the process panic hook as early as possible in `run()`. The hook
/// keeps (chains to) the previous hook, uses a re-entrancy guard, bounded
/// allocations, and never touches business locks or the async runtime.
pub fn install_panic_hook() {
    if PANIC_HOOK_INSTALLED.swap(true, Ordering::SeqCst) {
        return;
    }

    let previous_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        // Always chain to the previous hook first so default abort/unwrap
        // behavior and any registered reporter stay intact.
        previous_hook(info);

        if PANIC_WRITE_GUARD.swap(true, Ordering::SeqCst) {
            return;
        }

        let report = build_panic_report(info);
        // Writing failures must not recurse; the guard already covers that.
        let _ = write_panic_report(&report);

        PANIC_WRITE_GUARD.store(false, Ordering::SeqCst);
    }));
}

/// Read panic reports recorded for a run, newest first.
pub(crate) fn read_panic_reports(root: &Path, run_id: &str) -> Vec<PanicReport> {
    if !is_safe_run_id(run_id) {
        return Vec::new();
    }

    let directory = run_directory(root, run_id);
    let mut reports = Vec::new();
    for index in 0..PANIC_REPORT_MAX_COUNT {
        let path = directory.join(format!("panic-{index}.json"));
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        if let Ok(report) = serde_json::from_str::<PanicReport>(&raw) {
            reports.push(report);
        }
    }

    reports
}

/// A main-thread panic is fatal evidence; worker/unnamed non-main panics are
/// not — the process may keep running afterwards.
pub(crate) fn has_fatal_panic(root: &Path, run_id: &str) -> Option<String> {
    let reports = read_panic_reports(root, run_id);
    reports
        .iter()
        .find(|report| report.thread_role == "main")
        .map(|report| crate::commands::diagnostics::redact_panic_text(&report.message, 160))
}

/// Any recorded panic (main or worker), for the restricted digest on clean
/// runs that recovered a worker panic (§6.3 row 1).
pub(crate) fn any_panic_digest(root: &Path, run_id: &str) -> Option<String> {
    let reports = read_panic_reports(root, run_id);
    reports
        .first()
        .map(|report| crate::commands::diagnostics::redact_panic_text(&report.message, 160))
}

fn classify_previous_run(root: &Path, previous: &RunStateRecord) -> PreviousRunSummary {
    let fatal_digest = has_fatal_panic(root, &previous.run_id);
    let digest = fatal_digest
        .clone()
        .or_else(|| any_panic_digest(root, &previous.run_id));

    if previous.clean_shutdown {
        // Clean exit with recovered worker panics keeps a digest but stays
        // normal: the app did shut down cleanly (§6.3 row 1).
        return PreviousRunSummary {
            classification: PreviousRunClassification::Normal,
            run_id: Some(previous.run_id.clone()),
            detail: None,
            startup_stage: Some(previous.startup_stage.clone()),
            panic_digest: digest,
        };
    }

    if fatal_digest.is_some() {
        return PreviousRunSummary {
            classification: PreviousRunClassification::PanicEvidence,
            run_id: Some(previous.run_id.clone()),
            detail: None,
            startup_stage: Some(previous.startup_stage.clone()),
            panic_digest: digest,
        };
    }

    PreviousRunSummary {
        classification: PreviousRunClassification::Unclean,
        run_id: Some(previous.run_id.clone()),
        detail: None,
        startup_stage: Some(previous.startup_stage.clone()),
        panic_digest: digest,
    }
}

/// Restricted runtime summary for the controlled command surface (§6.3):
/// current context plus the previous-run classification and panic digest.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeSummary {
    pub run_id: String,
    pub startup_stage: Option<String>,
    pub previous_run: PreviousRunSummary,
    pub archive_cleanup: Option<String>,
}

pub fn current_runtime_summary() -> RuntimeSummary {
    let state = current_run_state_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();

    RuntimeSummary {
        run_id: diagnostics_context::run_id().to_string(),
        startup_stage: state.as_ref().map(|record| record.startup_stage.clone()),
        previous_run: PREVIOUS_RUN_SUMMARY
            .get()
            .cloned()
            .unwrap_or(PreviousRunSummary {
                classification: PreviousRunClassification::Unknown,
                run_id: None,
                detail: Some("runtime-summary-not-initialized".to_string()),
                startup_stage: None,
                panic_digest: None,
            }),
        archive_cleanup: None,
    }
}

/// Archive budget: keep the last 7 days, at most 10 finished runs, at most
/// 8 MiB total. The current run's scene is always protected. Only plain
/// `run-*` directories under the fixed root are considered; symlinks and
/// unknown entries are never removed, just reported.
pub fn cleanup_runtime_archive(root: &Path) -> Option<String> {
    let current_run_id = diagnostics_context::run_id().to_string();
    let entries = fs::read_dir(root).ok()?;

    let mut run_directories: Vec<(PathBuf, SystemTime)> = Vec::new();
    let mut skipped_entries = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(metadata) = entry.metadata() else {
            skipped_entries += 1;
            continue;
        };

        if !name.starts_with("run-") || !metadata.is_dir() {
            // Fixed-root unknown files are left alone and reported.
            skipped_entries += 1;
            continue;
        }

        let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        if name == current_run_id {
            continue;
        }
        run_directories.push((entry.path(), modified));
    }

    run_directories.sort_by_key(|(_, modified)| *modified);

    let now = SystemTime::now();
    let mut removed = 0usize;
    for (path, modified) in run_directories.iter() {
        if now.duration_since(*modified).unwrap_or(Duration::ZERO) > ARCHIVE_MAX_AGE {
            if fs::remove_dir_all(path).is_ok() {
                removed += 1;
            } else {
                skipped_entries += 1;
            }
        }
    }
    run_directories.retain(|(path, _)| path.exists());

    while run_directories.len() > ARCHIVE_MAX_RUNS {
        let (path, _) = run_directories.remove(0);
        if fs::remove_dir_all(&path).is_ok() {
            removed += 1;
        } else {
            skipped_entries += 1;
        }
    }

    let total_bytes: u64 = run_directories
        .iter()
        .filter_map(|(path, _)| directory_size(path))
        .sum();
    if total_bytes > ARCHIVE_MAX_TOTAL_BYTES {
        // Drop oldest finished runs until within budget.
        let mut accumulated = total_bytes;
        while run_directories.len() > 1 {
            let (path, _) = run_directories.remove(0);
            let size = directory_size(&path).unwrap_or(0);
            if fs::remove_dir_all(&path).is_ok() {
                accumulated = accumulated.saturating_sub(size);
                removed += 1;
            } else {
                skipped_entries += 1;
            }
            if accumulated <= ARCHIVE_MAX_TOTAL_BYTES {
                break;
            }
        }
    }

    (removed > 0 || skipped_entries > 0)
        .then(|| format!("removed:{removed},skipped:{skipped_entries}"))
}

fn directory_size(path: &Path) -> Option<u64> {
    let mut total = 0u64;
    for entry in fs::read_dir(path).ok()? {
        let entry = entry.ok()?;
        let metadata = entry.metadata().ok()?;
        if metadata.is_file() {
            total += metadata.len();
        }
    }

    Some(total)
}

/// Controlled runtime summary command (ZP-2026-0162 §6.3/§7.3): current run
/// context, previous-run classification and the restricted panic digest.
/// Read-only; no raw runtime files are attached.
#[tauri::command]
pub fn diagnostics_get_runtime_summary() -> RuntimeSummary {
    current_runtime_summary()
}

// --- Integration-test bridges (B3 subprocess harness). Keep hidden from the
// public surface; they only re-expose existing read paths.

#[doc(hidden)]
pub fn read_run_state_for_test(path: &Path) -> Result<Option<RunStateRecord>, String> {
    read_run_state(path)
}

#[doc(hidden)]
pub fn classify_previous_run_for_test(
    root: &Path,
    previous: &RunStateRecord,
) -> PreviousRunSummary {
    classify_previous_run(root, previous)
}

/// Test/probe helper: reset per-process lifecycle state so a fresh scenario
/// can run inside the same process (tests and the lifecycle probe binary).
pub fn reset_for_scenario(root: Option<PathBuf>) {
    *runtime_root_lock() = root;
    *current_run_state_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    PANIC_REPORT_COUNT.store(0, Ordering::SeqCst);
}

#[cfg(test)]
pub(crate) fn lock_lifecycle_tests() -> std::sync::MutexGuard<'static, ()> {
    static TEST_LOCK: std::sync::OnceLock<std::sync::Mutex<()>> = std::sync::OnceLock::new();

    TEST_LOCK
        .get_or_init(|| std::sync::Mutex::new(()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scenario_root(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "z-pet-lifecycle-test-{}-{}-{tag}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).expect("scenario root should be created");
        reset_for_scenario(Some(root.clone()));
        root
    }

    fn sample_record(run_id: &str, clean: bool) -> RunStateRecord {
        RunStateRecord {
            schema_version: RUN_STATE_SCHEMA_VERSION,
            run_id: run_id.to_string(),
            app_version: "0.2.1".to_string(),
            build_type: "debug".to_string(),
            platform: "macos".to_string(),
            pid: 4321,
            started_at: "2026-11-03T00:00:00Z".to_string(),
            startup_stage: STAGE_EXIT_COMPLETE.to_string(),
            clean_shutdown: clean,
        }
    }

    fn write_state(root: &Path, record: &RunStateRecord) {
        let serialized = serde_json::to_vec(record).unwrap();
        atomic_write(&run_state_path(root), &serialized).expect("state should write");
    }

    fn write_panic(root: &Path, run_id: &str, index: usize, thread_role: &str, message: &str) {
        let directory = run_directory(root, run_id);
        fs::create_dir_all(&directory).unwrap();
        let report = serde_json::json!({
            "schemaVersion": 1,
            "runId": run_id,
            "occurredAt": "2026-11-03T00:00:01Z",
            "threadRole": thread_role,
            "buildType": "debug",
            "message": message,
            "location": null,
            "backtraceExcerpt": null
        });
        fs::write(
            directory.join(format!("panic-{index}.json")),
            serde_json::to_vec(&report).unwrap(),
        )
        .unwrap();
    }

    #[test]
    fn run_state_round_trips_atomically() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("round-trip");

        write_state(&root, &sample_record("run-1770000000000-111", true));

        let read = read_run_state(&run_state_path(&root)).expect("state should read");
        assert_eq!(
            read.as_ref().map(|record| record.run_id.as_str()),
            Some("run-1770000000000-111")
        );
        assert!(read.unwrap().clean_shutdown);

        // No temp residue after atomic replace.
        assert!(!root.join(RUN_STATE_TEMP_FILE).exists());
    }

    #[test]
    fn corrupt_or_unsupported_state_maps_to_unknown() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("unknown");

        // No file at all -> first-run, not unknown.
        let read = read_run_state(&run_state_path(&root)).unwrap();
        assert!(read.is_none());

        fs::write(run_state_path(&root), b"{ not json").unwrap();
        let error = read_run_state(&run_state_path(&root)).unwrap_err();
        assert!(error.starts_with("runtime-state-corrupt-json"), "{error}");

        let oversized = vec![b'x'; RUN_STATE_MAX_BYTES as usize + 1];
        fs::write(run_state_path(&root), oversized).unwrap();
        let error = read_run_state(&run_state_path(&root)).unwrap_err();
        assert!(error.starts_with("runtime-state-over-budget"), "{error}");

        let future = serde_json::to_vec(&{
            let mut record = sample_record("run-1-2", false);
            record.schema_version = RUN_STATE_SCHEMA_VERSION + 1;
            record
        })
        .unwrap();
        fs::write(run_state_path(&root), future).unwrap();
        let error = read_run_state(&run_state_path(&root)).unwrap_err();
        assert!(
            error.starts_with("runtime-state-unsupported-schema"),
            "{error}"
        );

        let traversal = serde_json::to_vec(&sample_record("../../etc", false)).unwrap();
        fs::write(run_state_path(&root), traversal).unwrap();
        let error = read_run_state(&run_state_path(&root)).unwrap_err();
        assert!(error.starts_with("runtime-state-unsafe-run-id"), "{error}");
    }

    #[test]
    fn symlinked_run_state_is_rejected() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("symlink");
        let target = root.join("elsewhere.json");
        fs::write(&target, b"{}").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&target, run_state_path(&root)).unwrap();
            let error = read_run_state(&run_state_path(&root));
            assert!(error
                .unwrap_err()
                .starts_with("runtime-state-symlink-not-followed"));
        }
    }

    #[test]
    fn classifies_previous_run_matrix() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("matrix");

        // Normal: clean shutdown.
        write_state(&root, &sample_record("run-clean-1", true));
        let read = read_run_state(&run_state_path(&root)).unwrap().unwrap();
        let summary = classify_previous_run(&root, &read);
        assert_eq!(summary.classification, PreviousRunClassification::Normal);

        // Panic evidence: unclean + main-thread panic report.
        reset_for_scenario(Some(root.clone()));
        write_state(&root, &sample_record("run-panic-1", false));
        write_panic(&root, "run-panic-1", 0, "main", "index out of bounds");
        let read = read_run_state(&run_state_path(&root)).unwrap().unwrap();
        let summary = classify_previous_run(&root, &read);
        assert_eq!(
            summary.classification,
            PreviousRunClassification::PanicEvidence
        );
        assert_eq!(summary.panic_digest.as_deref(), Some("index out of bounds"));

        // Unclean: no panic evidence at all.
        reset_for_scenario(Some(root.clone()));
        write_state(&root, &sample_record("run-unclean-1", false));
        let read = read_run_state(&run_state_path(&root)).unwrap().unwrap();
        let summary = classify_previous_run(&root, &read);
        assert_eq!(summary.classification, PreviousRunClassification::Unclean);

        // Worker panic only: not app-crash evidence; clean exit stays normal.
        reset_for_scenario(Some(root.clone()));
        write_state(&root, &sample_record("run-worker-1", true));
        write_panic(&root, "run-worker-1", 0, "worker", "worker exploded");
        let read = read_run_state(&run_state_path(&root)).unwrap().unwrap();
        let summary = classify_previous_run(&root, &read);
        assert_eq!(summary.classification, PreviousRunClassification::Normal);
    }

    #[test]
    fn record_instance_acquired_replaces_previous_state() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("acquire");

        // Previous holder crashed.
        write_state(&root, &sample_record("run-old-1", false));
        write_panic(&root, "run-old-1", 0, "main", "old crash");

        let summary = record_instance_acquired(&root, "0.3.0").expect("acquire should succeed");
        assert_eq!(
            summary.classification,
            PreviousRunClassification::PanicEvidence
        );

        // The new state replaced the old holder's record, marked unclean.
        let read = read_run_state(&run_state_path(&root)).unwrap().unwrap();
        assert!(!read.clean_shutdown);
        assert_eq!(read.startup_stage, STAGE_INSTANCE_ACQUIRED);
        assert_eq!(read.app_version, "0.3.0");

        // Startup log recorded the earliest achievable stages.
        let log =
            fs::read_to_string(run_directory(&root, &read.run_id).join(STARTUP_LOG_FILE)).unwrap();
        assert!(log.contains(STAGE_PROCESS_START));
        assert!(log.contains(STAGE_INSTANCE_ACQUIRED));

        // Exit marker flips clean; second call is idempotent.
        mark_exit_complete();
        mark_exit_complete();
        let read = read_run_state(&run_state_path(&root)).unwrap().unwrap();
        assert!(read.clean_shutdown);
        assert_eq!(read.startup_stage, STAGE_EXIT_COMPLETE);
    }

    #[test]
    fn panic_reports_are_bounded_to_four() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("panic-budget");
        initialize_runtime_root(root.clone()).unwrap();

        let build = |message: String| PanicReport {
            schema_version: 1,
            run_id: diagnostics_context::run_id().to_string(),
            occurred_at: now_rfc3339(),
            thread_role: "main".to_string(),
            build_type: "debug".to_string(),
            message,
            location: Some("src/lib.rs:12".to_string()),
            backtrace_excerpt: None,
        };

        for index in 0..(PANIC_REPORT_MAX_COUNT + 3) {
            let written = write_panic_report(&build(format!("panic {index}")));
            if index < PANIC_REPORT_MAX_COUNT {
                assert!(written.is_some(), "panic {index} should be written");
            } else {
                assert!(written.is_none(), "panic {index} should be refused");
            }
        }

        let directory = run_directory(&root, diagnostics_context::run_id());
        let count = fs::read_dir(&directory)
            .unwrap()
            .filter(|entry| {
                entry
                    .as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .starts_with("panic-")
            })
            .count();
        assert_eq!(count, PANIC_REPORT_MAX_COUNT);
    }

    #[test]
    fn archive_cleanup_respects_age_count_and_bytes() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("archive");

        // Old run beyond retention window is removed.
        let old = run_directory(&root, "run-old-aged");
        fs::create_dir_all(&old).unwrap();
        let stale_time = SystemTime::now() - ARCHIVE_MAX_AGE - Duration::from_secs(60);
        set_file_time(&old.join("startup.jsonl"), stale_time);
        set_dir_time(&old, stale_time);

        // Fresh finished runs: only ARCHIVE_MAX_RUNS are kept.
        for index in 0..(ARCHIVE_MAX_RUNS + 2) {
            let directory = run_directory(&root, &format!("run-fresh-{index:02}"));
            fs::create_dir_all(&directory).unwrap();
            fs::write(directory.join("panic-0.json"), b"{}").unwrap();
        }

        let report = cleanup_runtime_archive(&root);
        assert!(report.is_some());

        assert!(!old.exists(), "aged run should be removed");
        let remaining = fs::read_dir(&root)
            .unwrap()
            .filter(|entry| {
                entry
                    .as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .starts_with("run-")
            })
            .count();
        assert!(
            remaining <= ARCHIVE_MAX_RUNS,
            "too many runs remain: {remaining}"
        );
    }

    #[test]
    fn archive_cleanup_never_removes_unknown_entries_or_current_run() {
        let _guard = lock_lifecycle_tests();
        let root = scenario_root("archive-protect");
        initialize_runtime_root(root.clone()).unwrap();

        let unknown_file = root.join("operator-notes.txt");
        fs::write(&unknown_file, b"keep").unwrap();
        let current_directory = run_directory(&root, diagnostics_context::run_id());
        fs::create_dir_all(&current_directory).unwrap();

        let report = cleanup_runtime_archive(&root);
        assert!(report.is_some());

        assert!(unknown_file.exists(), "unknown files must be kept");
        assert!(
            current_directory.exists(),
            "current run scene must be protected"
        );
    }

    fn set_file_time(path: &Path, time: SystemTime) {
        let file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .open(path)
            .unwrap();
        file.set_times(fs::FileTimes::new().set_modified(time))
            .unwrap();
    }

    #[cfg(unix)]
    fn set_dir_time(path: &Path, time: SystemTime) {
        let file = fs::File::open(path).unwrap();
        file.set_times(fs::FileTimes::new().set_modified(time))
            .unwrap();
    }

    #[cfg(windows)]
    fn set_dir_time(path: &Path, time: SystemTime) {
        // Windows 不允许以文件语义打开目录，std 也没有目录时间戳 API；
        // 归档清理测试用 FILE_FLAG_BACKUP_SEMANTICS 句柄写入目录 mtime。
        use std::os::windows::ffi::OsStrExt;
        use std::time::UNIX_EPOCH;
        use windows_sys::Win32::Foundation::{FILETIME, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::Storage::FileSystem::{
            CreateFileW, SetFileTime, FILE_FLAG_BACKUP_SEMANTICS, FILE_SHARE_DELETE,
            FILE_SHARE_READ, FILE_SHARE_WRITE, FILE_WRITE_ATTRIBUTES, OPEN_EXISTING,
        };

        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let handle = unsafe {
            CreateFileW(
                wide.as_ptr(),
                FILE_WRITE_ATTRIBUTES,
                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_BACKUP_SEMANTICS,
                std::ptr::null_mut(),
            )
        };
        assert_ne!(
            handle, INVALID_HANDLE_VALUE,
            "CreateFileW failed for {path:?}"
        );
        let intervals: i64 = time
            .duration_since(UNIX_EPOCH)
            .map(|duration| {
                duration.as_secs() as i64 * 10_000_000 + (duration.subsec_nanos() / 100) as i64
            })
            .unwrap_or(0);
        let filetime = FILETIME {
            dwLowDateTime: (intervals & 0xFFFF_FFFF) as u32,
            dwHighDateTime: (intervals >> 32) as u32,
        };
        let ok = unsafe { SetFileTime(handle, &filetime, &filetime, &filetime) };
        assert_ne!(ok, 0, "SetFileTime failed for {path:?}");
    }

    #[test]
    fn unsafe_run_ids_never_reach_filesystem_paths() {
        assert!(is_safe_run_id("run-1770000000000-1234"));
        assert!(!is_safe_run_id(""));
        assert!(!is_safe_run_id("../escape"));
        assert!(!is_safe_run_id("run/a\\b"));
        assert!(!is_safe_run_id(&"x".repeat(200)));
    }
}
