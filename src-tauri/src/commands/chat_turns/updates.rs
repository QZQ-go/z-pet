use super::{HostState, TurnSnapshot, TurnState, TurnTarget};
use crate::commands::{
    ai::{HostedActivity, OpenAiPetActionSuggestion},
    assistant::{app_tools::HostRequest, hosted::TaskStatus, Approval},
    chat_event_relay,
};
use serde::Serialize;
use std::{
    collections::VecDeque,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::AppHandle;

pub(super) const WINDOWS: &[&str] = &["main", "pet-chat", "pet-quick-input"];
pub(super) const REPLY_PREVIEW_CHARS: usize = 1024;
const RECENT_ATTEMPTS: usize = 32;
const EVENT: &str = "z-pet://chat/hosted-turns-changed";

#[derive(Default)]
pub(super) struct LiveView {
    origin: Option<String>,
    pub(super) published_reply_len: usize,
    worked: bool,
    reaction: Option<OpenAiPetActionSuggestion>,
    reaction_version: Option<u64>,
    pub(super) saved_reply: Option<String>,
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

    fn apply(&mut self, activity: HostedActivity, version: u64) -> bool {
        match activity {
            HostedActivity::WorkStarted if !self.worked => {
                self.worked = true;
                true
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
struct Change<'a> {
    suite_id: &'a str,
    conversation_id: &'a str,
    version: u64,
}

pub(super) struct Views {
    pub(super) app: Option<AppHandle>,
    version: u64,
    recent: VecDeque<RecentTurn>,
}

impl Views {
    pub(super) fn new(app: Option<AppHandle>) -> Self {
        Self {
            app,
            version: 0,
            recent: VecDeque::new(),
        }
    }

    pub(super) fn changed(&mut self, target: &TurnTarget) {
        self.version += 1;
        if let Some(app) = &self.app {
            let change = Change {
                suite_id: &target.suite_id,
                conversation_id: &target.conversation_id,
                version: self.version,
            };
            for label in WINDOWS {
                let _ = chat_event_relay::emit_native_event(app, label, EVENT, &change);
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
    approval_id: Option<String>,
    approval: Option<Approval>,
    host_request_id: Option<String>,
    host_request: Option<HostRequest>,
    live_reply: Option<String>,
    worked: bool,
    reaction: Option<OpenAiPetActionSuggestion>,
    reaction_version: Option<u64>,
    completed_version: Option<u64>,
    completed_at_ms: Option<u64>,
    desktop_visible_at_completion: bool,
    reply: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnList {
    version: u64,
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
        let previous = live.view.task.as_ref().map(TaskStatus::pending_ids);
        let next = task.as_ref().map(TaskStatus::pending_ids);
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
        let turns = match conversation_id {
            Some(id) => self.store.conversation(suite_id, id)?,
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
                let task = live.and_then(|live| live.view.task.as_ref());
                let approval_id = (label != "main" && turn.state == TurnState::Running)
                    .then(|| task.and_then(|task| task.approval_id.clone()))
                    .flatten();
                if approval_id.is_some() {
                    turn.state = TurnState::AwaitingApproval;
                }
                let host_request_id = (label != "main" && turn.state == TurnState::Running)
                    .then(|| {
                        task.and_then(|task| {
                            task.host_request.as_ref().map(|request| request.id.clone())
                        })
                    })
                    .flatten();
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
                TurnView {
                    approval: if label == "pet-chat" && approval_id.is_some() {
                        task.and_then(|task| task.approval.clone())
                    } else {
                        None
                    },
                    host_request: if label == "pet-chat" && host_request_id.is_some() {
                        task.and_then(|task| task.host_request.clone())
                    } else {
                        None
                    },
                    approval_id,
                    host_request_id,
                    origin: ephemeral.and_then(|view| view.origin.clone()),
                    live_reply: if label == "pet-chat"
                        || (label == "pet-quick-input" && conversation_id.is_some())
                    {
                        live.map(|live| live.reply[..live.view.published_reply_len].to_owned())
                    } else {
                        None
                    },
                    worked: ephemeral.is_some_and(|view| view.worked),
                    reaction: ephemeral.and_then(|view| view.reaction.clone()),
                    reaction_version: ephemeral.and_then(|view| view.reaction_version),
                    completed_version: recent.map(|entry| entry.version),
                    completed_at_ms: recent.map(|entry| entry.completed_at_ms),
                    desktop_visible_at_completion: recent
                        .is_some_and(|entry| entry.view.desktop_visible_at_completion),
                    reply: recent.and_then(|entry| entry.view.saved_reply.clone()),
                    turn,
                }
            })
            .collect();
        Ok(TurnList {
            version: self.views.version,
            turns,
        })
    }
}
