//! Local request evidence. Content capture is a debug-build capability, independent of
//! the low-sensitivity diagnostics database and ordinary support-report export.
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

const MAX_ENTRY_BYTES: usize = 768 * 1024;
const MAX_REQUEST_BYTES: u64 = 4 * 1024 * 1024;
const TERMINAL_RESERVE: u64 = 8 * 1024;
const MAX_REPLY_BYTES: usize = 256 * 1024;
const MAX_TOTAL_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FILES: usize = 200;
const RETENTION: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const GUIDE: &str = include_str!("chat_diagnostics_guide.md");
static FILE_LOCK: Mutex<()> = Mutex::new(());
static ACTIVE_FILES: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();
tokio::task_local! { static CURRENT: ChatTrace; }

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticContext {
    pub trace_id: Option<String>,
    pub conversation_id: Option<String>,
    pub message_id: Option<String>,
}

#[derive(Clone)]
pub(crate) struct ChatTrace(Arc<Mutex<TraceState>>);
struct TraceState {
    metadata: Value,
    started: Instant,
    file: Option<PathBuf>,
    secrets: Vec<String>,
    sequence: u64,
    bytes: u64,
    capped: bool,
    terminal: bool,
    outcome: &'static str,
    reply: String,
    reply_bytes: usize,
}

pub(super) fn capture_enabled(debug_build: bool, setting: Option<&str>) -> bool {
    debug_build
        && !setting.is_some_and(|v| {
            matches!(
                v.trim().to_ascii_lowercase().as_str(),
                "off" | "0" | "false"
            )
        })
}

/// Single authority for the process run id: chat JSONL directories and
/// ordinary diagnostic events reference the same value (ZP-2026-0162).
fn run_id() -> &'static str {
    crate::commands::diagnostics_context::run_id()
}

fn code(value: &str) -> String {
    value
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || "-_.:/".contains(*c))
        .take(160)
        .collect()
}

fn fallback_reason<'a>(stage: &str, data: &'a Value) -> Option<&'a str> {
    if stage != "backend-selected" || data.get("backend")?.as_str()? != "native-http" {
        return None;
    }
    let reason = data.get("fallbackReason")?.as_str()?;
    matches!(
        reason,
        "pet-action-tools"
            | "model-namespace"
            | "opencode-go-minimax"
            | "model-reasoning-suffix"
            | "format-unsupported"
            | "missing-base-url"
    )
    .then_some(reason)
}

fn trace_metadata(
    request_id: &str,
    context: &DiagnosticContext,
    suite: Option<&str>,
    provider: Option<&str>,
    model: Option<&str>,
) -> Value {
    json!({
        "schemaVersion": 1, "runId": run_id(), "requestId": code(request_id),
        "traceId": context.trace_id.as_deref().map(code),
        "sessionId": context.conversation_id.as_deref().map(code),
        "messageId": context.message_id.as_deref().map(code),
        "suiteId": suite.map(code),
        "providerId": provider.map(code), "modelId": model.map(code),
        "appVersion": env!("CARGO_PKG_VERSION"), "pid": std::process::id(),
    })
}

fn capture_root(app: Option<&tauri::AppHandle>) -> Option<PathBuf> {
    app.and_then(|app| crate::profile::app_support::local_data_dir(app).ok())
        .map(|root| root.join("diagnostics/chat"))
        .filter(|_| {
            capture_enabled(
                cfg!(debug_assertions),
                std::env::var("ZPET_CHAT_DIAGNOSTICS").ok().as_deref(),
            )
        })
}

impl ChatTrace {
    pub(crate) fn new(
        app: &tauri::AppHandle,
        request_id: &str,
        context: DiagnosticContext,
        suite_id: Option<&str>,
        provider: &str,
        model: &str,
    ) -> Self {
        let root = capture_root(Some(app));
        Self::at_root(
            root.as_deref(),
            request_id,
            context,
            suite_id,
            provider,
            model,
        )
    }

    pub(crate) fn at_root(
        root: Option<&Path>,
        request_id: &str,
        context: DiagnosticContext,
        suite: Option<&str>,
        provider: &str,
        model: &str,
    ) -> Self {
        let metadata = trace_metadata(request_id, &context, suite, Some(provider), Some(model));
        let file = root.and_then(|root| prepare_file(root, request_id).ok());
        let trace = Self(Arc::new(Mutex::new(TraceState {
            metadata,
            started: Instant::now(),
            file,
            secrets: Vec::new(),
            sequence: 0,
            bytes: 0,
            capped: false,
            terminal: false,
            outcome: "interrupted",
            reply: String::new(),
            reply_bytes: 0,
        })));
        trace.write(
            "request-start",
            json!({"contentCapture": trace.detailed()}),
            false,
        );
        trace
    }

    pub(crate) async fn scope<F: std::future::Future>(&self, future: F) -> F::Output {
        CURRENT.scope(self.clone(), future).await
    }

    /// Operations have no renderer stream terminal. Close the same private
    /// request journal explicitly with a bounded, credential-free error shape.
    pub(super) fn finish_operation<T>(&self, result: &Result<T, super::types::AiNativeChatError>) {
        let data = match result {
            Ok(_) => json!({"outcome":"completed"}),
            Err(error) if error.kind == "cancelled" => json!({"outcome":"cancelled"}),
            Err(error) => json!({"outcome":"failed","causeCode":error.kind,
                "failureStage":error.failure_stage,"statusCode":error.status_code}),
        };
        self.write("request-end", data, true);
        self.retire_file();
    }

    fn detailed(&self) -> bool {
        self.0.lock().is_ok_and(|s| s.file.is_some())
    }

    /// Write the combined visible reply once, redacted, before the terminal event.
    fn flush_reply(&self) {
        let reply = self.0.lock().ok().and_then(|mut s| {
            if s.terminal || s.file.is_none() || s.reply_bytes == 0 { return None; }
            // The retained prefix can end inside an arbitrary provider credential.
            if s.reply_bytes > MAX_REPLY_BYTES {
                for secret in s.secrets.clone() {
                    if let Some(prefix) = (1..secret.len()).rev().filter(|n| secret.is_char_boundary(*n))
                        .find(|n| s.reply.ends_with(&secret[..*n])) {
                        let end = s.reply.len() - prefix;
                        s.reply.truncate(end);
                        s.reply.push_str("[redacted]");
                    }
                }
            }
            let data = json!({"text":std::mem::take(&mut s.reply),"originalBytes":s.reply_bytes,
                "omitted":s.reply_bytes > MAX_REPLY_BYTES,"reason":if s.reply_bytes > MAX_REPLY_BYTES { Some("reply-byte-limit") } else { None }});
            Some(data)
        });
        if let Some(reply) = reply {
            self.write("response-text", reply, false);
        }
    }

    fn retire_file(&self) {
        if let Ok(state) = self.0.lock() {
            if let Some(path) = &state.file {
                if let Ok(mut active) = ACTIVE_FILES.get_or_init(Default::default).lock() {
                    active.remove(path);
                }
            }
        }
    }

    pub(super) fn finish(&self, result: &Result<(), super::types::AiChatCommandError>) {
        self.flush_reply();
        let failed = result.as_ref().err();
        let outcome = self.0.lock().map(|s| s.outcome).unwrap_or("interrupted");
        self.write("request-end", match failed {
            Some(error) => json!({"outcome":"failed", "causeCode":error.kind, "failureStage":error.diagnostic_summary.failure_stage,
                "errorSource":error.source, "statusCode":error.diagnostic_summary.status_code}),
            None => json!({"outcome":outcome}),
        }, true);
        self.retire_file();
    }

    /// Hosted turns have no renderer stream terminal; the turn host closes the
    /// same private journal with the attempt's settled outcome and a bounded
    /// cause code. A stop reason names itself (user-stop, app-exit, ...).
    pub(crate) fn finish_turn(&self, outcome: &str, cause: Option<&str>) {
        self.flush_reply();
        let mut data = json!({"outcome": code(outcome)});
        if let Some(cause) = cause {
            data["causeCode"] = json!(code(cause));
        }
        self.write("request-end", data, true);
        self.retire_file();
    }

    fn write(&self, stage: &str, mut data: Value, terminal: bool) {
        let Ok(mut state) = self.0.lock() else { return };
        if state.terminal {
            return;
        }
        state.sequence += 1;
        state.terminal |= terminal;
        match stage {
            "completed" => state.outcome = "completed",
            "cancelled" => state.outcome = "cancelled",
            _ => {}
        }
        let mut event = state.metadata.clone();
        event["createdAt"] = json!(chrono::Utc::now().to_rfc3339());
        event["sequence"] = json!(state.sequence);
        event["stage"] = json!(code(stage));
        event["elapsedMs"] = json!(state.started.elapsed().as_millis() as u64);
        // This is a fixed routing fact, never provider text or an arbitrary error.
        if fallback_reason(stage, &data).is_none() {
            if let Some(object) = data.as_object_mut() {
                object.remove("fallbackReason");
            }
        }
        // Only explicit scalar facts enter ordinary diagnostics; bodies and error text
        // remain in the independent development journal.
        let mut summary = event.clone();
        for key in [
            "backend",
            "fallbackReason",
            "outcome",
            "causeCode",
            "failureStage",
            "errorSource",
            "statusCode",
            "contentCapture",
        ] {
            if let Some(value) = data
                .get(key)
                .filter(|v| v.is_boolean() || v.is_number() || v.is_string())
            {
                summary[key] = if let Some(s) = value.as_str() {
                    json!(code(s))
                } else {
                    value.clone()
                };
            }
        }
        if !matches!(
            stage,
            "request-assembled"
                | "request-body"
                | "response-body"
                | "stream-event"
                | "response-text"
                | "worker-diagnostic"
        ) {
            let severity = if data.get("outcome").and_then(Value::as_str) == Some("failed") {
                "error"
            } else {
                "info"
            };
            crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
                "ai-chat-request",
                severity,
                stage,
                None,
                Some(summary),
            );
        }
        let Some(path) = state.file.clone() else {
            return;
        };
        if state.capped && !terminal {
            return;
        }
        event["data"] = sanitize(data, &state.secrets, 0);
        let Ok(mut line) = serde_json::to_vec(&event) else {
            return;
        };
        if line.len() > MAX_ENTRY_BYTES {
            let original_bytes = line.len();
            event["data"] =
                json!({"omitted":true,"reason":"entry-byte-limit","originalBytes":original_bytes});
            line = serde_json::to_vec(&event).unwrap_or_default();
        }
        if state.bytes + line.len() as u64 + 1 > MAX_REQUEST_BYTES - TERMINAL_RESERVE && !terminal {
            state.capped = true;
            event["data"] = json!({"omitted":true,"reason":"request-byte-limit"});
            event["stage"] = json!("capture-limit");
            line = serde_json::to_vec(&event).unwrap_or_default();
        }
        line.push(b'\n');
        if state.bytes + line.len() as u64 > MAX_REQUEST_BYTES {
            return;
        }
        // Requests on different workers cannot race with retention or interleave writes.
        let Ok(_guard) = FILE_LOCK.lock() else { return };
        if let Ok(mut file) = private_open(&path, false) {
            if file.write_all(&line).is_ok() {
                state.bytes += line.len() as u64;
            }
        }
    }
}

// Accumulate once per request: no filesystem/SQLite write for each text delta.
// Redact the combined text at flush time so secrets split across chunks stay masked.
pub(super) fn reply_delta(delta: &str) {
    if delta.is_empty() {
        return;
    }
    let _ = CURRENT.try_with(|trace| {
        let first = if let Ok(mut state) = trace.0.lock() {
            let first = state.reply_bytes == 0;
            state.reply_bytes = state.reply_bytes.saturating_add(delta.len());
            if state.file.is_some() {
                let mut end = delta
                    .len()
                    .min(MAX_REPLY_BYTES.saturating_sub(state.reply.len()));
                while !delta.is_char_boundary(end) {
                    end -= 1;
                }
                state.reply.push_str(&delta[..end]);
            }
            first
        } else {
            false
        };
        if first {
            trace.write("first-output", json!({}), false);
        }
    });
}

pub(super) fn record(stage: &str, data: Value) {
    let _ = CURRENT.try_with(|trace| trace.write(stage, data, false));
}
/// Marks that an admitted hosted attempt is being dispatched. The trace opened
/// for the attempt already carries the admission identity; this stage separates
/// attempts that reached a worker from ones settled before dispatch.
pub(crate) fn record_hosted_dispatch(owner: &str) {
    record("hosted-dispatch", json!({"owner": owner}));
}
pub(super) fn is_detailed() -> bool {
    CURRENT.try_with(ChatTrace::detailed).unwrap_or(false)
}
pub(super) fn current() -> Option<ChatTrace> {
    CURRENT.try_with(Clone::clone).ok()
}
pub(super) fn current_request_id() -> Option<String> {
    CURRENT
        .try_with(|trace| {
            trace.0.lock().ok()?.metadata["requestId"]
                .as_str()
                .map(str::to_owned)
        })
        .ok()
        .flatten()
}
pub(super) async fn read_worker_stderr(
    stderr: tokio::process::ChildStderr,
    trace: Option<ChatTrace>,
) {
    use tokio::io::AsyncReadExt;
    let Some(trace) = trace else { return };
    trace.scope(async {
        let mut reader = stderr;
        let mut buffer = [0u8; 8192];
        let mut pending = Vec::new();
        let mut count = 0usize;
        loop {
            let Ok(size) = reader.read(&mut buffer).await else { break };
            if size == 0 { break; }
            count += size;
            if count > 1024 * 1024 { continue; } // Drain the pipe without retaining unbounded output.
            pending.extend_from_slice(&buffer[..size]);
            while let Some(end) = pending.iter().position(|b| *b == b'\n') {
                let line: Vec<_> = pending.drain(..=end).collect();
                let data = serde_json::from_slice::<Value>(&line).unwrap_or_else(|_| json!({"stage":"stderr","detail":String::from_utf8_lossy(&line)}));
                record("worker-diagnostic", data);
            }
            if pending.len() > 64 * 1024 {
                record("worker-diagnostic", json!({"stage":"stderr","detail":String::from_utf8_lossy(&pending),"truncated":true}));
                pending.clear();
            }
        }
        if !pending.is_empty() { record("worker-diagnostic", json!({"stage":"stderr","detail":String::from_utf8_lossy(&pending)})); }
        if count > 1024 * 1024 { record("worker-diagnostic", json!({"omitted":true,"reason":"stderr-byte-limit","originalBytes":count})); }
    }).await;
}
pub(super) fn register_secret(secret: &str) {
    if secret.is_empty() {
        return;
    }
    let _ = CURRENT.try_with(|trace| {
        if let Ok(mut state) = trace.0.lock() {
            if !state.secrets.iter().any(|v| v == secret) {
                state.secrets.push(secret.to_string());
            }
        }
    });
}

/// Identity an existing journal already carries for one attempt.
#[derive(Default)]
struct JournalIdentity {
    run_id: Option<String>,
    trace_id: Option<String>,
    session_id: Option<String>,
    message_id: Option<String>,
    suite_id: Option<String>,
    provider_id: Option<String>,
    model_id: Option<String>,
    started_at: Option<chrono::DateTime<chrono::Utc>>,
}

enum JournalSettlement {
    /// No open journal: capture disabled, pruned, or the previous host never opened one.
    Absent,
    /// The journal already holds a terminal event, so its database row exists too.
    Terminal,
    Settled(JournalIdentity),
}

/// Appends the terminal event of an attempt the previous host left open to the
/// journal it opened. The event reuses the journal's own run identity and next
/// sequence so one attempt stays one addressable request; a crash-truncated
/// final line is kept as its own line. Fixed outcomes and codes only.
fn settle_journal(
    root: &Path,
    request_id: &str,
    outcome: &str,
    cause: Option<&str>,
) -> JournalSettlement {
    let hash = format!("{:x}", Sha256::digest(request_id.as_bytes()));
    let name = format!("request-{}.jsonl", &hash[..24]);
    let mut path = None;
    for entry in match fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => return JournalSettlement::Absent,
    } {
        let Ok(entry) = entry else { continue };
        if entry.file_name().to_string_lossy().starts_with("run-")
            && entry.file_type().is_ok_and(|kind| kind.is_dir())
        {
            let candidate = entry.path().join(&name);
            if candidate.is_file() {
                path = Some(candidate);
                break;
            }
        }
    }
    let Some(path) = path else {
        return JournalSettlement::Absent;
    };
    // The previous host is gone; the lock only excludes this process's own
    // retention sweep, which never runs concurrently with an append.
    let Ok(_guard) = FILE_LOCK.lock() else {
        return JournalSettlement::Absent;
    };
    let Ok(text) = fs::read_to_string(&path) else {
        return JournalSettlement::Absent;
    };
    let mut identity = JournalIdentity::default();
    let mut sequence = 0u64;
    let mut terminal = false;
    for line in text.lines() {
        let Ok(event) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        if identity.run_id.is_none() && event["schemaVersion"] == 1 {
            identity.run_id = event["runId"].as_str().map(str::to_owned);
            identity.trace_id = event["traceId"].as_str().map(str::to_owned);
            identity.session_id = event["sessionId"].as_str().map(str::to_owned);
            identity.message_id = event["messageId"].as_str().map(str::to_owned);
            identity.suite_id = event["suiteId"].as_str().map(str::to_owned);
            identity.provider_id = event["providerId"].as_str().map(str::to_owned);
            identity.model_id = event["modelId"].as_str().map(str::to_owned);
            identity.started_at = event["createdAt"]
                .as_str()
                .and_then(|value| chrono::DateTime::parse_from_rfc3339(value).ok())
                .map(|value| value.with_timezone(&chrono::Utc));
        }
        sequence = sequence.max(event["sequence"].as_u64().unwrap_or(0));
        terminal |= event["stage"] == "request-end";
    }
    if terminal {
        return JournalSettlement::Terminal;
    }
    let Some(run_id) = identity.run_id.clone() else {
        // The journal never received its first event; leave it to retention.
        return JournalSettlement::Absent;
    };
    let elapsed_ms = identity
        .started_at
        .map(|started| (chrono::Utc::now() - started).num_milliseconds().max(0) as u64);
    let mut event = json!({
        "schemaVersion": 1, "runId": run_id, "requestId": code(request_id),
        "traceId": identity.trace_id, "sessionId": identity.session_id,
        "messageId": identity.message_id, "suiteId": identity.suite_id,
        "providerId": identity.provider_id, "modelId": identity.model_id,
        "createdAt": chrono::Utc::now().to_rfc3339(),
        "sequence": sequence + 1, "stage": "request-end",
    });
    if let Some(elapsed_ms) = elapsed_ms {
        event["elapsedMs"] = json!(elapsed_ms);
    }
    event["data"] = match cause {
        Some(cause) => json!({"outcome": outcome, "causeCode": code(cause)}),
        None => json!({"outcome": outcome}),
    };
    let Ok(mut line) = serde_json::to_vec(&event) else {
        return JournalSettlement::Absent;
    };
    // A crash can leave an unterminated final line; keep one event per line.
    if !text.is_empty() && !text.ends_with('\n') {
        line.insert(0, b'\n');
    }
    line.push(b'\n');
    let Ok(mut file) = private_open(&path, false) else {
        return JournalSettlement::Absent;
    };
    if file.write_all(&line).is_err() {
        return JournalSettlement::Absent;
    }
    JournalSettlement::Settled(identity)
}

/// Closes the evidence of a hosted attempt the previous host left open. The
/// private journal, when present, receives the terminal event under its
/// original run identity; the low-sensitivity database always records the
/// settlement so stopped and crash-settled attempts stay addressable by the
/// diagnostics CLI. Best-effort: a settlement never blocks the turn host.
pub(crate) fn settle_recovered_turn(
    app: Option<&tauri::AppHandle>,
    request_id: &str,
    context: DiagnosticContext,
    suite: Option<&str>,
    outcome: &str,
    cause: Option<&str>,
) {
    let settled = capture_root(app)
        .map(|root| settle_journal(&root, request_id, outcome, cause));
    let identity = match settled {
        Some(JournalSettlement::Terminal) => return,
        Some(JournalSettlement::Settled(identity)) => Some(identity),
        _ => None,
    };
    let mut summary = trace_metadata(
        request_id,
        &DiagnosticContext {
            trace_id: identity
                .as_ref()
                .and_then(|identity| identity.trace_id.clone())
                .or(context.trace_id),
            ..context
        },
        identity
            .as_ref()
            .and_then(|identity| identity.suite_id.as_deref())
            .or(suite),
        identity.as_ref().and_then(|identity| identity.provider_id.as_deref()),
        identity.as_ref().and_then(|identity| identity.model_id.as_deref()),
    );
    summary["createdAt"] = json!(chrono::Utc::now().to_rfc3339());
    summary["sequence"] = json!(1);
    summary["stage"] = json!("request-end");
    summary["outcome"] = json!(outcome);
    if let Some(cause) = cause {
        summary["causeCode"] = json!(code(cause));
    }
    let severity = if outcome == "failed" { "error" } else { "info" };
    crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
        "ai-chat-request",
        severity,
        "request-end",
        None,
        Some(summary),
    );
}

// Call before serializing image-bearing input; large base64 buffers never enter the journal.
pub(super) fn messages(messages: &[super::types::AiTextOnlyChatMessage]) -> Value {
    json!(messages.iter().map(|m| json!({"role":m.role, "content":m.content,
        "parts":m.parts.iter().map(|p| match p {
            super::types::AiChatMessagePart::Text {text} => json!({"type":"text","text":text}),
            super::types::AiChatMessagePart::Image {media_type,size_bytes,width,height,..} => json!({"type":"image","mediaType":media_type,"sizeBytes":size_bytes,"width":width,"height":height,"content":"[omitted]"}),
        }).collect::<Vec<_>>()
    })).collect::<Vec<_>>())
}

fn image_payload(value: &Value) -> bool {
    matches!(
        value.get("type").and_then(Value::as_str),
        Some("image" | "image_url" | "input_image" | "base64")
    ) || (value.get("data").is_some()
        && ["mime_type", "mimeType", "media_type"]
            .iter()
            .any(|key| value.get(key).is_some()))
}

fn sensitive_key(key: &str) -> bool {
    let key: String = key
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect();
    key.contains("apikey")
        || key.contains("authorization")
        || key.contains("password")
        || key.contains("secret")
        || key.contains("credential")
        || key.contains("cookie")
        || matches!(
            key.as_str(),
            "token" | "accesstoken" | "refreshtoken" | "idtoken"
        )
}

fn sanitize(value: Value, secrets: &[String], depth: usize) -> Value {
    if depth > 32 {
        return json!({"omitted":true,"reason":"depth-limit"});
    }
    if image_payload(&value) {
        return json!({"omitted":true,"reason":"image-content"});
    }
    match value {
        Value::Object(object) => Value::Object(
            object
                .into_iter()
                .map(|(key, value)| {
                    let replacement = if sensitive_key(&key) {
                        json!("[redacted]")
                    } else if matches!(
                        key.to_ascii_lowercase().as_str(),
                        "dataurl" | "imagedata" | "base64"
                    ) {
                        json!("[image omitted]")
                    } else {
                        sanitize(value, secrets, depth + 1)
                    };
                    let safe_key = match sanitize(Value::String(key), secrets, depth + 1) {
                        Value::String(key) => key,
                        _ => "[redacted key]".into(),
                    };
                    (safe_key, replacement)
                })
                .collect(),
        ),
        Value::Array(values) => Value::Array(
            values
                .into_iter()
                .map(|v| sanitize(v, secrets, depth + 1))
                .collect(),
        ),
        Value::String(mut text) => {
            for secret in secrets {
                text = text.replace(secret, "[redacted]");
            }
            // Sanitize embedded JSON bodies structurally as well as ordinary text.
            if let Ok(value) = serde_json::from_str::<Value>(&text) {
                if value.is_object() || value.is_array() {
                    return sanitize(value, secrets, depth + 1);
                }
            }
            static PATTERNS: OnceLock<Vec<regex::Regex>> = OnceLock::new();
            for pattern in PATTERNS.get_or_init(|| [
                r#"(?i)\bBearer\s+[^\s\"'<>;,]+"#,
                r#"\bsk[-_][A-Za-z0-9_-]{8,}"#,
                r#"(?i)\bdata:[^\s\"'<>]+"#,
                r#"(?i)\b(?:api[_-]?key|password|secret|access[_-]?token|refresh[_-]?token|authorization|cookie)[\"']?\s*[=:]\s*[\"']?[^\s\"'<>;,}&]+"#,
            ].into_iter().map(|p| regex::Regex::new(p).expect("constant redaction regex")).collect()) {
                text = pattern.replace_all(&text, "[redacted]").into_owned();
            }
            static URLS: OnceLock<regex::Regex> = OnceLock::new();
            text = URLS
                .get_or_init(|| regex::Regex::new(r#"https?://[^\s\"'<>]+"#).unwrap())
                .replace_all(&text, |caps: &regex::Captures| {
                    match reqwest::Url::parse(&caps[0]) {
                        Ok(mut url) => {
                            let _ = url.set_username("");
                            let _ = url.set_password(None);
                            url.set_query(None);
                            url.set_fragment(None);
                            url.to_string()
                        }
                        Err(_) => "[invalid URL]".into(),
                    }
                })
                .into_owned();
            // URL authentication and query parameters do not belong in request evidence.
            if let Ok(mut url) = reqwest::Url::parse(&text) {
                if matches!(url.scheme(), "http" | "https") {
                    let _ = url.set_username("");
                    let _ = url.set_password(None);
                    url.set_query(None);
                    url.set_fragment(None);
                    text = url.to_string();
                }
            }
            if text.len() > MAX_ENTRY_BYTES / 2 {
                let original_bytes = text.len();
                let preview: String = text.chars().take(64 * 1024).collect();
                json!({"preview":preview,"omitted":true,"reason":"string-byte-limit","originalBytes":original_bytes})
            } else {
                json!(text)
            }
        }
        other => other,
    }
}

fn private_dir(path: &Path) -> std::io::Result<()> {
    if fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
        return Err(std::io::ErrorKind::InvalidInput.into());
    }
    fs::create_dir_all(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}
fn private_open(path: &Path, create: bool) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).append(true).create_new(create);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
    }
    options.open(path)
}
fn prepare_file(root: &Path, request_id: &str) -> std::io::Result<PathBuf> {
    let _guard = FILE_LOCK.lock().map_err(|_| std::io::ErrorKind::Other)?;
    private_dir(root)?;
    if !prune(root, SystemTime::now())? {
        return Err(std::io::ErrorKind::StorageFull.into());
    }
    let guide = root.join("README.md");
    if !guide.exists() {
        private_open(&guide, true)?.write_all(GUIDE.as_bytes())?;
    }
    let directory = root.join(run_id());
    private_dir(&directory)?;
    let hash = format!("{:x}", Sha256::digest(request_id.as_bytes()));
    let path = directory.join(format!("request-{}.jsonl", &hash[..24]));
    private_open(&path, true)?;
    if let Ok(mut active) = ACTIVE_FILES.get_or_init(Default::default).lock() {
        active.insert(path.clone());
    }
    Ok(path)
}
fn prune(root: &Path, now: SystemTime) -> std::io::Result<bool> {
    let mut files = Vec::new();
    for directory in fs::read_dir(root)? {
        let directory = directory?;
        if !directory.file_type()?.is_dir()
            || !directory.file_name().to_string_lossy().starts_with("run-")
        {
            continue;
        }
        for entry in fs::read_dir(directory.path())? {
            let entry = entry?;
            if entry.file_type()?.is_file()
                && entry.path().extension().is_some_and(|e| e == "jsonl")
            {
                let meta = entry.metadata()?;
                files.push((meta.modified()?, meta.len(), entry.path()));
            }
        }
    }
    files.sort_by_key(|v| v.0);
    let active = ACTIVE_FILES
        .get_or_init(Default::default)
        .lock()
        .map_err(|_| std::io::ErrorKind::Other)?
        .clone();
    // Count each active file at its complete budget, rather than double-counting
    // its existing bytes and reserving another full budget.
    let mut total = files
        .iter()
        .map(|v| {
            if active.contains(&v.2) {
                MAX_REQUEST_BYTES
            } else {
                v.1
            }
        })
        .sum::<u64>();
    let mut count = files.len();
    for (modified, bytes, path) in files {
        if now.duration_since(modified).unwrap_or_default() > RETENTION
            || total > MAX_TOTAL_BYTES - MAX_REQUEST_BYTES
            || count >= MAX_FILES
        {
            if active.contains(&path) {
                continue;
            }
            fs::remove_file(path)?;
            total = total.saturating_sub(bytes);
            count = count.saturating_sub(1);
        }
    }
    for directory in fs::read_dir(root)? {
        let directory = directory?;
        if directory.file_type()?.is_dir()
            && directory.file_name().to_string_lossy().starts_with("run-")
        {
            let _ = fs::remove_dir(directory.path());
        }
    }
    Ok(count < MAX_FILES && total + MAX_REQUEST_BYTES <= MAX_TOTAL_BYTES)
}

impl Drop for TraceState {
    fn drop(&mut self) {
        if let Some(path) = &self.file {
            if let Ok(mut active) = ACTIVE_FILES.get_or_init(Default::default).lock() {
                active.remove(path);
            }
        }
    }
}

#[cfg(test)]
mod tests;
