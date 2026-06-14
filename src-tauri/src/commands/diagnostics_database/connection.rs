use std::{
    fs,
    path::{Path, PathBuf},
};

use rusqlite::Connection;
use tauri::Manager;

use super::{
    retention::prune_diagnostic_events,
    schema::{read_diagnostics_database_schema_version, run_diagnostics_database_migrations},
    DiagnosticsDatabaseStatus, DIAGNOSTICS_DATABASE_DIRECTORY, DIAGNOSTICS_DATABASE_FILE,
};

pub(super) fn diagnostics_database_path(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(diagnostics_data_root(app_handle)?.join(DIAGNOSTICS_DATABASE_FILE))
}

pub(super) fn diagnostics_data_root(app_handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_handle
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join(DIAGNOSTICS_DATABASE_DIRECTORY))
}

pub(super) fn initialize_diagnostics_database_at_path(
    database_path: &Path,
) -> Result<DiagnosticsDatabaseStatus, String> {
    let connection = open_diagnostics_database_connection_at_path(database_path)?;
    prune_diagnostic_events(&connection)?;

    Ok(DiagnosticsDatabaseStatus {
        path: database_path.to_string_lossy().into_owned(),
        schema_version: read_diagnostics_database_schema_version(&connection)?,
        event_count: count_diagnostic_events(&connection)?,
    })
}

pub(super) fn open_diagnostics_database_connection(
    app_handle: &tauri::AppHandle,
) -> Result<Connection, String> {
    let database_path = diagnostics_database_path(app_handle)?;
    open_diagnostics_database_connection_at_path(&database_path)
}

pub(super) fn open_diagnostics_database_connection_at_path(
    database_path: &Path,
) -> Result<Connection, String> {
    let parent = database_path
        .parent()
        .ok_or_else(|| "Invalid diagnostics database parent".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;

    let mut connection = Connection::open(database_path).map_err(|error| error.to_string())?;
    connection
        .pragma_update(None, "foreign_keys", "ON")
        .map_err(|error| error.to_string())?;
    run_diagnostics_database_migrations(&mut connection)?;

    Ok(connection)
}

pub(super) fn count_diagnostic_events(connection: &Connection) -> Result<i64, String> {
    connection
        .query_row("SELECT COUNT(*) FROM diagnostic_events", [], |row| {
            row.get(0)
        })
        .map_err(|error| error.to_string())
}
