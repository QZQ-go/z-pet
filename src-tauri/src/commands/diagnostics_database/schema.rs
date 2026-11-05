use rusqlite::{Connection, OptionalExtension};

pub(super) const DIAGNOSTICS_DATABASE_SCHEMA_VERSION: i64 = 2;
pub(super) const DIAGNOSTICS_DATABASE_SCHEMA_VERSION_KEY: &str = "schema_version";
pub(super) const DIAGNOSTICS_RETENTION_POLICY_VERSION_KEY: &str = "retention_policy_version";

pub(super) const DIAGNOSTICS_DATABASE_MIGRATIONS: [&str; 2] = [
    r#"
CREATE TABLE IF NOT EXISTS diagnostic_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS diagnostic_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL,
  surface TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  reason TEXT,
  stack TEXT,
  payload_json TEXT,
  trace_id TEXT,
  session_id TEXT,
  suite_id TEXT,
  command TEXT,
  error_kind TEXT
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_events_created_at
  ON diagnostic_events(created_at);

CREATE INDEX IF NOT EXISTS idx_diagnostic_events_severity_created_at
  ON diagnostic_events(severity, created_at);

CREATE INDEX IF NOT EXISTS idx_diagnostic_events_category_created_at
  ON diagnostic_events(category, created_at);

CREATE INDEX IF NOT EXISTS idx_diagnostic_events_trace_id
  ON diagnostic_events(trace_id);
"#,
    r#"
ALTER TABLE diagnostic_events ADD COLUMN schema_version INTEGER;
ALTER TABLE diagnostic_events ADD COLUMN scope TEXT;
ALTER TABLE diagnostic_events ADD COLUMN event_code TEXT;
ALTER TABLE diagnostic_events ADD COLUMN operation TEXT;
ALTER TABLE diagnostic_events ADD COLUMN result TEXT;
ALTER TABLE diagnostic_events ADD COLUMN duration_ms REAL;
ALTER TABLE diagnostic_events ADD COLUMN cause_code TEXT;
ALTER TABLE diagnostic_events ADD COLUMN run_id TEXT;
ALTER TABLE diagnostic_events ADD COLUMN request_id TEXT;

CREATE INDEX IF NOT EXISTS idx_diagnostic_events_run_id
  ON diagnostic_events(run_id);

CREATE INDEX IF NOT EXISTS idx_diagnostic_events_event_code
  ON diagnostic_events(event_code);

CREATE INDEX IF NOT EXISTS idx_diagnostic_events_request_id
  ON diagnostic_events(request_id);
"#,
];

pub(super) fn get_diagnostic_meta(
    connection: &Connection,
    key: &str,
) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT value FROM diagnostic_meta WHERE key = ?1",
            [key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())
}

pub(super) fn set_diagnostic_meta(
    connection: &Connection,
    key: &str,
    value: &str,
) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO diagnostic_meta (key, value, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at",
            [key, value],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub(super) fn run_diagnostics_database_migrations(
    connection: &mut Connection,
) -> Result<(), String> {
    let current_version = read_diagnostics_database_schema_version(connection)?;

    if current_version > DIAGNOSTICS_DATABASE_SCHEMA_VERSION {
        return Err(format!(
            "Diagnostics database schema version {current_version} is newer than supported version {DIAGNOSTICS_DATABASE_SCHEMA_VERSION}",
        ));
    }

    for version in (current_version + 1)..=DIAGNOSTICS_DATABASE_SCHEMA_VERSION {
        let migration_index = usize::try_from(version - 1)
            .map_err(|_| "Invalid diagnostics database migration index".to_string())?;
        let migration = DIAGNOSTICS_DATABASE_MIGRATIONS
            .get(migration_index)
            .ok_or_else(|| {
                format!("Missing diagnostics database migration for version {version}")
            })?;
        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;

        transaction
            .execute_batch(migration)
            .map_err(|error| error.to_string())?;
        write_diagnostics_database_schema_version(&transaction, version)?;
        set_diagnostic_meta(
            &transaction,
            DIAGNOSTICS_RETENTION_POLICY_VERSION_KEY,
            super::retention::DIAGNOSTICS_RETENTION_POLICY_VERSION,
        )?;
        transaction.commit().map_err(|error| error.to_string())?;
    }

    Ok(())
}

pub(super) fn read_diagnostics_database_schema_version(
    connection: &Connection,
) -> Result<i64, String> {
    let table_exists: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'diagnostic_meta'",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;

    if table_exists == 0 {
        return Ok(0);
    }

    let value = connection.query_row(
        "SELECT value FROM diagnostic_meta WHERE key = ?1",
        [DIAGNOSTICS_DATABASE_SCHEMA_VERSION_KEY],
        |row| row.get::<_, String>(0),
    );

    match value {
        Ok(value) => value
            .parse::<i64>()
            .map_err(|_| "Invalid diagnostics database schema version marker".to_string()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(0),
        Err(error) => Err(error.to_string()),
    }
}

pub(super) fn write_diagnostics_database_schema_version(
    connection: &Connection,
    version: i64,
) -> Result<(), String> {
    set_diagnostic_meta(
        connection,
        DIAGNOSTICS_DATABASE_SCHEMA_VERSION_KEY,
        &version.to_string(),
    )
}
