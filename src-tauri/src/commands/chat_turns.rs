mod ipc;
mod store;
#[cfg(test)]
mod tests;

pub(crate) use ipc::*;

use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex, MutexGuard, OnceLock},
    time::Duration,
};
use store::TurnStore;
use tokio::sync::watch;

pub(crate) const DATABASE_FILE: &str = "hosted-turns.sqlite";

const STOP_TIMEOUT: Duration = Duration::from_secs(5);
const POLL_INTERVAL: Duration = Duration::from_millis(20);

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnSubmission {
    suite_id: String,
    conversation_id: String,
    submission_id: String,
    message: Option<String>,
    retry_attempt_id: Option<String>,
    #[serde(skip)]
    has_attachments: bool,
}

#[derive(Clone, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnTarget {
    suite_id: String,
    conversation_id: String,
    pub(crate) attempt_id: String,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum TurnState {
    Accepted,
    Running,
    AwaitingApproval,
    Stopping,
    StopFailed,
    Succeeded,
    Cancelled,
    Failed,
    Interrupted,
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
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", content = "turn", rename_all = "kebab-case")]
pub(crate) enum TurnAdmission {
    Accepted(TurnSnapshot),
    Replay(TurnSnapshot),
    Busy(TurnSnapshot),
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

struct LiveTurn {
    cancel: watch::Sender<bool>,
    stop: Option<StopReason>,
    finishing: bool,
    reply: String,
    result: Option<Result<(), String>>,
}

struct HostState {
    store: TurnStore,
    live: HashMap<TurnTarget, LiveTurn>,
}

struct TurnHost(Mutex<HostState>);

impl TurnHost {
    fn open(path: &Path) -> Result<Self, String> {
        let mut store = TurnStore::open(path)?;
        store.recover_interrupted()?;
        Ok(Self(Mutex::new(HostState {
            store,
            live: HashMap::new(),
        })))
    }

    fn lock(&self) -> Result<MutexGuard<'_, HostState>, String> {
        self.0.lock().map_err(|_| "turn-host-unavailable".into())
    }

    fn admit(
        &self,
        input: &TurnSubmission,
        authorize_new: impl FnOnce() -> Result<(), String>,
    ) -> Result<(TurnAdmission, Option<watch::Receiver<bool>>), String> {
        let mut host = self.lock()?;
        if let Some(replay) = host.store.replay(input)? {
            return Ok((TurnAdmission::Replay(replay), None));
        }
        authorize_new()?;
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
                    result: None,
                },
            );
            Some(receiver)
        } else {
            None
        };
        Ok((admission, receiver))
    }

    fn start(&self, target: &TurnTarget) -> Result<bool, String> {
        self.lock()?
            .store
            .set_state(target, TurnState::Accepted, TurnState::Running, None)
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

    fn complete(&self, target: &TurnTarget, outcome: Result<(), String>) -> Result<(), String> {
        let mut host = self.lock()?;
        if let Some(live) = host.live.get_mut(target) {
            live.result = Some(outcome);
        }
        host.settle(target)
    }
}

impl HostState {
    fn settle(&mut self, target: &TurnTarget) -> Result<(), String> {
        let Some(live) = self.live.get(target) else {
            return Ok(());
        };
        let Some(result) = &live.result else {
            return Ok(());
        };
        let (state, detail) = match (live.stop, result) {
            (Some(reason), _) => {
                let (state, detail) = reason.outcome();
                (state, Some(detail))
            }
            (None, Ok(())) => (TurnState::Succeeded, None),
            (None, Err(error)) => (TurnState::Failed, Some(error.as_str())),
        };
        let turn = self.store.get(target)?.ok_or("turn-not-found")?;
        if !self.store.set_state(target, turn.state, state, detail)? {
            return Err("turn-state-write-conflict".into());
        }
        self.live.remove(target);
        Ok(())
    }
}

static HOST: OnceLock<Arc<TurnHost>> = OnceLock::new();
static HOST_INIT: Mutex<()> = Mutex::new(());

pub(crate) fn has_active_turns() -> bool {
    HOST.get()
        .is_some_and(|host| host.lock().map_or(true, |state| !state.live.is_empty()))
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
