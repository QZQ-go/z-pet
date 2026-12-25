use super::*;
use rusqlite::Connection;
use tests::chat_create_session_input;

pub(crate) fn seed_v10(path: &std::path::Path) {
    let db = Connection::open(&path).unwrap();
    for migration in &CHAT_DATABASE_MIGRATIONS[..10] {
        db.execute_batch(migration).unwrap();
    }
    write_chat_database_schema_version(&db, 10).unwrap();
    db.execute_batch(
        "INSERT INTO chat_sessions (id, title, suite_id, created_at, updated_at, current_message_id, linear_history, selected_configuration_id, selected_model_id)
         VALUES ('a', 'old quick', 'cat', 'now', 'now', 'u', 1, 'account-a', 'model'),
                ('b', 'old chat', 'dog', 'now', 'now', NULL, 1, 'account-b', 'model'),
                ('legacy', 'shared', NULL, 'now', 'now', NULL, 0, NULL, NULL);
         INSERT INTO chat_messages (id, session_id, role, content, include_in_ai_history, created_at, sequence)
         VALUES ('u', 'a', 'user', 'previous question', 1, 'now', 0);
         INSERT INTO chat_attachments (id, session_id, message_id, kind, media_type, display_name, size_bytes, storage_ref, created_at)
         VALUES ('img', 'a', 'u', 'image', 'image/png', 'old.png', 3, 'chat/attachments/a/old.png', 'now');
         INSERT INTO chat_meta VALUES ('active_session_id', 'a', 'now');
         DELETE FROM chat_meta WHERE key='chat_history_v8_cleanup_pending';",
    ).unwrap();
}

#[test]
fn v10_reopens_as_work_without_splitting_history_or_reassigning_legacy_records() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("chat.sqlite");
    seed_v10(&path);
    initialize_chat_database_at_path(&path).unwrap();
    initialize_chat_database_at_path(&path).unwrap();
    let mut db = Connection::open(path).unwrap();
    let first = get_chat_session(&db, "a").unwrap().unwrap();
    assert!(first.companion_day.is_none());
    assert_eq!(first.model_selection.unwrap().configuration_id, "account-a");
    assert_eq!(first.messages[0].content, "previous question");
    assert_eq!(
        first.messages[0].attachments[0].storage_ref,
        "chat/attachments/a/old.png"
    );
    assert_eq!(
        get_active_work_session(&db, Some("cat"))
            .unwrap()
            .as_deref(),
        Some("a")
    );
    assert!(get_active_work_session(&db, Some("dog")).unwrap().is_none());
    set_chat_active_session(&mut db, Some("b"), Some("dog")).unwrap();
    assert!(set_chat_active_session(&mut db, Some("a"), Some("dog")).is_err());
    assert_eq!(
        get_active_work_session(&db, Some("cat"))
            .unwrap()
            .as_deref(),
        Some("a")
    );
    let rows = list_chat_sessions(
        &db,
        &ChatListSessionsInput {
            suite_id: Some("cat".into()),
            kind: Some(ChatKind::Work),
            limit: None,
            offset: None,
            include_archived: None,
        },
    )
    .unwrap();
    assert_eq!(rows.len(), 2);
    assert!(rows
        .iter()
        .any(|row| row.id == "legacy" && row.suite_id.is_none() && !row.linear_history));
    delete_chat_session(&mut db, "a").unwrap();
    assert!(get_chat_meta(&db, "work_session_id:cat").unwrap().is_none());
    assert_eq!(
        get_active_work_session(&db, Some("dog"))
            .unwrap()
            .as_deref(),
        Some("b")
    );
}

/// A chat database as ZP-2026-0224 left it: one companion row per suite per day.
pub(crate) fn seed_v11(path: &std::path::Path) {
    let db = Connection::open(&path).unwrap();
    for migration in &CHAT_DATABASE_MIGRATIONS[..11] {
        db.execute_batch(migration).unwrap();
    }
    write_chat_database_schema_version(&db, 11).unwrap();
    db.execute_batch(
        "INSERT INTO chat_sessions (id, title, suite_id, created_at, updated_at, current_message_id, linear_history,
                                    selected_configuration_id, selected_model_id, companion_day)
         VALUES ('main-1224', '2026-12-24', 'pet', '2026-12-24T01:00:00.000Z', '2026-12-24T02:00:00.000Z', 'u1', 1, 'account-a', 'model', '2026-12-24'),
                ('main-1225', '2026-12-25', 'pet', '2026-12-25T01:00:00.000Z', '2026-12-25T02:00:00.000Z', 'u2', 1, 'account-a', 'model', '2026-12-25'),
                ('cat-main', '2026-12-25', 'cat', '2026-12-25T01:00:00.000Z', '2026-12-25T02:00:00.000Z', 'u3', 1, 'account-b', 'model', '2026-12-25'),
                ('work', 'work', 'pet', '2026-12-25T01:00:00.000Z', '2026-12-25T02:00:00.000Z', NULL, 1, 'account-a', 'model', NULL);
         INSERT INTO chat_messages (id, session_id, role, content, include_in_ai_history, created_at, sequence)
         VALUES ('u1', 'main-1224', 'user', 'earlier day', 1, '2026-12-24T01:00:00.000Z', 0),
                ('u2', 'main-1225', 'user', 'latest day', 1, '2026-12-25T01:00:00.000Z', 0),
                ('u3', 'cat-main', 'user', 'cat', 1, '2026-12-25T01:00:00.000Z', 0),
                ('u4', 'work', 'user', 'work', 1, '2026-12-25T01:00:00.000Z', 0);",
    )
    .unwrap();
}

#[test]
fn v11_per_day_companions_become_one_main_chat_per_suite_and_earlier_days_stay_as_conversations() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("chat.sqlite");
    seed_v11(&path);
    initialize_chat_database_at_path(&path).unwrap();
    initialize_chat_database_at_path(&path).unwrap();
    let db = Connection::open(&path).unwrap();
    let row = |id: &str| -> (Option<String>, String) {
        db.query_row(
            "SELECT companion_day, title FROM chat_sessions WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap()
    };
    // The newest day continues as the main chat; earlier days keep their
    // records as ordinary conversations named after their day.
    assert_eq!(row("main-1224"), (None, "2026-12-24 的聊天".into()));
    assert_eq!(row("main-1225"), (Some("2026-12-25".into()), "主聊天".into()));
    assert_eq!(row("cat-main"), (Some("2026-12-25".into()), "主聊天".into()));
    assert_eq!(row("work"), (None, "work".into()));
    let bind = "INSERT INTO chat_sessions (id, title, suite_id, created_at, updated_at, linear_history, companion_day)
                VALUES ('second', '主聊天', ?1, 'now', 'now', 1, '2026-12-26')";
    assert!(db.execute(bind, ["pet"]).is_err());
    assert!(db.execute(bind, ["cat"]).is_err());
    db.execute(bind, ["dog"]).unwrap();
    let earlier = get_chat_session(&db, "main-1224").unwrap().unwrap();
    assert!(earlier.companion_day.is_none());
    assert_eq!(earlier.messages[0].content, "earlier day");
    assert_eq!(
        get_chat_session(&db, "main-1225").unwrap().unwrap().messages[0].content,
        "latest day"
    );
    let list = |kind: Option<ChatKind>| {
        list_chat_sessions(
            &db,
            &ChatListSessionsInput {
                suite_id: Some("pet".into()),
                kind,
                limit: None,
                offset: None,
                include_archived: None,
            },
        )
        .unwrap()
    };
    assert_eq!(
        list(None)
            .into_iter()
            .map(|row| row.id)
            .collect::<Vec<_>>(),
        ["main-1225", "work", "main-1224"]
    );
    let main = list(Some(ChatKind::Companion));
    assert_eq!(main.len(), 1);
    assert_eq!(main[0].id, "main-1225");
    assert_eq!(main[0].title, "主聊天");
    assert_eq!(main[0].companion_day.as_deref(), Some("2026-12-25"));
    assert_eq!(main[0].message_count, 1);
    assert_eq!(
        list(Some(ChatKind::Work))
            .into_iter()
            .map(|row| row.id)
            .collect::<Vec<_>>(),
        ["work", "main-1224"]
    );
    assert_eq!(
        db.query_row(
            "SELECT value FROM chat_meta WHERE key = 'schema_version'",
            [],
            |row| row.get::<_, String>(0)
        )
        .unwrap(),
        "12"
    );
}

#[test]
fn one_main_chat_per_suite_lists_once_and_keeps_bounded_message_and_attachment_pages() {
    let mut db = Connection::open_in_memory().unwrap();
    run_chat_database_migrations(&mut db).unwrap();
    db.execute_batch(
        "INSERT INTO chat_sessions (id,title,suite_id,created_at,updated_at,linear_history,companion_day)
         VALUES ('main', '主聊天', 'pet', '2026-12-31', 'same', 1, '2026-01-01');
         INSERT INTO chat_messages(id,session_id,role,content,include_in_ai_history,created_at,sequence)
         VALUES ('m0', 'main', 'user', 'daily', 1, 'same', 0);
         WITH RECURSIVE numbers(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM numbers WHERE n < 200)
         INSERT INTO chat_messages(id,session_id,role,content,include_in_ai_history,created_at,sequence)
         SELECT 'm'||n, 'main', 'user', CASE WHEN n=17 THEN 'deep needle' ELSE 'more' END, 1, 'same', n FROM numbers;
         INSERT INTO chat_attachments (id, session_id, message_id, kind, media_type, display_name, size_bytes, storage_ref, created_at)
         SELECT 'image-'||id, session_id, id, 'image', 'image/png', 'test.png', 3, 'file', 'same' FROM chat_messages;",
    )
    .unwrap();
    let bind = "INSERT INTO chat_sessions (id,title,suite_id,created_at,updated_at,linear_history,companion_day)
                VALUES (?1, '主聊天', ?2, 'now', 'now', 1, ?3)";
    // A suite binds one main chat however many days it spans; another suite binds its own.
    assert!(db.execute(bind, ["again", "pet", "2026-01-02"]).is_err());
    db.execute(bind, ["other", "cat", "2026-01-02"]).unwrap();
    let list = |kind: ChatKind| {
        list_chat_sessions(
            &db,
            &ChatListSessionsInput {
                suite_id: Some("pet".into()),
                kind: Some(kind),
                limit: None,
                offset: None,
                include_archived: None,
            },
        )
        .unwrap()
    };
    let main = list(ChatKind::Companion);
    assert_eq!(main.len(), 1);
    assert_eq!(main[0].id, "main");
    assert_eq!(main[0].title, "主聊天");
    assert_eq!(main[0].companion_day.as_deref(), Some("2026-01-01"));
    assert_eq!(main[0].message_count, 201);
    assert!(list(ChatKind::Work).is_empty());
    let mut before = None;
    let mut sequences = Vec::new();
    loop {
        let page = get_chat_session_page(&db, "main", Some(48), before)
            .unwrap()
            .unwrap();
        if page.messages.is_empty() {
            break;
        }
        if before.is_none() {
            assert_eq!(page.messages.len(), 48);
            assert_eq!(page.messages[0].sequence, Some(153));
            db.execute(
                "INSERT INTO chat_messages(id,session_id,role,content,include_in_ai_history,created_at,sequence)
                 VALUES('new','main','assistant','later',1,'same',201)",
                [],
            )
            .unwrap();
        }
        assert!(page.messages.iter().all(|m| m.attachments.len() == 1));
        before = page.messages[0].sequence;
        sequences.extend(page.messages.iter().rev().map(|m| m.sequence.unwrap()));
    }
    assert_eq!(sequences, (0..=200).rev().collect::<Vec<_>>());
    let mut search = ChatSearchMessagesInput {
        suite_id: Some("pet".into()),
        kind: Some(ChatKind::Companion),
        query: "needle".into(),
        limit: None,
        offset: None,
        include_archived: None,
    };
    let hits = search_chat_messages(&db, &search).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].companion_day.as_deref(), Some("2026-01-01"));
    assert_eq!(hits[0].message.sequence, Some(17));
    search.kind = Some(ChatKind::Work);
    assert!(search_chat_messages(&db, &search).unwrap().is_empty());
}

#[test]
fn ordinary_work_commands_cannot_rebind_or_mutate_the_main_chat() {
    let mut db = Connection::open_in_memory().unwrap();
    run_chat_database_migrations(&mut db).unwrap();
    let insert = "INSERT INTO chat_sessions (id,title,suite_id,created_at,updated_at,linear_history,companion_day)
                  VALUES (?1,'day',?2,'now','now',1,'2026-12-24')";
    db.execute(insert, ["original", "pet"]).unwrap();
    db.execute(insert, ["second", "other"]).unwrap();
    assert!(db.execute(insert, ["duplicate", "pet"]).is_err());
    assert!(set_chat_active_session(&mut db, Some("original"), None).is_err());
    for id in ["original", "companion-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"] {
        assert!(create_chat_session(
            &mut db,
            &chat_create_session_input(Some(id), Some("work"), Some("pet"), "now")
        )
        .is_err());
    }
    assert!(rename_chat_session(
        &db,
        &ChatRenameSessionInput {
            session_id: "original".into(),
            title: "changed".into(),
            updated_at: None
        }
    )
    .is_err());
    assert!(set_chat_session_model(
        &db,
        &ChatSetSessionModelInput {
            session_id: "original".into(),
            updated_at: None,
            model_selection: ChatModelSelection {
                configuration_id: "a".into(),
                model_id: "m".into()
            }
        }
    )
    .is_err());
    let session = get_chat_session(&db, "original").unwrap().unwrap();
    assert_eq!(session.title, "day");
    assert!(session.model_selection.is_none());
    delete_chat_session(&mut db, "original").unwrap();
    db.execute(insert, ["new", "pet"]).unwrap();
}
