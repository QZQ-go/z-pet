use super::super::{
    connection::initialize_chat_database_at_path,
    schema::{
        get_chat_meta, run_chat_database_migrations, write_chat_database_schema_version,
        CHAT_DATABASE_MIGRATIONS,
    },
    sessions::{create_chat_session, get_chat_session},
    tests::{chat_create_session_input, create_test_root},
};
use super::*;

fn seed_v7(connection: &Connection) {
    for migration in &CHAT_DATABASE_MIGRATIONS[..7] {
        connection.execute_batch(migration).unwrap();
    }
    write_chat_database_schema_version(connection, 7).unwrap();
    connection.execute_batch("INSERT INTO chat_sessions (id,title,created_at,updated_at,linear_history) VALUES ('old','old history','now','now',1);
        INSERT INTO chat_messages (id,session_id,role,content,include_in_ai_history,created_at) VALUES ('message','old','user','old text',1,'now');
        INSERT INTO chat_attachments (id,session_id,message_id,kind,media_type,display_name,size_bytes,storage_ref,created_at) VALUES ('image','old','message','image','image/png','image.png',1,'chat/attachments/old/image.png','now');
        INSERT INTO chat_action_events (id,session_id,message_id,event_kind,created_at) VALUES ('event','old','message','pet-action','now');
        INSERT INTO chat_meta (key,value,updated_at) VALUES ('active_session_id','old','now');").unwrap();
}

#[test]
fn v8_reset_deletes_old_history_and_only_chat_files_once() {
    let base = create_test_root();
    let root = base.join("chat");
    fs::create_dir(&root).unwrap();
    let database_path = root.join("chat.sqlite");
    let connection = Connection::open(&database_path).unwrap();
    seed_v7(&connection);
    for directory in [
        "attachments/old",
        "history-backups/legacy",
        "pending-history-files",
    ] {
        fs::create_dir_all(root.join(directory)).unwrap();
        fs::write(root.join(directory).join("old-file"), b"old history bytes").unwrap();
    }
    fs::create_dir(base.join("assistant")).unwrap();
    fs::write(base.join("assistant/state.json"), b"independent tool audit").unwrap();
    fs::write(root.join("unrelated.txt"), b"not owned by history cleanup").unwrap();
    drop(connection);
    initialize_chat_database_at_path(&database_path).unwrap();
    let mut connection = Connection::open(&database_path).unwrap();
    for table in [
        "chat_sessions",
        "chat_messages",
        "chat_attachments",
        "chat_action_events",
    ] {
        assert_eq!(
            connection
                .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    assert_eq!(
        get_chat_meta(&connection, "active_session_id").unwrap(),
        None
    );
    assert_eq!(
        get_chat_meta(&connection, "chat_history_v1_imported_at")
            .unwrap()
            .as_deref(),
        Some("disabled-by-linear-history-reset-v8")
    );
    assert_eq!(get_chat_meta(&connection, CLEANUP_PENDING).unwrap(), None);
    for directory in ["attachments", "history-backups", "pending-history-files"] {
        assert!(!root.join(directory).exists());
    }
    assert_eq!(
        fs::read(base.join("assistant/state.json")).unwrap(),
        b"independent tool audit"
    );
    assert!(root.join("unrelated.txt").is_file());
    create_chat_session(
        &mut connection,
        &chat_create_session_input(Some("new"), Some("new history"), None, "now"),
    )
    .unwrap();
    fs::create_dir_all(root.join("attachments/new")).unwrap();
    fs::write(root.join("attachments/new/image.png"), b"new image").unwrap();
    drop(connection);
    initialize_chat_database_at_path(&database_path).unwrap();
    let connection = Connection::open(database_path).unwrap();
    assert!(get_chat_session(&connection, "new").unwrap().is_some());
    assert!(root.join("attachments/new/image.png").is_file());
    drop(connection);
    fs::remove_dir_all(base).unwrap();
}

#[test]
fn cleanup_failure_keeps_marker_and_retries_without_repeating_sql_reset() {
    let base = create_test_root();
    let mut connection = Connection::open_in_memory().unwrap();
    seed_v7(&connection);
    run_chat_database_migrations(&mut connection).unwrap();
    let blocked_root = base.join("blocked-root");
    assert!(finish_history_reset(&mut connection, &blocked_root).is_err());
    assert!(get_chat_meta(&connection, CLEANUP_PENDING)
        .unwrap()
        .is_some());
    fs::write(&blocked_root, b"not a directory").unwrap();
    assert!(finish_history_reset(&mut connection, &blocked_root).is_err());
    assert!(get_chat_meta(&connection, CLEANUP_PENDING)
        .unwrap()
        .is_some());
    assert!(get_chat_session(&connection, "old").unwrap().is_none());
    fs::remove_file(&blocked_root).unwrap();
    fs::create_dir(&blocked_root).unwrap();
    fs::create_dir_all(blocked_root.join("attachments/old")).unwrap();
    fs::write(blocked_root.join("attachments/old/image.png"), b"old").unwrap();
    finish_history_reset(&mut connection, &blocked_root).unwrap();
    assert!(!blocked_root.join("attachments").exists());
    assert!(get_chat_meta(&connection, CLEANUP_PENDING)
        .unwrap()
        .is_none());
    create_chat_session(
        &mut connection,
        &chat_create_session_input(Some("new"), None, None, "now"),
    )
    .unwrap();
    run_chat_database_migrations(&mut connection).unwrap();
    finish_history_reset(&mut connection, &blocked_root).unwrap();
    assert!(get_chat_session(&connection, "new").unwrap().is_some());
    fs::remove_dir_all(base).unwrap();
}

#[cfg(unix)]
#[test]
fn reset_unlinks_symlinks_without_following_them_outside_chat() {
    use std::os::unix::fs::symlink;
    let base = create_test_root();
    let root = base.join("chat");
    let outside = base.join("outside");
    fs::create_dir(&root).unwrap();
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("keep.txt"), b"not chat data").unwrap();
    symlink(&outside, root.join("attachments")).unwrap();
    symlink(&outside, root.join("history-backups")).unwrap();
    let mut connection = Connection::open_in_memory().unwrap();
    run_chat_database_migrations(&mut connection).unwrap();
    finish_history_reset(&mut connection, &root).unwrap();
    assert!(outside.join("keep.txt").is_file());
    assert!(!root.join("attachments").exists());
    assert!(!root.join("history-backups").exists());
    fs::remove_dir_all(base).unwrap();
}

#[test]
fn failed_sql_reset_rolls_back_all_history_and_version_marker() {
    let mut connection = Connection::open_in_memory().unwrap();
    seed_v7(&connection);
    connection.execute_batch("CREATE TRIGGER simulate_reset_failure BEFORE DELETE ON chat_messages BEGIN SELECT RAISE(ABORT, 'fixture reset failure'); END;").unwrap();
    assert!(run_chat_database_migrations(&mut connection).is_err());
    assert_eq!(
        get_chat_meta(&connection, "schema_version")
            .unwrap()
            .as_deref(),
        Some("7")
    );
    assert_eq!(
        get_chat_meta(&connection, "active_session_id")
            .unwrap()
            .as_deref(),
        Some("old")
    );
    assert!(get_chat_meta(&connection, CLEANUP_PENDING)
        .unwrap()
        .is_none());
    for table in [
        "chat_sessions",
        "chat_messages",
        "chat_attachments",
        "chat_action_events",
    ] {
        assert_eq!(
            connection
                .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
}
