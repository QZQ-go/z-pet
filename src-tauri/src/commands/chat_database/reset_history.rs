use std::{fs, path::Path};

use rusqlite::{Connection, TransactionBehavior};

use super::schema::{delete_chat_meta, get_chat_meta};

const CLEANUP_PENDING: &str = "chat_history_v8_cleanup_pending";

// Schema 8 commits the reset first. No new database or attachment write is allowed
// through an opened connection until cleanup succeeds, so retrying cannot delete
// files belonging to a newly created v8 session.
pub(super) fn finish_history_reset(connection: &mut Connection, root: &Path) -> Result<(), String> {
    let tx = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    if get_chat_meta(&tx, CLEANUP_PENDING)?.is_none() {
        return Ok(());
    }
    // Windows can report NotFound for every child of a regular file. Validate
    // the root itself before treating missing cleanup entries as success, or
    // we would clear the retry marker without ever visiting the chat directory.
    let root_metadata = fs::symlink_metadata(root).map_err(|error| error.to_string())?;
    if !root_metadata.is_dir() || root_metadata.file_type().is_symlink() {
        return Err("Invalid chat history cleanup root".to_string());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if root_metadata.file_attributes() & 0x400 != 0 {
            return Err("Invalid chat history cleanup root".to_string());
        }
    }
    for directory in ["attachments", "history-backups", "pending-history-files"] {
        remove_reset_entry(&root.join(directory))?;
    }
    #[cfg(unix)]
    fs::File::open(root)
        .and_then(|file| file.sync_all())
        .map_err(|error| error.to_string())?;
    delete_chat_meta(&tx, CLEANUP_PENDING)?;
    tx.commit().map_err(|error| error.to_string())
}

fn remove_reset_entry(path: &Path) -> Result<(), String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.to_string()),
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTypeExt;
        if metadata.file_type().is_symlink_dir() {
            return fs::remove_dir(path).map_err(|error| error.to_string());
        }
    }
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        fs::remove_file(path).map_err(|error| error.to_string())
    } else {
        fs::remove_dir_all(path).map_err(|error| error.to_string())
    }
}

#[cfg(test)]
mod tests;
