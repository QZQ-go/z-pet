use rusqlite::{params, Connection, OptionalExtension};

use super::{
    connection::create_unique_chat_id,
    messages::ensure_chat_message_exists_in_session,
    rows::{collect_rows, read_chat_action_event},
    sanitize::{
        current_timestamp, normalize_limit, normalize_offset, sanitize_chat_action_event_kind,
        sanitize_metadata_value, sanitize_optional_action_event_status, sanitize_optional_string,
        sanitize_required_string,
    },
    sessions::ensure_chat_session_exists,
    ChatActionEvent, ChatAppendActionEventInput, ChatListActionEventsInput,
};

pub(super) fn append_chat_action_event(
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

pub(super) fn list_chat_action_events(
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

pub(super) fn get_chat_action_event(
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
