use rusqlite::{params, Connection, OptionalExtension};

use super::{
    connection::create_unique_chat_id,
    messages::list_chat_messages_for_session,
    rows::{collect_rows, read_chat_model_selection, read_chat_origin, read_chat_session_summary},
    sanitize::{
        current_timestamp, infer_chat_session_title_source, normalize_limit, normalize_offset,
        sanitize_chat_session_title_source, sanitize_optional_string, sanitize_required_string,
    },
    schema::{delete_chat_meta, get_chat_meta, set_chat_meta},
    ChatCreateSessionInput, ChatListSessionsInput, ChatRenameSessionInput, ChatSession,
    ChatSessionSummary, ChatSetSessionModelInput, ChatUpdateSessionTitleInput,
    ChatUpdateSessionTitleResult,
};

pub(super) fn list_chat_sessions(
    connection: &Connection,
    input: &ChatListSessionsInput,
) -> Result<Vec<ChatSessionSummary>, String> {
    let include_archived = input.include_archived.unwrap_or(false);
    let limit = normalize_limit(input.limit);
    let offset = normalize_offset(input.offset);
    let suite_id = sanitize_optional_string(input.suite_id.as_deref());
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
                 ORDER BY pm.sequence DESC, pm.created_at DESC, pm.rowid DESC
                 LIMIT 1
               ) AS preview,
               s.selected_configuration_id,
               s.selected_model_id,
               s.linear_history, s.history_revision, s.forked_from_session_id, s.forked_from_message_id
             FROM chat_sessions AS s
             LEFT JOIN chat_messages AS m ON m.session_id = s.id
             WHERE (?1 = 1 OR s.archived_at IS NULL)
               AND (?4 IS NULL OR s.suite_id = ?4 OR s.suite_id IS NULL)
             GROUP BY s.id
             ORDER BY s.updated_at DESC
             LIMIT ?2 OFFSET ?3",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(
            params![
                if include_archived { 1 } else { 0 },
                limit,
                offset,
                suite_id
            ],
            read_chat_session_summary,
        )
        .map_err(|error| error.to_string())?;

    collect_rows(rows)
}

pub(super) fn get_chat_session(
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
               archived_at,
               selected_configuration_id,
               selected_model_id,
               linear_history, history_revision, forked_from_session_id, forked_from_message_id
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
                    model_selection: read_chat_model_selection(row, 11)?,
                    messages: Vec::new(),
                    linear_history: row.get::<_, i64>(13)? != 0,
                    history_revision: row.get(14)?,
                    forked_from: read_chat_origin(row, 15)?,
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

pub(super) fn create_chat_session(
    connection: &mut Connection,
    input: &ChatCreateSessionInput,
) -> Result<ChatSession, String> {
    let linear_history = 1;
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
    let selected_configuration_id = input
        .model_selection
        .as_ref()
        .map(|selection| selection.configuration_id.as_str());
    let selected_model_id = input
        .model_selection
        .as_ref()
        .map(|selection| selection.model_id.as_str());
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
                   updated_at,
                   selected_configuration_id,
                   selected_model_id,
                   linear_history
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, ?10, ?11)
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
                   selected_configuration_id = COALESCE(excluded.selected_configuration_id, chat_sessions.selected_configuration_id),
                   selected_model_id = COALESCE(excluded.selected_model_id, chat_sessions.selected_model_id),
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
                    created_at,
                    selected_configuration_id,
                    selected_model_id,
                   linear_history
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
                   updated_at,
                   selected_configuration_id,
                   selected_model_id,
                   linear_history
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, ?10, ?11)",
                params![
                    id,
                    title,
                    title_source,
                    title_generated_at,
                    title_generation_model_id,
                    title_generation_error_code,
                    suite_id,
                    created_at,
                    selected_configuration_id,
                    selected_model_id,
                    linear_history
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

pub(super) fn set_chat_session_model(
    connection: &Connection,
    input: &ChatSetSessionModelInput,
) -> Result<(), String> {
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let updated_at =
        sanitize_optional_string(input.updated_at.as_deref()).unwrap_or_else(current_timestamp);
    connection
        .execute(
            "UPDATE chat_sessions
             SET selected_configuration_id = ?2, selected_model_id = ?3, updated_at = ?4
             WHERE id = ?1",
            params![
                session_id,
                input.model_selection.configuration_id,
                input.model_selection.model_id,
                updated_at
            ],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub(super) fn rename_chat_session(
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

pub(super) fn update_chat_session_title(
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

    let updated_count = connection
        .execute(
            "UPDATE chat_sessions
             SET title = ?2,
                 title_source = ?3,
                 title_generated_at = ?4,
                 title_generation_model_id = ?5,
                 title_generation_error_code = ?6,
                 updated_at = ?7
             WHERE id = ?1
               AND (?8 IS NULL OR history_revision = ?8)
               AND (?9 IS NULL OR updated_at = ?9)
               AND title_source = ?10",
            params![
                session_id,
                title,
                title_source,
                title_generated_at,
                title_generation_model_id,
                title_generation_error_code,
                updated_at,
                input.expected_history_revision,
                expected_updated_at,
                existing_session.title_source
            ],
        )
        .map_err(|error| error.to_string())?;

    Ok(ChatUpdateSessionTitleResult {
        applied: updated_count > 0,
        session: get_chat_session(connection, &input.session_id)?,
    })
}

pub(super) fn delete_chat_session(
    connection: &mut Connection,
    session_id: &str,
) -> Result<(), String> {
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

    delete_chat_meta(&transaction, &format!("history_view_revision:{session_id}"))?;
    if get_chat_meta(&transaction, "active_session_id")?.as_deref() == Some(session_id.as_str()) {
        delete_chat_meta(&transaction, "active_session_id")?;
    }

    transaction.commit().map_err(|error| error.to_string())
}

pub(super) fn set_chat_active_session(
    connection: &mut Connection,
    session_id: Option<&str>,
) -> Result<(), String> {
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    set_chat_active_session_in_transaction(&transaction, session_id)?;
    transaction.commit().map_err(|error| error.to_string())
}

pub(super) fn set_chat_active_session_in_transaction(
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

pub(super) fn ensure_chat_session_exists(
    connection: &Connection,
    session_id: &str,
) -> Result<(), String> {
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
