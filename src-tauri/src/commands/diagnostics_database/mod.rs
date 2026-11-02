mod connection;
mod events;
mod retention;
mod schema;
mod status;

use serde::Serialize;

pub(crate) use status::DiagnosticsDatabaseRetentionStatus;

use crate::commands::diagnostics::LocalDiagnosticEvent;

use connection::{
    diagnostics_database_path, initialize_diagnostics_database_at_path,
    open_diagnostics_database_connection,
};
pub(crate) use events::{AppendOutcome, ClearOutcome};
use events::{append_diagnostic_event, clear_diagnostic_events, list_diagnostic_events};
use retention::prune_diagnostic_events;
#[cfg(test)]
use schema::{read_diagnostics_database_schema_version, DIAGNOSTICS_DATABASE_SCHEMA_VERSION};
use status::read_retention_status;

const DIAGNOSTICS_DATABASE_DIRECTORY: &str = "diagnostics";
const DIAGNOSTICS_DATABASE_FILE: &str = "diagnostics.sqlite";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticsDatabaseStatus {
    path: String,
    schema_version: i64,
    event_count: i64,
}

#[tauri::command]
pub(crate) fn diagnostics_database_initialize(
    app_handle: tauri::AppHandle,
) -> Result<DiagnosticsDatabaseStatus, String> {
    initialize_database(&app_handle)
}

pub(crate) fn initialize_database(
    app_handle: &tauri::AppHandle,
) -> Result<DiagnosticsDatabaseStatus, String> {
    let database_path = diagnostics_database_path(app_handle)?;
    initialize_diagnostics_database_at_path(&database_path)
}

#[tauri::command]
pub(crate) fn diagnostics_prune_events(app_handle: tauri::AppHandle) -> Result<(), String> {
    let connection = open_diagnostics_database_connection(&app_handle)?;
    prune_diagnostic_events(&connection)
}

/// Appends one event. `Err` means storage was unavailable (no connection);
/// an `Ok(outcome)` with `persisted == false` means the write itself failed.
/// Maintenance (prune) failures never flip `persisted`.
pub(crate) fn append_event(
    app_handle: &tauri::AppHandle,
    event: &LocalDiagnosticEvent,
) -> Result<AppendOutcome, String> {
    let connection = open_diagnostics_database_connection(app_handle)?;
    Ok(append_diagnostic_event(&connection, event))
}

pub(crate) fn list_events(
    app_handle: &tauri::AppHandle,
    limit: Option<usize>,
) -> Result<Vec<LocalDiagnosticEvent>, String> {
    let connection = open_diagnostics_database_connection(app_handle)?;
    list_diagnostic_events(&connection, limit)
}

pub(crate) fn clear_events(app_handle: &tauri::AppHandle) -> Result<ClearOutcome, String> {
    let mut connection = open_diagnostics_database_connection(app_handle)?;
    Ok(clear_diagnostic_events(&mut connection))
}

pub(crate) fn retention_status(
    app_handle: &tauri::AppHandle,
) -> Result<DiagnosticsDatabaseRetentionStatus, String> {
    let connection = open_diagnostics_database_connection(app_handle)?;
    read_retention_status(&connection)
}

#[cfg(test)]
pub(crate) fn diagnostics_database_schema_version() -> i64 {
    DIAGNOSTICS_DATABASE_SCHEMA_VERSION
}

#[cfg(test)]
pub(crate) fn read_schema_version_for_test(
    connection: &rusqlite::Connection,
) -> Result<i64, String> {
    read_diagnostics_database_schema_version(connection)
}

#[cfg(test)]
mod tests;
