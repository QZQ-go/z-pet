use rusqlite::Connection;
use serde::Serialize;

use super::{
    connection::count_diagnostic_events,
    retention::{
        DIAGNOSTICS_MAX_INFO_EVENTS, DIAGNOSTICS_MAX_PROBLEM_EVENTS, DIAGNOSTICS_MAX_TOTAL_EVENTS,
        DIAGNOSTICS_WRITE_PRUNE_INTERVAL,
    },
    schema::{get_diagnostic_meta, DIAGNOSTICS_RETENTION_POLICY_VERSION_KEY},
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DiagnosticsDatabaseRetentionStatus {
    pub status: String,
    pub event_count: i64,
    pub max_total_events: i64,
    pub max_problem_events: i64,
    pub max_info_events: i64,
    pub write_prune_interval: i64,
    pub write_count_since_prune: i64,
    pub last_pruned_at: Option<String>,
    pub last_vacuumed_at: Option<String>,
    pub retention_policy_version: Option<String>,
}

pub(super) fn read_retention_status(
    connection: &Connection,
) -> Result<DiagnosticsDatabaseRetentionStatus, String> {
    let write_count_since_prune = get_diagnostic_meta(connection, "write_count_since_prune")?
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(0);

    Ok(DiagnosticsDatabaseRetentionStatus {
        status: "ok".to_string(),
        event_count: count_diagnostic_events(connection)?,
        max_total_events: DIAGNOSTICS_MAX_TOTAL_EVENTS,
        max_problem_events: DIAGNOSTICS_MAX_PROBLEM_EVENTS,
        max_info_events: DIAGNOSTICS_MAX_INFO_EVENTS,
        write_prune_interval: DIAGNOSTICS_WRITE_PRUNE_INTERVAL,
        write_count_since_prune,
        last_pruned_at: get_diagnostic_meta(connection, "last_pruned_at")?,
        last_vacuumed_at: get_diagnostic_meta(connection, "last_vacuumed_at")?,
        retention_policy_version: get_diagnostic_meta(
            connection,
            DIAGNOSTICS_RETENTION_POLICY_VERSION_KEY,
        )?,
    })
}
