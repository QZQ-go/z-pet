use super::unavailable;
use crate::commands::ai::routing::{self, normalize_openai_compatible_base_url};
use crate::commands::ai::types::AiNativeChatError;
use crate::commands::ai::{chat_diagnostics, pi_runtime};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Child;

const CATALOG_PROTOCOL_VERSION: u8 = 7;
const MAX_CATALOG_RESPONSE_BYTES: usize = 1024 * 1024;
pub(super) const OPERATION_PROTOCOL_VERSION: u8 = pi_runtime::OPERATION_PROTOCOL_VERSION;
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

pub(in crate::commands::ai) async fn model_catalog(
    request_id: &str,
    provider_id: &str,
    service_preset_id: Option<&str>,
    api_format: Option<&str>,
    base_url: Option<&str>,
    model_id: Option<&str>,
    cursor: Option<&str>,
) -> Result<Value, AiNativeChatError> {
    let (node, script) = pi_runtime::resolve_catalog().await?;
    let mut command = pi_runtime::clean_command(&node);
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
            if sdk == pi_runtime::SDK_VERSION
                && pi_runtime::supported_version(&format!("v{node}")) =>
        {
            Ok(())
        }
        _ => Err(operation_protocol_error()),
    }
}

pub(super) fn parse_operation_output(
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
    let (node, script) = pi_runtime::resolve_operation_worker(worker_name).await?;
    run_operation_worker_at(&node, &script, request_id, operation, payload).await
}

pub(super) async fn run_operation_worker_at(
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
    let mut command = pi_runtime::clean_command(node);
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
    let (node, script) = pi_runtime::resolve_session_worker()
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
pub(in crate::commands::ai) async fn auth_status(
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
            Value::String(routing::normalize_anthropic_messages_base_url(
                base_url.map(str::to_string),
            )),
        );
    } else if provider_id == "gemini"
        && api_format.is_some_and(|value| value == "gemini-generate-content")
    {
        object.insert(
            "baseURL".to_string(),
            Value::String(routing::normalize_gemini_generate_content_base_url(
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
pub(in crate::commands::ai) async fn probe(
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
        routing::normalize_anthropic_messages_base_url(Some(base_url.to_string()))
    } else if provider_id == "gemini"
        && api_format.map_or(true, |value| value == "gemini-generate-content")
    {
        routing::normalize_gemini_generate_content_base_url(Some(base_url.to_string()))
    } else {
        normalize_openai_compatible_base_url(Some(base_url.to_string()))
            .ok_or_else(routing::missing_openai_base_url_error)?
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
