use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::Value;

use crate::commands::diagnostics::LocalDiagnosticEvent;

use super::retention::increment_write_count_and_prune_if_needed;

const DERIVED_COLUMN_MAX_LEN: usize = 160;

/// Result of appending one event, split so that "append returned" can never
/// be confused with "the event was not persisted": a failed post-write prune
/// must not push an already-committed event into the fallback ring.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppendOutcome {
    /// True once the event row is durably committed.
    pub(crate) persisted: bool,
    /// Machine-code maintenance warning (e.g. `prune-failed`); raw DB errors
    /// never enter the low-sensitivity channel.
    pub(crate) maintenance_warning: Option<String>,
}

impl AppendOutcome {
    pub(super) fn not_persisted() -> Self {
        Self {
            persisted: false,
            maintenance_warning: None,
        }
    }

    /// Test helper mirroring `Result::expect` for the persisted flag.
    #[cfg(test)]
    pub(super) fn expect_persisted(self) -> Self {
        assert!(self.persisted, "diagnostic event should append");
        self
    }
}

impl ClearOutcome {
    /// Test helper mirroring `Result::expect` for the cleared flag.
    #[cfg(test)]
    pub(super) fn expect_cleared(self) -> Self {
        assert!(self.cleared, "diagnostic events should clear");
        self
    }
}

/// Result of clearing the events table, split so that a failed VACUUM cannot
/// turn an already-deleted table into a reported failure (or vice versa).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClearOutcome {
    /// True once DELETE + meta reset committed in one transaction.
    pub(crate) cleared: bool,
    /// Maintenance-only warning for a failed VACUUM; deletion already
    /// succeeded when this is set.
    pub(crate) maintenance_warning: Option<String>,
}

pub(super) fn append_diagnostic_event(
    connection: &Connection,
    event: &LocalDiagnosticEvent,
) -> AppendOutcome {
    let payload_json = event
        .payload
        .as_ref()
        .map(serde_json::to_string)
        .transpose();
    let payload_json = match payload_json {
        Ok(payload_json) => payload_json,
        Err(_) => return AppendOutcome::not_persisted(),
    };
    let trace_id = derive_payload_string(event.payload.as_ref(), "traceId");
    let session_id = derive_payload_string(event.payload.as_ref(), "sessionId");
    let suite_id = derive_payload_string(event.payload.as_ref(), "suiteId");
    let command = derive_payload_string(event.payload.as_ref(), "command");
    // First-class v2 errorKind wins over the payload-derived value so the
    // shared column serves both v1 and v2 events without duplication.
    let error_kind = event
        .error_kind
        .clone()
        .or_else(|| derive_payload_string(event.payload.as_ref(), "errorKind"));

    let insert_result = connection.execute(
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
           error_kind,
           schema_version,
           scope,
           event_code,
           operation,
           result,
           duration_ms,
           cause_code,
           run_id,
           request_id
         )
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)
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
           error_kind = excluded.error_kind,
           schema_version = excluded.schema_version,
           scope = excluded.scope,
           event_code = excluded.event_code,
           operation = excluded.operation,
           result = excluded.result,
           duration_ms = excluded.duration_ms,
           cause_code = excluded.cause_code,
           run_id = excluded.run_id,
           request_id = excluded.request_id",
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
            error_kind,
            event.schema_version,
            event.scope,
            event.event_code,
            event.operation,
            event.result,
            event.duration_ms,
            event.cause_code,
            event.run_id,
            event.request_id
        ],
    );

    if insert_result.is_err() {
        return AppendOutcome::not_persisted();
    }

    // The row is committed now; maintenance failure must not un-persist it.
    let maintenance_warning = if increment_write_count_and_prune_if_needed(connection).is_err() {
        Some("prune-failed".to_string())
    } else {
        None
    };

    AppendOutcome {
        persisted: true,
        maintenance_warning,
    }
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
               payload_json,
               schema_version,
               scope,
               event_code,
               operation,
               result,
               duration_ms,
               cause_code,
               run_id,
               request_id,
               CASE WHEN schema_version IS NULL THEN NULL ELSE error_kind END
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
            let error_kind: Option<String> = row.get(19)?;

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
                schema_version: row.get(10)?,
                scope: row.get(11)?,
                event_code: row.get(12)?,
                operation: row.get(13)?,
                result: row.get(14)?,
                duration_ms: row.get(15)?,
                cause_code: row.get(16)?,
                run_id: row.get(17)?,
                request_id: row.get(18)?,
                // First-class errorKind is only reported for v2 rows; v1
                // rows keep their derived column value out of the DTO.
                error_kind: error_kind.filter(|value| !value.is_empty()),
            })
        })
        .map_err(|error| error.to_string())?;
    let mut events = rows
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|error| error.to_string())?;

    events.reverse();
    Ok(events)
}

pub(super) fn clear_diagnostic_events(connection: &mut Connection) -> ClearOutcome {
    let transaction = match connection.transaction() {
        Ok(transaction) => transaction,
        Err(_) => {
            return ClearOutcome {
                cleared: false,
                maintenance_warning: None,
            }
        }
    };

    // Deletion boundary: DELETE + meta reset commit together or not at all.
    let cleared = (|| -> Result<(), String> {
        transaction
            .execute("DELETE FROM diagnostic_events", [])
            .map_err(|error| error.to_string())?;
        super::schema::set_diagnostic_meta(&transaction, "write_count_since_prune", "0")?;
        transaction
            .commit()
            .map_err(|error| error.to_string())
    })()
    .is_ok();

    if !cleared {
        return ClearOutcome {
            cleared: false,
            maintenance_warning: None,
        };
    }

    // VACUUM is maintenance: its failure must not describe already-deleted
    // rows as still present.
    let vacuumed = connection
        .execute_batch("VACUUM")
        .is_ok()
        && super::schema::set_diagnostic_meta(
            connection,
            "last_vacuumed_at",
            &chrono::Utc::now().to_rfc3339(),
        )
        .is_ok();

    ClearOutcome {
        cleared: true,
        maintenance_warning: if vacuumed {
            None
        } else {
            Some("vacuum-failed".to_string())
        },
    }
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
