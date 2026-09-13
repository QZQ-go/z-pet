use super::messages::ai_chat_message_text_content;
use super::routing::opencode_go_session_header;
use super::types::{
    AiChatMessagePart, AiNativeChatError, AiTextOnlyChatMessage, OpenAiCompatibleChatResult,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};

const MAX_REQUEST_BYTES: usize = 512 * 1024;
const MAX_FRAME_BYTES: u64 = 64 * 1024;
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const MAX_FRAMES: usize = 32768;

pub(super) fn selected(provider: &str, model: &str, format: &str, base: Option<&str>) -> bool {
    cfg!(debug_assertions)
        && std::env::var("ZPET_AI_BACKEND").as_deref() == Ok("pi")
        && supports_route(provider, model, format, base)
}

fn supports_route(provider: &str, model: &str, format: &str, base: Option<&str>) -> bool {
    provider == "openai-compatible"
        && format == "openai-chat-completions"
        && matches!(model, "deepseek-flash" | "kimi-k3")
        && base.is_some_and(|url| opencode_go_session_header(url).is_some())
}

fn unavailable() -> AiNativeChatError {
    AiNativeChatError::with_stage("provider-unavailable", "chat-request")
}

fn request(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_tools: bool,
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
    let bytes = serde_json::to_vec(&json!({
        "version": 2, "model": model, "baseUrl": "https://opencode.ai/zen/go/v1", "apiKey": key, "messages": messages, "fileTools": file_tools,
    })).map_err(|_| unavailable())?;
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
    ToolCall { id: String, arguments: Value },
}

pub(super) struct TextStream {
    child: Child,
    stdout: BufReader<ChildStdout>,
    stdin: Option<ChildStdin>,
    file_tools: bool,
    tool_count: usize,
    pending_tool: Option<String>,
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
    ) -> Result<Self, AiNativeChatError> {
        let mut command = Command::new(node);
        command
            .arg(script)
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .env_clear()
            .kill_on_drop(true);
        // Do not inherit NODE_OPTIONS, ambient provider credentials, or unrelated app secrets.
        for name in ["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP"] {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        let mut child = command.spawn().map_err(|_| unavailable())?;
        let stdout = child.stdout.take().ok_or_else(unavailable)?;
        let stdin = child.stdin.take().ok_or_else(unavailable)?;
        let mut stream = Self {
            child,
            stdout: BufReader::new(stdout),
            stdin: Some(stdin),
            file_tools,
            tool_count: 0,
            pending_tool: None,
            has_text: false,
            bytes: 0,
            frames: 0,
            finished: false,
        };
        match stream.frame().await?.event {
            Event::Ready { sdk } if sdk == "0.85.1" => {}
            _ => return Err(unavailable()),
        }
        let stdin = stream.stdin.as_mut().ok_or_else(unavailable)?;
        stdin.write_all(request).await.map_err(|_| unavailable())?;
        stdin.write_all(b"\n").await.map_err(|_| unavailable())?;
        stdin.flush().await.map_err(|_| unavailable())?;
        Ok(stream)
    }

    async fn frame(&mut self) -> Result<Frame, AiNativeChatError> {
        let mut bytes = Vec::new();
        // take() bounds an unterminated JSONL frame before allocation can grow without limit.
        let count = (&mut self.stdout)
            .take(MAX_FRAME_BYTES + 1)
            .read_until(b'\n', &mut bytes)
            .await
            .map_err(|_| unavailable())?;
        self.bytes = self.bytes.saturating_add(count);
        self.frames += 1;
        if count == 0
            || count as u64 > MAX_FRAME_BYTES
            || bytes.last() != Some(&b'\n')
            || self.bytes > MAX_RESPONSE_BYTES
            || self.frames > MAX_FRAMES
        {
            return Err(unavailable());
        }
        let frame: Frame = serde_json::from_slice(&bytes).map_err(|_| unavailable())?;
        if frame.version != 2 {
            return Err(unavailable());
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
            } if self.file_tools
                && self.tool_count < 3
                && name == "create_text_file"
                && id == format!("tool-{}", self.tool_count + 1) =>
            {
                self.tool_count += 1;
                self.pending_tool = Some(id.clone());
                Ok(Some(StreamItem::ToolCall { id, arguments }))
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
                    return Err(unavailable());
                }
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
        if self.pending_tool.as_deref() != Some(id) {
            return Err(unavailable());
        }
        let mut bytes =
            serde_json::to_vec(&json!({"version":2,"type":"tool-result","id":id,"result":result}))
                .map_err(|_| unavailable())?;
        if bytes.len() > 1024 {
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
        let _ = self.child.kill().await;
    }
}

fn node_path() -> Result<PathBuf, AiNativeChatError> {
    let path = PathBuf::from(std::env::var_os("ZPET_PI_NODE").ok_or_else(unavailable)?);
    if !path.is_absolute() || !path.is_file() {
        return Err(unavailable());
    }
    Ok(path)
}

pub(super) async fn start_text_stream(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
) -> Result<TextStream, AiNativeChatError> {
    start_stream(model, key, messages, tools, false).await
}

pub(super) async fn start_stream(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_tools: bool,
) -> Result<TextStream, AiNativeChatError> {
    let bytes = request(model, key, messages, tools, file_tools)?;
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../ops/pi/worker.mjs");
    TextStream::spawn(&node_path()?, &script, &bytes, file_tools).await
}

pub(super) async fn complete_text_chat(
    credentials: Vec<String>,
    model: &str,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let key = credentials
        .into_iter()
        .next()
        .ok_or_else(|| AiNativeChatError::with_stage("missing-credential", "credential"))?;
    tokio::time::timeout(Duration::from_secs(120), async {
        let mut stream = start_text_stream(model, key, messages, tools).await?;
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
