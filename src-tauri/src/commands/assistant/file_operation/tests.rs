use super::*;
use crate::commands::assistant::{
    begin_task_at_with_chat_origin,
    tests::{execute, Fixture},
};
use std::fs;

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
async fn changed_directory_after_preparation_is_rejected() {
    let f = Fixture::new();
    let mut task = f.task("swap-directory");
    let (_send, mut cancel) = watch::channel(false);
    let prepared = task
        .authorize("list_directory", &json!({"path":f.notes()}), &mut cancel)
        .await
        .unwrap();
    fs::rename(f.notes(), f.0.join("old-notes")).unwrap();
    fs::create_dir(f.notes()).unwrap();
    assert_eq!(
        prepared.execute(|| false).result["code"],
        "resource-changed"
    );
}
#[cfg(target_os = "macos")]
#[tokio::test]
async fn external_paths_resolve_symlinked_ancestors_before_use() {
    let f = Fixture::new();
    let mut task = f.task("external-alias");
    let real = f.notes();
    fs::write(real.join("资料.md"), "别名下面的内容").unwrap();
    let alias =
        f.0.parent()
            .unwrap()
            .join(format!("zpet-alias-{}-{}", std::process::id(), now()));
    std::os::unix::fs::symlink(&real, &alias).unwrap();
    let aliased = alias.join("资料.md");
    let parsed = Parsed::new("read", &json!({"path": aliased}), task.workspace_path()).unwrap();
    assert_eq!(parsed.path, real.join("资料.md"));
    let inside = task.workspace_path().join("链接.md");
    std::os::unix::fs::symlink(real.join("资料.md"), &inside).unwrap();
    let parsed = Parsed::new("read", &json!({"path": "链接.md"}), task.workspace_path()).unwrap();
    assert_eq!(parsed.path, inside);

    let result = execute(&mut task, "read", json!({"path": aliased})).await;
    assert_eq!(
        result["path"],
        real.join("资料.md").to_string_lossy().as_ref()
    );
    assert_eq!(result["content"], "别名下面的内容");
    let _ = fs::remove_file(&alias);
}
