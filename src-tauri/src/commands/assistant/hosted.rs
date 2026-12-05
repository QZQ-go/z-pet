//! Native tool ownership for application-hosted chat turns.

use super::{app_suite, begin_task_with_scope, owner, valid_id, Shared, Suite, Task, TaskGuard};
use ring::rand::{SecureRandom, SystemRandom};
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

#[cfg(test)]
#[allow(clippy::too_many_arguments)]
pub(crate) fn resolve_approval_for_test(
    root: &std::path::Path,
    window_label: &str,
    suite_id: &str,
    conversation_id: &str,
    attempt_id: &str,
    task_id: &str,
    approval_id: &str,
    allow: bool,
) -> Result<(), String> {
    resolve_approval_for_window(
        &super::suite(root, suite_id)?,
        window_label,
        conversation_id,
        attempt_id,
        task_id,
        approval_id,
        allow,
    )
}

pub(super) fn is_hosted_task(state: &Suite, task_id: &str) -> bool {
    state
        .tasks
        .iter()
        .any(|task| task.id == task_id && task.attempt_id.is_some())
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
    pub status: String,
    pub approval_id: Option<String>,
}

pub(crate) fn status(
    app: &AppHandle,
    suite_id: &str,
    conversation_id: &str,
    attempt_id: &str,
    task_id: &str,
) -> Result<Option<TaskStatus>, String> {
    let state = app_suite(app, suite_id)?;
    let state = state.lock().map_err(|_| "state-unavailable")?;
    Ok(task_status(&state, conversation_id, attempt_id, task_id))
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
            status: "stopping".into(),
            approval_id: None,
        });
    }
    Some(TaskStatus {
        status: task.status.clone(),
        approval_id: active
            .and_then(|active| active.pending.as_ref())
            .map(|(id, _)| id.clone()),
    })
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn resolve_approval(
    app: &AppHandle,
    window: &WebviewWindow,
    suite_id: &str,
    conversation_id: &str,
    attempt_id: &str,
    task_id: &str,
    approval_id: &str,
    allow: bool,
) -> Result<(), String> {
    owner(window)?;
    resolve_approval_for_window(
        &app_suite(app, suite_id)?,
        window.label(),
        conversation_id,
        attempt_id,
        task_id,
        approval_id,
        allow,
    )
}

fn resolve_approval_for_window(
    state: &Shared,
    window_label: &str,
    conversation_id: &str,
    attempt_id: &str,
    task_id: &str,
    approval_id: &str,
    allow: bool,
) -> Result<(), String> {
    super::check_assistant_window(window_label, false)?;
    let mut state = state.lock().map_err(|_| "state-unavailable")?;
    scoped_task(&state, conversation_id, attempt_id, task_id)?;
    super::resolve_pending_approval(&mut state, task_id, approval_id, allow, window_label)
}

pub(super) fn mark_stopping(state: &mut Suite, task_id: &str) {
    if let Some(active) = state.active.get_mut(task_id) {
        active.cancelled = true;
        active.pending = None;
        active.pending_host = None;
        active.pending_skill_run = None;
        active.pending_hatch_start = None;
    }
    if let Ok(task) = state.task_mut(task_id) {
        if task.is_pending() {
            task.status = "stopping".into();
            task.approval = None;
            task.host_request = None;
        }
    }
}

impl TaskGuard {
    pub(crate) fn hosted_id(&self) -> &str {
        &self.id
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
    use std::{fs, path::Path, time::Duration};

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

    async fn pending(state: &Shared, conversation: &str, attempt: &str, task: &str) -> String {
        tokio::time::timeout(Duration::from_secs(2), async {
            loop {
                let status =
                    task_status(&state.lock().unwrap(), conversation, attempt, task).unwrap();
                if let Some(approval) = status.approval_id {
                    assert_eq!(status.status, "waiting-approval");
                    return approval;
                }
                tokio::time::sleep(Duration::from_millis(1)).await;
            }
        })
        .await
        .expect("tool reached approval gate")
    }

    #[tokio::test]
    async fn hosted_approval_and_stop_keep_both_attempts_scoped() {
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
        assert!(super::super::active_handoff_request_ids(&state.lock().unwrap()).is_empty());
        let a = tokio::spawn(async move {
            let result = a
                .authorize("read", &json!({"path":note_a}), &mut cancel_a)
                .await;
            (a, result)
        });
        let b = tokio::spawn(async move {
            let result = b
                .authorize("read", &json!({"path":note_b}), &mut cancel_b)
                .await;
            (b, result)
        });
        let approval_a = pending(&state, "conversation-a", "attempt-a", "task-a").await;
        let approval_b = pending(&state, "conversation-b", "attempt-b", "task-b").await;
        assert_ne!(approval_a, approval_b);
        for (window, conversation, attempt, task, approval) in [
            (
                "pet-quick-input",
                "conversation-a",
                "attempt-a",
                "task-a",
                &approval_a,
            ),
            (
                "pet-chat",
                "conversation-b",
                "attempt-a",
                "task-a",
                &approval_a,
            ),
            (
                "pet-chat",
                "conversation-a",
                "attempt-b",
                "task-a",
                &approval_a,
            ),
            (
                "pet-chat",
                "conversation-a",
                "attempt-a",
                "task-b",
                &approval_a,
            ),
            (
                "pet-chat",
                "conversation-a",
                "attempt-a",
                "task-a",
                &approval_b,
            ),
        ] {
            assert!(resolve_approval_for_window(
                &state,
                window,
                conversation,
                attempt,
                task,
                approval,
                true
            )
            .is_err());
        }
        assert!(super::super::resolve(&state, "task-a", &approval_a, true, "pet-chat").is_err());
        assert!(task_status(
            &state.lock().unwrap(),
            "conversation-b",
            "attempt-a",
            "task-a"
        )
        .is_none());
        stop_a.send_replace(true);
        assert_eq!(
            resolve_approval_for_window(
                &state,
                "pet-chat",
                "conversation-a",
                "attempt-a",
                "task-a",
                &approval_a,
                true,
            )
            .unwrap_err(),
            "task-not-active",
        );
        let (mut a, result) = a.await.unwrap();
        assert_eq!(result.err().unwrap()["code"], "cancelled");
        assert_eq!(state.lock().unwrap().active.len(), 2);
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
            task_status(
                &state.lock().unwrap(),
                "conversation-b",
                "attempt-b",
                "task-b"
            )
            .unwrap()
            .approval_id,
            Some(approval_b.clone()),
        );
        resolve_approval_for_window(
            &state,
            "pet-chat",
            "conversation-b",
            "attempt-b",
            "task-b",
            &approval_b,
            true,
        )
        .unwrap();
        let (mut b, result) = b.await.unwrap();
        assert_eq!(result.ok().unwrap().execute(|| false).result["ok"], true);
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
    async fn an_approval_left_by_an_exited_host_is_revoked_when_the_broker_reloads() {
        let first = tempfile::tempdir().unwrap();
        let root = first.path().join("profile");
        let note = first.path().join("note.txt");
        fs::write(&note, "approved read content").unwrap();
        let (_stop, mut cancel) = watch::channel(false);
        let mut guard = begin(&root, "conversation", "attempt", "task", cancel.clone());
        let state = guard.state.clone();
        let target = note.clone();
        let waiting = tokio::spawn(async move {
            guard.authorize("read", &json!({"path": target}), &mut cancel).await
        });
        let approval = pending(&state, "conversation", "attempt", "task").await;
        // What a process leaves on disk when it exits at the approval gate.
        state.lock().unwrap().persist().unwrap();
        let stored = fs::read(state.lock().unwrap().directory.join("state.json")).unwrap();
        let stored: serde_json::Value = serde_json::from_slice(&stored).unwrap();
        assert_eq!(stored["tasks"][0]["status"], "waiting-approval");
        let stored_approval = stored["tasks"][0]["approval"]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        assert_eq!(stored_approval, approval);
        waiting.abort();
        let _ = waiting.await;

        // A later process loads exactly that file under a new profile root.
        let second = tempfile::tempdir().unwrap();
        let home = second.path().join("profile");
        fs::create_dir_all(&home).unwrap();
        let home = home.canonicalize().unwrap();
        let directory = super::super::layout::suite_directory(&home, "pet").unwrap();
        fs::create_dir_all(&directory).unwrap();
        fs::write(directory.join("state.json"), stored.to_string()).unwrap();
        let state = super::super::suite(&home, "pet").unwrap();
        {
            let locked = state.lock().unwrap();
            assert!(locked.active.is_empty());
            assert_eq!(
                task_status(&locked, "conversation", "attempt", "task").unwrap().status,
                "interrupted"
            );
            assert!(locked.tasks[0].approval.is_none());
        }
        // The old approval resolves nothing: the read is not run by a later host.
        assert!(resolve_approval_for_window(
            &state,
            "pet-chat",
            "conversation",
            "attempt",
            "task",
            &approval,
            true
        )
        .is_err());
        assert_eq!(fs::read_to_string(&note).unwrap(), "approved read content");
    }
}
