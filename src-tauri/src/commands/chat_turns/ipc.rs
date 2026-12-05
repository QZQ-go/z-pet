use super::*;
use crate::{
    commands::{
        ai, assistant, chat_database, policy, preferences, suite_lifecycle, update_quiesce,
    },
    profile::{Profile, DEFAULT_IDENTIFIER},
};
use tauri::{Manager, WebviewWindow};

const CHAT_WINDOWS: &[&str] = &["pet-chat", "pet-quick-input"];
pub(super) const MAX_LIVE_REPLY_BYTES: usize = 1024 * 1024;

fn open_host(
    window: &WebviewWindow,
    allowed: &[&str],
    command: &str,
) -> Result<&'static Arc<TurnHost>, String> {
    policy::require_window_label(window, allowed, command)?;
    if !cfg!(debug_assertions)
        || window.app_handle().config().identifier == DEFAULT_IDENTIFIER
        || std::env::var("ZPET_HOSTED_CHAT").as_deref() != Ok("1")
    {
        return Err("hosted-chat-disabled".into());
    }
    if let Some(host) = HOST.get() {
        return Ok(host);
    }
    let _init = HOST_INIT.lock().map_err(|_| "turn-host-unavailable")?;
    if let Some(host) = HOST.get() {
        return Ok(host);
    }
    let path = Profile::detect()?.conversations_root().join(DATABASE_FILE);
    let host = Arc::new(TurnHost::open(&path)?);
    Ok(HOST.get_or_init(|| host))
}

fn require_active_suite(profile: &Profile, suite_id: &str) -> Result<(), String> {
    match preferences::PreferencesStore::new(&profile.data_root()).load() {
        preferences::LoadStatus::Ready { preferences, .. }
            if preferences["suiteLibrary"]["activeSuiteId"].as_str() == Some(suite_id) =>
        {
            Ok(())
        }
        _ => Err("active-suite-mismatch".into()),
    }
}

#[tauri::command]
pub(crate) fn chat_turn_submit(
    window: WebviewWindow,
    mut input: TurnSubmission,
    route: ai::HostedPiRoute,
    context: Option<ai::HostedPiTurnContext>,
) -> Result<TurnAdmission, String> {
    let host = open_host(&window, CHAT_WINDOWS, "chat_turn_submit")?;
    if let Some(replay) = host.lock()?.store.replay(&input)? {
        return Ok(TurnAdmission::Replay(replay));
    }
    route.validate()?;
    let context = context.unwrap_or_default();
    context.validate()?;
    input.has_attachments = context.has_attachments();
    let profile = Profile::detect()?;
    let _lifecycle = suite_lifecycle::read_guard();
    let (admission, receiver) =
        assistant::with_suite_stream_admission_at(profile.home(), &input.suite_id, |_| {
            host.admit(&input, || {
                if ai::is_shutting_down() || update_quiesce::is_install_active() {
                    return Err("app-quiescing".into());
                }
                require_active_suite(&profile, &input.suite_id)?;
                chat_database::validate_hosted_conversation(&input.conversation_id, &input.suite_id)
            })
        })??;
    if let (TurnAdmission::Accepted(turn), Some(cancel)) = (&admission, receiver) {
        tauri::async_runtime::spawn(run_turn(
            Arc::clone(host),
            window.app_handle().clone(),
            window.label().to_owned(),
            turn.clone(),
            route,
            context,
            cancel,
        ));
    }
    Ok(admission)
}

async fn run_turn(
    host: Arc<TurnHost>,
    app: tauri::AppHandle,
    owner: String,
    turn: TurnSnapshot,
    route: ai::HostedPiRoute,
    context: ai::HostedPiTurnContext,
    mut cancel: watch::Receiver<bool>,
) {
    let target = &turn.target;
    let outcome = match host.start(target) {
        Ok(true) if !*cancel.borrow() => {
            execute(&host, &app, &owner, &turn, &route, context, &mut cancel).await
        }
        Ok(_) => Err("turn-cancelled-before-dispatch".into()),
        Err(error) => Err(error),
    };
    let mut result = host.complete(target, outcome);
    while result.is_err() {
        tokio::time::sleep(Duration::from_secs(1)).await;
        result = host.lock().and_then(|mut state| state.settle(target));
    }
}

/// Runs one admitted attempt. The message is shown before anything is
/// dispatched; Pi's history is checked before the attempt is reported complete.
async fn execute(
    host: &Arc<TurnHost>,
    app: &tauri::AppHandle,
    owner: &str,
    turn: &TurnSnapshot,
    route: &ai::HostedPiRoute,
    context: ai::HostedPiTurnContext,
    cancel: &mut watch::Receiver<bool>,
) -> Result<(), String> {
    let target = &turn.target;
    if let Err(error) = host.project_opening(turn) {
        host.mark_projection_pending(target)?;
        record_projection_failure("admission", &error);
        return Err("chat-projection-failed".into());
    }
    let mut task = assistant::hosted::begin_task(
        app,
        &target.suite_id,
        &target.conversation_id,
        &turn.message_id,
        &target.attempt_id,
        owner,
        &turn.message,
        context.skills_snapshot_id.as_deref(),
        cancel.clone(),
    )?;
    let bound = host.lock()?.store.set_task(target, task.hosted_id());
    // Text is saved while it streams, so a later start can show what arrived.
    let flusher = tokio::spawn({
        let host = Arc::clone(host);
        let target = target.clone();
        async move {
            loop {
                tokio::time::sleep(REPLY_FLUSH_INTERVAL).await;
                if !host.is_live(&target) {
                    break;
                }
                let _ = host.flush(&target);
            }
        }
    });
    // A frame the cursor refuses ends the stream; its reason ends the attempt.
    let refused = Arc::new(std::sync::Mutex::new(None));
    let commit = {
        let refused = Arc::clone(&refused);
        move |commit: TurnCommit| match host.record_commit(target, &commit) {
            Ok(()) => Ok(()),
            Err(error) => {
                *refused.lock().unwrap() = Some(error.clone());
                Err(error)
            }
        }
    };
    let observe = |delta: String| host.observe(target, delta);
    let mut result = match bound.and_then(|()| host.session_binding(turn, task.workspace_path())) {
        Ok(binding) => {
            ai::run_hosted_pi(
                route,
                turn,
                context,
                owner,
                cancel,
                Some(&mut task),
                &observe,
                Some(ai::HostedSession {
                    binding,
                    commit: &commit,
                }),
            )
            .await
        }
        Err(error) => Err(error),
    };
    flusher.abort();
    if let Some(error) = refused.lock().unwrap().clone() {
        result = Err(error);
    }
    let outcome = match host.begin_finishing(target)? {
        Some(StopReason::Exit | StopReason::SuiteSwitch) => "interrupted",
        Some(_) => "cancelled",
        None if result.is_ok() => "completed",
        None => "failed",
    };
    loop {
        if task.finish_hosted(outcome).await.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    host.finish(turn, result).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnView {
    #[serde(flatten)]
    turn: TurnSnapshot,
    approval_id: Option<String>,
    live_reply: Option<String>,
}

#[tauri::command]
pub(crate) fn chat_turn_list(
    window: WebviewWindow,
    suite_id: String,
    conversation_id: String,
) -> Result<Vec<TurnView>, String> {
    let host = open_host(&window, CHAT_WINDOWS, "chat_turn_list")?;
    // A conversation whose last write failed is brought level before it is shown.
    if let Err(error) = host.repair(Some(&suite_id), Some(&conversation_id)) {
        record_projection_failure("list", &error);
    }
    let snapshots = {
        let state = host.lock()?;
        state
            .store
            .conversation(&suite_id, &conversation_id)?
            .into_iter()
            .map(|turn| {
                let live = state.live.get(&turn.target);
                TurnView {
                    turn,
                    approval_id: None,
                    live_reply: live.map(|live| live.reply.clone()),
                }
            })
            .collect::<Vec<_>>()
    };
    snapshots
        .into_iter()
        .map(|mut view| {
            if let (TurnState::Running, Some(id)) = (view.turn.state, &view.turn.task_id) {
                view.approval_id = assistant::hosted::status(
                    window.app_handle(),
                    &suite_id,
                    &conversation_id,
                    &view.turn.target.attempt_id,
                    id,
                )?
                .and_then(|status| status.approval_id);
                if view.approval_id.is_some() {
                    view.turn.state = TurnState::AwaitingApproval;
                }
            }
            Ok(view)
        })
        .collect()
}

#[tauri::command]
pub(crate) async fn chat_turn_stop(
    window: WebviewWindow,
    target: TurnTarget,
) -> Result<(), String> {
    let host = open_host(&window, CHAT_WINDOWS, "chat_turn_stop")?;
    host.request_stop(&target, StopReason::User)?;
    host.wait_stopped(&target, STOP_TIMEOUT).await
}

#[tauri::command]
pub(crate) fn chat_turn_resolve_approval(
    window: WebviewWindow,
    target: TurnTarget,
    task_id: String,
    approval_id: String,
    allow: bool,
) -> Result<(), String> {
    open_host(&window, &["pet-chat"], "chat_turn_resolve_approval")?;
    assistant::hosted::resolve_approval(
        window.app_handle(),
        &window,
        &target.suite_id,
        &target.conversation_id,
        &target.attempt_id,
        &task_id,
        &approval_id,
        allow,
    )
}

#[tauri::command]
pub(crate) async fn chat_turn_delete(
    window: WebviewWindow,
    suite_id: String,
    conversation_id: String,
    confirmed_attempt_id: Option<String>,
) -> Result<(), String> {
    let host = open_host(&window, &["pet-chat"], "chat_turn_delete")?;
    let active = {
        let state = host.lock()?;
        state
            .store
            .active(Some(&suite_id))?
            .into_iter()
            .find(|turn| turn.target.conversation_id == conversation_id)
    };
    if let Some(turn) = active {
        if confirmed_attempt_id.as_deref() != Some(&turn.target.attempt_id) {
            return Err("turn-delete-confirmation-required".into());
        }
        host.request_stop(&turn.target, StopReason::Delete)?;
        host.wait_stopped(&turn.target, STOP_TIMEOUT).await?;
    }
    let mut state = host.lock()?;
    if state
        .store
        .active(Some(&suite_id))?
        .iter()
        .any(|turn| turn.target.conversation_id == conversation_id)
    {
        return Err("turn-delete-confirmation-required".into());
    }
    // The model history goes first: a conversation that cannot lose its file
    // is not deleted at all, and a retry finds the file already gone.
    let session_file = state
        .store
        .conversation(&suite_id, &conversation_id)?
        .first()
        .map(|turn| (turn.pi_session_id.clone(), turn.pi_session_file.clone()));
    if let Some((pi_session_id, bound)) = &session_file {
        let directory = state.store.sessions_directory();
        let file = bound.clone().or_else(|| {
            pi_history::PiHistory::discover(directory, pi_session_id)
                .ok()
                .flatten()
        });
        if let Some(file) = file {
            match std::fs::remove_file(directory.join(file)) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => return Err("pi-session-delete-failed".into()),
            }
        }
    }
    chat_database::delete_hosted_conversation(&conversation_id, &suite_id)?;
    state.store.delete(&suite_id, &conversation_id)?;
    Ok(())
}

pub(crate) fn guard_legacy_delete(suite_id: &str, conversation_id: &str) -> Result<(), String> {
    if let Some(host) = HOST.get() {
        if !host
            .lock()?
            .store
            .conversation(suite_id, conversation_id)?
            .is_empty()
        {
            return Err("hosted-conversation-delete-required".into());
        }
    }
    Ok(())
}
