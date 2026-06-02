use std::sync::{Mutex, OnceLock};

use chrono::Utc;
use serde::{Deserialize, Serialize};

const DIAGNOSTIC_CAPACITY: usize = 200;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalDiagnosticEvent {
    pub id: String,
    pub created_at: String,
    pub source: String,
    pub surface: String,
    pub category: String,
    pub severity: String,
    pub message: String,
    pub reason: Option<String>,
    pub stack: Option<String>,
    pub payload: Option<serde_json::Value>,
}

type DiagnosticBuffer = Vec<LocalDiagnosticEvent>;

static DIAGNOSTIC_EVENTS: OnceLock<Mutex<DiagnosticBuffer>> = OnceLock::new();

fn diagnostic_events() -> &'static Mutex<DiagnosticBuffer> {
    DIAGNOSTIC_EVENTS.get_or_init(|| Mutex::new(Vec::new()))
}

fn push_diagnostic_event(event: LocalDiagnosticEvent) {
    let Ok(mut events) = diagnostic_events().lock() else {
        return;
    };

    events.push(event);
    if events.len() > DIAGNOSTIC_CAPACITY {
        let overflow = events.len() - DIAGNOSTIC_CAPACITY;
        events.drain(0..overflow);
    }
}

fn sanitize_text(value: &str, max_len: usize) -> String {
    if value.contains("/Users/") || value.contains("/home/") || value.contains("Bearer ") {
        return "redacted".to_string();
    }

    if value.len() > max_len {
        format!("{}...", &value[..max_len.saturating_sub(3)])
    } else {
        value.to_string()
    }
}

fn sanitize_event(mut event: LocalDiagnosticEvent) -> LocalDiagnosticEvent {
    event.category = sanitize_text(&event.category, 80);
    event.message = sanitize_text(&event.message, 200);
    event.reason = event.reason.map(|reason| sanitize_text(&reason, 200));
    event.stack = event.stack.map(|stack| {
        stack
            .lines()
            .take(8)
            .map(|line| sanitize_text(line.trim(), 180))
            .collect::<Vec<_>>()
            .join("\n")
    });
    event
}

pub(crate) fn append_native_diagnostic_event(category: &str, severity: &str, message: &str) {
    push_diagnostic_event(LocalDiagnosticEvent {
        id: format!("native-{}", Utc::now().timestamp_nanos_opt().unwrap_or_default()),
        created_at: Utc::now().to_rfc3339(),
        source: "tauri".to_string(),
        surface: "unknown".to_string(),
        category: category.to_string(),
        severity: severity.to_string(),
        message: sanitize_text(message, 200),
        reason: None,
        stack: None,
        payload: None,
    });
}

#[tauri::command]
pub(crate) fn diagnostics_append_event(input: LocalDiagnosticEvent) {
    push_diagnostic_event(sanitize_event(input));
}

#[tauri::command]
pub(crate) fn diagnostics_list_events(limit: Option<usize>) -> Vec<LocalDiagnosticEvent> {
    let Ok(events) = diagnostic_events().lock() else {
        return Vec::new();
    };
    let normalized_limit = limit.unwrap_or(100).min(DIAGNOSTIC_CAPACITY);
    let start = events.len().saturating_sub(normalized_limit);

    events[start..].to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, OnceLock};

    static TEST_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

    fn test_lock() -> &'static Mutex<()> {
        TEST_LOCK.get_or_init(|| Mutex::new(()))
    }

    fn clear_diagnostics() {
        diagnostic_events().lock().expect("diagnostic lock").clear();
    }

    #[test]
    fn keeps_recent_native_diagnostics_bounded() {
        let _guard = test_lock().lock().expect("test lock");
        clear_diagnostics();

        for index in 0..(DIAGNOSTIC_CAPACITY + 2) {
            push_diagnostic_event(LocalDiagnosticEvent {
                id: format!("event-{index}"),
                created_at: "2026-06-02T00:00:00Z".to_string(),
                source: "tauri".to_string(),
                surface: "unknown".to_string(),
                category: "test".to_string(),
                severity: "info".to_string(),
                message: format!("event {index}"),
                reason: None,
                stack: None,
                payload: None,
            });
        }

        let events = diagnostics_list_events(Some(DIAGNOSTIC_CAPACITY));
        assert_eq!(events.len(), DIAGNOSTIC_CAPACITY);
        assert_eq!(events.first().map(|event| event.id.as_str()), Some("event-2"));
    }

    #[test]
    fn redacts_native_diagnostic_text() {
        let _guard = test_lock().lock().expect("test lock");
        clear_diagnostics();

        diagnostics_append_event(LocalDiagnosticEvent {
            id: "secret-event".to_string(),
            created_at: "2026-06-02T00:00:00Z".to_string(),
            source: "tauri".to_string(),
            surface: "unknown".to_string(),
            category: "test".to_string(),
            severity: "error".to_string(),
            message: "failed at /Users/qzq/private".to_string(),
            reason: Some("Bearer token".to_string()),
            stack: Some("/Users/qzq/Project/z-pet/src-tauri/src/lib.rs".to_string()),
            payload: None,
        });

        let event = diagnostics_list_events(Some(1)).remove(0);
        assert_eq!(event.message, "redacted");
        assert_eq!(event.reason.as_deref(), Some("redacted"));
        assert_eq!(event.stack.as_deref(), Some("redacted"));
    }
}
