use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};

use super::{
    attachments::replace_chat_message_attachments,
    connection::create_unique_chat_id,
    messages::{append_chat_message_in_transaction, get_chat_message},
    sanitize::{
        create_chat_attachment_storage_ref, current_timestamp, resolve_chat_attachment_read_path,
        resolve_chat_attachment_write_path, sanitize_optional_string, sanitize_storage_ref_segment,
    },
    sessions::get_chat_session,
    *,
};

const CONFLICT: &str = "Chat history conflict: reload the conversation and retry";

pub(super) fn ensure_history_revision(
    connection: &Connection,
    session_id: &str,
    expected: Option<i64>,
) -> Result<(), String> {
    let revision: i64 = connection
        .query_row(
            "SELECT history_revision FROM chat_sessions WHERE id = ?1",
            [session_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if expected.is_some_and(|expected| expected != revision) {
        return Err(CONFLICT.into());
    }
    Ok(())
}

pub(super) fn validate_append(
    connection: &Connection,
    session_id: &str,
    message_id: &str,
    parent_id: Option<&str>,
) -> Result<Option<i64>, String> {
    let linear: bool = connection
        .query_row(
            "SELECT linear_history FROM chat_sessions WHERE id = ?1",
            [session_id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !linear {
        return Err("Only linear chat history is supported".into());
    }
    if let Some(existing) = get_chat_message(connection, message_id)? {
        if existing.session_id != session_id || existing.parent_id.as_deref() != parent_id {
            return Err(CONFLICT.into());
        }
        return existing
            .sequence
            .map(Some)
            .ok_or_else(|| "Invalid linear chat message sequence".into());
    }
    let tail: Option<(String, i64)> = connection.query_row("SELECT id, sequence FROM chat_messages WHERE session_id = ?1 ORDER BY sequence DESC LIMIT 1", [session_id], |row| Ok((row.get(0)?, row.get(1)?))).optional().map_err(|error| error.to_string())?;
    if parent_id != tail.as_ref().map(|(id, _)| id.as_str()) {
        return Err(CONFLICT.into());
    }
    Ok(Some(tail.map_or(0, |(_, sequence)| sequence + 1)))
}

fn checked_session(
    connection: &Connection,
    session_id: &str,
    revision: i64,
    ids: &[String],
) -> Result<ChatSession, String> {
    let session = get_chat_session(connection, session_id)?
        .ok_or_else(|| "Chat session not found".to_string())?;
    if !session.linear_history {
        return Err("Only linear chat history is supported".into());
    }
    for (index, message) in session.messages.iter().enumerate() {
        let parent = index
            .checked_sub(1)
            .map(|previous| session.messages[previous].id.as_str());
        if message.sequence != Some(index as i64) || message.parent_id.as_deref() != parent {
            return Err("Damaged linear chat history; original history retained".into());
        }
    }
    if session.history_revision != revision
        || session
            .messages
            .iter()
            .map(|message| &message.id)
            .ne(ids.iter())
    {
        return Err(CONFLICT.into());
    }
    Ok(session)
}

pub(super) fn replace_chat_tail(
    connection: &mut Connection,
    input: &ChatReplaceTailInput,
) -> Result<ChatSession, String> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let session = checked_session(
        &tx,
        &input.session_id,
        input.expected_history_revision,
        &input.expected_message_ids,
    )?;
    let index = session
        .messages
        .iter()
        .position(|message| message.id == input.from_message_id)
        .ok_or_else(|| CONFLICT.to_string())?;
    let parent_id = index
        .checked_sub(1)
        .map(|previous| session.messages[previous].id.clone());
    if let Some(replacement) = &input.replacement {
        if replacement.session_id != session.id
            || replacement
                .id
                .as_deref()
                .and_then(|id| sanitize_optional_string(Some(id)))
                .is_some_and(|id| session.messages.iter().any(|message| message.id == id))
        {
            return Err("Replacement requires a new message identity in this session".into());
        }
        ensure_history_revision(&tx, &session.id, replacement.expected_history_revision)?;
    }
    tx.execute(
        "DELETE FROM chat_messages WHERE session_id = ?1 AND sequence >= ?2",
        params![session.id, index as i64],
    )
    .map_err(|error| error.to_string())?;
    tx.execute(
        "UPDATE chat_sessions SET current_message_id = ?2, updated_at = ?3 WHERE id = ?1",
        params![session.id, parent_id, current_timestamp()],
    )
    .map_err(|error| error.to_string())?;
    if let Some(replacement) = &input.replacement {
        let mut replacement = replacement.clone();
        replacement.parent_id = parent_id;
        append_chat_message_in_transaction(&tx, &replacement)?;
    }
    tx.execute(
        "UPDATE chat_sessions SET history_revision = history_revision + 1 WHERE id = ?1",
        [&session.id],
    )
    .map_err(|error| error.to_string())?;
    let result =
        get_chat_session(&tx, &session.id)?.ok_or_else(|| "Chat session not found".to_string())?;
    tx.commit().map_err(|error| error.to_string())?;
    // Files are deliberately retained: an edited message may still reference the same file.
    // Session deletion owns final cleanup; deleting by attachment record would break shared edits.
    Ok(result)
}

// A durable intent survives process termination between preparing files and committing SQLite.
// Startup removes only prepared directories whose session does not exist in the database.
struct PreparedFiles {
    root: PathBuf,
    sessions: Vec<String>,
    committed: bool,
}
impl PreparedFiles {
    fn new(root: &Path) -> Self {
        Self {
            root: root.to_path_buf(),
            sessions: Vec::new(),
            committed: false,
        }
    }
    fn prepare(&mut self, session_id: &str) -> Result<(), String> {
        sanitize_storage_ref_segment(session_id)?;
        let pending = self.root.join("pending-history-files");
        fs::create_dir_all(&pending).map_err(|error| error.to_string())?;
        write_durable(&pending.join(session_id), session_id.as_bytes())?;
        sync_directory(&pending)?;
        self.sessions.push(session_id.to_string());
        Ok(())
    }
    fn committed(&mut self) {
        self.committed = true;
    }
}
impl Drop for PreparedFiles {
    fn drop(&mut self) {
        for session in &self.sessions {
            if !self.committed {
                match fs::remove_dir_all(self.root.join("attachments").join(session)) {
                    Ok(()) => {}
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                    // Keep the durable marker so startup can retry transient cleanup failures.
                    Err(_) => continue,
                }
            }
            let _ = fs::remove_file(self.root.join("pending-history-files").join(session));
        }
    }
}

pub(super) fn recover_prepared_history_files(
    connection: &mut Connection,
    root: &Path,
) -> Result<(), String> {
    let directory = root.join("pending-history-files");
    if !directory.exists() {
        return Ok(());
    }
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    for entry in fs::read_dir(&directory).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let session = entry.file_name().to_string_lossy().into_owned();
        sanitize_storage_ref_segment(&session)?;
        if entry
            .file_type()
            .map_err(|error| error.to_string())?
            .is_symlink()
        {
            return Err("Invalid history file recovery marker".into());
        }
        let exists: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM chat_sessions WHERE id = ?1)",
                [&session],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if !exists {
            let attachment_dir = root.join("attachments").join(&session);
            if attachment_dir.exists() {
                fs::remove_dir_all(attachment_dir).map_err(|error| error.to_string())?;
            }
        }
        fs::remove_file(entry.path()).map_err(|error| error.to_string())?;
    }
    tx.commit().map_err(|error| error.to_string())
}

fn copy_session_prefix(
    connection: &Connection,
    root: &Path,
    source: &ChatSession,
    messages: &[ChatMessage],
    title: Option<&str>,
    files: &mut PreparedFiles,
) -> Result<String, String> {
    let id = create_unique_chat_id(connection, "session")?;
    files.prepare(&id)?;
    let now = current_timestamp();
    let boundary = messages
        .last()
        .ok_or_else(|| "Cannot fork empty history".to_string())?;
    let title =
        sanitize_optional_string(title).unwrap_or_else(|| format!("{} · 分支", source.title));
    connection.execute("INSERT INTO chat_sessions (id, title, title_source, suite_id, created_at, updated_at, archived_at, selected_configuration_id, selected_model_id, linear_history, history_revision, forked_from_session_id, forked_from_message_id) VALUES (?1, ?2, 'user-renamed', ?3, ?4, ?4, ?5, ?6, ?7, 1, 0, ?8, ?9)", params![id, title, source.suite_id, now, Option::<String>::None, source.model_selection.as_ref().map(|selection| &selection.configuration_id), source.model_selection.as_ref().map(|selection| &selection.model_id), source.id, boundary.id]).map_err(|error| error.to_string())?;
    let mut parent_id: Option<String> = None;
    for message in messages {
        let message_id = create_unique_chat_id(connection, "message")?;
        let input = ChatAppendMessageInput {
            expected_history_revision: Some(0),
            id: Some(message_id.clone()),
            session_id: id.clone(),
            parent_id: parent_id.clone(),
            role: message.role.clone(),
            content: message.content.clone(),
            include_in_ai_history: Some(message.include_in_ai_history),
            created_at: Some(message.created_at.clone()),
            metadata: message.metadata.clone(),
            attachments: None,
        };
        append_chat_message_in_transaction(connection, &input)?;
        let origin = message.origin.clone().unwrap_or_else(|| ChatMessageOrigin {
            session_id: source.id.clone(),
            message_id: message.id.clone(),
        });
        connection.execute("UPDATE chat_messages SET origin_session_id = ?2, origin_message_id = ?3 WHERE id = ?1", params![message_id, origin.session_id, origin.message_id]).map_err(|error| error.to_string())?;
        let mut attachments = Vec::new();
        for attachment in &message.attachments {
            let attachment_id = create_unique_chat_id(connection, "attachment")?;
            let storage_ref =
                create_chat_attachment_storage_ref(&id, &attachment_id, &attachment.media_type)?;
            let source_path = resolve_chat_attachment_read_path(root, &attachment.storage_ref)?;
            let destination = resolve_chat_attachment_write_path(root, &storage_ref)?;
            copy_durable(&source_path, &destination)?;
            attachments.push(ChatMessageAttachment {
                id: attachment_id,
                session_id: id.clone(),
                message_id: message_id.clone(),
                storage_ref,
                ..attachment.clone()
            });
        }
        replace_chat_message_attachments(connection, &id, &message_id, &attachments)?;
        parent_id = Some(message_id);
    }
    connection
        .execute(
            "UPDATE chat_sessions SET updated_at = ?2 WHERE id = ?1",
            params![id, now],
        )
        .map_err(|error| error.to_string())?;
    Ok(id)
}

pub(super) fn fork_chat_session(
    connection: &mut Connection,
    root: &Path,
    input: &ChatForkSessionInput,
) -> Result<ChatSession, String> {
    let mut files = PreparedFiles::new(root);
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let source = checked_session(
        &tx,
        &input.session_id,
        input.expected_history_revision,
        &input.expected_message_ids,
    )?;
    let boundary = source
        .messages
        .iter()
        .position(|message| message.id == input.message_id)
        .ok_or_else(|| CONFLICT.to_string())?;
    let id = copy_session_prefix(
        &tx,
        root,
        &source,
        &source.messages[..=boundary],
        input.title.as_deref(),
        &mut files,
    )?;
    let result = get_chat_session(&tx, &id)?
        .ok_or_else(|| "Forked session could not be read".to_string())?;
    tx.commit().map_err(|error| error.to_string())?;
    files.committed();
    Ok(result)
}

fn write_durable(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|error| error.to_string())?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|error| error.to_string())
}
fn sync_directory(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        fs::File::open(path)
            .and_then(|file| file.sync_all())
            .map_err(|error| error.to_string())?;
    }
    let _ = path;
    Ok(())
}
pub(super) fn copy_durable(source: &Path, destination: &Path) -> Result<(), String> {
    let parent = destination
        .parent()
        .ok_or_else(|| "Invalid history attachment destination".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let bytes = fs::read(source).map_err(|error| error.to_string())?;
    write_durable(destination, &bytes)?;
    sync_directory(parent)?;
    if let Some(grandparent) = parent.parent() {
        sync_directory(grandparent)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
