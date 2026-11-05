use super::*;
use crate::commands::diagnostics::LocalDiagnosticEvent;
use rusqlite::Connection;
use std::fs;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);

fn create_test_root() -> std::path::PathBuf {
    let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
    let unique_name = format!(
        "z-pet-diagnostics-db-test-{}-{}-{}",
        std::process::id(),
        counter,
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time should be after unix epoch")
            .as_nanos()
    );
    let root = std::env::temp_dir().join(unique_name);
    fs::create_dir_all(&root).expect("test root should be created");
    root
}

fn test_event(id: &str, created_at: &str, severity: &str) -> LocalDiagnosticEvent {
    LocalDiagnosticEvent {
        reason: None,
        stack: None,
        payload: None,
        schema_version: None,
        scope: None,
        event_code: None,
        operation: None,
        result: None,
        duration_ms: None,
        error_kind: None,
        cause_code: None,
        run_id: None,
        request_id: None,
        ..LocalDiagnosticEvent::base(
            id.to_string(),
            created_at.to_string(),
            "tauri",
            "unknown",
            "test",
            severity,
            &format!("event {id}"),
        )
    }
}

#[test]
fn initializes_diagnostics_database_schema_and_version_marker() {
    let root = create_test_root();
    let database_path = root.join("diagnostics").join("diagnostics.sqlite");

    let status = initialize_diagnostics_database_at_path(&database_path)
        .expect("diagnostics database should initialize");

    assert_eq!(status.path, database_path.to_string_lossy());
    assert_eq!(status.schema_version, diagnostics_database_schema_version());
    assert_eq!(status.event_count, 0);
    assert!(database_path.exists());

    let connection = Connection::open(&database_path).expect("database should open");
    let schema_version =
        read_schema_version_for_test(&connection).expect("schema version should be readable");
    let events_table_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'diagnostic_events'",
            [],
            |row| row.get(0),
        )
        .expect("events table query should succeed");

    assert_eq!(schema_version, diagnostics_database_schema_version());
    assert_eq!(events_table_count, 1);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn rejects_newer_schema_versions() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let connection = Connection::open(&database_path).expect("database should open");

    connection
        .execute_batch(schema::DIAGNOSTICS_DATABASE_MIGRATIONS[0])
        .expect("schema should be created");
    schema::write_diagnostics_database_schema_version(
        &connection,
        diagnostics_database_schema_version() + 1,
    )
    .expect("future schema marker should be written");
    drop(connection);

    let result = initialize_diagnostics_database_at_path(&database_path);

    assert!(result.is_err());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn append_list_and_clear_round_trip_redacted_events() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let mut connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("database should open");
    let mut event = test_event("event-1", "2026-06-13T01:00:00Z", "warn");
    event.reason = Some("network failed".to_string());
    event.payload = Some(serde_json::json!({
        "traceId": "trace-1",
        "sessionId": "session-1",
        "suiteId": "suite-1",
        "command": "chat_append_message",
        "errorKind": "sqlite",
        "authorization": "[redacted]"
    }));

    events::append_diagnostic_event(&connection, &event).expect_persisted();

    let events = events::list_diagnostic_events(&connection, Some(10)).expect("events should list");
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].id, "event-1");
    assert_eq!(
        events[0]
            .payload
            .as_ref()
            .and_then(|payload| payload.get("traceId")),
        Some(&serde_json::json!("trace-1"))
    );

    let derived: (
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    ) = connection
        .query_row(
            "SELECT trace_id, session_id, suite_id, command, error_kind
                 FROM diagnostic_events WHERE id = 'event-1'",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .expect("derived columns should read");

    assert_eq!(
        derived,
        (
            Some("trace-1".to_string()),
            Some("session-1".to_string()),
            Some("suite-1".to_string()),
            Some("chat_append_message".to_string()),
            Some("sqlite".to_string()),
        )
    );

    events::clear_diagnostic_events(&mut connection).expect_cleared();
    let event_count = connection::count_diagnostic_events(&connection).expect("count should read");
    assert_eq!(event_count, 0);

    events::append_diagnostic_event(
        &connection,
        &test_event("event-after-clear", "2026-06-13T01:01:00Z", "info"),
    )
    .expect_persisted();

    let _ = fs::remove_dir_all(root);
}

#[test]
fn initialize_prunes_stale_events_before_returning_status() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("database should open");

    events::append_diagnostic_event(
        &connection,
        &test_event("old-info", "2026-01-01T00:00:00Z", "info"),
    )
    .expect_persisted();
    events::append_diagnostic_event(
        &connection,
        &test_event("recent-warn", &chrono::Utc::now().to_rfc3339(), "warn"),
    )
    .expect_persisted();
    drop(connection);

    let status = initialize_diagnostics_database_at_path(&database_path)
        .expect("diagnostics database should initialize and prune");
    let connection = Connection::open(&database_path).expect("database should reopen");
    let old_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM diagnostic_events WHERE id = 'old-info'",
            [],
            |row| row.get(0),
        )
        .expect("old count should read");

    assert_eq!(status.event_count, 1);
    assert_eq!(old_count, 0);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn startup_prune_applies_time_and_count_retention() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("database should open");
    let now = chrono::Utc::now();
    let recent_info_created_at = (now - chrono::Duration::hours(12)).to_rfc3339();
    let recent_problem_created_at = (now - chrono::Duration::hours(6)).to_rfc3339();
    let old_info_created_at = (now - chrono::Duration::days(10)).to_rfc3339();
    let old_warn_created_at = (now - chrono::Duration::days(20)).to_rfc3339();

    for index in 0..(retention::DIAGNOSTICS_MAX_INFO_EVENTS + 5) {
        events::append_diagnostic_event(
            &connection,
            &test_event(&format!("info-{index:04}"), &recent_info_created_at, "info"),
        )
        .expect_persisted();
    }
    for index in 0..(retention::DIAGNOSTICS_MAX_PROBLEM_EVENTS + 5) {
        let severity = if index % 2 == 0 { "warn" } else { "error" };
        events::append_diagnostic_event(
            &connection,
            &test_event(
                &format!("problem-{index:04}"),
                &recent_problem_created_at,
                severity,
            ),
        )
        .expect_persisted();
    }
    events::append_diagnostic_event(
        &connection,
        &test_event("old-info", &old_info_created_at, "info"),
    )
    .expect_persisted();
    events::append_diagnostic_event(
        &connection,
        &test_event("old-warn", &old_warn_created_at, "warn"),
    )
    .expect_persisted();

    retention::prune_diagnostic_events_with_now(&connection, now).expect("prune should succeed");

    let info_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM diagnostic_events WHERE severity = 'info'",
            [],
            |row| row.get(0),
        )
        .expect("info count should read");
    let problem_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM diagnostic_events WHERE severity IN ('error', 'warn')",
            [],
            |row| row.get(0),
        )
        .expect("problem count should read");
    let old_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM diagnostic_events WHERE id IN ('old-info', 'old-warn')",
            [],
            |row| row.get(0),
        )
        .expect("old count should read");

    assert_eq!(info_count, retention::DIAGNOSTICS_MAX_INFO_EVENTS);
    assert_eq!(problem_count, retention::DIAGNOSTICS_MAX_PROBLEM_EVENTS);
    assert_eq!(old_count, 0);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn migrates_v1_database_to_v2_preserving_legacy_rows() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");

    // Build a genuine v1 database: migration[0] only, marker pinned to 1.
    let connection = Connection::open(&database_path).expect("database should open");
    connection
        .execute_batch(schema::DIAGNOSTICS_DATABASE_MIGRATIONS[0])
        .expect("v1 schema should be created");
    schema::write_diagnostics_database_schema_version(&connection, 1)
        .expect("v1 marker should be written");
    connection
        .execute(
            "INSERT INTO diagnostic_events (
               id, created_at, source, surface, category, severity, message,
               reason, stack, payload_json, trace_id, session_id, suite_id, command, error_kind
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                "legacy-event-1",
                "2026-06-01T00:00:00Z",
                "tauri",
                "unknown",
                "legacy",
                "warn",
                "legacy message",
                None::<String>,
                None::<String>,
                None::<String>,
                None::<String>,
                None::<String>,
                None::<String>,
                None::<String>,
                None::<String>
            ],
        )
        .expect("legacy row should insert");
    drop(connection);

    // Reopen through the normal path: this runs the v2 migration.
    let connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("v1 database should migrate to v2");
    let schema_version =
        read_schema_version_for_test(&connection).expect("schema version should be readable");
    assert_eq!(schema_version, diagnostics_database_schema_version());

    let events =
        events::list_diagnostic_events(&connection, Some(10)).expect("legacy rows should list");
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].id, "legacy-event-1");
    assert_eq!(events[0].message, "legacy message");
    // v2 context stays unknown for legacy rows; no fabricated values.
    assert_eq!(events[0].schema_version, None);
    assert_eq!(events[0].run_id, None);
    assert_eq!(events[0].event_code, None);
    assert_eq!(events[0].error_kind, None);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn round_trips_v2_event_fields() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("database should open");

    let event = LocalDiagnosticEvent {
        schema_version: Some(2),
        scope: Some("diagnostics".to_string()),
        event_code: Some("diagnostics.storage.write_failed".to_string()),
        operation: Some("append".to_string()),
        result: Some("failed".to_string()),
        duration_ms: Some(12.5),
        error_kind: Some("sqlite-busy".to_string()),
        cause_code: Some("database-locked".to_string()),
        run_id: Some("run-1770000000000-1234".to_string()),
        request_id: Some("chat-abc123".to_string()),
        ..test_event("v2-event-1", "2026-11-03T00:00:00Z", "error")
    };
    let outcome = events::append_diagnostic_event(&connection, &event);
    assert!(outcome.persisted);
    assert_eq!(outcome.maintenance_warning, None);

    let events = events::list_diagnostic_events(&connection, Some(10)).expect("events should list");
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].schema_version, Some(2));
    assert_eq!(events[0].scope.as_deref(), Some("diagnostics"));
    assert_eq!(
        events[0].event_code.as_deref(),
        Some("diagnostics.storage.write_failed")
    );
    assert_eq!(events[0].operation.as_deref(), Some("append"));
    assert_eq!(events[0].result.as_deref(), Some("failed"));
    assert_eq!(events[0].duration_ms, Some(12.5));
    assert_eq!(events[0].error_kind.as_deref(), Some("sqlite-busy"));
    assert_eq!(events[0].cause_code.as_deref(), Some("database-locked"));
    assert_eq!(events[0].run_id.as_deref(), Some("run-1770000000000-1234"));
    assert_eq!(events[0].request_id.as_deref(), Some("chat-abc123"));

    // First-class errorKind wins over the payload-derived column value.
    let column_value: Option<String> = connection
        .query_row(
            "SELECT error_kind FROM diagnostic_events WHERE id = 'v2-event-1'",
            [],
            |row| row.get(0),
        )
        .expect("column should read");
    assert_eq!(column_value.as_deref(), Some("sqlite-busy"));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn keeps_persisted_flag_true_when_post_write_prune_fails() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("database should open");

    // Break maintenance without touching the events table: prune writes to
    // diagnostic_meta, so removing it fails only the maintenance step.
    connection
        .execute_batch("DROP TABLE diagnostic_meta")
        .expect("meta table should drop");

    let event = test_event("prune-failure-event", "2026-11-03T00:00:00Z", "warn");
    let outcome = events::append_diagnostic_event(&connection, &event);

    // The INSERT committed; the failed prune must not un-persist it, and the
    // facade must therefore not double-buffer it into the fallback ring.
    assert!(outcome.persisted);
    assert_eq!(outcome.maintenance_warning.as_deref(), Some("prune-failed"));

    let count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM diagnostic_events WHERE id = 'prune-failure-event'",
            [],
            |row| row.get(0),
        )
        .expect("row count should read");
    assert_eq!(count, 1);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn reports_clear_as_partial_when_deletion_fails() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let mut connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("database should open");
    events::append_diagnostic_event(
        &connection,
        &test_event("clear-target", "2026-11-03T00:00:00Z", "warn"),
    )
    .expect_persisted();

    // Break the deletion boundary: dropping the events table makes the
    // transactional DELETE fail, which must surface as cleared: false.
    connection
        .execute_batch("DROP TABLE diagnostic_events")
        .expect("events table should drop");

    let outcome = events::clear_diagnostic_events(&mut connection);
    assert!(!outcome.cleared);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn successful_clear_reports_vacuum_maintenance_separately() {
    let root = create_test_root();
    let database_path = root.join("diagnostics.sqlite");
    let mut connection = connection::open_diagnostics_database_connection_at_path(&database_path)
        .expect("database should open");
    events::append_diagnostic_event(
        &connection,
        &test_event("clear-ok", "2026-11-03T00:00:00Z", "warn"),
    )
    .expect_persisted();

    let outcome = events::clear_diagnostic_events(&mut connection);
    assert!(outcome.cleared);
    assert_eq!(outcome.maintenance_warning, None);

    let count = connection::count_diagnostic_events(&connection).expect("count should read");
    assert_eq!(count, 0);

    let _ = fs::remove_dir_all(root);
}
