use serde::{Deserialize, Serialize};
use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::Instant,
};
use tauri::{Manager, WebviewWindow};

use super::diagnostics;
use super::policy;

mod action_events;
mod attachments;
mod connection;
pub(crate) mod history_view;
pub(crate) mod hosted;
mod linear_history;
mod messages;
mod reset_history;
mod rows;
mod sanitize;
mod schema;
mod sessions;

use action_events::*;
use attachments::{
    delete_session_attachment_files, resolve_chat_attachment_file_path,
    write_chat_image_attachment_file,
};
use connection::*;
use linear_history::*;
use messages::*;
use schema::*;
use sessions::*;

const CHAT_DATABASE_FILE: &str = "chat.sqlite";
const AI_FAILURE_REPORT_SUMMARY_LIMIT: i64 = 10;

pub(crate) fn history_database_path() -> Result<std::path::PathBuf, String> {
    connection::chat_database_path()
}

/// ZP-2026-0159 D：assistant broker 的受控附件引用解析入口。详见
/// `attachments::resolve_chat_attachment_for_task`；错误码面向工具终态。
pub(crate) fn resolve_chat_attachment_for_task(
    database: &std::path::Path,
    session_id: &str,
    attachment_id: &str,
    suite_id: &str,
) -> Result<std::path::PathBuf, &'static str> {
    attachments::resolve_chat_attachment_for_task(database, session_id, attachment_id, suite_id)
}
const CHAT_ATTACHMENT_DIRECTORY: &str = "attachments";
const CHAT_ATTACHMENT_MAX_BYTES: usize = 5 * 1024 * 1024;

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
    suite_id: Option<String>,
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
    model_selection: Option<ChatModelSelection>,
    created_at: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatModelSelection {
    configuration_id: String,
    model_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatSetSessionModelInput {
    session_id: String,
    model_selection: ChatModelSelection,
    updated_at: Option<String>,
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
    expected_history_revision: Option<i64>,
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

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAppendMessageInput {
    expected_history_revision: Option<i64>,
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
    expected_history_revision: Option<i64>,
    session_id: String,
    message_id: String,
    content: String,
    updated_at: Option<String>,
    metadata: Option<ChatMessageMetadata>,
    include_in_ai_history: Option<bool>,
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
    suite_id: Option<String>,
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
    context_budget: Option<String>,
    status: Option<String>,
    interruption_reason: Option<String>,
    work_request_id: Option<String>,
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

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatMessage {
    sequence: Option<i64>,
    origin: Option<ChatMessageOrigin>,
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
    linear_history: bool,
    history_revision: i64,
    forked_from: Option<ChatMessageOrigin>,
    id: String,
    title: String,
    title_source: String,
    title_generated_at: Option<String>,
    title_generation_model_id: Option<String>,
    title_generation_error_code: Option<String>,
    suite_id: Option<String>,
    model_selection: Option<ChatModelSelection>,
    created_at: String,
    updated_at: String,
    current_message_id: Option<String>,
    archived_at: Option<String>,
    messages: Vec<ChatMessage>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatSessionSummary {
    linear_history: bool,
    history_revision: i64,
    forked_from: Option<ChatMessageOrigin>,
    id: String,
    title: String,
    title_source: String,
    title_generated_at: Option<String>,
    title_generation_model_id: Option<String>,
    title_generation_error_code: Option<String>,
    suite_id: Option<String>,
    model_selection: Option<ChatModelSelection>,
    created_at: String,
    updated_at: String,
    current_message_id: Option<String>,
    archived_at: Option<String>,
    message_count: i64,
    preview: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatMessageOrigin {
    pub(crate) session_id: String,
    pub(crate) message_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatReplaceTailInput {
    session_id: String,
    from_message_id: String,
    expected_history_revision: i64,
    expected_message_ids: Vec<String>,
    replacement: Option<ChatAppendMessageInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatForkSessionInput {
    session_id: String,
    message_id: String,
    expected_history_revision: i64,
    expected_message_ids: Vec<String>,
    title: Option<String>,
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
pub(crate) fn initialize_chat_database() -> Result<ChatDatabaseStatus, String> {
    run_chat_database_command("initialize_chat_database", None, || {
        let database_path = chat_database_path()?;
        initialize_chat_database_at_path(&database_path)
    })
}

#[tauri::command]
pub(crate) fn chat_list_sessions(
    input: ChatListSessionsInput,
) -> Result<Vec<ChatSessionSummary>, String> {
    let payload = serde_json::json!({
        "limit": input.limit,
        "offset": input.offset,
        "includeArchived": input.include_archived,
        "hasSuiteFilter": input.suite_id.is_some()
    });
    run_chat_database_command("chat_list_sessions", Some(payload), || {
        let connection = open_chat_database_connection()?;
        list_chat_sessions(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_get_session(input: ChatGetSessionInput) -> Result<Option<ChatSession>, String> {
    run_chat_database_command("chat_get_session", None, || {
        let connection = open_chat_database_connection()?;
        get_chat_session(&connection, &input.session_id)
    })
}

#[tauri::command]
pub(crate) fn chat_create_session(input: ChatCreateSessionInput) -> Result<ChatSession, String> {
    let payload = serde_json::json!({
        "hasExplicitId": input.id.as_deref().is_some_and(|id| !id.trim().is_empty()),
        "hasSuiteId": input.suite_id.is_some(),
        "hasTitle": input.title.as_deref().is_some_and(|title| !title.trim().is_empty())
    });
    run_chat_database_command("chat_create_session", Some(payload), || {
        let mut connection = open_chat_database_connection()?;
        create_chat_session(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_set_session_model(input: ChatSetSessionModelInput) -> Result<(), String> {
    run_chat_database_command("chat_set_session_model", None, || {
        let connection = open_chat_database_connection()?;
        set_chat_session_model(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_rename_session(input: ChatRenameSessionInput) -> Result<(), String> {
    let payload = serde_json::json!({ "titleLength": input.title.len() });
    run_chat_database_command("chat_rename_session", Some(payload), || {
        let connection = open_chat_database_connection()?;
        rename_chat_session(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_update_session_title(
    input: ChatUpdateSessionTitleInput,
) -> Result<ChatUpdateSessionTitleResult, String> {
    let payload = serde_json::json!({
        "titleLength": input.title.len(),
        "hasExpectedTitleSources": input.expected_title_sources.is_some(),
        "hasExpectedUpdatedAt": input.expected_updated_at.is_some()
    });
    run_chat_database_command("chat_update_session_title", Some(payload), || {
        let connection = open_chat_database_connection()?;
        update_chat_session_title(&connection, &input)
    })
}

pub(crate) fn validate_hosted_conversation(
    conversation_id: &str,
    suite_id: &str,
) -> Result<(), String> {
    let connection = open_chat_database_connection()?;
    match hosted_conversation_suite(&connection, conversation_id)? {
        Some(Some(owner)) if owner == suite_id => Ok(()),
        _ => Err("hosted-conversation-not-found".into()),
    }
}

fn hosted_conversation_suite(
    connection: &rusqlite::Connection,
    conversation_id: &str,
) -> Result<Option<Option<String>>, String> {
    use rusqlite::OptionalExtension;
    connection
        .query_row(
            "SELECT suite_id FROM chat_sessions WHERE id = ?1",
            [conversation_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())
}

pub(crate) fn delete_hosted_conversation(
    conversation_id: &str,
    suite_id: &str,
) -> Result<(), String> {
    let mut connection = open_chat_database_connection()?;
    match hosted_conversation_suite(&connection, conversation_id)? {
        Some(Some(owner)) if owner == suite_id => {
            delete_chat_session(&mut connection, conversation_id)?;
        }
        Some(_) => return Err("hosted-conversation-not-found".into()),
        None => {}
    }
    delete_session_attachment_files(conversation_id)
}

/// A conversation bound to a Pi session has one message writer: the turn host.
/// Window commands may still rename it or change its model selection.
fn guard_window_write(
    connection: &rusqlite::Connection,
    conversation_id: &str,
) -> Result<(), String> {
    match hosted_conversation_suite(connection, conversation_id)? {
        Some(Some(suite_id)) => {
            crate::commands::chat_turns::guard_window_write(&suite_id, conversation_id)
        }
        _ => Ok(()),
    }
}

#[tauri::command]
pub(crate) fn chat_delete_session(input: ChatDeleteSessionInput) -> Result<(), String> {
    run_chat_database_command("chat_delete_session", None, || {
        let _lifecycle = crate::commands::suite_lifecycle::write_guard();
        let mut connection = open_chat_database_connection()?;
        let session_id =
            sanitize::sanitize_required_string(&input.session_id, "Invalid chat session id")?;
        if let Some(Some(suite_id)) = hosted_conversation_suite(&connection, &session_id)? {
            crate::commands::chat_turns::guard_legacy_delete(&suite_id, &session_id)?;
        }
        delete_chat_session(&mut connection, &session_id)
    })
}

#[tauri::command]
pub(crate) fn chat_replace_tail(input: ChatReplaceTailInput) -> Result<ChatSession, String> {
    run_chat_database_command("chat_replace_tail", None, || {
        let mut connection = open_chat_database_connection()?;
        guard_window_write(&connection, &input.session_id)?;
        replace_chat_tail(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_fork_session(input: ChatForkSessionInput) -> Result<ChatSession, String> {
    run_chat_database_command("chat_fork_session", None, || {
        let root = chat_data_root()?;
        let mut connection = open_chat_database_connection()?;
        guard_window_write(&connection, &input.session_id)?;
        fork_chat_session(&mut connection, &root, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_append_message(
    window: WebviewWindow,
    input: ChatAppendMessageInput,
) -> Result<ChatMessage, String> {
    let payload = serde_json::json!({
        "contentLength": input.content.len(),
        "attachmentCount": input.attachments.as_ref().map_or(0, Vec::len),
        "includeInAiHistory": input.include_in_ai_history,
        "hasMetadata": input.metadata.is_some()
    });
    let message = run_chat_database_command("chat_append_message", Some(payload), || {
        let mut connection = open_chat_database_connection()?;
        guard_window_write(&connection, &input.session_id)?;
        append_chat_message(&mut connection, &input)
    })?;
    notify_quick_input_history_changed(&window, &message);
    Ok(message)
}

#[tauri::command]
pub(crate) fn chat_update_message_content(
    window: WebviewWindow,
    input: ChatUpdateMessageContentInput,
) -> Result<Option<ChatMessage>, String> {
    let payload = serde_json::json!({
        "contentLength": input.content.len(),
        "hasMetadata": input.metadata.is_some()
    });
    let message = run_chat_database_command("chat_update_message_content", Some(payload), || {
        let mut connection = open_chat_database_connection()?;
        guard_window_write(&connection, &input.session_id)?;
        update_chat_message_content(&mut connection, &input)
    })?;
    if let Some(message) = &message {
        notify_quick_input_history_changed(&window, message);
    }
    Ok(message)
}

fn notify_quick_input_history_changed(window: &WebviewWindow, message: &ChatMessage) {
    const CHAT_WINDOW: &str = "pet-chat";
    static NEXT_SEQUENCE: AtomicU64 = AtomicU64::new(1);
    if window.label() != "pet-quick-input" || window.get_webview_window(CHAT_WINDOW).is_none() {
        return;
    }
    let streaming = message
        .metadata
        .as_ref()
        .is_some_and(|metadata| metadata.status.as_deref() == Some("streaming"));
    let _ = super::chat_event_relay::emit_native_event(
        window,
        CHAT_WINDOW,
        "z-pet://chat/quick-history-changed",
        serde_json::json!({
            "sessionId": message.session_id,
            "assistantMessageId": (message.role == "assistant").then_some(&message.id),
            "streaming": streaming,
            "sequence": NEXT_SEQUENCE.fetch_add(1, Ordering::Relaxed),
        }),
    );
}

#[tauri::command]
pub(crate) fn chat_set_current_message(input: ChatSetCurrentMessageInput) -> Result<(), String> {
    let payload = serde_json::json!({ "hasMessageId": input.message_id.is_some() });
    run_chat_database_command("chat_set_current_message", Some(payload), || {
        let mut connection = open_chat_database_connection()?;
        set_chat_current_message(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_get_active_session_id() -> Result<Option<String>, String> {
    run_chat_database_command("chat_get_active_session_id", None, || {
        let connection = open_chat_database_connection()?;
        get_chat_meta(&connection, "active_session_id")
    })
}

#[tauri::command]
pub(crate) fn chat_set_active_session(input: ChatSetActiveSessionInput) -> Result<(), String> {
    let payload = serde_json::json!({ "hasSessionId": input.session_id.is_some() });
    run_chat_database_command("chat_set_active_session", Some(payload), || {
        let mut connection = open_chat_database_connection()?;
        set_chat_active_session(&mut connection, input.session_id.as_deref())
    })
}

#[tauri::command]
pub(crate) fn chat_search_messages(
    input: ChatSearchMessagesInput,
) -> Result<Vec<ChatMessageSearchResult>, String> {
    let payload = serde_json::json!({
        "queryLength": input.query.len(),
        "limit": input.limit,
        "offset": input.offset,
        "includeArchived": input.include_archived,
        "hasSuiteFilter": input.suite_id.is_some()
    });
    run_chat_database_command("chat_search_messages", Some(payload), || {
        let connection = open_chat_database_connection()?;
        search_chat_messages(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_get_ai_failure_diagnostics(
    input: ChatGetAiFailureDiagnosticsInput,
) -> Result<Vec<ChatAiFailureDiagnosticSummary>, String> {
    let payload = serde_json::json!({
        "limit": input.limit,
        "offset": input.offset,
        "includeArchived": input.include_archived
    });
    run_chat_database_command("chat_get_ai_failure_diagnostics", Some(payload), || {
        let connection = open_chat_database_connection()?;
        get_chat_ai_failure_diagnostics(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn diagnostics_get_ai_failure_summaries(
) -> Result<Vec<ChatAiFailureDiagnosticSummary>, String> {
    let database_path =
        chat_database_path().map_err(|_| "AI failure summary source is unavailable".to_string())?;
    run_chat_database_command("diagnostics_get_ai_failure_summaries", None, || {
        get_ai_failure_report_summaries_at_path(&database_path)
    })
}

fn get_ai_failure_report_summaries_at_path(
    database_path: &std::path::Path,
) -> Result<Vec<ChatAiFailureDiagnosticSummary>, String> {
    let connection = connection::open_chat_database_read_only_at_path(database_path)?;
    get_chat_ai_failure_diagnostics(
        &connection,
        &ChatGetAiFailureDiagnosticsInput {
            limit: Some(AI_FAILURE_REPORT_SUMMARY_LIMIT),
            offset: Some(0),
            include_archived: Some(false),
        },
    )
    .map_err(|_| "AI failure summary source is unavailable".to_string())
}

#[tauri::command]
pub(crate) fn chat_append_action_event(
    input: ChatAppendActionEventInput,
) -> Result<ChatActionEvent, String> {
    let payload = serde_json::json!({
        "hasMessageId": input.message_id.is_some(),
        "hasActionToken": input.action_token.is_some(),
        "hasErrorCode": input.error_code.is_some()
    });
    run_chat_database_command("chat_append_action_event", Some(payload), || {
        let mut connection = open_chat_database_connection()?;
        append_chat_action_event(&mut connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_list_action_events(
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
        let connection = open_chat_database_connection()?;
        list_chat_action_events(&connection, &input)
    })
}

#[tauri::command]
pub(crate) fn chat_write_image_attachment_file(
    window: WebviewWindow,
    input: ChatWriteImageAttachmentFileInput,
) -> Result<ChatAttachmentFileWriteResult, String> {
    policy::require_window_label(&window, &["pet-chat"], "chat_write_image_attachment_file")?;
    let payload = serde_json::json!({ "dataUrlLength": input.data_url.len() });
    run_chat_database_command("chat_write_image_attachment_file", Some(payload), || {
        write_chat_image_attachment_file(&input)
    })
}

#[tauri::command]
pub(crate) fn chat_resolve_attachment_file_path(
    window: WebviewWindow,
    storage_ref: String,
) -> Result<String, String> {
    policy::require_window_label(
        &window,
        &["pet-chat", "pet-assistant-space"],
        "chat_resolve_attachment_file_path",
    )?;
    run_chat_database_command("chat_resolve_attachment_file_path", None, || {
        resolve_chat_attachment_file_path(&storage_ref)
    })
}

#[tauri::command]
pub(crate) fn chat_delete_session_attachment_files(
    window: WebviewWindow,
    session_id: String,
) -> Result<(), String> {
    policy::require_window_label(
        &window,
        &["pet-chat"],
        "chat_delete_session_attachment_files",
    )?;
    run_chat_database_command("chat_delete_session_attachment_files", None, || {
        delete_session_attachment_files(&session_id)
    })
}

/// Read-only attachment path resolution for the assistant authoring handoff
/// (ZP-2026-0158 D). `conversations_root` is the profile's conversations root
/// (`<profile>/data/conversations`, ZP-2026-0181); the stored `chat/…` storageRef
/// prefix is a logical key and keeps its shape. The strict storageRef rules stay
/// in the chat database module.
pub(crate) fn authoring_attachment_read_path(
    conversations_root: &std::path::Path,
    storage_ref: &str,
) -> Result<std::path::PathBuf, String> {
    sanitize::resolve_chat_attachment_read_path(conversations_root, storage_ref)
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

#[cfg(test)]
mod tests;

#[cfg(test)]
mod context_budget_tests;
