use std::{
    fs,
    path::{Component, Path, PathBuf},
    time::Instant,
};

use base64::{engine::general_purpose, Engine as _};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::Manager;

use super::diagnostics;

const CHAT_DATABASE_DIRECTORY: &str = "chat";
const CHAT_DATABASE_FILE: &str = "chat.sqlite";
const CHAT_ATTACHMENT_DIRECTORY: &str = "attachments";
const CHAT_DATABASE_SCHEMA_VERSION: i64 = 5;
const CHAT_DATABASE_SCHEMA_VERSION_KEY: &str = "schema_version";
const CHAT_DATABASE_LOCAL_STORAGE_V1_IMPORTED_AT_KEY: &str = "chat_history_v1_imported_at";
const CHAT_ATTACHMENT_MAX_BYTES: usize = 5 * 1024 * 1024;

const CHAT_DATABASE_MIGRATIONS: [&str; 5] = [
    r#"
CREATE TABLE IF NOT EXISTS chat_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  suite_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  current_message_id TEXT,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  parent_id TEXT,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  include_in_ai_history INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  api_format TEXT,
  error_code TEXT,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_updated_at
  ON chat_sessions(updated_at);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created_at
  ON chat_messages(session_id, created_at);

CREATE INDEX IF NOT EXISTS idx_chat_messages_parent_id
  ON chat_messages(parent_id);
"#,
    r#"
CREATE TABLE IF NOT EXISTS chat_action_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT,
  event_kind TEXT NOT NULL,
  action_token TEXT,
  emotion TEXT,
  status TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(message_id) REFERENCES chat_messages(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_action_events_session_created_at
  ON chat_action_events(session_id, created_at);

CREATE INDEX IF NOT EXISTS idx_chat_action_events_message_id
  ON chat_action_events(message_id);

CREATE INDEX IF NOT EXISTS idx_chat_action_events_kind_status
  ON chat_action_events(event_kind, status);
"#,
    r#"
CREATE TABLE IF NOT EXISTS chat_attachments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  media_type TEXT NOT NULL,
  display_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  storage_ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_message_id
  ON chat_attachments(message_id);
"#,
    r#"
ALTER TABLE chat_sessions ADD COLUMN title_source TEXT NOT NULL DEFAULT 'default';
ALTER TABLE chat_sessions ADD COLUMN title_generated_at TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_model_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_error_code TEXT;

UPDATE chat_sessions
SET title_source = 'user-renamed'
WHERE trim(title) != '' AND trim(title) != '未命名会话';
"#,
    r#"
ALTER TABLE chat_messages ADD COLUMN endpoint_kind TEXT;
ALTER TABLE chat_messages ADD COLUMN base_url_origin TEXT;
ALTER TABLE chat_messages ADD COLUMN credential_source TEXT;
ALTER TABLE chat_messages ADD COLUMN status_code INTEGER;
ALTER TABLE chat_messages ADD COLUMN failure_stage TEXT;
"#,
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatDatabaseStatus {
    path: String,
    schema_version: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatListSessionsInput {
    limit: Option<i64>,
    offset: Option<i64>,
    include_archived: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatGetSessionInput {
    session_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatCreateSessionInput {
    id: Option<String>,
    title: Option<String>,
    title_source: Option<String>,
    title_generated_at: Option<String>,
    title_generation_model_id: Option<String>,
    title_generation_error_code: Option<String>,
    suite_id: Option<String>,
    created_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatRenameSessionInput {
    session_id: String,
    title: String,
    updated_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatUpdateSessionTitleInput {
    session_id: String,
    title: String,
    title_source: String,
    updated_at: Option<String>,
    title_generated_at: Option<String>,
    title_generation_model_id: Option<String>,
    title_generation_error_code: Option<String>,
    expected_title_sources: Option<Vec<String>>,
    expected_updated_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatUpdateSessionTitleResult {
    applied: bool,
    session: Option<ChatSession>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatDeleteSessionInput {
    session_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAppendMessageInput {
    id: Option<String>,
    session_id: String,
    parent_id: Option<String>,
    role: String,
    content: String,
    include_in_ai_history: Option<bool>,
    created_at: Option<String>,
    metadata: Option<ChatMessageMetadata>,
    #[serde(default)]
    attachments: Option<Vec<ChatAppendMessageAttachmentInput>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatUpdateMessageContentInput {
    session_id: String,
    message_id: String,
    content: String,
    updated_at: Option<String>,
    metadata: Option<ChatMessageMetadata>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatSetCurrentMessageInput {
    session_id: String,
    message_id: Option<String>,
    updated_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatSetActiveSessionInput {
    session_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatSearchMessagesInput {
    query: String,
    limit: Option<i64>,
    offset: Option<i64>,
    include_archived: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatGetAiFailureDiagnosticsInput {
    limit: Option<i64>,
    offset: Option<i64>,
    include_archived: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAppendActionEventInput {
    id: Option<String>,
    session_id: String,
    message_id: Option<String>,
    event_kind: String,
    action_token: Option<String>,
    emotion: Option<String>,
    status: Option<String>,
    error_code: Option<String>,
    created_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatListActionEventsInput {
    session_id: Option<String>,
    message_id: Option<String>,
    event_kind: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatWriteImageAttachmentFileInput {
    session_id: String,
    attachment_id: String,
    media_type: String,
    data_url: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatMessageMetadata {
    provider_id: Option<String>,
    model_id: Option<String>,
    api_format: Option<String>,
    error_code: Option<String>,
    endpoint_kind: Option<String>,
    base_url_origin: Option<String>,
    credential_source: Option<String>,
    status_code: Option<i64>,
    failure_stage: Option<String>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAppendMessageAttachmentInput {
    id: Option<String>,
    kind: String,
    media_type: String,
    display_name: String,
    size_bytes: i64,
    width: Option<i64>,
    height: Option<i64>,
    storage_ref: Option<String>,
    data_url: Option<String>,
    created_at: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatMessageAttachment {
    id: String,
    session_id: String,
    message_id: String,
    kind: String,
    media_type: String,
    display_name: String,
    size_bytes: i64,
    width: Option<i64>,
    height: Option<i64>,
    storage_ref: String,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatMessage {
    id: String,
    session_id: String,
    parent_id: Option<String>,
    role: String,
    content: String,
    include_in_ai_history: bool,
    created_at: String,
    metadata: Option<ChatMessageMetadata>,
    attachments: Vec<ChatMessageAttachment>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatSession {
    id: String,
    title: String,
    title_source: String,
    title_generated_at: Option<String>,
    title_generation_model_id: Option<String>,
    title_generation_error_code: Option<String>,
    suite_id: Option<String>,
    created_at: String,
    updated_at: String,
    current_message_id: Option<String>,
    archived_at: Option<String>,
    messages: Vec<ChatMessage>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatSessionSummary {
    id: String,
    title: String,
    title_source: String,
    title_generated_at: Option<String>,
    title_generation_model_id: Option<String>,
    title_generation_error_code: Option<String>,
    suite_id: Option<String>,
    created_at: String,
    updated_at: String,
    current_message_id: Option<String>,
    archived_at: Option<String>,
    message_count: i64,
    preview: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatMessageSearchResult {
    session_id: String,
    session_title: String,
    message: ChatMessage,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAiFailureDiagnosticSummary {
    error_code: String,
    provider_id: Option<String>,
    model_id: Option<String>,
    api_format: Option<String>,
    endpoint_kind: Option<String>,
    base_url_origin: Option<String>,
    credential_source: Option<String>,
    status_code: Option<i64>,
    failure_stage: Option<String>,
    count: i64,
    latest_created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatActionEvent {
    id: String,
    session_id: String,
    message_id: Option<String>,
    event_kind: String,
    action_token: Option<String>,
    emotion: Option<String>,
    status: Option<String>,
    error_code: Option<String>,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAttachmentFileWriteResult {
    storage_ref: String,
    file_path: String,
}

#[tauri::command]
pub(crate) fn initialize_chat_database(
    app_handle: tauri::AppHandle,
) -> Result<ChatDatabaseStatus, String> {
    run_chat_database_command("initialize_chat_database", None, || {
        let database_path = chat_database_path(&app_handle)?;
        initialize_chat_database_at_path(&database_path)
    })
}

#[tauri::command]
pub(crate) fn chat_list_sessions(
    app_handle: tauri::AppHandle,
    input: ChatListSessionsInput,
) -> Result<Vec<ChatSessionSummary>, String> {
    let payload = serde_json::json!({
        "limit": input.limit,
        "offset": input.offset,
        "includeArchived": input.include_archived
    });
    run_chat_database_command("chat_list_sessions", Some(payload), || {
        let connection = open_chat_database_connection(&app_handle)?;
        list_chat_sessions(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_get_session(
    app_handle: tauri::AppHandle,
    input: ChatGetSessionInput,
) -> Result<Option<ChatSession>, String> {
    run_chat_database_command("chat_get_session", None, || {
        let connection = open_chat_database_connection(&app_handle)?;
        get_chat_session(&connection, &input.session_id)
    })
}

#[tauri::command]
pub(crate) fn chat_create_session(
    app_handle: tauri::AppHandle,
    input: ChatCreateSessionInput,
) -> Result<ChatSession, String> {
    let payload = serde_json::json!({
        "hasExplicitId": input.id.as_deref().is_some_and(|id| !id.trim().is_empty()),
        "hasSuiteId": input.suite_id.is_some(),
        "hasTitle": input.title.as_deref().is_some_and(|title| !title.trim().is_empty())
    });
    run_chat_database_command("chat_create_session", Some(payload), || {
        let mut connection = open_chat_database_connection(&app_handle)?;
        create_chat_session(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_rename_session(
    app_handle: tauri::AppHandle,
    input: ChatRenameSessionInput,
) -> Result<(), String> {
    let payload = serde_json::json!({ "titleLength": input.title.len() });
    run_chat_database_command("chat_rename_session", Some(payload), || {
        let connection = open_chat_database_connection(&app_handle)?;
        rename_chat_session(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_update_session_title(
    app_handle: tauri::AppHandle,
    input: ChatUpdateSessionTitleInput,
) -> Result<ChatUpdateSessionTitleResult, String> {
    let payload = serde_json::json!({
        "titleLength": input.title.len(),
        "hasExpectedTitleSources": input.expected_title_sources.is_some(),
        "hasExpectedUpdatedAt": input.expected_updated_at.is_some()
    });
    run_chat_database_command("chat_update_session_title", Some(payload), || {
        let connection = open_chat_database_connection(&app_handle)?;
        update_chat_session_title(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_delete_session(
    app_handle: tauri::AppHandle,
    input: ChatDeleteSessionInput,
) -> Result<(), String> {
    run_chat_database_command("chat_delete_session", None, || {
        let mut connection = open_chat_database_connection(&app_handle)?;
        delete_chat_session(&mut connection, &input.session_id)
    })
}

#[tauri::command]
pub(crate) fn chat_append_message(
    app_handle: tauri::AppHandle,
    input: ChatAppendMessageInput,
) -> Result<ChatMessage, String> {
    let payload = serde_json::json!({
        "contentLength": input.content.len(),
        "attachmentCount": input.attachments.as_ref().map_or(0, Vec::len),
        "includeInAiHistory": input.include_in_ai_history,
        "hasMetadata": input.metadata.is_some()
    });
    run_chat_database_command("chat_append_message", Some(payload), || {
        let mut connection = open_chat_database_connection(&app_handle)?;
        append_chat_message(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_update_message_content(
    app_handle: tauri::AppHandle,
    input: ChatUpdateMessageContentInput,
) -> Result<Option<ChatMessage>, String> {
    let payload = serde_json::json!({
        "contentLength": input.content.len(),
        "hasMetadata": input.metadata.is_some()
    });
    run_chat_database_command("chat_update_message_content", Some(payload), || {
        let mut connection = open_chat_database_connection(&app_handle)?;
        update_chat_message_content(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_set_current_message(
    app_handle: tauri::AppHandle,
    input: ChatSetCurrentMessageInput,
) -> Result<(), String> {
    let payload = serde_json::json!({ "hasMessageId": input.message_id.is_some() });
    run_chat_database_command("chat_set_current_message", Some(payload), || {
        let mut connection = open_chat_database_connection(&app_handle)?;
        set_chat_current_message(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_get_active_session_id(
    app_handle: tauri::AppHandle,
) -> Result<Option<String>, String> {
    run_chat_database_command("chat_get_active_session_id", None, || {
        let connection = open_chat_database_connection(&app_handle)?;
        get_chat_meta(&connection, "active_session_id")
    })
}

#[tauri::command]
pub(crate) fn chat_set_active_session(
    app_handle: tauri::AppHandle,
    input: ChatSetActiveSessionInput,
) -> Result<(), String> {
    let payload = serde_json::json!({ "hasSessionId": input.session_id.is_some() });
    run_chat_database_command("chat_set_active_session", Some(payload), || {
        let mut connection = open_chat_database_connection(&app_handle)?;
        set_chat_active_session(&mut connection, input.session_id.as_deref())
    })
}

#[tauri::command]
pub(crate) fn chat_search_messages(
    app_handle: tauri::AppHandle,
    input: ChatSearchMessagesInput,
) -> Result<Vec<ChatMessageSearchResult>, String> {
    let payload = serde_json::json!({
        "queryLength": input.query.len(),
        "limit": input.limit,
        "offset": input.offset,
        "includeArchived": input.include_archived
    });
    run_chat_database_command("chat_search_messages", Some(payload), || {
        let connection = open_chat_database_connection(&app_handle)?;
        search_chat_messages(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_get_ai_failure_diagnostics(
    app_handle: tauri::AppHandle,
    input: ChatGetAiFailureDiagnosticsInput,
) -> Result<Vec<ChatAiFailureDiagnosticSummary>, String> {
    let payload = serde_json::json!({
        "limit": input.limit,
        "offset": input.offset,
        "includeArchived": input.include_archived
    });
    run_chat_database_command("chat_get_ai_failure_diagnostics", Some(payload), || {
        let connection = open_chat_database_connection(&app_handle)?;
        get_chat_ai_failure_diagnostics(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_append_action_event(
    app_handle: tauri::AppHandle,
    input: ChatAppendActionEventInput,
) -> Result<ChatActionEvent, String> {
    let payload = serde_json::json!({
        "hasMessageId": input.message_id.is_some(),
        "hasActionToken": input.action_token.is_some(),
        "hasErrorCode": input.error_code.is_some()
    });
    run_chat_database_command("chat_append_action_event", Some(payload), || {
        let mut connection = open_chat_database_connection(&app_handle)?;
        append_chat_action_event(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_list_action_events(
    app_handle: tauri::AppHandle,
    input: ChatListActionEventsInput,
) -> Result<Vec<ChatActionEvent>, String> {
    let payload = serde_json::json!({
        "hasSessionId": input.session_id.is_some(),
        "hasMessageId": input.message_id.is_some(),
        "hasEventKind": input.event_kind.is_some(),
        "limit": input.limit,
        "offset": input.offset
    });
    run_chat_database_command("chat_list_action_events", Some(payload), || {
        let connection = open_chat_database_connection(&app_handle)?;
        list_chat_action_events(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_get_local_storage_v1_imported_at(
    app_handle: tauri::AppHandle,
) -> Result<Option<String>, String> {
    run_chat_database_command("chat_get_local_storage_v1_imported_at", None, || {
        let connection = open_chat_database_connection(&app_handle)?;
        get_chat_meta(&connection, CHAT_DATABASE_LOCAL_STORAGE_V1_IMPORTED_AT_KEY)
    })
}

#[tauri::command]
pub(crate) fn chat_mark_local_storage_v1_imported(
    app_handle: tauri::AppHandle,
) -> Result<String, String> {
    run_chat_database_command("chat_mark_local_storage_v1_imported", None, || {
        let connection = open_chat_database_connection(&app_handle)?;
        let imported_at = current_timestamp();

        set_chat_meta(
            &connection,
            CHAT_DATABASE_LOCAL_STORAGE_V1_IMPORTED_AT_KEY,
            &imported_at,
        )?;

        Ok(imported_at)
    })
}

#[tauri::command]
pub(crate) fn chat_write_image_attachment_file(
    app_handle: tauri::AppHandle,
    input: ChatWriteImageAttachmentFileInput,
) -> Result<ChatAttachmentFileWriteResult, String> {
    let payload = serde_json::json!({ "dataUrlLength": input.data_url.len() });
    run_chat_database_command("chat_write_image_attachment_file", Some(payload), || {
        let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
        let attachment_id =
            sanitize_required_string(&input.attachment_id, "Invalid chat attachment id")?;
        let media_type = sanitize_chat_attachment_media_type(&input.media_type)?;
        let storage_ref =
            create_chat_attachment_storage_ref(&session_id, &attachment_id, &media_type)?;
        let bytes = decode_chat_attachment_data_url(&input.data_url, &media_type)?;
        let root = chat_data_root(&app_handle)?;
        fs::create_dir_all(&root).map_err(|error| error.to_string())?;
        let file_path = resolve_chat_attachment_write_path(&root, &storage_ref)?;
        let parent = file_path
            .parent()
            .ok_or_else(|| "Invalid chat attachment parent".to_string())?;

        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        fs::write(&file_path, bytes).map_err(|error| error.to_string())?;

        Ok(ChatAttachmentFileWriteResult {
            storage_ref,
            file_path: file_path.to_string_lossy().into_owned(),
        })
    })
}

#[tauri::command]
pub(crate) fn chat_resolve_attachment_file_path(
    app_handle: tauri::AppHandle,
    storage_ref: String,
) -> Result<String, String> {
    run_chat_database_command("chat_resolve_attachment_file_path", None, || {
        let root = chat_data_root(&app_handle)?;
        fs::create_dir_all(&root).map_err(|error| error.to_string())?;
        let file_path = resolve_chat_attachment_read_path(&root, &storage_ref)?;
        Ok(file_path.to_string_lossy().into_owned())
    })
}

#[tauri::command]
pub(crate) fn chat_delete_session_attachment_files(
    app_handle: tauri::AppHandle,
    session_id: String,
) -> Result<(), String> {
    run_chat_database_command("chat_delete_session_attachment_files", None, || {
        let safe_session_id = sanitize_storage_ref_segment(&session_id)?;
        let root = chat_data_root(&app_handle)?;
        let session_attachment_path = root.join(CHAT_ATTACHMENT_DIRECTORY).join(safe_session_id);

        if session_attachment_path
            .symlink_metadata()
            .map(|metadata| metadata.file_type().is_symlink())
            .unwrap_or(false)
        {
            return Err("Chat attachment directory must not be a symlink".to_string());
        }

        if session_attachment_path.exists() {
            fs::remove_dir_all(&session_attachment_path).map_err(|error| error.to_string())?;
        }

        Ok(())
    })
}

fn run_chat_database_command<T>(
    command: &str,
    payload: Option<serde_json::Value>,
    operation: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let started_at = Instant::now();
    let result = operation();

    if let Err(error) = &result {
        diagnostics::append_native_command_failure_diagnostic(
            "chat-database-command",
            "chat database command failed",
            command,
            started_at,
            error,
            classify_chat_database_error(error),
            payload,
        );
    }

    result
}

fn classify_chat_database_error(error: &str) -> &'static str {
    if error.starts_with("Invalid chat") {
        "invalid-input"
    } else if error.contains("symlink") || error.contains("escaped") {
        "unsafe-path"
    } else if error.contains("not found") {
        "not-found"
    } else if error.contains("too large") || error.contains("base64") {
        "invalid-attachment"
    } else if error.contains("UNIQUE constraint") || error.contains("FOREIGN KEY constraint") {
        "constraint"
    } else {
        "sqlite"
    }
}

fn chat_database_path(app_handle: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(chat_data_root(app_handle)?.join(CHAT_DATABASE_FILE))
}

fn chat_data_root(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join(CHAT_DATABASE_DIRECTORY))
}

fn initialize_chat_database_at_path(database_path: &Path) -> Result<ChatDatabaseStatus, String> {
    let parent = database_path
        .parent()
        .ok_or_else(|| "Invalid chat database parent".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let mut connection = Connection::open(database_path).map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    run_chat_database_migrations(&mut connection)?;

    Ok(ChatDatabaseStatus {
        path: database_path.to_string_lossy().into_owned(),
        schema_version: read_chat_database_schema_version(&connection)?,
    })
}

fn open_chat_database_connection(app_handle: &tauri::AppHandle) -> Result<Connection, String> {
    let database_path = chat_database_path(app_handle)?;
    let parent = database_path
        .parent()
        .ok_or_else(|| "Invalid chat database parent".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let mut connection = Connection::open(database_path).map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    run_chat_database_migrations(&mut connection)?;

    Ok(connection)
}

fn list_chat_sessions(
    connection: &Connection,
    input: &ChatListSessionsInput,
) -> Result<Vec<ChatSessionSummary>, String> {
    let include_archived = input.include_archived.unwrap_or(false);
    let limit = normalize_limit(input.limit);
    let offset = normalize_offset(input.offset);
    let mut statement = connection
        .prepare(
            "SELECT
               s.id,
               s.title,
               s.title_source,
               s.title_generated_at,
               s.title_generation_model_id,
               s.title_generation_error_code,
               s.suite_id,
               s.created_at,
               s.updated_at,
               s.current_message_id,
               s.archived_at,
               COUNT(m.id) AS message_count,
               (
                 SELECT content
                 FROM chat_messages AS pm
                 WHERE pm.session_id = s.id AND trim(pm.content) != ''
                 ORDER BY pm.created_at DESC
                 LIMIT 1
               ) AS preview
             FROM chat_sessions AS s
             LEFT JOIN chat_messages AS m ON m.session_id = s.id
             WHERE (?1 = 1 OR s.archived_at IS NULL)
             GROUP BY s.id
             ORDER BY s.updated_at DESC
             LIMIT ?2 OFFSET ?3",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(
            params![if include_archived { 1 } else { 0 }, limit, offset],
            read_chat_session_summary,
        )
        .map_err(|error| error.to_string())?;

    collect_rows(rows)
}

fn get_chat_session(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<ChatSession>, String> {
    let session_id = sanitize_required_string(session_id, "Invalid chat session id")?;
    let session = connection
        .query_row(
            "SELECT
               id,
               title,
               title_source,
               title_generated_at,
               title_generation_model_id,
               title_generation_error_code,
               suite_id,
               created_at,
               updated_at,
               current_message_id,
               archived_at
             FROM chat_sessions
             WHERE id = ?1",
            [session_id],
            |row| {
                Ok(ChatSession {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    title_source: row.get(2)?,
                    title_generated_at: row.get(3)?,
                    title_generation_model_id: row.get(4)?,
                    title_generation_error_code: row.get(5)?,
                    suite_id: row.get(6)?,
                    created_at: row.get(7)?,
                    updated_at: row.get(8)?,
                    current_message_id: row.get(9)?,
                    archived_at: row.get(10)?,
                    messages: Vec::new(),
                })
            },
        )
        .optional()
        .map_err(|error| error.to_string())?;

    match session {
        Some(mut session) => {
            session.messages = list_chat_messages_for_session(connection, &session.id)?;
            Ok(Some(session))
        }
        None => Ok(None),
    }
}

fn create_chat_session(
    connection: &mut Connection,
    input: &ChatCreateSessionInput,
) -> Result<ChatSession, String> {
    let explicit_id = input.id.as_deref().is_some_and(|id| !id.trim().is_empty());
    let id = if explicit_id {
        sanitize_required_string(
            input.id.as_deref().unwrap_or_default(),
            "Invalid chat session id",
        )?
    } else {
        create_unique_chat_id(connection, "session")?
    };
    let created_at =
        sanitize_optional_string(input.created_at.as_deref()).unwrap_or_else(current_timestamp);
    let title = sanitize_optional_string(input.title.as_deref())
        .unwrap_or_else(|| "未命名会话".to_string());
    let title_source = infer_chat_session_title_source(&title, input.title_source.as_deref());
    let title_generated_at = sanitize_optional_string(input.title_generated_at.as_deref());
    let title_generation_model_id =
        sanitize_optional_string(input.title_generation_model_id.as_deref());
    let title_generation_error_code =
        sanitize_optional_string(input.title_generation_error_code.as_deref());
    let suite_id = sanitize_optional_string(input.suite_id.as_deref());
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;

    if explicit_id {
        transaction
            .execute(
                "INSERT INTO chat_sessions (
                   id,
                   title,
                   title_source,
                   title_generated_at,
                   title_generation_model_id,
                   title_generation_error_code,
                   suite_id,
                   created_at,
                   updated_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
                 ON CONFLICT(id) DO UPDATE SET
                   title = CASE
                     WHEN chat_sessions.title_source = 'user-renamed' THEN chat_sessions.title
                     ELSE excluded.title
                   END,
                   title_source = CASE
                     WHEN chat_sessions.title_source = 'user-renamed' THEN chat_sessions.title_source
                     ELSE excluded.title_source
                   END,
                   title_generated_at = CASE
                     WHEN chat_sessions.title_source = 'user-renamed' THEN chat_sessions.title_generated_at
                     ELSE excluded.title_generated_at
                   END,
                   title_generation_model_id = CASE
                     WHEN chat_sessions.title_source = 'user-renamed' THEN chat_sessions.title_generation_model_id
                     ELSE excluded.title_generation_model_id
                   END,
                   title_generation_error_code = CASE
                     WHEN chat_sessions.title_source = 'user-renamed' THEN chat_sessions.title_generation_error_code
                     ELSE excluded.title_generation_error_code
                   END,
                   suite_id = excluded.suite_id,
                   updated_at = excluded.updated_at",
                params![
                    id,
                    title,
                    title_source,
                    title_generated_at,
                    title_generation_model_id,
                    title_generation_error_code,
                    suite_id,
                    created_at
                ],
            )
            .map_err(|error| error.to_string())?;
    } else {
        transaction
            .execute(
                "INSERT INTO chat_sessions (
                   id,
                   title,
                   title_source,
                   title_generated_at,
                   title_generation_model_id,
                   title_generation_error_code,
                   suite_id,
                   created_at,
                   updated_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
                params![
                    id,
                    title,
                    title_source,
                    title_generated_at,
                    title_generation_model_id,
                    title_generation_error_code,
                    suite_id,
                    created_at
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    let active_session_id = get_chat_meta(&transaction, "active_session_id")?;
    if active_session_id.is_none() {
        set_chat_active_session_in_transaction(&transaction, Some(&id))?;
    }

    let session = get_chat_session(&transaction, &id)?
        .ok_or_else(|| "Created chat session could not be read".to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;

    Ok(session)
}

fn rename_chat_session(
    connection: &Connection,
    input: &ChatRenameSessionInput,
) -> Result<(), String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let title =
        sanitize_optional_string(Some(&input.title)).unwrap_or_else(|| "未命名会话".to_string());
    let updated_at =
        sanitize_optional_string(input.updated_at.as_deref()).unwrap_or_else(current_timestamp);

    connection
        .execute(
            "UPDATE chat_sessions
             SET title = ?2,
                 title_source = 'user-renamed',
                 title_generated_at = NULL,
                 title_generation_model_id = NULL,
                 title_generation_error_code = NULL,
                 updated_at = ?3
             WHERE id = ?1",
            params![session_id, title, updated_at],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn update_chat_session_title(
    connection: &Connection,
    input: &ChatUpdateSessionTitleInput,
) -> Result<ChatUpdateSessionTitleResult, String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let title =
        sanitize_optional_string(Some(&input.title)).unwrap_or_else(|| "未命名会话".to_string());
    let title_source = sanitize_chat_session_title_source(Some(&input.title_source))
        .ok_or_else(|| "Invalid chat session title source".to_string())?;
    let updated_at =
        sanitize_optional_string(input.updated_at.as_deref()).unwrap_or_else(current_timestamp);
    let title_generated_at = sanitize_optional_string(input.title_generated_at.as_deref());
    let title_generation_model_id =
        sanitize_optional_string(input.title_generation_model_id.as_deref());
    let title_generation_error_code =
        sanitize_optional_string(input.title_generation_error_code.as_deref());
    let expected_title_sources = input
        .expected_title_sources
        .as_ref()
        .map(|sources| {
            sources
                .iter()
                .filter_map(|source| sanitize_chat_session_title_source(Some(source)))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let expected_updated_at = sanitize_optional_string(input.expected_updated_at.as_deref());
    let existing_session = get_chat_session(connection, &session_id)?;
    let Some(existing_session) = existing_session else {
        return Ok(ChatUpdateSessionTitleResult {
            applied: false,
            session: None,
        });
    };

    if !expected_title_sources.is_empty()
        && !expected_title_sources.contains(&existing_session.title_source)
    {
        return Ok(ChatUpdateSessionTitleResult {
            applied: false,
            session: Some(existing_session),
        });
    }
    if expected_updated_at
        .as_deref()
        .is_some_and(|expected_updated_at| expected_updated_at != existing_session.updated_at)
    {
        return Ok(ChatUpdateSessionTitleResult {
            applied: false,
            session: Some(existing_session),
        });
    }

    connection
        .execute(
            "UPDATE chat_sessions
             SET title = ?2,
                 title_source = ?3,
                 title_generated_at = ?4,
                 title_generation_model_id = ?5,
                 title_generation_error_code = ?6,
                 updated_at = ?7
             WHERE id = ?1",
            params![
                session_id,
                title,
                title_source,
                title_generated_at,
                title_generation_model_id,
                title_generation_error_code,
                updated_at
            ],
        )
        .map_err(|error| error.to_string())?;

    Ok(ChatUpdateSessionTitleResult {
        applied: true,
        session: get_chat_session(connection, &input.session_id)?,
    })
}

fn delete_chat_session(connection: &mut Connection, session_id: &str) -> Result<(), String> {
    let session_id = sanitize_required_string(session_id, "Invalid chat session id")?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;

    transaction
        .execute(
            "DELETE FROM chat_sessions WHERE id = ?1",
            [session_id.as_str()],
        )
        .map_err(|error| error.to_string())?;

    if get_chat_meta(&transaction, "active_session_id")?.as_deref() == Some(session_id.as_str()) {
        delete_chat_meta(&transaction, "active_session_id")?;
    }

    transaction.commit().map_err(|error| error.to_string())
}

fn append_chat_message(
    connection: &mut Connection,
    input: &ChatAppendMessageInput,
) -> Result<ChatMessage, String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let explicit_id = input.id.as_deref().is_some_and(|id| !id.trim().is_empty());
    let id = if explicit_id {
        sanitize_required_string(
            input.id.as_deref().unwrap_or_default(),
            "Invalid chat message id",
        )?
    } else {
        create_unique_chat_id(connection, "message")?
    };
    let role = sanitize_chat_message_role(&input.role)?;
    let content = sanitize_required_string(&input.content, "Invalid chat message content")?;
    let parent_id = sanitize_optional_string(input.parent_id.as_deref());
    let created_at =
        sanitize_optional_string(input.created_at.as_deref()).unwrap_or_else(current_timestamp);
    let include_in_ai_history = input.include_in_ai_history.unwrap_or(true);
    let metadata = sanitize_chat_message_metadata(input.metadata.clone());
    let attachments = sanitize_chat_message_attachments(
        input.attachments.as_deref().unwrap_or(&[]),
        &session_id,
        &id,
        &created_at,
    )?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;

    ensure_chat_session_exists(&transaction, &session_id)?;
    if explicit_id {
        ensure_chat_message_id_available_for_session(&transaction, &id, &session_id)?;
    }
    if let Some(parent_id) = parent_id.as_deref() {
        ensure_chat_message_exists_in_session(&transaction, &session_id, parent_id)?;
    }

    if explicit_id {
        transaction
            .execute(
                "INSERT INTO chat_messages (
                   id,
                   session_id,
                   parent_id,
                   role,
                   content,
                   include_in_ai_history,
                   created_at,
                   provider_id,
                   model_id,
                   api_format,
                   error_code,
                   endpoint_kind,
                   base_url_origin,
                   credential_source,
                   status_code,
                   failure_stage
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
                 ON CONFLICT(id) DO UPDATE SET
                   session_id = excluded.session_id,
                   parent_id = excluded.parent_id,
                   role = excluded.role,
                   content = excluded.content,
                   include_in_ai_history = excluded.include_in_ai_history,
                   created_at = excluded.created_at,
                   provider_id = excluded.provider_id,
                   model_id = excluded.model_id,
                   api_format = excluded.api_format,
                   error_code = excluded.error_code,
                   endpoint_kind = excluded.endpoint_kind,
                   base_url_origin = excluded.base_url_origin,
                   credential_source = excluded.credential_source,
                   status_code = excluded.status_code,
                   failure_stage = excluded.failure_stage",
                params![
                    id,
                    session_id,
                    parent_id,
                    role,
                    content,
                    if include_in_ai_history { 1 } else { 0 },
                    created_at,
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.provider_id.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.model_id.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.api_format.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.error_code.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.endpoint_kind.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.base_url_origin.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.credential_source.clone()),
                    metadata.as_ref().and_then(|metadata| metadata.status_code),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.failure_stage.clone()),
                ],
            )
            .map_err(|error| error.to_string())?;
    } else {
        transaction
            .execute(
                "INSERT INTO chat_messages (
                   id,
                   session_id,
                   parent_id,
                   role,
                   content,
                   include_in_ai_history,
                   created_at,
                   provider_id,
                   model_id,
                   api_format,
                   error_code,
                   endpoint_kind,
                   base_url_origin,
                   credential_source,
                   status_code,
                   failure_stage
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
                params![
                    id,
                    session_id,
                    parent_id,
                    role,
                    content,
                    if include_in_ai_history { 1 } else { 0 },
                    created_at,
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.provider_id.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.model_id.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.api_format.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.error_code.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.endpoint_kind.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.base_url_origin.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.credential_source.clone()),
                    metadata.as_ref().and_then(|metadata| metadata.status_code),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.failure_stage.clone()),
                ],
            )
            .map_err(|error| error.to_string())?;
    }
    replace_chat_message_attachments(&transaction, &session_id, &id, &attachments)?;
    transaction
        .execute(
            "UPDATE chat_sessions
             SET current_message_id = ?2, updated_at = ?3
             WHERE id = ?1",
            params![session_id, id, created_at],
        )
        .map_err(|error| error.to_string())?;

    let message = get_chat_message(&transaction, &id)?
        .ok_or_else(|| "Appended chat message could not be read".to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;

    Ok(message)
}

fn update_chat_message_content(
    connection: &mut Connection,
    input: &ChatUpdateMessageContentInput,
) -> Result<Option<ChatMessage>, String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let message_id = sanitize_required_string(&input.message_id, "Invalid chat message id")?;
    let content = sanitize_required_string(&input.content, "Invalid chat message content")?;
    let updated_at =
        sanitize_optional_string(input.updated_at.as_deref()).unwrap_or_else(current_timestamp);
    let metadata = sanitize_chat_message_metadata(input.metadata.clone());
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;

    let updated_count = if let Some(metadata) = metadata {
        transaction
            .execute(
                "UPDATE chat_messages
                 SET content = ?3,
                     provider_id = ?4,
                     model_id = ?5,
                     api_format = ?6,
                     error_code = ?7,
                     endpoint_kind = ?8,
                     base_url_origin = ?9,
                     credential_source = ?10,
                     status_code = ?11,
                     failure_stage = ?12
                 WHERE session_id = ?1 AND id = ?2",
                params![
                    session_id,
                    message_id,
                    content,
                    metadata.provider_id,
                    metadata.model_id,
                    metadata.api_format,
                    metadata.error_code,
                    metadata.endpoint_kind,
                    metadata.base_url_origin,
                    metadata.credential_source,
                    metadata.status_code,
                    metadata.failure_stage,
                ],
            )
            .map_err(|error| error.to_string())?
    } else {
        transaction
            .execute(
                "UPDATE chat_messages
                 SET content = ?3
                 WHERE session_id = ?1 AND id = ?2",
                params![session_id, message_id, content],
            )
            .map_err(|error| error.to_string())?
    };

    if updated_count == 0 {
        return Ok(None);
    }

    transaction
        .execute(
            "UPDATE chat_sessions
             SET updated_at = ?2
             WHERE id = ?1",
            params![session_id, updated_at],
        )
        .map_err(|error| error.to_string())?;

    let message = get_chat_message(&transaction, &message_id)?;
    transaction.commit().map_err(|error| error.to_string())?;

    Ok(message)
}

fn set_chat_current_message(
    connection: &mut Connection,
    input: &ChatSetCurrentMessageInput,
) -> Result<(), String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let message_id = sanitize_optional_string(input.message_id.as_deref());
    let updated_at =
        sanitize_optional_string(input.updated_at.as_deref()).unwrap_or_else(current_timestamp);
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;

    ensure_chat_session_exists(&transaction, &session_id)?;
    if let Some(message_id) = message_id.as_deref() {
        ensure_chat_message_exists_in_session(&transaction, &session_id, message_id)?;
    }

    transaction
        .execute(
            "UPDATE chat_sessions
             SET current_message_id = ?2, updated_at = ?3
             WHERE id = ?1",
            params![session_id, message_id, updated_at],
        )
        .map_err(|error| error.to_string())?;

    transaction.commit().map_err(|error| error.to_string())
}

fn set_chat_active_session(
    connection: &mut Connection,
    session_id: Option<&str>,
) -> Result<(), String> {
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    set_chat_active_session_in_transaction(&transaction, session_id)?;
    transaction.commit().map_err(|error| error.to_string())
}

fn set_chat_active_session_in_transaction(
    connection: &Connection,
    session_id: Option<&str>,
) -> Result<(), String> {
    let session_id = sanitize_optional_string(session_id);

    if let Some(session_id) = session_id {
        let exists: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM chat_sessions WHERE id = ?1",
                [session_id.as_str()],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;

        if exists == 0 {
            delete_chat_meta(connection, "active_session_id")?;
            return Ok(());
        }

        set_chat_meta(connection, "active_session_id", &session_id)
    } else {
        delete_chat_meta(connection, "active_session_id")
    }
}

fn search_chat_messages(
    connection: &Connection,
    input: &ChatSearchMessagesInput,
) -> Result<Vec<ChatMessageSearchResult>, String> {
    let query = input.query.trim().to_lowercase();

    if query.is_empty() {
        return Ok(Vec::new());
    }

    let include_archived = input.include_archived.unwrap_or(false);
    let limit = normalize_limit(input.limit);
    let offset = normalize_offset(input.offset);
    let pattern = format!("%{}%", escape_like_pattern(&query));
    let mut statement = connection
        .prepare(
            "SELECT
               s.id,
               s.title,
               m.id,
               m.session_id,
               m.parent_id,
               m.role,
               m.content,
               m.include_in_ai_history,
               m.created_at,
               m.provider_id,
               m.model_id,
               m.api_format,
               m.error_code,
               m.endpoint_kind,
               m.base_url_origin,
               m.credential_source,
               m.status_code,
               m.failure_stage
             FROM chat_messages AS m
             INNER JOIN chat_sessions AS s ON s.id = m.session_id
             WHERE (?1 = 1 OR s.archived_at IS NULL)
               AND lower(m.content) LIKE ?2 ESCAPE '\\'
             ORDER BY s.updated_at DESC, m.created_at DESC
             LIMIT ?3 OFFSET ?4",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(
            params![if include_archived { 1 } else { 0 }, pattern, limit, offset],
            |row| {
                Ok(ChatMessageSearchResult {
                    session_id: row.get(0)?,
                    session_title: row.get(1)?,
                    message: read_chat_message_from_offset(row, 2)?,
                })
            },
        )
        .map_err(|error| error.to_string())?;

    collect_rows(rows)
}

fn get_chat_ai_failure_diagnostics(
    connection: &Connection,
    input: &ChatGetAiFailureDiagnosticsInput,
) -> Result<Vec<ChatAiFailureDiagnosticSummary>, String> {
    let include_archived = input.include_archived.unwrap_or(false);
    let limit = normalize_limit(input.limit);
    let offset = normalize_offset(input.offset);
    let mut statement = connection
        .prepare(
            "SELECT
               m.error_code,
               m.provider_id,
               m.model_id,
               m.api_format,
               m.endpoint_kind,
               m.base_url_origin,
               m.credential_source,
               m.status_code,
               m.failure_stage,
               COUNT(*) AS failure_count,
               MAX(m.created_at) AS latest_created_at
             FROM chat_messages AS m
             INNER JOIN chat_sessions AS s ON s.id = m.session_id
             WHERE (?1 = 1 OR s.archived_at IS NULL)
               AND m.error_code IS NOT NULL
               AND trim(m.error_code) != ''
             GROUP BY
               m.error_code,
               m.provider_id,
               m.model_id,
               m.api_format,
               m.endpoint_kind,
               m.base_url_origin,
               m.credential_source,
               m.status_code,
               m.failure_stage
             ORDER BY latest_created_at DESC, failure_count DESC
             LIMIT ?2 OFFSET ?3",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(
            params![if include_archived { 1 } else { 0 }, limit, offset],
            |row| {
                let metadata = sanitize_chat_message_metadata(Some(ChatMessageMetadata {
                    provider_id: row.get(1)?,
                    model_id: row.get(2)?,
                    api_format: row.get(3)?,
                    endpoint_kind: row.get(4)?,
                    base_url_origin: row.get(5)?,
                    credential_source: row.get(6)?,
                    status_code: row.get(7)?,
                    failure_stage: row.get(8)?,
                    error_code: row.get(0)?,
                }))
                .ok_or_else(|| rusqlite::Error::InvalidQuery)?;
                let error_code = metadata
                    .error_code
                    .ok_or_else(|| rusqlite::Error::InvalidQuery)?;

                Ok(ChatAiFailureDiagnosticSummary {
                    error_code,
                    provider_id: metadata.provider_id,
                    model_id: metadata.model_id,
                    api_format: metadata.api_format,
                    endpoint_kind: metadata.endpoint_kind,
                    base_url_origin: metadata.base_url_origin,
                    credential_source: metadata.credential_source,
                    status_code: metadata.status_code,
                    failure_stage: metadata.failure_stage,
                    count: row.get(9)?,
                    latest_created_at: row.get(10)?,
                })
            },
        )
        .map_err(|error| error.to_string())?;

    collect_rows(rows)
}

fn append_chat_action_event(
    connection: &mut Connection,
    input: &ChatAppendActionEventInput,
) -> Result<ChatActionEvent, String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let explicit_id = input.id.as_deref().is_some_and(|id| !id.trim().is_empty());
    let id = if explicit_id {
        sanitize_required_string(
            input.id.as_deref().unwrap_or_default(),
            "Invalid chat action event id",
        )?
    } else {
        create_unique_chat_id(connection, "action-event")?
    };
    let event_kind = sanitize_chat_action_event_kind(&input.event_kind)?;
    let message_id = sanitize_optional_string(input.message_id.as_deref());
    let action_token = sanitize_metadata_value(input.action_token.as_deref());
    let emotion = sanitize_metadata_value(input.emotion.as_deref());
    let status = sanitize_optional_action_event_status(input.status.as_deref())?;
    let error_code = sanitize_metadata_value(input.error_code.as_deref());
    let created_at =
        sanitize_optional_string(input.created_at.as_deref()).unwrap_or_else(current_timestamp);
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;

    ensure_chat_session_exists(&transaction, &session_id)?;
    if let Some(message_id) = message_id.as_deref() {
        ensure_chat_message_exists_in_session(&transaction, &session_id, message_id)?;
    }

    transaction
        .execute(
            "INSERT INTO chat_action_events (
               id,
               session_id,
               message_id,
               event_kind,
               action_token,
               emotion,
               status,
               error_code,
               created_at
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
               session_id = excluded.session_id,
               message_id = excluded.message_id,
               event_kind = excluded.event_kind,
               action_token = excluded.action_token,
               emotion = excluded.emotion,
               status = excluded.status,
               error_code = excluded.error_code,
               created_at = excluded.created_at",
            params![
                id,
                session_id,
                message_id,
                event_kind,
                action_token,
                emotion,
                status,
                error_code,
                created_at,
            ],
        )
        .map_err(|error| error.to_string())?;

    let event = get_chat_action_event(&transaction, &id)?
        .ok_or_else(|| "Appended chat action event could not be read".to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;

    Ok(event)
}

fn list_chat_action_events(
    connection: &Connection,
    input: &ChatListActionEventsInput,
) -> Result<Vec<ChatActionEvent>, String> {
    let session_id = sanitize_optional_string(input.session_id.as_deref());
    let message_id = sanitize_optional_string(input.message_id.as_deref());
    let event_kind = match input.event_kind.as_deref() {
        Some(value) => Some(sanitize_chat_action_event_kind(value)?),
        None => None,
    };
    let limit = normalize_limit(input.limit);
    let offset = normalize_offset(input.offset);
    let mut statement = connection
        .prepare(
            "SELECT
               id,
               session_id,
               message_id,
               event_kind,
               action_token,
               emotion,
               status,
               error_code,
               created_at
             FROM chat_action_events
             WHERE (?1 IS NULL OR session_id = ?1)
               AND (?2 IS NULL OR message_id = ?2)
               AND (?3 IS NULL OR event_kind = ?3)
             ORDER BY created_at ASC, id ASC
             LIMIT ?4 OFFSET ?5",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(
            params![session_id, message_id, event_kind, limit, offset],
            read_chat_action_event,
        )
        .map_err(|error| error.to_string())?;

    collect_rows(rows)
}

fn list_chat_messages_for_session(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<ChatMessage>, String> {
    let mut statement = connection
        .prepare(
            "SELECT
               id,
               session_id,
               parent_id,
               role,
               content,
               include_in_ai_history,
               created_at,
               provider_id,
               model_id,
               api_format,
               error_code,
               endpoint_kind,
               base_url_origin,
               credential_source,
               status_code,
               failure_stage
             FROM chat_messages
             WHERE session_id = ?1
             ORDER BY created_at ASC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([session_id], |row| read_chat_message_from_offset(row, 0))
        .map_err(|error| error.to_string())?;

    let mut messages = collect_rows(rows)?;
    attach_chat_message_attachments(connection, &mut messages)?;

    Ok(messages)
}

fn get_chat_message(
    connection: &Connection,
    message_id: &str,
) -> Result<Option<ChatMessage>, String> {
    let mut message = connection
        .query_row(
            "SELECT
               id,
               session_id,
               parent_id,
               role,
               content,
               include_in_ai_history,
               created_at,
               provider_id,
               model_id,
               api_format,
               error_code,
               endpoint_kind,
               base_url_origin,
               credential_source,
               status_code,
               failure_stage
             FROM chat_messages
             WHERE id = ?1",
            [message_id],
            |row| read_chat_message_from_offset(row, 0),
        )
        .optional()
        .map_err(|error| error.to_string())?;

    if let Some(message) = message.as_mut() {
        message.attachments = list_chat_attachments_for_message(connection, &message.id)?;
    }

    Ok(message)
}

fn get_chat_action_event(
    connection: &Connection,
    event_id: &str,
) -> Result<Option<ChatActionEvent>, String> {
    connection
        .query_row(
            "SELECT
               id,
               session_id,
               message_id,
               event_kind,
               action_token,
               emotion,
               status,
               error_code,
               created_at
             FROM chat_action_events
             WHERE id = ?1",
            [event_id],
            read_chat_action_event,
        )
        .optional()
        .map_err(|error| error.to_string())
}

fn attach_chat_message_attachments(
    connection: &Connection,
    messages: &mut [ChatMessage],
) -> Result<(), String> {
    for message in messages {
        message.attachments = list_chat_attachments_for_message(connection, &message.id)?;
    }

    Ok(())
}

fn list_chat_attachments_for_message(
    connection: &Connection,
    message_id: &str,
) -> Result<Vec<ChatMessageAttachment>, String> {
    let mut statement = connection
        .prepare(
            "SELECT
               id,
               session_id,
               message_id,
               kind,
               media_type,
               display_name,
               size_bytes,
               width,
               height,
               storage_ref,
               created_at
             FROM chat_attachments
             WHERE message_id = ?1
             ORDER BY created_at ASC, id ASC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([message_id], read_chat_attachment)
        .map_err(|error| error.to_string())?;

    collect_rows(rows)
}

fn replace_chat_message_attachments(
    connection: &Connection,
    session_id: &str,
    message_id: &str,
    attachments: &[ChatMessageAttachment],
) -> Result<(), String> {
    connection
        .execute(
            "DELETE FROM chat_attachments WHERE message_id = ?1",
            [message_id],
        )
        .map_err(|error| error.to_string())?;

    for attachment in attachments {
        if attachment.session_id != session_id || attachment.message_id != message_id {
            return Err("Invalid chat attachment message binding".to_string());
        }

        connection
            .execute(
                "INSERT INTO chat_attachments (
                   id,
                   session_id,
                   message_id,
                   kind,
                   media_type,
                   display_name,
                   size_bytes,
                   width,
                   height,
                   storage_ref,
                   created_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    attachment.id,
                    attachment.session_id,
                    attachment.message_id,
                    attachment.kind,
                    attachment.media_type,
                    attachment.display_name,
                    attachment.size_bytes,
                    attachment.width,
                    attachment.height,
                    attachment.storage_ref,
                    attachment.created_at,
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    Ok(())
}

fn ensure_chat_session_exists(connection: &Connection, session_id: &str) -> Result<(), String> {
    let count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM chat_sessions WHERE id = ?1",
            [session_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;

    if count == 0 {
        Err(format!("Chat session not found: {session_id}"))
    } else {
        Ok(())
    }
}

fn ensure_chat_message_id_available_for_session(
    connection: &Connection,
    message_id: &str,
    session_id: &str,
) -> Result<(), String> {
    let existing_session_id = connection
        .query_row(
            "SELECT session_id FROM chat_messages WHERE id = ?1",
            [message_id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;

    match existing_session_id {
        Some(existing_session_id) if existing_session_id != session_id => Err(format!(
            "Chat message id already belongs to another session: {message_id}"
        )),
        _ => Ok(()),
    }
}

fn ensure_chat_message_exists_in_session(
    connection: &Connection,
    session_id: &str,
    message_id: &str,
) -> Result<(), String> {
    let count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM chat_messages WHERE session_id = ?1 AND id = ?2",
            params![session_id, message_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;

    if count == 0 {
        Err(format!(
            "Chat message not found in session {session_id}: {message_id}"
        ))
    } else {
        Ok(())
    }
}

fn read_chat_session_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<ChatSessionSummary> {
    Ok(ChatSessionSummary {
        id: row.get(0)?,
        title: row.get(1)?,
        title_source: row.get(2)?,
        title_generated_at: row.get(3)?,
        title_generation_model_id: row.get(4)?,
        title_generation_error_code: row.get(5)?,
        suite_id: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
        current_message_id: row.get(9)?,
        archived_at: row.get(10)?,
        message_count: row.get(11)?,
        preview: row.get(12)?,
    })
}

fn read_chat_message_from_offset(
    row: &rusqlite::Row<'_>,
    offset: usize,
) -> rusqlite::Result<ChatMessage> {
    let provider_id: Option<String> = row.get(offset + 7)?;
    let model_id: Option<String> = row.get(offset + 8)?;
    let api_format: Option<String> = row.get(offset + 9)?;
    let error_code: Option<String> = row.get(offset + 10)?;
    let endpoint_kind: Option<String> = row.get(offset + 11)?;
    let base_url_origin: Option<String> = row.get(offset + 12)?;
    let credential_source: Option<String> = row.get(offset + 13)?;
    let status_code: Option<i64> = row.get(offset + 14)?;
    let failure_stage: Option<String> = row.get(offset + 15)?;
    let metadata = sanitize_chat_message_metadata(Some(ChatMessageMetadata {
        provider_id,
        model_id,
        api_format,
        error_code,
        endpoint_kind,
        base_url_origin,
        credential_source,
        status_code,
        failure_stage,
    }));

    Ok(ChatMessage {
        id: row.get(offset)?,
        session_id: row.get(offset + 1)?,
        parent_id: row.get(offset + 2)?,
        role: row.get(offset + 3)?,
        content: row.get(offset + 4)?,
        include_in_ai_history: row.get::<_, i64>(offset + 5)? != 0,
        created_at: row.get(offset + 6)?,
        metadata,
        attachments: Vec::new(),
    })
}

fn read_chat_attachment(row: &rusqlite::Row<'_>) -> rusqlite::Result<ChatMessageAttachment> {
    Ok(ChatMessageAttachment {
        id: row.get(0)?,
        session_id: row.get(1)?,
        message_id: row.get(2)?,
        kind: row.get(3)?,
        media_type: row.get(4)?,
        display_name: row.get(5)?,
        size_bytes: row.get(6)?,
        width: row.get(7)?,
        height: row.get(8)?,
        storage_ref: row.get(9)?,
        created_at: row.get(10)?,
    })
}

fn read_chat_action_event(row: &rusqlite::Row<'_>) -> rusqlite::Result<ChatActionEvent> {
    Ok(ChatActionEvent {
        id: row.get(0)?,
        session_id: row.get(1)?,
        message_id: row.get(2)?,
        event_kind: row.get(3)?,
        action_token: row.get(4)?,
        emotion: row.get(5)?,
        status: row.get(6)?,
        error_code: row.get(7)?,
        created_at: row.get(8)?,
    })
}

fn get_chat_meta(connection: &Connection, key: &str) -> Result<Option<String>, String> {
    connection
        .query_row("SELECT value FROM chat_meta WHERE key = ?1", [key], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|error| error.to_string())
}

fn set_chat_meta(connection: &Connection, key: &str, value: &str) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO chat_meta (key, value, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at",
            [key, value],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn delete_chat_meta(connection: &Connection, key: &str) -> Result<(), String> {
    connection
        .execute("DELETE FROM chat_meta WHERE key = ?1", [key])
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn create_unique_chat_id(connection: &Connection, prefix: &str) -> Result<String, String> {
    let random_hex: String = connection
        .query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    let timestamp = chrono::Utc::now().format("%Y%m%dT%H%M%S%3fZ").to_string();

    Ok(format!("{prefix}-{timestamp}-{random_hex}"))
}

fn collect_rows<T>(
    rows: rusqlite::MappedRows<'_, impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>>,
) -> Result<Vec<T>, String> {
    rows.collect::<rusqlite::Result<Vec<T>>>()
        .map_err(|error| error.to_string())
}

fn sanitize_required_string(value: &str, error_message: &str) -> Result<String, String> {
    sanitize_optional_string(Some(value)).ok_or_else(|| error_message.to_string())
}

fn sanitize_optional_string(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

fn sanitize_chat_message_role(role: &str) -> Result<String, String> {
    match role {
        "user" | "assistant" | "system" => Ok(role.to_string()),
        _ => Err("Invalid chat message role".to_string()),
    }
}

fn sanitize_chat_session_title_source(value: Option<&str>) -> Option<String> {
    match sanitize_optional_string(value).as_deref() {
        Some("default") => Some("default".to_string()),
        Some("first-user-message") => Some("first-user-message".to_string()),
        Some("ai-generated") => Some("ai-generated".to_string()),
        Some("user-renamed") => Some("user-renamed".to_string()),
        _ => None,
    }
}

fn infer_chat_session_title_source(title: &str, title_source: Option<&str>) -> String {
    sanitize_chat_session_title_source(title_source).unwrap_or_else(|| {
        if title.trim().is_empty() || title.trim() == "未命名会话" {
            "default".to_string()
        } else {
            "user-renamed".to_string()
        }
    })
}

fn sanitize_chat_action_event_kind(event_kind: &str) -> Result<String, String> {
    match event_kind {
        "pet-action-suggested" | "pet-emotion-suggested" => Ok(event_kind.to_string()),
        _ => Err("Invalid chat action event kind".to_string()),
    }
}

fn sanitize_optional_action_event_status(status: Option<&str>) -> Result<Option<String>, String> {
    let status = match sanitize_optional_string(status) {
        Some(status) => status,
        None => return Ok(None),
    };

    match status.as_str() {
        "suggested" | "accepted" | "fallback" | "rejected" | "failed" => Ok(Some(status)),
        _ => Err("Invalid chat action event status".to_string()),
    }
}

fn sanitize_chat_message_metadata(
    metadata: Option<ChatMessageMetadata>,
) -> Option<ChatMessageMetadata> {
    let metadata = metadata?;
    let sanitized = ChatMessageMetadata {
        provider_id: sanitize_metadata_value(metadata.provider_id.as_deref()),
        model_id: sanitize_metadata_value(metadata.model_id.as_deref()),
        api_format: sanitize_metadata_value(metadata.api_format.as_deref()),
        error_code: sanitize_metadata_value(metadata.error_code.as_deref()),
        endpoint_kind: sanitize_metadata_value(metadata.endpoint_kind.as_deref()),
        base_url_origin: sanitize_metadata_base_url_origin(metadata.base_url_origin.as_deref()),
        credential_source: sanitize_metadata_value(metadata.credential_source.as_deref()),
        status_code: sanitize_metadata_status_code(metadata.status_code),
        failure_stage: sanitize_metadata_value(metadata.failure_stage.as_deref()),
    };

    if sanitized.provider_id.is_some()
        || sanitized.model_id.is_some()
        || sanitized.api_format.is_some()
        || sanitized.error_code.is_some()
        || sanitized.endpoint_kind.is_some()
        || sanitized.base_url_origin.is_some()
        || sanitized.credential_source.is_some()
        || sanitized.status_code.is_some()
        || sanitized.failure_stage.is_some()
    {
        Some(sanitized)
    } else {
        None
    }
}

fn sanitize_chat_message_attachments(
    attachments: &[ChatAppendMessageAttachmentInput],
    session_id: &str,
    message_id: &str,
    fallback_created_at: &str,
) -> Result<Vec<ChatMessageAttachment>, String> {
    if attachments.len() > 4 {
        return Err("Too many chat attachments".to_string());
    }

    attachments
        .iter()
        .enumerate()
        .map(|(index, attachment)| {
            sanitize_chat_message_attachment(
                attachment,
                session_id,
                message_id,
                fallback_created_at,
                index,
            )
        })
        .collect()
}

fn sanitize_chat_message_attachment(
    attachment: &ChatAppendMessageAttachmentInput,
    session_id: &str,
    message_id: &str,
    fallback_created_at: &str,
    index: usize,
) -> Result<ChatMessageAttachment, String> {
    let id = sanitize_optional_string(attachment.id.as_deref())
        .unwrap_or_else(|| format!("attachment-{message_id}-{}", index + 1));
    let kind = sanitize_chat_attachment_kind(&attachment.kind)?;
    let media_type = sanitize_chat_attachment_media_type(&attachment.media_type)?;
    let display_name = sanitize_chat_attachment_display_name(&attachment.display_name);
    let size_bytes = sanitize_chat_attachment_size(attachment.size_bytes)?;
    let width = sanitize_optional_positive_i64(attachment.width);
    let height = sanitize_optional_positive_i64(attachment.height);
    let data_url = sanitize_chat_attachment_data_url(attachment.data_url.as_deref(), &media_type);
    let storage_ref = sanitize_chat_attachment_storage_ref(
        attachment.storage_ref.as_deref(),
        data_url.as_deref(),
        session_id,
        &id,
        &media_type,
    )?;
    let created_at = sanitize_optional_string(attachment.created_at.as_deref())
        .unwrap_or_else(|| fallback_created_at.to_string());

    Ok(ChatMessageAttachment {
        id,
        session_id: session_id.to_string(),
        message_id: message_id.to_string(),
        kind,
        media_type,
        display_name,
        size_bytes,
        width,
        height,
        storage_ref,
        created_at,
    })
}

fn sanitize_chat_attachment_kind(kind: &str) -> Result<String, String> {
    match kind {
        "image" => Ok(kind.to_string()),
        _ => Err("Invalid chat attachment kind".to_string()),
    }
}

fn sanitize_chat_attachment_media_type(media_type: &str) -> Result<String, String> {
    match media_type {
        "image/png" | "image/jpeg" | "image/webp" => Ok(media_type.to_string()),
        _ => Err("Invalid chat attachment media type".to_string()),
    }
}

fn sanitize_chat_attachment_display_name(display_name: &str) -> String {
    let display_name =
        sanitize_optional_string(Some(display_name)).unwrap_or_else(|| "未命名图片".to_string());
    let without_path = display_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("未命名图片")
        .trim();

    if without_path.is_empty() {
        "未命名图片".to_string()
    } else {
        without_path.chars().take(120).collect()
    }
}

fn sanitize_chat_attachment_size(size_bytes: i64) -> Result<i64, String> {
    if size_bytes > 0 && size_bytes <= 5 * 1024 * 1024 {
        Ok(size_bytes)
    } else {
        Err("Invalid chat attachment size".to_string())
    }
}

fn sanitize_optional_positive_i64(value: Option<i64>) -> Option<i64> {
    value.filter(|value| *value > 0)
}

fn sanitize_chat_attachment_data_url(data_url: Option<&str>, media_type: &str) -> Option<String> {
    let data_url = sanitize_optional_string(data_url)?;
    let prefix = format!("data:{media_type};base64,");

    if data_url.starts_with(&prefix) {
        Some(data_url)
    } else {
        None
    }
}

fn decode_chat_attachment_data_url(data_url: &str, media_type: &str) -> Result<Vec<u8>, String> {
    let data_url = sanitize_required_string(data_url, "Invalid chat attachment data URL")?;
    let prefix = format!("data:{media_type};base64,");

    if !data_url.starts_with(&prefix) {
        return Err("Invalid chat attachment data URL".to_string());
    }

    let payload = &data_url[prefix.len()..];
    if payload.is_empty() || payload.len() > CHAT_ATTACHMENT_MAX_BYTES * 2 {
        return Err("Invalid chat attachment data URL".to_string());
    }

    let bytes = general_purpose::STANDARD
        .decode(payload)
        .map_err(|_| "Invalid chat attachment data URL".to_string())?;

    if bytes.is_empty() || bytes.len() > CHAT_ATTACHMENT_MAX_BYTES {
        return Err("Invalid chat attachment payload".to_string());
    }

    Ok(bytes)
}

fn sanitize_chat_attachment_storage_ref(
    storage_ref: Option<&str>,
    data_url: Option<&str>,
    session_id: &str,
    attachment_id: &str,
    media_type: &str,
) -> Result<String, String> {
    let candidate = sanitize_optional_string(storage_ref);

    if let Some(candidate) = candidate {
        if candidate.starts_with('/')
            || candidate.starts_with("~/")
            || candidate.contains('\\')
            || candidate.contains("://")
            || candidate.starts_with("data:")
        {
            return create_chat_attachment_storage_ref(session_id, attachment_id, media_type);
        }

        if candidate.starts_with("chat/attachments/")
            && candidate.chars().all(|character| {
                character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-' | '/')
            })
        {
            return Ok(candidate);
        }
    }

    if data_url.is_some() {
        return create_chat_attachment_storage_ref(session_id, attachment_id, media_type);
    }

    Err("Invalid chat attachment storage ref".to_string())
}

fn create_chat_attachment_storage_ref(
    session_id: &str,
    attachment_id: &str,
    media_type: &str,
) -> Result<String, String> {
    let extension = match media_type {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        _ => return Err("Invalid chat attachment media type".to_string()),
    };
    let safe_session_id = sanitize_storage_ref_segment(session_id)?;
    let safe_attachment_id = sanitize_storage_ref_segment(attachment_id)?;

    Ok(format!(
        "chat/attachments/{safe_session_id}/{safe_attachment_id}.{extension}"
    ))
}

fn sanitize_storage_ref_segment(value: &str) -> Result<String, String> {
    let value = sanitize_required_string(value, "Invalid chat attachment storage ref")?;

    if value
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-'))
    {
        Ok(value)
    } else {
        Err("Invalid chat attachment storage ref".to_string())
    }
}

fn is_safe_chat_attachment_storage_ref(storage_ref: &str) -> bool {
    if storage_ref.is_empty() || storage_ref.len() > 512 || storage_ref.contains('\0') {
        return false;
    }

    let candidate = Path::new(storage_ref);
    if candidate.is_absolute() {
        return false;
    }

    let mut components = candidate.components();
    if !matches!(components.next(), Some(Component::Normal(value)) if value == "chat") {
        return false;
    }
    if !matches!(components.next(), Some(Component::Normal(value)) if value == "attachments") {
        return false;
    }

    let mut remaining_count = 0;
    for component in components {
        match component {
            Component::Normal(_) => remaining_count += 1,
            _ => return false,
        }
    }

    remaining_count == 2
        && matches!(
            candidate
                .extension()
                .and_then(|extension| extension.to_str()),
            Some("png" | "jpg" | "webp")
        )
}

fn resolve_chat_attachment_write_path(root: &Path, storage_ref: &str) -> Result<PathBuf, String> {
    if !is_safe_chat_attachment_storage_ref(storage_ref) {
        return Err("Invalid chat attachment storage ref".to_string());
    }

    let path = root.join(strip_chat_storage_ref_prefix(storage_ref)?);
    ensure_path_inside_root(root, &path)?;
    Ok(path)
}

fn resolve_chat_attachment_read_path(root: &Path, storage_ref: &str) -> Result<PathBuf, String> {
    let path = resolve_chat_attachment_write_path(root, storage_ref)?;

    if !path.exists() {
        return Err("Chat attachment file not found".to_string());
    }

    Ok(path)
}

fn strip_chat_storage_ref_prefix(storage_ref: &str) -> Result<&str, String> {
    storage_ref
        .strip_prefix("chat/")
        .ok_or_else(|| "Invalid chat attachment storage ref".to_string())
}

fn ensure_path_inside_root(root: &Path, path: &Path) -> Result<(), String> {
    let canonical_root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid chat attachment parent".to_string())?;
    let canonical_parent = parent
        .canonicalize()
        .unwrap_or_else(|_| parent.to_path_buf());

    if canonical_parent.starts_with(&canonical_root) {
        Ok(())
    } else {
        Err("Invalid chat attachment path".to_string())
    }
}

fn sanitize_metadata_value(value: Option<&str>) -> Option<String> {
    let value = sanitize_optional_string(value)?;
    let lower = value.to_ascii_lowercase();
    let contains_secret_marker = [
        "authorization",
        "bearer",
        "x-api-key",
        "api_key=",
        "api-key:",
        "secret=",
        "token=",
        "cookie:",
        "set-cookie",
        "sk-",
    ]
    .iter()
    .any(|marker| lower.contains(marker));

    if value.len() > 64
        || contains_secret_marker
        || value.starts_with('/')
        || value.starts_with("~/")
        || value.contains('\\')
        || value.contains("://")
        || !value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-' | '/')
        })
    {
        None
    } else {
        Some(value)
    }
}

fn sanitize_metadata_base_url_origin(value: Option<&str>) -> Option<String> {
    let value = sanitize_optional_string(value)?;
    let lower = value.to_ascii_lowercase();
    let contains_secret_marker = [
        "authorization",
        "bearer",
        "x-api-key",
        "api_key=",
        "api-key:",
        "secret=",
        "token=",
        "cookie:",
        "set-cookie",
        "sk-",
    ]
    .iter()
    .any(|marker| lower.contains(marker));

    if value.len() > 96
        || contains_secret_marker
        || value.contains('?')
        || value.contains('#')
        || value.contains('\\')
        || value.starts_with('/')
        || value.starts_with("~/")
        || !value.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, ':' | '/' | '.' | '_' | '-')
        })
    {
        None
    } else {
        Some(value)
    }
}

fn sanitize_metadata_status_code(value: Option<i64>) -> Option<i64> {
    value.filter(|value| *value > 0 && *value <= i64::from(u16::MAX))
}

fn normalize_limit(limit: Option<i64>) -> i64 {
    limit.unwrap_or(50).clamp(0, 500)
}

fn normalize_offset(offset: Option<i64>) -> i64 {
    offset.unwrap_or(0).max(0)
}

fn current_timestamp() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn escape_like_pattern(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn run_chat_database_migrations(connection: &mut Connection) -> Result<(), String> {
    let current_version = read_chat_database_schema_version(connection)?;

    if current_version > CHAT_DATABASE_SCHEMA_VERSION {
        return Err(format!(
            "Chat database schema version {current_version} is newer than supported version {CHAT_DATABASE_SCHEMA_VERSION}",
        ));
    }

    for version in (current_version + 1)..=CHAT_DATABASE_SCHEMA_VERSION {
        let migration_index = usize::try_from(version - 1)
            .map_err(|_| "Invalid chat database migration index".to_string())?;
        let migration = CHAT_DATABASE_MIGRATIONS
            .get(migration_index)
            .ok_or_else(|| format!("Missing chat database migration for version {version}"))?;
        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;

        transaction
            .execute_batch(migration)
            .map_err(|error| error.to_string())?;
        write_chat_database_schema_version(&transaction, version)?;
        transaction.commit().map_err(|error| error.to_string())?;
    }

    Ok(())
}

fn read_chat_database_schema_version(connection: &Connection) -> Result<i64, String> {
    let table_exists: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'chat_meta'",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;

    if table_exists == 0 {
        return Ok(0);
    }

    let value = connection.query_row(
        "SELECT value FROM chat_meta WHERE key = ?1",
        [CHAT_DATABASE_SCHEMA_VERSION_KEY],
        |row| row.get::<_, String>(0),
    );

    match value {
        Ok(value) => value
            .parse::<i64>()
            .map_err(|_| "Invalid chat database schema version marker".to_string()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(0),
        Err(error) => Err(error.to_string()),
    }
}

fn write_chat_database_schema_version(connection: &Connection, version: i64) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO chat_meta (key, value, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at",
            [CHAT_DATABASE_SCHEMA_VERSION_KEY, &version.to_string()],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn create_test_root() -> std::path::PathBuf {
        let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
        let unique_name = format!(
            "z-pet-chat-db-test-{}-{}-{}",
            std::process::id(),
            counter,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("system time should be after unix epoch")
                .as_nanos()
        );
        let root = std::env::temp_dir().join(unique_name);
        fs::create_dir_all(&root).expect("test root should be created");
        root
    }

    fn chat_create_session_input(
        id: Option<&str>,
        title: Option<&str>,
        suite_id: Option<&str>,
        created_at: &str,
    ) -> ChatCreateSessionInput {
        ChatCreateSessionInput {
            id: id.map(ToOwned::to_owned),
            title: title.map(ToOwned::to_owned),
            title_source: None,
            title_generated_at: None,
            title_generation_model_id: None,
            title_generation_error_code: None,
            suite_id: suite_id.map(ToOwned::to_owned),
            created_at: Some(created_at.to_string()),
        }
    }

    #[test]
    fn initializes_chat_database_schema_and_version_marker() {
        let root = create_test_root();
        let database_path = root.join("chat").join("chat.sqlite");

        let status = initialize_chat_database_at_path(&database_path)
            .expect("chat database should initialize");

        assert_eq!(status.path, database_path.to_string_lossy());
        assert_eq!(status.schema_version, CHAT_DATABASE_SCHEMA_VERSION);
        assert!(database_path.exists());

        let connection = Connection::open(&database_path).expect("database should open");
        let schema_version = read_chat_database_schema_version(&connection)
            .expect("schema version should be readable");
        let session_table_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'chat_sessions'",
                [],
                |row| row.get(0),
            )
            .expect("session table query should succeed");
        let messages_table_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'chat_messages'",
                [],
                |row| row.get(0),
            )
            .expect("message table query should succeed");

        assert_eq!(schema_version, CHAT_DATABASE_SCHEMA_VERSION);
        assert_eq!(session_table_count, 1);
        assert_eq!(messages_table_count, 1);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn initialization_is_idempotent_and_preserves_existing_rows() {
        let root = create_test_root();
        let database_path = root.join("chat").join("chat.sqlite");

        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        {
            let connection = Connection::open(&database_path).expect("database should open");
            connection
                .execute(
                    "INSERT INTO chat_sessions (id, title, title_source, created_at, updated_at)
					 VALUES (?1, ?2, ?3, ?4, ?4)",
                    [
                        "session-1",
                        "保留会话",
                        "user-renamed",
                        "2026-05-25T01:00:00.000Z",
                    ],
                )
                .expect("session row should insert");
        }

        initialize_chat_database_at_path(&database_path)
            .expect("chat database should re-initialize");

        let connection = Connection::open(&database_path).expect("database should open");
        let session_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM chat_sessions", [], |row| row.get(0))
            .expect("session count should be readable");

        assert_eq!(session_count, 1);
        let title_source = connection
            .query_row(
                "SELECT title_source FROM chat_sessions WHERE id = 'session-1'",
                [],
                |row| row.get::<_, String>(0),
            )
            .expect("title source should read");
        assert_eq!(title_source, "user-renamed");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_newer_schema_versions() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        let connection = Connection::open(&database_path).expect("database should open");

        connection
            .execute_batch(CHAT_DATABASE_MIGRATIONS[0])
            .expect("schema should be created");
        write_chat_database_schema_version(&connection, CHAT_DATABASE_SCHEMA_VERSION + 1)
            .expect("future schema marker should be written");
        drop(connection);

        let result = initialize_chat_database_at_path(&database_path);

        assert!(result.is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn migration_infers_title_source_for_legacy_sessions() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        let connection = Connection::open(&database_path).expect("database should open");

        connection
            .execute_batch(CHAT_DATABASE_MIGRATIONS[0])
            .expect("v1 schema should be created");
        connection
            .execute(
                "INSERT INTO chat_sessions (id, title, created_at, updated_at)
				 VALUES (?1, ?2, ?3, ?4)",
                [
                    "session-1",
                    "保留会话",
                    "2026-05-25T01:00:00.000Z",
                    "2026-05-25T01:00:00.000Z",
                ],
            )
            .expect("legacy titled session should insert");
        connection
            .execute(
                "INSERT INTO chat_sessions (id, title, created_at, updated_at)
				 VALUES (?1, ?2, ?3, ?4)",
                [
                    "session-2",
                    "未命名会话",
                    "2026-05-25T02:00:00.000Z",
                    "2026-05-25T02:00:00.000Z",
                ],
            )
            .expect("legacy default session should insert");
        write_chat_database_schema_version(&connection, 1)
            .expect("v1 schema marker should be written");
        drop(connection);

        initialize_chat_database_at_path(&database_path).expect("chat database should migrate");
        let connection = Connection::open(&database_path).expect("database should open");
        let rows = connection
            .prepare("SELECT id, title_source FROM chat_sessions ORDER BY id")
            .expect("title sources should prepare")
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .expect("title sources should query")
            .collect::<rusqlite::Result<Vec<_>>>()
            .expect("title sources should collect");

        assert_eq!(
            rows,
            vec![
                ("session-1".to_string(), "user-renamed".to_string()),
                ("session-2".to_string(), "default".to_string()),
            ],
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn chat_session_crud_round_trips_through_sqlite() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        let first_session = create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("  第一段对话  "),
                Some(" suite-1 "),
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("first session should be created");
        let second_session = create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-2"),
                Some("第二段对话"),
                None,
                "2026-05-25T02:00:00.000Z",
            ),
        )
        .expect("second session should be created");

        assert_eq!(first_session.title, "第一段对话");
        assert_eq!(first_session.suite_id.as_deref(), Some("suite-1"));
        assert_eq!(second_session.id, "session-2");
        assert_eq!(
            get_chat_meta(&connection, "active_session_id")
                .expect("active session should be readable")
                .as_deref(),
            Some("session-1")
        );

        let summaries = list_chat_sessions(
            &connection,
            &ChatListSessionsInput {
                limit: None,
                offset: None,
                include_archived: None,
            },
        )
        .expect("sessions should list");

        assert_eq!(
            summaries
                .iter()
                .map(|session| session.id.as_str())
                .collect::<Vec<_>>(),
            vec!["session-2", "session-1"]
        );

        rename_chat_session(
            &connection,
            &ChatRenameSessionInput {
                session_id: "session-1".to_string(),
                title: " 改名后的对话 ".to_string(),
                updated_at: Some("2026-05-25T03:00:00.000Z".to_string()),
            },
        )
        .expect("session should rename");

        let renamed_session = get_chat_session(&connection, "session-1")
            .expect("session read should succeed")
            .expect("session should exist");

        assert_eq!(renamed_session.title, "改名后的对话");
        assert_eq!(renamed_session.updated_at, "2026-05-25T03:00:00.000Z");

        delete_chat_session(&mut connection, "session-1").expect("session should delete");

        assert!(get_chat_session(&connection, "session-1")
            .expect("session read should succeed")
            .is_none());
        assert!(get_chat_meta(&connection, "active_session_id")
            .expect("active session should be readable")
            .is_none());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn conditional_session_title_updates_respect_title_source() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        create_chat_session(
            &mut connection,
            &ChatCreateSessionInput {
                id: Some("session-1".to_string()),
                title: None,
                title_source: Some("default".to_string()),
                title_generated_at: None,
                title_generation_model_id: None,
                title_generation_error_code: None,
                suite_id: None,
                created_at: Some("2026-05-25T01:00:00.000Z".to_string()),
            },
        )
        .expect("session should create");
        let applied = update_chat_session_title(
            &connection,
            &ChatUpdateSessionTitleInput {
                session_id: "session-1".to_string(),
                title: "第一条消息标题".to_string(),
                title_source: "first-user-message".to_string(),
                updated_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                title_generated_at: None,
                title_generation_model_id: None,
                title_generation_error_code: None,
                expected_title_sources: Some(vec!["default".to_string()]),
                expected_updated_at: Some("2026-05-25T01:00:00.000Z".to_string()),
            },
        )
        .expect("automatic title should update");

        assert!(applied.applied);
        assert_eq!(
            applied
                .session
                .as_ref()
                .map(|session| session.title.as_str()),
            Some("第一条消息标题"),
        );
        assert_eq!(
            applied
                .session
                .as_ref()
                .map(|session| session.title_source.as_str()),
            Some("first-user-message"),
        );

        rename_chat_session(
            &connection,
            &ChatRenameSessionInput {
                session_id: "session-1".to_string(),
                title: "用户标题".to_string(),
                updated_at: Some("2026-05-25T01:02:00.000Z".to_string()),
            },
        )
        .expect("user rename should update");
        let blocked = update_chat_session_title(
            &connection,
            &ChatUpdateSessionTitleInput {
                session_id: "session-1".to_string(),
                title: "自动标题不该覆盖".to_string(),
                title_source: "first-user-message".to_string(),
                updated_at: Some("2026-05-25T01:03:00.000Z".to_string()),
                title_generated_at: None,
                title_generation_model_id: None,
                title_generation_error_code: None,
                expected_title_sources: Some(vec![
                    "default".to_string(),
                    "first-user-message".to_string(),
                ]),
                expected_updated_at: None,
            },
        )
        .expect("automatic title should be skipped");

        assert!(!blocked.applied);
        assert_eq!(
            blocked
                .session
                .as_ref()
                .map(|session| session.title.as_str()),
            Some("用户标题"),
        );
        assert_eq!(
            blocked
                .session
                .as_ref()
                .map(|session| session.title_source.as_str()),
            Some("user-renamed"),
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn chat_message_crud_preserves_metadata_and_branch_pointers() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("分支对话"),
                None,
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("session should be created");
        let user_message = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "user".to_string(),
                content: "今天继续做数据库底座。".to_string(),
                include_in_ai_history: None,
                created_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("user message should append");
        let assistant_message = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-2".to_string()),
                session_id: "session-1".to_string(),
                parent_id: Some(user_message.id.clone()),
                role: "assistant".to_string(),
                content: "收到，我们先把 repository contract 稳住。".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:02:00.000Z".to_string()),
                metadata: Some(ChatMessageMetadata {
                    provider_id: Some(" openai-compatible ".to_string()),
                    model_id: Some("gpt-5.5".to_string()),
                    api_format: Some("openai-chat-completions".to_string()),
                    error_code: Some("".to_string()),
                    ..Default::default()
                }),
                attachments: None,
            },
        )
        .expect("assistant message should append");

        assert_eq!(assistant_message.parent_id.as_deref(), Some("message-1"));
        assert_eq!(
            assistant_message
                .metadata
                .as_ref()
                .and_then(|metadata| metadata.provider_id.as_deref()),
            Some("openai-compatible")
        );

        let updated_message = update_chat_message_content(
            &mut connection,
            &ChatUpdateMessageContentInput {
                session_id: "session-1".to_string(),
                message_id: assistant_message.id.clone(),
                content: "收到，我们先把 repository contract 和 schema registry 稳住。".to_string(),
                updated_at: Some("2026-05-25T01:03:00.000Z".to_string()),
                metadata: None,
            },
        )
        .expect("message update should succeed")
        .expect("message should exist");

        assert_eq!(
            updated_message.content,
            "收到，我们先把 repository contract 和 schema registry 稳住。"
        );
        assert_eq!(
            updated_message
                .metadata
                .as_ref()
                .and_then(|metadata| metadata.model_id.as_deref()),
            Some("gpt-5.5")
        );

        set_chat_current_message(
            &mut connection,
            &ChatSetCurrentMessageInput {
                session_id: "session-1".to_string(),
                message_id: Some("message-1".to_string()),
                updated_at: Some("2026-05-25T01:04:00.000Z".to_string()),
            },
        )
        .expect("current message should update");

        let session = get_chat_session(&connection, "session-1")
            .expect("session read should succeed")
            .expect("session should exist");
        let summaries = list_chat_sessions(
            &connection,
            &ChatListSessionsInput {
                limit: None,
                offset: None,
                include_archived: None,
            },
        )
        .expect("sessions should list");

        assert_eq!(session.current_message_id.as_deref(), Some("message-1"));
        assert_eq!(session.messages.len(), 2);
        assert_eq!(summaries[0].message_count, 2);
        assert_eq!(
            summaries[0].preview.as_deref(),
            Some("收到，我们先把 repository contract 和 schema registry 稳住。")
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn chat_image_attachments_round_trip_without_base64_or_absolute_storage_ref() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("图片对话"),
                None,
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("session should be created");
        let message = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "user".to_string(),
                content: "看看这张图。".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                metadata: None,
                attachments: Some(vec![ChatAppendMessageAttachmentInput {
                    id: Some("attachment-1".to_string()),
                    kind: "image".to_string(),
                    media_type: "image/png".to_string(),
                    display_name: " /Users/qzq/Desktop/sketch.png ".to_string(),
                    size_bytes: 2048,
                    width: Some(640),
                    height: Some(480),
                    storage_ref: Some("/Users/qzq/Desktop/sketch.png".to_string()),
                    data_url: Some("data:image/png;base64,PREVIEW".to_string()),
                    created_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                }]),
            },
        )
        .expect("message with attachment should append");
        let session = get_chat_session(&connection, "session-1")
            .expect("session read should succeed")
            .expect("session should exist");
        let stored_attachment_payload: String = connection
            .query_row(
                "SELECT group_concat(storage_ref, '|') FROM chat_attachments",
                [],
                |row| row.get(0),
            )
            .expect("attachment refs should read");

        assert_eq!(message.attachments.len(), 1);
        assert_eq!(message.attachments[0].display_name, "sketch.png");
        assert_eq!(
            message.attachments[0].storage_ref,
            "chat/attachments/session-1/attachment-1.png"
        );
        assert_eq!(session.messages[0].attachments[0].width, Some(640));
        assert!(!stored_attachment_payload.contains("/Users/qzq/Desktop"));
        assert!(!stored_attachment_payload.contains("data:image"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn generated_chat_ids_are_unique_and_do_not_scan_existing_rows() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        let first_session = create_chat_session(
            &mut connection,
            &chat_create_session_input(None, Some("自动 id 1"), None, "2026-05-25T01:00:00.000Z"),
        )
        .expect("first generated session should be created");
        let second_session = create_chat_session(
            &mut connection,
            &chat_create_session_input(None, Some("自动 id 2"), None, "2026-05-25T01:01:00.000Z"),
        )
        .expect("second generated session should be created");

        assert_ne!(first_session.id, second_session.id);
        assert!(first_session.id.starts_with("session-"));
        assert!(!first_session.id.ends_with("-1"));

        let first_message = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: None,
                session_id: first_session.id.clone(),
                parent_id: None,
                role: "user".to_string(),
                content: "第一条".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:02:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("first generated message should append");
        let second_message = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: None,
                session_id: first_session.id.clone(),
                parent_id: Some(first_message.id.clone()),
                role: "assistant".to_string(),
                content: "第二条".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:03:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("second generated message should append");

        assert_ne!(first_message.id, second_message.id);
        assert!(first_message.id.starts_with("message-"));
        assert!(!first_message.id.ends_with("-1"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn explicit_chat_ids_keep_idempotent_upsert_without_cross_session_move() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        let session = create_chat_session(
            &mut connection,
            &chat_create_session_input(Some("session-1"), None, None, "2026-05-25T01:00:00.000Z"),
        )
        .expect("session should create");
        let upserted_session = create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some(&session.id),
                Some("迁移标题"),
                Some("suite-1"),
                "2026-05-25T01:01:00.000Z",
            ),
        )
        .expect("explicit session id should upsert");

        assert_eq!(upserted_session.id, session.id);
        assert_eq!(upserted_session.title, "迁移标题");
        assert_eq!(upserted_session.title_source, "user-renamed");
        rename_chat_session(
            &connection,
            &ChatRenameSessionInput {
                session_id: session.id.clone(),
                title: "用户标题".to_string(),
                updated_at: Some("2026-05-25T01:01:30.000Z".to_string()),
            },
        )
        .expect("session should rename");
        let protected_session = create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some(&session.id),
                Some("重放标题"),
                None,
                "2026-05-25T01:01:45.000Z",
            ),
        )
        .expect("explicit session id should not overwrite user title");

        assert_eq!(protected_session.title, "用户标题");
        assert_eq!(protected_session.title_source, "user-renamed");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-2"),
                Some("另一个会话"),
                None,
                "2026-05-25T01:02:00.000Z",
            ),
        )
        .expect("second session should create");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "user".to_string(),
                content: "原消息".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:03:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("explicit message should create");
        let updated_message = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "user".to_string(),
                content: "迁移覆盖消息".to_string(),
                include_in_ai_history: Some(false),
                created_at: Some("2026-05-25T01:04:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("same-session explicit message should upsert");

        assert_eq!(updated_message.content, "迁移覆盖消息");
        assert!(!updated_message.include_in_ai_history);

        let cross_session_result = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-2".to_string(),
                parent_id: None,
                role: "assistant".to_string(),
                content: "不应跨会话移动".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:05:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        );

        assert!(cross_session_result.is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_missing_or_cross_session_parent_ids() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("会话 1"),
                None,
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("session 1 should create");
        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-2"),
                Some("会话 2"),
                None,
                "2026-05-25T01:01:00.000Z",
            ),
        )
        .expect("session 2 should create");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "user".to_string(),
                content: "父消息".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:02:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("parent message should append");

        let missing_parent_result = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-2".to_string()),
                session_id: "session-1".to_string(),
                parent_id: Some("missing-message".to_string()),
                role: "assistant".to_string(),
                content: "缺失 parent".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:03:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        );
        let cross_session_parent_result = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-3".to_string()),
                session_id: "session-2".to_string(),
                parent_id: Some("message-1".to_string()),
                role: "assistant".to_string(),
                content: "跨会话 parent".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:04:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        );

        assert!(missing_parent_result.is_err());
        assert!(cross_session_parent_result.is_err());

        let session = get_chat_session(&connection, "session-1")
            .expect("session should read")
            .expect("session should exist");
        assert_eq!(session.messages.len(), 1);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn metadata_sanitizer_keeps_only_short_low_sensitivity_values() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("metadata"),
                None,
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("session should create");
        let message = append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "assistant".to_string(),
                content: "脱敏测试".to_string(),
                include_in_ai_history: Some(false),
                created_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                metadata: Some(ChatMessageMetadata {
                    provider_id: Some("openai-compatible".to_string()),
                    model_id: Some("Authorization: Bearer sk-secret".to_string()),
                    api_format: Some("https://api.example.com/v1/chat".to_string()),
                    error_code: Some("{\"raw\":\"payload\"}".to_string()),
                    base_url_origin: Some("https://api.example.com/v1?token=secret".to_string()),
                    status_code: Some(401),
                    ..Default::default()
                }),
                attachments: None,
            },
        )
        .expect("message should append");

        let metadata = message.metadata.expect("safe metadata should remain");
        assert_eq!(metadata.provider_id.as_deref(), Some("openai-compatible"));
        assert!(metadata.model_id.is_none());
        assert!(metadata.api_format.is_none());
        assert!(metadata.error_code.is_none());
        assert!(metadata.base_url_origin.is_none());
        assert_eq!(metadata.status_code, Some(401));

        let stored: (
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<i64>,
        ) = connection
            .query_row(
                "SELECT provider_id, model_id, api_format, error_code, base_url_origin, status_code
                 FROM chat_messages WHERE id = 'message-1'",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                    ))
                },
            )
            .expect("stored metadata should read");

        assert_eq!(stored.0.as_deref(), Some("openai-compatible"));
        assert!(stored.1.is_none());
        assert!(stored.2.is_none());
        assert!(stored.3.is_none());
        assert!(stored.4.is_none());
        assert_eq!(stored.5, Some(401));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn ai_failure_diagnostics_summarize_only_low_sensitivity_error_metadata() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("失败诊断"),
                None,
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("session should create");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "assistant".to_string(),
                content: "凭据缺失，请先配置 provider。".to_string(),
                include_in_ai_history: Some(false),
                created_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                metadata: Some(ChatMessageMetadata {
                    provider_id: Some("openai-compatible".to_string()),
                    model_id: Some("gpt-5.5".to_string()),
                    api_format: Some("openai-chat-completions".to_string()),
                    error_code: Some("missing-credential".to_string()),
                    endpoint_kind: Some("chat-completions".to_string()),
                    base_url_origin: Some("https://api.example.com/v1".to_string()),
                    credential_source: Some("z-pet-local-file".to_string()),
                    status_code: Some(401),
                    failure_stage: Some("credential".to_string()),
                }),
                attachments: None,
            },
        )
        .expect("first failure should append");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-2".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "assistant".to_string(),
                content: "普通回复不应进入失败诊断。".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:02:00.000Z".to_string()),
                metadata: Some(ChatMessageMetadata {
                    provider_id: Some("openai-compatible".to_string()),
                    model_id: Some("gpt-5.5".to_string()),
                    api_format: Some("openai-chat-completions".to_string()),
                    error_code: None,
                    ..Default::default()
                }),
                attachments: None,
            },
        )
        .expect("normal assistant message should append");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-3".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "assistant".to_string(),
                content: "仍然缺少凭据。".to_string(),
                include_in_ai_history: Some(false),
                created_at: Some("2026-05-25T01:03:00.000Z".to_string()),
                metadata: Some(ChatMessageMetadata {
                    provider_id: Some("openai-compatible".to_string()),
                    model_id: Some("gpt-5.5".to_string()),
                    api_format: Some("openai-chat-completions".to_string()),
                    error_code: Some("missing-credential".to_string()),
                    endpoint_kind: Some("chat-completions".to_string()),
                    base_url_origin: Some("https://api.example.com/v1".to_string()),
                    credential_source: Some("z-pet-local-file".to_string()),
                    status_code: Some(401),
                    failure_stage: Some("credential".to_string()),
                }),
                attachments: None,
            },
        )
        .expect("second failure should append");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-4".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "assistant".to_string(),
                content: "模型不可用。".to_string(),
                include_in_ai_history: Some(false),
                created_at: Some("2026-05-25T01:04:00.000Z".to_string()),
                metadata: Some(ChatMessageMetadata {
                    provider_id: Some("anthropic".to_string()),
                    model_id: Some("claude-4".to_string()),
                    api_format: Some("anthropic-messages".to_string()),
                    error_code: Some("model-unavailable".to_string()),
                    endpoint_kind: Some("messages".to_string()),
                    base_url_origin: Some("https://api.anthropic.com".to_string()),
                    credential_source: Some("z-pet-local-file".to_string()),
                    status_code: Some(404),
                    failure_stage: Some("chat-request".to_string()),
                }),
                attachments: None,
            },
        )
        .expect("different failure should append");

        let diagnostics = get_chat_ai_failure_diagnostics(
            &connection,
            &ChatGetAiFailureDiagnosticsInput {
                limit: None,
                offset: None,
                include_archived: None,
            },
        )
        .expect("diagnostics should query");

        assert_eq!(diagnostics.len(), 2);
        assert_eq!(diagnostics[0].error_code, "model-unavailable");
        assert_eq!(diagnostics[0].provider_id.as_deref(), Some("anthropic"));
        assert_eq!(diagnostics[0].model_id.as_deref(), Some("claude-4"));
        assert_eq!(
            diagnostics[0].api_format.as_deref(),
            Some("anthropic-messages")
        );
        assert_eq!(diagnostics[0].endpoint_kind.as_deref(), Some("messages"));
        assert_eq!(
            diagnostics[0].base_url_origin.as_deref(),
            Some("https://api.anthropic.com")
        );
        assert_eq!(
            diagnostics[0].credential_source.as_deref(),
            Some("z-pet-local-file")
        );
        assert_eq!(diagnostics[0].status_code, Some(404));
        assert_eq!(
            diagnostics[0].failure_stage.as_deref(),
            Some("chat-request")
        );
        assert_eq!(diagnostics[0].count, 1);
        assert_eq!(diagnostics[0].latest_created_at, "2026-05-25T01:04:00.000Z");
        assert_eq!(diagnostics[1].error_code, "missing-credential");
        assert_eq!(
            diagnostics[1].provider_id.as_deref(),
            Some("openai-compatible")
        );
        assert_eq!(diagnostics[1].model_id.as_deref(), Some("gpt-5.5"));
        assert_eq!(
            diagnostics[1].api_format.as_deref(),
            Some("openai-chat-completions")
        );
        assert_eq!(
            diagnostics[1].endpoint_kind.as_deref(),
            Some("chat-completions")
        );
        assert_eq!(
            diagnostics[1].base_url_origin.as_deref(),
            Some("https://api.example.com/v1")
        );
        assert_eq!(
            diagnostics[1].credential_source.as_deref(),
            Some("z-pet-local-file")
        );
        assert_eq!(diagnostics[1].status_code, Some(401));
        assert_eq!(diagnostics[1].failure_stage.as_deref(), Some("credential"));
        assert_eq!(diagnostics[1].count, 2);
        assert_eq!(diagnostics[1].latest_created_at, "2026-05-25T01:03:00.000Z");

        let serialized = serde_json::to_string(&diagnostics).expect("diagnostics should serialize");
        assert!(!serialized.contains("凭据缺失"));
        assert!(!serialized.contains("普通回复"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn chat_search_and_cascade_delete_stay_inside_chat_domain() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");
        connection
            .pragma_update(None, "foreign_keys", "ON")
            .expect("foreign keys should enable");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("数据库路线"),
                None,
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("database session should be created");
        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-2"),
                Some("素材路线"),
                None,
                "2026-05-25T02:00:00.000Z",
            ),
        )
        .expect("asset session should be created");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "user".to_string(),
                content: "SQLite 迁移要保留 localStorage v1 回退。".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("database message should append");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-2".to_string()),
                session_id: "session-2".to_string(),
                parent_id: None,
                role: "user".to_string(),
                content: "素材文件继续放在 app data 文件系统。".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T02:01:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("asset message should append");

        let results = search_chat_messages(
            &connection,
            &ChatSearchMessagesInput {
                query: "sqlite".to_string(),
                limit: None,
                offset: None,
                include_archived: None,
            },
        )
        .expect("message search should succeed");

        assert_eq!(results.len(), 1);
        assert_eq!(results[0].session_id, "session-1");
        assert_eq!(results[0].session_title, "数据库路线");
        assert_eq!(results[0].message.id, "message-1");

        delete_chat_session(&mut connection, "session-1").expect("session should delete");

        let remaining_messages: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM chat_messages WHERE session_id = 'session-1'",
                [],
                |row| row.get(0),
            )
            .expect("message count should be readable");

        assert_eq!(remaining_messages, 0);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn chat_action_events_round_trip_and_cascade_with_sanitized_summary_fields() {
        let root = create_test_root();
        let database_path = root.join("chat.sqlite");
        initialize_chat_database_at_path(&database_path).expect("chat database should initialize");
        let mut connection = Connection::open(&database_path).expect("database should open");
        connection
            .pragma_update(None, "foreign_keys", "ON")
            .expect("foreign keys should enable");

        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-1"),
                Some("动作事件"),
                None,
                "2026-05-25T01:00:00.000Z",
            ),
        )
        .expect("session should create");
        create_chat_session(
            &mut connection,
            &chat_create_session_input(
                Some("session-2"),
                Some("其他事件"),
                None,
                "2026-05-25T02:00:00.000Z",
            ),
        )
        .expect("second session should create");
        append_chat_message(
            &mut connection,
            &ChatAppendMessageInput {
                id: Some("message-1".to_string()),
                session_id: "session-1".to_string(),
                parent_id: None,
                role: "assistant".to_string(),
                content: "来个开心表情。".to_string(),
                include_in_ai_history: Some(true),
                created_at: Some("2026-05-25T01:01:00.000Z".to_string()),
                metadata: None,
                attachments: None,
            },
        )
        .expect("message should append");

        let event = append_chat_action_event(
            &mut connection,
            &ChatAppendActionEventInput {
                id: Some("event-1".to_string()),
                session_id: "session-1".to_string(),
                message_id: Some("message-1".to_string()),
                event_kind: "pet-action-suggested".to_string(),
                action_token: Some("expression-happy".to_string()),
                emotion: Some("happy".to_string()),
                status: Some("suggested".to_string()),
                error_code: Some("action-unavailable".to_string()),
                created_at: Some("2026-05-25T01:02:00.000Z".to_string()),
            },
        )
        .expect("action event should append");
        append_chat_action_event(
            &mut connection,
            &ChatAppendActionEventInput {
                id: Some("event-2".to_string()),
                session_id: "session-2".to_string(),
                message_id: None,
                event_kind: "pet-emotion-suggested".to_string(),
                action_token: Some("Authorization: Bearer sk-secret".to_string()),
                emotion: Some("shy".to_string()),
                status: Some("suggested".to_string()),
                error_code: None,
                created_at: Some("2026-05-25T02:02:00.000Z".to_string()),
            },
        )
        .expect("emotion event should append");

        assert_eq!(event.id, "event-1");
        assert_eq!(event.session_id, "session-1");
        assert_eq!(event.message_id.as_deref(), Some("message-1"));
        assert_eq!(event.event_kind, "pet-action-suggested");
        assert_eq!(event.action_token.as_deref(), Some("expression-happy"));
        assert_eq!(event.emotion.as_deref(), Some("happy"));
        assert_eq!(event.status.as_deref(), Some("suggested"));
        assert_eq!(event.error_code.as_deref(), Some("action-unavailable"));

        let session_events = list_chat_action_events(
            &connection,
            &ChatListActionEventsInput {
                session_id: Some("session-1".to_string()),
                message_id: None,
                event_kind: None,
                limit: None,
                offset: None,
            },
        )
        .expect("session events should list");
        assert_eq!(session_events.len(), 1);
        assert_eq!(session_events[0].id, "event-1");

        let emotion_events = list_chat_action_events(
            &connection,
            &ChatListActionEventsInput {
                session_id: None,
                message_id: None,
                event_kind: Some("pet-emotion-suggested".to_string()),
                limit: None,
                offset: None,
            },
        )
        .expect("emotion events should list");
        assert_eq!(emotion_events.len(), 1);
        assert_eq!(emotion_events[0].id, "event-2");
        assert!(emotion_events[0].action_token.is_none());
        assert_eq!(emotion_events[0].emotion.as_deref(), Some("shy"));
        assert!(emotion_events[0].error_code.is_none());

        let serialized = serde_json::to_string(&emotion_events).expect("events should serialize");
        assert!(!serialized.contains("Authorization"));
        assert!(!serialized.contains("sk-secret"));

        delete_chat_session(&mut connection, "session-1").expect("session should delete");
        let remaining_events: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM chat_action_events WHERE session_id = 'session-1'",
                [],
                |row| row.get(0),
            )
            .expect("action event count should be readable");
        assert_eq!(remaining_events, 0);

        let _ = fs::remove_dir_all(root);
    }
}
