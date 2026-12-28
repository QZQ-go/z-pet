use super::*;
use crate::commands::assistant::{begin_task_at_with_chat_origin, tests::Fixture};

#[test]
fn idle_only_suite_handoff_never_stops_work_or_resumes_another_gate() {
    let f = Fixture::new();
    let root = f.0.join("app");
    let first = begin_task_at_with_chat_origin(
        &root,
        "idle-check",
        "active-work",
        "pet-chat",
        "existing work",
        Some("conversation-a"),
        Some("message-a"),
        None,
        None,
    )
    .unwrap();
    let try_switch = || begin_suite_handoff(&root, "idle-check", "next", "download", true);
    assert_eq!(try_switch().unwrap_err(), "suite-busy");
    {
        let state = first.state.lock().unwrap();
        assert!(state.suite_handoff.is_none());
        assert!(state.active.contains_key("active-work"));
    }
    drop(first);
    begin_suite_handoff(&root, "idle-check", "next", "other", false).unwrap();
    assert_eq!(try_switch().unwrap_err(), "suite-busy");
    end_suite_handoff(&root, "idle-check", "other").unwrap();
    let gate = try_switch().unwrap();
    assert_eq!(gate.token, "download");
    assert!(gate.request_ids.is_empty());
    end_suite_handoff(&root, "idle-check", "download").unwrap();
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
    let handoff = begin_suite_handoff(&root, "pet-1", "pet-2", "handoff-1", false).unwrap();
    assert_eq!(handoff.request_ids.len(), 1);
    assert_eq!(handoff.token, "handoff-1");
    let resumed = begin_suite_handoff(&root, "pet-1", "pet-2", "new-webview-token", false).unwrap();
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
        begin_suite_handoff(&root, "pet-1", "pet-3", "handoff-2", false),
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
        begin_suite_handoff(&root, "pet-1", "pet-2", "new-webview-token", false)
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
    let initial = begin_suite_handoff(&root, "pet-old", "pet-new", "webview-token", false).unwrap();
    assert_eq!(initial.token, "webview-token");

    let resumed = begin_suite_handoff(
        &root,
        "pet-old",
        "pet-new",
        "replacement-webview-token",
        false,
    )
    .unwrap();
    assert_eq!(resumed.token, "webview-token");
    assert!(matches!(
        begin_suite_handoff(&root, "pet-old", "pet-other", "other-token", false),
        Err(error) if error == "suite-handoff-active"
    ));

    let state = suite(&root, "pet-old").unwrap();
    assert!(!release_committed_handoff_for_target(&state, "pet-other"));
    assert!(state.lock().unwrap().suite_handoff.is_some());
    assert!(release_committed_handoff_for_target(&state, "pet-new"));
    assert!(state.lock().unwrap().suite_handoff.is_none());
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

    begin_suite_handoff(&profile_home, "pet-old", "pet-new", "handoff-token", false).unwrap();
    assert!(matches!(
        release_committed_suite_handoffs_at(&profile_home, &preferences_root, "pet-other"),
        Err(error) if error == "active-suite-mismatch"
    ));
    let state = suite(&profile_home, "pet-old").unwrap();
    assert!(state.lock().unwrap().suite_handoff.is_some());
    assert_eq!(
        release_committed_suite_handoffs_at(&profile_home, &preferences_root, "pet-new").unwrap(),
        1
    );
    assert!(state.lock().unwrap().suite_handoff.is_none());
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
    begin_suite_handoff(&root, "pet-1", "pet-2", "handoff-quick", false).unwrap();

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
        begin_suite_handoff(&root, "pet-1", "pet-2", "download", true).unwrap_err(),
        "suite-busy"
    );
    assert!(!*stream.receiver.borrow());
    assert_eq!(
        begin_suite_handoff(&root, "pet-1", "pet-2", "plain-handoff", false)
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
        begin_suite_handoff(&root, "pet-1", "pet-2", "plain-handoff", false)
            .unwrap()
            .request_ids
            .is_empty()
    );
    end_suite_handoff(&root, "pet-1", "plain-handoff").unwrap();
}
