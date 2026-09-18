use super::*;
use std::sync::atomic::{AtomicU64, Ordering};
struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
            "zpet-assistant-test-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&root).unwrap();
        fs::create_dir(root.join("app")).unwrap();
        fs::create_dir(root.join("notes")).unwrap();
        Self(root)
    }
    fn task(&self, id: &str) -> TaskGuard {
        begin_task_at(&self.0.join("app"), "pet-1", id, "pet-chat", "整理笔记").unwrap()
    }
    fn notes(&self) -> PathBuf {
        self.0.join("notes")
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
async fn pending(state: &Shared) -> Approval {
    tokio::time::timeout(std::time::Duration::from_secs(2), async {
        loop {
            if let Some(a) = state
                .lock()
                .unwrap()
                .tasks
                .last()
                .and_then(|t| t.approval.clone())
            {
                return a;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap()
}
async fn approved(
    mut guard: TaskGuard,
    name: &str,
    args: Value,
    allow: bool,
) -> (TaskGuard, Result<PreparedOperation, Value>) {
    let name = name.to_owned();
    let state = guard.state.clone();
    let (_send, mut cancel) = watch::channel(false);
    let job = tokio::spawn(async move {
        let result = guard.authorize(&name, &args, &mut cancel).await;
        (guard, result)
    });
    let approval = pending(&state).await;
    resolve(&state, &approval.task_id, &approval.id, allow, "pet-chat").unwrap();
    job.await.unwrap()
}
async fn execute(guard: &mut TaskGuard, name: &str, args: Value) -> Value {
    let (_send, mut cancel) = watch::channel(false);
    match guard.authorize(name, &args, &mut cancel).await {
        Ok(op) => op.execute(|| false),
        Err(value) => value,
    }
}
#[test]
fn chat_request_ids_can_start_assistant_tasks() {
    let f = Fixture::new();
    let id = "chat-1ce5caa6-9313-4fe7-b5a6-54f61c569473";
    let task = f.task(id);
    assert!(task.state.lock().unwrap().active.contains_key(id));
    assert!(begin_task_at(
        &f.0.join("app"),
        "pet-1",
        "chat:1ce5caa6-9313-4fe7-b5a6-54f61c569473",
        "pet-chat",
        "hello",
    ).is_err());
}
#[tokio::test]
async fn workspace_persists_and_another_pet_never_inherits_it() {
    let f = Fixture::new();
    let mut task = f.task("task-1");
    let space = task.workspace_path().to_owned();
    assert_eq!(task.permission_mode(), "approval");
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"总结.md","content":"notes"})
        )
        .await["ok"],
        true
    );
    task.finish("completed");
    let task = f.task("task-2");
    assert_eq!(task.workspace_path(), space);
    assert_eq!(fs::read_to_string(space.join("总结.md")).unwrap(), "notes");
    let other = begin_task_at(&f.0.join("app"), "pet-2", "task-3", "pet-chat", "notes").unwrap();
    assert_ne!(other.workspace_path(), space);
    assert_eq!(fs::read_dir(other.workspace_path()).unwrap().count(), 0);
    assert_eq!(other.permission_mode(), "approval");
}
#[tokio::test]
async fn directory_read_covers_list_search_multiple_files_and_new_task_reapproves() {
    let f = Fixture::new();
    fs::write(f.notes().join("a.md"), "Windows problem").unwrap();
    fs::write(f.notes().join("b.txt"), "Windows solution").unwrap();
    let (mut task, permit) = approved(
        f.task("read-task"),
        "list_directory",
        json!({"path":f.notes()}),
        true,
    )
    .await;
    assert_eq!(
        permit.unwrap().execute(|| false)["entries"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        execute(
            &mut task,
            "search_text",
            json!({"path":f.notes(),"query":"Windows"})
        )
        .await["matches"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    for name in ["a.md", "b.txt"] {
        assert_eq!(
            execute(
                &mut task,
                "read_text_file",
                json!({"path":f.notes().join(name)})
            )
            .await["ok"],
            true
        );
    }
    task.finish("completed");
    let (_, permit) = approved(
        f.task("fresh-task"),
        "read_text_file",
        json!({"path":f.notes().join("a.md")}),
        false,
    )
    .await;
    assert_eq!(permit.err().unwrap()["code"], "permission-denied");
}
#[tokio::test]
async fn read_requires_update_upgrade_and_backup_is_recoverable() {
    let f = Fixture::new();
    let path = f.notes().join("a.md");
    fs::write(&path, "old text").unwrap();
    let (task, p) = approved(
        f.task("edit-task"),
        "read_text_file",
        json!({"path":path,"scope":f.notes()}),
        true,
    )
    .await;
    let read = p.unwrap().execute(|| false);
    let (mut task, p) = approved(
        task,
        "update_text_file",
        json!({"path":path,"content":"new text","expectedHash":read["hash"]}),
        true,
    )
    .await;
    let result = p.unwrap().execute(|| false);
    assert_eq!(result["code"], "updated");
    assert_eq!(
        fs::read_to_string(result["backupPath"].as_str().unwrap()).unwrap(),
        "old text"
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), "new text");
    assert_eq!(
        execute(
            &mut task,
            "update_text_file",
            json!({"path":path,"content":"stale","expectedHash":read["hash"]})
        )
        .await["code"],
        "content-conflict"
    );
}
#[tokio::test]
async fn refusal_is_sticky_across_methods_and_ancestor_scope() {
    let f = Fixture::new();
    let path = f.notes().join("a.md");
    fs::write(&path, "secret").unwrap();
    let (mut task, result) = approved(
        f.task("deny-task"),
        "read_text_file",
        json!({"path":path}),
        false,
    )
    .await;
    assert_eq!(result.err().unwrap()["code"], "permission-denied");
    for (name, args) in [
        ("read_text_file", json!({"path":path})),
        ("search_text", json!({"path":f.notes(),"query":"secret"})),
        (
            "update_text_file",
            json!({"path":path,"content":"changed","expectedHash":files::hash(b"secret")}),
        ),
    ] {
        assert_eq!(
            execute(&mut task, name, args).await["code"],
            "permission-denied"
        );
    }
    task.state.lock().unwrap().permission = "full".into();
    assert_eq!(
        execute(&mut task, "read_text_file", json!({"path":path})).await["code"],
        "permission-denied"
    );
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"independent.md","content":"result"})
        )
        .await["ok"],
        true
    );
}
#[tokio::test]
async fn cancel_wait_invalidates_approval_and_next_operation() {
    let f = Fixture::new();
    let mut task = f.task("cancel-task");
    let state = task.state.clone();
    let (send, mut cancel) = watch::channel(false);
    let args = json!({"path":f.notes()});
    let job = tokio::spawn(async move {
        let result = task.authorize("list_directory", &args, &mut cancel).await;
        (task, result)
    });
    let approval = pending(&state).await;
    send.send_replace(true);
    let (mut task, result) = job.await.unwrap();
    assert_eq!(result.err().unwrap()["code"], "cancelled");
    assert!(resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").is_err());
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"after.md","content":"bad"})
        )
        .await["code"],
        "cancelled"
    );
    assert!(!task.workspace_path().join("after.md").exists());
}
#[tokio::test]
async fn full_mode_respects_read_only_and_private_app_data() {
    let f = Fixture::new();
    let state = suite(&f.0.join("app"), "pet-1").unwrap();
    state.lock().unwrap().permission = "full".into();
    let mut task = begin_task_at(
        &f.0.join("app"),
        "pet-1",
        "readonly",
        "pet-chat",
        "只读，不要修改来源",
    )
    .unwrap();
    fs::write(f.notes().join("a.md"), "original").unwrap();
    assert_eq!(
        execute(
            &mut task,
            "read_text_file",
            json!({"path":f.notes().join("a.md")})
        )
        .await["ok"],
        true
    );
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":f.notes().join("new.md"),"content":"bad"})
        )
        .await["code"],
        "user-read-only"
    );
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"summary.md","content":"summary"})
        )
        .await["ok"],
        true
    );
    assert_eq!(
        execute(&mut task, "list_directory", json!({"path":f.0.join("app")})).await["code"],
        "private-app-data"
    );
}
#[tokio::test]
async fn cancelled_prepared_operation_and_changed_resources_do_not_write() {
    let f = Fixture::new();
    let mut task = f.task("prepared");
    let (_send, mut cancel) = watch::channel(false);
    let op = task
        .authorize(
            "create_text_file",
            &json!({"path":"never.md","content":"bad"}),
            &mut cancel,
        )
        .await
        .unwrap();
    assert_eq!(op.execute(|| true)["code"], "cancelled");
    assert!(!task.workspace_path().join("never.md").exists());
    fs::write(task.workspace_path().join("target.md"), "original").unwrap();
    let op = task
        .authorize(
            "update_text_file",
            &json!({"path":"target.md","content":"new","expectedHash":files::hash(b"original")}),
            &mut cancel,
        )
        .await
        .unwrap();
    fs::write(task.workspace_path().join("target.md"), "concurrent edit").unwrap();
    assert_eq!(op.execute(|| false)["code"], "resource-changed");
    assert_eq!(
        fs::read_to_string(task.workspace_path().join("target.md")).unwrap(),
        "concurrent edit"
    );
}
#[tokio::test]
async fn create_and_backup_conflicts_never_overwrite() {
    let f = Fixture::new();
    let mut task = f.task("conflicts");
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"one.md","content":"one"})
        )
        .await["ok"],
        true
    );
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"one.md","content":"two"})
        )
        .await["code"],
        "already-exists"
    );
    let target = task.workspace_path().join("one.md");
    let backup = f.notes().join("backup.txt");
    fs::write(&backup, "unrelated").unwrap();
    assert_eq!(
        files::update(&target, "changed", &files::hash(b"one"), &backup, || false),
        Err("already-exists")
    );
    assert_eq!(fs::read_to_string(target).unwrap(), "one");
    assert_eq!(fs::read_to_string(backup).unwrap(), "unrelated");
}
#[cfg(unix)]
#[tokio::test]
async fn rejects_traversal_links_and_replaced_workspace() {
    use std::os::unix::fs::symlink;
    let f = Fixture::new();
    let mut task = f.task("paths");
    let root = task.workspace_path().to_owned();
    fs::write(f.notes().join("outside.md"), "outside").unwrap();
    symlink(f.notes().join("outside.md"), root.join("link.md")).unwrap();
    fs::hard_link(f.notes().join("outside.md"), root.join("hard.md")).unwrap();
    for (path, code) in [
        ("../escape.md", "invalid-path"),
        ("link.md", "symlink-or-invalid-directory"),
        ("hard.md", "hard-link-not-supported"),
    ] {
        assert_eq!(
            execute(&mut task, "read_text_file", json!({"path":path})).await["code"],
            code
        );
    }
    fs::rename(&root, root.with_file_name("relocated")).unwrap();
    fs::create_dir(&root).unwrap();
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"bad.md","content":"bad"})
        )
        .await["code"],
        "workspace-changed"
    );
}
#[tokio::test]
async fn changed_directory_while_waiting_cannot_use_approved_scope() {
    let f = Fixture::new();
    let mut task = f.task("swap-wait");
    let state = task.state.clone();
    let (_send, mut cancel) = watch::channel(false);
    let args = json!({"path":f.notes()});
    let job = tokio::spawn(async move {
        let result = task.authorize("list_directory", &args, &mut cancel).await;
        (task, result)
    });
    let approval = pending(&state).await;
    fs::rename(f.notes(), f.0.join("old-notes")).unwrap();
    fs::create_dir(f.notes()).unwrap();
    resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();
    let (_task, result) = job.await.unwrap();
    assert_eq!(
        result.unwrap().execute(|| false)["code"],
        "resource-changed"
    );
}
#[tokio::test]
async fn drop_records_interruption_without_file_contents() {
    let f = Fixture::new();
    let mut task = f.task("record-task");
    let state = task.state.clone();
    execute(
        &mut task,
        "create_text_file",
        json!({"path":"result.md","content":"secret-document-content"}),
    )
    .await;
    drop(task);
    let state = state.lock().unwrap();
    assert_eq!(state.tasks.last().unwrap().status, "interrupted");
    let json = fs::read_to_string(state.directory.join("state.json")).unwrap();
    assert!(!json.contains("secret-document-content"));
    assert!(json.contains("created"));
}

#[tokio::test]
async fn permission_downgrade_after_prepare_prevents_external_write() {
    let f = Fixture::new();
    let mut task = f.task("downgrade");
    {
        let mut state = task.state.lock().unwrap();
        set_permission(&mut state, "full").unwrap();
    }
    let (_send, mut cancel) = watch::channel(false);
    let target = f.notes().join("new.md");
    let operation = task
        .authorize(
            "create_text_file",
            &json!({"path":target,"content":"new"}),
            &mut cancel,
        )
        .await
        .unwrap();
    {
        let mut state = task.state.lock().unwrap();
        set_permission(&mut state, "approval").unwrap();
    }
    assert_eq!(operation.execute(|| false)["code"], "permission-changed");
    assert!(!target.exists());
}
#[test]
fn failed_persistence_does_not_expand_permission_or_strand_a_task() {
    let f = Fixture::new();
    let shared = suite(&f.0.join("app"), "pet-1").unwrap();
    let directory = shared.lock().unwrap().directory.clone();
    fs::remove_file(directory.join("state.json")).unwrap();
    fs::create_dir(directory.join("state.json")).unwrap();
    {
        let mut state = shared.lock().unwrap();
        assert!(set_permission(&mut state, "full").is_err());
        assert_eq!(state.permission, "approval");
    }
    assert!(begin_task_at(
        &f.0.join("app"),
        "pet-1",
        "failed-start",
        "pet-chat",
        "notes"
    )
    .is_err());
    let state = shared.lock().unwrap();
    assert!(state.active.is_empty());
    assert!(state.tasks.is_empty());
}
#[tokio::test]
async fn simulated_restart_marks_waiting_task_interrupted_and_forgets_grants() {
    let f = Fixture::new();
    let task = f.task("restart-old");
    let directory = task.state.lock().unwrap().directory.clone();
    {
        let mut state = task.state.lock().unwrap();
        state.task_mut("restart-old").unwrap().status = "waiting-approval".into();
        state.persist().unwrap();
    }
    registry().lock().unwrap().remove(&directory);
    let new = suite(&f.0.join("app"), "pet-1").unwrap();
    let state = new.lock().unwrap();
    assert_eq!(state.tasks.last().unwrap().status, "interrupted");
    assert!(state.tasks.last().unwrap().approval.is_none());
    assert!(state.active.is_empty());
    drop(state);
    let guard = begin_task_at(
        &f.0.join("app"),
        "pet-1",
        "restart-new",
        "pet-chat",
        "notes",
    )
    .unwrap();
    let (_guard, operation) =
        approved(guard, "list_directory", json!({"path":f.notes()}), false).await;
    assert_eq!(operation.err().unwrap()["code"], "permission-denied");
}
#[tokio::test]
async fn tool_budgets_and_serialized_output_are_bounded() {
    let f = Fixture::new();
    let mut task = f.task("budgets");
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"huge.md","content":"x".repeat(files::MAX_TEXT+1)})
        )
        .await["code"],
        "content-too-large"
    );
    fs::write(
        task.workspace_path().join("controls.md"),
        "\u{1}".repeat(files::MAX_TEXT),
    )
    .unwrap();
    let output = execute(&mut task, "read_text_file", json!({"path":"controls.md"})).await;
    assert_eq!(output["code"], "result-too-large");
    assert!(serde_json::to_vec(&output).unwrap().len() < 48 * 1024);
    for _ in 0..MAX_OPERATIONS {
        let _ = execute(&mut task, "delete_file", json!({"path":"x.md"})).await;
    }
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"after.md","content":"bad"})
        )
        .await["code"],
        "tool-budget-exceeded"
    );
    assert!(!task.workspace_path().join("after.md").exists());
}

#[cfg(any(target_os = "macos", windows))]
#[tokio::test]
async fn case_aliases_cannot_bypass_denial_or_private_app_data() {
    let f = Fixture::new();
    let path = f.notes().join("source.md");
    fs::write(&path, "private").unwrap();
    let alias = f.0.join("NOTES/SOURCE.MD");
    if !alias.exists() {
        return;
    }
    let (mut task, operation) = approved(
        f.task("case-alias"),
        "read_text_file",
        json!({"path":path}),
        false,
    )
    .await;
    assert_eq!(operation.err().unwrap()["code"], "permission-denied");
    assert_eq!(
        execute(&mut task, "read_text_file", json!({"path":alias})).await["code"],
        "permission-denied"
    );
    assert_eq!(
        execute(&mut task, "list_directory", json!({"path":f.0.join("APP")})).await["code"],
        "private-app-data"
    );
}

#[test]
fn space_window_can_browse_but_cannot_control_work_or_permissions() {
    for label in ["pet-chat", "pet-assistant-space", "pet-console", "main", "unknown"] {
        assert_eq!(super::check_assistant_window(label, true).is_ok(), matches!(label, "pet-chat" | "pet-assistant-space"));
        assert_eq!(super::check_assistant_window(label, false).is_ok(), label == "pet-chat");
    }
}
