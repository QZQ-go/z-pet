use super::*;
use crate::commands::chat_database::history_view;

struct Fixture {
    root: tempfile::TempDir,
    database: PathBuf,
}
impl Fixture {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let database = root
            .path()
            .canonicalize()
            .unwrap()
            .join("local-data/chat/chat.sqlite");
        history_view::initialize_test_database(&database).unwrap();
        Self { root, database }
    }
    fn task(&self, id: &str, owner: &str) -> TaskGuard {
        let mut task = begin_task_at(
            &self.root.path().join("app-data"),
            "history-pet",
            id,
            owner,
            "只读查看之前的聊天",
        )
        .unwrap();
        task.set_test_history(self.database.clone(), history_view::Context::capture());
        task
    }
}
async fn query(task: &mut TaskGuard, name: &str, args: Value) -> Value {
    let (_sender, mut cancel) = watch::channel(false);
    match task.authorize(name, &args, &mut cancel).await {
        Ok(operation) => operation.execute(|| false).result,
        Err(result) => result,
    }
}

#[tokio::test]
async fn history_namespace_is_shared_by_the_two_chat_origins() {
    let fixture = Fixture::new();
    let mut task = fixture.task("history-read", "pet-chat");
    let result = query(&mut task, "ls", json!({"path":"zpet-history:/"})).await;
    assert_eq!(result["ok"], true, "{result}");
    let state = task.state.lock().unwrap();
    assert_eq!(state.tasks[0].status, "running");
    assert_eq!(state.tasks[0].operations[0].path, "zpet-history:/");
    drop(state);
    task.finish("completed");
    let mut quick = fixture.task("history-quick", "pet-quick-input");
    assert_eq!(
        query(&mut quick, "ls", json!({"path":"zpet-history:/"})).await,
        result
    );
    for compact in [false, true] {
        assert!(!quick
            .capability_context(compact, true)
            .contains("zpet-history:/"));
        quick.set_test_skills_env(crate::commands::skills::SkillsEnv {
            root: fixture.root.path().join("skills"),
            builtin_root: Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/skills")),
            global_roots: Vec::new(),
        });
        quick.capture_test_skills_snapshot();
        let context = quick.capability_context(compact, true);
        assert!(context.contains("zpet-history:/"));
        assert!(context.contains("current visible chat"));
        assert!(context.contains("do not query saved history merely to recover that context"));
        assert!(!quick
            .capability_context(compact, false)
            .contains("zpet-history:/"));
        quick.skills_env = None;
    }
}

#[tokio::test]
async fn history_namespace_never_falls_through_to_disk_or_writes() {
    let fixture = Fixture::new();
    let mut task = fixture.task("history-reject", "pet-chat");
    for (name, args) in [
        (
            "write",
            json!({"path":"zpet-history:/sessions","content":"bad"}),
        ),
        (
            "edit",
            json!({"path":"zpet-history:/sessions","edits":[{"oldText":"x","newText":"y"}]}),
        ),
        ("read_text_file", json!({"path":"zpet-history:/"})),
        ("bash", json!({"cwd":"zpet-history:/","command":"pwd"})),
        ("ls", json!({"path":"ZPET-HISTORY:/"})),
        ("ls", json!({"path":"zpet-history:/../../chat.sqlite"})),
    ] {
        let result = query(&mut task, name, args).await;
        assert_eq!(result["ok"], false, "{result}");
        assert!(
            result["code"].as_str().unwrap().starts_with("history-"),
            "{result}"
        );
    }
    // 被拒绝的调用没有落到磁盘：工作区里只剩宿主初始化的标准入口。
    let mut written: Vec<String> = fs::read_dir(task.workspace_path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    written.sort();
    assert_eq!(
        written,
        [
            ".tmp",
            "AGENTS.md",
            "ENVIRONMENT.md",
            "PROJECTS.md",
            "deliverables",
            "projects",
            "work"
        ]
    );
    assert_eq!(task.state.lock().unwrap().tasks[0].status, "running");
}

#[tokio::test]
async fn history_query_and_character_budgets_are_owned_by_the_active_task() {
    let fixture = Fixture::new();
    let mut task = fixture.task("history-count", "pet-chat");
    for _ in 0..history_view::MAX_TASK_QUERIES {
        assert_eq!(
            query(&mut task, "ls", json!({"path":"zpet-history:/"})).await["ok"],
            true
        );
    }
    assert_eq!(
        query(&mut task, "ls", json!({"path":"zpet-history:/"})).await["code"],
        "history-budget-exceeded"
    );
    task.finish("completed");
    let mut task = fixture.task("history-chars", "pet-chat");
    task.state
        .lock()
        .unwrap()
        .active
        .get_mut(&task.id)
        .unwrap()
        .history_chars = history_view::MAX_TASK_CHARS - 1;
    assert_eq!(
        query(&mut task, "ls", json!({"path":"zpet-history:/"})).await["code"],
        "history-budget-exceeded"
    );
}

#[tokio::test]
async fn history_prepared_before_task_cancellation_cannot_return_data() {
    let fixture = Fixture::new();
    let mut task = fixture.task("history-cancel", "pet-chat");
    let (_sender, mut cancel) = watch::channel(false);
    let operation = task
        .authorize("ls", &json!({"path":"zpet-history:/"}), &mut cancel)
        .await
        .unwrap();
    task.finish("cancelled");
    assert_eq!(operation.execute(|| false).result, fail("cancelled"));
    let mut task = fixture.task("history-unavailable", "pet-chat");
    task.history_database = Some(fixture.root.path().join("missing/chat.sqlite"));
    let result = query(&mut task, "ls", json!({"path":"zpet-history:/"})).await;
    assert_eq!(result["code"], "history-unavailable");
    assert!(!fixture.root.path().join("missing").exists());
}

#[tokio::test]
async fn separate_app_local_data_root_stays_private_to_real_file_tools() {
    let fixture = Fixture::new();
    let mut task = fixture.task("history-raw", "pet-chat");
    task.state
        .lock()
        .unwrap()
        .protect_private_root(fixture.root.path().join("local-data"));
    assert_eq!(
        query(&mut task, "read", json!({"path":fixture.database})).await["code"],
        "private-app-data"
    );
    assert_eq!(task.state.lock().unwrap().tasks[0].status, "running");
}

#[tokio::test]
async fn same_app_local_data_root_preserves_workspace_and_protects_raw_history() {
    let root = tempfile::tempdir().unwrap();
    let app_root = root.path().canonicalize().unwrap().join("app-data");
    let mut task = begin_task_at(
        &app_root,
        "history-same-root",
        "history-workspace",
        "pet-chat",
        "整理工作区并保存笔记",
    )
    .unwrap();
    {
        let mut state = task.state.lock().unwrap();
        let private_count = state.private_roots.len();
        state.protect_private_root(app_root.clone());
        #[cfg(unix)]
        {
            let alias = root.path().join("local-data-alias");
            std::os::unix::fs::symlink(&app_root, &alias).unwrap();
            state.protect_private_root(alias);
        }
        assert_eq!(state.private_roots.len(), private_count);
    }
    let database = app_root.join("chat/chat.sqlite");
    history_view::initialize_test_database(&database).unwrap();
    assert_eq!(
        query(
            &mut task,
            "write",
            json!({"path":"note.txt","content":"workspace note"})
        )
        .await["ok"],
        true
    );
    assert_eq!(
        query(&mut task, "read", json!({"path":"note.txt"})).await["content"],
        "workspace note"
    );
    assert_eq!(
        query(&mut task, "ls", json!({"path":"."})).await["ok"],
        true
    );
    assert_eq!(
        query(&mut task, "read", json!({"path":database})).await["code"],
        "private-app-data"
    );
    assert_eq!(task.state.lock().unwrap().tasks[0].status, "running");
    #[cfg(target_os = "macos")]
    {
        let (_sender, mut cancel) = watch::channel(false);
        let operation = task
            .authorize(
                "bash",
                &json!({"command":"cat note.txt", "cwd":task.workspace_path()}),
                &mut cancel,
            )
            .await
            .unwrap();
        let result = operation.execute_async(&mut cancel).await;
        assert_eq!(result.result["ok"], true, "{}", result.result);
        assert_eq!(result.result["content"], "workspace note");
    }
}

#[tokio::test]
async fn failed_audit_warning_is_included_in_final_history_budget() {
    let fixture = Fixture::new();
    let mut task = fixture.task("history-warning", "pet-chat");
    let request = history_view::Request::parse("ls", &json!({"path":"zpet-history:/"})).unwrap();
    let sample = history_view::execute(
        &fixture.database,
        &task.suite_id,
        &request,
        &task.history_context,
        &|| false,
    );
    let directory = {
        let mut state = task.state.lock().unwrap();
        state.active.get_mut(&task.id).unwrap().history_chars =
            history_view::MAX_TASK_CHARS - history_view::visible_chars(&sample);
        state.directory.clone()
    };
    fs::remove_file(directory.join("state.json")).unwrap();
    fs::create_dir(directory.join("state.json")).unwrap();
    let result = query(&mut task, "ls", json!({"path":"zpet-history:/"})).await;
    assert_eq!(result["recordWarning"], "state-write-failed");
    assert_eq!(result["ok"], false);
    assert!(history_view::visible_chars(&result) <= history_view::MAX_RESULT_CHARS);
    assert!(
        task.state.lock().unwrap().active[&task.id].history_chars <= history_view::MAX_TASK_CHARS
    );
}

#[tokio::test]
async fn exhausted_history_budget_returns_constant_failure_even_when_audit_fails() {
    let fixture = Fixture::new();
    let mut task = fixture.task("history-warning-exhausted", "pet-chat");
    let directory = {
        let mut state = task.state.lock().unwrap();
        state.active.get_mut(&task.id).unwrap().history_chars = history_view::MAX_TASK_CHARS - 1;
        state.directory.clone()
    };
    fs::remove_file(directory.join("state.json")).unwrap();
    fs::create_dir(directory.join("state.json")).unwrap();
    let result = query(&mut task, "ls", json!({"path":"zpet-history:/"})).await;
    assert_eq!(
        result,
        json!({"ok":false,"code":"history-result-limit","recordWarning":"state-write-failed"})
    );
    assert_eq!(
        task.state.lock().unwrap().active[&task.id].history_chars,
        history_view::MAX_TASK_CHARS - 1
    );
}
