use std::{fs, path::Path, time::Instant};

use serde_json::Value;
use tauri::{Manager, WebviewWindow};

pub(crate) mod action_plan;
pub(crate) mod authoring_images;
mod cleanup;
mod constants;
mod diagnostics;
mod executor;
pub(crate) mod generation_plan;
mod grsai;
pub(crate) mod interaction;
mod markers;
mod package;
mod pipeline;
mod reference;
mod snapshot;
mod task_root;

use super::policy;
use cleanup::{
    cleanup_hatch_task_from_resolved_run, retry_hatch_task_from_resolved_run, RetryHatchTaskRequest,
};
use constants::*;
use diagnostics::record_hatch_task_command_diagnostic;
use executor::CommandHatchTaskExecutor;
use markers::{
    hatch_task_cancel_requested, read_hatch_task_pipeline_state, read_hatch_task_progress,
    write_hatch_task_cancel_marker,
};
use package::{open_hatch_task_package_from_resolved_task_dir, package_artifact_id};
use pipeline::{
    execute_hatch_task_from_resolved_task_dir, has_active_pipelines,
    start_hatch_task_pipeline_from_resolved_task_dir,
};

pub(crate) fn has_active_pipeline() -> bool {
    has_active_pipelines()
}
use reference::{read_hatch_create_request, write_prepared_hatch_run};
use snapshot::{
    build_task_progress_marker_override, build_task_progress_override,
    build_task_snapshot_with_status_override, pipeline_phase_for_state, CleanupSnapshotState,
};
use task_root::*;

#[tauri::command]
pub(crate) fn hatch_task_create(window: WebviewWindow, request: Value) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_create")?;
    let app_handle = window.app_handle().clone();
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
    window: WebviewWindow,
    run_dir: Option<String>,
    task_id: Option<String>,
    package_output: Option<String>,
) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_get_status")?;
    let app_handle = window.app_handle().clone();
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
        validate_hatch_package_output_for_run(&run_dir, package_output.as_deref())?;
        get_hatch_task_status_from_resolved_run(&run_dir, package_output.as_deref())
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_get_status", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_execute(
    window: WebviewWindow,
    task_id: String,
    stage: String,
) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_execute")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let task_dir = resolve_hatch_task_dir_for_task_id(&app_handle, &task_id)?;
        let ai_settings_path = app_handle
            .path()
            .app_data_dir()
            .map_err(|_| "AI provider settings could not be resolved".to_owned())?
            .join("ai-settings.json");
        let executor = CommandHatchTaskExecutor::from_environment(Some(ai_settings_path))?;
        execute_hatch_task_from_resolved_task_dir(&task_dir, &stage, &executor)
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_execute", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_start_pipeline(
    window: WebviewWindow,
    task_id: String,
) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_start_pipeline")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let task_dir = resolve_hatch_task_dir_for_task_id(&app_handle, &task_id)?;
        let ai_settings_path = app_handle
            .path()
            .app_data_dir()
            .map_err(|_| "AI provider settings could not be resolved".to_owned())?
            .join("ai-settings.json");
        start_hatch_task_pipeline_from_resolved_task_dir(
            &task_dir,
            &task_id,
            Some(ai_settings_path),
        )
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_start_pipeline", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_cleanup(
    window: WebviewWindow,
    run_dir: Option<String>,
    task_id: Option<String>,
    package_output: Option<String>,
) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_cleanup")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let run_dir =
            resolve_hatch_status_run_dir(&app_handle, run_dir.as_deref(), task_id.as_deref())?;
        validate_hatch_package_output_for_run(&run_dir, package_output.as_deref())?;
        cleanup_hatch_task_from_resolved_run(&run_dir, package_output.as_deref())
    })();

    if let Err(error) = &result {
        record_hatch_task_command_diagnostic("hatch_task_cleanup", started_at, error);
    }

    result
}

#[tauri::command]
pub(crate) fn hatch_task_retry(
    window: WebviewWindow,
    task_id: String,
    slot_id: Option<String>,
    retry_kind: Option<String>,
    package_output: Option<String>,
) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_retry")?;
    let app_handle = window.app_handle().clone();
    let started_at = Instant::now();
    let result: Result<Value, String> = (|| {
        let run_dir = resolve_hatch_run_dir_for_task_id(&app_handle, &task_id)?;
        validate_hatch_package_output_for_run(&run_dir, package_output.as_deref())?;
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
    window: WebviewWindow,
    task_id: String,
) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_open_package")?;
    let app_handle = window.app_handle().clone();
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
pub(crate) fn hatch_task_cancel(window: WebviewWindow, task_id: String) -> Result<Value, String> {
    policy::require_command_window(&window, "hatch_task_cancel")?;
    let app_handle = window.app_handle().clone();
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

pub(crate) fn create_hatch_task_in_root(root: &Path, request: &Value) -> Result<Value, String> {
    let create_request = read_hatch_create_request(request)?;
    fs::create_dir_all(root).map_err(|_| "Hatch task root could not be created".to_string())?;
    reject_symlink_path(root, "Hatch task root must not be a symlink")?;

    for attempt in 0..100 {
        let task_id = create_hatch_task_id(
            &create_request.pet_name,
            &create_request.description,
            &create_request.style,
            attempt,
        );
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

fn write_hatch_run_json(path: &Path, value: &Value) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Hatch task file parent is invalid".to_string())?;
    fs::create_dir_all(parent).map_err(|_| "Hatch task file could not be written".to_string())?;
    let text = serde_json::to_string_pretty(value)
        .map_err(|_| "Hatch task JSON could not be serialized".to_string())?;
    // Persist a full replacement before making it visible. In particular,
    // provider job IDs must survive interruption without turning a submitted
    // request into an apparently fresh pending job.
    reject_symlink_path(parent, "Hatch task parent must not be a symlink")?;
    reject_symlink_path(path, "Hatch task file must not be a symlink")?;
    static WRITE_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let sequence = WRITE_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let temporary = parent.join(format!(".hatch-json-{}-{sequence}.tmp", std::process::id()));
    use std::io::Write;
    let result = (|| {
        let mut file = fs::OpenOptions::new().create_new(true).write(true).open(&temporary)?;
        file.write_all(format!("{text}\n").as_bytes())?;
        file.sync_all()?;
        fs::rename(&temporary, path)
    })();
    if result.is_err() { let _ = fs::remove_file(&temporary); }
    result.map_err(|_| "Hatch task file could not be written".to_string())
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
    generation_plan::validate_run(&run_dir, &request)?;
    action_plan::validate_run_action_plan(&request)
        .map_err(|_| "Hatch task action plan is invalid".to_string())?;
    if let Some(profile) = request.get("pet").and_then(|pet| pet.get("interaction")) {
        interaction::validate_interaction_profile(profile)
            .map_err(|_| "Hatch task interaction profile is invalid".to_string())?;
        if let Some(plan) = request.get("actionPlan") {
            action_plan::validate_plan_interaction(profile, plan)
                .map_err(|_| "Hatch task interaction profile is invalid".to_string())?;
        }
    }
    let jobs_manifest = read_required_run_json(&run_dir, "jobs.json")?;
    let jobs = jobs_manifest
        .get("jobs")
        .and_then(Value::as_array)
        .ok_or_else(|| "Hatch task jobs manifest is invalid".to_string())?;
    let coverage = read_optional_run_json(&run_dir, "qa/slot-coverage.json")?;
    let summary = read_optional_run_json(&run_dir, "qa/run-summary.json")?;
    let interaction_report = read_optional_run_json(&run_dir, "qa/interaction-profile.json")?;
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

    let mut snapshot = build_task_snapshot_with_status_override(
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
    );
    if let Some(report) = interaction_report.as_ref() {
        if let Some(snapshot_object) = snapshot.as_object_mut() {
            snapshot_object.insert(
                "interaction".to_string(),
                interaction::interaction_report_snapshot(report),
            );
        }
    }
    Ok(snapshot)
}

fn read_required_run_json(run_dir: &Path, relative_path: &str) -> Result<Value, String> {
    let path = resolve_required_run_file(run_dir, relative_path)?;
    let text =
        fs::read_to_string(path).map_err(|_| "Hatch task file could not be read".to_string())?;
    serde_json::from_str(&text).map_err(|_| "Hatch task JSON is invalid".to_string())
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

// ---- Assistant app-tool bridge (ZP-2026-0081 Phase 4) ----
// Thin root-explicit wrappers so the app-tool broker can reuse the task
// facade without an AppHandle. The broker only ever sees opaque task ids
// and the low-sensitive snapshot projection.

pub(crate) fn hatch_task_root_for_app_data(app_data_root: &Path) -> std::path::PathBuf {
    app_data_root.join(HATCH_TASK_ROOT_DIRECTORY)
}

pub(crate) fn app_tool_hatch_status(task_root: &Path, task_id: &str) -> Result<Value, String> {
    let task_dir = task_root::resolve_hatch_task_dir_in_root(task_root, task_id)?;
    let mut snapshot = get_hatch_task_status_from_resolved_task_dir(&task_dir)?;
    let (images, truncated) = authoring_images::available(task_root, task_id).unwrap_or_default();
    snapshot["availableImages"] = serde_json::json!(images);
    snapshot["availableImagesTruncated"] = serde_json::json!(truncated);
    Ok(snapshot)
}

pub(crate) fn app_tool_hatch_start_pipeline(
    task_root: &Path,
    app_data_root: &Path,
    task_id: &str,
) -> Result<Value, String> {
    let task_dir = resolve_hatch_task_dir_in_root(task_root, task_id)?;
    start_hatch_task_pipeline_from_resolved_task_dir(
        &task_dir,
        task_id,
        Some(app_data_root.join("ai-settings.json")),
    )
}

pub(crate) fn app_tool_hatch_cancel(task_root: &Path, task_id: &str) -> Result<Value, String> {
    let task_dir = task_root::resolve_hatch_task_dir_in_root(task_root, task_id)?;
    cancel_hatch_task_from_resolved_task_dir(&task_dir)
}

/// Returns the task's finished `package.zpet` path after verifying it
/// exists as a regular file inside the task directory.
pub(crate) fn app_tool_hatch_package_path(
    task_root: &Path,
    task_id: &str,
) -> Result<std::path::PathBuf, String> {
    let task_dir = task_root::resolve_hatch_task_dir_in_root(task_root, task_id)?;
    let package = resolve_hatch_task_package_output(&task_dir)?;
    if !package.is_file() {
        return Err("Hatch package is not ready".to_string());
    }
    Ok(package)
}

// ---- Authoring readiness probe (ZP-2026-0158 A) ----
// Read-only location facts for the external hatch executor: verified file
// existence only. The CLI is never executed here — running `--version` of an
// arbitrary PATH program is not a side-effect-free read.

/// Readiness status of the hatch authoring component: `ready` when
/// `ZPET_HATCH_COMMAND` (or the default command name) resolves to an existing
/// file, `missing` when declared but absent, `unknown` without a PATH.
pub(crate) fn authoring_hatch_component_fact() -> &'static str {
    let env_command = std::env::var_os("ZPET_HATCH_COMMAND")
        .filter(|value| !value.to_string_lossy().trim().is_empty());
    hatch_component_fact_from(env_command.as_deref(), std::env::var_os("PATH").as_deref())
}

fn hatch_component_fact_from(
    env_command: Option<&std::ffi::OsStr>,
    path: Option<&std::ffi::OsStr>,
) -> &'static str {
    let Some(path) = path else {
        return "unknown";
    };
    let located = |command: &std::ffi::OsStr| -> bool {
        let command_path = Path::new(command);
        if command_path.is_absolute() || command_path.components().count() > 1 {
            command_path.is_file()
        } else {
            let name = command_path.to_string_lossy();
            std::env::split_paths(path).any(|directory| {
                directory.join(Path::new(command)).is_file()
                    || (cfg!(windows)
                        && directory.join(Path::new(&*format!("{name}.exe"))).is_file())
            })
        }
    };
    match env_command {
        Some(command) if located(command) => "ready",
        Some(_) => "missing",
        None if located(std::ffi::OsStr::new(DEFAULT_HATCH_EXECUTOR_COMMAND)) => "ready",
        None => "missing",
    }
}

#[cfg(test)]
mod tests;
