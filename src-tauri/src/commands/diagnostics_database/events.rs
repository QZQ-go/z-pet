use rusqlite::{params, Connection};
use serde_json::Value;

use crate::commands::diagnostics::LocalDiagnosticEvent;

use super::retention::increment_write_count_and_prune_if_needed;

const DERIVED_COLUMN_MAX_LEN: usize = 160;

pub(super) fn append_diagnostic_event(
    connection: &Connection,
    event: &LocalDiagnosticEvent,
) -> Result<(), String> {
    let payload_json = event
        .payload
        .as_ref()
        .map(serde_json::to_string)
        .transpose()
        .map_err(|error| error.to_string())?;
    let trace_id = derive_payload_string(event.payload.as_ref(), "traceId");
    let session_id = derive_payload_string(event.payload.as_ref(), "sessionId");
    let suite_id = derive_payload_string(event.payload.as_ref(), "suiteId");
    let command = derive_payload_string(event.payload.as_ref(), "command");
    let error_kind = derive_payload_string(event.payload.as_ref(), "errorKind");

    connection
        .execute(
            "INSERT INTO diagnostic_events (
               id,
               created_at,
               source,
               surface,
               category,
               severity,
               message,
               reason,
               stack,
               payload_json,
               trace_id,
               session_id,
               suite_id,
               command,
               error_kind
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
             ON CONFLICT(id) DO UPDATE SET
               created_at = excluded.created_at,
               source = excluded.source,
               surface = excluded.surface,
               category = excluded.category,
               severity = excluded.severity,
               message = excluded.message,
               reason = excluded.reason,
               stack = excluded.stack,
               payload_json = excluded.payload_json,
               trace_id = excluded.trace_id,
               session_id = excluded.session_id,
               suite_id = excluded.suite_id,
               command = excluded.command,
               error_kind = excluded.error_kind",
            params![
                event.id,
                event.created_at,
                event.source,
                event.surface,
                event.category,
                event.severity,
                event.message,
                event.reason,
                event.stack,
                payload_json,
                trace_id,
                session_id,
                suite_id,
                command,
                error_kind
            ],
        )
        .map_err(|error| error.to_string())?;
    increment_write_count_and_prune_if_needed(connection)?;

    Ok(())
}

pub(super) fn list_diagnostic_events(
    connection: &Connection,
    limit: Option<usize>,
) -> Result<Vec<LocalDiagnosticEvent>, String> {
    let normalized_limit = i64::try_from(limit.unwrap_or(100).min(1000))
        .map_err(|_| "Invalid diagnostics list limit".to_string())?;
    let mut statement = connection
        .prepare(
            "SELECT
               id,
               created_at,
               source,
               surface,
               category,
               severity,
               message,
               reason,
               stack,
               payload_json
             FROM diagnostic_events
             ORDER BY created_at DESC, id DESC
             LIMIT ?1",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([normalized_limit], |row| {
            let payload_json: Option<String> = row.get(9)?;
            let payload = payload_json
                .as_deref()
                .and_then(|raw| serde_json::from_str::<Value>(raw).ok());

            Ok(LocalDiagnosticEvent {
                id: row.get(0)?,
                created_at: row.get(1)?,
                source: row.get(2)?,
                surface: row.get(3)?,
                category: row.get(4)?,
                severity: row.get(5)?,
                message: row.get(6)?,
                reason: row.get(7)?,
                stack: row.get(8)?,
                payload,
            })
        })
        .map_err(|error| error.to_string())?;
    let mut events = rows
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|error| error.to_string())?;

    events.reverse();
    Ok(events)
}

pub(super) fn clear_diagnostic_events(connection: &Connection) -> Result<(), String> {
    connection
        .execute("DELETE FROM diagnostic_events", [])
        .map_err(|error| error.to_string())?;
    super::schema::set_diagnostic_meta(connection, "write_count_since_prune", "0")?;
    super::schema::set_diagnostic_meta(
        connection,
        "last_vacuumed_at",
        &chrono::Utc::now().to_rfc3339(),
    )?;
    connection
        .execute_batch("VACUUM")
        .map_err(|error| error.to_string())
}

fn derive_payload_string(payload: Option<&Value>, key: &str) -> Option<String> {
    let value = payload?.as_object()?.get(key)?.as_str()?.trim();

    if value.is_empty() || value == "[redacted]" || value == "redacted" {
        return None;
    }

    Some(
        value
            .chars()
            .take(DERIVED_COLUMN_MAX_LEN)
            .collect::<String>(),
    )
}
