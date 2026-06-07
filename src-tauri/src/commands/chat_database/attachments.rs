use rusqlite::{params, Connection};

use super::{
    rows::{collect_rows, read_chat_attachment},
    ChatMessage, ChatMessageAttachment,
};

pub(super) fn attach_chat_message_attachments(
    connection: &Connection,
    messages: &mut [ChatMessage],
) -> Result<(), String> {
    for message in messages {
        message.attachments = list_chat_attachments_for_message(connection, &message.id)?;
    }

    Ok(())
}

pub(super) fn list_chat_attachments_for_message(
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

pub(super) fn replace_chat_message_attachments(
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
