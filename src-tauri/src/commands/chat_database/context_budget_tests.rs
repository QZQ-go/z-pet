use super::tests::{chat_create_session_input, create_test_root};
use super::*;
use rusqlite::{params, Connection};
use std::fs;

fn message_input(
    id: Option<&str>,
    parent_id: Option<&str>,
    budget: Option<&str>,
) -> ChatAppendMessageInput {
    ChatAppendMessageInput {
        expected_history_revision: Some(0),
        id: id.map(ToOwned::to_owned),
        session_id: "session-1".into(),
        parent_id: parent_id.map(ToOwned::to_owned),
        role: "user".into(),
        content: "budget fixture".into(),
        include_in_ai_history: Some(true),
        created_at: Some("2026-10-11T00:00:00.000Z".into()),
        metadata: budget.map(|budget| ChatMessageMetadata {
            context_budget: Some(budget.into()),
            ..Default::default()
        }),
        attachments: None,
    }
}

fn create_database() -> (std::path::PathBuf, Connection) {
    let root = create_test_root();
    initialize_chat_database_at_path(&root.join("chat.sqlite")).unwrap();
    let mut connection = Connection::open(root.join("chat.sqlite")).unwrap();
    create_chat_session(
        &mut connection,
        &chat_create_session_input(
            Some("session-1"),
            Some("budget fixture"),
            Some("suite-1"),
            "2026-10-11T00:00:00.000Z",
        ),
    )
    .unwrap();
    (root, connection)
}

fn budget(message: &ChatMessage) -> Option<&str> {
    message
        .metadata
        .as_ref()
        .and_then(|metadata| metadata.context_budget.as_deref())
}

#[test]
fn recovery_placeholder_and_terminal_history_membership_survive_reopen() {
    let (root, mut connection) = create_database();
    let mut input = message_input(Some("user"), None, None);
    append_chat_message(&mut connection, &input).unwrap();
    input.id = Some("reply".into());
    input.parent_id = Some("user".into());
    input.role = "assistant".into();
    input.content = String::new();
    input.include_in_ai_history = Some(false);
    input.metadata = Some(ChatMessageMetadata {
        status: Some("streaming".into()),
        ..Default::default()
    });
    append_chat_message(&mut connection, &input).unwrap();
    for (status, content, include) in [
        ("failed", "", false),
        ("interrupted", "partial reply", false),
        ("completed", "full reply", true),
    ] {
        update_chat_message_content(
            &mut connection,
            &ChatUpdateMessageContentInput {
                expected_history_revision: Some(0),
                session_id: "session-1".into(),
                message_id: "reply".into(),
                content: content.into(),
                updated_at: None,
                include_in_ai_history: Some(include),
                metadata: Some(ChatMessageMetadata {
                    status: Some(status.into()),
                    ..Default::default()
                }),
            },
        )
        .unwrap();
        let reopened = Connection::open(root.join("chat.sqlite")).unwrap();
        let reply = messages::get_chat_message(&reopened, "reply")
            .unwrap()
            .unwrap();
        assert_eq!(reply.content, content);
        assert_eq!(reply.include_in_ai_history, include);
        assert_eq!(reply.metadata.unwrap().status.as_deref(), Some(status));
    }
    input.id = Some("invalid-empty".into());
    input.parent_id = Some("reply".into());
    input.metadata = Some(ChatMessageMetadata {
        status: Some("completed".into()),
        ..Default::default()
    });
    assert!(append_chat_message(&mut connection, &input).is_err());
    input.role = "user".into();
    input.metadata = Some(ChatMessageMetadata {
        status: Some("streaming".into()),
        ..Default::default()
    });
    assert!(append_chat_message(&mut connection, &input).is_err());
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn v8_to_v9_preserves_existing_history_attachments_and_active_session() {
    let root = create_test_root();
    let database_path = root.join("chat.sqlite");
    let connection = Connection::open(&database_path).unwrap();
    for migration in &CHAT_DATABASE_MIGRATIONS[..8] {
        connection.execute_batch(migration).unwrap();
    }
    write_chat_database_schema_version(&connection, 8).unwrap();
    connection
        .execute_batch(
            "DELETE FROM chat_meta WHERE key = 'chat_history_v8_cleanup_pending';
             INSERT INTO chat_sessions (id, title, title_source, suite_id, created_at, updated_at,
               current_message_id, linear_history, history_revision)
             VALUES ('session-v8', 'retained history', 'user-renamed', 'suite-v8', 'now', 'now',
               'message-v8', 1, 3);
             INSERT INTO chat_messages (id, session_id, role, content, include_in_ai_history,
               created_at, sequence, provider_id, work_request_id)
             VALUES ('message-v8', 'session-v8', 'user', 'retained message', 1, 'now', 0,
               'openai', 'request-v8');
             INSERT INTO chat_attachments (id, session_id, message_id, kind, media_type,
               display_name, size_bytes, storage_ref, created_at)
             VALUES ('attachment-v8', 'session-v8', 'message-v8', 'image', 'image/png',
               'image.png', 13, 'chat/attachments/session-v8/image.png', 'now');
             INSERT INTO chat_action_events (id, session_id, message_id, event_kind, created_at)
             VALUES ('event-v8', 'session-v8', 'message-v8', 'pet-emotion-suggested', 'now');
             INSERT INTO chat_meta (key, value, updated_at)
             VALUES ('active_session_id', 'session-v8', 'now');",
        )
        .unwrap();
    let attachment_path = root.join("attachments/session-v8/image.png");
    fs::create_dir_all(attachment_path.parent().unwrap()).unwrap();
    fs::write(&attachment_path, b"image fixture").unwrap();
    let has_budget_column: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('chat_messages') WHERE name = 'context_budget')",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert!(!has_budget_column);
    drop(connection);

    let status = initialize_chat_database_at_path(&database_path).unwrap();
    assert_eq!(status.schema_version, CHAT_DATABASE_SCHEMA_VERSION);
    let connection = Connection::open(&database_path).unwrap();
    let session = get_chat_session(&connection, "session-v8")
        .unwrap()
        .unwrap();
    assert_eq!(session.title, "retained history");
    assert_eq!(session.history_revision, 3);
    assert_eq!(session.current_message_id.as_deref(), Some("message-v8"));
    assert_eq!(session.messages.len(), 1);
    assert_eq!(session.messages[0].content, "retained message");
    assert_eq!(session.messages[0].sequence, Some(0));
    assert_eq!(budget(&session.messages[0]), None);
    assert_eq!(
        session.messages[0]
            .metadata
            .as_ref()
            .unwrap()
            .work_request_id
            .as_deref(),
        Some("request-v8")
    );
    assert_eq!(session.messages[0].attachments.len(), 1);
    assert_eq!(fs::read(&attachment_path).unwrap(), b"image fixture");
    assert_eq!(
        schema::get_chat_meta(&connection, "active_session_id")
            .unwrap()
            .as_deref(),
        Some("session-v8")
    );
    assert_eq!(
        connection
            .query_row("SELECT COUNT(*) FROM chat_action_events", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
    let stored_budget: Option<String> = connection
        .query_row(
            "SELECT context_budget FROM chat_messages WHERE id = 'message-v8'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(stored_budget, None);
    drop(connection);
    initialize_chat_database_at_path(&database_path).unwrap();
    assert_eq!(fs::read(&attachment_path).unwrap(), b"image fixture");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn v9_to_v10_adds_terminal_metadata_without_losing_history() {
    let root = create_test_root();
    let database_path = root.join("chat.sqlite");
    let connection = Connection::open(&database_path).unwrap();
    for migration in &CHAT_DATABASE_MIGRATIONS[..9] {
        connection.execute_batch(migration).unwrap();
    }
    write_chat_database_schema_version(&connection, 9).unwrap();
    connection
        .execute_batch(
            "INSERT INTO chat_sessions (id, title, title_source, suite_id, created_at, updated_at,
               current_message_id, linear_history, history_revision)
             VALUES ('session-v9', 'v9 history', 'user-renamed', 'suite-v9', 'now', 'now',
               'message-v9', 1, 0);
             INSERT INTO chat_messages (id, session_id, role, content, include_in_ai_history,
               created_at, sequence, context_budget)
             VALUES ('message-v9', 'session-v9', 'assistant', 'retained v9 reply', 1, 'now', 0, 'trimmed');",
        )
        .unwrap();
    drop(connection);

    let status = initialize_chat_database_at_path(&database_path).unwrap();
    assert_eq!(status.schema_version, CHAT_DATABASE_SCHEMA_VERSION);
    let connection = Connection::open(&database_path).unwrap();
    let session = get_chat_session(&connection, "session-v9")
        .unwrap()
        .unwrap();
    assert_eq!(session.messages[0].content, "retained v9 reply");
    assert_eq!(budget(&session.messages[0]), Some("trimmed"));
    let columns: Vec<String> = connection
        .prepare("SELECT name FROM pragma_table_info('chat_messages') WHERE name IN ('status', 'interruption_reason') ORDER BY name")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(columns, vec!["interruption_reason", "status"]);
    // Windows 不允许删除仍被 SQLite 连接打开的文件；先关闭连接再清理。
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn context_budget_survives_append_upsert_update_search_and_reopen() {
    let (root, mut connection) = create_database();
    let full = append_chat_message(
        &mut connection,
        &message_input(Some("message-1"), None, Some("full")),
    )
    .unwrap();
    assert_eq!(budget(&full), Some("full"));
    let mut updated_input = message_input(Some("message-1"), None, Some("summarized"));
    updated_input.content = "updated budget fixture".into();
    let summarized = append_chat_message(&mut connection, &updated_input).unwrap();
    assert_eq!(budget(&summarized), Some("summarized"));
    let trimmed = update_chat_message_content(
        &mut connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: Some(0),
            session_id: "session-1".into(),
            message_id: "message-1".into(),
            content: "trimmed budget fixture".into(),
            include_in_ai_history: None,
            updated_at: None,
            metadata: Some(ChatMessageMetadata {
                context_budget: Some("trimmed".into()),
                ..Default::default()
            }),
        },
    )
    .unwrap()
    .unwrap();
    assert_eq!(budget(&trimmed), Some("trimmed"));
    let unchanged = update_chat_message_content(
        &mut connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: Some(0),
            session_id: "session-1".into(),
            message_id: "message-1".into(),
            content: "streamed budget fixture".into(),
            include_in_ai_history: None,
            updated_at: None,
            metadata: None,
        },
    )
    .unwrap()
    .unwrap();
    assert_eq!(budget(&unchanged), Some("trimmed"));
    let generated = append_chat_message(
        &mut connection,
        &message_input(None, Some("message-1"), Some("summarized")),
    )
    .unwrap();
    assert_eq!(budget(&generated), Some("summarized"));
    drop(connection);

    let connection = Connection::open(root.join("chat.sqlite")).unwrap();
    let session = get_chat_session(&connection, "session-1").unwrap().unwrap();
    assert_eq!(budget(&session.messages[0]), Some("trimmed"));
    assert_eq!(budget(&session.messages[1]), Some("summarized"));
    let results = search_chat_messages(
        &connection,
        &ChatSearchMessagesInput {
            query: "budget fixture".into(),
            limit: None,
            offset: None,
            include_archived: None,
            suite_id: None,
        },
    )
    .unwrap();
    assert_eq!(results.len(), 2);
    let searched = results
        .iter()
        .find(|result| result.message.id == "message-1")
        .unwrap();
    assert_eq!(budget(&searched.message), Some("trimmed"));
    let serialized = serde_json::to_value(searched.message.metadata.as_ref().unwrap()).unwrap();
    assert_eq!(serialized["contextBudget"], "trimmed");
    assert!(serialized.get("context_budget").is_none());
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn context_budget_filters_invalid_values_on_write_update_and_read() {
    let (root, mut connection) = create_database();
    let mut parent: Option<String> = None;
    for (index, invalid) in ["", "unknown", "FULL", " trimmed ", "prompt contents"]
        .iter()
        .enumerate()
    {
        let id = format!("invalid-{index}");
        let message = append_chat_message(
            &mut connection,
            &message_input(Some(&id), parent.as_deref(), Some(invalid)),
        )
        .unwrap();
        assert!(message.metadata.is_none());
        let stored: Option<String> = connection
            .query_row(
                "SELECT context_budget FROM chat_messages WHERE id = ?1",
                [&id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(stored, None);
        parent = Some(id);
    }
    let updated = update_chat_message_content(
        &mut connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: Some(0),
            session_id: "session-1".into(),
            message_id: "invalid-0".into(),
            content: "invalid budget fixture".into(),
            include_in_ai_history: None,
            updated_at: None,
            metadata: Some(ChatMessageMetadata {
                context_budget: Some("payload".into()),
                provider_id: Some("openai".into()),
                ..Default::default()
            }),
        },
    )
    .unwrap()
    .unwrap();
    assert_eq!(budget(&updated), None);
    assert_eq!(
        updated.metadata.unwrap().provider_id.as_deref(),
        Some("openai")
    );
    connection
        .execute(
            "UPDATE chat_messages SET context_budget = ?2 WHERE id = ?1",
            params!["invalid-0", "payload"],
        )
        .unwrap();
    let reopened = Connection::open(root.join("chat.sqlite")).unwrap();
    let stored = messages::get_chat_message(&reopened, "invalid-0")
        .unwrap()
        .unwrap();
    assert_eq!(budget(&stored), None);
    let session = get_chat_session(&reopened, "session-1").unwrap().unwrap();
    assert_eq!(budget(&session.messages[0]), None);
    let results = search_chat_messages(
        &reopened,
        &ChatSearchMessagesInput {
            query: "budget fixture".into(),
            limit: None,
            offset: None,
            include_archived: None,
            suite_id: None,
        },
    )
    .unwrap();
    assert!(results
        .iter()
        .all(|result| budget(&result.message).is_none()));
    drop(reopened);
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn forked_session_keeps_context_budget_with_independent_message_ids() {
    let (root, mut connection) = create_database();
    let mut parent: Option<String> = None;
    for (index, value) in ["full", "summarized", "trimmed"].iter().enumerate() {
        let id = format!("message-{index}");
        append_chat_message(
            &mut connection,
            &message_input(Some(&id), parent.as_deref(), Some(value)),
        )
        .unwrap();
        parent = Some(id);
    }
    let source = get_chat_session(&connection, "session-1").unwrap().unwrap();
    let forked = fork_chat_session(
        &mut connection,
        &root,
        &ChatForkSessionInput {
            session_id: source.id.clone(),
            message_id: "message-2".into(),
            expected_history_revision: source.history_revision,
            expected_message_ids: source
                .messages
                .iter()
                .map(|message| message.id.clone())
                .collect(),
            title: None,
        },
    )
    .unwrap();
    assert_eq!(
        forked.messages.iter().map(budget).collect::<Vec<_>>(),
        vec![Some("full"), Some("summarized"), Some("trimmed")]
    );
    for (copy, original) in forked.messages.iter().zip(&source.messages) {
        assert_ne!(copy.id, original.id);
        assert_eq!(copy.origin.as_ref().unwrap().message_id, original.id);
    }
    drop(connection);
    let reopened = Connection::open(root.join("chat.sqlite")).unwrap();
    let recovered = get_chat_session(&reopened, &forked.id).unwrap().unwrap();
    assert_eq!(
        recovered.messages.iter().map(budget).collect::<Vec<_>>(),
        vec![Some("full"), Some("summarized"), Some("trimmed")]
    );
    drop(reopened);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn terminal_status_and_interruption_reason_survive_update_and_reopen() {
    let (root, mut connection) = create_database();
    let mut input = message_input(Some("assistant-terminal"), None, None);
    input.role = "assistant".into();
    input.content = "partial reply".into();
    input.metadata = Some(ChatMessageMetadata {
        status: Some("cancelled".into()),
        interruption_reason: Some("session-switch".into()),
        ..Default::default()
    });
    append_chat_message(&mut connection, &input).unwrap();

    let reopened = Connection::open(root.join("chat.sqlite")).unwrap();
    let cancelled = messages::get_chat_message(&reopened, "assistant-terminal")
        .unwrap()
        .unwrap();
    assert_eq!(
        cancelled.metadata.as_ref().unwrap().status.as_deref(),
        Some("cancelled")
    );
    assert_eq!(
        cancelled
            .metadata
            .as_ref()
            .unwrap()
            .interruption_reason
            .as_deref(),
        Some("session-switch")
    );

    let updated = update_chat_message_content(
        &mut connection,
        &ChatUpdateMessageContentInput {
            expected_history_revision: Some(0),
            session_id: "session-1".into(),
            message_id: "assistant-terminal".into(),
            content: "stopped reply".into(),
            include_in_ai_history: Some(false),
            updated_at: None,
            metadata: Some(ChatMessageMetadata {
                status: Some("interrupted".into()),
                interruption_reason: Some("disposed".into()),
                ..Default::default()
            }),
        },
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        updated.metadata.as_ref().unwrap().status.as_deref(),
        Some("interrupted")
    );
    assert_eq!(
        updated
            .metadata
            .as_ref()
            .unwrap()
            .interruption_reason
            .as_deref(),
        Some("disposed")
    );
    // Windows 不允许删除仍被 SQLite 连接打开的文件；先关闭全部连接再清理。
    drop(reopened);
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}
