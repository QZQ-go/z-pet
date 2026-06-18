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
        id: id.to_string(),
        created_at: created_at.to_string(),
        source: "tauri".to_string(),
        surface: "unknown".to_string(),
        category: "test".to_string(),
        severity: severity.to_string(),
        message: format!("event {id}"),
        reason: None,
        stack: None,
        payload: None,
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
    let connection = connection::open_diagnostics_database_connection_at_path(&database_path)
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

    events::append_diagnostic_event(&connection, &event).expect("event should append");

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

    events::clear_diagnostic_events(&connection).expect("events should clear");
    let event_count = connection::count_diagnostic_events(&connection).expect("count should read");
    assert_eq!(event_count, 0);

    events::append_diagnostic_event(
        &connection,
        &test_event("event-after-clear", "2026-06-13T01:01:00Z", "info"),
    )
    .expect("database should keep accepting writes after clear");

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
    .expect("old info should append");
    events::append_diagnostic_event(
        &connection,
        &test_event("recent-warn", &chrono::Utc::now().to_rfc3339(), "warn"),
    )
    .expect("recent warn should append");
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
            &test_event(
                &format!("info-{index:04}"),
                &recent_info_created_at,
                "info",
            ),
        )
        .expect("info event should append");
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
        .expect("problem event should append");
    }
    events::append_diagnostic_event(
        &connection,
        &test_event("old-info", &old_info_created_at, "info"),
    )
    .expect("old info should append");
    events::append_diagnostic_event(
        &connection,
        &test_event("old-warn", &old_warn_created_at, "warn"),
    )
    .expect("old warn should append");

    retention::prune_diagnostic_events_with_now(&connection, now)
    .expect("prune should succeed");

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
