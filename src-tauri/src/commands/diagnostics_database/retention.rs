use chrono::{Duration, Utc};
use rusqlite::Connection;

use super::schema::set_diagnostic_meta;

pub(super) const DIAGNOSTICS_RETENTION_POLICY_VERSION: &str = "diagnostics-retention-v1";
pub(super) const DIAGNOSTICS_MAX_TOTAL_EVENTS: i64 = 10_000;
pub(super) const DIAGNOSTICS_MAX_PROBLEM_EVENTS: i64 = 5_000;
pub(super) const DIAGNOSTICS_MAX_INFO_EVENTS: i64 = 1_000;
pub(super) const DIAGNOSTICS_MAX_OTHER_SEVERITY_EVENTS: i64 = 1_000;
pub(super) const DIAGNOSTICS_WRITE_PRUNE_INTERVAL: i64 = 100;

pub(super) fn prune_diagnostic_events(connection: &Connection) -> Result<(), String> {
    prune_diagnostic_events_with_now(connection, Utc::now())
}

pub(super) fn prune_diagnostic_events_with_now(
    connection: &Connection,
    now: chrono::DateTime<Utc>,
) -> Result<(), String> {
    let problem_cutoff = (now - Duration::days(14)).to_rfc3339();
    let info_cutoff = (now - Duration::days(3)).to_rfc3339();

    connection
        .execute(
            "DELETE FROM diagnostic_events
             WHERE severity IN ('error', 'warn')
               AND created_at < ?1",
            [&problem_cutoff],
        )
        .map_err(|error| error.to_string())?;
    connection
        .execute(
            "DELETE FROM diagnostic_events
             WHERE severity = 'info'
               AND created_at < ?1",
            [&info_cutoff],
        )
        .map_err(|error| error.to_string())?;
    connection
        .execute(
            "DELETE FROM diagnostic_events
             WHERE id IN (
               SELECT id FROM (
                 SELECT
                   id,
                   ROW_NUMBER() OVER (
                     PARTITION BY
                       CASE
                         WHEN severity IN ('error', 'warn') THEN 'problem'
                         WHEN severity = 'info' THEN 'info'
                         ELSE severity
                       END
                     ORDER BY created_at DESC, id DESC
                   ) AS severity_rank,
                   CASE
                     WHEN severity IN ('error', 'warn') THEN ?1
                     WHEN severity = 'info' THEN ?2
                     ELSE ?3
                   END AS severity_limit
                 FROM diagnostic_events
               )
               WHERE severity_rank > severity_limit
             )",
            [
                DIAGNOSTICS_MAX_PROBLEM_EVENTS,
                DIAGNOSTICS_MAX_INFO_EVENTS,
                DIAGNOSTICS_MAX_OTHER_SEVERITY_EVENTS,
            ],
        )
        .map_err(|error| error.to_string())?;
    connection
        .execute(
            "DELETE FROM diagnostic_events
             WHERE id NOT IN (
               SELECT id FROM diagnostic_events
               ORDER BY created_at DESC, id DESC
               LIMIT ?1
             )",
            [DIAGNOSTICS_MAX_TOTAL_EVENTS],
        )
        .map_err(|error| error.to_string())?;

    set_diagnostic_meta(connection, "last_pruned_at", &now.to_rfc3339())?;
    set_diagnostic_meta(connection, "write_count_since_prune", "0")?;
    set_diagnostic_meta(
        connection,
        "retention_policy_version",
        DIAGNOSTICS_RETENTION_POLICY_VERSION,
    )?;

    Ok(())
}

pub(super) fn increment_write_count_and_prune_if_needed(
    connection: &Connection,
) -> Result<(), String> {
    let current_count = super::schema::get_diagnostic_meta(connection, "write_count_since_prune")?
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(0);
    let next_count = current_count + 1;

    if next_count >= DIAGNOSTICS_WRITE_PRUNE_INTERVAL {
        prune_diagnostic_events(connection)
    } else {
        set_diagnostic_meta(
            connection,
            "write_count_since_prune",
            &next_count.to_string(),
        )
    }
}
