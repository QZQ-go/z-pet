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
            before_day: None,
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

#[test]
fn year_of_companion_days_uses_stable_cursors_and_bounded_message_and_attachment_pages() {
    let mut db = Connection::open_in_memory().unwrap();
    run_chat_database_migrations(&mut db).unwrap();
    db.execute_batch(
        "WITH RECURSIVE dates(day) AS (
          VALUES ('2026-01-01') UNION ALL SELECT date(day,'+1 day') FROM dates WHERE day < '2026-12-31'
         )
         INSERT INTO chat_sessions (id,title,suite_id,created_at,updated_at,linear_history,companion_day)
         SELECT day, day, 'pet', day, 'same', 1, day FROM dates;
         INSERT INTO chat_messages(id,session_id,role,content,include_in_ai_history,created_at,sequence)
         SELECT id, id, 'user', 'daily', 1, created_at, 0 FROM chat_sessions;
         WITH RECURSIVE numbers(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM numbers WHERE n < 200)
         INSERT INTO chat_messages(id,session_id,role,content,include_in_ai_history,created_at,sequence)
         SELECT 'm'||n, '2026-12-31', 'user', CASE WHEN n=17 THEN 'deep needle' ELSE 'more' END, 1, 'same', n FROM numbers;
         INSERT INTO chat_attachments (id, session_id, message_id, kind, media_type, display_name, size_bytes, storage_ref, created_at)
         SELECT 'image-'||id, session_id, id, 'image', 'image/png', 'test.png', 3, 'file', 'same' FROM chat_messages;",
    ).unwrap();
    let mut input = ChatListSessionsInput {
        suite_id: Some("pet".into()),
        kind: Some(ChatKind::Companion),
        before_day: None,
        limit: Some(30),
        offset: None,
        include_archived: None,
    };
    let mut days = vec![];
    loop {
        let page = list_chat_sessions(&db, &input).unwrap();
        if page.is_empty() {
            break;
        }
        if days.is_empty() {
            assert_eq!(page.len(), 30);
            assert_eq!(page[0].message_count, 201);
            db.execute(
                "UPDATE chat_sessions SET updated_at='zzz' WHERE id='2026-11-01'",
                [],
            )
            .unwrap();
        }
        input.before_day = page.last().unwrap().companion_day.clone();
        days.extend(page.into_iter().map(|row| row.companion_day.unwrap()));
    }
    assert_eq!(days.len(), 365);
    assert!(days.windows(2).all(|pair| pair[0] > pair[1]));
    let day = "2026-12-31";
    let mut before = None;
    let mut sequences = Vec::new();
    loop {
        let page = get_chat_session_page(&db, day, Some(48), before)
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
                 VALUES('new',?1,'assistant','later',1,'same',201)", [day],
            ).unwrap();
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
    assert_eq!(hits[0].companion_day.as_deref(), Some(day));
    assert_eq!(hits[0].message.sequence, Some(17));
    search.kind = Some(ChatKind::Work);
    assert!(search_chat_messages(&db, &search).unwrap().is_empty());
}

#[test]
fn ordinary_work_commands_cannot_rebind_or_mutate_a_companion_day() {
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
