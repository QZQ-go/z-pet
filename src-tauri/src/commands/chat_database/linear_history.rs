use std::{fs, io::Write, path::Path};

use rusqlite::{Connection, OptionalExtension, TransactionBehavior};

use super::{messages::get_chat_message, sanitize::sanitize_storage_ref_segment};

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

/// A durable intent survives process termination between preparing files and
/// committing SQLite. Startup removes only prepared directories whose session
/// does not exist in the database.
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
