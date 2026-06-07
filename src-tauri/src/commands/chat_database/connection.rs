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

    let mut connection = Connection::open(database_path).map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    run_chat_database_migrations(&mut connection)?;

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

    let mut connection = Connection::open(database_path).map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    run_chat_database_migrations(&mut connection)?;

    Ok(connection)
}
