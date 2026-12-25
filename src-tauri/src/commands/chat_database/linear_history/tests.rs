use super::super::tests::{chat_create_session_input, create_test_root};
use super::super::{
    connection::initialize_chat_database_at_path,
    messages::append_chat_message,
    sessions::{create_chat_session, list_chat_sessions},
    ChatAppendMessageInput, ChatListSessionsInput, ChatMessageMetadata, ChatModelSelection,
    ChatSession, ChatSetCurrentMessageInput, ChatUpdateSessionTitleInput,
};
use super::*;
use std::path::PathBuf;

fn database() -> (PathBuf, Connection) {
    let root = create_test_root();
    initialize_chat_database_at_path(&root.join("chat.sqlite")).unwrap();
    let connection = Connection::open(root.join("chat.sqlite")).unwrap();
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .unwrap();
    (root, connection)
}
fn create(connection: &mut Connection, id: &str) {
    let mut input = chat_create_session_input(
        Some(id),
        Some("Conversation"),
        Some("pet"),
        "2026-09-19T01:00:00.000Z",
    );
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
    super::super::sessions::get_chat_session(connection, id)
        .unwrap()
        .unwrap()
}

#[test]
fn recovers_abandoned_files_without_removing_committed_files() {
    let (root, mut connection) = database();
    create(&mut connection, "committed");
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
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn simultaneous_window_appends_keep_one_canonical_tail_after_reopen() {
    let (root, mut connection) = database();
    create(&mut connection, "s");
    append(&mut connection, "s", "u", None);
    drop(connection);

    let database_path = root.join("chat.sqlite");
    let mut left = Connection::open(&database_path).unwrap();
    let mut right = Connection::open(&database_path).unwrap();
    for writer in [&left, &right] {
        writer
            .busy_timeout(std::time::Duration::from_secs(5))
            .unwrap();
        writer.pragma_update(None, "foreign_keys", "ON").unwrap();
    }
    let barrier = std::sync::Barrier::new(2);
    let results = std::thread::scope(|scope| {
        let left = scope.spawn(|| {
            let mut input = message("s", "a-left", Some("u"));
            input.expected_history_revision = Some(0);
            barrier.wait();
            append_chat_message(&mut left, &input)
        });
        let right = scope.spawn(|| {
            let mut input = message("s", "a-right", Some("u"));
            input.expected_history_revision = Some(0);
            barrier.wait();
            append_chat_message(&mut right, &input)
        });
        [left.join().unwrap(), right.join().unwrap()]
    });
    assert_eq!(results.iter().filter(|result| result.is_ok()).count(), 1);
    assert_eq!(results.iter().filter(|result| result.is_err()).count(), 1);
    assert_eq!(
        results
            .iter()
            .find_map(|result| result.as_ref().err().map(String::as_str)),
        Some(CONFLICT)
    );
    let winner = results
        .iter()
        .find_map(|result| result.as_ref().ok())
        .unwrap();
    drop(left);
    drop(right);

    let reopened = Connection::open(database_path).unwrap();
    let session = get(&reopened, "s");
    assert_eq!(ids(&session), ["u".to_string(), winner.id.clone()]);
    assert_eq!(session.messages[1].content, winner.content);
    assert_eq!(session.messages[1].parent_id.as_deref(), Some("u"));
    assert_eq!(session.messages[1].sequence, Some(1));
    assert_eq!(
        session.current_message_id.as_deref(),
        Some(winner.id.as_str())
    );
    assert_eq!(session.history_revision, 0);
    drop(reopened);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn linear_sequence_and_attempt_identity_survive_reopen() {
    let (root, mut connection) = database();
    create(&mut connection, "s");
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
    let summaries = list_chat_sessions(
        &connection,
        &ChatListSessionsInput {
            kind: None,
            before_day: None,
            limit: None,
            offset: None,
            include_archived: None,
            suite_id: None,
        },
    )
    .unwrap();
    assert_eq!(summaries[0].preview.as_deref(), Some("a"));
    assert_eq!(summaries[0].message_count, 2);
    drop(reopened);
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn stale_title_revision_is_rejected_even_when_updated_timestamp_matches() {
    let (root, mut connection) = database();
    create(&mut connection, "s");
    append(&mut connection, "s", "u", None);
    let source = get(&connection, "s");
    connection
        .execute(
            "UPDATE chat_sessions SET history_revision = 1 WHERE id = 's'",
            [],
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
    drop(connection);
    fs::remove_dir_all(root).unwrap();
}
