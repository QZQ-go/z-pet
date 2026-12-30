use super::*;
use crate::{
    commands::{
        ai, assistant, chat_database, policy, preferences, suite_lifecycle, update_quiesce,
    },
    profile::Profile,
};
use tauri::{Manager, WebviewWindow};

const CHAT_WINDOWS: &[&str] = &["pet-chat", "pet-quick-input"];
pub(super) const MAX_LIVE_REPLY_BYTES: usize = 1024 * 1024;
const PUBLISH_INTERVAL: Duration = Duration::from_millis(80);

/// Hosted turns are the chat path on every platform that ships the Pi session
/// runtime. There is no opt-in switch: the window path no longer serves these
/// builds, so a switch could only disable chat.
#[tauri::command]
pub(crate) fn chat_turn_enabled(window: WebviewWindow) -> Result<bool, String> {
    policy::require_window_label(&window, updates::WINDOWS, "chat_turn_enabled")?;
    Ok(ai::pi_supported_platform())
}

fn open_host(
    window: &WebviewWindow,
    allowed: &[&str],
    command: &str,
) -> Result<&'static Arc<TurnHost>, String> {
    policy::require_window_label(window, allowed, command)?;
    if !ai::pi_supported_platform() {
        return Err("hosted-chat-disabled".into());
    }
    if let Some(host) = HOST.get() {
        return Ok(host);
    }
    let _init = HOST_INIT.lock().map_err(|_| "turn-host-unavailable")?;
    if let Some(host) = HOST.get() {
        return Ok(host);
    }
    // Startup usually opened it; a profile that was unreadable then is retried here.
    let host = Arc::new(open_profile_host(Some(window.app_handle().clone()))?);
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

/// Host-owned companion identity lookup for desktop interaction.  It never
/// accepts a model or conversation from the WebView.
pub(crate) fn interaction_companion_target(suite_id: &str) -> Result<CompanionTarget, String> {
    let host = HOST
        .get()
        .ok_or_else(|| "hosted-chat-unavailable".to_string())?;
    host.lock()
        .map_err(|_| "hosted-chat-unavailable".to_string())?
        .store
        .companion_target(suite_id)
}

#[tauri::command]
pub(crate) fn chat_companion_target(
    window: WebviewWindow,
    suite_id: String,
) -> Result<CompanionTarget, String> {
    let host = open_host(&window, CHAT_WINDOWS, "chat_companion_target")?;
    let _lifecycle = suite_lifecycle::read_guard();
    require_active_suite(&Profile::detect()?, &suite_id)?;
    host.lock()?.store.companion_target(&suite_id)
}

#[tauri::command]
pub(crate) fn chat_companion_set_model(
    window: WebviewWindow,
    suite_id: String,
    model_selection: ChatModelSelection,
    expected_version: i64,
) -> Result<CompanionTarget, String> {
    let host = open_host(&window, &["pet-chat"], "chat_companion_set_model")?;
    let _lifecycle = suite_lifecycle::read_guard();
    require_active_suite(&Profile::detect()?, &suite_id)?;
    let mut state = host.lock()?;
    let target = state
        .store
        .set_companion_model(&suite_id, &model_selection, expected_version)?;
    crate::commands::pet_interaction::invalidate_all(window.app_handle());
    state.views.changed(&TurnTarget {
        suite_id,
        conversation_id: target.conversation_id.clone(),
        attempt_id: String::new(),
    });
    Ok(target)
}

pub(super) fn validate_window_submission(
    label: &str,
    input: &TurnSubmission,
) -> Result<(), String> {
    if label == "pet-quick-input"
        && (input.companion.is_none()
            || input.retry_attempt_id.is_some()
            || input.edits_message_id.is_some())
    {
        return Err("companion-new-message-required".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn chat_turn_submit(
    window: WebviewWindow,
    mut input: TurnSubmission,
    route: ai::HostedPiRoute,
    context: Option<ai::HostedPiTurnContext>,
) -> Result<TurnAdmission, String> {
    let host = open_host(&window, CHAT_WINDOWS, "chat_turn_submit")?;
    validate_window_submission(window.label(), &input)?;
    let profile = Profile::detect()?;
    let _lifecycle = suite_lifecycle::read_guard();
    require_active_suite(&profile, &input.suite_id)?;
    if let Some(replay) = host.lock()?.store.replay(&input)? {
        return Ok(TurnAdmission::Replay(replay));
    }
    route.validate()?;
    if let Some(selection) = &input.first_model_selection {
        if input.retry_attempt_id.is_some() || input.edits_message_id.is_some()
            || !route.validates_first_selection(selection)
        {
            return Err("invalid-first-model-selection".into());
        }
    }
    if input
        .companion
        .as_ref()
        .is_some_and(|value| !route.validates_first_selection(&value.model_selection))
    {
        return Err("hosted-model-selection-changed".into());
    }
    let mut context = context.unwrap_or_default();
    context.validate()?;
    input.has_attachments = context.has_attachments();
    let (admission, receiver) =
        assistant::with_suite_stream_admission_at(profile.home(), &input.suite_id, |_| {
            host.admit_from(&input, window.label(), || {
                if ai::is_shutting_down() || update_quiesce::is_install_active() {
                    return Err("app-quiescing".into());
                }
                require_active_suite(&profile, &input.suite_id)?;
                if input.companion.is_some() {
                    return chat_database::hosted::reserve_companion(
                        &input.conversation_id,
                        &input.suite_id,
                    )
                    .map(Some);
                }
                chat_database::validate_hosted_conversation(
                    &input.conversation_id,
                    &input.suite_id,
                    input.first_model_selection.as_ref(),
                )
            })
        })??;
    if let (TurnAdmission::Accepted(turn), Some(cancel)) = (&admission, receiver) {
        if input.companion.is_some() {
            let fresh = input.retry_attempt_id.is_none() && input.edits_message_id.is_none();
            context.set_desktop_observation(crate::commands::pet_interaction::admitted(
                window.app_handle(),
                &input.suite_id,
                &turn.target.conversation_id,
                &route,
                fresh,
            ));
        }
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

/// The terminal chat-diagnostics shape of one dispatched attempt. `label` is
/// the task outcome word; `cause` carries only fixed lowercase codes.
struct TurnEvidence {
    label: &'static str,
    cause: Option<String>,
}

/// Only fixed lowercase codes enter the diagnostics terminal; store or
/// protocol text collapses to a bounded refusal code.
fn hosted_failure_cause(error: &str) -> String {
    let code = error.trim();
    if !code.is_empty()
        && code.len() <= 64
        && code
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    {
        code.to_owned()
    } else {
        "hosted-turn-failed".to_owned()
    }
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
    // One chat trace per attempt: the request id is the attempt id, so a stop,
    // a retry and the startup settlement of a lost host all address the same
    // evidence. Diagnostics failures cannot affect the turn.
    let trace = ai::chat_diagnostics::ChatTrace::new(
        &app,
        &target.attempt_id,
        ai::chat_diagnostics::DiagnosticContext {
            trace_id: None,
            conversation_id: Some(target.conversation_id.clone()),
            message_id: Some(turn.message_id.clone()),
        },
        Some(&target.suite_id),
        route.identity().0,
        route.identity().1,
    );
    let (result, evidence) = trace
        .scope(async {
            match host.start(target) {
                Ok(true) if !*cancel.borrow() => {
                    ai::chat_diagnostics::record_hosted_dispatch(&owner);
                    execute(&host, &app, &owner, &turn, &route, context, &mut cancel, &trace).await
                }
                Ok(_) => (
                    Err("turn-cancelled-before-dispatch".into()),
                    Some(TurnEvidence {
                        label: "cancelled",
                        cause: Some("turn-cancelled-before-dispatch".into()),
                    }),
                ),
                Err(error) => {
                    let cause = hosted_failure_cause(&error);
                    (Err(error), Some(TurnEvidence { label: "failed", cause: Some(cause) }))
                }
            }
        })
        .await;
    let evidence = evidence.unwrap_or_else(|| match result.as_ref() {
        Ok(()) => TurnEvidence {
            label: "completed",
            cause: None,
        },
        Err(error) => TurnEvidence {
            label: "failed",
            cause: Some(hosted_failure_cause(error)),
        },
    });
    // execute settles its own terminal once the model outcome is known; this is
    // the safety net for attempts that ended before a worker was dispatched.
    trace.finish_turn(evidence.label, evidence.cause.as_deref());
    let mut result = host.complete(target, result);
    while result.is_err() {
        tokio::time::sleep(Duration::from_secs(1)).await;
        result = host.lock().and_then(|mut state| state.settle(target));
    }
}

/// Runs one admitted attempt. The message is shown before anything is
/// dispatched; Pi's history is checked before the attempt is reported complete.
#[allow(clippy::type_complexity)]
async fn execute(
    host: &Arc<TurnHost>,
    app: &tauri::AppHandle,
    owner: &str,
    turn: &TurnSnapshot,
    route: &ai::HostedPiRoute,
    context: ai::HostedPiTurnContext,
    cancel: &mut watch::Receiver<bool>,
    trace: &ai::chat_diagnostics::ChatTrace,
) -> (Result<(), String>, Option<TurnEvidence>) {
    let target = &turn.target;
    if let Err(error) = host.project_opening(turn) {
        if let Err(error) = host.mark_projection_pending(target) {
            return (Err(error), None);
        }
        record_projection_failure("admission", &error);
        return (
            Err("chat-projection-failed".into()),
            Some(TurnEvidence {
                label: "failed",
                cause: Some("chat-projection-failed".into()),
            }),
        );
    }
    let mut task = match assistant::hosted::begin_task(
        app,
        &target.suite_id,
        &target.conversation_id,
        &turn.message_id,
        &target.attempt_id,
        owner,
        &turn.message,
        context.skills_snapshot_id.as_deref(),
        cancel.clone(),
    ) {
        Ok(task) => task,
        Err(error) => return (Err(error), None),
    };
    let task_id = task.hosted_id().to_owned();
    let bound = match host.lock() {
        Ok(mut state) => state
            .store
            .set_task(target, &task_id)
            .map(|()| state.views.changed(target)),
        Err(error) => return (Err(error), None),
    };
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
    let publisher = tokio::spawn({
        let host = Arc::clone(host);
        let target = target.clone();
        let read_task =
            task.hosted_status_reader(target.conversation_id.clone(), target.attempt_id.clone());
        async move {
            loop {
                tokio::time::sleep(PUBLISH_INTERVAL).await;
                let task = read_task();
                let Ok(mut state) = host.lock() else {
                    break;
                };
                if !state.live.contains_key(&target) {
                    break;
                }
                state.publish(&target, task);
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
    let (activity, tool_call) = host.notes(target);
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
                    activity: Some(&activity),
                    tool_call: Some(&tool_call),
                }),
            )
            .await
        }
        Err(error) => Err(error),
    };
    flusher.abort();
    publisher.abort();
    let refused_error = refused.lock().unwrap().clone();
    if let Some(error) = &refused_error {
        result = Err(error.clone());
    }
    let stop = match host.begin_finishing(target) {
        Ok(stop) => stop,
        Err(error) => return (Err(error), None),
    };
    let outcome = match stop {
        Some(StopReason::Exit | StopReason::SuiteSwitch) => "interrupted",
        Some(_) => "cancelled",
        None if result.is_ok() => "completed",
        None => "failed",
    };
    let cause = match stop {
        Some(reason) => Some(reason.outcome().1.to_owned()),
        None if result.is_ok() => None,
        None => Some(match refused_error {
            Some(_) => "session-commit-refused".to_owned(),
            None => result
                .as_ref()
                .err()
                .map(|error| hosted_failure_cause(error))
                .unwrap_or_else(|| "hosted-turn-failed".into()),
        }),
    };
    // The model outcome is known: close the trace before the display work, so
    // a slow projection cannot delay the terminal evidence.
    trace.finish_turn(outcome, cause.as_deref());
    if let Err(error) = host.lock().map(|mut state| state.publish(target, None)) {
        return (Err(error), None);
    }
    loop {
        if task.finish_hosted(outcome).await.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    (
        host.finish(turn, result).await,
        Some(TurnEvidence {
            label: outcome,
            cause,
        }),
    )
}

#[tauri::command]
pub(crate) fn chat_turn_list(
    window: WebviewWindow,
    suite_id: String,
    conversation_id: Option<String>,
    attempt_ids: Option<Vec<String>>,
) -> Result<updates::TurnList, String> {
    let host = open_host(&window, updates::WINDOWS, "chat_turn_list")?;
    let conversation_id = conversation_id.as_deref();
    if attempt_ids.as_ref().is_some_and(|ids| {
        window.label() != "pet-chat" || conversation_id.is_none() || ids.len() > 256
    }) {
        return Err("invalid-attempt-page".into());
    }
    if window.label() == "main" {
        if conversation_id.is_some() {
            return Err("window-not-allowed".into());
        }
        let profile = Profile::detect()?;
        let mut state = host.lock()?;
        // Serialize the active-suite check with the receipt so a superseded
        // main-window read cannot replace a newer suite's subscription.
        require_active_suite(&profile, &suite_id)?;
        let snapshot = state.snapshot(&suite_id, None, window.label())?;
        state.views.desktop_snapshot_observed(&suite_id);
        return Ok(snapshot);
    }
    require_active_suite(&Profile::detect()?, &suite_id)?;
    // A conversation whose last write failed is brought level before it is shown.
    if let Some(conversation_id) = conversation_id {
        if window.label() == "pet-quick-input"
            && !host
                .lock()?
                .store
                .is_companion(&suite_id, conversation_id)?
        {
            return Err("companion-target-changed".into());
        }
        if let Err(error) = host.repair(Some(&suite_id), Some(conversation_id)) {
            record_projection_failure("list", &error);
        }
    }
    host.lock()?.snapshot_page(
        &suite_id,
        conversation_id,
        window.label(),
        attempt_ids.as_deref(),
    )
}

#[tauri::command]
pub(crate) async fn chat_turn_stop(
    window: WebviewWindow,
    target: TurnTarget,
) -> Result<(), String> {
    let host = open_host(&window, CHAT_WINDOWS, "chat_turn_stop")?;
    require_active_suite(&Profile::detect()?, &target.suite_id)?;
    if window.label() == "pet-quick-input"
        && !host
            .lock()?
            .store
            .is_companion(&target.suite_id, &target.conversation_id)?
    {
        return Err("companion-target-changed".into());
    }
    host.request_stop(&target, StopReason::User)?;
    host.wait_stopped(&target, STOP_TIMEOUT).await
}

#[tauri::command]
pub(crate) async fn fork_hosted_chat_session(
    window: WebviewWindow,
    input: fork::ForkRequest,
) -> Result<chat_database::ChatSession, String> {
    let host = open_host(&window, &["pet-chat"], "fork_hosted_chat_session")?;
    if !fork::creation_enabled() {
        return Err("hosted-fork-disabled".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _lifecycle = suite_lifecycle::read_guard();
        require_active_suite(&Profile::detect()?, &input.suite_id)?;
        if ai::is_shutting_down() || update_quiesce::is_install_active() {
            return Err("app-quiescing".into());
        }
        let request_id = input.request_id.clone();
        host.create_fork(input, |payload| {
            let result =
                tauri::async_runtime::block_on(ai::prepare_session_fork(&request_id, payload))?;
            serde_json::from_value(result).map_err(|_| "hosted-fork-worker-receipt-invalid".into())
        })
    })
    .await
    .map_err(|_| "hosted-fork-unavailable".to_owned())?
}

#[tauri::command]
pub(crate) async fn chat_turn_delete(
    window: WebviewWindow,
    suite_id: String,
    conversation_id: String,
    confirmed_attempt_id: Option<String>,
) -> Result<(), String> {
    let host = open_host(&window, &["pet-chat"], "chat_turn_delete")?;
    let profile = Profile::detect()?;
    require_active_suite(&profile, &suite_id)?;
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
    let _lifecycle = suite_lifecycle::read_guard();
    require_active_suite(&profile, &suite_id)?;
    let mut state = host.lock()?;
    let companion = state.store.is_companion(&suite_id, &conversation_id)?;
    state.delete_conversation(&suite_id, &conversation_id)?;
    if companion {
        crate::commands::pet_interaction::invalidate_all(window.app_handle());
    }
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
