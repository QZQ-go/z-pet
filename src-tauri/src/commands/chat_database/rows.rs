use super::{
    sanitize::sanitize_chat_message_metadata, ChatActionEvent, ChatMessage, ChatMessageAttachment,
    ChatMessageMetadata, ChatMessageOrigin, ChatModelSelection, ChatSessionSummary,
};

pub(super) fn read_chat_model_selection(
    row: &rusqlite::Row<'_>,
    offset: usize,
) -> rusqlite::Result<Option<ChatModelSelection>> {
    let configuration_id: Option<String> = row.get(offset)?;
    let model_id: Option<String> = row.get(offset + 1)?;
    Ok(configuration_id
        .zip(model_id)
        .map(|(configuration_id, model_id)| ChatModelSelection {
            configuration_id,
            model_id,
        }))
}

pub(super) fn read_chat_session_summary(
    row: &rusqlite::Row<'_>,
) -> rusqlite::Result<ChatSessionSummary> {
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
        model_selection: read_chat_model_selection(row, 13)?,
        linear_history: row.get::<_, i64>(15)? != 0,
        history_revision: row.get(16)?,
        forked_from: read_chat_origin(row, 17)?,
        companion_day: row.get(19)?,
    })
}

pub(super) fn read_chat_message_from_offset(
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
        context_budget: row.get(offset + 20)?,
        status: row.get(offset + 21)?,
        interruption_reason: row.get(offset + 22)?,
        work_request_id: row.get(offset + 19)?,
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
        sequence: row.get(offset + 16)?,
        origin: read_chat_origin(row, offset + 17)?,
    })
}

pub(super) fn read_chat_attachment(
    row: &rusqlite::Row<'_>,
) -> rusqlite::Result<ChatMessageAttachment> {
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

pub(super) fn read_chat_action_event(row: &rusqlite::Row<'_>) -> rusqlite::Result<ChatActionEvent> {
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

pub(super) fn collect_rows<T>(
    rows: rusqlite::MappedRows<'_, impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<T>>,
) -> Result<Vec<T>, String> {
    rows.collect::<rusqlite::Result<Vec<T>>>()
        .map_err(|error| error.to_string())
}

pub(super) fn read_chat_origin(
    row: &rusqlite::Row<'_>,
    offset: usize,
) -> rusqlite::Result<Option<ChatMessageOrigin>> {
    let session_id: Option<String> = row.get(offset)?;
    let message_id: Option<String> = row.get(offset + 1)?;
    Ok(session_id
        .zip(message_id)
        .map(|(session_id, message_id)| ChatMessageOrigin {
            session_id,
            message_id,
        }))
}
