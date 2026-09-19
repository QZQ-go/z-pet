use super::super::tests::{chat_create_session_input, create_test_root};
use super::super::{
    connection::initialize_chat_database_at_path,
    messages::{append_chat_message, update_chat_message_content},
    sessions::{create_chat_session, delete_chat_session, list_chat_sessions},
};
use super::*;

fn database() -> (PathBuf, Connection) {
    let root = create_test_root();
    initialize_chat_database_at_path(&root.join("chat.sqlite")).unwrap();
    let connection = Connection::open(root.join("chat.sqlite")).unwrap();
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .unwrap();
    (root, connection)
}
fn create(connection: &mut Connection, id: &str, legacy: bool) {
    let mut input = chat_create_session_input(
        Some(id),
        Some("Conversation"),
        Some("pet"),
        "2026-09-19T01:00:00.000Z",
    );
    input.legacy_import = Some(legacy);
    input.model_selection = Some(ChatModelSelection {
        configuration_id: "provider".into(),
        model_id: "model".into(),
    });
    create_chat_session(connection, &input).unwrap();
}
fn message(session: &str, id: &str, parent: Option<&str>) -> ChatAppendMessageInput {
    ChatAppendMessageInput {
        expected_history_revision: None,
        id: Some(id.into()),
        session_id: session.into(),
        parent_id: parent.map(String::from),
        role: if id.starts_with('a') {
            "assistant".into()
        } else {
            "user".into()
        },
        content: id.into(),
        include_in_ai_history: Some(true),
        created_at: Some("2026-09-19T01:00:00.000Z".into()),
        metadata: None,
        attachments: None,
    }
}
fn append(connection: &mut Connection, session: &str, id: &str, parent: Option<&str>) {
    append_chat_message(connection, &message(session, id, parent)).unwrap();
}
fn ids(session: &ChatSession) -> Vec<String> {
    session
        .messages
        .iter()
        .map(|message| message.id.clone())
        .collect()
}
fn get(connection: &Connection, id: &str) -> ChatSession {
    get_chat_session(connection, id).unwrap().unwrap()
}
fn fork_input(session: &ChatSession, target: &str) -> ChatForkSessionInput {
    ChatForkSessionInput {
        session_id: session.id.clone(),
        message_id: target.into(),
        expected_history_revision: session.history_revision,
        expected_message_ids: ids(session),
        title: None,
    }
}
fn image(
    connection: &Connection,
    root: &Path,
    session: &str,
    message_id: &str,
    id: &str,
    write_file: bool,
) {
    let storage_ref = create_chat_attachment_storage_ref(session, id, "image/png").unwrap();
    if write_file {
        let path = resolve_chat_attachment_write_path(root, &storage_ref).unwrap();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"image fixture").unwrap();
    }
    let attachment = ChatMessageAttachment {
        id: id.into(),
        session_id: session.into(),
        message_id: message_id.into(),
        kind: "image".into(),
        media_type: "image/png".into(),
        display_name: "image.png".into(),
        size_bytes: 13,
        width: Some(1),
        height: Some(1),
        storage_ref,
        created_at: "2026-09-19T01:00:00.000Z".into(),
    };
    replace_chat_message_attachments(connection, session, message_id, &[attachment]).unwrap();
}

#[test]
fn replaces_tail_atomically_and_rejects_stale_callbacks_and_hidden_branches() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    append(&mut connection, "s", "u1", None);
    append(&mut connection, "s", "a1", Some("u1"));
    append(&mut connection, "s", "u2", Some("a1"));
    let before = get(&connection, "s");
    assert_eq!(
        before
            .messages
            .iter()
            .map(|message| message.sequence.unwrap())
            .collect::<Vec<_>>(),
        vec![0, 1, 2]
    );
    assert!(append_chat_message(&mut connection, &message("s", "hidden", Some("u1"))).is_err());
    let input = ChatReplaceTailInput {
        session_id: "s".into(),
        from_message_id: "a1".into(),
        expected_history_revision: 0,
        expected_message_ids: ids(&before),
        replacement: Some(message("s", "a-new", None)),
    };
    let after = replace_chat_tail(&mut connection, &input).unwrap();
    assert_eq!(ids(&after), ["u1", "a-new"]);
    assert_eq!(after.messages[1].parent_id.as_deref(), Some("u1"));
    assert_eq!(after.history_revision, 1);
    assert!(replace_chat_tail(&mut connection, &input).is_err());
    let mut stale = message("s", "late", Some("a-new"));
    stale.expected_history_revision = Some(0);
    assert!(append_chat_message(&mut connection, &stale).is_err());
    assert!(update_chat_message_content(
        &mut connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: Some(0),
            session_id: "s".into(),
            message_id: "u1".into(),
            content: "late mutation".into(),
            updated_at: None,
            metadata: None
        }
    )
    .is_err());
    let reopened = Connection::open(root.join("chat.sqlite")).unwrap();
    assert_eq!(ids(&get(&reopened, "s")), ids(&after));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn replacement_validation_failure_restores_tail_attachments_and_revision() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    append(&mut connection, "s", "u", None);
    append(&mut connection, "s", "a", Some("u"));
    image(&connection, &root, "s", "u", "img", true);
    let before = get(&connection, "s");
    let mut invalid = message("s", "new", None);
    invalid.content = "   ".into();
    assert!(replace_chat_tail(
        &mut connection,
        &ChatReplaceTailInput {
            session_id: "s".into(),
            from_message_id: "u".into(),
            expected_history_revision: 0,
            expected_message_ids: ids(&before),
            replacement: Some(invalid)
        }
    )
    .is_err());
    let after = get(&connection, "s");
    assert_eq!(ids(&after), ids(&before));
    assert_eq!(after.history_revision, 0);
    assert_eq!(after.messages[0].attachments.len(), 1);
    let mut replacement = message("s", "edited", None);
    let attachment = &before.messages[0].attachments[0];
    replacement.attachments = Some(vec![ChatAppendMessageAttachmentInput {
        id: Some("edited-image".into()),
        kind: "image".into(),
        media_type: "image/png".into(),
        display_name: "image.png".into(),
        size_bytes: attachment.size_bytes,
        width: Some(1),
        height: Some(1),
        storage_ref: Some(attachment.storage_ref.clone()),
        data_url: None,
        created_at: None,
    }]);
    let after = replace_chat_tail(
        &mut connection,
        &ChatReplaceTailInput {
            session_id: "s".into(),
            from_message_id: "u".into(),
            expected_history_revision: 0,
            expected_message_ids: ids(&before),
            replacement: Some(replacement),
        },
    )
    .unwrap();
    assert_eq!(ids(&after), ["edited"]);
    assert!(resolve_chat_attachment_read_path(
        &root,
        &after.messages[0].attachments[0].storage_ref
    )
    .is_ok());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn forks_prefix_with_independent_images_provenance_and_no_copied_actions() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    append(&mut connection, "s", "u1", None);
    append(&mut connection, "s", "a1", Some("u1"));
    append(&mut connection, "s", "u2", Some("a1"));
    image(&connection, &root, "s", "u1", "img", true);
    connection.execute("INSERT INTO chat_action_events (id,session_id,message_id,event_kind,created_at) VALUES ('event','s','u1','approval','now')", []).unwrap();
    let before = get(&connection, "s");
    let branch = fork_chat_session(&mut connection, &root, &fork_input(&before, "a1")).unwrap();
    assert_eq!(branch.messages.len(), 2);
    assert!(branch.linear_history);
    assert_eq!(branch.history_revision, 0);
    assert_eq!(branch.suite_id, before.suite_id);
    assert_eq!(branch.model_selection, before.model_selection);
    assert_eq!(branch.forked_from.as_ref().unwrap().message_id, "a1");
    assert_eq!(branch.messages[0].origin.as_ref().unwrap().message_id, "u1");
    assert_ne!(branch.messages[0].id, "u1");
    assert_ne!(
        branch.messages[0].attachments[0].storage_ref,
        before.messages[0].attachments[0].storage_ref
    );
    assert_eq!(ids(&get(&connection, "s")), ids(&before));
    assert_eq!(
        connection
            .query_row(
                "SELECT COUNT(*) FROM chat_action_events WHERE session_id = ?1",
                [&branch.id],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
        0
    );
    delete_chat_session(&mut connection, "s").unwrap();
    fs::remove_dir_all(root.join("attachments/s")).unwrap();
    let path =
        resolve_chat_attachment_read_path(&root, &branch.messages[0].attachments[0].storage_ref)
            .unwrap();
    assert_eq!(fs::read(path).unwrap(), b"image fixture");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn failed_image_copy_leaves_no_session_or_prepared_files() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    append(&mut connection, "s", "u1", None);
    append(&mut connection, "s", "u2", Some("u1"));
    image(&connection, &root, "s", "u1", "ok", true);
    image(&connection, &root, "s", "u2", "missing", false);
    let source = get(&connection, "s");
    assert!(fork_chat_session(&mut connection, &root, &fork_input(&source, "u2")).is_err());
    assert_eq!(
        connection
            .query_row("SELECT COUNT(*) FROM chat_sessions", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(fs::read_dir(root.join("attachments")).unwrap().count(), 1);
    assert_eq!(
        fs::read_dir(root.join("pending-history-files"))
            .unwrap()
            .count(),
        0
    );
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn linearizes_nested_tree_keeps_internal_selection_and_restorable_verified_backup() {
    let (root, mut connection) = database();
    create(&mut connection, "s", true);
    append(&mut connection, "s", "u", None);
    append(&mut connection, "s", "a1", Some("u"));
    append(&mut connection, "s", "u2", Some("a1"));
    append(&mut connection, "s", "a2", Some("u2"));
    append(&mut connection, "s", "a3", Some("u2"));
    append(&mut connection, "s", "other", None);
    image(&connection, &root, "s", "u", "img", true);
    connection
        .execute(
            "UPDATE chat_sessions SET current_message_id='u2' WHERE id='s'",
            [],
        )
        .unwrap();
    connection
        .execute(
            "UPDATE chat_messages SET content = ?1 WHERE id='a1'",
            ["quote ' and\nnewline\0tail"],
        )
        .unwrap();
    let before = get(&connection, "s");
    let migrated = linearize_chat_session(&mut connection, &root, "s").unwrap();
    assert_eq!(ids(&migrated), ["u", "a1", "u2"]);
    assert_eq!(migrated.history_revision, 1);
    let all = list_chat_sessions(
        &connection,
        &ChatListSessionsInput {
            limit: None,
            offset: None,
            include_archived: Some(true),
        },
    )
    .unwrap();
    assert_eq!(all.len(), 4);
    assert_eq!(
        all.iter()
            .filter(|session| session.archived_at.is_some())
            .count(),
        3
    );
    assert_eq!(
        list_chat_sessions(
            &connection,
            &ChatListSessionsInput {
                limit: None,
                offset: None,
                include_archived: None
            }
        )
        .unwrap()
        .len(),
        1
    );
    assert_eq!(
        linearize_chat_session(&mut connection, &root, "s")
            .unwrap()
            .history_revision,
        1
    );
    assert_eq!(
        fs::read_dir(root.join("history-backups")).unwrap().count(),
        1
    );
    let backup = fs::read_dir(root.join("history-backups"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let manifest: serde_json::Value =
        serde_json::from_slice(&fs::read(backup.join("manifest.json")).unwrap()).unwrap();
    for file in manifest["files"].as_array().unwrap() {
        let bytes = fs::read(backup.join(file["path"].as_str().unwrap())).unwrap();
        assert_eq!(
            format!("{:x}", Sha256::digest(bytes)),
            file["sha256"].as_str().unwrap()
        );
    }
    let restored = Connection::open_in_memory().unwrap();
    restored
        .execute_batch(&fs::read_to_string(backup.join("history.sql")).unwrap())
        .unwrap();
    assert_eq!(
        serde_json::to_value(get(&restored, "s")).unwrap(),
        serde_json::to_value(&before).unwrap()
    );
    delete_chat_session(&mut connection, "s").unwrap();
    fs::remove_dir_all(root.join("attachments/s")).unwrap();
    for summary in all.iter().filter(|session| session.archived_at.is_some()) {
        for attachment in get(&connection, &summary.id)
            .messages
            .iter()
            .flat_map(|message| &message.attachments)
        {
            assert!(resolve_chat_attachment_read_path(&root, &attachment.storage_ref).is_ok());
        }
    }
    assert!(backup.join("attachments/s/img.png").is_file());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn corrupt_graphs_and_unavailable_backup_preserve_original_data() {
    let (root, mut connection) = database();
    create(&mut connection, "s", true);
    append(&mut connection, "s", "u", None);
    append(&mut connection, "s", "a", Some("u"));
    for (parent, current) in [(Some("missing"), "a"), (Some("a"), "a"), (None, "missing")] {
        connection
            .execute(
                "UPDATE chat_messages SET parent_id=?1 WHERE id='u'",
                [parent],
            )
            .unwrap();
        connection
            .execute(
                "UPDATE chat_sessions SET current_message_id=?1 WHERE id='s'",
                [current],
            )
            .unwrap();
        let before = serde_json::to_value(get(&connection, "s")).unwrap();
        assert!(linearize_chat_session(&mut connection, &root, "s").is_err());
        assert_eq!(serde_json::to_value(get(&connection, "s")).unwrap(), before);
    }
    connection
        .execute(
            "UPDATE chat_sessions SET current_message_id='a' WHERE id='s'",
            [],
        )
        .unwrap();
    fs::write(
        root.join("history-backups"),
        b"cannot create backup directory",
    )
    .unwrap();
    assert!(linearize_chat_session(&mut connection, &root, "s").is_err());
    assert!(!get(&connection, "s").linear_history);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn recovers_abandoned_files_without_removing_committed_fork_files() {
    let (root, mut connection) = database();
    create(&mut connection, "committed", false);
    for id in ["abandoned", "committed"] {
        fs::create_dir_all(root.join("attachments").join(id)).unwrap();
        fs::write(
            root.join("attachments").join(id).join("image.png"),
            b"fixture",
        )
        .unwrap();
        fs::create_dir_all(root.join("pending-history-files")).unwrap();
        fs::write(root.join("pending-history-files").join(id), id).unwrap();
    }
    recover_prepared_history_files(&mut connection, &root).unwrap();
    assert!(!root.join("attachments/abandoned").exists());
    assert!(root.join("attachments/committed/image.png").exists());
    assert_eq!(
        fs::read_dir(root.join("pending-history-files"))
            .unwrap()
            .count(),
        0
    );
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn revision_and_exact_ids_detect_other_window_appends_and_archive_restore_is_visible() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    append(&mut connection, "s", "u", None);
    let old = get(&connection, "s");
    let mut other = Connection::open(root.join("chat.sqlite")).unwrap();
    append(&mut other, "s", "a", Some("u"));
    assert!(fork_chat_session(&mut connection, &root, &fork_input(&old, "u")).is_err());
    assert!(replace_chat_tail(
        &mut connection,
        &ChatReplaceTailInput {
            session_id: "s".into(),
            from_message_id: "u".into(),
            expected_history_revision: 0,
            expected_message_ids: ids(&old),
            replacement: None
        }
    )
    .is_err());
    set_chat_session_archived(
        &connection,
        &ChatSetSessionArchivedInput {
            session_id: "s".into(),
            archived: true,
        },
    )
    .unwrap();
    assert!(get(&connection, "s").archived_at.is_some());
    set_chat_session_archived(
        &connection,
        &ChatSetSessionArchivedInput {
            session_id: "s".into(),
            archived: false,
        },
    )
    .unwrap();
    assert!(get(&connection, "s").archived_at.is_none());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn linear_sequence_and_attempt_identity_survive_reopen_and_retry_tail_removal() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    let mut user = message("s", "u", None);
    user.created_at = Some("2030-01-01T00:00:00.000Z".into());
    append_chat_message(&mut connection, &user).unwrap();
    let mut answer = message("s", "a", Some("u"));
    answer.metadata = Some(ChatMessageMetadata {
        work_request_id: Some("request-exact".into()),
        ..Default::default()
    });
    append_chat_message(&mut connection, &answer).unwrap();
    let reopened = Connection::open(root.join("chat.sqlite")).unwrap();
    let source = get(&reopened, "s");
    assert_eq!(ids(&source), ["u", "a"]);
    assert_eq!(
        source.messages[1]
            .metadata
            .as_ref()
            .unwrap()
            .work_request_id
            .as_deref(),
        Some("request-exact")
    );
    assert!(super::super::messages::set_chat_current_message(
        &mut connection,
        &ChatSetCurrentMessageInput {
            session_id: "s".into(),
            message_id: Some("u".into()),
            updated_at: None
        }
    )
    .is_err());
    let retried = replace_chat_tail(
        &mut connection,
        &ChatReplaceTailInput {
            session_id: "s".into(),
            from_message_id: "a".into(),
            expected_history_revision: 0,
            expected_message_ids: ids(&source),
            replacement: None,
        },
    )
    .unwrap();
    assert_eq!(ids(&retried), ["u"]);
    assert_eq!(retried.current_message_id.as_deref(), Some("u"));
    let mut replacement = message("s", "a-next", Some("u"));
    replacement.expected_history_revision = Some(1);
    append_chat_message(&mut connection, &replacement).unwrap();
    let summaries = list_chat_sessions(
        &connection,
        &ChatListSessionsInput {
            limit: None,
            offset: None,
            include_archived: None,
        },
    )
    .unwrap();
    assert_eq!(summaries[0].preview.as_deref(), Some("a-next"));
    assert_eq!(summaries[0].message_count, 2);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn failed_prepared_cleanup_retains_marker_for_startup_retry() {
    let (root, mut connection) = database();
    let mut prepared = PreparedFiles::new(&root);
    prepared.prepare("incomplete").unwrap();
    fs::create_dir_all(root.join("attachments")).unwrap();
    // A file at the directory path reliably makes remove_dir_all fail on every platform.
    let attachment_path = root.join("attachments/incomplete");
    fs::write(&attachment_path, b"temporarily unavailable directory").unwrap();
    drop(prepared);
    assert!(root.join("pending-history-files/incomplete").is_file());
    fs::remove_file(&attachment_path).unwrap();
    fs::create_dir(&attachment_path).unwrap();
    fs::write(attachment_path.join("image.png"), b"partial copy").unwrap();
    recover_prepared_history_files(&mut connection, &root).unwrap();
    assert!(!attachment_path.exists());
    assert!(!root.join("pending-history-files/incomplete").exists());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn replacement_rejects_whitespace_alias_of_existing_message_identity() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    append(&mut connection, "s", "u", None);
    append(&mut connection, "s", "a", Some("u"));
    let source = get(&connection, "s");
    let result = replace_chat_tail(
        &mut connection,
        &ChatReplaceTailInput {
            session_id: "s".into(),
            from_message_id: "u".into(),
            expected_history_revision: 0,
            expected_message_ids: ids(&source),
            replacement: Some(message("s", " u ", None)),
        },
    );
    assert!(result.err().unwrap().contains("new message identity"));
    let after = get(&connection, "s");
    assert_eq!(ids(&after), ids(&source));
    assert_eq!(after.history_revision, 0);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn stale_title_revision_is_rejected_even_when_updated_timestamp_matches() {
    let (root, mut connection) = database();
    create(&mut connection, "s", false);
    append(&mut connection, "s", "u", None);
    let source = get(&connection, "s");
    replace_chat_tail(
        &mut connection,
        &ChatReplaceTailInput {
            session_id: "s".into(),
            from_message_id: "u".into(),
            expected_history_revision: 0,
            expected_message_ids: ids(&source),
            replacement: Some(message("s", "edited", None)),
        },
    )
    .unwrap();
    let mut input = ChatUpdateSessionTitleInput {
        expected_history_revision: Some(0),
        session_id: "s".into(),
        title: "stale generated title".into(),
        title_source: "ai-generated".into(),
        updated_at: None,
        title_generated_at: None,
        title_generation_model_id: None,
        title_generation_error_code: None,
        expected_title_sources: None,
        expected_updated_at: Some(source.updated_at),
    };
    let rejected = super::super::sessions::update_chat_session_title(&connection, &input).unwrap();
    assert!(!rejected.applied);
    assert_eq!(rejected.session.unwrap().title, "Conversation");
    input.expected_history_revision = Some(1);
    input.title = "current generated title".into();
    let applied = super::super::sessions::update_chat_session_title(&connection, &input).unwrap();
    assert!(applied.applied);
    assert_eq!(applied.session.unwrap().title, "current generated title");
    fs::remove_dir_all(root).unwrap();
}
