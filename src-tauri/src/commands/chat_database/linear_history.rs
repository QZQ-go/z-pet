use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::{Path, PathBuf},
};

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use sha2::{Digest, Sha256};

use super::{
    attachments::replace_chat_message_attachments,
    connection::create_unique_chat_id,
    messages::{append_chat_message_in_transaction, get_chat_message},
    sanitize::{
        create_chat_attachment_storage_ref, current_timestamp, resolve_chat_attachment_read_path,
        resolve_chat_attachment_write_path, sanitize_optional_string, sanitize_storage_ref_segment,
    },
    sessions::{ensure_chat_session_exists, get_chat_session},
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
        return Ok(None);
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
        return Err("Chat history requires migration".into());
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

pub(super) fn set_chat_session_archived(
    connection: &Connection,
    input: &ChatSetSessionArchivedInput,
) -> Result<(), String> {
    ensure_chat_session_exists(connection, &input.session_id)?;
    let archived_at = input.archived.then(current_timestamp);
    connection
        .execute(
            "UPDATE chat_sessions SET archived_at = ?2 WHERE id = ?1",
            params![input.session_id, archived_at],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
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
    archived: bool,
    files: &mut PreparedFiles,
) -> Result<String, String> {
    let id = create_unique_chat_id(connection, "session")?;
    files.prepare(&id)?;
    let now = current_timestamp();
    let boundary = messages
        .last()
        .ok_or_else(|| "Cannot fork empty history".to_string())?;
    let title = sanitize_optional_string(title).unwrap_or_else(|| {
        format!(
            "{} · {}",
            source.title,
            if archived { "旧版本" } else { "分支" }
        )
    });
    connection.execute("INSERT INTO chat_sessions (id, title, title_source, suite_id, created_at, updated_at, archived_at, selected_configuration_id, selected_model_id, linear_history, history_revision, forked_from_session_id, forked_from_message_id) VALUES (?1, ?2, 'user-renamed', ?3, ?4, ?4, ?5, ?6, ?7, 1, 0, ?8, ?9)", params![id, title, source.suite_id, now, archived.then_some(&now), source.model_selection.as_ref().map(|selection| &selection.configuration_id), source.model_selection.as_ref().map(|selection| &selection.model_id), source.id, boundary.id]).map_err(|error| error.to_string())?;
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
        false,
        &mut files,
    )?;
    let result = get_chat_session(&tx, &id)?
        .ok_or_else(|| "Forked session could not be read".to_string())?;
    tx.commit().map_err(|error| error.to_string())?;
    files.committed();
    Ok(result)
}

fn legacy_paths(session: &ChatSession) -> Result<(Vec<usize>, Vec<Vec<usize>>), String> {
    let by_id: HashMap<&str, usize> = session
        .messages
        .iter()
        .enumerate()
        .map(|(index, message)| (message.id.as_str(), index))
        .collect();
    let mut has_children = HashSet::new();
    for message in &session.messages {
        if let Some(parent) = &message.parent_id {
            if !by_id.contains_key(parent.as_str()) {
                return Err(
                    "Damaged chat history: missing parent; original history retained".into(),
                );
            }
            has_children.insert(parent.as_str());
        }
    }
    let path = |endpoint: usize| -> Result<Vec<usize>, String> {
        let mut indices = Vec::new();
        let mut seen = HashSet::new();
        let mut next = Some(endpoint);
        while let Some(index) = next {
            if !seen.insert(index) {
                return Err("Damaged chat history: cycle; original history retained".into());
            }
            indices.push(index);
            next = session.messages[index]
                .parent_id
                .as_ref()
                .map(|parent| by_id[parent.as_str()]);
        }
        indices.reverse();
        Ok(indices)
    };
    // Validate every node, including cycles disconnected from all leaves/current selection.
    for index in 0..session.messages.len() {
        path(index)?;
    }
    let selected = match &session.current_message_id {
        Some(current) => Some(*by_id.get(current.as_str()).ok_or_else(|| {
            "Damaged chat history: missing current message; original history retained".to_string()
        })?),
        None => session.messages.len().checked_sub(1),
    };
    let selected_path = selected.map(path).transpose()?.unwrap_or_default();
    let mut archives = Vec::new();
    for (index, message) in session.messages.iter().enumerate() {
        if !has_children.contains(message.id.as_str()) && Some(index) != selected {
            archives.push(path(index)?);
        }
    }
    Ok((selected_path, archives))
}

pub(super) fn linearize_chat_session(
    connection: &mut Connection,
    root: &Path,
    session_id: &str,
) -> Result<ChatSession, String> {
    let mut files = PreparedFiles::new(root);
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let source =
        get_chat_session(&tx, session_id)?.ok_or_else(|| "Chat session not found".to_string())?;
    if source.linear_history {
        return Ok(source);
    }
    let (selected, archives) = legacy_paths(&source)?;
    // Back up under the same write lock as the migration so the snapshot is authoritative.
    backup_legacy_session(&tx, root, &source)?;
    for path in archives {
        let messages: Vec<_> = path
            .iter()
            .map(|index| source.messages[*index].clone())
            .collect();
        copy_session_prefix(&tx, root, &source, &messages, None, true, &mut files)?;
    }
    let kept: HashSet<_> = selected.iter().copied().collect();
    for (index, message) in source.messages.iter().enumerate() {
        if !kept.contains(&index) {
            tx.execute("DELETE FROM chat_messages WHERE id = ?1", [&message.id])
                .map_err(|error| error.to_string())?;
        }
    }
    for (sequence, index) in selected.iter().enumerate() {
        tx.execute(
            "UPDATE chat_messages SET sequence = ?2 WHERE id = ?1",
            params![source.messages[*index].id, sequence as i64],
        )
        .map_err(|error| error.to_string())?;
    }
    tx.execute("UPDATE chat_sessions SET linear_history = 1, history_revision = history_revision + 1, current_message_id = ?2 WHERE id = ?1", params![source.id, selected.last().map(|index| &source.messages[*index].id)]).map_err(|error| error.to_string())?;
    let result = get_chat_session(&tx, &source.id)?
        .ok_or_else(|| "Migrated session could not be read".to_string())?;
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
fn copy_durable(source: &Path, destination: &Path) -> Result<(), String> {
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

// A standalone SQLite SQL dump plus copied files. Restoring into a fresh database preserves
// the exact legacy tree, IDs, metadata and action records; SHA-256 detects incomplete backups.
fn backup_legacy_session(
    connection: &Connection,
    root: &Path,
    session: &ChatSession,
) -> Result<PathBuf, String> {
    let backup_id = create_unique_chat_id(connection, "legacy")?;
    let base = root.join("history-backups");
    fs::create_dir_all(&base).map_err(|error| error.to_string())?;
    let staging = base.join(format!(".{backup_id}.pending"));
    let destination = base.join(&backup_id);
    fs::create_dir(&staging).map_err(|error| error.to_string())?;
    let result = (|| {
        let mut sql = String::from("PRAGMA foreign_keys=OFF;\nBEGIN;\n");
        let schemas: Vec<(String, String)> = {
            let mut statement = connection.prepare("SELECT type, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name").map_err(|error| error.to_string())?;
            let rows = statement
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                .map_err(|error| error.to_string())?;
            rows.collect::<rusqlite::Result<_>>()
                .map_err(|error| error.to_string())?
        };
        for (kind, schema) in &schemas {
            if kind == "table" {
                sql.push_str(schema);
                sql.push_str(";\n");
            }
        }
        for table in [
            "chat_meta",
            "chat_sessions",
            "chat_messages",
            "chat_attachments",
            "chat_action_events",
        ] {
            let mut statement = connection
                .prepare(&format!("PRAGMA table_info({table})"))
                .map_err(|error| error.to_string())?;
            let columns = statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|error| error.to_string())?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(|error| error.to_string())?;
            let quoted_columns = columns
                .iter()
                .map(|column| format!("\"{column}\""))
                .collect::<Vec<_>>()
                .join(",");
            // Hex text avoids SQL quote() truncating embedded NUL bytes in stored content.
            let values = columns.iter().map(|column| format!("CASE typeof(\"{column}\") WHEN 'text' THEN 'CAST(X''' || hex(\"{column}\") || ''' AS TEXT)' ELSE quote(\"{column}\") END")).collect::<Vec<_>>().join(" || ',' || ");
            let filter = match table {
                "chat_meta" => "key = 'schema_version'",
                "chat_sessions" => "id = ?1",
                _ => "session_id = ?1",
            };
            let query = format!("SELECT {values} FROM {table} WHERE {filter} ORDER BY rowid");
            let mut statement = connection
                .prepare(&query)
                .map_err(|error| error.to_string())?;
            let mut rows = if table == "chat_meta" {
                statement.query([])
            } else {
                statement.query([&session.id])
            }
            .map_err(|error| error.to_string())?;
            while let Some(row) = rows.next().map_err(|error| error.to_string())? {
                let values: String = row.get(0).map_err(|error| error.to_string())?;
                sql.push_str(&format!(
                    "INSERT INTO {table} ({quoted_columns}) VALUES ({values});\n"
                ));
            }
        }
        for (kind, schema) in &schemas {
            if kind != "table" {
                sql.push_str(schema);
                sql.push_str(";\n");
            }
        }
        sql.push_str("COMMIT;\nPRAGMA foreign_keys=ON;\n");
        write_durable(&staging.join("history.sql"), sql.as_bytes())?;
        let mut checksums = vec![
            serde_json::json!({"path":"history.sql","sha256":format!("{:x}", Sha256::digest(sql.as_bytes()))}),
        ];
        let mut copied = HashSet::new();
        for attachment in session
            .messages
            .iter()
            .flat_map(|message| &message.attachments)
        {
            if !copied.insert(&attachment.storage_ref) {
                continue;
            }
            let source = resolve_chat_attachment_read_path(root, &attachment.storage_ref)?;
            let relative = super::sanitize::strip_chat_storage_ref_prefix(&attachment.storage_ref)?;
            let target = staging.join(relative);
            copy_durable(&source, &target)?;
            let bytes = fs::read(&target).map_err(|error| error.to_string())?;
            checksums.push(serde_json::json!({"path":relative,"sha256":format!("{:x}", Sha256::digest(bytes))}));
        }
        let manifest = serde_json::to_vec_pretty(&serde_json::json!({"format":1,"sessionId":session.id,"createdAt":current_timestamp(),"files":checksums})).map_err(|error| error.to_string())?;
        write_durable(&staging.join("manifest.json"), &manifest)?;
        sync_directory(&staging)?;
        fs::rename(&staging, &destination).map_err(|error| error.to_string())?;
        sync_directory(&base)?;
        Ok(destination.clone())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(staging);
    }
    result
}

#[cfg(test)]
mod tests;
