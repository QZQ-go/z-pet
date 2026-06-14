use std::{
    sync::{Mutex, OnceLock},
    time::Instant,
};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::diagnostics_database;

const DIAGNOSTIC_CAPACITY: usize = 200;
const PAYLOAD_OBJECT_FIELD_LIMIT: usize = 32;
const PAYLOAD_ARRAY_ITEM_LIMIT: usize = 16;
const PAYLOAD_DEPTH_LIMIT: usize = 4;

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
static DIAGNOSTICS_APP_HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();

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

pub(crate) fn initialize_native_diagnostics(app_handle: &tauri::AppHandle) -> Result<(), String> {
    let _ = DIAGNOSTICS_APP_HANDLE.set(app_handle.clone());
    diagnostics_database::initialize_database(app_handle).map(|_| ())
}

fn append_sanitized_native_diagnostic_event(event: LocalDiagnosticEvent) {
    if let Some(app_handle) = DIAGNOSTICS_APP_HANDLE.get() {
        if diagnostics_database::append_event(app_handle, &event).is_ok() {
            return;
        }
    }

    push_diagnostic_event(event);
}

pub(crate) fn diagnostics_list_recent_buffer_events(
    limit: Option<usize>,
) -> Vec<LocalDiagnosticEvent> {
    let Ok(events) = diagnostic_events().lock() else {
        return Vec::new();
    };
    let normalized_limit = limit.unwrap_or(100).min(DIAGNOSTIC_CAPACITY);
    let start = events.len().saturating_sub(normalized_limit);

    events[start..].to_vec()
}

pub(crate) fn diagnostics_clear_recent_buffer_events() {
    if let Ok(mut events) = diagnostic_events().lock() {
        events.clear();
    }
}

fn is_secret_like_key(key: &str) -> bool {
    let normalized = key
        .chars()
        .filter(|character| *character != '-' && *character != '_' && *character != ' ')
        .collect::<String>()
        .to_ascii_lowercase();

    normalized.contains("apikey")
        || normalized.contains("authorization")
        || normalized.contains("token")
        || normalized.contains("secret")
        || normalized.contains("credential")
        || normalized.contains("password")
}

fn contains_bearer_token(value: &str) -> bool {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .windows(2)
        .any(|pair| pair[0].eq_ignore_ascii_case("Bearer") && pair[1].len() >= 4)
}

fn contains_openai_like_key(value: &str) -> bool {
    value
        .split(|character: char| !character.is_ascii_alphanumeric() && character != '-')
        .any(|token| {
            token.strip_prefix("sk-").is_some_and(|secret| {
                secret.len() >= 8
                    && secret
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
            })
        })
}

fn contains_local_path(value: &str) -> bool {
    if value.contains("/Users/") || value.contains("/home/") {
        return true;
    }

    let bytes = value.as_bytes();
    bytes.windows(3).any(|window| {
        window[0].is_ascii_alphabetic()
            && window[1] == b':'
            && (window[2] == b'\\' || window[2] == b'/')
    })
}

fn sanitize_text(value: &str, max_len: usize) -> String {
    if contains_local_path(value) || contains_bearer_token(value) || contains_openai_like_key(value)
    {
        return "redacted".to_string();
    }

    if value.len() > max_len {
        format!("{}...", &value[..max_len.saturating_sub(3)])
    } else {
        value.to_string()
    }
}

fn sanitize_payload_value(key: Option<&str>, value: Value, depth: usize) -> Value {
    if key.is_some_and(is_secret_like_key) {
        return Value::String("[redacted]".to_string());
    }

    match value {
        Value::Null | Value::Bool(_) | Value::Number(_) => value,
        Value::String(text) => Value::String(sanitize_payload_text(&text)),
        Value::Array(items) => {
            if depth >= PAYLOAD_DEPTH_LIMIT {
                return Value::String("[truncated]".to_string());
            }

            Value::Array(
                items
                    .into_iter()
                    .take(PAYLOAD_ARRAY_ITEM_LIMIT)
                    .map(|item| sanitize_payload_value(None, item, depth + 1))
                    .collect(),
            )
        }
        Value::Object(object) => {
            if depth >= PAYLOAD_DEPTH_LIMIT {
                return Value::String("[truncated]".to_string());
            }

            Value::Object(sanitize_payload_object(object, depth + 1))
        }
    }
}

fn sanitize_payload_object(object: Map<String, Value>, depth: usize) -> Map<String, Value> {
    object
        .into_iter()
        .take(PAYLOAD_OBJECT_FIELD_LIMIT)
        .map(|(key, value)| {
            let sanitized_value = sanitize_payload_value(Some(&key), value, depth);
            (key, sanitized_value)
        })
        .collect()
}

fn sanitize_payload_text(value: &str) -> String {
    if contains_local_path(value) || contains_bearer_token(value) || contains_openai_like_key(value)
    {
        "[redacted]".to_string()
    } else {
        sanitize_text(value, 160)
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
    event.payload = event
        .payload
        .map(|payload| sanitize_payload_value(None, payload, 0));
    event
}

pub(crate) fn append_native_diagnostic_event(category: &str, severity: &str, message: &str) {
    append_native_diagnostic_event_with_payload(category, severity, message, None, None);
}

pub(crate) fn append_native_diagnostic_event_with_payload(
    category: &str,
    severity: &str,
    message: &str,
    reason: Option<&str>,
    payload: Option<Value>,
) {
    let event = LocalDiagnosticEvent {
        id: format!(
            "native-{}",
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ),
        created_at: Utc::now().to_rfc3339(),
        source: "tauri".to_string(),
        surface: "unknown".to_string(),
        category: category.to_string(),
        severity: severity.to_string(),
        message: message.to_string(),
        reason: reason.map(str::to_string),
        stack: None,
        payload,
    };
    append_sanitized_native_diagnostic_event(sanitize_event(event));
}

pub(crate) fn append_native_command_failure_diagnostic(
    category: &str,
    message: &str,
    command: &str,
    started_at: Instant,
    reason: &str,
    error_kind: &str,
    extra_payload: Option<Value>,
) {
    let mut payload = Map::new();
    payload.insert("command".to_string(), Value::String(command.to_string()));
    payload.insert("result".to_string(), Value::String("error".to_string()));
    payload.insert(
        "durationMs".to_string(),
        Value::from(started_at.elapsed().as_millis().min(u128::from(u32::MAX)) as u64),
    );
    payload.insert(
        "errorKind".to_string(),
        Value::String(error_kind.to_string()),
    );

    if let Some(Value::Object(extra_payload)) = extra_payload {
        for (key, value) in extra_payload {
            payload.entry(key).or_insert(value);
        }
    }

    append_native_diagnostic_event_with_payload(
        category,
        "warn",
        message,
        Some(reason),
        Some(Value::Object(payload)),
    );
}

#[tauri::command]
pub(crate) fn diagnostics_append_event(app_handle: tauri::AppHandle, input: LocalDiagnosticEvent) {
    let event = sanitize_event(input);

    if diagnostics_database::append_event(&app_handle, &event).is_err() {
        push_diagnostic_event(event);
    }
}

#[tauri::command]
pub(crate) fn diagnostics_list_events(
    app_handle: tauri::AppHandle,
    limit: Option<usize>,
) -> Vec<LocalDiagnosticEvent> {
    if let Ok(events) = diagnostics_database::list_events(&app_handle, limit) {
        return events;
    }

    diagnostics_list_recent_buffer_events(limit)
}

#[tauri::command]
pub(crate) fn diagnostics_clear_events(app_handle: tauri::AppHandle) {
    let _ = diagnostics_database::clear_events(&app_handle);

    diagnostics_clear_recent_buffer_events();
}

#[tauri::command]
pub(crate) fn diagnostics_retention_status(
    app_handle: tauri::AppHandle,
) -> Result<diagnostics_database::DiagnosticsDatabaseRetentionStatus, String> {
    diagnostics_database::retention_status(&app_handle)
}

#[cfg(test)]
pub(crate) fn lock_diagnostic_tests() -> std::sync::MutexGuard<'static, ()> {
    static TEST_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

    TEST_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clear_diagnostics() {
        diagnostic_events().lock().expect("diagnostic lock").clear();
    }

    #[test]
    fn keeps_recent_native_diagnostics_bounded() {
        let _guard = lock_diagnostic_tests();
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

        let events = diagnostics_list_recent_buffer_events(Some(DIAGNOSTIC_CAPACITY));
        assert_eq!(events.len(), DIAGNOSTIC_CAPACITY);
        assert_eq!(
            events.first().map(|event| event.id.as_str()),
            Some("event-2")
        );
    }

    #[test]
    fn redacts_native_diagnostic_text() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        push_diagnostic_event(sanitize_event(LocalDiagnosticEvent {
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
        }));

        let event = diagnostics_list_recent_buffer_events(Some(1)).remove(0);
        assert_eq!(event.message, "redacted");
        assert_eq!(event.reason.as_deref(), Some("redacted"));
        assert_eq!(event.stack.as_deref(), Some("redacted"));
    }

    #[test]
    fn redacts_native_diagnostic_payload_key_values_and_paths() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        push_diagnostic_event(sanitize_event(LocalDiagnosticEvent {
            id: "payload-secret-event".to_string(),
            created_at: "2026-06-02T00:00:00Z".to_string(),
            source: "tauri".to_string(),
            surface: "unknown".to_string(),
            category: "test".to_string(),
            severity: "error".to_string(),
            message: "payload failure".to_string(),
            reason: Some("sk-testsecret123456".to_string()),
            stack: Some("at read_file C:\\Users\\qzq\\secret.txt\nat next frame".to_string()),
            payload: Some(serde_json::json!({
                "apiKey": "plain-value",
                "authorization": "Bearer native-secret",
                "modelId": "gpt-5.5",
                "path": "/home/qzq/private/file.webp",
                "windowsPath": "C:\\Users\\qzq\\secret.txt",
                "nested": {
                    "token": "nested-secret",
                    "reason": "contains sk-secretvalue123"
                },
                "count": 2,
                "ok": true
            })),
        }));

        let event = diagnostics_list_recent_buffer_events(Some(1)).remove(0);
        let serialized = serde_json::to_string(&event).expect("event should serialize");

        assert_eq!(event.reason.as_deref(), Some("redacted"));
        assert_eq!(event.stack.as_deref(), Some("redacted\nat next frame"));
        assert!(serialized.contains("\"apiKey\":\"[redacted]\""));
        assert!(serialized.contains("\"authorization\":\"[redacted]\""));
        assert!(serialized.contains("\"path\":\"[redacted]\""));
        assert!(serialized.contains("\"windowsPath\":\"[redacted]\""));
        assert!(serialized.contains("\"modelId\":\"gpt-5.5\""));
        assert!(serialized.contains("\"count\":2"));
        assert!(!serialized.contains("plain-value"));
        assert!(!serialized.contains("Bearer native-secret"));
        assert!(!serialized.contains("/home/qzq"));
        assert!(!serialized.contains("C:\\\\Users"));
        assert!(!serialized.contains("sk-secretvalue"));
        assert!(!serialized.contains("nested-secret"));
    }

    #[test]
    fn clears_native_diagnostic_events() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        append_native_diagnostic_event("test", "warn", "event");

        assert_eq!(diagnostics_list_recent_buffer_events(Some(10)).len(), 1);

        diagnostics_clear_recent_buffer_events();

        assert!(diagnostics_list_recent_buffer_events(Some(10)).is_empty());
    }

    #[test]
    fn native_append_keeps_ring_buffer_fallback_without_app_handle() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        append_native_diagnostic_event("fallback-test", "warn", "event");

        let event = diagnostics_list_recent_buffer_events(Some(1))
            .pop()
            .expect("fallback event should be buffered");
        assert_eq!(event.category, "fallback-test");
        assert_eq!(event.severity, "warn");
    }
}
