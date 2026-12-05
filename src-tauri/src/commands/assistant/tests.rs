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

#[test]
fn live_package_sources_allow_the_bound_workspace_under_app_support() {
    let fixture = Fixture::new();
    let support = fixture.0.join("app");
    let state = suite(&support.join("profile"), "nested-profile").unwrap();
    let mut suite = state.lock().unwrap();
    suite.protect_application_support(support.clone());
    let exports = suite.workspace.join("projects/pet/exports");
    assert!(permitted_package_source(&suite, &exports.join("pet.zpet")).is_ok());
    assert!(permitted_package_source(&suite, &support.join("internal.zip")).is_err());
    suite.protect_private_root(exports.join("private.zpet"));
    assert!(permitted_package_source(&suite, &exports.join("private.zpet")).is_err());
    assert!(permitted_package_source(&suite, &exports).is_err());
}

#[tokio::test]
async fn nested_profile_workspace_is_accessible_under_private_application_support() {
    let fixture = Fixture::new();
    let support = fixture.0.join("app");
    let profile = support.join("profile");
    let mut task = begin_task_at(
        &profile,
        "nested-profile",
        "nested-profile-access",
        "pet-chat",
        "整理工作区",
    )
    .unwrap();
    let workspace = task.workspace_path().to_owned();
    let nested = workspace.join("projects/example");
    fs::create_dir_all(&nested).unwrap();
    fs::write(nested.join("notes.md"), "workspace content").unwrap();

    let diagnostic = support.join("diagnostics/chat/private.json");
    fs::create_dir_all(diagnostic.parent().unwrap()).unwrap();
    fs::write(&diagnostic, "private diagnostic").unwrap();
    let profile_settings = profile.join("data/settings/ai-settings.json");
    fs::create_dir_all(profile_settings.parent().unwrap()).unwrap();
    fs::write(&profile_settings, "private settings").unwrap();
    let explicit_private = workspace.join("private/credentials.json");
    fs::create_dir_all(explicit_private.parent().unwrap()).unwrap();
    fs::write(&explicit_private, "private workspace data").unwrap();
    fs::write(
        explicit_private.parent().unwrap().join("secret.md"),
        "workspace secret",
    )
    .unwrap();

    {
        let mut state = task.state.lock().unwrap();
        state.permission = "full".into();
        state.protect_application_support(support.clone());
        state.protect_private_root(explicit_private.parent().unwrap().to_owned());
        state.persist().unwrap();
    }

    let read = execute(
        &mut task,
        "read_text_file",
        json!({"path":"projects/example/notes.md"}),
    )
    .await;
    assert_eq!(read["ok"], true, "{read}");
    assert_eq!(read["content"], "workspace content");

    let listed = execute(&mut task, "ls", json!({"path":"."})).await;
    assert_eq!(listed["ok"], true, "{listed}");
    assert!(listed.to_string().contains("projects"), "{listed}");
    assert!(
        !listed["entries"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["name"] == "private"),
        "{listed}"
    );

    let recursive = execute(&mut task, "find", json!({"path":".","pattern":"*.md"})).await;
    assert_eq!(recursive["ok"], true, "{recursive}");
    assert!(recursive.to_string().contains("notes.md"), "{recursive}");
    assert!(
        !recursive.to_string().contains("credentials.json"),
        "{recursive}"
    );
    assert!(!recursive.to_string().contains("secret.md"), "{recursive}");

    let assistant_state = task.state.lock().unwrap().directory.join("state.json");
    for (label, path) in [
        ("application diagnostics", diagnostic),
        ("profile settings", profile_settings),
        (
            "explicit private workspace directory",
            explicit_private.parent().unwrap().to_owned(),
        ),
        ("assistant state", assistant_state),
    ] {
        let denied = execute(&mut task, "read", json!({"path":path})).await;
        assert_eq!(denied["code"], "private-app-data", "{label}: {denied}");
        let denied = execute(&mut task, "list_directory", json!({"path":path})).await;
        assert_eq!(denied["code"], "private-app-data", "{label}: {denied}");
    }

    #[cfg(target_os = "macos")]
    {
        let result = bash(
            &mut task,
            json!({"command":"cat projects/example/notes.md"}),
        )
        .await;
        assert_eq!(result["ok"], true, "{result}");
        assert!(result["content"]
            .as_str()
            .unwrap()
            .contains("workspace content"));

        for (label, path) in [
            (
                "application diagnostics",
                support.join("diagnostics/chat/private.json"),
            ),
            (
                "profile settings",
                profile.join("data/settings/ai-settings.json"),
            ),
            ("explicit private workspace directory", explicit_private),
        ] {
            let result = bash(
                &mut task,
                json!({"command":format!("cat '{}'", path.display())}),
            )
            .await;
            assert_eq!(result["ok"], false, "{label}: {result}");
            assert!(
                !result.to_string().contains("private diagnostic"),
                "{label}: {result}"
            );
            assert!(
                !result.to_string().contains("private settings"),
                "{label}: {result}"
            );
            assert!(
                !result.to_string().contains("private workspace data"),
                "{label}: {result}"
            );
        }
    }
}

#[test]
fn verified_inbox_package_path_requires_managed_payload_and_matching_hash() {
    let fixture = Fixture::new();
    let root = fixture.0.join("app");
    let state = suite(&root, "pet-inbox-path").unwrap();
    let workspace = state.lock().unwrap().workspace.clone();
    let source = fixture.0.join("source.zpet");
    fs::write(&source, b"verified package fixture").unwrap();
    let request = inbox::deliver(&workspace, &source).unwrap();
    let payload = inbox::verify_payload(&workspace, &request).unwrap();
    assert!(verify_inbox_package_path_in_root(&root, &payload).is_ok());
    assert!(verify_inbox_package_path_in_root(&root, &source).is_err());
    assert!(verify_inbox_package_path_in_root(&fixture.0.join("other-app"), &payload).is_err());
    let request_file = payload.parent().unwrap().join("request.json");
    assert!(verify_inbox_package_path_in_root(&root, &request_file).is_err());
    fs::write(&payload, b"tampered package fixture").unwrap();
    assert!(verify_inbox_package_path_in_root(&root, &payload).is_err());
}

#[cfg(windows)]
#[test]
fn verified_inbox_package_path_accepts_canonical_payload_under_ordinary_app_root() {
    let fixture = Fixture::new();
    let canonical_root = fixture.0.join("app").canonicalize().unwrap();
    let spelling = canonical_root.to_str().unwrap();
    let ordinary_root = PathBuf::from(if let Some(unc) = spelling.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else {
        spelling.strip_prefix(r"\\?\").unwrap().to_owned()
    });
    let state = suite(&ordinary_root, "pet-inbox-windows-root").unwrap();
    let workspace = state.lock().unwrap().workspace.clone();
    let source = fixture.0.join("source.zpet");
    fs::write(&source, b"verified Windows package").unwrap();
    let request = inbox::deliver(&workspace, &source).unwrap();
    let payload = inbox::verify_payload(&workspace, &request)
        .unwrap()
        .canonicalize()
        .unwrap();
    assert!(verify_inbox_package_path_in_root(&ordinary_root, &payload).is_ok());
    assert!(verify_inbox_package_path_in_root(&ordinary_root, &source).is_err());
    assert!(verify_inbox_package_path_in_root(&ordinary_root, Path::new("relative.zpet")).is_err());
    fs::write(&payload, b"tampered Windows package").unwrap();
    assert!(verify_inbox_package_path_in_root(&ordinary_root, &payload).is_err());
}

#[cfg(windows)]
#[test]
fn renderer_inbox_path_can_be_verified_and_snapshotted_for_installation() {
    use crate::commands::{install_jobs, suite_package::normalize_package_path_separators};

    let fixture = Fixture::new();
    let root = fixture.0.join("app");
    let state = suite(&root, "pet-renderer-install").unwrap();
    let workspace = state.lock().unwrap().workspace.clone();
    let source = fixture.0.join("source.zpet");
    fs::write(&source, b"verified Windows package").unwrap();
    let renderer_source = format!("{}/source.zpet", fixture.0.display());
    assert!(files::absolute(&renderer_source, &workspace).is_err());
    let normalized_source = normalize_package_path_separators(renderer_source);
    let checked_source = files::absolute(&normalized_source, &workspace).unwrap();
    let request = inbox::deliver(&workspace, &checked_source).unwrap();
    let renderer_path = format!(
        "{}/inbox/{}/payload.zpet",
        workspace.display(),
        request.request_id
    );
    assert!(fs::metadata(&renderer_path).is_err());
    let normalized = PathBuf::from(normalize_package_path_separators(renderer_path));
    assert!(verify_inbox_package_path_in_root(&root, &normalized).is_ok());
    let submitted = install_jobs::submit(
        &install_jobs::job_root(&root),
        install_jobs::SubmitRequest {
            operation_id: "op-renderer-path",
            planned_suite_id: "suite-renderer-path",
            package_instance_id: "pkg-renderer-path",
            operation_kind: "install",
            expected_revision: None,
            expected_payload_sha256: None,
            origin: "assistant",
            source: &normalized,
        },
    )
    .unwrap();
    assert!(submitted.created);
    assert_eq!(submitted.job.status, "queued");
    assert_eq!(submitted.job.payload_bytes, 24);

    // Normalization must not bypass the inbox's identity or scope checks.
    fs::write(&normalized, b"swapped Windows package").unwrap();
    assert!(verify_inbox_package_path_in_root(&root, &normalized).is_err());
    assert!(verify_inbox_package_path_in_root(&root, &source).is_err());
}

#[cfg(unix)]
#[test]
fn verified_inbox_package_path_rejects_payload_and_workspace_symlinks() {
    let fixture = Fixture::new();
    let root = fixture.0.join("app");
    let state = suite(&root, "pet-inbox-symlink").unwrap();
    let workspace = state.lock().unwrap().workspace.clone();
    let source = fixture.0.join("source.zpet");
    fs::write(&source, b"verified package fixture").unwrap();
    let request = inbox::deliver(&workspace, &source).unwrap();
    let payload = inbox::verify_payload(&workspace, &request).unwrap();
    fs::remove_file(&payload).unwrap();
    std::os::unix::fs::symlink(&source, &payload).unwrap();
    assert!(verify_inbox_package_path_in_root(&root, &payload).is_err());
    fs::remove_file(&payload).unwrap();
    fs::write(&payload, b"verified package fixture").unwrap();
    let moved_workspace = workspace.with_file_name("workspace-original");
    fs::rename(&workspace, &moved_workspace).unwrap();
    std::os::unix::fs::symlink(&moved_workspace, &workspace).unwrap();
    assert!(verify_inbox_package_path_in_root(&root, &payload).is_err());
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
        Ok(op) => op.execute(|| false).result,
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
    )
    .is_err());
}

#[test]
fn separate_conversations_can_run_assistant_tasks_concurrently() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let first = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "task-conversation-a",
        "pet-chat",
        "A request",
        Some("conversation-a"),
        Some("message-a"),
        None,
        None,
    )
    .unwrap();
    let second = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "task-conversation-b",
        "pet-chat",
        "B request",
        Some("conversation-b"),
        Some("message-b"),
        None,
        None,
    )
    .unwrap();

    let state = first.state.lock().unwrap();
    assert!(state.active.contains_key("task-conversation-a"));
    assert!(state.active.contains_key("task-conversation-b"));
    assert_eq!(
        state
            .tasks
            .iter()
            .filter(|task| {
                matches!(
                    task.status.as_str(),
                    "running" | "waiting-approval" | "waiting-host"
                )
            })
            .count(),
        2
    );
    drop(state);
    drop(first);
    drop(second);
}

#[test]
fn one_conversation_cannot_start_a_second_assistant_task() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let _first = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "task-conversation-a-1",
        "pet-chat",
        "A first request",
        Some("conversation-a"),
        Some("message-a-1"),
        None,
        None,
    )
    .unwrap();

    let second = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "task-conversation-a-2",
        "pet-chat",
        "A second request",
        Some("conversation-a"),
        Some("message-a-2"),
        None,
        None,
    );

    assert!(matches!(second, Err(error) if error == "task-already-active"));
}

#[test]
fn tasks_without_conversation_identity_remain_suite_exclusive() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let _legacy = begin_task_at(&root, "pet-1", "legacy-task", "pet-chat", "legacy").unwrap();
    let chat_task = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "chat-task",
        "pet-chat",
        "chat",
        Some("conversation-a"),
        Some("message-a"),
        None,
        None,
    );
    assert!(matches!(chat_task, Err(error) if error == "task-already-active"));

    drop(_legacy);
    let _chat = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "chat-task-2",
        "pet-chat",
        "chat",
        Some("conversation-b"),
        Some("message-b"),
        None,
        None,
    )
    .unwrap();
    let legacy = begin_task_at(&root, "pet-1", "legacy-task-2", "pet-chat", "legacy");
    assert!(matches!(legacy, Err(error) if error == "task-already-active"));
}

#[test]
fn suite_handoff_blocks_new_tasks_until_the_owner_releases_its_token() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let first = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "active-before-handoff",
        "pet-chat",
        "existing work",
        Some("conversation-a"),
        Some("message-a"),
        None,
        None,
    )
    .unwrap();
    let handoff = begin_suite_handoff(&root, "pet-1", "pet-2", "handoff-1").unwrap();
    assert_eq!(handoff.request_ids.len(), 1);
    assert_eq!(handoff.token, "handoff-1");
    let resumed = begin_suite_handoff(&root, "pet-1", "pet-2", "new-webview-token").unwrap();
    assert_eq!(resumed.token, "handoff-1");
    assert_eq!(resumed.request_ids, handoff.request_ids);

    let blocked = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "blocked-task",
        "pet-chat",
        "work",
        Some("conversation-a"),
        Some("message-a"),
        None,
        None,
    );
    assert!(matches!(blocked, Err(error) if error == "suite-handoff-in-progress"));

    assert!(matches!(
        end_suite_handoff(&root, "pet-1", "wrong-token"),
        Err(error) if error == "handoff-token-mismatch"
    ));
    assert!(matches!(
        stop_request_for_suite_handoff(&first.state, "active-before-handoff", "wrong-token"),
        Err(error) if error == "handoff-token-mismatch"
    ));
    assert!(matches!(
        begin_suite_handoff(&root, "pet-1", "pet-3", "handoff-2"),
        Err(error) if error == "suite-handoff-active"
    ));

    assert_eq!(
        stop_request_for_suite_handoff(&first.state, "active-before-handoff", "handoff-1").unwrap(),
        "pet-chat"
    );
    assert!(!first
        .state
        .lock()
        .unwrap()
        .active
        .contains_key("active-before-handoff"));
    drop(first);
    assert!(
        begin_suite_handoff(&root, "pet-1", "pet-2", "new-webview-token")
            .unwrap()
            .request_ids
            .is_empty()
    );
    end_suite_handoff(&root, "pet-1", "handoff-1").unwrap();
    let allowed = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "allowed-task",
        "pet-chat",
        "work",
        Some("conversation-a"),
        Some("message-a"),
        None,
        None,
    );
    assert!(allowed.is_ok());
}

#[test]
fn suite_handoff_recovery_adopts_canonical_token_and_releases_only_committed_target() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let initial = begin_suite_handoff(&root, "pet-old", "pet-new", "webview-token").unwrap();
    assert_eq!(initial.token, "webview-token");

    let resumed =
        begin_suite_handoff(&root, "pet-old", "pet-new", "replacement-webview-token").unwrap();
    assert_eq!(resumed.token, "webview-token");
    assert!(matches!(
        begin_suite_handoff(&root, "pet-old", "pet-other", "other-token"),
        Err(error) if error == "suite-handoff-active"
    ));

    let state = suite(&root, "pet-old").unwrap();
    assert!(!release_committed_handoff_for_target(&state, "pet-other"));
    assert!(state.lock().unwrap().suite_handoff_token.is_some());
    assert!(release_committed_handoff_for_target(&state, "pet-new"));
    assert!(state.lock().unwrap().suite_handoff_token.is_none());
}

#[test]
fn committed_handoff_recovery_requires_matching_canonical_active_suite() {
    let f = Fixture::new();
    let profile_home = f.0.join("app");
    let preferences_root = crate::profile::data_directory(&profile_home);
    let store = crate::commands::preferences::PreferencesStore::new(&preferences_root);
    let preferences = serde_json::json!({
        "suiteLibrary": { "activeSuiteId": "pet-new", "suites": [] }
    });
    assert!(matches!(
        store.initialize_default(&crate::commands::preferences::InitializeDefaultRequest {
            install_preferences: &preferences,
        }),
        crate::commands::preferences::InitializeDefaultOutcome::Ready { .. }
    ));

    begin_suite_handoff(&profile_home, "pet-old", "pet-new", "handoff-token").unwrap();
    assert!(matches!(
        release_committed_suite_handoffs_at(&profile_home, &preferences_root, "pet-other"),
        Err(error) if error == "active-suite-mismatch"
    ));
    let state = suite(&profile_home, "pet-old").unwrap();
    assert!(state.lock().unwrap().suite_handoff_token.is_some());
    assert_eq!(
        release_committed_suite_handoffs_at(&profile_home, &preferences_root, "pet-new").unwrap(),
        1
    );
    assert!(state.lock().unwrap().suite_handoff_token.is_none());
}

#[tokio::test]
async fn task_cannot_use_old_suite_tools_after_canonical_suite_activation() {
    let f = Fixture::new();
    let profile_home = f.0.join("app");
    let preferences_root = crate::profile::data_directory(&profile_home);
    let store = crate::commands::preferences::PreferencesStore::new(&preferences_root);
    let initial = serde_json::json!({
        "suiteLibrary": {
            "activeSuiteId": "pet-old",
            "suites": [{"id":"pet-old"}, {"id":"pet-new"}]
        }
    });
    assert!(matches!(
        store.initialize_default(&crate::commands::preferences::InitializeDefaultRequest {
            install_preferences: &initial,
        }),
        crate::commands::preferences::InitializeDefaultOutcome::Ready { .. }
    ));
    let mut task = begin_task_at_with_chat_origin(
        &profile_home,
        "pet-old",
        "suite-activation-turn",
        "pet-chat",
        "switch suites",
        Some("conversation-old"),
        Some("message-old"),
        Some(preferences_root.clone()),
        None,
    )
    .unwrap();

    let mut next = initial;
    next["suiteLibrary"]["activeSuiteId"] = serde_json::json!("pet-new");
    let outcome = store.commit(&crate::commands::preferences::CommitRequest {
        expected_revision: 0,
        operation_id: "activate-pet-new",
        mutation: crate::commands::preferences::PreferencesMutationIdentity {
            kind: "app-field".into(),
            fingerprint: "activation-fingerprint".into(),
            target_suite_id: None,
        },
        next_preferences: &next,
    });
    assert!(matches!(
        outcome,
        crate::commands::preferences::CommitOutcome::Committed { .. }
    ));

    let (_sender, mut cancel) = watch::channel(false);
    let error = match task
        .authorize("read", &json!({"path":"notes.md"}), &mut cancel)
        .await
    {
        Err(error) => error,
        Ok(_) => panic!("old suite must reject further tools after activation"),
    };
    assert_eq!(error["code"], "suite-inactive");
    assert!(!task
        .state
        .lock()
        .unwrap()
        .active
        .contains_key("suite-activation-turn"));
}

#[test]
fn suite_handoff_ipc_is_limited_to_chat_and_console_windows() {
    assert!(check_suite_handoff_window("main").is_ok());
    assert!(check_suite_handoff_window("pet-chat").is_ok());
    assert!(check_suite_handoff_window("pet-console").is_ok());
    assert!(check_suite_handoff_window("pet-quick-input").is_err());
}

#[test]
fn suite_handoff_stop_uses_the_active_tasks_window_owner() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let quick_input_task = begin_task_at_with_chat_origin(
        &root,
        "pet-1",
        "quick-input-task",
        "pet-quick-input",
        "quick work",
        Some("conversation-quick"),
        Some("message-quick"),
        None,
        None,
    )
    .unwrap();
    begin_suite_handoff(&root, "pet-1", "pet-2", "handoff-quick").unwrap();

    let owner = stop_request_for_suite_handoff(
        &quick_input_task.state,
        "quick-input-task",
        "handoff-quick",
    )
    .unwrap();
    assert_eq!(owner, "pet-quick-input");
    assert!(!quick_input_task
        .state
        .lock()
        .unwrap()
        .active
        .contains_key("quick-input-task"));
    assert_eq!(
        quick_input_task
            .state
            .lock()
            .unwrap()
            .tasks
            .last()
            .unwrap()
            .status,
        "interrupted"
    );
}

#[test]
fn suite_handoff_admits_and_cancels_plain_chat_streams() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let mut suite_key = String::new();
    let stream =
        crate::commands::assistant::with_suite_stream_admission_at(&root, "pet-1", |key| {
            suite_key = key.to_owned();
            crate::commands::ai::register_test_stream_for_suite(
                "pet-chat",
                "plain-chat-request",
                key,
            )
        })
        .unwrap()
        .unwrap();

    assert_eq!(
        begin_suite_handoff(&root, "pet-1", "pet-2", "plain-handoff")
            .unwrap()
            .request_ids,
        vec!["plain-chat-request"]
    );
    let rejected =
        crate::commands::assistant::with_suite_stream_admission_at(&root, "pet-1", |key| {
            crate::commands::ai::register_test_stream_for_suite(
                "pet-chat",
                "late-plain-request",
                key,
            )
        });
    assert!(matches!(rejected, Err(error) if error == "suite-handoff-in-progress"));

    let state = suite(&root, "pet-1").unwrap();
    assert_eq!(
        stop_request_for_suite_handoff(&state, "plain-chat-request", "plain-handoff").unwrap(),
        "pet-chat"
    );
    assert!(*stream.receiver.borrow());
    assert_eq!(
        crate::commands::ai::cancellation_reason("pet-chat", "plain-chat-request"),
        Some("suite-switch")
    );
    drop(stream);
    assert!(
        begin_suite_handoff(&root, "pet-1", "pet-2", "plain-handoff")
            .unwrap()
            .request_ids
            .is_empty()
    );
    end_suite_handoff(&root, "pet-1", "plain-handoff").unwrap();
}

#[tokio::test]
async fn quick_input_can_start_a_full_task_without_changing_suite_permission() {
    let f = Fixture::new();
    let mut task = begin_task_at(
        &f.0.join("app"),
        "pet-1",
        "quick-task",
        "pet-quick-input",
        "整理笔记",
    )
    .unwrap();
    assert_eq!(task.permission_mode(), "full");
    assert_eq!(
        execute(
            &mut task,
            "write",
            json!({"path":"quick.md","content":"快捷输入"}),
        )
        .await["ok"],
        true
    );
    assert_eq!(
        task.state.lock().unwrap().permission,
        "approval",
        "quick input must not mutate the suite-wide permission setting",
    );
    task.finish("completed");
}

#[test]
fn unrelated_windows_cannot_start_assistant_tasks() {
    let f = Fixture::new();
    for owner in ["main", "pet-console", "pet-assistant-space", "unknown"] {
        assert_eq!(
            begin_task_at(&f.0.join("app"), "pet-1", owner, owner, "工作").is_ok(),
            false,
            "{owner} must not own an assistant task",
        );
    }
}
#[test]
fn legacy_tasks_without_chat_origin_remain_readable() {
    let f = Fixture::new();
    let shared = suite(&f.0.join("app"), "pet-1").unwrap();
    let directory = shared.lock().unwrap().directory.clone();
    registry().lock().unwrap().remove(&directory);
    fs::write(
        directory.join("state.json"),
        serde_json::to_vec(&json!({
            "version": 1,
            "permission": "approval",
            "tasks": [{
                "id": "legacy-task",
                "suiteId": "pet-1",
                "title": "整理笔记",
                "status": "completed",
                "startedAt": 1,
                "finishedAt": 2,
                "approval": null,
                "operations": []
            }]
        }))
        .unwrap(),
    )
    .unwrap();

    let snapshot = test_snapshot(&f.0.join("app"), "pet-1");
    let task = &snapshot.tasks[0];
    assert_eq!(task.id, "legacy-task");
    assert_eq!(task.status, "completed");
    assert!(task.conversation_id.is_none());
    assert!(task.message_id.is_none());
    let serialized = serde_json::to_value(snapshot).unwrap();
    assert!(serialized["tasks"][0].get("conversationId").is_none());
    assert!(serialized["tasks"][0].get("messageId").is_none());
}
#[tokio::test]
async fn chat_origin_survives_work_completion_and_restart() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let directory = suite(&root, "pet-1")
        .unwrap()
        .lock()
        .unwrap()
        .directory
        .clone();
    for index in 1..=2 {
        let message_id = format!("message-{index}");
        let mut task = begin_task_at_with_chat_origin(
            &root,
            "pet-1",
            &format!("task-{index}"),
            "pet-chat",
            "整理笔记",
            Some("conversation-1"),
            Some(&message_id),
            None,
            None,
        )
        .unwrap();
        let started = test_snapshot(&root, "pet-1");
        let current = started
            .tasks
            .iter()
            .find(|task| task.id == format!("task-{index}"))
            .unwrap();
        assert_eq!(current.conversation_id.as_deref(), Some("conversation-1"));
        assert_eq!(current.message_id.as_deref(), Some(message_id.as_str()));
        assert_eq!(
            execute(
                &mut task,
                "write",
                json!({"path": format!("note-{index}.md"), "content": "notes"}),
            )
            .await["ok"],
            true
        );
        task.finish("completed");
    }

    let persisted: Value =
        serde_json::from_slice(&fs::read(directory.join("state.json")).unwrap()).unwrap();
    assert_eq!(persisted["tasks"][0]["conversationId"], "conversation-1");
    assert_eq!(persisted["tasks"][0]["messageId"], "message-1");
    assert_eq!(persisted["tasks"][1]["messageId"], "message-2");

    registry().lock().unwrap().remove(&directory);
    let reloaded = test_snapshot(&root, "pet-1");
    assert_eq!(reloaded.tasks.len(), 2);
    for index in 1..=2 {
        let task = reloaded
            .tasks
            .iter()
            .find(|task| task.id == format!("task-{index}"))
            .unwrap();
        assert_eq!(task.status, "completed");
        assert_eq!(task.title, "整理笔记");
        assert_eq!(task.conversation_id.as_deref(), Some("conversation-1"));
        assert_eq!(task.message_id, Some(format!("message-{index}")));
        assert_eq!(task.operations.len(), 1);
        assert!(task.operations[0].ok);
    }
}
#[tokio::test]
async fn workspace_persists_and_is_shared_until_a_pet_is_bound_to_its_own() {
    let f = Fixture::new();
    let home = f.0.join("app");
    let mut task = f.task("task-1");
    let shared = task.workspace_path().to_owned();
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
    // 同一只桌宠的后续任务落在同一个工作区。
    let mut task = f.task("task-2");
    assert_eq!(task.workspace_path(), shared);
    assert_eq!(fs::read_to_string(shared.join("总结.md")).unwrap(), "notes");
    task.finish("completed");

    // 默认共享：另一只桌宠解析到同一个工作区，看得到共享的文件；权限各自独立。
    let mut other = begin_task_at(&home, "pet-2", "task-3", "pet-chat", "notes").unwrap();
    assert_eq!(other.workspace_path(), shared);
    assert!(shared.join("总结.md").is_file());
    assert_eq!(other.permission_mode(), "approval");
    {
        let mut state = other.state.lock().unwrap();
        state.permission = "full".into();
        state.persist().unwrap();
    }
    other.finish("completed");
    assert_eq!(
        suite(&home, "pet-1").unwrap().lock().unwrap().permission,
        "approval",
        "another pet's permission choice must not leak"
    );

    // 绑定专属后，这只桌宠的后续任务解析到自己的工作区；共享文件原地保留，
    // 其他桌宠继续使用共享工作区。切换不搬运文件。
    let mut bound = begin_task_at(&home, "pet-2", "task-4", "pet-chat", "notes").unwrap();
    assert_eq!(
        set_workspace_binding(
            &bound.state,
            &crate::profile::data_directory(&home),
            "pet-2",
            layout::WorkspaceBinding::Dedicated,
        )
        .err()
        .as_deref(),
        Some("task-active"),
        "a running task keeps its workspace until it finishes"
    );
    bound.finish("completed");
    let snapshot = set_workspace_binding(
        &bound.state,
        &crate::profile::data_directory(&home),
        "pet-2",
        layout::WorkspaceBinding::Dedicated,
    )
    .unwrap();
    assert_eq!(snapshot.workspace_binding, "dedicated");
    let dedicated = PathBuf::from(snapshot.workspace_path);
    assert_ne!(dedicated, shared);
    // 新建的专属工作区只有宿主初始化的标准入口，没有从共享工作区搬来的文件。
    assert_eq!(fs::read_dir(&dedicated).unwrap().count(), 7);
    assert!(dedicated.join("AGENTS.md").is_file());
    assert!(dedicated.join(layout::PROJECTS_DIRECTORY).is_dir());
    assert!(!dedicated.join("总结.md").exists());
    assert!(shared.join("总结.md").is_file());
    let own = begin_task_at(&home, "pet-2", "task-5", "pet-chat", "notes").unwrap();
    assert_eq!(own.workspace_path(), dedicated);
    drop(own);
    let still_shared = f.task("task-6");
    assert_eq!(still_shared.workspace_path(), shared);
}

#[tokio::test]
async fn set_workspace_binding_rejects_removed_suites_and_invalid_bindings() {
    let f = Fixture::new();
    let home = f.0.join("app");
    let mut task = f.task("task-binding");
    let state = task.state.clone();
    task.finish("completed");
    let data_root = crate::profile::data_directory(&home);
    // canonical 尚未建立：无法确认移除，不阻断。
    assert!(set_workspace_binding(
        &state,
        &data_root,
        "pet-1",
        layout::WorkspaceBinding::Shared
    )
    .is_ok());
    let store = crate::commands::preferences::PreferencesStore::new(&data_root);
    let initial = serde_json::json!({"suiteLibrary": {"activeSuiteId": "", "suites": []}});
    assert!(matches!(
        store.initialize_default(&crate::commands::preferences::InitializeDefaultRequest {
            install_preferences: &initial,
        }),
        crate::commands::preferences::InitializeDefaultOutcome::Ready { .. }
    ));
    assert_eq!(
        set_workspace_binding(
            &state,
            &data_root,
            "pet-1",
            layout::WorkspaceBinding::Dedicated
        )
        .err()
        .as_deref(),
        Some("suite-removed")
    );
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
        permit.unwrap().execute(|| false).result["entries"]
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
    let read = p.unwrap().execute(|| false).result;
    let (mut task, p) = approved(
        task,
        "update_text_file",
        json!({"path":path,"content":"new text","expectedHash":read["hash"]}),
        true,
    )
    .await;
    let result = p.unwrap().execute(|| false).result;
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
    assert_eq!(op.execute(|| true).result["code"], "cancelled");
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
    assert_eq!(op.execute(|| false).result["code"], "resource-changed");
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
        result.unwrap().execute(|| false).result["code"],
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
    assert_eq!(
        operation.execute(|| false).result["code"],
        "permission-changed"
    );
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
async fn stopping_and_exiting_clear_pending_approval_and_preserve_completed_operations() {
    for (shutting_down, status) in [(false, "cancelled"), (true, "interrupted")] {
        let fixture = Fixture::new();
        let mut task = fixture.task("finishing");
        let file = task.workspace_path().join("result.md");
        let result = execute(
            &mut task,
            "create_text_file",
            json!({"path": "result.md", "content": "kept"}),
        )
        .await;
        assert_eq!(result["ok"], true);

        let state = task.state.clone();
        let directory = state.lock().unwrap().directory.clone();
        let path = fixture.notes();
        let (_send, mut cancel) = watch::channel(false);
        let waiting = tokio::spawn(async move {
            task.authorize("list_directory", &json!({"path": path}), &mut cancel)
                .await
        });
        let approval = pending(&state).await;

        state
            .lock()
            .unwrap()
            .finish("finishing", "cancelled", shutting_down);
        assert!(resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").is_err());
        assert!(waiting.await.unwrap().is_err());
        registry().lock().unwrap().remove(&directory);

        let reopened = suite(&fixture.0.join("app"), "pet-1").unwrap();
        let reopened = reopened.lock().unwrap();
        let task = reopened.tasks.last().unwrap();
        assert_eq!(task.status, status);
        assert!(task.approval.is_none());
        assert!(reopened.active.is_empty());
        assert!(task.operations.iter().any(|operation| operation.ok));
        assert_eq!(fs::read_to_string(file).unwrap(), "kept");
    }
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
    for label in [
        "pet-chat",
        "pet-assistant-space",
        "pet-console",
        "main",
        "unknown",
    ] {
        assert_eq!(
            super::check_assistant_window(label, true).is_ok(),
            matches!(
                label,
                "pet-chat" | "pet-quick-input" | "pet-assistant-space"
            )
        );
        assert_eq!(
            super::check_assistant_window(label, false).is_ok(),
            label == "pet-chat"
        );
    }
}

#[tokio::test]
async fn pi_text_tools_create_parents_paginate_and_preserve_exact_edit_backups() {
    let f = Fixture::new();
    let mut task = f.task("pi-files");
    let written = execute(&mut task, "write", json!({"path":"nested/data/config.json","content":"{\n  \"version\": 1,\n  \"name\": \"old\"\n}\n"})).await;
    assert_eq!(written["code"], "created");
    let read = execute(
        &mut task,
        "read",
        json!({"path":"nested/data/config.json","offset":2,"limit":1}),
    )
    .await;
    assert_eq!(read["content"], "  \"version\": 1,\n");
    assert_eq!(read["nextOffset"], 3);
    assert_eq!(read["totalLines"], 4);
    let result = execute(&mut task, "edit", json!({"path":"nested/data/config.json","edits":[{"oldText":"\"version\": 1","newText":"\"version\": 2"},{"oldText":"\"old\"","newText":"\"new\""}]})).await;
    assert_eq!(result["code"], "updated");
    assert!(fs::read_to_string(result["backupPath"].as_str().unwrap())
        .unwrap()
        .contains("\"version\": 1"));
    let overwrite = execute(
        &mut task,
        "write",
        json!({"path":"nested/data/config.json","content":"replacement"}),
    )
    .await;
    assert_eq!(overwrite["code"], "updated");
    assert!(
        fs::read_to_string(overwrite["backupPath"].as_str().unwrap())
            .unwrap()
            .contains("\"version\": 2")
    );
    assert_eq!(
        execute(&mut task, "ls", json!({})).await["entries"][0]["kind"],
        "directory"
    );
}

#[tokio::test]
async fn exact_edit_rejects_ambiguous_overlapping_or_missing_targets_without_changes() {
    let f = Fixture::new();
    let mut task = f.task("pi-conflicts");
    execute(
        &mut task,
        "write",
        json!({"path":"config.ts","content":"aaaa unique end"}),
    )
    .await;
    for (edits, code) in [
        (json!([{"oldText":"aa","newText":"x"}]), "edit-ambiguous"),
        (
            json!([{"oldText":"unique","newText":"x"},{"oldText":"unique end","newText":"y"}]),
            "edit-overlap",
        ),
        (
            json!([{"oldText":"absent","newText":"x"}]),
            "edit-not-found",
        ),
    ] {
        assert_eq!(
            execute(&mut task, "edit", json!({"path":"config.ts","edits":edits})).await["code"],
            code
        );
        assert_eq!(
            fs::read_to_string(task.workspace_path().join("config.ts")).unwrap(),
            "aaaa unique end"
        );
    }
}

#[tokio::test]
async fn pi_grep_find_and_large_utf8_reads_are_bounded() {
    let f = Fixture::new();
    let mut task = f.task("pi-search");
    fs::create_dir(task.workspace_path().join("data")).unwrap();
    fs::write(
        task.workspace_path().join("data/code.ts"),
        "first\nconst VALUE = 42;\nlast\n",
    )
    .unwrap();
    fs::write(task.workspace_path().join("data/blob.bin"), [0xff, 0, 0xf0]).unwrap();
    fs::write(
        task.workspace_path().join("large.log"),
        "内容 repeated line\n".repeat(50_000),
    )
    .unwrap();
    let grep = execute(
        &mut task,
        "grep",
        json!({"pattern":"value.*42","ignoreCase":true,"glob":"**/*.ts","context":1}),
    )
    .await;
    assert_eq!(grep["matches"].as_array().unwrap().len(), 3);
    assert_eq!(grep["matches"][1]["line"], 2);
    assert_eq!(
        execute(&mut task, "find", json!({"pattern":"**/*.{ts,bin}"})).await["entries"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let read = execute(
        &mut task,
        "read",
        json!({"path":"large.log","offset":40_000,"limit":3}),
    )
    .await;
    assert_eq!(read["totalLines"], 50_000);
    assert_eq!(read["nextOffset"], 40_003);
    assert!(serde_json::to_vec(&read).unwrap().len() < 64 * 1024);
    assert_eq!(
        execute(&mut task, "read", json!({"path":"data/blob.bin"})).await["code"],
        "not-utf8-text"
    );
}

/// 命令环境（ZP-2026-0181 切片 8）：PATH 来自筛选过的目录，临时文件落在工作区的
/// `.tmp/`，只继承少数环境变量；工作区父目录只放行元数据，`ls -la .` 可用而读取
/// 其中内容仍被拒绝；未找到、不可执行与被信号终止在退出码里可区分。
#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_environment_is_curated_and_the_workspace_parent_is_only_statable() {
    let f = Fixture::new();
    let task = f.task("shell-environment");
    let state = task.state.clone();
    let (_send, mut cancel) = watch::channel(false);
    let pending_task = tokio::spawn(async move {
        let mut task = task;
        let operation = task
            .authorize("bash", &json!({"command":"true"}), &mut cancel)
            .await
            .unwrap();
        let result = operation.execute_async(&mut cancel).await;
        (task, result)
    });
    let approval = pending(&state).await;
    resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();
    let (mut task, granted) = pending_task.await.unwrap();
    assert_eq!(granted.result["code"], "executed");

    // 临时目录与 PATH；子进程只拿到少数环境变量。
    let environment = bash(
        &mut task,
        json!({"command":"printf 'x' > \"$TMPDIR/probe\"; printf '%s\\n%s\\n' \"$TMPDIR\" \"$PATH\"; env | cut -d= -f1 | sort | tr '\\n' ' '"}),
    )
    .await;
    assert_eq!(environment["code"], "executed", "{environment}");
    let mut lines = environment["content"].as_str().unwrap().lines();
    assert_eq!(
        PathBuf::from(lines.next().unwrap()),
        task.workspace_path().join(".tmp")
    );
    assert!(task.workspace_path().join(".tmp/probe").is_file());
    assert_eq!(
        lines.next().unwrap(),
        crate::commands::assistant::environment::current().path
    );
    let names: Vec<&str> = lines.next().unwrap().split_whitespace().collect();
    assert!(!names.is_empty());
    for name in &names {
        assert!(
            ["HOME", "USER", "LANG", "LC_ALL", "PATH", "TMPDIR", "SHLVL", "_", "PWD"]
                .contains(&name),
            "{names:?}"
        );
    }
    assert!(names.contains(&"HOME"));

    // 工作区父目录：`ls -la .` 会 stat `..`，现在可以；列出或读取其中内容仍然拒绝。
    let listed = bash(
        &mut task,
        json!({"command":"ls -la . > /dev/null; printf '%s' \"$?\""}),
    )
    .await;
    assert_eq!(listed["content"], "0", "{listed}");
    for denied in ["ls ..", "cat ../credentials.json", "ls ../data"] {
        let result = bash(
            &mut task,
            json!({"command": format!("{denied} > /dev/null 2>&1; printf '%s' \"$?\"")}),
        )
        .await;
        assert_ne!(result["content"], "0", "{denied}");
    }

    // 退出码可区分：未找到 127，被信号终止 128 + 信号。
    let missing = bash(
        &mut task,
        json!({"command":"definitely-not-a-command-0181"}),
    )
    .await;
    assert_eq!(missing["code"], "command-failed");
    assert_eq!(missing["exitCode"], 127);
    let signaled = bash(&mut task, json!({"command":"kill -TERM $$"})).await;
    assert_eq!(signaled["code"], "command-failed");
    assert_eq!(signaled["exitCode"], 143, "{signaled}");
}

/// 工作区之外的路径按真实路径使用：带符号链接祖先的外部位置不再反复失败，审批卡
/// 显示的也是真实路径；工作区内的路径保持原样，符号链接仍被拒绝。
#[cfg(target_os = "macos")]
#[tokio::test]
async fn external_paths_resolve_symlinked_ancestors_before_use() {
    let f = Fixture::new();
    let task = f.task("external-alias");
    let real = f.notes();
    fs::write(real.join("资料.md"), "别名下面的内容").unwrap();
    let alias =
        f.0.parent()
            .unwrap()
            .join(format!("zpet-alias-{}-{}", std::process::id(), now()));
    std::os::unix::fs::symlink(&real, &alias).unwrap();
    let aliased = alias.join("资料.md");
    let parsed =
        super::Parsed::new("read", &json!({"path": aliased}), task.workspace_path()).unwrap();
    assert_eq!(parsed.path, real.join("资料.md"));
    let inside = task.workspace_path().join("链接.md");
    std::os::unix::fs::symlink(real.join("资料.md"), &inside).unwrap();
    let parsed =
        super::Parsed::new("read", &json!({"path": "链接.md"}), task.workspace_path()).unwrap();
    assert_eq!(parsed.path, inside);

    let state = task.state.clone();
    let (_send, mut cancel) = watch::channel(false);
    let pending_task = tokio::spawn(async move {
        let mut task = task;
        let operation = task
            .authorize("read", &json!({"path": aliased}), &mut cancel)
            .await
            .unwrap();
        let result = operation.execute_async(&mut cancel).await;
        (task, result)
    });
    let approval = pending(&state).await;
    assert_eq!(approval.path, real.join("资料.md").to_string_lossy());
    resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();
    let (_task, result) = pending_task.await.unwrap();
    assert_eq!(result.result["content"], "别名下面的内容");
    let _ = fs::remove_file(&alias);
}

#[cfg(target_os = "macos")]
async fn bash(task: &mut TaskGuard, args: Value) -> Value {
    let (_send, mut cancel) = watch::channel(false);
    match task.authorize("bash", &args, &mut cancel).await {
        Ok(op) => op.execute_async(&mut cancel).await.result,
        Err(error) => error,
    }
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_task_grant_is_explicit_reused_and_renames_real_files() {
    let f = Fixture::new();
    let task = f.task("shell-grant");
    fs::write(task.workspace_path().join("old.txt"), "original").unwrap();
    let state = task.state.clone();
    let (_send, mut cancel) = watch::channel(false);
    let pending_task = tokio::spawn(async move {
        let mut task = task;
        let operation = task
            .authorize(
                "bash",
                &json!({"command":"mv old.txt renamed.txt; printf 'done'"}),
                &mut cancel,
            )
            .await
            .unwrap();
        let result = operation.execute_async(&mut cancel).await;
        (task, result)
    });
    let approval = pending(&state).await;
    assert_eq!(approval.operation, "execute");
    assert_eq!(
        approval.command.as_deref(),
        Some("mv old.txt renamed.txt; printf 'done'")
    );
    resolve(&state, &approval.task_id, &approval.id, true, "pet-chat").unwrap();
    let (mut task, result) = pending_task.await.unwrap();
    assert_eq!(result.result["code"], "executed", "{}", result.result);
    assert_eq!(
        fs::read_to_string(task.workspace_path().join("renamed.txt")).unwrap(),
        "original"
    );
    assert_eq!(
        bash(&mut task, json!({"command":"printf 'second'"})).await["content"],
        "second"
    );
    assert_eq!(
        bash(&mut task, json!({"command":"printf 'problem' >&2; exit 7"})).await["exitCode"],
        7
    );
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_full_mode_isolates_private_files_and_enforces_read_only() {
    let f = Fixture::new();
    let shared = suite(&f.0.join("app"), "pet-1").unwrap();
    shared.lock().unwrap().permission = "full".into();
    let private = f.0.join("app/credential.txt");
    fs::write(&private, "private-token").unwrap();
    let outside = f.notes().join("source.txt");
    fs::write(&outside, "original").unwrap();
    let mut task = begin_task_at(
        &f.0.join("app"),
        "pet-1",
        "shell-readonly",
        "pet-chat",
        "只读外部资料",
    )
    .unwrap();
    let result = bash(
        &mut task,
        json!({"command":format!("cat '{}'",private.display())}),
    )
    .await;
    assert_eq!(result["ok"], false, "{result}");
    assert!(!result["content"]
        .as_str()
        .unwrap()
        .contains("private-token"));
    let result = bash(
        &mut task,
        json!({"command":format!("printf changed > '{}'",outside.display())}),
    )
    .await;
    assert_eq!(result["ok"], false, "{result}");
    assert_eq!(fs::read_to_string(outside).unwrap(), "original");
    let workspace_file = task.workspace_path().join("existing.txt");
    fs::write(&workspace_file, "keep workspace source").unwrap();
    assert_eq!(
        bash(
            &mut task,
            json!({"command":"printf changed > existing.txt"})
        )
        .await["ok"],
        false
    );
    assert_eq!(
        bash(&mut task, json!({"command":"rm existing.txt"})).await["ok"],
        false
    );
    assert_eq!(
        fs::read_to_string(&workspace_file).unwrap(),
        "keep workspace source"
    );
    assert_eq!(
        bash(&mut task, json!({"command":"printf summary > summary.txt"})).await["ok"],
        false
    );
    assert_eq!(
        execute(
            &mut task,
            "write",
            json!({"path":"summary.txt","content":"summary"})
        )
        .await["ok"],
        true
    );
    assert_eq!(
        bash(&mut task, json!({"command":"printf ignored > /dev/null"})).await["ok"],
        true
    );
    assert_eq!(bash(&mut task, json!({"command":"env"})).await["ok"], true);
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_denial_cannot_be_bypassed_and_timeout_stops_descendants() {
    let f = Fixture::new();
    let (mut task, result) = approved(
        f.task("shell-denied"),
        "ls",
        json!({"path":f.notes()}),
        false,
    )
    .await;
    assert_eq!(result.err().unwrap()["code"], "permission-denied");
    task.state.lock().unwrap().permission = "full".into();
    assert_eq!(
        bash(&mut task, json!({"command":"printf bypass"})).await["code"],
        "permission-denied"
    );
    task.finish("completed");
    let mut task = f.task("shell-timeout");
    let result = bash(
        &mut task,
        json!({"command":"(sleep 2; printf escaped > escaped.txt) & wait","timeout":1}),
    )
    .await;
    assert_eq!(result["code"], "command-timeout", "{result}");
    tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
    assert!(!task.workspace_path().join("escaped.txt").exists());
    let state = task.state.lock().unwrap();
    assert_eq!(
        state.tasks.last().unwrap().operations.last().unwrap().code,
        "command-timeout"
    );
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_cancellation_is_observable_without_holding_state_lock() {
    let f = Fixture::new();
    let mut task = f.task("shell-cancel");
    task.state.lock().unwrap().permission = "full".into();
    let (send, mut cancel) = watch::channel(false);
    let op = task
        .authorize(
            "bash",
            &json!({"command":"printf started; sleep 10; printf late > late.txt"}),
            &mut cancel,
        )
        .await
        .unwrap();
    let running = tokio::spawn(async move { op.execute_async(&mut cancel).await });
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    assert!(task.state.try_lock().is_ok());
    send.send_replace(true);
    let result = tokio::time::timeout(std::time::Duration::from_secs(2), running)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(result.result["code"], "cancelled", "{}", result.result);
    assert!(!task.workspace_path().join("late.txt").exists());
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_full_mode_can_rename_external_file_and_caps_large_output() {
    let f = Fixture::new();
    let mut task = f.task("shell-external");
    task.state.lock().unwrap().permission = "full".into();
    let source = f.notes().join("未命名.md");
    let target = f.notes().join("本机配置速查.md");
    fs::write(&source, "hardware notes").unwrap();
    let result = bash(
        &mut task,
        json!({"command":format!("mv '{}' '{}'",source.display(),target.display())}),
    )
    .await;
    assert_eq!(result["code"], "executed", "{result}");
    assert_eq!(fs::read_to_string(&target).unwrap(), "hardware notes");
    assert!(!source.exists());
    let result = bash(
        &mut task,
        json!({"command":"yes 'output line' | head -n 8000"}),
    )
    .await;
    assert_eq!(result["ok"], true, "{result}");
    assert_eq!(result["truncated"], true);
    assert!(serde_json::to_vec(&result).unwrap().len() <= 64 * 1024);
    let output = result["outputPath"].as_str().unwrap();
    assert!(fs::read_to_string(output).unwrap().len() > 48 * 1024);
    assert!(checked_result_path(&task.state.lock().unwrap(), output).is_ok());
}

#[tokio::test]
async fn old_state_records_deserialize_and_result_opener_refuses_executable_files() {
    let operation: Operation = serde_json::from_value(json!({"id":"old","tool":"read_text_file","path":"test.md","code":"read","ok":true,"at":1,"bytes":null,"backupPath":null})).unwrap();
    assert!(operation.command.is_none());
    assert!(operation.exit_code.is_none());
    let f = Fixture::new();
    let task = f.task("results");
    let file = task.workspace_path().join("launch.command");
    fs::write(&file, "echo do-not-launch").unwrap();
    assert!(checked_result_path(&task.state.lock().unwrap(), file.to_str().unwrap()).is_err());
    assert!(snapshot_of(&task.state.lock().unwrap())
        .files
        .iter()
        .any(|item| item.name == "launch.command"));
}

#[tokio::test]
async fn new_file_tools_preserve_external_approval_scope_and_downgrade_checks() {
    let f = Fixture::new();
    let target = f.notes().join("nested/config.yaml");
    let (mut task, operation) = approved(
        f.task("pi-external"),
        "write",
        json!({"path":target,"content":"first"}),
        true,
    )
    .await;
    assert_eq!(
        operation.unwrap().execute(|| false).result["code"],
        "created"
    );
    let (task2, operation) = approved(
        task,
        "write",
        json!({"path":target,"content":"second"}),
        true,
    )
    .await;
    task = task2;
    assert_eq!(
        operation.unwrap().execute(|| false).result["code"],
        "updated"
    );
    let (_send, mut cancel) = watch::channel(false);
    let op = task
        .authorize(
            "edit",
            &json!({"path":target,"edits":[{"oldText":"second","newText":"third"}]}),
            &mut cancel,
        )
        .await
        .unwrap();
    set_permission(&mut task.state.lock().unwrap(), "approval").unwrap();
    assert_eq!(op.execute(|| false).result["code"], "permission-changed");
    assert_eq!(fs::read_to_string(target).unwrap(), "second");
}

#[tokio::test]
async fn credential_roots_are_private_for_every_file_tool_and_recursive_walk() {
    let f = Fixture::new();
    let mut task = f.task("fake-credentials");
    task.state.lock().unwrap().permission = "full".into();
    let private = f.notes().join(".zpet");
    fs::create_dir(&private).unwrap();
    let credential = private.join("credentials.json");
    fs::write(&credential, "temporary-fake-token").unwrap();
    task.state.lock().unwrap().private_roots = PrivateRoot::paths(private.clone());
    for (name, args) in [
        ("read", json!({"path":credential})),
        ("ls", json!({"path":private})),
        ("find", json!({"path":private,"pattern":"*"})),
        ("grep", json!({"path":private,"pattern":"fake"})),
        ("write", json!({"path":credential,"content":"overwritten"})),
        (
            "write",
            json!({"path":private.join("nested/new.json"),"content":"created"}),
        ),
        (
            "edit",
            json!({"path":credential,"edits":[{"oldText":"temporary","newText":"changed"}]}),
        ),
    ] {
        assert_eq!(
            execute(&mut task, name, args).await["code"],
            "private-app-data",
            "{name}"
        );
    }
    for (name, args, rows) in [
        (
            "find",
            json!({"path":f.notes(),"pattern":"**/*"}),
            "entries",
        ),
        ("ls", json!({"path":f.notes()}), "entries"),
        (
            "grep",
            json!({"path":f.notes(),"pattern":"fake"}),
            "matches",
        ),
    ] {
        assert_eq!(
            execute(&mut task, name, args).await[rows],
            json!([]),
            "{name}"
        );
    }
    let alias = f.notes().join(".ZPET/CREDENTIALS.JSON");
    if alias.exists() {
        assert_eq!(
            execute(&mut task, "read", json!({"path":alias})).await["code"],
            "private-app-data"
        );
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&private, f.notes().join("alias-private")).unwrap();
        assert_eq!(
            execute(
                &mut task,
                "read",
                json!({"path":f.notes().join("alias-private/credentials.json")})
            )
            .await["ok"],
            false
        );
        fs::hard_link(&credential, f.notes().join("alias-hard.json")).unwrap();
        assert_eq!(
            execute(
                &mut task,
                "read",
                json!({"path":f.notes().join("alias-hard.json")})
            )
            .await["ok"],
            false
        );
    }
    assert_eq!(
        fs::read_to_string(credential).unwrap(),
        "temporary-fake-token"
    );
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_protects_fake_credentials_through_direct_case_and_symlink_paths() {
    let f = Fixture::new();
    let mut task = f.task("shell-private-root");
    task.state.lock().unwrap().permission = "full".into();
    let private = f.notes().join(".zpet");
    fs::create_dir(&private).unwrap();
    let credential = private.join("credentials.json");
    fs::write(&credential, "temporary-fake-token").unwrap();
    let alias = f.notes().join("alias-private");
    std::os::unix::fs::symlink(&private, &alias).unwrap();
    task.state.lock().unwrap().private_roots = PrivateRoot::paths(private.clone());
    let mut paths = vec![credential.clone(), alias.join("credentials.json")];
    let case_alias = f.notes().join(".ZPET/CREDENTIALS.JSON");
    if case_alias.exists() {
        paths.push(case_alias);
    }
    for path in paths {
        let result = bash(
            &mut task,
            json!({"command":format!("cat '{}'",path.display())}),
        )
        .await;
        assert_eq!(result["ok"], false, "{result}");
        assert!(!result["content"]
            .as_str()
            .unwrap()
            .contains("temporary-fake-token"));
    }
    assert_eq!(
        bash(
            &mut task,
            json!({"command":format!("printf changed > '{}'",credential.display())})
        )
        .await["ok"],
        false
    );
    assert_eq!(
        fs::read_to_string(credential).unwrap(),
        "temporary-fake-token"
    );
}

async fn search_approved(
    mut task: TaskGuard,
    allow: bool,
) -> (TaskGuard, Result<web_search::PreparedSearch, Value>) {
    let state = task.state.clone();
    let (sender, mut cancel) = watch::channel(false);
    let job = tokio::spawn(async move {
        let _sender = sender;
        let result = task
            .authorize_search(&json!({"query":"Tauri 官方文档"}), &mut cancel)
            .await;
        (task, result)
    });
    let approval = pending(&state).await;
    assert_eq!(approval.operation, "search");
    assert_eq!(approval.scope, "current-task-web-search");
    assert_eq!(approval.path, "https://mcp.exa.ai");
    assert_eq!(approval.query.as_deref(), Some("Tauri 官方文档"));
    assert!(approval.remote_content);
    resolve(&state, &approval.task_id, &approval.id, allow, "pet-chat").unwrap();
    job.await.unwrap()
}
#[tokio::test]
async fn search_approval_is_task_scoped_denial_blocks_new_query_and_shell() {
    let f = Fixture::new();
    let server = web_search::tests::Server::success(std::time::Duration::ZERO);
    let mut task = f.task("web-task");
    task.set_test_search_endpoint(server.endpoint.clone());
    let (mut task, prepared) = search_approved(task, true).await;
    let (_sender, mut cancel) = watch::channel(false);
    assert_eq!(prepared.unwrap().execute(&mut cancel).await["ok"], true);
    let second = task
        .authorize_search(&json!({"query":"another query"}), &mut cancel)
        .await
        .unwrap();
    assert_eq!(second.execute(&mut cancel).await["ok"], true);
    let snapshot = task.state.lock().unwrap();
    assert_eq!(snapshot.tasks.last().unwrap().operations.len(), 2);
    assert_eq!(
        snapshot.tasks.last().unwrap().operations[1]
            .query
            .as_deref(),
        Some("another query")
    );
    drop(snapshot);
    task.finish("completed");
    let (mut task, prepared) = search_approved(f.task("next-task"), false).await;
    assert_eq!(prepared.err().unwrap()["code"], "permission-denied");
    assert_eq!(
        task.authorize_search(&json!({"query":"query changed"}), &mut cancel)
            .await
            .err()
            .unwrap()["code"],
        "permission-denied"
    );
    assert_eq!(
        task.authorize(
            "bash",
            &json!({"command":"curl https://example.com"}),
            &mut cancel
        )
        .await
        .err()
        .unwrap()["code"],
        "permission-denied"
    );
    set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    assert_eq!(
        task.authorize_search(&json!({"query":"full still respects denial"}), &mut cancel)
            .await
            .err()
            .unwrap()["code"],
        "permission-denied"
    );
}
#[tokio::test]
async fn search_and_files_share_work_budget_with_an_independent_search_cap() {
    let f = Fixture::new();
    let mut task = f.task("web-budget");
    set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    let (_sender, mut cancel) = watch::channel(false);
    for _ in 0..8 {
        assert!(task
            .authorize_search(&json!({"query":"valid"}), &mut cancel)
            .await
            .is_ok());
    }
    assert_eq!(
        task.authorize_search(&json!({"query":"ninth"}), &mut cancel)
            .await
            .err()
            .unwrap()["code"],
        "search-budget-exceeded"
    );
    task.finish("completed");
    let mut task = f.task("shared-budget");
    // Exercise the actual shared counter with 63 valid file authorizations, without writing files.
    for _ in 0..63 {
        assert!(task.authorize("ls", &json!({}), &mut cancel).await.is_ok());
    }
    assert!(task
        .authorize_search(&json!({"query":"sixty-fourth"}), &mut cancel)
        .await
        .is_ok());
    assert_eq!(
        task.authorize("ls", &json!({}), &mut cancel)
            .await
            .err()
            .unwrap()["code"],
        "tool-budget-exceeded"
    );
}
#[tokio::test]
async fn search_cancellation_and_permission_downgrade_recheck_before_and_during_io() {
    let f = Fixture::new();
    let server = web_search::tests::Server::success(std::time::Duration::from_secs(5));
    let mut task = f.task("web-policy");
    task.set_test_search_endpoint(server.endpoint.clone());
    set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    let (sender, mut cancel) = watch::channel(false);
    let prepared = task
        .authorize_search(&json!({"query":"before"}), &mut cancel)
        .await
        .unwrap();
    set_permission(&mut task.state.lock().unwrap(), "approval").unwrap();
    assert_eq!(
        prepared.execute(&mut cancel).await["code"],
        "permission-changed"
    );
    assert!(server.requests.lock().unwrap().is_empty());
    set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    let prepared = task
        .authorize_search(&json!({"query":"during"}), &mut cancel)
        .await
        .unwrap();
    let job = tokio::spawn(async move { prepared.execute(&mut cancel).await });
    server.wait_request().await;
    set_permission(&mut task.state.lock().unwrap(), "approval").unwrap();
    assert_eq!(
        tokio::time::timeout(std::time::Duration::from_secs(1), job)
            .await
            .unwrap()
            .unwrap()["code"],
        "permission-changed"
    );
    set_permission(&mut task.state.lock().unwrap(), "full").unwrap();
    let mut cancel = sender.subscribe();
    let prepared = task
        .authorize_search(&json!({"query":"cancelled"}), &mut cancel)
        .await
        .unwrap();
    sender.send(true).unwrap();
    assert_eq!(prepared.execute(&mut cancel).await["code"], "cancelled");
}
#[tokio::test]
async fn search_cancel_while_waiting_releases_approval_without_network_request() {
    let f = Fixture::new();
    let mut task = f.task("web-wait-cancel");
    let state = task.state.clone();
    let (sender, mut cancel) = watch::channel(false);
    let job = tokio::spawn(async move {
        task.authorize_search(&json!({"query":"waiting"}), &mut cancel)
            .await
    });
    pending(&state).await;
    sender.send(true).unwrap();
    assert_eq!(job.await.unwrap().err().unwrap()["code"], "cancelled");
    let state = state.lock().unwrap();
    let task = state.tasks.last().unwrap();
    assert!(task.approval.is_none());
    assert_eq!(task.status, "cancelled");
}

/// ZP-2026-0181：profile 根下只有当前绑定的工作区是自有空间。suite 私有目录、偏好、
/// 凭据、另一只桌宠的专属工作区乃至共享目录本身（作为目录）都对文件工具私有。
#[tokio::test]
async fn shared_workspace_is_common_while_private_data_and_other_pets_workspaces_stay_private() {
    let f = Fixture::new();
    let home = f.0.join("app");
    let mut task = f.task("profile-private-roots");
    {
        let mut state = task.state.lock().unwrap();
        state.permission = "full".into();
        state.persist().unwrap();
    }
    let shared = task.workspace_path().to_owned();
    fs::write(shared.join("shared.md"), "shared").unwrap();
    let private = task.state.lock().unwrap().directory.clone();
    assert!(
        private.starts_with(crate::profile::assistant_private_directory(
            &crate::profile::data_directory(&home)
        ))
    );
    assert!(!private.starts_with(&shared));
    fs::create_dir_all(private.join("context")).unwrap();
    fs::write(private.join("context/MEMORY.md"), "secret-memory").unwrap();
    fs::write(home.join("credentials.json"), "secret-token").unwrap();
    let preferences =
        crate::profile::suite_library_directory(&crate::profile::data_directory(&home))
            .join("preferences.json");
    fs::create_dir_all(preferences.parent().unwrap()).unwrap();
    fs::write(&preferences, "secret-preferences").unwrap();
    layout::write_binding(&home, "pet-2", layout::WorkspaceBinding::Dedicated).unwrap();
    let other_workspace = layout::dedicated_workspace(&home, "pet-2").unwrap();
    fs::create_dir_all(&other_workspace).unwrap();
    fs::write(other_workspace.join("pet2.md"), "other-pet").unwrap();

    // 共享工作区对当前桌宠是自有空间：直接读写。
    let read = execute(&mut task, "read_text_file", json!({"path":"shared.md"})).await;
    assert_eq!(read["ok"], true, "{read}");
    assert_eq!(read["content"], "shared");
    assert_eq!(
        execute(
            &mut task,
            "create_text_file",
            json!({"path":"result.md","content":"ok"})
        )
        .await["ok"],
        true
    );

    for (label, path) in [
        ("memory", private.join("context/MEMORY.md")),
        ("task state", private.join("state.json")),
        ("preferences", preferences.clone()),
        ("credentials", home.join("credentials.json")),
        ("data root", crate::profile::data_directory(&home)),
        ("profile root", home.clone()),
        (
            "other pet's workspace file",
            other_workspace.join("pet2.md"),
        ),
        ("other pet's workspace", other_workspace.clone()),
    ] {
        let denied = execute(&mut task, "read", json!({"path":path})).await;
        assert_eq!(denied["code"], "private-app-data", "{label}: {denied}");
        let denied = execute(&mut task, "list_directory", json!({"path":path})).await;
        assert_eq!(denied["code"], "private-app-data", "{label}: {denied}");
        let denied = execute(
            &mut task,
            "create_text_file",
            json!({"path":path.join("x.md"),"content":"x"}),
        )
        .await;
        assert_eq!(denied["code"], "private-app-data", "{label}: {denied}");
    }

    // 相对路径只能落在当前工作区：向上穿越在任何检查之前就被拒绝。
    for path in ["../credentials.json", "../workspace-unknown/notes.md", ".."] {
        let denied = execute(&mut task, "read", json!({"path":path})).await;
        assert_eq!(denied["code"], "invalid-path", "{path}: {denied}");
        let denied = execute(&mut task, "ls", json!({"path":path})).await;
        assert_eq!(denied["code"], "invalid-path", "{path}: {denied}");
    }

    // 工作区内的递归列举与搜索不会把 profile 根下的私有文件带出来。
    let listed = execute(&mut task, "list_directory", json!({"path":"."})).await;
    assert_eq!(listed["ok"], true, "{listed}");
    let serialized = listed.to_string();
    assert!(serialized.contains("shared.md"), "{serialized}");
    for secret in [
        "pet2.md",
        "MEMORY.md",
        "credentials.json",
        "preferences.json",
    ] {
        assert!(
            !serialized.contains(secret),
            "{secret} leaked: {serialized}"
        );
    }
    let found = execute(&mut task, "find", json!({"path":".","pattern":"*.md"})).await;
    assert_eq!(found["ok"], true, "{found}");
    assert!(!found.to_string().contains("secret-token"));
}

#[tokio::test]
async fn credentials_outside_the_profile_root_are_protected_exactly_without_hiding_their_directory()
{
    let f = Fixture::new();
    let home = f.0.join("app");
    let mut task = f.task("external-credentials");
    {
        let mut state = task.state.lock().unwrap();
        state.permission = "full".into();
        state.persist().unwrap();
    }
    // 按 identifier 隔离的实例：profile 根在 app，凭据仍在用户目录下的 .zpet。
    let user_dir = f.0.join("user-zpet");
    let credentials = user_dir.join("credentials.json");
    fs::create_dir_all(&user_dir).unwrap();
    fs::write(&credentials, "secret-token").unwrap();
    let sibling = user_dir.join("public-notes.md");
    fs::write(&sibling, "ordinary notes").unwrap();
    let profile = crate::profile::Profile::new(home.clone(), credentials.clone());
    assert_eq!(profile.user_dir(), user_dir);
    task.state.lock().unwrap().protect_credentials(&profile);

    for path in [
        credentials.clone(),
        user_dir.join("credentials.json.tmp"),
        user_dir.clone(),
    ] {
        let denied = execute(&mut task, "read", json!({"path":path})).await;
        assert_eq!(
            denied["code"],
            "private-app-data",
            "{}: {denied}",
            path.display()
        );
    }
    // 日常 profile 整体对该实例私有：它的共享工作区与数据都不可见。
    let daily_workspace = crate::profile::shared_workspace_directory(&user_dir);
    fs::create_dir_all(&daily_workspace).unwrap();
    fs::write(daily_workspace.join("daily.md"), "daily").unwrap();
    let denied = execute(
        &mut task,
        "read",
        json!({"path":daily_workspace.join("daily.md")}),
    )
    .await;
    assert_eq!(denied["code"], "private-app-data", "{denied}");
}

#[test]
fn inbox_payloads_are_verified_in_shared_and_dedicated_workspaces_only() {
    let fixture = Fixture::new();
    let root = fixture.0.join("app");
    let source = fixture.0.join("source.zpet");
    fs::write(&source, b"package fixture").unwrap();

    let shared = suite(&root, "pet-inbox-shared").unwrap();
    let shared_workspace = shared.lock().unwrap().workspace.clone();
    let request = inbox::deliver(&shared_workspace, &source).unwrap();
    let payload = inbox::verify_payload(&shared_workspace, &request).unwrap();
    assert!(verify_inbox_package_path_in_root(&root, &payload).is_ok());

    layout::write_binding(&root, "pet-inbox-own", layout::WorkspaceBinding::Dedicated).unwrap();
    let own = suite(&root, "pet-inbox-own").unwrap();
    let own_workspace = own.lock().unwrap().workspace.clone();
    let request = inbox::deliver(&own_workspace, &source).unwrap();
    let own_payload = inbox::verify_payload(&own_workspace, &request).unwrap();
    assert!(verify_inbox_package_path_in_root(&root, &own_payload).is_ok());

    // 同样的相对布局放到 data 下、或目录名不是宿主生成的专属形式，都不是收件箱。
    let relative = payload
        .strip_prefix(&shared_workspace)
        .unwrap()
        .to_path_buf();
    for outside in [
        crate::profile::data_directory(&root)
            .join("workspace")
            .join(&relative),
        root.join("workspace-not-a-workspace").join(&relative),
        root.join("workspace-ABCDEF012345").join(&relative),
    ] {
        fs::create_dir_all(outside.parent().unwrap()).unwrap();
        fs::write(&outside, b"package fixture").unwrap();
        assert_eq!(
            verify_inbox_package_path_in_root(&root, &outside),
            Err("unsafe-path".to_owned()),
            "{}",
            outside.display()
        );
    }
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn shell_cannot_reach_profile_data_or_another_pets_workspace_under_the_sandbox() {
    let f = Fixture::new();
    let home = f.0.join("app");
    let mut task = f.task("shell-profile-private");
    {
        let mut state = task.state.lock().unwrap();
        state.permission = "full".into();
        state.persist().unwrap();
    }
    let shared = task.workspace_path().to_owned();
    fs::write(shared.join("note.md"), "workspace note").unwrap();
    let private = task.state.lock().unwrap().directory.clone();
    fs::create_dir_all(private.join("context")).unwrap();
    fs::write(private.join("context/MEMORY.md"), "secret-memory").unwrap();
    fs::write(home.join("credentials.json"), "secret-token").unwrap();
    layout::write_binding(&home, "pet-2", layout::WorkspaceBinding::Dedicated).unwrap();
    let other_workspace = layout::dedicated_workspace(&home, "pet-2").unwrap();
    fs::create_dir_all(&other_workspace).unwrap();
    fs::write(other_workspace.join("pet2.md"), "other-pet").unwrap();

    // 工作区里的命令照常可用。
    let result = bash(&mut task, json!({"command":"cat note.md"})).await;
    assert_eq!(result["ok"], true, "{result}");
    assert!(result["content"]
        .as_str()
        .unwrap()
        .contains("workspace note"));

    for (label, path) in [
        ("memory", private.join("context/MEMORY.md")),
        ("credentials", home.join("credentials.json")),
        ("other workspace", other_workspace.join("pet2.md")),
    ] {
        let result = bash(
            &mut task,
            json!({"command":format!("cat '{}'", path.display())}),
        )
        .await;
        assert_eq!(result["ok"], false, "{label}: {result}");
        let text = result.to_string();
        assert!(!text.contains("secret-memory"), "{label}");
        assert!(!text.contains("secret-token"), "{label}");
        assert!(!text.contains("other-pet"), "{label}");
    }
    // 列举 profile 根与 data 目录看不到私有条目。
    for directory in [home.join("data"), other_workspace.clone()] {
        let result = bash(
            &mut task,
            json!({"command":format!("ls -a '{}'", directory.display())}),
        )
        .await;
        let text = result.to_string();
        assert!(!text.contains("assistant-private"), "{result}");
        assert!(!text.contains("pet2.md"), "{result}");
    }
}

#[test]
fn cancel_task_for_owner_cancels_owned_task_and_allows_retry_while_stream_is_active() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let task = begin_task_at_with_chat_origin(
        &root,
        "pet-stop-retry",
        "stop-retry-req",
        "pet-chat",
        "work",
        Some("conv-stop-retry"),
        Some("msg-stop-retry"),
        None,
        None,
    )
    .unwrap();
    let suite_key = task
        .state
        .lock()
        .unwrap()
        .directory
        .to_string_lossy()
        .into_owned();
    let _stream = crate::commands::ai::register_test_stream_for_suite(
        "pet-chat",
        "stop-retry-req",
        &suite_key,
    )
    .unwrap();

    // Unrelated window cannot cancel another window's task when no stream belongs to it.
    assert!(cancel_task_for_owner(&task.state, "missing-req", "pet-chat").is_err());

    // First cancel marks the task cancelled and signals stream cancellation.
    assert_eq!(
        cancel_task_for_owner(&task.state, "stop-retry-req", "pet-chat").unwrap(),
        suite_key
    );
    assert!(!task
        .state
        .lock()
        .unwrap()
        .active
        .contains_key("stop-retry-req"));

    // While the stream registration is still draining, retrying stop succeeds so
    // callers can re-await drain confirmation after a timeout.
    assert_eq!(
        cancel_task_for_owner(&task.state, "stop-retry-req", "pet-chat").unwrap(),
        suite_key
    );

    drop(_stream);
    assert!(cancel_task_for_owner(&task.state, "stop-retry-req", "pet-chat").is_err());
}
