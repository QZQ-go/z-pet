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

/// In-process fallback sink state. All counters are process-local and
/// generation-scoped: they never pretend to be cross-restart totals.
struct DiagnosticSinkState {
    buffer: DiagnosticBuffer,
    dropped_count: u64,
    first_dropped_at: Option<String>,
    last_dropped_at: Option<String>,
    generation: u64,
    last_write_failure_at: Option<String>,
    last_recovery_at: Option<String>,
    storage_mode: &'static str,
    maintenance_warning: Option<String>,
}

impl Default for DiagnosticSinkState {
    fn default() -> Self {
        Self {
            buffer: Vec::new(),
            dropped_count: 0,
            first_dropped_at: None,
            last_dropped_at: None,
            generation: 0,
            last_write_failure_at: None,
            last_recovery_at: None,
            storage_mode: "unavailable",
            maintenance_warning: None,
        }
    }
}

/// Low-sensitivity sink health snapshot (ZP-2026-0162 §5.2). Machine codes
/// only; raw DB errors never enter this channel.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticsSinkHealth {
    pub state: &'static str,
    pub storage_mode: &'static str,
    pub last_write_failure_at: Option<String>,
    pub last_recovery_at: Option<String>,
    pub buffered_count: usize,
    pub dropped_count: u64,
    pub first_dropped_at: Option<String>,
    pub last_dropped_at: Option<String>,
    pub replay_pending_count: usize,
    pub maintenance_state: Option<String>,
    pub generation: u64,
    /// Counters are process-local and reset with each generation; they are
    /// not cross-restart accumulations.
    pub counter_scope: &'static str,
}

/// Merged list outcome with explicit coverage so an empty result can never
/// be silently read as "no errors occurred".
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticsListOutcome {
    pub events: Vec<LocalDiagnosticEvent>,
    pub coverage: DiagnosticsListCoverage,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticsListCoverage {
    pub requested_limit: usize,
    pub returned_count: usize,
    pub available_count: usize,
    pub sqlite_available: bool,
    pub fallback_buffered: usize,
    pub truncated: bool,
}

const DIAGNOSTICS_LIST_MAX_LIMIT: usize = 1000;

static DIAGNOSTIC_SINK: OnceLock<Mutex<DiagnosticSinkState>> = OnceLock::new();
static DIAGNOSTICS_APP_HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();

fn diagnostic_sink() -> &'static Mutex<DiagnosticSinkState> {
    DIAGNOSTIC_SINK.get_or_init(|| Mutex::new(DiagnosticSinkState::default()))
}

fn diagnostic_now() -> String {
    chrono::Utc::now().to_rfc3339()
}

/// Fallback push with overflow accounting: dropping the oldest entry is
/// counted and its createdAt range is recorded, never silently discarded.
fn push_fallback_event(state: &mut DiagnosticSinkState, event: LocalDiagnosticEvent) {
    if state.buffer.len() >= DIAGNOSTIC_CAPACITY {
        let overflow = state.buffer.remove(0);
        state.dropped_count = state.dropped_count.saturating_add(1);
        if state.first_dropped_at.is_none() {
            state.first_dropped_at = Some(overflow.created_at.clone());
        }
        state.last_dropped_at = Some(overflow.created_at);
    }

    state.last_write_failure_at = Some(diagnostic_now());
    state.storage_mode = "memory-fallback";
    state.buffer.push(event);
}

/// Bounded replay of fallback entries back into SQLite. Runs under the sink
/// lock so append/replay/clear share one order; entries are removed only
/// after their row is confirmed persisted, and a failing write stops this
/// round instead of retrying in a loop.
fn replay_fallback_locked(state: &mut DiagnosticSinkState, app_handle: &tauri::AppHandle) {
    while !state.buffer.is_empty() {
        let candidate = state.buffer[0].clone();

        match diagnostics_database::append_event(app_handle, &candidate) {
            Ok(outcome) if outcome.persisted => {
                if outcome.maintenance_warning.is_some() {
                    state.maintenance_warning = outcome.maintenance_warning;
                }
                state.buffer.remove(0);
            }
            Ok(_) | Err(_) => {
                // Storage failed again mid-replay: keep the remaining
                // entries; the next successful write retries. No loops.
                return;
            }
        }
    }
}

fn normalize_list_limit(limit: Option<usize>) -> usize {
    limit.unwrap_or(100).min(DIAGNOSTICS_LIST_MAX_LIMIT)
}

/// Merge SQLite rows with the fallback snapshot: rows win on id conflicts
/// (they carry native-verified context), entries sort by createdAt/id, and
/// the requested limit applies last.
fn merge_diagnostic_sources(
    sqlite_events: Vec<LocalDiagnosticEvent>,
    fallback_events: Vec<LocalDiagnosticEvent>,
) -> Vec<LocalDiagnosticEvent> {
    let mut merged_by_id = std::collections::BTreeMap::new();

    // SQLite rows were inserted first, so their copies win id conflicts.
    for event in sqlite_events.into_iter().chain(fallback_events) {
        merged_by_id.entry(event.id.clone()).or_insert(event);
    }

    let mut merged: Vec<LocalDiagnosticEvent> = merged_by_id.into_values().collect();
    merged.sort_by(|left, right| {
        left.created_at
            .cmp(&right.created_at)
            .then_with(|| left.id.cmp(&right.id))
    });
    merged
}

pub(crate) fn initialize_native_diagnostics(app_handle: &tauri::AppHandle) -> Result<(), String> {
    let _ = DIAGNOSTICS_APP_HANDLE.set(app_handle.clone());
    diagnostics_database::initialize_database(app_handle).map(|_| ())
}

/// Shared append path for native producers and the renderer command:
/// SQLite-first, fallback push on failure, bounded replay on recovery. The
/// sink lock serializes append/replay/clear into one order.
fn append_diagnostic_event_to_sink(event: LocalDiagnosticEvent) {
    let Some(app_handle) = DIAGNOSTICS_APP_HANDLE.get() else {
        // No app handle (tests, very early startup): memory-only fallback.
        let Ok(mut state) = diagnostic_sink().lock() else {
            return;
        };
        push_fallback_event(&mut state, event);
        return;
    };

    let Ok(mut state) = diagnostic_sink().lock() else {
        return;
    };

    match diagnostics_database::append_event(app_handle, &event) {
        Ok(outcome) if outcome.persisted => {
            let was_fallback = state.storage_mode == "memory-fallback";
            state.storage_mode = "sqlite";
            state.maintenance_warning = outcome.maintenance_warning;
            if was_fallback && !state.buffer.is_empty() {
                state.last_recovery_at = Some(diagnostic_now());
                replay_fallback_locked(&mut state, app_handle);
            } else if was_fallback {
                state.last_recovery_at = Some(diagnostic_now());
            }
        }
        Ok(_) | Err(_) => {
            push_fallback_event(&mut state, event);
        }
    }
}

fn snapshot_fallback_events() -> Vec<LocalDiagnosticEvent> {
    let Ok(state) = diagnostic_sink().lock() else {
        return Vec::new();
    };

    state.buffer.clone()
}

pub(crate) fn diagnostics_sink_health_snapshot() -> DiagnosticsSinkHealth {
    let Ok(state) = diagnostic_sink().lock() else {
        return DiagnosticsSinkHealth {
            state: "unavailable",
            storage_mode: "unavailable",
            last_write_failure_at: None,
            last_recovery_at: None,
            buffered_count: 0,
            dropped_count: 0,
            first_dropped_at: None,
            last_dropped_at: None,
            replay_pending_count: 0,
            maintenance_state: Some("sink-locked".to_string()),
            generation: 0,
            counter_scope: "process-generation",
        };
    };

    let state_label = match state.storage_mode {
        "sqlite" => "healthy",
        "memory-fallback" => "degraded",
        _ => "unavailable",
    };

    DiagnosticsSinkHealth {
        state: state_label,
        storage_mode: state.storage_mode,
        last_write_failure_at: state.last_write_failure_at.clone(),
        last_recovery_at: state.last_recovery_at.clone(),
        buffered_count: state.buffer.len(),
        dropped_count: state.dropped_count,
        first_dropped_at: state.first_dropped_at.clone(),
        last_dropped_at: state.last_dropped_at.clone(),
        replay_pending_count: state.buffer.len(),
        maintenance_state: state.maintenance_warning.clone(),
        generation: state.generation,
        counter_scope: "process-generation",
    }
}

/// Test/inspection helper: tail of the fallback buffer.
#[cfg(test)]
pub(crate) fn diagnostics_list_recent_buffer_events(
    limit: Option<usize>,
) -> Vec<LocalDiagnosticEvent> {
    let events = snapshot_fallback_events();
    let normalized_limit = limit.unwrap_or(100).min(DIAGNOSTIC_CAPACITY);
    let start = events.len().saturating_sub(normalized_limit);

    events[start..].to_vec()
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

    // Windows drive path in either slash direction: X:\ or X:/. The drive
    // letter must not be preceded by another letter so scheme separators in
    // "https://" never match.
    let bytes = value.as_bytes();
    for index in 0..bytes.len().saturating_sub(2) {
        let boundary_ok = index == 0 || !bytes[index - 1].is_ascii_alphabetic();
        if boundary_ok
            && bytes[index].is_ascii_alphabetic()
            && bytes[index + 1] == b':'
            && (bytes[index + 2] == b'\\' || bytes[index + 2] == b'/')
        {
            return true;
        }
    }

    // UNC path: \\server\share\... anywhere in the text.
    value.contains("\\\\")
}

fn contains_url_userinfo(value: &str) -> bool {
    // scheme://user:pass@host — any credentials in the authority component.
    value.contains("://")
        && value.split("://").skip(1).any(|rest| {
            rest.contains('@')
                && rest
                    .split(['/', '?', '#'])
                    .next()
                    .is_some_and(|authority| authority.contains('@'))
        })
}

const SECRET_ASSIGNMENT_KEYS: [&str; 9] = [
    "apikey",
    "api-key",
    "api_key",
    "authorization",
    "token",
    "secret",
    "credential",
    "password",
    "passcode",
];

fn contains_secret_assignment(value: &str) -> bool {
    // key:value / key=value with a secret-like key at a boundary: covers
    // header style ("api_key: v"), URL query ("?api_key=v") and delimited
    // forms; inner words like "notoken" never match.
    let lowered = value.to_ascii_lowercase();
    for key in SECRET_ASSIGNMENT_KEYS {
        let mut search_from = 0;
        while let Some(found) = lowered[search_from..].find(key) {
            let absolute = search_from + found;
            let boundary_ok =
                absolute == 0 || !lowered.as_bytes()[absolute - 1].is_ascii_alphanumeric();
            let after = &lowered[absolute + key.len()..];
            let after_trimmed = after.trim_start_matches([' ', '\t']);
            let separator_present =
                after_trimmed.starts_with(':') || after_trimmed.starts_with('=');

            if boundary_ok && separator_present {
                let separator_len = after_trimmed.chars().next().map_or(1, char::len_utf8);
                let value_part = after_trimmed[separator_len..].trim_start_matches([' ', '\t']);
                if value_part
                    .chars()
                    .next()
                    .is_some_and(|character| !character.is_whitespace())
                {
                    return true;
                }
            }

            search_from = absolute + key.len();
        }
    }

    false
}

fn contains_data_url(value: &str) -> bool {
    // Inline binary payloads: data:<mime>;base64,<payload>.
    value
        .split_whitespace()
        .any(|token| token.starts_with("data:") && token.contains(";base64,"))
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

/// Redact a free-text panic message/stack line for the runtime lifecycle
/// evidence: same rules as ordinary diagnostics, plus newline stripping so a
/// panic payload cannot forge extra log lines.
pub(crate) fn redact_panic_text(value: &str, max_bytes: usize) -> String {
    let collapsed = value.replace(['\n', '\r'], " ");
    sanitize_text(&collapsed, max_bytes)
}

fn sanitize_text(value: &str, max_bytes: usize) -> String {
    if contains_local_path(value)
        || contains_bearer_token(value)
        || contains_openai_like_key(value)
        || contains_url_userinfo(value)
        || contains_secret_assignment(value)
        || contains_data_url(value)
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
    if contains_local_path(value)
        || contains_bearer_token(value)
        || contains_openai_like_key(value)
        || contains_url_userinfo(value)
        || contains_secret_assignment(value)
        || contains_data_url(value)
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
    append_diagnostic_event_to_sink(sanitize_event(event));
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
pub(crate) fn diagnostics_append_event(
    _app_handle: tauri::AppHandle,
    mut input: LocalDiagnosticEvent,
) {
    // Host-owned fields are not trusted from the renderer: once the process
    // context exists, the verified run id overwrites whatever the caller
    // claimed, and the row becomes a schema v2 event.
    input.run_id = Some(super::diagnostics_context::run_id().to_string());
    input.schema_version = Some(2);
    let event = sanitize_event(input);

    append_diagnostic_event_to_sink(event);
}

#[tauri::command]
pub(crate) fn diagnostics_list_events(
    app_handle: tauri::AppHandle,
    limit: Option<usize>,
) -> DiagnosticsListOutcome {
    let normalized_limit = normalize_list_limit(limit);
    let fallback_events = snapshot_fallback_events();
    let fallback_buffered = fallback_events.len();

    // Availability is probed independently from the read: an empty result
    // must never be conflated with a failed source.
    let sqlite_available = diagnostics_database::retention_status(&app_handle).is_ok();
    // Bounded per-source reads: never load the full table before limiting.
    let sqlite_read_limit = normalized_limit
        .saturating_add(fallback_events.len())
        .clamp(1, DIAGNOSTICS_LIST_MAX_LIMIT);
    let sqlite_events =
        diagnostics_database::list_events(&app_handle, Some(sqlite_read_limit)).unwrap_or_default();

    let merged = merge_diagnostic_sources(sqlite_events, fallback_events);
    let available_count = merged.len();
    let events = if normalized_limit == 0 {
        Vec::new()
    } else {
        let start = available_count.saturating_sub(normalized_limit);
        merged[start..].to_vec()
    };

    DiagnosticsListOutcome {
        coverage: DiagnosticsListCoverage {
            requested_limit: normalized_limit,
            returned_count: events.len(),
            available_count,
            sqlite_available,
            fallback_buffered,
            truncated: available_count > events.len(),
        },
        events,
    }
}

/// Per-sink clear result: `cleared / failed / unavailable / not-applicable`,
/// aggregated by the caller instead of treating a fulfilled invoke as full
/// success.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticsClearReport {
    pub overall: &'static str,
    pub sqlite: &'static str,
    pub fallback_buffer: &'static str,
    pub maintenance_warning: Option<String>,
}

#[tauri::command]
pub(crate) fn diagnostics_clear_events(app_handle: tauri::AppHandle) -> DiagnosticsClearReport {
    // Serialize with appends/replay under the sink lock so a replay racing
    // this clear cannot resurrect cleared rows: the generation bump below
    // retires anything still buffered.
    let (sqlite_result, maintenance_warning) = {
        let Ok(mut state) = diagnostic_sink().lock() else {
            return DiagnosticsClearReport {
                overall: "failed",
                sqlite: "failed",
                fallback_buffer: "failed",
                maintenance_warning: Some("sink-locked".to_string()),
            };
        };

        let outcome = diagnostics_database::clear_events(&app_handle);
        state.generation = state.generation.wrapping_add(1);
        state.dropped_count = 0;
        state.first_dropped_at = None;
        state.last_dropped_at = None;
        state.buffer.clear();

        match outcome {
            Ok(clear) if clear.cleared => (
                "cleared",
                clear
                    .maintenance_warning
                    .or_else(|| state.maintenance_warning.take()),
            ),
            Ok(_) => ("failed", state.maintenance_warning.take()),
            Err(_) => ("unavailable", state.maintenance_warning.take()),
        }
    };

    let overall = match sqlite_result {
        "cleared" if maintenance_warning.is_none() => "complete",
        "cleared" => "partial",
        "unavailable" => "unavailable",
        _ => "failed",
    };

    DiagnosticsClearReport {
        overall,
        sqlite: sqlite_result,
        fallback_buffer: "cleared",
        maintenance_warning,
    }
}

#[tauri::command]
pub(crate) fn diagnostics_sink_health() -> DiagnosticsSinkHealth {
    diagnostics_sink_health_snapshot()
}

const DIAGNOSTIC_REPORT_MAX_SAVE_BYTES: usize = 2 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SaveReportOutcome {
    pub saved: bool,
    /// Machine-code reason on failure; never raw IO detail.
    pub warning: Option<String>,
}

/// Second-pass projection over the already-redacted report JSON: every string
/// value goes through the shared text redaction again, so rules updated
/// since an older snapshot still hold at the export boundary (§7.1/§7.3).
fn redact_report_value(value: Value) -> Value {
    match value {
        Value::Null | Value::Bool(_) | Value::Number(_) => value,
        Value::String(text) => Value::String(sanitize_text(&text, MESSAGE_MAX_BYTES)),
        Value::Array(items) => Value::Array(items.into_iter().map(redact_report_value).collect()),
        Value::Object(object) => Value::Object(
            object
                .into_iter()
                .map(|(key, item)| (key, redact_report_value(item)))
                .collect(),
        ),
    }
}

/// Save a low-sensitivity diagnostic report to a user-chosen `.json` path.
/// The command only accepts a validated report document — never arbitrary
/// content — and writes it atomically (temp file + rename).
#[tauri::command]
pub(crate) fn diagnostics_save_report(
    window: tauri::WebviewWindow,
    path: String,
    content: String,
) -> SaveReportOutcome {
    if let Err(error) = super::policy::require_command_window(&window, "diagnostics_save_report") {
        return SaveReportOutcome {
            saved: false,
            warning: Some(error),
        };
    }

    match save_diagnostic_report_file(&path, &content) {
        Ok(()) => SaveReportOutcome {
            saved: true,
            warning: None,
        },
        Err(reason) => SaveReportOutcome {
            saved: false,
            // Machine-code prefix only: raw IO errors stay out of the
            // low-sensitivity channel and the invoke payload.
            warning: Some(
                reason
                    .split(':')
                    .next()
                    .unwrap_or("save-failed")
                    .to_string(),
            ),
        },
    }
}

fn save_diagnostic_report_file(path: &str, content: &str) -> Result<(), String> {
    if !path.ends_with(".json") {
        return Err("save-path-not-json".to_string());
    }
    if content.len() > DIAGNOSTIC_REPORT_MAX_SAVE_BYTES {
        return Err("save-content-over-budget".to_string());
    }

    // Validate the document shape before touching the filesystem.
    let parsed: Value =
        serde_json::from_str(content).map_err(|_| "save-content-not-json".to_string())?;
    let kind = parsed
        .get("kind")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if kind != "z-pet-diagnostic-report" {
        return Err("save-content-not-diagnostic-report".to_string());
    }

    let projected = redact_report_value(parsed);
    let mut serialized = serde_json::to_string_pretty(&projected)
        .map_err(|_| "save-serialize-failed".to_string())?;
    serialized.push('\n');
    if serialized.len() > DIAGNOSTIC_REPORT_MAX_SAVE_BYTES {
        return Err("save-content-over-budget".to_string());
    }

    let target = std::path::Path::new(path);
    let parent = target
        .parent()
        .ok_or_else(|| "save-path-invalid".to_string())?;
    std::fs::create_dir_all(parent).map_err(|_| "save-parent-create-failed".to_string())?;

    let temp_path = parent.join(format!(
        ".{}.tmp",
        target
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("diagnostic-report")
    ));
    std::fs::write(&temp_path, serialized.as_bytes())
        .map_err(|_| "save-temp-write-failed".to_string())?;
    std::fs::rename(&temp_path, target).map_err(|_| "save-rename-failed".to_string())?;

    Ok(())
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
        let Ok(mut state) = diagnostic_sink().lock() else {
            return;
        };
        *state = DiagnosticSinkState::default();
    }

    fn push_fallback_test_event(event: LocalDiagnosticEvent) {
        let Ok(mut state) = diagnostic_sink().lock() else {
            return;
        };
        push_fallback_event(&mut state, event);
    }

    #[test]
    fn keeps_recent_native_diagnostics_bounded() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        for index in 0..(DIAGNOSTIC_CAPACITY + 2) {
            push_fallback_test_event(LocalDiagnosticEvent::base(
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
    fn fallback_overflow_counts_drops_with_time_range() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        for index in 0..(DIAGNOSTIC_CAPACITY + 2) {
            push_fallback_test_event(LocalDiagnosticEvent::base(
                format!("overflow-{index:03}"),
                format!("2026-06-02T00:00:{index:02}Z"),
                "tauri",
                "unknown",
                "test",
                "warn",
                &format!("overflow {index}"),
            ));
        }

        let health = diagnostics_sink_health_snapshot();
        assert_eq!(health.dropped_count, 2);
        assert_eq!(
            health.first_dropped_at.as_deref(),
            Some("2026-06-02T00:00:00Z")
        );
        assert_eq!(
            health.last_dropped_at.as_deref(),
            Some("2026-06-02T00:00:01Z")
        );
        assert_eq!(health.buffered_count, DIAGNOSTIC_CAPACITY);
        assert_eq!(health.state, "degraded");
        assert_eq!(health.storage_mode, "memory-fallback");
        assert_eq!(health.counter_scope, "process-generation");
    }

    #[test]
    fn merges_sqlite_and_fallback_sources_with_stable_order() {
        let sqlite_events = vec![
            LocalDiagnosticEvent::base(
                "shared-id".to_string(),
                "2026-06-02T00:00:01Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "warn",
                "sqlite copy with verified context",
            ),
            LocalDiagnosticEvent::base(
                "sqlite-only".to_string(),
                "2026-06-02T00:00:03Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "warn",
                "sqlite only",
            ),
        ];
        let fallback_events = vec![
            LocalDiagnosticEvent::base(
                "shared-id".to_string(),
                "2026-06-02T00:00:01Z".to_string(),
                "renderer",
                "console",
                "test",
                "warn",
                "stale renderer copy",
            ),
            LocalDiagnosticEvent::base(
                "fallback-only".to_string(),
                "2026-06-02T00:00:00Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "warn",
                "fallback only",
            ),
            // Same createdAt as sqlite-only: id breaks the tie deterministically.
            LocalDiagnosticEvent::base(
                "a-tie".to_string(),
                "2026-06-02T00:00:03Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "warn",
                "tie",
            ),
        ];

        let merged = merge_diagnostic_sources(sqlite_events, fallback_events);

        let ids: Vec<&str> = merged.iter().map(|event| event.id.as_str()).collect();
        assert_eq!(
            ids,
            vec!["fallback-only", "shared-id", "a-tie", "sqlite-only"],
            "expected createdAt-then-id ordering"
        );
        // SQLite copies win id conflicts: renderer fallback copy must not
        // overwrite the native-verified row.
        let shared = merged.iter().find(|event| event.id == "shared-id").unwrap();
        assert_eq!(shared.message, "sqlite copy with verified context");
    }

    #[test]
    fn normalize_list_limit_bounds_input_range() {
        assert_eq!(normalize_list_limit(None), 100);
        assert_eq!(normalize_list_limit(Some(0)), 0);
        assert_eq!(normalize_list_limit(Some(5)), 5);
        assert_eq!(
            normalize_list_limit(Some(DIAGNOSTICS_LIST_MAX_LIMIT + 500)),
            DIAGNOSTICS_LIST_MAX_LIMIT
        );
    }

    #[test]
    fn redacts_native_diagnostic_text() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        push_fallback_test_event(sanitize_event(LocalDiagnosticEvent {
            reason: Some("Bearer token".to_string()),
            stack: Some("/Users/demo/Project/z-pet/src-tauri/src/lib.rs".to_string()),
            ..LocalDiagnosticEvent::base(
                "secret-event".to_string(),
                "2026-06-02T00:00:00Z".to_string(),
                "tauri",
                "unknown",
                "test",
                "error",
                "failed at /Users/demo/private",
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

        push_fallback_test_event(sanitize_event(LocalDiagnosticEvent {
            reason: Some("sk-testsecret123456".to_string()),
            stack: Some("at read_file C:\\Users\\demo\\secret.txt\nat next frame".to_string()),
            payload: Some(serde_json::json!({
                "apiKey": "plain-value",
                "authorization": "Bearer native-secret",
                "modelId": "gpt-5.5",
                "path": "/home/demo/private/file.webp",
                "windowsPath": "C:\\Users\\demo\\secret.txt",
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
        assert!(!serialized.contains("/home/demo"));
        assert!(!serialized.contains("C:\\\\Users"));
        assert!(!serialized.contains("sk-secretvalue"));
        assert!(!serialized.contains("nested-secret"));
    }

    #[test]
    fn clear_resets_buffer_counters_and_generation_scope() {
        let _guard = lock_diagnostic_tests();
        clear_diagnostics();

        append_native_diagnostic_event("test", "warn", "event");
        let before = diagnostics_sink_health_snapshot();
        assert_eq!(before.buffered_count, 1);
        let generation_before = before.generation;

        clear_diagnostics();

        let after = diagnostics_sink_health_snapshot();
        assert_eq!(after.buffered_count, 0);
        assert_eq!(after.dropped_count, 0);
        assert!(after.first_dropped_at.is_none());
        assert!(after.last_dropped_at.is_none());
        // A full reset moves to a fresh generation scope; explicit clears
        // through the command bump the generation instead of resetting it.
        assert!(after.generation >= generation_before);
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

    #[derive(serde::Deserialize)]
    struct RedactionFixtures {
        #[serde(rename = "textCases")]
        text_cases: Vec<RedactionTextCase>,
        #[serde(rename = "scalarPayloadCases")]
        scalar_payload_cases: Vec<RedactionPayloadCase>,
        #[serde(rename = "nestedPayloadCases")]
        nested_payload_cases: Vec<RedactionPayloadCase>,
    }

    #[derive(serde::Deserialize)]
    struct RedactionTextCase {
        id: String,
        text: String,
        #[serde(rename = "mustNotContain", default)]
        must_not_contain: Vec<String>,
        #[serde(rename = "mustContain", default)]
        must_contain: Vec<String>,
        #[serde(rename = "maxUtf8Bytes")]
        max_utf8_bytes: Option<usize>,
    }

    #[derive(serde::Deserialize)]
    struct RedactionPayloadCase {
        id: String,
        payload: serde_json::Value,
        #[serde(rename = "mustNotContain", default)]
        must_not_contain: Vec<String>,
        #[serde(rename = "mustContain", default)]
        must_contain: Vec<String>,
    }

    fn redaction_fixtures() -> RedactionFixtures {
        serde_json::from_str(include_str!(
            "../../../contracts/diagnostics-redaction-fixtures.v1.json"
        ))
        .expect("redaction fixtures should parse")
    }

    #[test]
    fn shared_text_fixtures_are_redacted() {
        for case in redaction_fixtures().text_cases {
            let sanitized = sanitize_text(&case.text, MESSAGE_MAX_BYTES);

            for forbidden in &case.must_not_contain {
                assert!(
                    !sanitized.contains(forbidden.as_str()),
                    "case {} leaked {forbidden:?} in {sanitized:?}",
                    case.id
                );
            }
            for required in &case.must_contain {
                assert!(
                    sanitized.contains(required.as_str()),
                    "case {} lost {required:?} in {sanitized:?}",
                    case.id
                );
            }
            if let Some(max_utf8_bytes) = case.max_utf8_bytes {
                assert!(
                    sanitized.len() <= max_utf8_bytes,
                    "case {} exceeded byte budget: {}",
                    case.id,
                    sanitized.len()
                );
            }
        }
    }

    #[test]
    fn shared_scalar_payload_fixtures_are_redacted() {
        for case in redaction_fixtures().scalar_payload_cases {
            let sanitized =
                enforce_payload_budget(sanitize_payload_value(None, case.payload.clone(), 0));
            let serialized =
                serde_json::to_string(&sanitized).expect("sanitized payload should serialize");

            for forbidden in &case.must_not_contain {
                assert!(
                    !serialized.contains(forbidden.as_str()),
                    "case {} leaked {forbidden:?} in {serialized}",
                    case.id
                );
            }
            for required in &case.must_contain {
                assert!(
                    serialized.contains(required.as_str()),
                    "case {} lost {required:?} in {serialized}",
                    case.id
                );
            }
        }
    }

    #[test]
    fn shared_nested_payload_fixtures_are_redacted() {
        // Nested JSON payloads only cross the native boundary; the renderer
        // store never accepts them.
        for case in redaction_fixtures().nested_payload_cases {
            let sanitized =
                enforce_payload_budget(sanitize_payload_value(None, case.payload.clone(), 0));
            let serialized =
                serde_json::to_string(&sanitized).expect("sanitized payload should serialize");

            for forbidden in &case.must_not_contain {
                assert!(
                    !serialized.contains(forbidden.as_str()),
                    "case {} leaked {forbidden:?} in {serialized}",
                    case.id
                );
            }
            for required in &case.must_contain {
                assert!(
                    serialized.contains(required.as_str()),
                    "case {} lost {required:?} in {serialized}",
                    case.id
                );
            }
        }
    }

    #[test]
    fn save_report_validates_shape_and_applies_second_pass_redaction() {
        let temporary = std::env::temp_dir().join(format!(
            "z-pet-save-report-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        std::fs::create_dir_all(&temporary).expect("temp root");

        let report = serde_json::json!({
            "kind": "z-pet-diagnostic-report",
            "schemaVersion": 2,
            "app": { "runId": "run-1-2" },
            "notes": ["note with /Users/demo/secret path"]
        });

        let path = temporary.join("report.json");
        save_diagnostic_report_file(
            path.to_str().unwrap(),
            &serde_json::to_string(&report).unwrap(),
        )
        .expect("valid report should save");

        let saved = std::fs::read_to_string(&path).unwrap();
        assert!(saved.contains("z-pet-diagnostic-report"));
        // Second-pass projection redacts leaked paths even if the caller's
        // snapshot was stale.
        assert!(!saved.contains("/Users/demo"), "path leaked: {saved}");
        let _ = std::fs::remove_dir_all(temporary);
    }

    #[test]
    fn save_report_rejects_invalid_paths_and_documents() {
        let temporary = std::env::temp_dir().join(format!(
            "z-pet-save-report-reject-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        std::fs::create_dir_all(&temporary).expect("temp root");

        // Not a .json path.
        let error =
            save_diagnostic_report_file(temporary.join("report.txt").to_str().unwrap(), "{}")
                .unwrap_err();
        assert!(error.starts_with("save-path-not-json"));

        // Not a diagnostic report document.
        let error = save_diagnostic_report_file(
            temporary.join("report.json").to_str().unwrap(),
            &serde_json::to_string(&serde_json::json!({ "kind": "other" })).unwrap(),
        )
        .unwrap_err();
        assert!(error.starts_with("save-content-not-diagnostic-report"));

        // Malformed JSON.
        let error = save_diagnostic_report_file(
            temporary.join("report.json").to_str().unwrap(),
            "{ broken",
        )
        .unwrap_err();
        assert!(error.starts_with("save-content-not-json"));

        let _ = std::fs::remove_dir_all(temporary);
    }
}
