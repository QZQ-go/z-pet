use super::{fork, store, HostState, TurnSnapshot, TurnState, TurnTarget};
use crate::commands::{
    ai::{HostedActivity, OpenAiPetActionSuggestion},
    assistant::{app_tools::HostRequest, hosted::TaskStatus},
    chat_event_relay,
};
use serde::Serialize;
use std::{
    collections::{HashMap, VecDeque},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::AppHandle;
use tokio::sync::Notify;

pub(super) const WINDOWS: &[&str] = &["main", "pet-chat", "pet-quick-input"];
const REPLY_PREVIEW_CHARS: usize = 1024;
const QUICK_SPEECH_CHARS: usize = 4096;
const RECENT_ATTEMPTS: usize = 32;
const EVENT: &str = "z-pet://chat/hosted-turns-changed";
const DESKTOP_HINT_RETRY_DELAY: Duration = Duration::from_millis(1500);

/// Only this vocabulary crosses into the main window. A tool request
/// identifies the category, but only the start of execution makes it visible.
#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum DesktopPhase {
    Reading,
    Searching,
    Writing,
    Command,
    Working,
    Organizing,
    Attention,
    Stopping,
}

impl DesktopPhase {
    fn for_tool(name: &str) -> Self {
        match name {
            "read" | "read_text_file" | "view_image" | "analyze_image" | "ls"
            | "list_directory" | "skills_load" | "skills_read_reference" | "web_fetch" => {
                Self::Reading
            }
            "grep" | "find" | "search_text" | "web_search" => Self::Searching,
            "write" | "edit" | "create_text_file" | "update_text_file" => Self::Writing,
            "bash" | "exec_start" | "write_stdin" | "skill_run" => Self::Command,
            _ => Self::Working,
        }
    }
}

/// Keep one bounded copy per recent attempt, never the full display row.
/// Only the desktop needs the longer quick reply. Other windows retain
/// the original snapshot budget even for a quick-origin attempt.
struct SavedReply {
    text: String,
    preview_end: usize,
    truncated: bool,
}

impl SavedReply {
    fn for_window(&self, label: &str) -> (&str, bool) {
        if label == "main" {
            (&self.text, self.truncated)
        } else {
            (
                &self.text[..self.preview_end],
                self.truncated || self.preview_end < self.text.len(),
            )
        }
    }
}

#[derive(Default)]
pub(super) struct LiveView {
    origin: Option<String>,
    pub(super) published_reply_len: usize,
    worked: bool,
    requested_phase: Option<DesktopPhase>,
    running_phase: Option<DesktopPhase>,
    reaction: Option<OpenAiPetActionSuggestion>,
    reaction_version: Option<u64>,
    saved_reply: Option<SavedReply>,
    pub(super) desktop_visible_at_completion: bool,
    pub(super) task: Option<TaskStatus>,
}

impl LiveView {
    pub(super) fn new(origin: &str) -> Self {
        Self {
            origin: (!origin.is_empty()).then(|| origin.to_owned()),
            ..Self::default()
        }
    }

    pub(super) fn save_reply(&mut self, state: TurnState, text: &str) {
        let end = |limit| {
            text.char_indices()
                .nth(limit)
                .map_or(text.len(), |(at, _)| at)
        };
        let preview_end = end(REPLY_PREVIEW_CHARS);
        let speech =
            state == TurnState::Succeeded && self.origin.as_deref() == Some("pet-quick-input");
        let saved_end = if speech && preview_end < text.len() {
            end(QUICK_SPEECH_CHARS)
        } else {
            preview_end
        };
        self.saved_reply = Some(SavedReply {
            text: text[..saved_end].to_owned(),
            preview_end,
            truncated: saved_end < text.len(),
        });
    }

    pub(super) fn tool_requested(&mut self, name: Option<&str>) {
        self.requested_phase = name.map(DesktopPhase::for_tool);
    }

    pub(super) fn tool_result(&mut self) -> bool {
        let was_visible = self.running_phase.is_some() || self.waiting_for_chat();
        self.requested_phase = None;
        self.running_phase = None;
        was_visible
    }

    fn waiting_for_chat(&self) -> bool {
        self.running_phase.is_none()
            && self.requested_phase.is_some()
            && pending_host_request(self.task.as_ref()).is_some()
    }

    fn desktop_phase(&self, state: TurnState) -> Option<DesktopPhase> {
        let waiting = self.waiting_for_chat();
        if !self.worked && !waiting {
            return None;
        }
        match state {
            TurnState::Stopping => Some(DesktopPhase::Stopping),
            TurnState::StopFailed => Some(DesktopPhase::Attention),
            TurnState::Running if waiting => Some(DesktopPhase::Attention),
            TurnState::Running => Some(self.running_phase.unwrap_or(DesktopPhase::Organizing)),
            _ => None,
        }
    }

    fn apply(&mut self, activity: HostedActivity, version: u64) -> bool {
        match activity {
            HostedActivity::WorkStarted => {
                self.worked = true;
                let phase = self.requested_phase.unwrap_or(DesktopPhase::Working);
                self.running_phase.replace(phase) != Some(phase)
            }
            HostedActivity::Reaction(reaction) if self.reaction.is_none() => {
                self.reaction = Some(reaction);
                self.reaction_version = Some(version);
                true
            }
            _ => false,
        }
    }
}

struct RecentTurn {
    turn: TurnSnapshot,
    view: LiveView,
    version: u64,
    completed_at_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Change {
    suite_id: String,
    conversation_id: String,
    version: u64,
}

#[derive(Default)]
struct DesktopHints {
    suite_id: Option<String>,
    pending: Option<Arc<PendingDesktopHint>>,
}

struct PendingDesktopHint {
    change: Mutex<Option<Change>>,
    observed: Notify,
}

impl PendingDesktopHint {
    async fn retry_after(&self, delay: Duration) -> Option<Change> {
        tokio::select! {
            _ = self.observed.notified() => None,
            _ = tokio::time::sleep(delay) => self.change.lock().ok()?.take(),
        }
    }
}

impl DesktopHints {
    fn observed(&mut self, suite_id: &str) {
        if self.suite_id.as_deref() != Some(suite_id) {
            self.suite_id = Some(suite_id.to_owned());
        }
        if let Some(pending) = self.pending.take() {
            if let Ok(mut change) = pending.change.lock() {
                change.take();
            }
            pending.observed.notify_one();
        }
    }

    fn unobserved(&mut self, change: Change) -> Option<Arc<PendingDesktopHint>> {
        if self.suite_id.as_deref() != Some(&change.suite_id) {
            return None;
        }
        if let Some(mut latest) = self
            .pending
            .as_ref()
            .and_then(|pending| pending.change.lock().ok())
        {
            // The timer takes this slot before sending. An update after that
            // handoff opens its own batch instead of replacing an in-flight hint.
            if let Some(pending) = latest.as_mut() {
                *pending = change;
                return None;
            }
        }
        let pending = Arc::new(PendingDesktopHint {
            change: Mutex::new(Some(change)),
            observed: Notify::new(),
        });
        self.pending = Some(Arc::clone(&pending));
        Some(pending)
    }
}

pub(super) struct Views {
    pub(super) app: Option<AppHandle>,
    version: u64,
    recent: VecDeque<RecentTurn>,
    desktop_hints: DesktopHints,
}

impl Views {
    pub(super) fn new(app: Option<AppHandle>) -> Self {
        Self {
            app,
            version: 0,
            recent: VecDeque::new(),
            desktop_hints: DesktopHints::default(),
        }
    }

    #[cfg(test)]
    pub(super) fn version(&self) -> u64 {
        self.version
    }

    pub(super) fn desktop_snapshot_observed(&mut self, suite_id: &str) {
        self.desktop_hints.observed(suite_id);
    }

    pub(super) fn changed(&mut self, target: &TurnTarget) {
        self.version += 1;
        if let Some(app) = &self.app {
            let change = Change {
                suite_id: target.suite_id.clone(),
                conversation_id: target.conversation_id.clone(),
                version: self.version,
            };
            for label in WINDOWS {
                let _ = chat_event_relay::emit_native_event(app, label, EVENT, &change);
            }
            if let Some(pending) = self.desktop_hints.unobserved(change) {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(change) = pending.retry_after(DESKTOP_HINT_RETRY_DELAY).await {
                        // A distinct signed payload can also recover a hint lost after verification.
                        let _ = chat_event_relay::emit_native_event(
                            &app,
                            "main",
                            EVENT,
                            serde_json::json!({
                                "suiteId": change.suite_id,
                                "conversationId": change.conversation_id,
                                "version": change.version,
                                "deliveryAttempt": 2,
                            }),
                        );
                    }
                });
            }
        }
    }

    pub(super) fn settled(&mut self, mut turn: TurnSnapshot, mut view: LiveView) {
        turn.message.clear();
        turn.attachments.clear();
        view.task = None;
        self.changed(&turn.target);
        self.recent.push_back(RecentTurn {
            turn,
            view,
            version: self.version,
            completed_at_ms: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
        });
        if self.recent.len() > RECENT_ATTEMPTS {
            self.recent.pop_front();
        }
    }

    pub(super) fn deleted(&mut self, suite: &str, conversation: &str) {
        self.recent.retain(|entry| {
            entry.turn.target.suite_id != suite || entry.turn.target.conversation_id != conversation
        });
        self.changed(&TurnTarget {
            suite_id: suite.into(),
            conversation_id: conversation.into(),
            attempt_id: String::new(),
        });
    }
}

pub(super) fn desktop_available(app: &AppHandle) -> bool {
    use crate::platform::windowing::{read_pet_presence_snapshot, PetVisibilityReason};

    let presence = read_pet_presence_snapshot(app);
    presence.main_window_visible == Some(true)
        && !presence.chat_window_open
        && presence.visibility_reason == PetVisibilityReason::Visible
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnView {
    #[serde(flatten)]
    turn: TurnSnapshot,
    origin: Option<String>,
    host_request_id: Option<String>,
    host_request: Option<HostRequest>,
    requires_chat_window: bool,
    live_reply: Option<String>,
    worked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    desktop_phase: Option<DesktopPhase>,
    reaction: Option<OpenAiPetActionSuggestion>,
    reaction_version: Option<u64>,
    completed_version: Option<u64>,
    completed_at_ms: Option<u64>,
    desktop_visible_at_completion: bool,
    reply: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reply_truncated: Option<bool>,
    /// The attempt's visible work process in arrival order. Only the full chat
    /// window reads it for a conversation; it carries no path, argument or
    /// tool result, which stay with the assistant snapshot.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    events: Vec<EventView>,
}

/// One fact of an attempt's visible work process (ZP-2026-0217).
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum EventView {
    /// Reply text that arrived before the tool calls that follow it. `prefix`
    /// is the UTF-16 length the step separator takes ahead of `text` in the
    /// accumulated reply.
    #[serde(rename_all = "camelCase")]
    Reply {
        seq: i64,
        text: String,
        prefix: usize,
    },
    #[serde(rename_all = "camelCase")]
    Tool {
        seq: i64,
        tool_call_id: String,
        name: Option<String>,
        operation_id: Option<String>,
        execution_id: Option<String>,
        outcome: Option<String>,
        error: bool,
    },
}

impl From<store::EventRow> for EventView {
    fn from(row: store::EventRow) -> Self {
        match row.kind {
            store::EventKind::Reply => Self::Reply {
                seq: row.seq,
                text: row.text,
                prefix: row.prefix,
            },
            store::EventKind::Tool => Self::Tool {
                seq: row.seq,
                tool_call_id: row.tool_call_id.unwrap_or_default(),
                name: row.name,
                operation_id: row.operation_id,
                execution_id: row.execution_id,
                outcome: row.outcome,
                error: row.error,
            },
        }
    }
}

fn group_events(rows: Vec<store::EventRow>) -> HashMap<String, Vec<EventView>> {
    rows.into_iter().fold(HashMap::new(), |mut grouped, row| {
        grouped
            .entry(row.attempt_id.clone())
            .or_default()
            .push(EventView::from(row));
        grouped
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnList {
    version: u64,
    fork_creation_enabled: bool,
    turns: Vec<TurnView>,
}

impl HostState {
    pub(super) fn activity(&mut self, target: &TurnTarget, activity: HostedActivity) {
        let version = self.views.version + 1;
        if let Some(live) = self.live.get_mut(target).filter(|live| live.stop.is_none()) {
            if live.view.apply(activity, version) {
                self.views.changed(target);
            }
        }
    }

    pub(super) fn publish(&mut self, target: &TurnTarget, task: Option<TaskStatus>) {
        let Some(live) = self.live.get_mut(target) else {
            return;
        };
        let previous = pending_host_request(live.view.task.as_ref()).map(|request| &request.id);
        let next = pending_host_request(task.as_ref()).map(|request| &request.id);
        if previous != next || live.view.published_reply_len != live.reply.len() {
            live.view.task = task;
            live.view.published_reply_len = live.reply.len();
            self.views.changed(target);
        }
    }

    pub(super) fn snapshot(
        &self,
        suite_id: &str,
        conversation_id: Option<&str>,
        label: &str,
    ) -> Result<TurnList, String> {
        self.snapshot_page(suite_id, conversation_id, label, None)
    }

    pub(super) fn snapshot_page(
        &self,
        suite_id: &str,
        conversation_id: Option<&str>,
        label: &str,
        attempt_ids: Option<&[String]>,
    ) -> Result<TurnList, String> {
        let mut turns = match conversation_id {
            Some(id) => self.store.conversation_page(suite_id, id, attempt_ids)?,
            None => self
                .views
                .recent
                .iter()
                .filter_map(|entry| {
                    (entry.turn.target.suite_id == suite_id).then(|| entry.turn.clone())
                })
                .chain(self.store.active(Some(suite_id))?)
                .collect(),
        };
        if label == "pet-quick-input" {
            turns.retain(|turn| turn.companion_day.is_some());
        }
        // The full chat window reads a work process with the turns it is given.
        let mut events = if label == "pet-chat" {
            let rows = match conversation_id {
                Some(id) if attempt_ids.is_none() => self.store.events(suite_id, id)?,
                _ => {
                    let attempts = turns
                        .iter()
                        .map(|turn| turn.target.attempt_id.as_str())
                        .collect::<Vec<_>>();
                    self.store.events_of(suite_id, &attempts)?
                }
            };
            group_events(rows)
        } else {
            HashMap::new()
        };
        let turns = turns
            .into_iter()
            .map(|mut turn| {
                let target = &turn.target;
                let live = self.live.get(target);
                let recent = self
                    .views
                    .recent
                    .iter()
                    .find(|entry| entry.turn.target == *target);
                let ephemeral = live
                    .map(|live| &live.view)
                    .or_else(|| recent.map(|entry| &entry.view));
                let pending = if turn.state == TurnState::Running {
                    pending_host_request(live.and_then(|live| live.view.task.as_ref()))
                } else {
                    None
                };
                let host_request = pending.filter(|_| label == "pet-chat");
                if label != "pet-chat" {
                    turn.task_id = None;
                }
                if label == "main" {
                    turn.submission_id.clear();
                    turn.pi_session_id.clear();
                    turn.detail = None;
                    turn.retry_of = None;
                    turn.edits_message_id = None;
                }
                if label == "main" || conversation_id.is_none() {
                    turn.message.clear();
                }
                let reply = recent
                    .filter(|_| label != "main" || turn.state == TurnState::Succeeded)
                    .and_then(|entry| entry.view.saved_reply.as_ref())
                    .map(|reply| reply.for_window(label));
                TurnView {
                    host_request: host_request.cloned(),
                    host_request_id: host_request.map(|request| request.id.clone()),
                    requires_chat_window: label == "pet-quick-input" && pending.is_some(),
                    origin: ephemeral.and_then(|view| view.origin.clone()),
                    live_reply: if label == "pet-chat"
                        || (label == "pet-quick-input" && conversation_id.is_some())
                    {
                        live.map(|live| live.reply[..live.view.published_reply_len].to_owned())
                    } else {
                        None
                    },
                    worked: ephemeral.is_some_and(|view| view.worked),
                    desktop_phase: live
                        .filter(|_| label == "main")
                        .and_then(|live| live.view.desktop_phase(turn.state)),
                    reaction: ephemeral.and_then(|view| view.reaction.clone()),
                    reaction_version: ephemeral.and_then(|view| view.reaction_version),
                    completed_version: recent.map(|entry| entry.version),
                    completed_at_ms: recent.map(|entry| entry.completed_at_ms),
                    desktop_visible_at_completion: recent
                        .is_some_and(|entry| entry.view.desktop_visible_at_completion),
                    reply: reply.map(|(text, _)| text.to_owned()),
                    reply_truncated: reply.map(|(_, truncated)| truncated),
                    events: events.remove(&turn.target.attempt_id).unwrap_or_default(),
                    turn,
                }
            })
            .collect();
        Ok(TurnList {
            version: self.views.version,
            fork_creation_enabled: fork::creation_enabled(),
            turns,
        })
    }
}

fn pending_host_request(task: Option<&TaskStatus>) -> Option<&HostRequest> {
    task.and_then(|task| task.host_request.as_ref())
}

#[cfg(test)]
mod desktop_hint_tests {
    use super::*;

    fn change(suite_id: &str, version: u64) -> Change {
        Change {
            suite_id: suite_id.into(),
            conversation_id: "conversation".into(),
            version,
        }
    }

    #[tokio::test]
    async fn retries_only_the_latest_unobserved_hint_and_only_once() {
        let mut hints = DesktopHints::default();
        assert!(hints.unobserved(change("pet-a", 1)).is_none());
        hints.observed("pet-a");
        assert!(hints.unobserved(change("pet-b", 2)).is_none());
        let first = hints.unobserved(change("pet-a", 3)).unwrap();
        assert!(hints.unobserved(change("pet-a", 4)).is_none());
        let retry = first.retry_after(Duration::ZERO).await.unwrap();
        assert_eq!(retry.version, 4);
        assert!(hints.unobserved(change("pet-a", 5)).is_some());
    }

    #[tokio::test]
    async fn successful_snapshot_or_suite_switch_cancels_pending_retry() {
        let mut hints = DesktopHints::default();
        hints.observed("pet-a");
        let pending = hints.unobserved(change("pet-a", 1)).unwrap();
        hints.observed("pet-a");
        assert!(pending.retry_after(Duration::ZERO).await.is_none());

        let pending = hints.unobserved(change("pet-a", 2)).unwrap();
        hints.observed("pet-b");
        assert!(pending.retry_after(Duration::ZERO).await.is_none());
        assert!(hints.unobserved(change("pet-a", 3)).is_none());
        assert!(hints.unobserved(change("pet-b", 4)).is_some());
    }
}
