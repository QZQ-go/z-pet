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

use super::TurnCommit;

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
    /// A tool result that reports an error.
    pub(super) is_error: bool,
}

pub(super) enum EntryKind {
    Marker(Marker),
    Message(Message),
    Compaction,
    Other,
}

pub(super) struct Entry {
    pub(super) id: String,
    pub(super) parent_id: Option<String>,
    pub(super) kind: EntryKind,
}

pub(super) struct PiHistory {
    entries: Vec<Entry>,
}

impl Entry {
    /// The entry as the worker reports it when Pi commits it, so a host that
    /// never received that report can record the entry the same way.
    pub(super) fn commit(&self, file: &str) -> TurnCommit {
        let mut commit = TurnCommit {
            file: file.into(),
            id: self.id.clone(),
            parent_id: self.parent_id.clone(),
            ..TurnCommit::default()
        };
        match &self.kind {
            EntryKind::Marker(_) => {
                commit.kind = "custom".into();
                commit.custom_type = Some(ATTEMPT_ENTRY.into());
            }
            EntryKind::Compaction => commit.kind = "compaction".into(),
            EntryKind::Message(message) => {
                commit.kind = "message".into();
                match message.role {
                    Role::User => commit.role = Some("user".into()),
                    Role::Assistant => {
                        commit.role = Some("assistant".into());
                        commit.tool_call_ids = message.tool_call_ids.clone();
                    }
                    Role::ToolResult => {
                        commit.role = Some("toolResult".into());
                        commit.tool_call_id = message.tool_call_id.clone();
                        commit.is_error = message.is_error;
                    }
                }
            }
            EntryKind::Other => commit.kind = "custom".into(),
        }
        commit
    }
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
                            is_error: false,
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
                            is_error: false,
                        }),
                        Some("toolResult") => EntryKind::Message(Message {
                            role: Role::ToolResult,
                            text: text(&message["content"]),
                            stop_reason: None,
                            tool_call_ids: Vec::new(),
                            tool_call_id: message["toolCallId"].as_str().map(str::to_owned),
                            is_error: message["isError"].as_bool().unwrap_or(false),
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
    // Declared calls Pi has not answered yet, in the order Pi runs them.
    let mut open_calls: Vec<String> = Vec::new();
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
                // Pi can name a call differently in its result than in the
                // assistant message that declared it, and it runs declared
                // calls one at a time, in order. A result therefore answers
                // the call its id names, else the earliest call still without
                // a result: the same pairing the live host applies.
                if let Some(id) = &message.tool_call_id {
                    if let Some(position) = open_calls.iter().position(|open| open == id) {
                        open_calls.remove(position);
                    } else if !open_calls.is_empty() {
                        open_calls.remove(0);
                    }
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn entry(id: &str, parent: Option<&str>, kind: &str, extra: Value) -> Value {
        let mut entry = json!({"id": id, "parentId": parent, "type": kind});
        for (key, value) in extra.as_object().unwrap() {
            entry[key] = value.clone();
        }
        entry
    }

    fn marker(id: &str, parent: Option<&str>) -> Value {
        entry(
            id,
            parent,
            "custom",
            json!({
                "customType": ATTEMPT_ENTRY,
                "data": {"attemptId": "turn-1", "submissionId": "send", "messageId": "user-1"},
            }),
        )
    }

    fn message(id: &str, parent: &str, message: Value) -> Value {
        entry(id, Some(parent), "message", json!({"message": message}))
    }

    fn history(entries: &[Value]) -> PiHistory {
        let directory = tempfile::tempdir().unwrap();
        let text = entries
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n");
        std::fs::write(directory.path().join("session.jsonl"), text).unwrap();
        PiHistory::read(directory.path(), "session.jsonl")
            .unwrap()
            .unwrap()
    }

    fn step(id: &str, parent: &str, calls: &[&str], text: &str) -> Value {
        let mut content = vec![json!({"type": "text", "text": text})];
        content.extend(
            calls
                .iter()
                .map(|call| json!({"type": "toolCall", "id": call, "name": "read"})),
        );
        message(
            id,
            parent,
            json!({"role": "assistant", "stopReason": "toolUse", "content": content}),
        )
    }

    fn result(id: &str, parent: &str, call: &str, is_error: bool) -> Value {
        message(
            id,
            parent,
            json!({
                "role": "toolResult",
                "toolCallId": call,
                "isError": is_error,
                "content": [{"type": "text", "text": "body"}],
            }),
        )
    }

    fn segment(history: &PiHistory) -> SegmentOutcome {
        classify_segment(history.segment("turn-1", "send", "user-1").unwrap())
    }

    #[test]
    fn an_aliased_result_answers_the_earliest_call_still_without_a_result() {
        // Pi declared `tool-1` and `tool-2` and answered the first as
        // `call_read|fc_read`: nothing is left open.
        let outcome = segment(&history(&[
            marker("m", None),
            message("u", "m", json!({"role": "user", "content": "First"})),
            step("a1", "u", &["tool-1", "tool-2"], ""),
            result("r1", "a1", "call_read|fc_read", false),
            result("r2", "r1", "tool-2", false),
        ]));
        assert_eq!(outcome.unresolved_tool_calls, 0);
        assert_eq!(outcome.tool_results, 2);
        assert_eq!(outcome.leaf.as_deref(), Some("r2"));

        // A result for one of two calls leaves the other open, whichever id
        // the result carries.
        let outcome = segment(&history(&[
            marker("m", None),
            step("a1", "m", &["tool-1", "tool-2"], ""),
            result("r1", "a1", "call_read|fc_read", false),
        ]));
        assert_eq!(outcome.unresolved_tool_calls, 1);
    }

    #[test]
    fn entries_report_themselves_as_the_worker_commits_them() {
        let history = history(&[
            marker("m", None),
            message("u", "m", json!({"role": "user", "content": "First"})),
            step("a1", "u", &["tool-1"], "先看看。"),
            result("r1", "a1", "call_read|fc_read", true),
            entry("c1", Some("r1"), "compaction", json!({"summary": "s"})),
            entry("o1", Some("c1"), "model_change", json!({"provider": "p"})),
        ]);
        let segment = history.segment("turn-1", "send", "user-1").unwrap();
        let commits: Vec<TurnCommit> = segment
            .iter()
            .map(|entry| entry.commit("s.jsonl"))
            .collect();
        assert_eq!(commits[0].kind, "custom");
        assert_eq!(commits[0].role, None);
        assert_eq!(commits[0].custom_type.as_deref(), Some(ATTEMPT_ENTRY));
        assert_eq!(commits[0].parent_id, None);
        assert_eq!(commits[1].role.as_deref(), Some("user"));
        assert_eq!(commits[2].role.as_deref(), Some("assistant"));
        assert_eq!(commits[2].tool_call_ids, ["tool-1"]);
        assert_eq!(commits[2].parent_id.as_deref(), Some("u"));
        assert_eq!(commits[3].role.as_deref(), Some("toolResult"));
        assert_eq!(
            commits[3].tool_call_id.as_deref(),
            Some("call_read|fc_read")
        );
        assert!(commits[3].is_error);
        assert_eq!(commits[4].kind, "compaction");
        assert_eq!(commits[5].kind, "custom");
        assert_eq!(commits[5].custom_type, None);
        for commit in &commits {
            assert_eq!(commit.file, "s.jsonl");
        }
    }
}
