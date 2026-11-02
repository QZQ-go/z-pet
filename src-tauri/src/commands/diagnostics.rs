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
const EVENT_ID_MAX_BYTES: usize = 120;
const EVENT_TIMESTAMP_MAX_BYTES: usize = 64;
const EVENT_ENUM_MAX_BYTES: usize = 32;
const CATEGORY_MAX_BYTES: usize = 80;
const MESSAGE_MAX_BYTES: usize = 200;
const REASON_MAX_BYTES: usize = 200;
const STACK_MAX_LINES: usize = 8;
const STACK_LINE_MAX_BYTES: usize = 180;
const PAYLOAD_TEXT_MAX_BYTES: usize = 160;
const PAYLOAD_SERIALIZED_MAX_BYTES: usize = 8 * 1024;
const CODE_TEXT_MAX_BYTES: usize = 80;
const PAYLOAD_BUDGET_RETAINED_KEYS: [&str; 7] = [
    "command",
    "result",
    "durationMs",
    "errorKind",
    "traceId",
    "sessionId",
    "suiteId",
];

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
    // Schema v2 fields: optional so v1 events remain valid, and unknown
    // context stays `None` instead of being backfilled with current values.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schema_version: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cause_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_id: Option<String>,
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
    let persisted = DIAGNOSTICS_APP_HANDLE.get().is_some_and(|app_handle| {
        diagnostics_database::append_event(app_handle, &event)
            .map(|outcome| outcome.persisted)
            .unwrap_or(false)
    });

    if !persisted {
        push_diagnostic_event(event);
    }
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

fn truncate_utf8(value: &str, max_bytes: usize) -> &str {
    if value.len() <= max_bytes {
        return value;
    }

    let mut end = max_bytes;
    while end > 0 && !value.is_char_boundary(end) {
        end -= 1;
    }

    &value[..end]
}

fn truncate_utf8_owned(value: String, max_bytes: usize) -> String {
    if value.len() <= max_bytes {
        return value;
    }

    truncate_utf8(&value, max_bytes).to_string()
}

fn sanitize_text(value: &str, max_bytes: usize) -> String {
    if contains_local_path(value) || contains_bearer_token(value) || contains_openai_like_key(value)
    {
        return "redacted".to_string();
    }

    if value.len() > max_bytes {
        format!("{}...", truncate_utf8(value, max_bytes.saturating_sub(3)))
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
        sanitize_text(value, PAYLOAD_TEXT_MAX_BYTES)
    }
}

fn payload_serialized_len(payload: &Value) -> usize {
    serde_json::to_string(payload)
        .map(|json| json.len())
        .unwrap_or(usize::MAX)
}

fn enforce_payload_budget(payload: Value) -> Value {
    if payload_serialized_len(&payload) <= PAYLOAD_SERIALIZED_MAX_BYTES {
        return payload;
    }

    let mut degraded = Map::new();
    if let Some(object) = payload.as_object() {
        for key in PAYLOAD_BUDGET_RETAINED_KEYS {
            let Some(value) = object.get(key) else {
                continue;
            };
            if matches!(
                value,
                Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_)
            ) {
                degraded.insert((*key).to_string(), value.clone());
            }
        }
    }
    degraded.insert("payloadBudgetExceeded".to_string(), Value::Bool(true));

    let degraded_value = Value::Object(degraded);
    if payload_serialized_len(&degraded_value) <= PAYLOAD_SERIALIZED_MAX_BYTES {
        return degraded_value;
    }

    serde_json::json!({ "payloadBudgetExceeded": true })
}

const ALLOWED_SOURCES: [&str; 3] = ["renderer", "tauri", "unknown"];
const ALLOWED_SURFACES: [&str; 8] = [
    "main",
    "console",
    "chat",
    "gallery-preview",
    "lab",
    "playground",
    "quick-input",
    "unknown",
];
const ALLOWED_SEVERITIES: [&str; 3] = ["info", "warn", "error"];
const ALLOWED_RESULTS: [&str; 5] = ["started", "succeeded", "failed", "cancelled", "degraded"];

/// Enum contract enforcement: unknown values become explicit `unknown`
/// instead of truncated free text, so legacy or malformed callers stay
/// compatible without polluting aggregation keys. Optional enums drop
/// invalid values instead of fabricating an outcome.
fn normalize_enum<'a>(value: &'a str, allowed: &[&str]) -> &'a str {
    if allowed.contains(&value) {
        value
    } else {
        "unknown"
    }
}

fn normalize_optional_enum(value: Option<String>, allowed: &[&str]) -> Option<String> {
    value.filter(|text| allowed.contains(&text.as_str()))
}

fn sanitize_optional_text(value: Option<String>, max_bytes: usize) -> Option<String> {
    value.map(|text| sanitize_text(&text, max_bytes))
}

fn sanitize_duration_ms(value: Option<f64>) -> Option<f64> {
    value.filter(|duration| duration.is_finite() && *duration >= 0.0)
}

fn sanitize_event(mut event: LocalDiagnosticEvent) -> LocalDiagnosticEvent {
    event.id = truncate_utf8_owned(event.id, EVENT_ID_MAX_BYTES);
    event.created_at = truncate_utf8_owned(event.created_at, EVENT_TIMESTAMP_MAX_BYTES);
    event.source = normalize_enum(&event.source, &ALLOWED_SOURCES).to_string();
    event.surface = normalize_enum(&event.surface, &ALLOWED_SURFACES).to_string();
    event.severity = normalize_enum(&event.severity, &ALLOWED_SEVERITIES).to_string();
    event.category = sanitize_text(&event.category, CATEGORY_MAX_BYTES);
    event.message = sanitize_text(&event.message, MESSAGE_MAX_BYTES);
    event.reason = event
        .reason
        .map(|reason| sanitize_text(&reason, REASON_MAX_BYTES));
    event.stack = event.stack.map(|stack| {
        stack
            .lines()
            .take(STACK_MAX_LINES)
            .map(|line| sanitize_text(line.trim(), STACK_LINE_MAX_BYTES))
            .collect::<Vec<_>>()
            .join("\n")
    });
    event.payload = event
        .payload
        .map(|payload| enforce_payload_budget(sanitize_payload_value(None, payload, 0)));
    event.scope = sanitize_optional_text(event.scope, CODE_TEXT_MAX_BYTES);
    event.event_code = sanitize_optional_text(event.event_code, CODE_TEXT_MAX_BYTES);
    event.operation = sanitize_optional_text(event.operation, CODE_TEXT_MAX_BYTES);
    event.result = normalize_optional_enum(event.result, &ALLOWED_RESULTS);
    event.error_kind = sanitize_optional_text(event.error_kind, EVENT_ENUM_MAX_BYTES);
    event.cause_code = sanitize_optional_text(event.cause_code, CODE_TEXT_MAX_BYTES);
    event.run_id = sanitize_optional_text(event.run_id, EVENT_ID_MAX_BYTES);
    event.request_id = sanitize_optional_text(event.request_id, EVENT_ID_MAX_BYTES);
    event.duration_ms = sanitize_duration_ms(event.duration_ms);
    event
}

impl LocalDiagnosticEvent {
    /// Minimal v1-shaped event; schema v2 context fields stay `None` until
    /// producers opt in, so legacy records never gain fabricated context.
    pub(crate) fn base(
        id: String,
        created_at: String,
        source: &str,
        surface: &str,
        category: &str,
        severity: &str,
        message: &str,
    ) -> Self {
        Self {
            id,
            created_at,
            source: source.to_string(),
            surface: surface.to_string(),
            category: category.to_string(),
            severity: severity.to_string(),
            message: message.to_string(),
            reason: None,
            stack: None,
            payload: None,
            schema_version: None,
            scope: None,
            event_code: None,
            operation: None,
            result: None,
            duration_ms: None,
            error_kind: None,
            cause_code: None,
            run_id: None,
            request_id: None,
        }
    }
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
        reason: reason.map(str::to_string),
        payload,
        // Host-owned context: native producers always carry the process
        // run id and are tagged as schema v2 rows.
        schema_version: Some(2),
        run_id: Some(super::diagnostics_context::run_id().to_string()),
        ..LocalDiagnosticEvent::base(
            format!(
                "native-{}",
                Utc::now().timestamp_nanos_opt().unwrap_or_default()
            ),
            Utc::now().to_rfc3339(),
            "tauri",
            "unknown",
            category,
            severity,
            message,
        )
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
pub(crate) fn diagnostics_append_event(app_handle: tauri::AppHandle, mut input: LocalDiagnosticEvent) {
    // Host-owned fields are not trusted from the renderer: once the process
    // context exists, the verified run id overwrites whatever the caller
    // claimed, and the row becomes a schema v2 event.
    input.run_id = Some(super::diagnostics_context::run_id().to_string());
    input.schema_version = Some(2);
    let event = sanitize_event(input);

    // Only un-persisted events enter the fallback ring; a committed row with
    // failed maintenance must not be double-buffered.
    let persisted = diagnostics_database::append_event(&app_handle, &event)
        .map(|outcome| outcome.persisted)
        .unwrap_or(false);

    if !persisted {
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
pub(crate) fn diagnostics_clear_events(
    app_handle: tauri::AppHandle,
) -> diagnostics_database::ClearOutcome {
    // Storage unavailability becomes `cleared: false` with a machine-code
    // warning instead of a swallowed unit result. The in-process ring is a
    // separate sink and is cleared below regardless of the DB outcome.
    let outcome = diagnostics_database::clear_events(&app_handle).unwrap_or(
        diagnostics_database::ClearOutcome {
            cleared: false,
            maintenance_warning: Some("storage-unavailable".to_string()),
        },
    );

    diagnostics_clear_recent_buffer_events();

    outcome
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
            push_diagnostic_event(LocalDiagnosticEvent::base(
                format!("event-{index}"),
                "2026-06-02T00:00:00Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "info",
                &format!("event {index}"),
            ));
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
            reason: Some("Bearer token".to_string()),
            stack: Some("/Users/qzq/Project/z-pet/src-tauri/src/lib.rs".to_string()),
            ..LocalDiagnosticEvent::base(
                "secret-event".to_string(),
                "2026-06-02T00:00:00Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "error",
                "failed at /Users/qzq/private",
            )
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
            ..LocalDiagnosticEvent::base(
                "payload-secret-event".to_string(),
                "2026-06-02T00:00:00Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "error",
                "payload failure",
            )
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

    #[test]
    fn truncates_multibyte_diagnostics_text_on_char_boundaries() {
        let _guard = lock_diagnostic_tests();

        let cases = [
            "a".repeat(400),
            "诊断".repeat(200),
            "🎉".repeat(120),
            "👨‍👩‍👧".repeat(120),
            "e\u{0301}".repeat(200),
        ];

        for message in cases {
            let original_message = message.clone();
            let original_category = "分类边界".repeat(60);
            let event = sanitize_event(LocalDiagnosticEvent {
                reason: Some("原因🎉诊断".repeat(80)),
                stack: Some(vec!["栈帧👉组合e\u{0301}"; 20].join("\n")),
                ..LocalDiagnosticEvent::base(
                    "truncation-boundary".to_string(),
                    "2026-10-06T00:00:00Z".to_string(),
                    "renderer",
                    "unknown",
                    &original_category,
                    "error",
                    &message,
                )
            });

            assert!(
                event.category.len() <= CATEGORY_MAX_BYTES,
                "category over budget: {:?}",
                event.category
            );
            assert!(event.category.ends_with("..."));
            assert!(original_category.starts_with(&event.category[..event.category.len() - 3]));

            assert!(event.message.len() <= MESSAGE_MAX_BYTES);
            assert!(event.message.ends_with("..."));
            assert!(original_message.starts_with(&event.message[..event.message.len() - 3]));

            assert!(event
                .reason
                .as_deref()
                .is_some_and(|reason| reason.len() <= REASON_MAX_BYTES));

            let reason = event.reason.expect("reason should remain");
            assert!(reason.ends_with("..."));

            let stack = event.stack.expect("stack should remain");
            let stack_lines = stack.lines().collect::<Vec<_>>();
            assert_eq!(stack_lines.len(), STACK_MAX_LINES);
            for line in stack_lines {
                assert!(line.len() <= STACK_LINE_MAX_BYTES, "{line:?}");
            }
        }
    }

    #[test]
    fn bounds_renderer_supplied_event_field_lengths() {
        let _guard = lock_diagnostic_tests();

        let event = sanitize_event(LocalDiagnosticEvent {
            reason: Some("r".repeat(400)),
            ..LocalDiagnosticEvent::base(
                "i".repeat(400),
                "t".repeat(400),
                &"s".repeat(400),
                &"f".repeat(400),
                &"c".repeat(400),
                &"v".repeat(400),
                &"m".repeat(400),
            )
        });

        assert!(event.id.len() <= EVENT_ID_MAX_BYTES);
        assert!(event.created_at.len() <= EVENT_TIMESTAMP_MAX_BYTES);
        assert!(event.source.len() <= EVENT_ENUM_MAX_BYTES);
        assert!(event.surface.len() <= EVENT_ENUM_MAX_BYTES);
        assert!(event.severity.len() <= EVENT_ENUM_MAX_BYTES);
        assert!(event.category.len() <= CATEGORY_MAX_BYTES);
        assert!(event.message.len() <= MESSAGE_MAX_BYTES);
        assert!(event
            .reason
            .as_deref()
            .is_some_and(|reason| reason.len() <= REASON_MAX_BYTES));
    }

    #[test]
    fn degrades_oversized_diagnostic_payload_to_retained_fields() {
        let _guard = lock_diagnostic_tests();

        let long_text = "好".repeat(160);
        let inner: Vec<Value> = (0..PAYLOAD_ARRAY_ITEM_LIMIT)
            .map(|_| Value::String(long_text.clone()))
            .collect();
        let middle: Vec<Value> = (0..PAYLOAD_ARRAY_ITEM_LIMIT)
            .map(|_| Value::Array(inner.clone()))
            .collect();
        let payload = serde_json::json!({
            "command": "chat_append_message",
            "result": "error",
            "durationMs": 12,
            "errorKind": "timeout",
            "traceId": "trace-123",
            "detail": Value::Array(middle),
            "note": "dropped-non-index-field"
        });

        let event = sanitize_event(LocalDiagnosticEvent {
            payload: Some(payload),
            ..LocalDiagnosticEvent::base(
                "payload-budget".to_string(),
                "2026-10-06T00:00:00Z".to_string(),
                "renderer",
                "unknown",
                "test",
                "error",
                "payload budget exceeded",
            )
        });

        let sanitized_payload = event.payload.expect("payload should remain");
        assert_eq!(
            sanitized_payload.get("payloadBudgetExceeded"),
            Some(&Value::Bool(true))
        );
        assert_eq!(
            sanitized_payload.get("command"),
            Some(&Value::String("chat_append_message".to_string()))
        );
        assert_eq!(
            sanitized_payload.get("result"),
            Some(&Value::String("error".to_string()))
        );
        assert_eq!(
            sanitized_payload.get("durationMs"),
            Some(&serde_json::json!(12))
        );
        assert_eq!(
            sanitized_payload.get("errorKind"),
            Some(&Value::String("timeout".to_string()))
        );
        assert_eq!(
            sanitized_payload.get("traceId"),
            Some(&Value::String("trace-123".to_string()))
        );
        assert!(sanitized_payload.get("detail").is_none());
        assert!(sanitized_payload.get("note").is_none());

        let serialized = serde_json::to_string(&sanitized_payload).expect("should serialize");
        assert!(serialized.len() <= PAYLOAD_SERIALIZED_MAX_BYTES);
        assert!(!serialized.contains("dropped-non-index-field"));
    }

    #[test]
    fn keeps_small_diagnostic_payload_under_budget_unchanged() {
        let _guard = lock_diagnostic_tests();

        let event = sanitize_event(LocalDiagnosticEvent {
            payload: Some(serde_json::json!({
                "command": "chat_append_message",
                "durationMs": 5,
                "note": "诊断🎉备注"
            })),
            ..LocalDiagnosticEvent::base(
                "payload-budget-ok".to_string(),
                "2026-10-06T00:00:00Z".to_string(),
                "renderer",
                "unknown",
                "test",
                "warn",
                "small payload",
            )
        });

        let sanitized_payload = event.payload.expect("payload should remain");
        assert!(sanitized_payload.get("payloadBudgetExceeded").is_none());
        assert_eq!(
            sanitized_payload.get("note"),
            Some(&Value::String("诊断🎉备注".to_string()))
        );
    }

    #[test]
    fn normalizes_unknown_enum_values_instead_of_truncating() {
        let _guard = lock_diagnostic_tests();

        let event = sanitize_event(LocalDiagnosticEvent {
            result: Some("exploded".to_string()),
            ..LocalDiagnosticEvent::base(
                "enum-unknown".to_string(),
                "2026-11-03T00:00:00Z".to_string(),
                "webworker",
                "secret-surface",
                "test",
                "fatal",
                "enum check",
            )
        });

        assert_eq!(event.source, "unknown");
        assert_eq!(event.surface, "unknown");
        assert_eq!(event.severity, "unknown");
        // Invalid results are dropped, not fabricated as an outcome.
        assert_eq!(event.result, None);

        let valid = sanitize_event(LocalDiagnosticEvent {
            result: Some("degraded".to_string()),
            ..LocalDiagnosticEvent::base(
                "enum-valid".to_string(),
                "2026-11-03T00:00:00Z".to_string(),
                "renderer",
                "quick-input",
                "test",
                "warn",
                "enum check",
            )
        });
        assert_eq!(valid.source, "renderer");
        assert_eq!(valid.surface, "quick-input");
        assert_eq!(valid.severity, "warn");
        assert_eq!(valid.result.as_deref(), Some("degraded"));
    }

    #[test]
    fn native_events_carry_process_run_id_as_schema_v2() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        append_native_diagnostic_event("run-id-check", "warn", "message");

        let event = diagnostics_list_recent_buffer_events(Some(1))
            .pop()
            .expect("event should be buffered");
        assert_eq!(event.schema_version, Some(2));
        let run_id = event
            .run_id
            .expect("native events should carry the process run id");
        assert!(run_id.starts_with("run-"), "unexpected run id {run_id}");
        assert_eq!(run_id, crate::commands::diagnostics_context::run_id());
    }
}
