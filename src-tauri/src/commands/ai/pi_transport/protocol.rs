use super::{unavailable, MAX_WORK_CALLS, WORKER_PROTOCOL_VERSION};
use crate::commands::ai::types::{AiNativeChatError, OpenAiPetActionSuggestion};
use serde::Deserialize;
use serde_json::Value;

const MAX_FRAME_BYTES: u64 = 64 * 1024;
// Tool arguments can contain 256 KiB of text; JSON escaping expands it up to sixfold.
pub(super) const MAX_TOOL_FRAME_BYTES: u64 = 2 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
// Also bound the number of small frames in slow streams and tool-heavy turns.
const MAX_FRAMES: usize = 65536;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Frame {
    version: u8,
    event: Event,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
pub(super) enum Event {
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
pub(in crate::commands::ai) struct SessionCommit {
    pub(super) file: String,
    pub(super) entry: CommitEntry,
}

impl SessionCommit {
    pub(in crate::commands::ai) fn file(&self) -> &str {
        &self.file
    }

    pub(in crate::commands::ai) fn kind(&self) -> &str {
        &self.entry.kind
    }

    pub(in crate::commands::ai) fn custom_type(&self) -> Option<&str> {
        self.entry.custom_type.as_deref()
    }

    pub(in crate::commands::ai) fn id(&self) -> &str {
        &self.entry.id
    }

    pub(in crate::commands::ai) fn parent_id(&self) -> Option<&str> {
        self.entry.parent_id.as_deref()
    }

    /// `Some(role)` for a durable message, `None` for the attempt marker.
    pub(in crate::commands::ai) fn role(&self) -> Option<&str> {
        self.entry.role.as_deref()
    }

    /// Tool calls an assistant message declares, in the order Pi runs them.
    pub(in crate::commands::ai) fn tool_call_ids(&self) -> &[String] {
        self.entry.tool_call_ids.as_deref().unwrap_or(&[])
    }

    /// The call a tool result answers.
    pub(in crate::commands::ai) fn tool_call_id(&self) -> Option<&str> {
        self.entry.tool_call_id.as_deref()
    }

    pub(in crate::commands::ai) fn is_error(&self) -> bool {
        self.entry.is_error == Some(true)
    }
}

#[derive(Debug)]
pub(in crate::commands::ai) enum StreamItem {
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
        suggestion: Option<OpenAiPetActionSuggestion>,
    },
    AppToolCall {
        id: String,
        name: String,
        arguments: Value,
    },
    SessionCommit(SessionCommit),
}

pub(super) fn valid_commit(commit: &SessionCommit) -> bool {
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

#[derive(Default)]
pub(super) struct FrameBudget {
    bytes: usize,
    frames: usize,
}

impl FrameBudget {
    pub(super) fn record(&mut self, bytes: &[u8]) -> Result<(), AiNativeChatError> {
        let count = bytes.len();
        self.bytes = self.bytes.saturating_add(count);
        self.frames += 1;
        if count == 0
            || count as u64 > MAX_TOOL_FRAME_BYTES
            || bytes.last() != Some(&b'\n')
            || self.bytes > MAX_RESPONSE_BYTES
            || self.frames > MAX_FRAMES
        {
            return Err(AiNativeChatError::with_stage(
                if count == 0 {
                    "pi-unexpected-eof"
                } else {
                    "pi-frame-budget"
                },
                "worker-protocol",
            ));
        }
        Ok(())
    }
}

pub(super) fn decode_event(bytes: &[u8]) -> Result<Event, AiNativeChatError> {
    let frame: Frame = serde_json::from_slice(bytes)
        .map_err(|_| AiNativeChatError::with_stage("pi-frame-invalid", "worker-protocol"))?;
    if !matches!(frame.event, Event::ToolCall { .. }) && bytes.len() as u64 > MAX_FRAME_BYTES {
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
    Ok(frame.event)
}

pub(super) fn decode_worker_error(kind: String, status: Option<u16>) -> AiNativeChatError {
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
        return unavailable();
    }
    match status {
        Some(status) => AiNativeChatError::with_status(kind, status),
        None => AiNativeChatError::with_stage(kind, "chat-request"),
    }
}
