use std::time::Instant;

use serde_json::json;

use crate::commands::diagnostics;

pub(super) fn record_hatch_task_command_diagnostic(
    command: &str,
    started_at: Instant,
    error: &str,
) {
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
