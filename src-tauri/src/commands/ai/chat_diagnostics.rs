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
use tauri::Manager;

const MAX_ENTRY_BYTES: usize = 768 * 1024;
const MAX_REQUEST_BYTES: u64 = 4 * 1024 * 1024;
const TERMINAL_RESERVE: u64 = 8 * 1024;
const MAX_REPLY_BYTES: usize = 256 * 1024;
const MAX_TOTAL_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FILES: usize = 200;
const RETENTION: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const GUIDE: &str = include_str!("chat_diagnostics_guide.md");
static RUN_ID: OnceLock<String> = OnceLock::new();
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
pub(super) struct ChatTrace(Arc<Mutex<TraceState>>);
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

fn run_id() -> &'static str {
    RUN_ID.get_or_init(|| {
        format!(
            "run-{}-{}",
            chrono::Utc::now().timestamp_millis(),
            std::process::id()
        )
    })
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

impl ChatTrace {
    pub(super) fn new(
        app: &tauri::AppHandle,
        request_id: &str,
        context: DiagnosticContext,
        suite_id: Option<&str>,
        provider: &str,
        model: &str,
    ) -> Self {
        let root = app
            .path()
            .app_local_data_dir()
            .ok()
            .map(|p| p.join("diagnostics/chat"));
        let enabled = capture_enabled(
            cfg!(debug_assertions),
            std::env::var("ZPET_CHAT_DIAGNOSTICS").ok().as_deref(),
        );
        Self::at_root(
            root.as_deref().filter(|_| enabled),
            request_id,
            context,
            suite_id,
            provider,
            model,
        )
    }

    pub(super) fn at_root(
        root: Option<&Path>,
        request_id: &str,
        context: DiagnosticContext,
        suite: Option<&str>,
        provider: &str,
        model: &str,
    ) -> Self {
        let metadata = json!({
            "schemaVersion": 1, "runId": run_id(), "requestId": code(request_id),
            "traceId": context.trace_id.as_deref().map(code),
            "sessionId": context.conversation_id.as_deref().map(code),
            "messageId": context.message_id.as_deref().map(code),
            "suiteId": suite.map(code), "providerId": code(provider), "modelId": code(model),
            "appVersion": env!("CARGO_PKG_VERSION"), "pid": std::process::id(),
        });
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

    pub(super) async fn scope<F: std::future::Future>(&self, future: F) -> F::Output {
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
        if let Ok(state) = self.0.lock() {
            if let Some(path) = &state.file {
                if let Ok(mut active) = ACTIVE_FILES.get_or_init(Default::default).lock() {
                    active.remove(path);
                }
            }
        }
    }

    fn detailed(&self) -> bool {
        self.0.lock().is_ok_and(|s| s.file.is_some())
    }

    pub(super) fn finish(&self, result: &Result<(), super::types::AiChatCommandError>) {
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
        let failed = result.as_ref().err();
        let outcome = self.0.lock().map(|s| s.outcome).unwrap_or("interrupted");
        self.write("request-end", match failed {
            Some(error) => json!({"outcome":"failed", "causeCode":error.kind, "failureStage":error.diagnostic_summary.failure_stage,
                "errorSource":error.source, "statusCode":error.diagnostic_summary.status_code}),
            None => json!({"outcome":outcome}),
        }, true);
        if let Ok(state) = self.0.lock() {
            if let Some(path) = &state.file {
                if let Ok(mut active) = ACTIVE_FILES.get_or_init(Default::default).lock() {
                    active.remove(path);
                }
            }
        }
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

// Omit provider-specific image containers before cloning a transport payload.
pub(super) fn without_images(value: &Value) -> Value {
    if image_payload(value) {
        return json!({"omitted":true,"reason":"image-content"});
    }
    match value {
        Value::Object(object) => Value::Object(
            object
                .iter()
                .map(|(key, value)| (key.clone(), without_images(value)))
                .collect(),
        ),
        Value::Array(values) => Value::Array(values.iter().map(without_images).collect()),
        Value::String(text) if text.starts_with("data:") => {
            json!({"omitted":true,"reason":"image-content"})
        }
        other => other.clone(),
    }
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
