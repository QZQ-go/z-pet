//! Read-only view of a Pi session file (ZP-2026-0195.4).
//!
//! Only the session worker writes the file. The host parses it to verify a
//! finished attempt, to classify an interrupted one and to rebuild the display
//! index. Like Pi, a truncated final line left by a crash is ignored.

use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

use serde_json::Value;

pub(super) const ATTEMPT_ENTRY: &str = "zpet-attempt";
const MAX_SESSION_FILE_BYTES: u64 = 64 * 1024 * 1024;

pub(super) struct Marker {
    pub(super) attempt_id: String,
    pub(super) submission_id: String,
    pub(super) message_id: String,
}

#[derive(PartialEq)]
pub(super) enum Role {
    User,
    Assistant,
    ToolResult,
}

pub(super) struct Message {
    pub(super) role: Role,
    pub(super) text: String,
    pub(super) stop_reason: Option<String>,
    pub(super) tool_call_ids: Vec<String>,
    pub(super) tool_call_id: Option<String>,
}

pub(super) enum EntryKind {
    Marker(Marker),
    Message(Message),
    Compaction,
    Other,
}

pub(super) struct Entry {
    pub(super) id: String,
    parent_id: Option<String>,
    pub(super) kind: EntryKind,
}

pub(super) struct PiHistory {
    entries: Vec<Entry>,
}

impl PiHistory {
    /// `Ok(None)` while the session has no file yet. A file that exists but
    /// cannot be read is an error: nothing about the attempt is then known.
    pub(super) fn read(directory: &Path, file: &str) -> Result<Option<Self>, String> {
        let path = directory.join(file);
        let bytes = match std::fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err("pi-session-unreadable".into()),
        };
        if bytes.len() as u64 > MAX_SESSION_FILE_BYTES {
            return Err("Pi session file exceeds the readable budget".into());
        }
        let entries = bytes
            .split(|byte| *byte == b'\n')
            .filter(|line| !line.is_empty())
            .filter_map(|line| serde_json::from_slice::<Value>(line).ok())
            .filter(|value| value["type"] != "session" && value["type"] != "label")
            .map(|value| {
                let data = &value["data"];
                let message = &value["message"];
                let text = |content: &Value| -> String {
                    match content {
                        Value::String(text) => text.clone(),
                        Value::Array(parts) => parts
                            .iter()
                            .filter(|part| part["type"] == "text")
                            .filter_map(|part| part["text"].as_str())
                            .collect::<Vec<_>>()
                            .join(""),
                        _ => String::new(),
                    }
                };
                let kind = match value["type"].as_str() {
                    Some("custom") if value["customType"] == ATTEMPT_ENTRY => {
                        EntryKind::Marker(Marker {
                            attempt_id: data["attemptId"].as_str().unwrap_or_default().into(),
                            submission_id: data["submissionId"].as_str().unwrap_or_default().into(),
                            message_id: data["messageId"].as_str().unwrap_or_default().into(),
                        })
                    }
                    Some("message") => match message["role"].as_str() {
                        Some("user") => EntryKind::Message(Message {
                            role: Role::User,
                            text: text(&message["content"]),
                            stop_reason: None,
                            tool_call_ids: Vec::new(),
                            tool_call_id: None,
                        }),
                        Some("assistant") => EntryKind::Message(Message {
                            role: Role::Assistant,
                            text: text(&message["content"]),
                            stop_reason: message["stopReason"].as_str().map(str::to_owned),
                            tool_call_ids: message["content"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .filter(|part| part["type"] == "toolCall")
                                .filter_map(|part| part["id"].as_str().map(str::to_owned))
                                .collect(),
                            tool_call_id: None,
                        }),
                        Some("toolResult") => EntryKind::Message(Message {
                            role: Role::ToolResult,
                            text: text(&message["content"]),
                            stop_reason: None,
                            tool_call_ids: Vec::new(),
                            tool_call_id: message["toolCallId"].as_str().map(str::to_owned),
                        }),
                        _ => EntryKind::Other,
                    },
                    Some("compaction") => EntryKind::Compaction,
                    _ => EntryKind::Other,
                };
                Entry {
                    id: value["id"].as_str().unwrap_or_default().into(),
                    parent_id: value["parentId"].as_str().map(str::to_owned),
                    kind,
                }
            })
            .collect();
        Ok(Some(Self { entries }))
    }

    /// The bound file of a session, found by its stable suffix.
    pub(super) fn discover(
        directory: &Path,
        pi_session_id: &str,
    ) -> Result<Option<String>, String> {
        let suffix = format!("_{pi_session_id}.jsonl");
        let Ok(entries) = std::fs::read_dir(directory) else {
            return Ok(None);
        };
        let mut found = Vec::new();
        for entry in entries {
            let entry = entry.map_err(|error| error.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with(&suffix) {
                found.push(name);
            }
        }
        match found.len() {
            0 => Ok(None),
            1 => Ok(found.pop()),
            _ => Err("Several Pi session files claim one binding".into()),
        }
    }

    fn markers(&self) -> impl Iterator<Item = usize> + '_ {
        (0..self.entries.len())
            .filter(move |index| matches!(self.entries[*index].kind, EntryKind::Marker(_)))
    }

    /// Whether the file holds this entry, so an attempt can branch from it.
    pub(super) fn contains(&self, id: &str) -> bool {
        self.entries.iter().any(|entry| entry.id == id)
    }

    /// Entries from an attempt's marker up to the next marker. The marker
    /// must name the attempt's submission and message too, so a segment that
    /// belongs to another attempt is never taken for this one.
    pub(super) fn segment(
        &self,
        attempt_id: &str,
        submission_id: &str,
        message_id: &str,
    ) -> Option<&[Entry]> {
        let start = self.markers().find(|index| {
            matches!(
                &self.entries[*index].kind,
                EntryKind::Marker(marker)
                    if marker.attempt_id == attempt_id
                        && marker.submission_id == submission_id
                        && marker.message_id == message_id
            )
        })?;
        let end = self
            .markers()
            .find(|index| *index > start)
            .unwrap_or(self.entries.len());
        Some(&self.entries[start..end])
    }

    /// Follow parent links from the selected reply. File order includes sibling
    /// attempts and replaced tails, so it cannot define a fork prefix.
    pub(super) fn path(&self, leaf: &str) -> Result<Vec<&Entry>, String> {
        let by_id: HashMap<_, _> = self
            .entries
            .iter()
            .map(|entry| (entry.id.as_str(), entry))
            .collect();
        if by_id.len() != self.entries.len() {
            return Err("pi-session-chain-broken".into());
        }
        let mut path = Vec::new();
        let mut seen = HashSet::new();
        let mut current = Some(leaf);
        while let Some(id) = current {
            if !seen.insert(id) {
                return Err("pi-session-chain-broken".into());
            }
            let entry = by_id.get(id).ok_or("pi-session-chain-broken")?;
            path.push(*entry);
            current = entry.parent_id.as_deref();
        }
        path.reverse();
        Ok(path)
    }

    /// Ids on the path from the newest entry back to the root.
    #[cfg(test)]
    pub(super) fn effective_ids(&self) -> HashSet<&str> {
        let mut ids = HashSet::new();
        let mut current = self.entries.last();
        while let Some(entry) = current {
            if !ids.insert(entry.id.as_str()) {
                break;
            }
            current = entry
                .parent_id
                .as_deref()
                .and_then(|parent| self.entries.iter().find(|candidate| candidate.id == parent));
        }
        ids
    }
}

/// What a Pi segment proves about one attempt.
#[derive(Default)]
pub(super) struct SegmentOutcome {
    /// The attempt ends with a finished assistant reply: its entry and text.
    pub(super) final_reply: Option<(String, String)>,
    /// The attempt's last durable entry.
    pub(super) leaf: Option<String>,
    /// Assistant tool calls whose result was never committed.
    pub(super) unresolved_tool_calls: usize,
    pub(super) tool_results: usize,
    /// A native Pi compaction entry is part of this attempt's segment.
    pub(super) context_compaction: bool,
}

pub(super) fn classify_segment<'a>(segment: impl IntoIterator<Item = &'a Entry>) -> SegmentOutcome {
    let mut outcome = SegmentOutcome::default();
    let mut open_calls = HashSet::new();
    let mut last = None;
    for entry in segment {
        last = Some(entry);
        if matches!(&entry.kind, EntryKind::Compaction) {
            outcome.context_compaction = true;
        }
        let EntryKind::Message(message) = &entry.kind else {
            continue;
        };
        match message.role {
            Role::Assistant => open_calls.extend(message.tool_call_ids.iter().cloned()),
            Role::ToolResult => {
                outcome.tool_results += 1;
                if let Some(id) = &message.tool_call_id {
                    open_calls.remove(id);
                }
            }
            Role::User => {}
        }
    }
    outcome.unresolved_tool_calls = open_calls.len();
    outcome.leaf = last.map(|entry| entry.id.clone());
    if let Some(Entry {
        id,
        kind: EntryKind::Message(message),
        ..
    }) = last
    {
        if message.role == Role::Assistant
            && message.tool_call_ids.is_empty()
            && matches!(message.stop_reason.as_deref(), Some("stop" | "length"))
        {
            outcome.final_reply = Some((id.clone(), message.text.clone()));
        }
    }
    outcome
}
