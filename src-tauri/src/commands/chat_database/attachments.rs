use std::fs;

use rusqlite::{params, Connection};

use super::{
    connection::{chat_data_root, open_chat_database_connection},
    rows::{collect_rows, read_chat_attachment},
    sanitize::{
        create_chat_attachment_storage_ref, decode_chat_attachment_data_url,
        resolve_chat_attachment_read_path, resolve_chat_attachment_write_path,
        sanitize_chat_attachment_media_type, sanitize_required_string,
        sanitize_storage_ref_segment,
    },
    ChatAttachmentFileWriteResult, ChatMessage, ChatMessageAttachment,
    ChatWriteImageAttachmentFileInput, CHAT_ATTACHMENT_DIRECTORY,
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

pub(super) fn write_chat_image_attachment_file(
    input: &ChatWriteImageAttachmentFileInput,
) -> Result<ChatAttachmentFileWriteResult, String> {
    // Complete the one-time reset before permitting new attachment writes.
    let _connection = open_chat_database_connection()?;
    let session_id = sanitize_required_string(&input.session_id, "Invalid chat session id")?;
    let attachment_id =
        sanitize_required_string(&input.attachment_id, "Invalid chat attachment id")?;
    let media_type = sanitize_chat_attachment_media_type(&input.media_type)?;
    let storage_ref = create_chat_attachment_storage_ref(&session_id, &attachment_id, &media_type)?;
    let bytes = decode_chat_attachment_data_url(&input.data_url, &media_type)?;
    let root = chat_data_root()?;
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
}

pub(super) fn resolve_chat_attachment_file_path(storage_ref: &str) -> Result<String, String> {
    let _connection = open_chat_database_connection()?;
    let root = chat_data_root()?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    let file_path = resolve_chat_attachment_read_path(&root, storage_ref)?;

    Ok(file_path.to_string_lossy().into_owned())
}

/// ZP-2026-0159 D: resolve a saved chat attachment for the assistant broker's
/// controlled `zpet-attachment:<sessionId>/<attachmentId>` reference. The
/// database is the source of truth: only an attachment that is still bound to
/// a session owned by `suite_id` resolves, and only to its own file inside the
/// attachment store. This never widens into arbitrary file access.
pub(super) fn resolve_chat_attachment_for_task(
    database: &std::path::Path,
    session_id: &str,
    attachment_id: &str,
    suite_id: &str,
) -> Result<std::path::PathBuf, &'static str> {
    let root = database
        .parent()
        .ok_or("attachment-store-unavailable")?
        .to_path_buf();
    let connection = Connection::open(database).map_err(|_| "chat-unavailable")?;
    let storage_ref: Option<String> = connection
        .query_row(
            "SELECT a.storage_ref
             FROM chat_attachments a
             JOIN chat_sessions s ON s.id = a.session_id
             WHERE a.session_id = ?1 AND a.id = ?2 AND s.suite_id = ?3",
            params![session_id, attachment_id, suite_id],
            |row| row.get(0),
        )
        .map(Some)
        .or_else(|error| match error {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(other),
        })
        .map_err(|_| "chat-unavailable")?;
    let storage_ref = storage_ref.ok_or("attachment-not-found")?;
    let path = resolve_chat_attachment_read_path(&root, &storage_ref)
        .map_err(|_| "attachment-not-found")?;
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("attachment-invalid");
    }
    Ok(path)
}

pub(super) fn delete_session_attachment_files(session_id: &str) -> Result<(), String> {
    delete_session_attachment_files_at(
        &open_chat_database_connection()?,
        &chat_data_root()?,
        session_id,
    )
}

pub(super) fn delete_session_attachment_files_at(
    connection: &Connection,
    root: &std::path::Path,
    session_id: &str,
) -> Result<(), String> {
    let safe_session_id = sanitize_storage_ref_segment(session_id)?;
    let prefix = format!("chat/attachments/{safe_session_id}/");
    let references: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM chat_attachments WHERE substr(storage_ref, 1, length(?1)) = ?1",
            [&prefix],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if references > 0 {
        return Err("Chat attachment files are still referenced by saved messages".into());
    }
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
}
