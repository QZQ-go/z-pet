use rusqlite::{params, Connection, OptionalExtension};

use super::{
    attachments::{
        attach_chat_message_attachments, list_chat_attachments_for_message,
        replace_chat_message_attachments,
    },
    connection::create_unique_chat_id,
    rows::{collect_rows, read_chat_message_from_offset},
    sanitize::{
        current_timestamp, escape_like_pattern, normalize_limit, normalize_offset,
        sanitize_chat_message_attachments, sanitize_chat_message_metadata,
        sanitize_chat_message_role, sanitize_optional_string, sanitize_required_string,
    },
    sessions::ensure_chat_session_exists,
    ChatAiFailureDiagnosticSummary, ChatAppendMessageInput, ChatGetAiFailureDiagnosticsInput,
    ChatMessage, ChatMessageMetadata, ChatMessageSearchResult, ChatSearchMessagesInput,
    ChatSetCurrentMessageInput, ChatUpdateMessageContentInput,
};

pub(super) fn append_chat_message(
    connection: &mut Connection,
    input: &ChatAppendMessageInput,
) -> Result<ChatMessage, String> {
    let transaction = connection
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let message = append_chat_message_in_transaction(&transaction, input)?;
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(message)
}

pub(super) fn append_chat_message_in_transaction(
    connection: &Connection,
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
    let metadata = sanitize_chat_message_metadata(input.metadata.clone());
    let content = sanitize_message_content(&input.content, &role, metadata.as_ref())?;
    let parent_id = sanitize_optional_string(input.parent_id.as_deref());
    let created_at =
        sanitize_optional_string(input.created_at.as_deref()).unwrap_or_else(current_timestamp);
    let include_in_ai_history = input.include_in_ai_history.unwrap_or(true);
    let attachments = sanitize_chat_message_attachments(
        input.attachments.as_deref().unwrap_or(&[]),
        &session_id,
        &id,
        &created_at,
    )?;

    ensure_chat_session_exists(connection, &session_id)?;
    super::linear_history::ensure_history_revision(
        connection,
        &session_id,
        input.expected_history_revision,
    )?;
    let sequence =
        super::linear_history::validate_append(connection, &session_id, &id, parent_id.as_deref())?;
    if explicit_id {
        ensure_chat_message_id_available_for_session(connection, &id, &session_id)?;
    }
    if let Some(parent_id) = parent_id.as_deref() {
        ensure_chat_message_exists_in_session(connection, &session_id, parent_id)?;
    }

    if explicit_id {
        connection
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
                   failure_stage, work_request_id, context_budget, status, interruption_reason
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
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
                   failure_stage = excluded.failure_stage,
                   work_request_id = excluded.work_request_id,
                   context_budget = excluded.context_budget,
                   status = excluded.status,
                   interruption_reason = excluded.interruption_reason",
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
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.work_request_id.clone()),
                    metadata
                        .as_ref()
                        .and_then(|metadata| metadata.context_budget.clone()),
                    metadata.as_ref().and_then(|metadata| metadata.status.clone()),
                    metadata.as_ref().and_then(|metadata| metadata.interruption_reason.clone()),
                ],
            )
            .map_err(|error| error.to_string())?;
    } else {
        connection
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
                   failure_stage, work_request_id, context_budget, status, interruption_reason
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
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
                    metadata.as_ref().and_then(|metadata| metadata.work_request_id.clone()),
                    metadata.as_ref().and_then(|metadata| metadata.context_budget.clone()),
                    metadata.as_ref().and_then(|metadata| metadata.status.clone()),
                    metadata.as_ref().and_then(|metadata| metadata.interruption_reason.clone()),
                ],
            )
            .map_err(|error| error.to_string())?;
    }
    if let Some(sequence) = sequence {
        connection
            .execute(
                "UPDATE chat_messages SET sequence = ?2 WHERE id = ?1",
                params![id, sequence],
            )
            .map_err(|error| error.to_string())?;
    }
    replace_chat_message_attachments(connection, &session_id, &id, &attachments)?;
    connection
        .execute(
            "UPDATE chat_sessions
             SET current_message_id = CASE WHEN linear_history = 1 THEN (SELECT id FROM chat_messages WHERE session_id = ?1 ORDER BY sequence DESC LIMIT 1) ELSE ?2 END, updated_at = ?3
             WHERE id = ?1",
            params![session_id, id, created_at],
        )
        .map_err(|error| error.to_string())?;

    bump_history_view_revision(connection, &session_id)?;
    let message = get_chat_message(connection, &id)?
        .ok_or_else(|| "Appended chat message could not be read".to_string())?;

    Ok(message)
}

pub(super) fn update_chat_message_content(
    connection: &mut Connection,
    input: &ChatUpdateMessageContentInput,
) -> Result<Option<ChatMessage>, String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let message_id = sanitize_required_string(&input.message_id, "Invalid chat message id")?;
    let updated_at =
        sanitize_optional_string(input.updated_at.as_deref()).unwrap_or_else(current_timestamp);
    let metadata = sanitize_chat_message_metadata(input.metadata.clone());
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;

    super::linear_history::ensure_history_revision(
        &transaction,
        &session_id,
        input.expected_history_revision,
    )?;
    let role: Option<String> = transaction
        .query_row(
            "SELECT role FROM chat_messages WHERE session_id = ?1 AND id = ?2",
            params![session_id, message_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let content = sanitize_message_content(
        &input.content,
        role.as_deref().unwrap_or_default(),
        metadata.as_ref(),
    )?;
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
                     failure_stage = ?12, work_request_id = ?13, context_budget = ?14, status = ?15, interruption_reason = ?16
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
                    metadata.work_request_id,
                    metadata.context_budget,
                    metadata.status,
                    metadata.interruption_reason,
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

    if let Some(include) = input.include_in_ai_history {
        transaction.execute(
            "UPDATE chat_messages SET include_in_ai_history = ?3 WHERE session_id = ?1 AND id = ?2",
            params![session_id, message_id, if include { 1 } else { 0 }],
        ).map_err(|error| error.to_string())?;
    }

    transaction
        .execute(
            "UPDATE chat_sessions
             SET updated_at = ?2
             WHERE id = ?1",
            params![session_id, updated_at],
        )
        .map_err(|error| error.to_string())?;

    bump_history_view_revision(&transaction, &session_id)?;
    let message = get_chat_message(&transaction, &message_id)?;
    transaction.commit().map_err(|error| error.to_string())?;

    Ok(message)
}

fn sanitize_message_content(
    content: &str,
    role: &str,
    metadata: Option<&ChatMessageMetadata>,
) -> Result<String, String> {
    let status = metadata.and_then(|metadata| metadata.status.as_deref());
    if role == "assistant"
        && content.trim().is_empty()
        && matches!(
            status,
            Some("streaming" | "failed" | "cancelled" | "interrupted")
        )
    {
        return Ok(String::new());
    }
    sanitize_required_string(content, "Invalid chat message content")
}

// Streaming updates keep the UI generation token. Retrieval cursors need a separate
// token so even same-length edits with an unchanged timestamp expire old fragments.
fn bump_history_view_revision(connection: &Connection, session_id: &str) -> Result<(), String> {
    connection.execute(
        "INSERT INTO chat_meta (key, value, updated_at) VALUES (?1, lower(hex(randomblob(16))), datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        [format!("history_view_revision:{session_id}")],
    ).map(|_| ()).map_err(|error| error.to_string())
}

pub(super) fn set_chat_current_message(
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
    let linear: bool = transaction
        .query_row(
            "SELECT linear_history FROM chat_sessions WHERE id = ?1 AND companion_day IS NULL",
            [&session_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if linear {
        let tail: Option<String> = transaction
            .query_row(
                "SELECT id FROM chat_messages WHERE session_id = ?1 ORDER BY sequence DESC LIMIT 1",
                [&session_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| error.to_string())?;
        if message_id != tail {
            return Err("Chat history conflict: linear history must retain its tail".into());
        }
    }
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

pub(super) fn search_chat_messages(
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
    let suite_id = sanitize_optional_string(input.suite_id.as_deref());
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
               m.failure_stage,
               m.sequence, m.origin_session_id, m.origin_message_id, m.work_request_id, m.context_budget, m.status, m.interruption_reason,
               s.companion_day
             FROM chat_messages AS m
             INNER JOIN chat_sessions AS s ON s.id = m.session_id
             WHERE (?1 = 1 OR s.archived_at IS NULL)
               AND (?5 IS NULL OR s.suite_id = ?5 OR s.suite_id IS NULL)
               AND (?6 IS NULL OR (s.companion_day IS NOT NULL) = ?6)
               AND m.origin_session_id IS NULL
               AND lower(m.content) LIKE ?2 ESCAPE '\\'
             ORDER BY s.updated_at DESC, m.sequence DESC, m.created_at DESC, m.id
             LIMIT ?3 OFFSET ?4",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(
            params![
                if include_archived { 1 } else { 0 },
                pattern,
                limit,
                offset,
                suite_id,
                input.kind.map(|kind| kind == super::ChatKind::Companion),
            ],
            |row| {
                Ok(ChatMessageSearchResult {
                    session_id: row.get(0)?,
                    session_title: row.get(1)?,
                    message: read_chat_message_from_offset(row, 2)?,
                    companion_day: row.get(25)?,
                })
            },
        )
        .map_err(|error| error.to_string())?;

    collect_rows(rows)
}

pub(super) fn get_chat_ai_failure_diagnostics(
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
                    work_request_id: None,
                    provider_id: row.get(1)?,
                    model_id: row.get(2)?,
                    api_format: row.get(3)?,
                    endpoint_kind: row.get(4)?,
                    base_url_origin: row.get(5)?,
                    credential_source: row.get(6)?,
                    status_code: row.get(7)?,
                    failure_stage: row.get(8)?,
                    error_code: row.get(0)?,
                    ..Default::default()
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

pub(super) fn list_chat_messages_for_session(
    connection: &Connection,
    session_id: &str,
    limit: Option<i64>,
    before_sequence: Option<i64>,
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
               failure_stage,
               sequence, origin_session_id, origin_message_id, work_request_id, context_budget, status, interruption_reason
             FROM chat_messages
             WHERE session_id = ?1 AND (?2 IS NULL OR sequence < ?2)
             ORDER BY sequence DESC, created_at DESC, rowid DESC LIMIT ?3",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(
            params![
                session_id,
                before_sequence,
                limit.map_or(-1, |n| normalize_limit(Some(n)))
            ],
            |row| read_chat_message_from_offset(row, 0),
        )
        .map_err(|error| error.to_string())?;

    let mut messages = collect_rows(rows)?;
    messages.reverse();
    attach_chat_message_attachments(connection, &mut messages)?;

    Ok(messages)
}

pub(super) fn get_chat_message(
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
               failure_stage,
               sequence, origin_session_id, origin_message_id, work_request_id, context_budget, status, interruption_reason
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

pub(super) fn ensure_chat_message_id_available_for_session(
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

pub(super) fn ensure_chat_message_exists_in_session(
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
