use std::{
    fs,
    path::{Path, PathBuf},
};

use rusqlite::Connection;
use tauri::Manager;

use super::{
    schema::{read_chat_database_schema_version, run_chat_database_migrations},
    ChatDatabaseStatus, CHAT_DATABASE_DIRECTORY, CHAT_DATABASE_FILE,
};

pub(super) fn chat_database_path(
    app_handle: &tauri::AppHandle,
) -> Result<std::path::PathBuf, String> {
    Ok(chat_data_root(app_handle)?.join(CHAT_DATABASE_FILE))
}

pub(super) fn chat_data_root(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join(CHAT_DATABASE_DIRECTORY))
}

pub(super) fn initialize_chat_database_at_path(
    database_path: &Path,
) -> Result<ChatDatabaseStatus, String> {
    let parent = database_path
        .parent()
        .ok_or_else(|| "Invalid chat database parent".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let mut connection = Connection::open(&database_path).map_err(|error| error.to_string())?;
    connection
        .busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    run_chat_database_migrations(&mut connection)?;
    super::reset_history::finish_history_reset(&mut connection, parent)?;
    super::linear_history::recover_prepared_history_files(&mut connection, parent)?;

    Ok(ChatDatabaseStatus {
        path: database_path.to_string_lossy().into_owned(),
        schema_version: read_chat_database_schema_version(&connection)?,
    })
}

pub(super) fn open_chat_database_connection(
    app_handle: &tauri::AppHandle,
) -> Result<Connection, String> {
    let database_path = chat_database_path(app_handle)?;
    let parent = database_path
        .parent()
        .ok_or_else(|| "Invalid chat database parent".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let mut connection = Connection::open(&database_path).map_err(|error| error.to_string())?;
    connection
        .busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    run_chat_database_migrations(&mut connection)?;
    super::reset_history::finish_history_reset(&mut connection, parent)?;

    Ok(connection)
}

pub(super) fn open_chat_database_read_only_at_path(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| "AI failure summary source is unavailable".to_string())
}

pub(super) fn create_unique_chat_id(
    connection: &Connection,
    prefix: &str,
) -> Result<String, String> {
    let random_hex: String = connection
        .query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    let timestamp = chrono::Utc::now().format("%Y%m%dT%H%M%S%3fZ").to_string();

    Ok(format!("{prefix}-{timestamp}-{random_hex}"))
}
