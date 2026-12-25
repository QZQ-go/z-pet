mod deletion;
mod fork;
mod ipc;
mod pi_history;
mod projection;
mod store;
#[cfg(test)]
mod event_tests;
#[cfg(test)]
mod tests;
mod updates;

pub(crate) use ipc::*;

use projection::Projection;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, OnceLock},
    time::Duration,
};
use store::TurnStore;
use tokio::sync::watch;

use crate::commands::{
    ai::PiSessionBinding,
    chat_database::{hosted::HostedAttachmentRecord, ChatModelSelection},
    diagnostics::append_native_diagnostic_event_with_payload,
};
use crate::profile::Profile;

pub(crate) const DATABASE_FILE: &str = "hosted-turns.sqlite";

const STOP_TIMEOUT: Duration = Duration::from_secs(5);
const POLL_INTERVAL: Duration = Duration::from_millis(20);
/// Streaming text reaches the display index at most this often.
const REPLY_FLUSH_INTERVAL: Duration = Duration::from_millis(300);

/// Recovery detail: Pi holds the finished reply.
const RECOVERED_COMMITTED: &str = "recovered-committed";
/// Recovery detail: a tool call has no committed result, so its effect is unknown.
const RESULT_UNCONFIRMED: &str = "result-unconfirmed";
/// Recovery detail: the previous host exited before this attempt finished.
const HOST_EXITED: &str = "host-exited";

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnSubmission {
    suite_id: String,
    conversation_id: String,
    submission_id: String,
    message: Option<String>,
    retry_attempt_id: Option<String>,
    /// The new message replaces this user message and what follows it on the
    /// effective path. The replaced attempts stay on record.
    #[serde(default)]
    edits_message_id: Option<String>,
    #[serde(skip)]
    has_attachments: bool,
    #[serde(default)]
    attachment_records: Vec<HostedAttachmentRecord>,
    #[serde(default)]
    first_model_selection: Option<ChatModelSelection>,
    #[serde(default)]
    companion: Option<CompanionSubmission>,
}

/// What a main-chat send carries besides the message (ZP-2026-0225). The host
/// binds the main chat by suite, so the window sends no day; `day` only reads
/// attempts recorded before the per-day binding was replaced.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CompanionSubmission {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    day: Option<String>,
    model_selection: ChatModelSelection,
    model_version: i64,
}

/// The suite's main chat as the window should address it. `companion_day` is
/// the local day the main chat was first opened, or the day an unbound one
/// would be stamped with; it marks the main chat and is not a shard key.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CompanionTarget {
    suite_id: String,
    companion_day: String,
    conversation_id: String,
    exists: bool,
    model_selection: Option<ChatModelSelection>,
    model_version: i64,
    active_target: Option<TurnTarget>,
}

#[derive(Clone, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnTarget {
    suite_id: String,
    conversation_id: String,
    pub(crate) attempt_id: String,
}

impl TurnTarget {
    pub(crate) fn matches(&self, suite: &str, conversation: &str, attempt: &str) -> bool {
        self.suite_id == suite && self.conversation_id == conversation && self.attempt_id == attempt
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum TurnState {
    Accepted,
    Running,
    Stopping,
    StopFailed,
    Succeeded,
    Cancelled,
    Failed,
    Interrupted,
}

impl TurnState {
    fn is_active(self) -> bool {
        matches!(
            self,
            Self::Accepted | Self::Running | Self::Stopping | Self::StopFailed
        )
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnSnapshot {
    pub(crate) target: TurnTarget,
    pub(crate) pi_session_id: String,
    submission_id: String,
    message_id: String,
    pub(crate) message: String,
    state: TurnState,
    detail: Option<String>,
    task_id: Option<String>,
    /// The attempt this one retries, when it is a retry.
    pub(crate) retry_of: Option<String>,
    /// The user message this attempt's message replaced, when it is an edit.
    pub(crate) edits_message_id: Option<String>,
    /// When the attempt was admitted; the reply row keeps this time.
    pub(crate) created_at: String,
    /// When the user message was first admitted.
    #[serde(skip_serializing)]
    pub(crate) user_created_at: String,
    #[serde(skip_serializing)]
    pub(crate) attachments: Vec<HostedAttachmentRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    first_model_selection: Option<ChatModelSelection>,
    /// Set when the attempt belongs to the suite's main chat; the value is the
    /// local day that main chat was first opened (ZP-2026-0225).
    #[serde(skip_serializing_if = "Option::is_none")]
    companion_day: Option<String>,
    #[serde(skip_serializing)]
    companion: Option<CompanionSubmission>,
    /// Pi wrote a durable compaction checkpoint during this attempt.
    #[serde(skip_serializing_if = "is_false")]
    context_compaction: bool,
    #[serde(skip_serializing)]
    pub(crate) pi_session_file: Option<String>,
    /// Pi entry the attempt's segment starts from; `None` is the session root.
    #[serde(skip_serializing)]
    pub(crate) pi_branch_from: Option<String>,
    /// Newest Pi entry the worker reported for this attempt.
    #[serde(skip_serializing)]
    pi_leaf: Option<String>,
    #[serde(skip_serializing)]
    fork_origins: Option<fork::ForkOrigins>,
    /// The display index still owes this attempt a write.
    pub(crate) projection_pending: bool,
}

fn is_false(value: &bool) -> bool {
    !value
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", content = "turn", rename_all = "kebab-case")]
pub(crate) enum TurnAdmission {
    Accepted(TurnSnapshot),
    Replay(TurnSnapshot),
    Busy(TurnSnapshot),
}

/// One durable Pi session entry, reported by the session worker in file order.
/// `role` is `None` for the attempt marker that opens a segment.
#[derive(Clone, Debug, Default)]
pub(crate) struct TurnCommit {
    pub(crate) file: String,
    /// Pi entry kind. Attempt markers and compaction checkpoints have no role.
    pub(crate) kind: String,
    pub(crate) id: String,
    pub(crate) parent_id: Option<String>,
    pub(crate) role: Option<String>,
    /// Tool calls an assistant message declares, in the order Pi runs them.
    pub(crate) tool_call_ids: Vec<String>,
    /// The call a tool result answers.
    pub(crate) tool_call_id: Option<String>,
    pub(crate) is_error: bool,
    pub(crate) custom_type: Option<String>,
}

/// Reply text that arrived before the entry being recorded.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ReplyFragment {
    /// The text the pet showed, without the separator the worker puts between
    /// the text of two model steps.
    pub(crate) text: String,
    /// UTF-16 units that separator takes at the head of the accumulated reply.
    pub(crate) prefix: usize,
}

/// What the host observed for the entry it records, beyond the cursor.
#[derive(Default)]
pub(crate) struct CommitEvents {
    pub(crate) fragment: Option<ReplyFragment>,
    /// The declared step whose result this entry commits.
    pub(crate) current_call: Option<String>,
    /// Outcome of the execution the host saw for this tool result.
    pub(crate) outcome: Option<String>,
}

/// What a cold start proves about the attempts a previous host left open.
/// Attempts are counted by outcome only; no message text leaves the store.
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecoveryReceipt {
    pub(crate) settled: usize,
    /// Pi holds the finished reply. Recovered as complete; the model is not asked again.
    pub(crate) committed: usize,
    /// Stopped before a reply, with every started tool call accounted for.
    pub(crate) interrupted: usize,
    /// A tool call has no committed result, or the session file is unreadable.
    pub(crate) result_unconfirmed: usize,
}

#[derive(Clone, Copy)]
enum StopReason {
    User,
    Delete,
    SuiteSwitch,
    Exit,
}

impl StopReason {
    fn outcome(self) -> (TurnState, &'static str) {
        match self {
            Self::User => (TurnState::Cancelled, "user-stop"),
            Self::Delete => (TurnState::Cancelled, "conversation-delete"),
            Self::SuiteSwitch => (TurnState::Interrupted, "suite-switch"),
            Self::Exit => (TurnState::Interrupted, "app-exit"),
        }
    }
}

fn outcome_of(
    stop: Option<StopReason>,
    result: &Result<(), String>,
) -> (TurnState, Option<String>) {
    match (stop, result) {
        (Some(reason), _) => {
            let (state, detail) = reason.outcome();
            (state, Some(detail.into()))
        }
        (None, Ok(())) => (TurnState::Succeeded, None),
        (None, Err(error)) => (TurnState::Failed, Some(error.clone())),
    }
}

struct LiveTurn {
    cancel: watch::Sender<bool>,
    stop: Option<StopReason>,
    finishing: bool,
    reply: String,
    /// Length of `reply` already saved to the display index.
    flushed: usize,
    /// A save is in flight; the final row must wait for it.
    writing: bool,
    /// A display index write failed, so the attempt settles with a repair owed.
    projection_pending: bool,
    result: Option<Result<(), String>>,
    view: updates::LiveView,
    /// Byte length of `reply` when the last reply fragment was recorded.
    fragment_end: usize,
    /// The tool call the worker most recently asked for.
    current_call: Option<String>,
    /// Outcome of the execution that answered `current_call`, when one was seen.
    call_outcome: Option<String>,
}

/// What the entry being recorded proves about the visible work process. Text
/// arrives before the assistant entry that closes it, so the reply a step
/// leaves behind is known when that entry is recorded.
fn commit_events(live: &mut LiveTurn, commit: &TurnCommit) -> CommitEvents {
    let mut events = CommitEvents::default();
    match commit.role.as_deref() {
        Some("assistant") if !commit.tool_call_ids.is_empty() => {
            // The worker separates the text of two model steps with one blank
            // line, which belongs to neither step's own text.
            let raw = live.reply[live.fragment_end..].to_owned();
            let (text, prefix) = match raw.strip_prefix("\n\n") {
                Some(text) if live.fragment_end > 0 => (text.to_owned(), 2),
                _ => (raw, 0),
            };
            if !text.is_empty() {
                events.fragment = Some(ReplyFragment { text, prefix });
            }
            live.fragment_end = live.reply.len();
        }
        Some("toolResult") => {
            events.current_call = live.current_call.take();
            events.outcome = live.call_outcome.take();
        }
        _ => {}
    }
    events
}

struct HostState {
    store: TurnStore,
    live: HashMap<TurnTarget, LiveTurn>,
    recovery: RecoveryReceipt,
    views: updates::Views,
}

struct TurnHost {
    state: Mutex<HostState>,
    /// Streaming body saves never hold `state`, so stop and list stay responsive.
    index: Mutex<projection::Index>,
}

impl TurnHost {
    #[cfg(test)]
    fn open(path: &Path) -> Result<Self, String> {
        Self::open_with_app(path, None)
    }

    fn open_with_app(path: &Path, app: Option<tauri::AppHandle>) -> Result<Self, String> {
        let mut store = TurnStore::open(path)?;
        let chat_database = store.chat_database_path().to_path_buf();
        // Both schemas must be readable before accepting a new message.
        let index = projection::Index::open(&chat_database)?;
        let (recovery, settlements) = recover(&mut store)?;
        let host = Self {
            state: Mutex::new(HostState {
                store,
                live: HashMap::new(),
                recovery,
                views: updates::Views::new(app.clone()),
            }),
            index: Mutex::new(index),
        };
        host.lock()?.recover_deletions()?;
        host.recover_forks()?;
        if host.lock()?.recovery.settled > 0 {
            host.record_recovery()?;
        }
        // Close the chat diagnostics evidence the previous host left open, so
        // the CLI can address crash-settled attempts by their attempt ids.
        for settlement in settlements {
            crate::commands::ai::chat_diagnostics::settle_recovered_turn(
                app.as_ref(),
                &settlement.target.attempt_id,
                crate::commands::ai::chat_diagnostics::DiagnosticContext {
                    trace_id: None,
                    conversation_id: Some(settlement.target.conversation_id.clone()),
                    message_id: Some(settlement.message_id),
                },
                Some(&settlement.target.suite_id),
                settlement.outcome,
                Some(settlement.cause),
            );
        }
        // Bring the display index level with the store. What fails stays
        // pending and is retried when the conversation is listed.
        if let Err(error) = host.repair(None, None) {
            record_projection_failure("startup", &error);
        }
        Ok(host)
    }

    fn lock(&self) -> Result<MutexGuard<'_, HostState>, String> {
        self.state
            .lock()
            .map_err(|_| "turn-host-unavailable".into())
    }

    fn write_index<T>(
        &self,
        operation: impl FnOnce(&mut projection::Index) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut index = self.index.lock().map_err(|_| "turn-host-unavailable")?;
        operation(&mut index)
    }

    fn sessions_directory(&self) -> Result<PathBuf, String> {
        Ok(self.lock()?.store.sessions_directory().to_path_buf())
    }

    fn record_recovery(&self) -> Result<(), String> {
        let receipt =
            serde_json::to_value(&self.lock()?.recovery).map_err(|error| error.to_string())?;
        append_native_diagnostic_event_with_payload(
            "chat-turn-recovery",
            "info",
            "hosted chat attempts settled after a previous exit",
            None,
            Some(receipt),
        );
        Ok(())
    }

    #[cfg(test)]
    fn admit(
        &self,
        input: &TurnSubmission,
        authorize_new: impl FnOnce() -> Result<(), String>,
    ) -> Result<(TurnAdmission, Option<watch::Receiver<bool>>), String> {
        self.admit_from(input, "", authorize_new)
    }

    fn admit_from<T>(
        &self,
        input: &TurnSubmission,
        origin: &str,
        authorize_new: impl FnOnce() -> Result<T, String>,
    ) -> Result<(TurnAdmission, Option<watch::Receiver<bool>>), String> {
        let mut host = self.lock()?;
        if let Some(replay) = host.store.replay(input)? {
            return Ok((TurnAdmission::Replay(replay), None));
        }
        let _reservation = authorize_new()?;
        let admission = host.store.admit(input)?;
        let receiver = if let TurnAdmission::Accepted(turn) = &admission {
            let (cancel, receiver) = watch::channel(false);
            host.live.insert(
                turn.target.clone(),
                LiveTurn {
                    cancel,
                    stop: None,
                    finishing: false,
                    reply: String::new(),
                    flushed: 0,
                    writing: false,
                    projection_pending: false,
                    result: None,
                    view: updates::LiveView::new(origin),
                    fragment_end: 0,
                    current_call: None,
                    call_outcome: None,
                },
            );
            host.views.changed(&turn.target);
            Some(receiver)
        } else {
            None
        };
        Ok((admission, receiver))
    }

    fn start(&self, target: &TurnTarget) -> Result<bool, String> {
        let mut host = self.lock()?;
        let started =
            host.store
                .set_state(target, TurnState::Accepted, TurnState::Running, None)?;
        if started {
            host.views.changed(target);
        }
        Ok(started)
    }

    /// Show the admitted message and a streaming reply before anything is
    /// dispatched. The attempt fails without a model call when this is refused.
    fn project_opening(&self, turn: &TurnSnapshot) -> Result<(), String> {
        self.write_index(|index| index.project(&Projection::opening(turn)))?;
        self.lock()?.views.changed(&turn.target);
        Ok(())
    }

    /// The Pi session an attempt is dispatched against. A conversation whose
    /// boundary is missing from the file fails here, before the worker starts.
    fn session_binding(&self, turn: &TurnSnapshot, cwd: &Path) -> Result<PiSessionBinding, String> {
        let directory = self.sessions_directory()?;
        let file = match &turn.pi_session_file {
            Some(file) => Some(file.clone()),
            None => pi_history::PiHistory::discover(&directory, &turn.pi_session_id)?,
        };
        if let Some(boundary) = &turn.pi_branch_from {
            let history = file
                .as_deref()
                .map(|file| pi_history::PiHistory::read(&directory, file))
                .transpose()?
                .flatten()
                .ok_or("session-boundary-missing")?;
            if !history.contains(boundary) {
                return Err("session-boundary-missing".into());
            }
        }
        Ok(PiSessionBinding {
            directory,
            file,
            cwd: cwd.to_path_buf(),
            branch_from: turn.pi_branch_from.clone(),
            attempt_id: turn.target.attempt_id.clone(),
            submission_id: turn.submission_id.clone(),
            message_id: turn.message_id.clone(),
            retry_of: turn.retry_of.clone(),
            // The main chat is known here only (ZP-2026-0226); the worker never
            // infers it from the day, title or window.
            companion: turn.companion_day.is_some(),
        })
    }

    /// Record one durable Pi entry. A frame that does not continue the
    /// attempt's chain stops the stream: the file and the cursor must agree.
    /// What the entry proves about the visible work process is saved with the
    /// cursor, and shown to the windows.
    fn record_commit(&self, target: &TurnTarget, commit: &TurnCommit) -> Result<(), String> {
        let mut host = self.lock()?;
        let events = host
            .live
            .get_mut(target)
            .map(|live| commit_events(live, commit))
            .unwrap_or_default();
        let written = host
            .store
            .record_commit_with(target, commit, &events)?;
        // A result normally updates an existing step rather than appending
        // one. Wake the desktop even if no further text or call arrives.
        let phase_changed = commit.role.as_deref() == Some("toolResult")
            && host.live.get_mut(target).is_some_and(|live| live.view.tool_result());
        if written || phase_changed {
            host.views.changed(target);
        }
        Ok(())
    }

    /// The worker asked for a tool call, or the broker answered it with an
    /// operation. Calls belong to the attempt's declared steps in order; a
    /// `None` name is an internal call the product does not show as work. A
    /// note that arrives after the attempt settled changes nothing.
    fn note_tool(&self, target: &TurnTarget, note: crate::commands::ai::HostedToolNote) {
        let Ok(mut host) = self.lock() else {
            return;
        };
        if !host.live.contains_key(target) {
            return;
        }
        let changed = match note {
            crate::commands::ai::HostedToolNote::Call { id, name } => {
                if let Some(live) = host.live.get_mut(target) {
                    live.call_outcome = None;
                    live.view.tool_requested(name.as_deref());
                }
                let noted = match host.store.note_tool_call(target, &id, name.as_deref()) {
                    Ok(noted) => noted,
                    Err(error) => {
                        record_event_failure("tool-call", &error);
                        None
                    }
                };
                // From here on the step is known by the id Pi declared it with.
                let changed = noted.is_some();
                if let Some(live) = host.live.get_mut(target) {
                    live.current_call = noted;
                }
                changed
            }
            crate::commands::ai::HostedToolNote::Operation { id, operation } => {
                let declared = host
                    .live
                    .get(target)
                    .and_then(|live| live.current_call.clone());
                match host.store.note_tool_operation(
                    target,
                    declared.as_deref(),
                    &id,
                    operation.as_deref(),
                ) {
                    Ok(changed) => changed,
                    Err(error) => {
                        record_event_failure("tool-operation", &error);
                        false
                    }
                }
            }
        };
        if changed {
            host.views.changed(target);
        }
    }

    /// The host started the execution answering the attempt's current call.
    /// `host` is already locked: the sink calls this with the state held. How
    /// an execution ended is kept until Pi commits the result: only that is a
    /// result the record can show.
    fn note_execution(
        &self,
        host: &mut HostState,
        target: &TurnTarget,
        execution_id: &str,
        outcome: Option<&str>,
    ) {
        let Some(live) = host.live.get_mut(target) else {
            return;
        };
        if let Some(outcome) = outcome {
            live.call_outcome = Some(outcome.to_owned());
            return;
        }
        let call = live.current_call.clone();
        match host
            .store
            .note_execution(target, call.as_deref(), execution_id)
        {
            Ok(true) => host.views.changed(target),
            Ok(false) => {}
            Err(error) => record_event_failure("execution", &error),
        }
    }

    /// The notes a dispatched attempt reports while its stream arrives: the
    /// executions the host runs, and the tool calls the worker asks for and
    /// the broker answers.
    pub(super) fn notes(
        self: &Arc<Self>,
        target: &TurnTarget,
    ) -> (
        impl Fn(crate::commands::ai::HostedActivity) + Send + Sync,
        impl Fn(crate::commands::ai::HostedToolNote) + Send + Sync,
    ) {
        let activity = {
            let host = Arc::clone(self);
            let target = target.clone();
            move |activity| {
                let Ok(mut state) = host.lock() else {
                    return;
                };
                match activity {
                    crate::commands::ai::HostedActivity::ExecutionStarted { execution_id } => {
                        host.note_execution(&mut state, &target, &execution_id, None)
                    }
                    crate::commands::ai::HostedActivity::ExecutionEnded { execution_id, outcome } => {
                        host.note_execution(&mut state, &target, &execution_id, Some(&outcome))
                    }
                    other => state.activity(&target, other),
                }
            }
        };
        let tool_call = {
            let host = Arc::clone(self);
            let target = target.clone();
            move |note: crate::commands::ai::HostedToolNote| host.note_tool(&target, note)
        };
        (activity, tool_call)
    }

    fn observe(&self, target: &TurnTarget, delta: String) {
        if let Ok(mut state) = self.lock() {
            if let Some(live) = state.live.get_mut(target) {
                if live.reply.len() + delta.len() <= ipc::MAX_LIVE_REPLY_BYTES
                    && live.stop.is_none()
                {
                    live.reply.push_str(&delta);
                }
            }
        }
    }

    fn is_live(&self, target: &TurnTarget) -> bool {
        self.lock()
            .is_ok_and(|state| state.live.contains_key(target))
    }

    /// Save the reply body as it is now. Nothing happens while an earlier save
    /// is in flight or after the attempt began finishing; the final row carries
    /// the complete body.
    fn flush(&self, target: &TurnTarget) -> Result<bool, String> {
        let reply = {
            let mut host = self.lock()?;
            let Some(live) = host.live.get_mut(target) else {
                return Ok(false);
            };
            if live.finishing || live.writing || live.flushed == live.reply.len() {
                return Ok(false);
            }
            live.writing = true;
            live.reply.clone()
        };
        let outcome = self
            .write_index(|index| index.flush(&target.conversation_id, &target.attempt_id, &reply));
        if let Ok(mut host) = self.lock() {
            if let Some(live) = host.live.get_mut(target) {
                live.writing = false;
                match &outcome {
                    Ok(()) => live.flushed = reply.len(),
                    Err(_) => live.projection_pending = true,
                }
            }
        }
        outcome.map(|()| true)
    }

    /// Mark that the display index owes this attempt its rows.
    fn mark_projection_pending(&self, target: &TurnTarget) -> Result<(), String> {
        let mut host = self.lock()?;
        if let Some(live) = host.live.get_mut(target) {
            live.projection_pending = true;
        } else {
            host.store.set_projection_pending(target, true)?;
        }
        Ok(())
    }

    fn request_stop(&self, target: &TurnTarget, reason: StopReason) -> Result<(), String> {
        let mut host = self.lock()?;
        let Some(live) = host.live.get_mut(target) else {
            return host
                .store
                .get(target)?
                .map(|_| ())
                .ok_or("turn-not-found".into());
        };
        if !live.finishing {
            let reason = *live.stop.get_or_insert(reason);
            live.cancel.send_replace(true);
            let turn = host.store.get(target)?.ok_or("turn-not-found")?;
            host.store.set_state(
                target,
                turn.state,
                TurnState::Stopping,
                Some(reason.outcome().1),
            )?;
            host.views.changed(target);
        }
        host.settle(target)
    }

    async fn wait_stopped(&self, target: &TurnTarget, deadline: Duration) -> Result<(), String> {
        let drain = tokio::time::timeout(deadline, async {
            loop {
                {
                    let mut host = self.lock()?;
                    host.settle(target)?;
                    if !host.live.contains_key(target) {
                        return Ok(());
                    }
                }
                tokio::time::sleep(POLL_INTERVAL).await;
            }
        })
        .await;
        if let Ok(result) = drain {
            return result;
        }
        let mut host = self.lock()?;
        host.settle(target)?;
        if !host.live.contains_key(target) {
            return Ok(());
        }
        let turn = host.store.get(target)?.ok_or("turn-not-found")?;
        host.store.set_state(
            target,
            turn.state,
            TurnState::StopFailed,
            Some("turn-stop-timeout"),
        )?;
        host.views.changed(target);
        Err("turn-stop-timeout".into())
    }

    async fn drain_suite(&self, suite_id: &str, deadline: Duration) -> Result<(), String> {
        let active = self.lock()?.store.active(Some(suite_id))?;
        let mut failure = None;
        for turn in &active {
            if let Err(error) = self.request_stop(&turn.target, StopReason::SuiteSwitch) {
                failure.get_or_insert(error);
            }
        }
        let expires = tokio::time::Instant::now() + deadline;
        for turn in &active {
            if let Err(error) = self
                .wait_stopped(
                    &turn.target,
                    expires.saturating_duration_since(tokio::time::Instant::now()),
                )
                .await
            {
                failure.get_or_insert(error);
            }
        }
        failure.map_or(Ok(()), Err)
    }

    // The same winner determines both the native task and the durable turn.
    fn begin_finishing(&self, target: &TurnTarget) -> Result<Option<StopReason>, String> {
        let mut host = self.lock()?;
        let live = host.live.get_mut(target).ok_or("turn-not-running")?;
        live.finishing = true;
        Ok(live.stop)
    }

    /// End an attempt from the worker's result and what Pi committed. The
    /// reply is only complete when the session file holds it, and the display
    /// index is written before the attempt settles.
    async fn finish(&self, turn: &TurnSnapshot, result: Result<(), String>) -> Result<(), String> {
        let stop = self.begin_finishing(&turn.target)?;
        let current = self
            .lock()?
            .store
            .get(&turn.target)?
            .ok_or("turn-not-found")?;
        let (state, detail, text) = match (stop, &result) {
            (Some(reason), _) => {
                let (state, detail) = reason.outcome();
                (state, Some(detail.into()), None)
            }
            (None, Err(error)) => (TurnState::Failed, Some(error.clone()), None),
            (None, Ok(())) => {
                let history = match &current.pi_session_file {
                    Some(file) => {
                        pi_history::PiHistory::read(self.sessions_directory()?.as_path(), file)?
                    }
                    None => None,
                };
                let committed = projection::committed_reply(history.as_ref(), &current)
                    .filter(|(entry, _)| Some(entry) == current.pi_leaf.as_ref());
                match committed {
                    Some((_, text)) => (TurnState::Succeeded, None, Some(text)),
                    // The worker reported completion, but the session does not
                    // hold the reply: the next turn must not continue from it.
                    _ => (TurnState::Failed, Some("session-unverified".into()), None),
                }
            }
        };
        // Let an in-flight body save land first: the final row must be the last write.
        while self
            .lock()?
            .live
            .get(&turn.target)
            .is_some_and(|live| live.writing)
        {
            tokio::time::sleep(POLL_INTERVAL).await;
        }
        let text = text.unwrap_or_else(|| {
            self.lock()
                .ok()
                .and_then(|state| state.live.get(&turn.target).map(|live| live.reply.clone()))
                .unwrap_or_default()
        });
        let written = self.write_index(|index| {
            index.project(&Projection::settled(
                &current,
                state,
                detail.as_deref(),
                &text,
            ))
        });
        if let Err(error) = &written {
            record_projection_failure("settle", error);
        }
        self.mark_projection_written(&turn.target, written.is_ok())?;
        let app = self.lock()?.views.app.clone();
        let desktop_visible = app.as_ref().is_some_and(updates::desktop_available);
        let mut host = self.lock()?;
        if let Some(live) = host.live.get_mut(&turn.target) {
            live.result = Some(Ok(()));
            if written.is_ok() {
                live.view.saved_reply =
                    Some(text.chars().take(updates::REPLY_PREVIEW_CHARS).collect());
            }
            live.view.desktop_visible_at_completion = desktop_visible;
        }
        host.settle_with(&turn.target, state, detail, !written.is_ok())
    }

    fn mark_projection_written(&self, target: &TurnTarget, written: bool) -> Result<(), String> {
        let mut host = self.lock()?;
        if let Some(live) = host.live.get_mut(target) {
            live.projection_pending = !written;
        } else {
            host.store.set_projection_pending(target, !written)?;
        }
        Ok(())
    }

    /// Settle an attempt that ended before `finish` wrote its final row. The
    /// display index is then owed that row and repairs it later.
    fn complete(&self, target: &TurnTarget, outcome: Result<(), String>) -> Result<(), String> {
        let mut host = self.lock()?;
        if let Some(live) = host.live.get_mut(target) {
            live.result = Some(outcome);
            live.projection_pending = true;
        }
        host.settle(target)
    }

    /// Bring the display index level with the attempts that owe it a write.
    /// A conversation is only marked current after its rows read back equal.
    fn repair(
        &self,
        suite_id: Option<&str>,
        conversation_id: Option<&str>,
    ) -> Result<usize, String> {
        let pending = self
            .lock()?
            .store
            .pending_projection(suite_id, conversation_id)?;
        let sessions = self.sessions_directory()?;
        let mut repaired = 0;
        let mut visited = Vec::new();
        for turn in &pending {
            let conversation = (
                turn.target.suite_id.clone(),
                turn.target.conversation_id.clone(),
            );
            if visited.contains(&conversation) {
                continue;
            }
            visited.push(conversation.clone());
            // Serialize a cold repair with deletion and admission. A stale repair
            // must never recreate a conversation removed while the index was loading.
            let mut host = self.lock()?;
            if host
                .store
                .pending_projection(Some(&conversation.0), Some(&conversation.1))?
                .is_empty()
            {
                continue;
            }
            let turns = host.store.conversation(&conversation.0, &conversation.1)?;
            if turns.iter().any(|turn| turn.state.is_active()) {
                continue;
            }
            self.write_index(|index| index.repair(&turns, &sessions))?;
            for turn in pending.iter().filter(|turn| {
                turn.target.suite_id == conversation.0
                    && turn.target.conversation_id == conversation.1
            }) {
                host.store.set_projection_pending(&turn.target, false)?;
                host.views.changed(&turn.target);
                repaired += 1;
            }
        }
        Ok(repaired)
    }
}

/// The chat diagnostics evidence one startup-settled attempt still owes.
struct TurnSettlement {
    target: TurnTarget,
    message_id: String,
    /// `completed` when Pi holds the finished reply, `interrupted` otherwise.
    outcome: &'static str,
    cause: &'static str,
}

/// Settle the attempts a previous host left open, from what Pi committed.
/// Nothing is dispatched again: an attempt either holds a finished reply, or
/// it is interrupted, and it is interrupted with an unknown result when a tool
/// call has no committed result or the session file cannot be read. What Pi
/// wrote past the cursor the host confirmed is recorded first, so the attempt's
/// work process and its settlement account for the same entries.
fn recover(store: &mut TurnStore) -> Result<(RecoveryReceipt, Vec<TurnSettlement>), String> {
    let mut receipt = RecoveryReceipt::default();
    let mut settlements = Vec::new();
    for turn in store.unfinished()? {
        if !turn.state.is_active() {
            continue;
        }
        let sessions = store.sessions_directory();
        let file = match &turn.pi_session_file {
            Some(file) => Some(file.clone()),
            None => pi_history::PiHistory::discover(sessions, &turn.pi_session_id)?,
        };
        let mut unreadable = false;
        let outcome = match file.as_deref() {
            Some(file) => match pi_history::PiHistory::read(sessions, file) {
                Ok(Some(history)) => {
                    let segment = history.segment(
                        &turn.target.attempt_id,
                        &turn.submission_id,
                        &turn.message_id,
                    );
                    if let Some(segment) = segment {
                        replay_tail(store, &turn, segment, file);
                    }
                    segment.map(pi_history::classify_segment)
                }
                Ok(None) => None,
                Err(_) => {
                    unreadable = true;
                    None
                }
            },
            None => None,
        };
        let context_compaction = outcome
            .as_ref()
            .is_some_and(|outcome| outcome.context_compaction);
        let (detail, leaf) = if unreadable {
            (RESULT_UNCONFIRMED, None)
        } else {
            match outcome {
                Some(outcome) if outcome.final_reply.is_some() => {
                    (RECOVERED_COMMITTED, outcome.leaf)
                }
                Some(outcome) if outcome.unresolved_tool_calls == 0 => (HOST_EXITED, outcome.leaf),
                Some(outcome) => (RESULT_UNCONFIRMED, outcome.leaf),
                // No marker in the file: the model was never asked.
                None => (HOST_EXITED, None),
            }
        };
        let state = if detail == RECOVERED_COMMITTED {
            TurnState::Succeeded
        } else {
            TurnState::Interrupted
        };
        store.mark_recovered(
            &turn.target,
            state,
            detail,
            leaf.as_deref(),
            context_compaction,
        )?;
        settlements.push(TurnSettlement {
            target: turn.target.clone(),
            message_id: turn.message_id.clone(),
            outcome: if detail == RECOVERED_COMMITTED {
                "completed"
            } else {
                "interrupted"
            },
            cause: detail,
        });
        receipt.settled += 1;
        match detail {
            RECOVERED_COMMITTED => receipt.committed += 1,
            RESULT_UNCONFIRMED => receipt.result_unconfirmed += 1,
            _ => receipt.interrupted += 1,
        }
    }
    Ok((receipt, settlements))
}

/// Record the entries Pi durably wrote past the cursor the host confirmed.
/// The worker writes the session file before it reports an entry, so a host
/// that exits between the two leaves those facts in the file only. They are
/// recorded here the way the live host would have, through the same cursor
/// and pairing, so the work process covers every entry the settlement reads.
/// What only the live host could learn stays unknown: a rebuilt step has no
/// tool name, operation or execution, and its outcome is what Pi committed.
/// A tail that cannot be continued is left as it was; the attempt still settles.
fn replay_tail(store: &mut TurnStore, turn: &TurnSnapshot, segment: &[pi_history::Entry], file: &str) {
    let start = match &turn.pi_leaf {
        None => 0,
        Some(leaf) => match segment.iter().position(|entry| &entry.id == leaf) {
            Some(position) => position + 1,
            None => return,
        },
    };
    let mut preceded = segment[..start].iter().any(|entry| reply_text(entry).is_some());
    for entry in &segment[start..] {
        let mut events = CommitEvents::default();
        // The text of a step that goes on to call tools is a reply fragment.
        // The worker separates the text of two model steps with one blank
        // line, which belongs to neither step's own text.
        if calls_tools(entry) {
            if let Some(text) = reply_text(entry) {
                events.fragment = Some(ReplyFragment {
                    text: text.to_owned(),
                    prefix: if preceded { 2 } else { 0 },
                });
            }
        }
        if let Err(error) = store.record_commit_with(&turn.target, &entry.commit(file), &events) {
            record_event_failure("recovery", &error);
            return;
        }
        preceded |= reply_text(entry).is_some();
    }
}

/// The reply text an assistant entry holds, when it holds any.
fn reply_text(entry: &pi_history::Entry) -> Option<&str> {
    match &entry.kind {
        pi_history::EntryKind::Message(message)
            if message.role == pi_history::Role::Assistant && !message.text.is_empty() =>
        {
            Some(message.text.as_str())
        }
        _ => None,
    }
}

/// Whether the entry is an assistant step that declares tool calls.
fn calls_tools(entry: &pi_history::Entry) -> bool {
    matches!(
        &entry.kind,
        pi_history::EntryKind::Message(message)
            if message.role == pi_history::Role::Assistant && !message.tool_call_ids.is_empty()
    )
}

fn record_projection_failure(stage: &str, error: &str) {
    append_native_diagnostic_event_with_payload(
        "chat-turn-projection",
        "warn",
        "hosted chat display index write failed",
        Some("projection-write-failed"),
        Some(serde_json::json!({ "stage": stage, "detail": error })),
    );
}

/// A work event the store did not record. One that arrives after its attempt
/// settled is expected and changes nothing; any other refusal is evidence.
fn record_event_failure(stage: &str, error: &str) {
    if error == "turn-not-running" {
        return;
    }
    append_native_diagnostic_event_with_payload(
        "chat-turn-event",
        "warn",
        "hosted chat work event was not recorded",
        Some("event-write-failed"),
        Some(serde_json::json!({ "stage": stage, "detail": error })),
    );
}

impl HostState {
    fn settle(&mut self, target: &TurnTarget) -> Result<(), String> {
        let Some(live) = self.live.get(target) else {
            return Ok(());
        };
        let Some(result) = &live.result else {
            return Ok(());
        };
        let (state, detail) = outcome_of(live.stop, result);
        let projection_pending = live.projection_pending;
        self.settle_with(target, state, detail, projection_pending)
    }

    fn settle_with(
        &mut self,
        target: &TurnTarget,
        state: TurnState,
        detail: Option<String>,
        projection_pending: bool,
    ) -> Result<(), String> {
        let turn = self.store.get(target)?.ok_or("turn-not-found")?;
        if !self
            .store
            .set_state(target, turn.state, state, detail.as_deref())?
        {
            return Err("turn-state-write-conflict".into());
        }
        self.store
            .set_projection_pending(target, projection_pending)?;
        if let Some(live) = self.live.remove(target) {
            let mut settled = turn;
            settled.state = state;
            settled.detail = detail;
            settled.projection_pending = projection_pending;
            self.views.settled(settled, live.view);
        }
        Ok(())
    }
}

static HOST: OnceLock<Arc<TurnHost>> = OnceLock::new();
static HOST_INIT: Mutex<()> = Mutex::new(());

/// Opens the turn host for the profile this process serves. Recovery of the
/// attempts a previous process left open runs here, so it happens once per
/// process whether or not the caller is the first hosted command.
fn open_profile_host(app: Option<tauri::AppHandle>) -> Result<TurnHost, String> {
    let path = Profile::detect()?.conversations_root().join(DATABASE_FILE);
    TurnHost::open_with_app(&path, app)
}

/// The host exists from startup, not from the first hosted command: a window
/// command must never be first to write a conversation the host owns, and
/// attempts interrupted by an exit are settled before the user sees them.
/// A profile that cannot be opened now is reported and retried by the next
/// hosted command.
pub(crate) fn startup(app: &tauri::App) {
    if !crate::commands::ai::pi_supported_platform() {
        return;
    }
    let Ok(_init) = HOST_INIT.lock() else {
        return;
    };
    if HOST.get().is_some() {
        return;
    }
    match open_profile_host(Some(app.handle().clone())) {
        Ok(host) => {
            let _ = HOST.set(Arc::new(host));
        }
        Err(error) => {
            append_native_diagnostic_event_with_payload(
                "chat-turn-startup",
                "warn",
                "hosted chat turn host could not be opened at startup",
                Some("turn-host-unavailable"),
                Some(serde_json::json!({ "stage": "startup", "detail": error })),
            );
        }
    }
}

pub(crate) fn has_active_turns() -> bool {
    HOST.get()
        .is_some_and(|host| host.lock().map_or(true, |state| !state.live.is_empty()))
}

pub(crate) fn note_hosted_app_tool_started(target: &TurnTarget) {
    if let Some(host) = HOST.get() {
        if let Ok(mut state) = host.lock() {
            state.activity(target, crate::commands::ai::HostedActivity::WorkStarted);
        }
    }
}

pub(crate) fn check_suite_drained(suite_id: &str) -> Result<(), String> {
    if let Some(host) = HOST.get() {
        if !host.lock()?.store.active(Some(suite_id))?.is_empty() {
            return Err("hosted-suite-turns-active".into());
        }
    }
    Ok(())
}

pub(crate) async fn drain_suite(suite_id: &str) -> Result<(), String> {
    if let Some(host) = HOST.get() {
        host.drain_suite(suite_id, STOP_TIMEOUT).await?;
    }
    Ok(())
}

pub(crate) fn shutdown() {
    if let Some(host) = HOST.get() {
        let active = host
            .lock()
            .map(|state| state.live.keys().cloned().collect::<Vec<_>>());
        for target in active.unwrap_or_default() {
            let _ = host.request_stop(&target, StopReason::Exit);
        }
    }
}

pub(crate) fn wait_for_shutdown() {
    let expires = std::time::Instant::now() + Duration::from_secs(3);
    while has_active_turns() && std::time::Instant::now() < expires {
        std::thread::sleep(POLL_INTERVAL);
    }
}
