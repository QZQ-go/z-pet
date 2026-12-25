use super::chat_diagnostics;
use super::messages::{ai_chat_message_parts, ai_chat_message_text_content};
use super::routing::normalize_openai_compatible_base_url;
use super::types::{
    AiChatMessagePart, AiModelRequestOptions, AiNativeChatError, AiTextOnlyChatMessage,
    OpenAiCompatibleChatResult,
};
use crate::commands::assistant::ImagePayload;
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout};

// v9 adds optional model context and output limits to the worker request.
// v10 adds reasoning intensity. v11 expands the bounded reasoning levels and
// adds manual mappings, toggle and budget. v12 carries the host-assigned Pi
// session identity. v13 lets the session binding mark the suite's main chat
// (`companion`), which the worker compacts by capacity instead of by model
// window (ZP-2026-0226). Native, worker and runtime manifest must move
// together (`ops/pi/protocol-versions.mjs`).
pub(in crate::commands) const WORKER_PROTOCOL_VERSION: u8 = 13;
pub(super) const MAX_REQUEST_BYTES: usize = 512 * 1024;
pub(super) const MAX_REQUEST_MESSAGES: usize = 128;
const MAX_FRAME_BYTES: u64 = 64 * 1024;
// Tool arguments can contain 256 KiB of text; JSON escaping expands it up to sixfold.
const MAX_TOOL_FRAME_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TOOL_RESULT_BYTES: usize = 64 * 1024;
// One delivered image rides the tool-result frame beside the JSON envelope.
const MAX_TOOL_IMAGE_FRAME_BYTES: usize = 8 * 1024 * 1024 + 4096;
const MAX_IMAGE_RESULT_NUMBER: u64 = 512 * 1024 * 1024;
const MAX_WORK_CALLS: usize = 64;
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
// Also bound the number of small frames in slow streams and tool-heavy turns.
const MAX_FRAMES: usize = 65536;
const CATALOG_PROTOCOL_VERSION: u8 = 7;
const MAX_CATALOG_RESPONSE_BYTES: usize = 1024 * 1024;
const OPERATION_PROTOCOL_VERSION: u8 = super::pi_runtime::OPERATION_PROTOCOL_VERSION;
const MAX_OPERATION_REQUEST_BYTES: usize = 64 * 1024;
const MAX_OPERATION_FRAME_BYTES: u64 = 64 * 1024;
const MAX_OPERATION_RESPONSE_BYTES: usize = 2 * MAX_OPERATION_FRAME_BYTES as usize;
const OPERATION_READY_TIMEOUT: Duration = Duration::from_secs(5);
const OPERATION_QUERY_TIMEOUT: Duration = Duration::from_secs(5);

struct OperationChild {
    child: Option<Child>,
    stderr_task: Option<tokio::task::JoinHandle<()>>,
}

async fn drain_operation_stderr(task: Option<tokio::task::JoinHandle<()>>) {
    if let Some(mut task) = task {
        if tokio::time::timeout(Duration::from_millis(100), &mut task)
            .await
            .is_err()
        {
            task.abort();
            let _ = task.await;
        }
    }
}

impl Drop for OperationChild {
    fn drop(&mut self) {
        // A cancelled command must both kill/reap its worker and stop its reader.
        let child = self.child.take();
        let stderr_task = self.stderr_task.take();
        if child.is_none() && stderr_task.is_none() {
            return;
        }
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            handle.spawn(async move {
                if let Some(mut child) = child {
                    let _ = tokio::time::timeout(Duration::from_secs(1), child.kill()).await;
                }
                drain_operation_stderr(stderr_task).await;
            });
        } else {
            if let Some(mut child) = child {
                let _ = child.start_kill();
            }
            if let Some(task) = stderr_task {
                task.abort();
            }
        }
    }
}

impl OperationChild {
    fn child_mut(&mut self) -> Result<&mut Child, AiNativeChatError> {
        self.child.as_mut().ok_or_else(unavailable)
    }

    async fn finish(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = tokio::time::timeout(Duration::from_secs(1), child.kill()).await;
        }
        drain_operation_stderr(self.stderr_task.take()).await;
    }
}

pub(super) fn selected(provider: &str, model: &str, format: &str, base: Option<&str>) -> bool {
    super::pi_runtime::enabled() && supports_route(provider, model, format, base)
}

pub(super) fn supports_request(
    provider: &str,
    format: &str,
    tools: bool,
    messages: &[AiTextOnlyChatMessage],
) -> bool {
    // ZP-2026-0158 D: image turns join assistant tasks on image-capable
    // routes. The projection keeps attachment identity, budgets and
    // diagnostics elision (see request_with_route), so this gate only
    // mirrors the route capability instead of rejecting images outright.
    if tools {
        return false;
    }
    let has_images = messages.iter().any(|message| {
        message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
    });
    !has_images || supports_image_route(provider, format)
}

/// ZP-2026-0129 default switch: every supported wire format may carry image
/// parts. The worker maps provider-neutral image parts onto each protocol
/// (anthropic base64 blocks, openai image_url / input_image, gemini
/// inlineData), so no preset family keeps a private image transport.
pub(super) fn supports_image_route(_provider: &str, _format: &str) -> bool {
    true
}

pub(super) fn supports_chat_request(
    provider: &str,
    format: &str,
    tools: bool,
    messages: &[AiTextOnlyChatMessage],
) -> bool {
    if tools {
        return false;
    }
    let has_images = messages.iter().any(|message| {
        message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
    });
    !has_images || supports_image_route(provider, format)
}

pub(super) fn supports_route(
    provider: &str,
    model: &str,
    format: &str,
    base: Option<&str>,
) -> bool {
    // The openai-compatible connection accepts every wire format, including
    // the single-model A/G protocol overrides. The branded presets stay on
    // their own protocol family so a preset never silently changes protocol.
    let provider_format_supported = match (provider, format) {
        (
            "openai-compatible",
            "openai-chat-completions"
            | "openai-responses"
            | "anthropic-messages"
            | "gemini-generate-content",
        ) => true,
        ("openai" | "openrouter", "openai-chat-completions" | "openai-responses") => true,
        ("anthropic", "anthropic-messages") => true,
        ("gemini", "gemini-generate-content") => true,
        _ => false,
    };
    // The Anthropic / Gemini official profiles have implicit default roots, so
    // an absent base URL still resolves. OpenAI-family roots stay explicit:
    // that includes the single-model A/G overrides on an openai-compatible
    // connection, which always carry a user-provided compatible root.
    let base_supported = if matches!(provider, "anthropic" | "gemini") {
        normalized_pi_route_base_url(provider, format, base)
            .and_then(|base| reqwest::Url::parse(&base).ok())
            .is_some_and(|url| valid_pi_route_url(&url))
    } else {
        normalize_openai_compatible_base_url(base.map(str::to_string))
            .as_deref()
            .and_then(|base| reqwest::Url::parse(base).ok())
            .is_some_and(|url| valid_pi_route_url(&url))
    };
    provider_format_supported && !model.trim().is_empty() && base_supported
}

fn valid_pi_route_url(url: &reqwest::Url) -> bool {
    matches!(url.scheme(), "https" | "http")
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
}

/// Normalize a route base URL for the Pi worker. OpenAI-family roots keep the
/// explicit-only rule; the Anthropic / Gemini official profiles substitute
/// their documented default roots (still in z-pet's saved `/v1`-style form —
/// the worker applies the endpoint-profile conversion before the SDK sees it).
pub(super) fn normalized_pi_route_base_url(
    provider: &str,
    format: &str,
    base: Option<&str>,
) -> Option<String> {
    match (provider, format) {
        ("anthropic", "anthropic-messages") => Some(
            super::routing::normalize_anthropic_messages_base_url(base.map(str::to_string)),
        ),
        ("gemini", "gemini-generate-content") => Some(
            super::routing::normalize_gemini_generate_content_base_url(base.map(str::to_string)),
        ),
        _ => normalize_openai_compatible_base_url(base.map(str::to_string)),
    }
}

pub(super) async fn model_catalog(
    request_id: &str,
    provider_id: &str,
    service_preset_id: Option<&str>,
    api_format: Option<&str>,
    base_url: Option<&str>,
    model_id: Option<&str>,
    cursor: Option<&str>,
) -> Result<Value, AiNativeChatError> {
    let (node, script) = super::pi_runtime::resolve_catalog().await?;
    let mut command = super::pi_runtime::clean_command(&node);
    command
        .arg(script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let child = command
        .spawn()
        .map_err(|_| AiNativeChatError::with_stage("pi-spawn-failed", "worker-start"))?;
    let mut process = OperationChild {
        child: Some(child),
        stderr_task: None,
    };
    let mut payload = json!({
        "version": CATALOG_PROTOCOL_VERSION,
        "requestId": request_id,
        "operation": "catalog-list",
        "providerId": provider_id,
        "servicePresetId": service_preset_id,
        "apiFormat": api_format,
        "baseURL": base_url,
        "modelId": model_id,
        "cursor": cursor,
    });
    // The worker contract distinguishes omitted optional fields from null;
    // do not send credential/profile options that the caller did not provide.
    if let Some(object) = payload.as_object_mut() {
        object.retain(|_, value| !value.is_null());
    }
    let mut stdin = process.child_mut()?.stdin.take().ok_or_else(unavailable)?;
    let bytes = serde_json::to_vec(&payload).map_err(|_| unavailable())?;
    stdin.write_all(&bytes).await.map_err(|_| unavailable())?;
    stdin.write_all(b"\n").await.map_err(|_| unavailable())?;
    stdin.shutdown().await.map_err(|_| unavailable())?;
    // ChildStdin::shutdown does not close the Unix pipe; the worker requires EOF.
    drop(stdin);
    let stdout = process.child_mut()?.stdout.take().ok_or_else(unavailable)?;
    let mut output = Vec::new();
    tokio::time::timeout(
        Duration::from_secs(10),
        stdout
            .take((MAX_CATALOG_RESPONSE_BYTES + 1) as u64)
            .read_to_end(&mut output),
    )
    .await
    .map_err(|_| AiNativeChatError::new("request-timeout"))?
    .map_err(|_| unavailable())?;
    let status = process
        .child_mut()?
        .wait()
        .await
        .map_err(|_| unavailable())?;
    // The worker is already reaped; avoid spawning a second kill/reap task in
    // OperationChild::drop on the normal success and clean-error paths.
    process.child = None;
    if !status.success() || output.len() > MAX_CATALOG_RESPONSE_BYTES {
        return Err(unavailable());
    }
    let text = String::from_utf8(output).map_err(|_| unavailable())?;
    let frames = text
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(serde_json::from_str::<Value>)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| unavailable())?;
    if frames.len() != 2 {
        return Err(AiNativeChatError::with_stage(
            "pi-frame-invalid",
            "worker-protocol",
        ));
    }
    let ready = &frames[0];
    let frame = &frames[1];
    if ready["version"] != CATALOG_PROTOCOL_VERSION
        || ready["event"]["type"] != "ready"
        || !ready["event"]["sdk"].is_string()
        || !ready["event"]["node"].is_string()
        || frame["version"] != CATALOG_PROTOCOL_VERSION
        || frame["event"]["type"] != "operation-result"
        || frame["event"]["operation"] != "catalog-list"
        || frame["event"]["requestId"] != request_id
        || !frame["event"]["result"].is_object()
    {
        return Err(AiNativeChatError::with_stage(
            "pi-frame-invalid",
            "worker-protocol",
        ));
    }
    Ok(frame["event"]["result"].clone())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OperationFrame {
    version: u8,
    event: OperationEvent,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum OperationEvent {
    Ready {
        sdk: String,
        node: String,
    },
    OperationResult {
        #[serde(rename = "requestId")]
        request_id: String,
        operation: String,
        result: Value,
    },
    Error {
        #[serde(rename = "requestId")]
        request_id: String,
        operation: String,
        kind: String,
        status: Option<u16>,
    },
}

fn operation_protocol_error() -> AiNativeChatError {
    AiNativeChatError::with_stage("pi-frame-invalid", "worker-protocol")
}

fn parse_operation_frame(bytes: &[u8], limit: usize) -> Result<OperationFrame, AiNativeChatError> {
    if bytes.len() > limit || bytes.last() != Some(&b'\n') {
        return Err(operation_protocol_error());
    }
    let frame: OperationFrame =
        serde_json::from_slice(bytes).map_err(|_| operation_protocol_error())?;
    if frame.version != OPERATION_PROTOCOL_VERSION {
        return Err(operation_protocol_error());
    }
    Ok(frame)
}

fn validate_operation_ready(bytes: &[u8]) -> Result<(), AiNativeChatError> {
    match parse_operation_frame(bytes, MAX_OPERATION_FRAME_BYTES as usize)?.event {
        OperationEvent::Ready { sdk, node }
            if sdk == super::pi_runtime::SDK_VERSION
                && super::pi_runtime::supported_version(&format!("v{node}")) =>
        {
            Ok(())
        }
        _ => Err(operation_protocol_error()),
    }
}

fn parse_operation_output(
    output: &[u8],
    request_id: &str,
    operation: &str,
) -> Result<Value, AiNativeChatError> {
    let frames = output
        .split_inclusive(|byte| *byte == b'\n')
        .collect::<Vec<_>>();
    if frames.len() != 2 {
        return Err(operation_protocol_error());
    }
    validate_operation_ready(frames[0])?;
    match parse_operation_frame(frames[1], operation_frame_limit(operation))?.event {
        OperationEvent::OperationResult {
            request_id: frame_request_id,
            operation: frame_operation,
            result,
        } if frame_request_id == request_id
            && frame_operation == operation
            && result.is_object() =>
        {
            Ok(result)
        }
        OperationEvent::Error {
            request_id: frame_request_id,
            operation: frame_operation,
            kind,
            status,
        } if frame_request_id == request_id
            && frame_operation == operation
            && matches!(
                kind.as_str(),
                "missing-credential"
                    | "missing-base-url"
                    | "invalid-credential"
                    | "provider-unavailable"
                    | "model-unavailable"
                    | "rate-limited"
                    | "request-timeout"
                    | "unsupported-capability"
                    | "pi-node-missing"
                    | "pi-node-invalid"
                    | "pi-node-version"
                    | "pi-runtime-invalid"
                    | "pi-config-invalid"
                    | "unknown"
            ) =>
        {
            if status.is_some_and(|value| !(100..=599).contains(&value)) {
                return Err(operation_protocol_error());
            }
            Err(AiNativeChatError {
                kind,
                status_code: status,
                failure_stage: "worker-execution".to_string(),
            })
        }
        _ => Err(operation_protocol_error()),
    }
}

async fn run_operation_worker(
    request_id: &str,
    operation: &str,
    worker_name: &str,
    payload: Value,
) -> Result<Value, AiNativeChatError> {
    let (node, script) = super::pi_runtime::resolve_operation_worker(worker_name).await?;
    run_operation_worker_at(&node, &script, request_id, operation, payload).await
}

async fn run_operation_worker_at(
    node: &Path,
    script: &Path,
    request_id: &str,
    operation: &str,
    payload: Value,
) -> Result<Value, AiNativeChatError> {
    let bytes = serde_json::to_vec(&payload).map_err(|_| unavailable())?;
    let is_fork = operation == "fork-session";
    let request_limit = if is_fork {
        FORK_OPERATION_BYTE_LIMIT
    } else {
        MAX_OPERATION_REQUEST_BYTES
    };
    if bytes.len() > request_limit {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    if let Some(key) = payload["apiKey"].as_str() {
        chat_diagnostics::register_secret(key);
    }
    chat_diagnostics::record("backend-selected", json!({"backend":"pi"}));
    chat_diagnostics::record("operation-start", json!({"operation":operation}));
    if !is_fork && chat_diagnostics::is_detailed() {
        chat_diagnostics::record("request-assembled", payload.clone());
    }
    let mut command = super::pi_runtime::clean_command(node);
    command.arg(script);
    if is_fork {
        command.arg("--fork-session");
    }
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(
        if chat_diagnostics::is_detailed() {
            Stdio::piped()
        } else {
            Stdio::null()
        },
    );
    if chat_diagnostics::is_detailed() {
        command.env("ZPET_CHAT_DIAGNOSTICS", "detailed");
    }
    let mut child = command.spawn().map_err(|error| {
        chat_diagnostics::record("worker-start-error", json!({"detail":error.to_string()}));
        AiNativeChatError::with_stage("pi-spawn-failed", "worker-start")
    })?;
    chat_diagnostics::record("worker-started", json!({"childPid":child.id()}));
    let stderr_task = child.stderr.take().map(|stderr| {
        tokio::spawn(chat_diagnostics::read_worker_stderr(
            stderr,
            chat_diagnostics::current(),
        ))
    });
    let mut process = OperationChild {
        child: Some(child),
        stderr_task,
    };
    let result = async {
        let stdout = process.child_mut()?.stdout.take().ok_or_else(unavailable)?;
        let mut stdout = BufReader::new(stdout);
        let mut output = Vec::new();
        tokio::time::timeout(
            OPERATION_READY_TIMEOUT,
            (&mut stdout)
                .take(MAX_OPERATION_FRAME_BYTES + 1)
                .read_until(b'\n', &mut output),
        )
        .await
        .map_err(|_| AiNativeChatError::with_stage("request-timeout", "worker-start"))?
        .map_err(|_| unavailable())?;
        validate_operation_ready(&output)?;
        chat_diagnostics::record("worker-ready", json!({"operation":operation}));
        let mut stdin = process.child_mut()?.stdin.take().ok_or_else(unavailable)?;
        let execution_timeout = if matches!(operation, "probe" | "fork-session") {
            Duration::from_secs(30)
        } else {
            OPERATION_QUERY_TIMEOUT
        };
        let status = tokio::time::timeout(execution_timeout, async {
            stdin.write_all(&bytes).await.map_err(|_| unavailable())?;
            stdin.write_all(b"\n").await.map_err(|_| unavailable())?;
            stdin.shutdown().await.map_err(|_| unavailable())?;
            drop(stdin);
            let response_limit = if is_fork {
                FORK_OPERATION_BYTE_LIMIT + MAX_OPERATION_FRAME_BYTES as usize
            } else {
                MAX_OPERATION_RESPONSE_BYTES
            };
            let remaining = response_limit.saturating_sub(output.len());
            stdout
                .take((remaining + 1) as u64)
                .read_to_end(&mut output)
                .await
                .map_err(|_| unavailable())?;
            if output.len() > response_limit {
                return Err(operation_protocol_error());
            }
            process.child_mut()?.wait().await.map_err(|_| unavailable())
        })
        .await
        .map_err(|_| AiNativeChatError::with_stage("request-timeout", "worker-execution"))??;
        process.child = None; // Reaped normally; finish only needs the stderr drain.
        chat_diagnostics::record("worker-exit", json!({"exitCode":status.code()}));
        match (
            parse_operation_output(&output, request_id, operation),
            status.code(),
        ) {
            (Ok(result), Some(0)) => Ok(result),
            (Ok(_), _) => Err(operation_protocol_error()),
            (Err(error), Some(1)) if error.failure_stage == "worker-execution" => Err(error),
            (Err(error), _) if error.failure_stage == "worker-execution" => {
                Err(operation_protocol_error())
            }
            (Err(error), _) => Err(error),
        }
    }
    .await;
    process.finish().await;
    chat_diagnostics::record(
        "operation-end",
        match &result {
            Ok(_) => json!({"operation":operation,"outcome":"completed"}),
            Err(error) => {
                json!({"operation":operation,"outcome":"failed","causeCode":error.kind,"failureStage":error.failure_stage,"statusCode":error.status_code})
            }
        },
    );
    result
}

const FORK_OPERATION_BYTE_LIMIT: usize = 64 * 1024 * 1024;

fn operation_frame_limit(operation: &str) -> usize {
    if operation == "fork-session" {
        FORK_OPERATION_BYTE_LIMIT
    } else {
        MAX_OPERATION_FRAME_BYTES as usize
    }
}

pub(crate) async fn prepare_session_fork(
    request_id: &str,
    mut payload: Value,
) -> Result<Value, String> {
    let (node, script) = super::pi_runtime::resolve_session_worker()
        .await
        .map_err(|error| error.kind)?;
    payload["version"] = json!(OPERATION_PROTOCOL_VERSION);
    payload["requestId"] = json!(request_id);
    payload["operation"] = json!("fork-session");
    run_operation_worker_at(&node, &script, request_id, "fork-session", payload)
        .await
        .map_err(|error| format!("hosted-fork-worker-{}", error.kind))
}

/// Run the Pi auth-status operation. A key, when present, is scoped to this
/// one worker stdin request and never appears in the result or diagnostics.
pub(super) async fn auth_status(
    request_id: &str,
    provider_id: &str,
    service_preset_id: Option<&str>,
    api_format: Option<&str>,
    base_url: Option<&str>,
    model_id: Option<&str>,
    credential_policy: &str,
    credential_status: &str,
    api_key: Option<&str>,
) -> Result<Value, AiNativeChatError> {
    if request_id.trim() != request_id
        || request_id.is_empty()
        || request_id.len() > 128
        || provider_id.trim().is_empty()
        || provider_id.len() > 128
        || !matches!(credential_policy, "required" | "optional" | "none")
        || !matches!(credential_status, "configured" | "missing" | "unavailable")
        || api_key.is_some_and(|value| value.len() > 4096)
    {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let mut payload = json!({
        "version": OPERATION_PROTOCOL_VERSION,
        "requestId": request_id,
        "operation": "auth-status",
        "providerId": provider_id,
        "credentialPolicy": credential_policy,
        "credentialStatus": credential_status,
    });
    let object = payload.as_object_mut().expect("auth-status payload object");
    for (key, value) in [
        ("servicePresetId", service_preset_id),
        ("apiFormat", api_format),
        ("baseURL", base_url),
        ("modelId", model_id),
    ] {
        if let Some(value) = value.filter(|value| !value.trim().is_empty()) {
            object.insert(key.to_string(), Value::String(value.to_string()));
        }
    }
    if let Some(api_key) = api_key {
        object.insert("apiKey".to_string(), Value::String(api_key.to_string()));
    }
    if matches!(
        api_format,
        Some("openai-chat-completions" | "openai-responses")
    ) {
        if let Some(base) = normalize_openai_compatible_base_url(base_url.map(str::to_string)) {
            object.insert("baseURL".to_string(), Value::String(base));
        }
    } else if provider_id == "anthropic"
        && api_format.is_some_and(|value| value == "anthropic-messages")
    {
        object.insert(
            "baseURL".to_string(),
            Value::String(super::routing::normalize_anthropic_messages_base_url(
                base_url.map(str::to_string),
            )),
        );
    } else if provider_id == "gemini"
        && api_format.is_some_and(|value| value == "gemini-generate-content")
    {
        object.insert(
            "baseURL".to_string(),
            Value::String(super::routing::normalize_gemini_generate_content_base_url(
                base_url.map(str::to_string),
            )),
        );
    }
    let result =
        run_operation_worker(request_id, "auth-status", "auth-status-worker.mjs", payload).await?;
    if !matches!(
        result["status"].as_str(),
        Some("configured" | "missing" | "unavailable")
    ) || !matches!(result["authType"].as_str(), Some("api-key" | "keyless"))
        || !matches!(
            result["source"].as_str(),
            Some("connection" | "none" | "unavailable")
        )
        || !result["binding"].is_object()
        || result.as_object().map_or(true, |object| {
            object.keys().any(|key| {
                !matches!(
                    key.as_str(),
                    "status" | "authType" | "source" | "binding" | "reason"
                )
            })
        })
    {
        return Err(operation_protocol_error());
    }
    Ok(result)
}

/// Run the fixed, no-tool, 16-token Pi generation probe. The API key is scoped
/// to this one worker request and never appears in the result or diagnostics.
pub(super) async fn probe(
    request_id: &str,
    provider_id: &str,
    service_preset_id: Option<&str>,
    api_format: Option<&str>,
    credential_policy: Option<&str>,
    base_url: &str,
    model: &str,
    api_key: &str,
) -> Result<Value, AiNativeChatError> {
    if request_id.trim() != request_id
        || request_id.is_empty()
        || request_id.len() > 128
        || provider_id.trim().is_empty()
        || credential_policy.is_some_and(|value| !matches!(value, "required" | "optional" | "none"))
        || model.trim().is_empty()
        || api_key.len() > 4096
    {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    // The Anthropic / Gemini official profiles substitute their default roots
    // when the caller has no saved base URL; OpenAI-family roots stay required.
    let base_url = if provider_id == "anthropic"
        && api_format.map_or(true, |value| value == "anthropic-messages")
    {
        super::routing::normalize_anthropic_messages_base_url(Some(base_url.to_string()))
    } else if provider_id == "gemini"
        && api_format.map_or(true, |value| value == "gemini-generate-content")
    {
        super::routing::normalize_gemini_generate_content_base_url(Some(base_url.to_string()))
    } else {
        normalize_openai_compatible_base_url(Some(base_url.to_string()))
            .ok_or_else(super::routing::missing_openai_base_url_error)?
    };
    let mut payload = json!({
        "version": OPERATION_PROTOCOL_VERSION,
        "requestId": request_id,
        "operation": "probe",
        "providerId": provider_id,
        "baseURL": base_url,
        "model": model,
        "apiKey": api_key,
    });
    let object = payload.as_object_mut().expect("probe payload object");
    for (key, value) in [
        ("servicePresetId", service_preset_id),
        ("apiFormat", api_format),
        ("credentialPolicy", credential_policy),
    ] {
        if let Some(value) = value.filter(|value| !value.trim().is_empty()) {
            object.insert(key.to_string(), Value::String(value.to_string()));
        }
    }
    let result = run_operation_worker(request_id, "probe", "probe-worker.mjs", payload).await?;
    if result["status"] != "completed"
        || result["hasAssistantText"] != true
        || result.as_object().map_or(true, |object| object.len() != 2)
    {
        return Err(operation_protocol_error());
    }
    Ok(result)
}

pub(super) const FILE_TOOL_NAMES: &[&str] = &[
    "read",
    "write",
    "edit",
    "bash",
    "grep",
    "find",
    "ls",
    "list_directory",
    "search_text",
    "read_text_file",
    "create_text_file",
    "update_text_file",
    // Image tools share the work-tool budget and the file broker's read
    // authorization (ZP-2026-0159). Declared to the worker only when the
    // route's imageTools flag is set.
    "view_image",
    "analyze_image",
];

pub(super) const APP_TOOL_NAMES: &[&str] = crate::commands::assistant::app_tools::APP_TOOL_NAMES;
const PROCESS_TOOL_NAMES: &[&str] = &["exec_start", "write_stdin"];
const IMAGE_MATERIAL_TOOL_NAMES: &[&str] = &["image_import", "image_crop"];
const WEB_FETCH_TOOL_NAME: &str = "web_fetch";
const MAX_APP_CALLS: usize = 16;

/// Tool families admitted for one native request. The worker receives the same
/// capabilities that its replies are checked against.
#[derive(Clone, Copy, Default)]
pub(super) struct TurnToolCapabilities {
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    image_tools: bool,
    image_analysis: bool,
}

impl TurnToolCapabilities {
    pub(super) fn for_chat_turn(
        owner: &str,
        has_task: bool,
        pet_feedback: bool,
        supports_vision: bool,
        has_analysis_route: bool,
    ) -> Self {
        let companion = matches!(owner, "pet-chat" | "pet-quick-input");
        let file_tools = companion && has_task;
        Self {
            file_tools,
            pet_feedback: companion && pet_feedback,
            app_tools: file_tools,
            image_tools: file_tools && supports_vision,
            image_analysis: file_tools && has_analysis_route,
        }
    }

    pub(super) fn has_app_tools(self) -> bool {
        self.app_tools
    }

    fn allows_daily_tools(self) -> bool {
        self.file_tools && self.app_tools
    }

    fn allows_tool(self, name: &str) -> bool {
        match name {
            "suggest_pet_action" => self.pet_feedback,
            "web_search" => self.file_tools,
            "view_image" => self.image_tools,
            "analyze_image" => self.image_analysis,
            _ if PROCESS_TOOL_NAMES.contains(&name)
                || IMAGE_MATERIAL_TOOL_NAMES.contains(&name)
                || name == WEB_FETCH_TOOL_NAME =>
            {
                self.allows_daily_tools()
            }
            _ if FILE_TOOL_NAMES.contains(&name) => self.file_tools,
            _ => self.app_tools && APP_TOOL_NAMES.contains(&name),
        }
    }

    pub(super) fn names(self) -> Vec<&'static str> {
        FILE_TOOL_NAMES
            .iter()
            .chain(PROCESS_TOOL_NAMES)
            .chain(IMAGE_MATERIAL_TOOL_NAMES)
            .chain(&[WEB_FETCH_TOOL_NAME, "web_search", "suggest_pet_action"])
            .chain(APP_TOOL_NAMES)
            .copied()
            .filter(|name| self.allows_tool(name))
            .collect()
    }
}

fn unavailable() -> AiNativeChatError {
    AiNativeChatError::with_stage("provider-unavailable", "chat-request")
}

/// The Pi session one hosted attempt is dispatched against (ZP-2026-0195.4).
/// The host chooses the branch boundary; the worker alone writes the file.
#[derive(Clone, Debug)]
pub(crate) struct PiSessionBinding {
    pub(crate) directory: std::path::PathBuf,
    /// Known once the first durable entry exists; absent for a new session.
    pub(crate) file: Option<String>,
    pub(crate) cwd: std::path::PathBuf,
    /// Entry the attempt continues from, or `None` for a new root.
    pub(crate) branch_from: Option<String>,
    pub(crate) attempt_id: String,
    pub(crate) submission_id: String,
    pub(crate) message_id: String,
    pub(crate) retry_of: Option<String>,
    /// The suite's main chat (ZP-2026-0226): the worker compacts its history by
    /// capacity instead of by model window. Decided here from the host's binding,
    /// never from dates, titles or window origin.
    pub(crate) companion: bool,
}

impl PiSessionBinding {
    pub(crate) fn validate(&self, pi_session_id: &str) -> Result<(), AiNativeChatError> {
        let invalid = || AiNativeChatError::with_stage("invalid-pi-session", "request-build");
        let record = |id: &str| {
            !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"._:-".contains(&byte))
        };
        let entry = |id: &str| {
            (id.len() == 8 || id.len() == 36)
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
        };
        if !self.directory.is_absolute()
            || !self.cwd.is_absolute()
            || self.file.as_ref().is_some_and(|file| {
                file.len() > 240
                    || file
                        .bytes()
                        .any(|byte| byte.is_ascii_control() || matches!(byte, b'/' | b'\\'))
                    || !file.ends_with(&format!("_{pi_session_id}.jsonl"))
            })
            || self.branch_from.as_deref().is_some_and(|id| !entry(id))
            || !record(&self.attempt_id)
            || !record(&self.submission_id)
            || !record(&self.message_id)
            || self.retry_of.as_deref().is_some_and(|id| !record(id))
        {
            return Err(invalid());
        }
        Ok(())
    }

    fn wire(&self, pi_session_id: &str) -> Value {
        let mut wire = json!({
            "dir": self.directory,
            "cwd": self.cwd,
            "id": pi_session_id,
            "branchFrom": self.branch_from,
            "attempt": {
                "attemptId": self.attempt_id,
                "submissionId": self.submission_id,
                "messageId": self.message_id,
                "retryOf": self.retry_of,
            },
        });
        // `file` is absent, not null, until the first durable entry exists.
        if let Some(file) = &self.file {
            wire["file"] = json!(file);
        }
        // `companion` is sent only for the suite's main chat; the worker rejects
        // any value but `true`, and an independent conversation stays unmarked.
        if self.companion {
            wire["companion"] = json!(true);
        }
        wire
    }
}

fn valid_commit(commit: &SessionCommit) -> bool {
    let entry = |id: &str| {
        (id.len() == 8 || id.len() == 36)
            && id
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
    };
    let fields = usize::from(commit.entry.role.is_some())
        + usize::from(commit.entry.stop_reason.is_some())
        + usize::from(commit.entry.tool_call_ids.is_some())
        + usize::from(commit.entry.tool_call_id.is_some())
        + usize::from(commit.entry.is_error.is_some())
        + usize::from(commit.entry.custom_type.is_some());
    entry(&commit.entry.id)
        && commit.entry.parent_id.as_deref().is_none_or(entry)
        && !commit.file.is_empty()
        && commit.file.len() <= 240
        && !commit
            .file
            .bytes()
            .any(|byte| byte.is_ascii_control() || b"/\\".contains(&byte))
        && commit.file.ends_with(".jsonl")
        && match (commit.entry.kind.as_str(), commit.entry.role.as_deref()) {
            ("custom", None) => {
                commit.entry.custom_type.as_deref() == Some("zpet-attempt") && fields == 1
            }
            ("compaction", None) => fields == 0,
            ("message", Some(role @ ("user" | "assistant" | "toolResult"))) => match role {
                "user" => fields == 1,
                "assistant" => {
                    commit.entry.stop_reason.is_some()
                        && commit.entry.tool_call_ids.as_ref().is_some_and(|ids| {
                            ids.len() <= MAX_WORK_CALLS
                                && ids.iter().all(|id| !id.is_empty() && id.len() <= 256)
                        })
                        && fields == 3
                }
                _ => {
                    commit
                        .entry
                        .tool_call_id
                        .as_deref()
                        .is_some_and(|id| !id.is_empty() && id.len() <= 256)
                        && commit.entry.is_error.is_some()
                        && fields == 3
                }
            },
            _ => false,
        }
}

#[cfg(test)]
fn request(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
) -> Result<Vec<u8>, AiNativeChatError> {
    request_with_policy(
        model,
        key,
        messages,
        tools,
        file_tools,
        pet_feedback,
        app_tools,
        base,
        assistant_context,
        service_preset_id,
        None,
    )
}

#[cfg(test)]
fn request_with_policy(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
) -> Result<Vec<u8>, AiNativeChatError> {
    request_with_route(
        model,
        key,
        messages,
        tools,
        TurnToolCapabilities {
            file_tools,
            pet_feedback,
            app_tools,
            ..Default::default()
        },
        base,
        assistant_context,
        service_preset_id,
        credential_policy,
        "openai-compatible",
        "openai-chat-completions",
        AiModelRequestOptions::default(),
    )
}

#[allow(clippy::too_many_arguments)]
fn request_with_route(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    capabilities: TurnToolCapabilities,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    provider_id: &str,
    api_format: &str,
    model_request_options: AiModelRequestOptions,
) -> Result<Vec<u8>, AiNativeChatError> {
    if !supports_route(provider_id, model, api_format, base) {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let has_images = messages.iter().any(|message| {
        message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
    });
    if tools
        || messages.len() > MAX_REQUEST_MESSAGES
        || (has_images && !supports_image_route(provider_id, api_format))
    {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    if has_images {
        // Shared image attachment limits: count, size, metadata and data URL
        // decoding, identical to the native transport's request validation.
        super::messages::validate_ai_chat_image_limits(&messages).map_err(|_| {
            AiNativeChatError::with_stage("unsupported-capability", "request-build")
        })?;
    }
    // Bounded image base64 data is budgeted separately from the 512 KiB text
    // frame; the worker applies the same split when re-validating the request.
    let mut image_data_bytes = 0usize;
    let mut projected_messages = Vec::new();
    for message in messages {
        let message_has_image = message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }));
        let text = ai_chat_message_text_content(&message);
        if !message_has_image {
            if text.is_empty() || !matches!(message.role.as_str(), "system" | "user" | "assistant")
            {
                continue;
            }
            projected_messages.push(json!({"role": message.role, "content": text}));
            continue;
        }
        if message.role != "user" {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        let mut parts = Vec::new();
        for part in ai_chat_message_parts(&message) {
            match part {
                AiChatMessagePart::Text { text } => {
                    let text = text.trim().to_string();
                    if !text.is_empty() {
                        parts.push(json!({"type": "text", "text": text}));
                    }
                }
                AiChatMessagePart::Image {
                    attachment_id,
                    media_type,
                    name,
                    size_bytes,
                    data_url,
                    ..
                } => {
                    super::messages::validate_ai_image_part_metadata(
                        &attachment_id,
                        &name,
                        size_bytes,
                    )
                    .map_err(|_| {
                        AiNativeChatError::with_stage("unsupported-capability", "request-build")
                    })?;
                    let data =
                        super::messages::decode_ai_image_data_url(&media_type, data_url.as_ref())
                            .map_err(|_| {
                            AiNativeChatError::with_stage("unsupported-capability", "request-build")
                        })?;
                    image_data_bytes += data.len();
                    parts.push(json!({"type": "image", "mimeType": media_type, "data": data}));
                }
            }
        }
        if !parts.is_empty() {
            projected_messages.push(json!({"role": message.role, "content": text, "parts": parts}));
        }
    }
    let messages = projected_messages;
    if messages.last().and_then(|message| message["role"].as_str()) != Some("user") {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let Some(base_url) = normalized_pi_route_base_url(provider_id, api_format, base) else {
        return Err(unavailable());
    };
    let mut payload = json!({
        "version": WORKER_PROTOCOL_VERSION,
        "providerId": provider_id,
        "apiFormat": api_format,
        "model": model,
        "baseUrl": base_url,
        "assistantContext": assistant_context,
        "apiKey": key,
        "messages": messages,
        "fileTools": capabilities.file_tools,
        "webSearch": capabilities.file_tools,
        "petFeedback": capabilities.pet_feedback,
        "appTools": capabilities.app_tools,
        "imageTools": capabilities.image_tools,
        "imageAnalysis": capabilities.image_analysis,
        "dailyTools": capabilities.allows_daily_tools(),
    });
    if let Some(service_preset_id) = service_preset_id.filter(|value| !value.trim().is_empty()) {
        payload["servicePresetId"] = json!(service_preset_id);
    }
    if let Some(pi_session_id) = &model_request_options.pi_session_id {
        if pi_session_id.is_empty()
            || pi_session_id.len() > 128
            || !pi_session_id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        {
            return Err(AiNativeChatError::with_stage(
                "invalid-pi-session-id",
                "request-build",
            ));
        }
        payload["piSessionId"] = json!(pi_session_id);
        if let Some(session) = &model_request_options.session {
            session.validate(pi_session_id)?;
            payload["session"] = session.wire(pi_session_id);
        }
    } else if model_request_options.session.is_some() {
        return Err(AiNativeChatError::with_stage(
            "invalid-pi-session-id",
            "request-build",
        ));
    }
    if let Some(context_window) = model_request_options
        .context_window
        .filter(|value| *value > 0)
    {
        payload["modelContextWindow"] = json!(context_window);
    }
    if let Some(max_output_tokens) = model_request_options
        .max_output_tokens
        .filter(|value| *value > 0)
    {
        payload["modelMaxOutputTokens"] = json!(max_output_tokens);
    }
    let reasoning_selections = usize::from(model_request_options.reasoning.is_some())
        + usize::from(model_request_options.reasoning_budget.is_some())
        + usize::from(model_request_options.reasoning_toggle.is_some());
    let catalog_selection = model_request_options.reasoning_catalog_selection;
    if reasoning_selections > 1
        || (catalog_selection
            && (reasoning_selections != 1
                || model_request_options.reasoning_budget.is_some()
                || model_request_options.reasoning_profile.is_some()))
    {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    if let Some(reasoning) = model_request_options.reasoning.as_deref() {
        if !["off", "minimal", "low", "medium", "high", "xhigh", "max"].contains(&reasoning) {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["reasoning"] = json!(reasoning);
    }
    if let Some(reasoning_budget) = model_request_options.reasoning_budget {
        if reasoning_budget == 0 || reasoning_budget > 1_000_000 {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["reasoningBudget"] = json!(reasoning_budget);
    }
    if let Some(reasoning_toggle) = model_request_options.reasoning_toggle {
        payload["reasoningToggle"] = json!(reasoning_toggle);
    }
    if catalog_selection {
        payload["reasoningCatalogSelection"] = json!(true);
    }
    if let Some(reasoning_profile) = model_request_options.reasoning_profile.as_ref() {
        let encoded = serde_json::to_vec(reasoning_profile).map_err(|_| unavailable())?;
        if encoded.len() > 8192 || !reasoning_profile.is_object() {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["reasoningProfile"] = reasoning_profile.clone();
    }
    if let Some(credential_policy) = credential_policy.filter(|value| !value.trim().is_empty()) {
        if !["required", "optional", "none"].contains(&credential_policy) {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["credentialPolicy"] = json!(credential_policy);
    }
    let bytes = serde_json::to_vec(&payload).map_err(|_| unavailable())?;
    if bytes.len() > MAX_REQUEST_BYTES + image_data_bytes {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    Ok(bytes)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Frame {
    version: u8,
    event: Event,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum Event {
    Ready {
        sdk: String,
        node: String,
    },
    TextDelta {
        delta: String,
    },
    ToolCall {
        id: String,
        name: String,
        arguments: Value,
    },
    Completed,
    /// One durable Pi session entry (ZP-2026-0195.4). It carries no message
    /// body: text still travels as `TextDelta` ahead of its commit.
    SessionCommit {
        file: String,
        entry: CommitEntry,
    },
    Error {
        kind: String,
        status: Option<u16>,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct CommitEntry {
    id: String,
    parent_id: Option<String>,
    #[serde(rename = "type")]
    kind: String,
    role: Option<String>,
    stop_reason: Option<String>,
    tool_call_ids: Option<Vec<String>>,
    tool_call_id: Option<String>,
    is_error: Option<bool>,
    custom_type: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct SessionCommit {
    file: String,
    entry: CommitEntry,
}

impl SessionCommit {
    pub(super) fn file(&self) -> &str {
        &self.file
    }

    pub(super) fn kind(&self) -> &str {
        &self.entry.kind
    }

    pub(super) fn custom_type(&self) -> Option<&str> {
        self.entry.custom_type.as_deref()
    }

    pub(super) fn id(&self) -> &str {
        &self.entry.id
    }

    pub(super) fn parent_id(&self) -> Option<&str> {
        self.entry.parent_id.as_deref()
    }

    /// `Some(role)` for a durable message, `None` for the attempt marker.
    pub(super) fn role(&self) -> Option<&str> {
        self.entry.role.as_deref()
    }

    /// Tool calls an assistant message declares, in the order Pi runs them.
    pub(super) fn tool_call_ids(&self) -> &[String] {
        self.entry.tool_call_ids.as_deref().unwrap_or(&[])
    }

    /// The call a tool result answers.
    pub(super) fn tool_call_id(&self) -> Option<&str> {
        self.entry.tool_call_id.as_deref()
    }

    pub(super) fn is_error(&self) -> bool {
        self.entry.is_error == Some(true)
    }
}

#[derive(Debug)]
pub(super) enum StreamItem {
    Text(String),
    WorkToolCall {
        id: String,
        name: String,
        arguments: Value,
    },
    SearchToolCall {
        id: String,
        arguments: Value,
    },
    DailyToolCall {
        id: String,
        name: String,
        arguments: Value,
    },
    PetActionToolCall {
        id: String,
        suggestion: Option<super::types::OpenAiPetActionSuggestion>,
    },
    AppToolCall {
        id: String,
        name: String,
        arguments: Value,
    },
    SessionCommit(SessionCommit),
}

#[derive(Debug)]
enum PendingToolKind {
    Work,
    Search,
    PetAction,
    App,
}

#[derive(Debug)]
struct PendingTool {
    id: String,
    name: String,
    kind: PendingToolKind,
}

fn is_image_tool(name: &str) -> bool {
    matches!(name, "view_image" | "analyze_image")
}

const IMAGE_BUSINESS_FAILURE_CODES: &[&str] = &[
    "private-app-data",
    "not-found",
    "unsupported-image-format",
    "invalid-image",
    "image-too-large",
    "image-encode-failed",
    "invalid-path",
    "unsupported-file-type",
    "is-directory",
    "resource-changed",
    "unsafe-path",
    "symlink-or-invalid-directory",
    "hard-link-not-supported",
    "workspace-unavailable",
    "suite-removed",
    "attachment-not-found",
    "image-analysis-unconfigured",
    "image-analysis-empty",
    "invalid-arguments",
    "content-too-large",
    "io-error",
    "os-permission-denied",
    "user-read-only",
];

enum ImageToolReply<'a> {
    ViewSuccess {
        result: &'a Value,
        image: &'a ImagePayload,
    },
    AnalysisSuccess {
        result: &'a Value,
    },
    Failure {
        result: &'a Value,
    },
}

fn valid_image_tool_result(name: &str, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let code = value["code"].as_str();
    let allowed_fields = [
        "ok",
        "code",
        "path",
        "mimeType",
        "hash",
        "bytes",
        "width",
        "height",
        "sourceWidth",
        "sourceHeight",
        "recordWarning",
        "analysis",
    ];
    if !is_image_tool(name)
        || !value["ok"].is_boolean()
        || code.is_none_or(|code| code.is_empty() || code.len() > 64)
        || object
            .keys()
            .any(|key| !allowed_fields.contains(&key.as_str()))
        || object
            .get("recordWarning")
            .is_some_and(|warning| warning.as_str() != Some("state-write-failed"))
    {
        return false;
    }
    if value["ok"] != true {
        return code.is_some_and(|code| IMAGE_BUSINESS_FAILURE_CODES.contains(&code))
            && object
                .keys()
                .filter(|key| key.as_str() != "recordWarning")
                .count()
                == 2
            && value.get("analysis").is_none();
    }

    let success_code = if name == "view_image" {
        "viewed"
    } else {
        "analyzed"
    };
    code == Some(success_code)
        && value["path"].is_string()
        && matches!(
            value["mimeType"].as_str(),
            Some("image/png" | "image/jpeg" | "image/webp")
        )
        && value["hash"].as_str().is_some_and(|hash| {
            hash.len() == 64
                && hash
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        })
        && ["bytes", "width", "height"].iter().all(|field| {
            value[*field]
                .as_u64()
                .is_some_and(|number| (1..=MAX_IMAGE_RESULT_NUMBER).contains(&number))
        })
        && (object.contains_key("sourceWidth") == object.contains_key("sourceHeight"))
        && ["sourceWidth", "sourceHeight"].iter().all(|field| {
            object.get(*field).is_none_or(|value| {
                value
                    .as_u64()
                    .is_some_and(|number| (1..=MAX_IMAGE_RESULT_NUMBER).contains(&number))
            })
        })
        && (name != "analyze_image"
            || value["analysis"]
                .as_str()
                .is_some_and(|text| !text.trim().is_empty() && text.len() <= 48 * 1024))
        && (name == "analyze_image" || value.get("analysis").is_none())
        && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_TOOL_RESULT_BYTES)
}

fn valid_image_payload(payload: &ImagePayload) -> bool {
    if !matches!(
        payload.mime_type.as_str(),
        "image/png" | "image/jpeg" | "image/webp"
    ) || payload.base64.is_empty()
        || payload.base64.len() > MAX_TOOL_IMAGE_FRAME_BYTES - 4096
    {
        return false;
    }
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(&payload.base64) else {
        return false;
    };
    if bytes.is_empty() || bytes.len() > 5 * 1024 * 1024 {
        return false;
    }
    matches!(
        (image::guess_format(&bytes), payload.mime_type.as_str()),
        (Ok(image::ImageFormat::Png), "image/png")
            | (Ok(image::ImageFormat::Jpeg), "image/jpeg")
            | (Ok(image::ImageFormat::WebP), "image/webp")
    )
}

fn parse_image_tool_reply<'a>(
    name: &str,
    result: &'a Value,
    image: Option<&'a ImagePayload>,
) -> Option<ImageToolReply<'a>> {
    if !valid_image_tool_result(name, result) {
        return None;
    }
    match (name, result["ok"].as_bool(), image) {
        ("view_image", Some(true), Some(image))
            if valid_image_payload(image) && image.mime_type == result["mimeType"].as_str()? =>
        {
            Some(ImageToolReply::ViewSuccess { result, image })
        }
        ("view_image", Some(false), None) | ("analyze_image", Some(false), None) => {
            Some(ImageToolReply::Failure { result })
        }
        ("analyze_image", Some(true), None) => Some(ImageToolReply::AnalysisSuccess { result }),
        _ => None,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PiPetActionSuggestion {
    action_token: String,
    emotion: Option<String>,
    intensity: Option<String>,
    duration_hint_ms: Option<u64>,
    interrupt_policy: Option<String>,
    fallback_emotion: Option<String>,
    confidence: Option<f64>,
}

fn parse_pet_action_suggestion(value: Value) -> Option<super::types::OpenAiPetActionSuggestion> {
    let suggestion: PiPetActionSuggestion = serde_json::from_value(value).ok()?;
    if !super::types::PET_ACTION_TOOL_ACTION_TOKENS.contains(&suggestion.action_token.as_str())
        || suggestion.emotion.as_deref().is_some_and(|value| {
            !matches!(
                value,
                "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
            )
        })
        || suggestion
            .intensity
            .as_deref()
            .is_some_and(|value| !matches!(value, "low" | "medium" | "high"))
        || suggestion
            .duration_hint_ms
            .is_some_and(|value| !(250..=10_000).contains(&value))
        || suggestion
            .interrupt_policy
            .as_deref()
            .is_some_and(|value| !matches!(value, "never" | "if-idle" | "if-lower-priority"))
        || suggestion.fallback_emotion.as_deref().is_some_and(|value| {
            !matches!(
                value,
                "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
            )
        })
        || suggestion
            .confidence
            .is_some_and(|value| !value.is_finite() || !(0.0..=1.0).contains(&value))
    {
        return None;
    }

    Some(super::types::OpenAiPetActionSuggestion {
        action_token: Some(suggestion.action_token),
        emotion: suggestion.emotion,
        intensity: suggestion.intensity,
        duration_hint_ms: suggestion.duration_hint_ms,
        interrupt_policy: suggestion.interrupt_policy,
        fallback_emotion: suggestion.fallback_emotion,
        confidence: suggestion.confidence,
    })
}

fn valid_tool_result(kind: &PendingToolKind, name: &str, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    match kind {
        PendingToolKind::Work if is_image_tool(name) => {
            // The image frame is validated alongside this result in reply_tool.
            valid_image_tool_result(name, value)
        }
        PendingToolKind::Work if name == WEB_FETCH_TOOL_NAME => {
            crate::commands::assistant::web_fetch::valid_result(value)
        }
        PendingToolKind::Work if IMAGE_MATERIAL_TOOL_NAMES.contains(&name) => {
            crate::commands::assistant::image_material::valid_result(name, value)
        }
        PendingToolKind::Work if PROCESS_TOOL_NAMES.contains(&name) => {
            crate::commands::assistant::shell::valid_process_result(value)
        }
        PendingToolKind::Work => {
            value["ok"].is_boolean()
                && value["code"]
                    .as_str()
                    .is_some_and(|code| !code.is_empty() && code.len() <= 64)
                && (value["ok"] == true
                    || (matches!(
                        value["code"].as_str(),
                        Some(
                            "command-failed"
                                | "command-timeout"
                                | "cancelled"
                                | "shell-sandbox-unavailable"
                        )
                    ) && value["content"].is_string()
                        && value["timedOut"].is_boolean()
                        && value["truncated"].is_boolean()
                        && (value["exitCode"].is_null() || value["exitCode"].is_i64()))
                    || object
                        .keys()
                        .filter(|key| key.as_str() != "recordWarning")
                        .count()
                        == 2)
                && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_TOOL_RESULT_BYTES)
        }
        PendingToolKind::Search => crate::commands::assistant::web_search::valid_result(value),
        PendingToolKind::PetAction => {
            object.len() == 2
                && ((value["ok"] == true && value["code"] == "accepted")
                    || (value["ok"] == false && value["code"] == "rejected"))
        }
        PendingToolKind::App => {
            // Per-tool payload schemas are enforced at the host resolve boundary; the
            // transport only proves the shared envelope before the frame reaches the worker.
            if name == "skills_load" && value["code"] == "skill-too-large" {
                return crate::commands::assistant::app_tools::valid_result(name, value);
            }
            value["ok"].is_boolean()
                && value["code"]
                    .as_str()
                    .is_some_and(|code| !code.is_empty() && code.len() <= 64)
                && (value["ok"] == true
                    || (object
                        .keys()
                        .filter(|key| key.as_str() != "recordWarning")
                        .count()
                        == 2))
                && serde_json::to_vec(value).is_ok_and(|bytes| bytes.len() <= MAX_TOOL_RESULT_BYTES)
        }
    }
}

pub(super) struct TextStream {
    stderr_task: Option<tokio::task::JoinHandle<()>>,
    child: Child,
    stdout: BufReader<ChildStdout>,
    stdin: Option<ChildStdin>,
    capabilities: TurnToolCapabilities,
    tool_count: usize,
    file_tool_count: usize,
    pet_action_tool_count: usize,
    search_tool_count: usize,
    web_fetch_count: usize,
    app_tool_count: usize,
    pending_tool: Option<PendingTool>,
    has_text: bool,
    session_turn: bool,
    bytes: usize,
    frames: usize,
    finished: bool,
}

impl TextStream {
    async fn spawn(
        node: &Path,
        script: &Path,
        request: &[u8],
        capabilities: TurnToolCapabilities,
    ) -> Result<Self, AiNativeChatError> {
        let mut stream = Self::launch(node, script, capabilities).await?;
        stream.write_request(request).await?;
        Ok(stream)
    }

    async fn write_request(&mut self, request: &[u8]) -> Result<(), AiNativeChatError> {
        let stdin = self.stdin.as_mut().ok_or_else(unavailable)?;
        stdin.write_all(request).await.map_err(|_| unavailable())?;
        stdin.write_all(b"\n").await.map_err(|_| unavailable())?;
        stdin.flush().await.map_err(|_| unavailable())
    }

    async fn launch(
        node: &Path,
        script: &Path,
        capabilities: TurnToolCapabilities,
    ) -> Result<Self, AiNativeChatError> {
        let mut stream = Self::spawn_child(node, script, capabilities)?;
        stream.await_ready().await?;
        Ok(stream)
    }

    fn spawn_child(
        node: &Path,
        script: &Path,
        capabilities: TurnToolCapabilities,
    ) -> Result<Self, AiNativeChatError> {
        let mut command = super::pi_runtime::clean_command(node);
        command
            .arg(script)
            .current_dir(script.parent().ok_or_else(unavailable)?)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(if chat_diagnostics::is_detailed() {
                Stdio::piped()
            } else {
                Stdio::null()
            });
        if chat_diagnostics::is_detailed() {
            command.env("ZPET_CHAT_DIAGNOSTICS", "detailed");
        }
        let mut child = command.spawn().map_err(|error| {
            chat_diagnostics::record(
                "worker-start-error",
                json!({"outcome":"failed","detail":error.to_string()}),
            );
            AiNativeChatError::with_stage("pi-spawn-failed", "worker-start")
        })?;
        chat_diagnostics::record("worker-started", json!({"childPid":child.id()}));
        let stderr_task = child.stderr.take().map(|stderr| {
            tokio::spawn(chat_diagnostics::read_worker_stderr(
                stderr,
                chat_diagnostics::current(),
            ))
        });
        let stdout = child.stdout.take().ok_or_else(unavailable)?;
        let stdin = child.stdin.take().ok_or_else(unavailable)?;
        Ok(Self {
            stderr_task,
            child,
            stdout: BufReader::new(stdout),
            stdin: Some(stdin),
            capabilities,
            tool_count: 0,
            file_tool_count: 0,
            pet_action_tool_count: 0,
            search_tool_count: 0,
            web_fetch_count: 0,
            app_tool_count: 0,
            pending_tool: None,
            has_text: false,
            // Only the session worker may report durable session entries.
            session_turn: script
                .file_name()
                .is_some_and(|name| name == super::pi_runtime::SESSION_WORKER),
            bytes: 0,
            frames: 0,
            finished: false,
        })
    }

    async fn await_ready(&mut self) -> Result<(), AiNativeChatError> {
        let ready = self.frame().await.map_err(|mut e| {
            e.failure_stage = "worker-start".into();
            e
        });
        if ready.is_err() {
            self.drain_stderr().await;
        }
        match ready?.event {
            Event::Ready { sdk, node }
                if sdk == super::pi_runtime::SDK_VERSION
                    && super::pi_runtime::supported_version(&format!("v{node}")) =>
            {
                // Session turns and operations share this handshake record; the
                // hosted turn host relies on it for the worker lifecycle evidence.
                chat_diagnostics::record("worker-ready", json!({"sdk": sdk, "node": node}));
            }
            _ => {
                return Err(AiNativeChatError::with_stage(
                    "pi-ready-invalid",
                    "worker-start",
                ))
            }
        }
        Ok(())
    }

    async fn frame(&mut self) -> Result<Frame, AiNativeChatError> {
        let mut bytes = Vec::new();
        // take() bounds an unterminated JSONL frame before allocation can grow without limit.
        let count = (&mut self.stdout)
            .take(MAX_TOOL_FRAME_BYTES + 1)
            .read_until(b'\n', &mut bytes)
            .await
            .map_err(|_| AiNativeChatError::with_stage("pi-pipe-read-failed", "worker-protocol"))?;
        self.bytes = self.bytes.saturating_add(count);
        self.frames += 1;
        if count == 0
            || count as u64 > MAX_TOOL_FRAME_BYTES
            || bytes.last() != Some(&b'\n')
            || self.bytes > MAX_RESPONSE_BYTES
            || self.frames > MAX_FRAMES
        {
            self.drain_stderr().await;
            return Err(AiNativeChatError::with_stage(
                if count == 0 {
                    "pi-unexpected-eof"
                } else {
                    "pi-frame-budget"
                },
                "worker-protocol",
            ));
        }
        let frame: Frame = serde_json::from_slice(&bytes)
            .map_err(|_| AiNativeChatError::with_stage("pi-frame-invalid", "worker-protocol"))?;
        if !matches!(frame.event, Event::ToolCall { .. }) && count as u64 > MAX_FRAME_BYTES {
            return Err(AiNativeChatError::with_stage(
                "pi-frame-budget",
                "worker-protocol",
            ));
        }
        if frame.version != WORKER_PROTOCOL_VERSION {
            return Err(AiNativeChatError::with_stage(
                "pi-protocol-version",
                "worker-protocol",
            ));
        }
        Ok(frame)
    }

    pub(super) async fn next_text(&mut self) -> Result<Option<String>, AiNativeChatError> {
        match self.next_item().await? {
            Some(StreamItem::Text(text)) => Ok(Some(text)),
            None => Ok(None),
            _ => Err(unavailable()),
        }
    }

    pub(super) async fn next_item(&mut self) -> Result<Option<StreamItem>, AiNativeChatError> {
        if self.finished {
            return Ok(None);
        }
        if self.pending_tool.is_some() {
            return Err(unavailable());
        }
        match self.frame().await?.event {
            Event::TextDelta { delta } if !delta.is_empty() => {
                self.has_text |= !delta.trim().is_empty();
                Ok(Some(StreamItem::Text(delta)))
            }
            Event::ToolCall { name, .. } if !self.capabilities.allows_tool(&name) => Err(
                AiNativeChatError::with_stage("unsupported-capability", "worker-protocol"),
            ),
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && (FILE_TOOL_NAMES.contains(&name.as_str())
                    || PROCESS_TOOL_NAMES.contains(&name.as_str()))
                && self.file_tool_count + self.search_tool_count < MAX_WORK_CALLS =>
            {
                self.tool_count += 1;
                self.file_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::Work,
                });
                Ok(Some(StreamItem::WorkToolCall {
                    id,
                    name,
                    arguments,
                }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && self.file_tool_count + self.search_tool_count < MAX_WORK_CALLS
                && (IMAGE_MATERIAL_TOOL_NAMES.contains(&name.as_str())
                    || (name == WEB_FETCH_TOOL_NAME
                        && self.web_fetch_count
                            < crate::commands::assistant::web_fetch::MAX_WEB_FETCH_CALLS)) =>
            {
                self.tool_count += 1;
                self.file_tool_count += 1;
                self.web_fetch_count += usize::from(name == WEB_FETCH_TOOL_NAME);
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::Work,
                });
                Ok(Some(StreamItem::DailyToolCall {
                    id,
                    name,
                    arguments,
                }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && name == "web_search"
                && self.file_tool_count + self.search_tool_count < MAX_WORK_CALLS
                && self.search_tool_count
                    < crate::commands::assistant::web_search::MAX_SEARCH_CALLS =>
            {
                crate::commands::assistant::web_search::arguments(&arguments)
                    .map_err(|_| unavailable())?;
                self.tool_count += 1;
                self.search_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::Search,
                });
                Ok(Some(StreamItem::SearchToolCall { id, arguments }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && name == "suggest_pet_action"
                && self.pet_action_tool_count < 1 =>
            {
                self.tool_count += 1;
                self.pet_action_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::PetAction,
                });
                Ok(Some(StreamItem::PetActionToolCall {
                    id,
                    suggestion: parse_pet_action_suggestion(arguments),
                }))
            }
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && APP_TOOL_NAMES.contains(&name.as_str())
                && self.app_tool_count < MAX_APP_CALLS =>
            {
                self.tool_count += 1;
                self.app_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    name: name.clone(),
                    kind: PendingToolKind::App,
                });
                Ok(Some(StreamItem::AppToolCall {
                    id,
                    name,
                    arguments,
                }))
            }
            Event::SessionCommit { file, entry } if self.session_turn => {
                let commit = SessionCommit { file, entry };
                if !valid_commit(&commit) {
                    return Err(unavailable());
                }
                Ok(Some(StreamItem::SessionCommit(commit)))
            }
            Event::Completed if self.has_text => {
                self.stdin.take();
                // Completion requires a clean process exit and no extra protocol output.
                let mut extra = [0u8; 1];
                if self
                    .stdout
                    .read(&mut extra)
                    .await
                    .map_err(|_| unavailable())?
                    != 0
                    || !self
                        .child
                        .wait()
                        .await
                        .map_err(|_| unavailable())?
                        .success()
                {
                    self.drain_stderr().await;
                    return Err(unavailable());
                }
                self.drain_stderr().await;
                self.finished = true;
                Ok(None)
            }
            Event::Error { kind, status } => {
                if !matches!(
                    kind.as_str(),
                    "provider-unavailable"
                        | "invalid-credential"
                        | "model-unavailable"
                        | "rate-limited"
                        | "request-timeout"
                        | "session-unavailable"
                ) || status.is_some_and(|status| !(400..=599).contains(&status))
                {
                    return Err(unavailable());
                }
                Err(match status {
                    Some(status) => AiNativeChatError::with_status(kind, status),
                    None => AiNativeChatError::with_stage(kind, "chat-request"),
                })
            }
            _ => Err(unavailable()),
        }
    }

    pub(super) async fn reply_tool(
        &mut self,
        id: &str,
        result: Value,
        image: Option<&ImagePayload>,
    ) -> Result<(), AiNativeChatError> {
        let pending = self
            .pending_tool
            .as_ref()
            .filter(|pending| pending.id == id)
            .ok_or_else(unavailable)?;
        // The image channel exists only for image tools and is budgeted
        // separately from the JSON envelope so result bytes stay bounded.
        // Delegated analysis (ZP-2026-0159 C) answers with text only: the
        // analyze_image frame never carries pixels, unlike view_image.
        let (validated_result, image_json) = if is_image_tool(&pending.name) {
            match parse_image_tool_reply(&pending.name, &result, image).ok_or_else(unavailable)? {
                ImageToolReply::ViewSuccess { result, image } => (
                    result,
                    Some(json!({"mimeType": image.mime_type, "data": image.base64})),
                ),
                ImageToolReply::AnalysisSuccess { result } | ImageToolReply::Failure { result } => {
                    (result, None)
                }
            }
        } else {
            if image.is_some() || !valid_tool_result(&pending.kind, &pending.name, &result) {
                return Err(unavailable());
            }
            (&result, None)
        };
        let mut frame = json!({
            "version": WORKER_PROTOCOL_VERSION,
            "type": "tool-result",
            "id": id,
            "result": validated_result,
        });
        if let Some(image_json) = image_json {
            frame["image"] = image_json;
        }
        let mut bytes = serde_json::to_vec(&frame).map_err(|_| unavailable())?;
        if bytes.len() > MAX_TOOL_RESULT_BYTES + MAX_TOOL_IMAGE_FRAME_BYTES + 1024 {
            return Err(unavailable());
        }
        bytes.push(b'\n');
        let stdin = self.stdin.as_mut().ok_or_else(unavailable)?;
        stdin.write_all(&bytes).await.map_err(|_| unavailable())?;
        stdin.flush().await.map_err(|_| unavailable())?;
        self.pending_tool = None;
        Ok(())
    }

    pub(super) async fn cancel(&mut self) {
        self.pending_tool = None;
        self.stdin.take();
        while !self.finished {
            if self.child.try_wait().is_ok_and(|status| status.is_some())
                || self.child.kill().await.is_ok()
            {
                self.finished = true;
                break;
            }
            // An unconfirmed exit must keep ownership of the child. The host can
            // time out waiting without releasing the turn's active slot.
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        self.drain_stderr().await;
    }

    async fn drain_stderr(&mut self) {
        if let Some(mut task) = self.stderr_task.take() {
            if tokio::time::timeout(Duration::from_millis(100), &mut task)
                .await
                .is_err()
            {
                task.abort();
            }
        }
    }
}

impl Drop for TextStream {
    fn drop(&mut self) {
        if let Some(task) = self.stderr_task.take() {
            task.abort();
        }
    }
}

/// ZP-2026-0159 C: the frozen route snapshot for the delegated image
/// analysis model. The frontend resolves it once per request from the
/// image-understanding purpose; in-flight calls keep this identity even if
/// the user edits settings mid-turn.
#[derive(Clone, Debug)]
pub(crate) struct ImageAnalysisRoute {
    pub provider_id: String,
    pub model_id: String,
    pub api_format: String,
    pub base_url: Option<String>,
    pub service_preset_id: Option<String>,
    pub credential_policy: Option<String>,
    pub credential_ref: Option<String>,
}

/// Delegated analysis snapshots the credential with its route at task intake.
#[derive(Clone)]
pub(crate) struct FrozenImageAnalysisRoute {
    pub(super) route: ImageAnalysisRoute,
    key: Result<String, AiNativeChatError>,
}

impl ImageAnalysisRoute {
    pub(crate) fn freeze(self) -> FrozenImageAnalysisRoute {
        let missing = || AiNativeChatError::with_stage("missing-credential", "credential");
        let key = match self.credential_policy.as_deref() {
            Some("none") => Ok(String::new()),
            _ => super::credentials::ai_get_local_credential_for_ref(
                self.credential_ref.clone(),
                self.provider_id.clone(),
                None,
            )
            .map_err(|_| missing())
            .and_then(|value| {
                value
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty())
                    .ok_or_else(missing)
            }),
        };
        FrozenImageAnalysisRoute { route: self, key }
    }
}

/// One bounded, tool-free analysis sub-request on the configured vision
/// model. Parent cancellation kills the child worker instead of leaking a
/// late success; the wait budget stays inside the parent task deadline.
pub(super) async fn analyze_image_with_route(
    snapshot: &FrozenImageAnalysisRoute,
    request_id: &str,
    prompt: &str,
    image: &crate::commands::assistant::ImagePayload,
    delivered_bytes: u64,
    cancel: &mut tokio::sync::watch::Receiver<bool>,
) -> Result<String, AiNativeChatError> {
    const ANALYSIS_DEADLINE: Duration = Duration::from_secs(60);
    let route = &snapshot.route;
    if route.model_id.trim().is_empty() {
        return Err(AiNativeChatError::with_stage(
            "image-analysis-unconfigured",
            "analysis-request",
        ));
    }
    let key = snapshot.key.clone()?;
    chat_diagnostics::register_secret(&key);
    let message = AiTextOnlyChatMessage {
        role: "user".into(),
        content: prompt.to_string(),
        parts: vec![
            AiChatMessagePart::Text {
                text: prompt.to_string(),
            },
            AiChatMessagePart::Image {
                attachment_id: format!("{request_id}-analysis"),
                media_type: image.mime_type.clone(),
                name: "analysis-image".into(),
                size_bytes: delivered_bytes,
                width: None,
                height: None,
                data_url: Some(format!("data:{};base64,{}", image.mime_type, image.base64)),
            },
        ],
    };
    if !supports_chat_request(
        &route.provider_id,
        &route.api_format,
        false,
        &[message.clone()],
    ) {
        return Err(AiNativeChatError::with_stage(
            "image-analysis-unavailable",
            "analysis-request",
        ));
    }
    tokio::time::timeout(ANALYSIS_DEADLINE, async {
        let mut stream = start_stream_with_route(
            &route.model_id,
            key,
            vec![message],
            false,
            TurnToolCapabilities::default(),
            route.base_url.as_deref(),
            "",
            route.service_preset_id.as_deref(),
            route.credential_policy.as_deref(),
            &route.provider_id,
            &route.api_format,
            AiModelRequestOptions::default(),
            None,
        )
        .await?;
        let mut text = String::new();
        loop {
            tokio::select! {
                biased;
                _ = cancel.changed() => {
                    stream.cancel().await;
                    return Err(AiNativeChatError::with_stage(
                        "image-analysis-cancelled",
                        "analysis-request",
                    ));
                }
                delta = stream.next_text() => {
                    match delta? {
                        Some(delta) => text.push_str(&delta),
                        None => return Ok(text),
                    }
                }
            }
        }
    })
    .await
    .map_err(|_| AiNativeChatError::with_stage("image-analysis-timeout", "analysis-request"))?
}

pub(super) async fn verify_runtime() -> Result<(), AiNativeChatError> {
    tokio::time::timeout(Duration::from_secs(5), async {
        let (node, script) = super::pi_runtime::resolve().await?;
        let operation_directory = script
            .parent()
            .ok_or_else(|| AiNativeChatError::with_stage("pi-runtime-invalid", "request-build"))?;
        for worker_name in ["probe-worker.mjs", "auth-status-worker.mjs"] {
            super::pi_runtime::operation_worker_at(operation_directory, worker_name)?;
        }
        // The session worker hosts application-owned chat turns; check that it
        // starts as well, without opening any session or reaching a model.
        let session = super::pi_runtime::session_worker_at(operation_directory)?;
        let mut stream =
            TextStream::launch(&node, &script, TurnToolCapabilities::default()).await?;
        stream.cancel().await;
        let mut stream =
            TextStream::launch(&node, &session, TurnToolCapabilities::default()).await?;
        stream.cancel().await;
        Ok(())
    })
    .await
    .map_err(|_| AiNativeChatError::with_stage("pi-runtime-invalid", "request-build"))?
}

pub(super) async fn start_stream_with_route(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    capabilities: TurnToolCapabilities,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    provider_id: &str,
    api_format: &str,
    model_request_options: AiModelRequestOptions,
    cancel: Option<&mut tokio::sync::watch::Receiver<bool>>,
) -> Result<TextStream, AiNativeChatError> {
    let session_turn = model_request_options.session.is_some();
    let bytes = request_with_route(
        model,
        key,
        messages,
        tools,
        capabilities,
        base,
        assistant_context,
        service_preset_id,
        credential_policy,
        provider_id,
        api_format,
        model_request_options,
    )?;
    let (node, script) = if session_turn {
        super::pi_runtime::resolve_session_worker().await?
    } else {
        super::pi_runtime::resolve().await?
    };
    chat_diagnostics::record(
        "turn-tool-capabilities",
        json!({ "tools": capabilities.names() }),
    );
    let Some(cancel) = cancel else {
        return TextStream::spawn(&node, &script, &bytes, capabilities).await;
    };
    start_observed_stream(&node, &script, &bytes, capabilities, cancel).await
}

async fn start_observed_stream(
    node: &Path,
    script: &Path,
    bytes: &[u8],
    capabilities: TurnToolCapabilities,
    cancel: &mut tokio::sync::watch::Receiver<bool>,
) -> Result<TextStream, AiNativeChatError> {
    let cancelled = || AiNativeChatError::with_stage("cancelled", "worker-start");
    if *cancel.borrow() {
        return Err(cancelled());
    }
    let mut stream = TextStream::spawn_child(node, script, capabilities)?;
    // Keep ownership outside the timed/cancellable future so startup failure
    // and stop both wait for a worker that was already spawned.
    let ready = tokio::select! {
        biased;
        _ = cancel.changed() => Err(cancelled()),
        result = tokio::time::timeout(Duration::from_secs(120), async {
            stream.await_ready().await?;
            stream.write_request(bytes).await
        }) => result.unwrap_or_else(|_| Err(AiNativeChatError::with_stage("request-timeout", "worker-start"))),
    };
    if let Err(error) = ready {
        stream.cancel().await;
        return Err(error);
    }
    Ok(stream)
}

pub(super) async fn complete_text_chat_with_route(
    credentials: Vec<String>,
    model: &str,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    base: Option<&str>,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    provider_id: &str,
    api_format: &str,
    model_request_options: AiModelRequestOptions,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let key = credentials
        .into_iter()
        .next()
        .ok_or_else(|| AiNativeChatError::with_stage("missing-credential", "credential"))?;
    tokio::time::timeout(Duration::from_secs(120), async {
        let mut stream = start_stream_with_route(
            model,
            key,
            messages,
            tools,
            TurnToolCapabilities::default(),
            base,
            "",
            service_preset_id,
            credential_policy,
            provider_id,
            api_format,
            model_request_options,
            None,
        )
        .await?;
        let mut text = String::new();
        while let Some(delta) = stream.next_text().await? {
            text.push_str(&delta);
        }
        Ok(OpenAiCompatibleChatResult {
            text,
            pet_action_suggestions: Vec::new(),
        })
    })
    .await
    .map_err(|_| AiNativeChatError::new("request-timeout"))?
}

#[cfg(test)]
pub(super) mod tests;
