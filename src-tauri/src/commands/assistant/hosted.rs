//! Native tool ownership for application-hosted chat turns.

use super::{
    app_suite, app_tools::HostRequest, begin_task_with_scope, owner, valid_id, Active, Suite, Task,
    TaskGuard,
};
use ring::rand::{SecureRandom, SystemRandom};
use serde_json::json;
use tauri::{AppHandle, WebviewWindow};
use tokio::sync::watch;

pub(super) struct Origin<'a> {
    pub(super) attempt_id: &'a str,
    pub(super) cancel: watch::Receiver<bool>,
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn begin_task(
    app: &AppHandle,
    suite_id: &str,
    conversation_id: &str,
    message_id: &str,
    attempt_id: &str,
    owner_label: &str,
    user_request: &str,
    skills_snapshot_id: Option<&str>,
    cancel: watch::Receiver<bool>,
) -> Result<TaskGuard, String> {
    if !valid_id(conversation_id) || !valid_id(message_id) || !valid_id(attempt_id) {
        return Err("invalid-turn-identity".into());
    }
    let mut random = [0u8; 16];
    SystemRandom::new()
        .fill(&mut random)
        .map_err(|_| "task-id-unavailable")?;
    let suffix: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
    let task_id = format!("hosted-task-{suffix}");
    begin_task_with_scope(
        app,
        suite_id,
        &task_id,
        owner_label,
        user_request,
        Some(conversation_id),
        Some(message_id),
        skills_snapshot_id,
        Some(Origin { attempt_id, cancel }),
    )
}

#[cfg(test)]
#[allow(clippy::too_many_arguments)]
pub(crate) fn begin_task_for_test(
    root: &std::path::Path,
    suite_id: &str,
    conversation_id: &str,
    message_id: &str,
    attempt_id: &str,
    owner_label: &str,
    user_request: &str,
    cancel: watch::Receiver<bool>,
) -> Result<TaskGuard, String> {
    super::begin_task_at_with_scope(
        root,
        suite_id,
        attempt_id,
        owner_label,
        user_request,
        Some(conversation_id),
        Some(message_id),
        None,
        None,
        Some(Origin { attempt_id, cancel }),
    )
}

pub(super) fn is_hosted_task(state: &Suite, task_id: &str) -> bool {
    state
        .tasks
        .iter()
        .any(|task| task.id == task_id && task.attempt_id.is_some())
}

pub(super) fn validate_app_tool_scope(
    state: &Suite,
    task_id: &str,
    target: Option<&crate::commands::chat_turns::TurnTarget>,
) -> Result<(), String> {
    let task = state.tasks.iter().find(|task| task.id == task_id);
    match (task, target) {
        (Some(task), Some(target))
            if task
                .conversation_id
                .as_deref()
                .zip(task.attempt_id.as_deref())
                .is_some_and(|(conversation, attempt)| {
                    target.matches(&state.id, conversation, attempt)
                }) =>
        {
            Ok(())
        }
        (Some(task), None) if task.attempt_id.is_some() => {
            Err("hosted-task-requires-turn-control".into())
        }
        (_, Some(_)) => Err("task-not-found".into()),
        (_, None) => Ok(()),
    }
}

/// A scoped hosted request from either composer goes to the chat renderer.
/// Callers validate the turn target before using it as a routing credential.
pub(super) fn can_handle_app_request(active: &Active, label: &str, scoped: bool) -> bool {
    let owns_request = if scoped {
        label == "pet-chat" && matches!(active.owner.as_str(), "pet-chat" | "pet-quick-input")
    } else {
        active.owner == label
    };
    active.live() && owns_request
}

#[tauri::command]
pub(crate) fn assistant_claim_hosted_app_tool(
    app: AppHandle,
    window: WebviewWindow,
    suite_id: String,
    task_id: String,
    request_id: String,
    target: crate::commands::chat_turns::TurnTarget,
) -> Result<(), String> {
    owner(&window)?;
    let suite = app_suite(&app, &suite_id)?;
    {
        let mut locked = suite.lock().map_err(|_| "state-unavailable")?;
        claim_renderer_request(&mut locked, &task_id, &request_id, &target)?;
    }
    crate::commands::chat_turns::note_hosted_app_tool_started(&target);
    Ok(())
}

fn claim_renderer_request(
    state: &mut Suite,
    task_id: &str,
    request_id: &str,
    target: &crate::commands::chat_turns::TurnTarget,
) -> Result<(), String> {
    validate_app_tool_scope(state, task_id, Some(target))?;
    let active = state
        .active
        .get_mut(task_id)
        .filter(|active| can_handle_app_request(active, "pet-chat", true))
        .ok_or("task-not-active")?;
    if active.pending_host.as_ref().map(|(id, _)| id.as_str()) != Some(request_id) {
        return Err("host-request-not-pending".into());
    }
    if active.renderer_claimed_host_request {
        return Err("host-request-already-claimed".into());
    }
    active.renderer_claimed_host_request = true;
    Ok(())
}

/// A destroyed renderer cannot return its receipt. Wake only operations that
/// renderer already claimed; a replacement window can still take pending ones.
pub(crate) fn detach_renderer(label: &str) {
    if label != "pet-chat" {
        return;
    }
    let states = super::registry()
        .lock()
        .map(|registry| registry.values().cloned().collect::<Vec<_>>());
    for shared in states.unwrap_or_default() {
        if let Ok(mut state) = shared.lock() {
            release_renderer_requests(&mut state);
        }
    }
}

fn release_renderer_requests(state: &mut Suite) {
    for active in state
        .active
        .values_mut()
        .filter(|active| active.renderer_claimed_host_request)
    {
        if let Some((_, sender)) = active.pending_host.take() {
            let _ = sender.send(json!({"ok": false, "code": "result-unconfirmed"}));
        }
    }
}

fn scoped_task<'a>(
    state: &'a Suite,
    conversation_id: &str,
    attempt_id: &str,
    task_id: &str,
) -> Result<&'a Task, String> {
    state
        .tasks
        .iter()
        .find(|task| {
            task.id == task_id
                && task.conversation_id.as_deref() == Some(conversation_id)
                && task.attempt_id.as_deref() == Some(attempt_id)
        })
        .ok_or_else(|| "task-not-found".to_owned())
}

pub(crate) struct TaskStatus {
    #[cfg(test)]
    pub status: String,
    pub host_request: Option<HostRequest>,
}

fn task_status(
    state: &Suite,
    conversation_id: &str,
    attempt_id: &str,
    task_id: &str,
) -> Option<TaskStatus> {
    let task = scoped_task(state, conversation_id, attempt_id, task_id).ok()?;
    let active = state.active.get(task_id);
    if active.is_some_and(|active| !active.live()) && task.is_pending() {
        return Some(TaskStatus {
            #[cfg(test)]
            status: "stopping".into(),
            host_request: None,
        });
    }
    Some(TaskStatus {
        #[cfg(test)]
        status: task.status.clone(),
        host_request: active
            .and_then(|active| active.pending_host.as_ref())
            .and_then(|(id, _)| {
                task.host_request
                    .as_ref()
                    .filter(|request| request.id == *id)
            })
            .cloned(),
    })
}

pub(super) fn mark_stopping(state: &mut Suite, task_id: &str) {
    if let Some(active) = state.active.get_mut(task_id) {
        active.cancelled = true;
        active.pending_host = None;
        active.pending_skill_run = None;
        active.pending_hatch_start = None;
    }
    if let Ok(task) = state.task_mut(task_id) {
        if task.is_pending() {
            task.status = "stopping".into();
            task.host_request = None;
        }
    }
}

impl TaskGuard {
    pub(crate) fn hosted_id(&self) -> &str {
        &self.id
    }

    pub(crate) fn hosted_status_reader(
        &self,
        conversation_id: String,
        attempt_id: String,
    ) -> impl Fn() -> Option<TaskStatus> + Send + Sync + 'static {
        let state = self.state.clone();
        let task_id = self.id.clone();
        move || {
            let locked = state.lock().ok()?;
            task_status(&locked, &conversation_id, &attempt_id, &task_id)
        }
    }

    pub(crate) async fn finish_hosted(&mut self, outcome: &str) -> Result<(), String> {
        self.close_process_sessions().await;
        self.persist_hosted_result(outcome)
    }

    pub(super) fn persist_hosted_result(&mut self, outcome: &str) -> Result<(), String> {
        if self.finished {
            return Ok(());
        }
        let mut state = self.state.lock().map_err(|_| "state-unavailable")?;
        mark_stopping(&mut state, &self.id);
        let task = state.task_mut(&self.id)?;
        task.status = match outcome {
            "completed" | "cancelled" | "failed" => outcome,
            _ => "interrupted",
        }
        .into();
        task.finished_at = Some(super::now());
        if let Err(error) = state.persist_retaining(Some(&self.id)) {
            let task = state.task_mut(&self.id)?;
            task.status = "stopping".into();
            task.finished_at = None;
            return Err(error);
        }
        state.active.remove(&self.id);
        self.finished = true;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{fs, path::Path};

    fn begin(
        root: &Path,
        conversation_id: &str,
        attempt_id: &str,
        task_id: &str,
        cancel: watch::Receiver<bool>,
    ) -> TaskGuard {
        super::super::begin_task_at_with_scope(
            root,
            "pet",
            task_id,
            "pet-chat",
            "Read the note",
            Some(conversation_id),
            Some("message"),
            None,
            None,
            Some(Origin { attempt_id, cancel }),
        )
        .unwrap()
    }

    #[tokio::test]
    async fn hosted_external_reads_and_stop_keep_both_attempts_scoped() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("profile");
        let note_a = temp.path().join("note-a.txt");
        let note_b = temp.path().join("note-b.txt");
        fs::write(&note_a, "first").unwrap();
        fs::write(&note_b, "second").unwrap();
        let (stop_a, mut cancel_a) = watch::channel(false);
        let (_stop_b, mut cancel_b) = watch::channel(false);
        let mut a = begin(
            &root,
            "conversation-a",
            "attempt-a",
            "task-a",
            cancel_a.clone(),
        );
        let mut b = begin(
            &root,
            "conversation-b",
            "attempt-b",
            "task-b",
            cancel_b.clone(),
        );
        let state = a.state.clone();
        assert!(
            super::super::suite_handoff::active_handoff_request_ids(&state.lock().unwrap())
                .is_empty()
        );
        let read_a = a
            .authorize("read", &json!({"path":note_a}), &mut cancel_a)
            .await
            .unwrap();
        let read_b = b
            .authorize("read", &json!({"path":note_b}), &mut cancel_b)
            .await
            .unwrap();
        {
            let locked = state.lock().unwrap();
            assert!(task_status(&locked, "conversation-b", "attempt-a", "task-a").is_none());
            let status = task_status(&locked, "conversation-b", "attempt-b", "task-b").unwrap();
            assert_eq!(status.status, "running");
            assert!(status.host_request.is_none());
        }
        stop_a.send_replace(true);
        assert_eq!(
            read_a.execute_async(&mut cancel_a).await.result["code"],
            "cancelled"
        );
        assert_eq!(
            task_status(
                &state.lock().unwrap(),
                "conversation-a",
                "attempt-a",
                "task-a"
            )
            .unwrap()
            .status,
            "stopping",
        );
        a.finish_hosted("cancelled").await.unwrap();
        assert_eq!(
            read_b.execute_async(&mut cancel_b).await.result["content"],
            "second"
        );
        b.finish_hosted("completed").await.unwrap();
        let locked = state.lock().unwrap();
        assert!(locked.active.is_empty());
        let a = scoped_task(&locked, "conversation-a", "attempt-a", "task-a").unwrap();
        let b = scoped_task(&locked, "conversation-b", "attempt-b", "task-b").unwrap();
        assert_eq!(a.status, "cancelled");
        assert_eq!(b.status, "completed");
        assert!(a.operations.iter().all(|operation| !operation.ok));
        assert_eq!(
            b.operations.iter().filter(|operation| operation.ok).count(),
            1
        );
    }

    #[tokio::test]
    async fn hosted_window_tool_claim_checks_attempt_and_wakes_once_on_destroy() {
        let directory = tempfile::tempdir().unwrap();
        let (_stop, mut cancel) = watch::channel(false);
        let mut guard = begin(
            directory.path(),
            "conversation",
            "attempt",
            "task",
            cancel.clone(),
        );
        let shared = guard.state.clone();
        let prepared = guard
            .authorize_app_tool("ai_connection_list", &json!({}), &mut cancel)
            .await
            .unwrap();
        let target_for = |attempt: &str| {
            serde_json::from_value(json!({
                "suiteId": "pet", "conversationId": "conversation", "attemptId": attempt
            }))
            .unwrap()
        };
        let target = target_for("attempt");
        let next = task_status(&shared.lock().unwrap(), "conversation", "attempt", "task")
            .unwrap()
            .host_request
            .unwrap();
        assert_eq!(
            super::super::resolve_app_tool(
                &shared,
                "task",
                &next.id,
                json!({"ok":true,"code":"ok","connections":[]}),
                "pet-chat",
                Some(&target),
                false,
            )
            .unwrap_err(),
            "host-request-not-claimed"
        );
        {
            let mut state = shared.lock().unwrap();
            assert!(claim_renderer_request(
                &mut state,
                "task",
                &next.id,
                &target_for("stale-attempt")
            )
            .is_err());
            assert!(claim_renderer_request(&mut state, "task", "stale-request", &target).is_err());
            assert!(claim_renderer_request(&mut state, "task", &next.id, &target).is_ok());
            assert_eq!(
                claim_renderer_request(&mut state, "task", &next.id, &target).unwrap_err(),
                "host-request-already-claimed"
            );
            release_renderer_requests(&mut state);
        }
        let result = prepared.execute_async(&mut cancel).await;
        assert_eq!(result["code"], "result-unconfirmed");
        assert!(
            task_status(&shared.lock().unwrap(), "conversation", "attempt", "task")
                .unwrap()
                .host_request
                .is_none()
        );
        guard.finish_hosted("completed").await.unwrap();
    }

    #[tokio::test]
    async fn quick_input_host_request_waits_for_chat_and_returns_one_scoped_receipt() {
        let directory = tempfile::tempdir().unwrap();
        let (_stop, mut cancel) = watch::channel(false);
        let mut guard = begin_task_for_test(
            directory.path(),
            "pet",
            "conversation",
            "message",
            "attempt",
            "pet-quick-input",
            "List the available connections",
            cancel.clone(),
        )
        .unwrap();
        let state = guard.state.clone();
        let prepared = guard
            .authorize_app_tool("ai_connection_list", &json!({}), &mut cancel)
            .await
            .unwrap();
        let target = serde_json::from_value(json!({
            "suiteId": "pet", "conversationId": "conversation", "attemptId": "attempt"
        }))
        .unwrap();
        detach_renderer("pet-quick-input");
        let host_request_id = {
            let mut locked = state.lock().unwrap();
            release_renderer_requests(&mut locked);
            let request = task_status(&locked, "conversation", "attempt", "attempt")
                .unwrap()
                .host_request
                .unwrap();
            claim_renderer_request(&mut locked, "attempt", &request.id, &target).unwrap();
            assert_eq!(
                claim_renderer_request(&mut locked, "attempt", &request.id, &target).unwrap_err(),
                "host-request-already-claimed"
            );
            request.id
        };
        let result = json!({"ok": true, "code": "ok", "connections": []});
        let resolve = |label| {
            super::super::resolve_app_tool(
                &state,
                "attempt",
                &host_request_id,
                result.clone(),
                label,
                Some(&target),
                false,
            )
        };
        assert_eq!(resolve("pet-quick-input").unwrap_err(), "task-not-active");
        resolve("pet-chat").unwrap();
        assert_eq!(resolve("pet-chat").unwrap_err(), "host-request-not-pending");
        assert_eq!(prepared.execute_async(&mut cancel).await, result);
        guard.finish_hosted("completed").await.unwrap();
        let locked = state.lock().unwrap();
        let task = scoped_task(&locked, "conversation", "attempt", "attempt").unwrap();
        assert_eq!(task.operations.len(), 1);
        assert_eq!(task.operations[0].tool, "ai_connection_list");
        assert!(task.operations[0].ok);
    }

    #[tokio::test]
    async fn failed_terminal_write_keeps_task_stopping_until_retry() {
        let temp = tempfile::tempdir().unwrap();
        let (_stop, cancel) = watch::channel(false);
        let mut guard = begin(temp.path(), "conversation", "attempt", "task", cancel);
        let state = guard.state.clone();
        let directory = state.lock().unwrap().directory.clone();
        let stored_directory = directory.with_extension("stored");
        fs::rename(&directory, &stored_directory).unwrap();
        fs::write(&directory, "blocked").unwrap();

        assert!(guard.finish_hosted("interrupted").await.is_err());
        {
            let locked = state.lock().unwrap();
            assert_eq!(
                task_status(&locked, "conversation", "attempt", "task")
                    .unwrap()
                    .status,
                "stopping"
            );
            assert!(locked.active.contains_key("task"));
        }

        fs::remove_file(&directory).unwrap();
        fs::rename(&stored_directory, &directory).unwrap();
        guard.finish_hosted("interrupted").await.unwrap();
        let locked = state.lock().unwrap();
        assert!(!locked.active.contains_key("task"));
        assert_eq!(
            task_status(&locked, "conversation", "attempt", "task")
                .unwrap()
                .status,
            "interrupted"
        );
    }

    #[tokio::test]
    async fn a_pending_host_request_is_interrupted_when_the_broker_reloads() {
        let first = tempfile::tempdir().unwrap();
        let (_stop, mut cancel) = watch::channel(false);
        let mut guard = begin(
            first.path(),
            "conversation",
            "attempt",
            "task",
            cancel.clone(),
        );
        let _pending = guard
            .authorize_app_tool("ai_connection_list", &json!({}), &mut cancel)
            .await
            .unwrap();
        let source = guard.state.lock().unwrap().directory.join("state.json");
        let stored: serde_json::Value = serde_json::from_slice(&fs::read(source).unwrap()).unwrap();
        assert_eq!(stored["tasks"][0]["status"], "waiting-host");
        assert!(stored["tasks"][0]["hostRequest"]["id"].is_string());

        let second = tempfile::tempdir().unwrap();
        let home = second.path().canonicalize().unwrap();
        let directory = super::super::layout::suite_directory(&home, "pet").unwrap();
        fs::create_dir_all(&directory).unwrap();
        fs::write(directory.join("state.json"), stored.to_string()).unwrap();
        let state = super::super::suite(&home, "pet").unwrap();
        let locked = state.lock().unwrap();
        assert!(locked.active.is_empty());
        assert!(locked.tasks[0].host_request.is_none());
        let status = task_status(&locked, "conversation", "attempt", "task").unwrap();
        assert_eq!(status.status, "interrupted");
        assert!(status.host_request.is_none());
    }
}
