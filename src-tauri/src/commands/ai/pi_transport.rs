use super::chat_diagnostics;
use super::messages::ai_chat_message_text_content;
use super::routing::normalize_openai_compatible_base_url;
use super::types::{
    AiChatMessagePart, AiNativeChatError, AiTextOnlyChatMessage, OpenAiCompatibleChatResult,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout};

const MAX_REQUEST_BYTES: usize = 512 * 1024;
const MAX_FRAME_BYTES: u64 = 64 * 1024;
// Tool arguments can contain 256 KiB of text; JSON escaping expands it up to sixfold.
const MAX_TOOL_FRAME_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TOOL_RESULT_BYTES: usize = 64 * 1024;
const MAX_WORK_CALLS: usize = 64;
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const MAX_FRAMES: usize = 32768;
const CATALOG_PROTOCOL_VERSION: u8 = 7;
const MAX_CATALOG_RESPONSE_BYTES: usize = 1024 * 1024;

struct CatalogChild {
    child: Option<Child>,
}

impl Drop for CatalogChild {
    fn drop(&mut self) {
        // `tokio::process::Child` does not kill or reap a process when dropped.
        // Catalog requests are cancellable, so hand the child to a short-lived
        // task that performs both operations when the request future is dropped.
        let Some(mut child) = self.child.take() else {
            return;
        };
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            handle.spawn(async move {
                let _ = child.kill().await;
            });
        } else {
            let _ = child.start_kill();
        }
    }
}

impl CatalogChild {
    fn child_mut(&mut self) -> Result<&mut Child, AiNativeChatError> {
        self.child.as_mut().ok_or_else(unavailable)
    }
}

pub(super) fn selected(provider: &str, model: &str, format: &str, base: Option<&str>) -> bool {
    super::pi_runtime::enabled() && supports_route(provider, model, format, base)
}

pub(super) fn supports_request(tools: bool, messages: &[AiTextOnlyChatMessage]) -> bool {
    !tools
        && !messages.iter().any(|message| {
            message
                .parts
                .iter()
                .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
        })
}

pub(super) fn supports_route(
    provider: &str,
    model: &str,
    format: &str,
    base: Option<&str>,
) -> bool {
    matches!(provider, "openai-compatible" | "openai" | "openrouter")
        && format == "openai-chat-completions"
        && !model.trim().is_empty()
        && normalize_openai_compatible_base_url(base.map(str::to_string))
            .as_deref()
            .and_then(|base| reqwest::Url::parse(base).ok())
            .is_some_and(|url| {
                matches!(url.scheme(), "https" | "http")
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.query().is_none()
                    && url.fragment().is_none()
            })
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
    let mut process = CatalogChild { child: Some(child) };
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
    let stdout = process.child_mut()?.stdout.take().ok_or_else(unavailable)?;
    let mut output = Vec::new();
    tokio::time::timeout(Duration::from_secs(10), stdout.take((MAX_CATALOG_RESPONSE_BYTES + 1) as u64).read_to_end(&mut output))
        .await
        .map_err(|_| AiNativeChatError::new("request-timeout"))?
        .map_err(|_| unavailable())?;
    let status = process.child_mut()?.wait().await.map_err(|_| unavailable())?;
    // The worker is already reaped; avoid spawning a second kill/reap task in
    // CatalogChild::drop on the normal success and clean-error paths.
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
        return Err(AiNativeChatError::with_stage("pi-frame-invalid", "worker-protocol"));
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
        return Err(AiNativeChatError::with_stage("pi-frame-invalid", "worker-protocol"));
    }
    Ok(frame["event"]["result"].clone())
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
];

pub(super) const APP_TOOL_NAMES: &[&str] = crate::commands::assistant::app_tools::APP_TOOL_NAMES;
const MAX_APP_CALLS: usize = 16;

fn unavailable() -> AiNativeChatError {
    AiNativeChatError::with_stage("provider-unavailable", "chat-request")
}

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
    if tools
        || messages.len() > 128
        || messages.iter().any(|message| {
            message
                .parts
                .iter()
                .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
        })
    {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let messages = messages
        .into_iter()
        .filter_map(|message| {
            let text = ai_chat_message_text_content(&message);
            if text.is_empty() || !matches!(message.role.as_str(), "system" | "user" | "assistant")
            {
                return None;
            }
            Some(json!({"role": message.role, "content": text}))
        })
        .collect::<Vec<_>>();
    if messages.last().and_then(|message| message["role"].as_str()) != Some("user") {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let Some(base_url) = normalize_openai_compatible_base_url(base.map(str::to_string)) else {
        return Err(unavailable());
    };
    let mut payload = json!({
        "version": 6, "model": model, "baseUrl": base_url, "assistantContext": assistant_context, "apiKey": key, "messages": messages, "fileTools": file_tools, "webSearch": file_tools, "petFeedback": pet_feedback, "appTools": app_tools,
    });
    if let Some(service_preset_id) = service_preset_id.filter(|value| !value.trim().is_empty()) {
        payload["servicePresetId"] = json!(service_preset_id);
    }
    let bytes = serde_json::to_vec(&payload).map_err(|_| unavailable())?;
    if bytes.len() > MAX_REQUEST_BYTES {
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
    Error {
        kind: String,
        status: Option<u16>,
    },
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
    PetActionToolCall {
        id: String,
        suggestion: Option<super::types::OpenAiPetActionSuggestion>,
    },
    AppToolCall {
        id: String,
        name: String,
        arguments: Value,
    },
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
    kind: PendingToolKind,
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

fn valid_tool_result(kind: &PendingToolKind, value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    match kind {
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
                                | "permission-changed"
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
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    tool_count: usize,
    file_tool_count: usize,
    pet_action_tool_count: usize,
    search_tool_count: usize,
    app_tool_count: usize,
    pending_tool: Option<PendingTool>,
    has_text: bool,
    bytes: usize,
    frames: usize,
    finished: bool,
}

impl TextStream {
    async fn spawn(
        node: &Path,
        script: &Path,
        request: &[u8],
        file_tools: bool,
        pet_feedback: bool,
        app_tools: bool,
    ) -> Result<Self, AiNativeChatError> {
        let mut stream = Self::launch(node, script, file_tools, pet_feedback, app_tools).await?;
        let stdin = stream.stdin.as_mut().ok_or_else(unavailable)?;
        stdin.write_all(request).await.map_err(|_| unavailable())?;
        stdin.write_all(b"\n").await.map_err(|_| unavailable())?;
        stdin.flush().await.map_err(|_| unavailable())?;
        Ok(stream)
    }

    async fn launch(
        node: &Path,
        script: &Path,
        file_tools: bool,
        pet_feedback: bool,
        app_tools: bool,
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
        let mut stream = Self {
            stderr_task,
            child,
            stdout: BufReader::new(stdout),
            stdin: Some(stdin),
            file_tools,
            pet_feedback,
            app_tools,
            tool_count: 0,
            file_tool_count: 0,
            pet_action_tool_count: 0,
            search_tool_count: 0,
            app_tool_count: 0,
            pending_tool: None,
            has_text: false,
            bytes: 0,
            frames: 0,
            finished: false,
        };
        let ready = stream.frame().await.map_err(|mut e| {
            e.failure_stage = "worker-start".into();
            e
        });
        if ready.is_err() {
            stream.drain_stderr().await;
        }
        match ready?.event {
            Event::Ready { sdk, node }
                if sdk == super::pi_runtime::SDK_VERSION
                    && super::pi_runtime::supported_version(&format!("v{node}")) => {}
            _ => {
                return Err(AiNativeChatError::with_stage(
                    "pi-ready-invalid",
                    "worker-start",
                ))
            }
        }
        Ok(stream)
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
        if frame.version != 6 {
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
            Event::ToolCall {
                id,
                name,
                arguments,
            } if id == format!("tool-{}", self.tool_count + 1)
                && FILE_TOOL_NAMES.contains(&name.as_str())
                && self.file_tools
                && self.file_tool_count + self.search_tool_count < MAX_WORK_CALLS =>
            {
                self.tool_count += 1;
                self.file_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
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
                && name == "web_search"
                && self.file_tools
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
                && self.pet_feedback
                && self.pet_action_tool_count < 1 =>
            {
                self.tool_count += 1;
                self.pet_action_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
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
                && self.app_tools
                && self.app_tool_count < MAX_APP_CALLS =>
            {
                self.tool_count += 1;
                self.app_tool_count += 1;
                self.pending_tool = Some(PendingTool {
                    id: id.clone(),
                    kind: PendingToolKind::App,
                });
                Ok(Some(StreamItem::AppToolCall {
                    id,
                    name,
                    arguments,
                }))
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
    ) -> Result<(), AiNativeChatError> {
        let pending = self
            .pending_tool
            .as_ref()
            .filter(|pending| pending.id == id)
            .ok_or_else(unavailable)?;
        if !valid_tool_result(&pending.kind, &result) {
            return Err(unavailable());
        }
        let mut bytes =
            serde_json::to_vec(&json!({"version":6,"type":"tool-result","id":id,"result":result}))
                .map_err(|_| unavailable())?;
        if bytes.len() > MAX_TOOL_RESULT_BYTES + 1024 {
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
        self.finished = true;
        self.pending_tool = None;
        self.stdin.take();
        let _ = self.child.kill().await;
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

pub(super) async fn verify_runtime() -> Result<(), AiNativeChatError> {
    tokio::time::timeout(Duration::from_secs(5), async {
        let (node, script) = super::pi_runtime::resolve().await?;
        let mut stream = TextStream::launch(&node, &script, false, false, false).await?;
        stream.cancel().await;
        Ok(())
    })
    .await
    .map_err(|_| AiNativeChatError::with_stage("pi-runtime-invalid", "request-build"))?
}

pub(super) async fn start_text_stream(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    base: Option<&str>,
) -> Result<TextStream, AiNativeChatError> {
    start_stream_with_preset(model, key, messages, tools, false, false, false, base, "", None).await
}

pub(super) async fn start_stream(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    base: Option<&str>,
    assistant_context: &str,
) -> Result<TextStream, AiNativeChatError> {
    start_stream_with_preset(model, key, messages, tools, file_tools, pet_feedback, app_tools, base, assistant_context, None).await
}

pub(super) async fn start_stream_with_preset(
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
) -> Result<TextStream, AiNativeChatError> {
    let bytes = request(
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
    )?;
    let (node, script) = super::pi_runtime::resolve().await?;
    TextStream::spawn(&node, &script, &bytes, file_tools, pet_feedback, app_tools).await
}

pub(super) async fn complete_text_chat(
    credentials: Vec<String>,
    model: &str,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    base: Option<&str>,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    complete_text_chat_with_preset(credentials, model, messages, tools, base, None).await
}

pub(super) async fn complete_text_chat_with_preset(
    credentials: Vec<String>,
    model: &str,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    base: Option<&str>,
    service_preset_id: Option<&str>,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let key = credentials
        .into_iter()
        .next()
        .ok_or_else(|| AiNativeChatError::with_stage("missing-credential", "credential"))?;
    tokio::time::timeout(Duration::from_secs(120), async {
        let mut stream = start_stream_with_preset(model, key, messages, tools, false, false, false, base, "", service_preset_id).await?;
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
