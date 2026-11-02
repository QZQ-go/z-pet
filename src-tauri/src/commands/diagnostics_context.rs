//! Process-wide runtime context shared by all diagnostics producers.
//!
//! The run id is the single authority for correlating ordinary diagnostic
//! events, chat JSONL directories, and (later) runtime lifecycle evidence.
//! It keeps the historical `run-<millis>-<pid>` shape so existing `run-*`
//! directories and the read-chat-diagnostics CLI stay compatible.

use serde::Serialize;
use std::sync::OnceLock;
use tauri::Manager;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeContextSnapshot {
    pub run_id: String,
    pub app_version: String,
    pub build_type: &'static str,
    pub platform: &'static str,
    pub arch: &'static str,
    pub pid: u32,
    pub started_at: String,
    pub process_role: &'static str,
}

pub(crate) struct RunIdentity {
    pub(crate) run_id: String,
    pub(crate) started_at: String,
}

static RUN_IDENTITY: OnceLock<RunIdentity> = OnceLock::new();

/// Call as early as possible (process start) so `started_at` approximates the
/// real process start; also safe to call later or never — the id is then
/// created lazily on first use with the same shape.
pub(crate) fn ensure_run_identity() -> &'static RunIdentity {
    RUN_IDENTITY.get_or_init(|| {
        let now = chrono::Utc::now();
        RunIdentity {
            run_id: format!("run-{}-{}", now.timestamp_millis(), std::process::id()),
            started_at: now.to_rfc3339(),
        }
    })
}

pub(crate) fn run_id() -> &'static str {
    &ensure_run_identity().run_id
}

/// Full snapshot assembled from the process identity plus package metadata.
/// The host owns these fields; renderer-supplied copies are never trusted.
pub(crate) fn current_snapshot(app_handle: &tauri::AppHandle) -> RuntimeContextSnapshot {
    let identity = ensure_run_identity();
    let app_version = app_handle
        .package_info()
        .version
        .to_string();

    RuntimeContextSnapshot {
        run_id: identity.run_id.clone(),
        app_version,
        build_type: if cfg!(debug_assertions) {
            "debug"
        } else {
            "release"
        },
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        pid: std::process::id(),
        started_at: identity.started_at.clone(),
        process_role: "main",
    }
}

#[tauri::command]
pub(crate) fn diagnostics_get_runtime_context(
    app_handle: tauri::AppHandle,
) -> RuntimeContextSnapshot {
    current_snapshot(&app_handle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn run_id_keeps_historical_shape_and_is_stable() {
        let first = run_id().to_string();
        assert!(first.starts_with("run-"), "unexpected run id {first}");
        assert!(first.ends_with(&format!("-{}", std::process::id())));
        assert_eq!(run_id(), first.as_str());
    }

    #[test]
    fn run_id_shape_stays_cli_compatible() {
        let id = run_id();
        let mut parts = id.strip_prefix("run-").expect("run- prefix").split('-');
        let millis = parts.next().expect("millis segment");
        let pid = parts.next().expect("pid segment");
        assert!(millis.parse::<i64>().is_ok(), "millis not numeric: {millis}");
        assert_eq!(pid, std::process::id().to_string());
        assert!(parts.next().is_none(), "unexpected extra segments in {id}");
    }
}
