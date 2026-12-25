use rusqlite::{Connection, OptionalExtension};

pub(super) const CHAT_DATABASE_SCHEMA_VERSION: i64 = 12;
pub(super) const CHAT_DATABASE_SCHEMA_VERSION_KEY: &str = "schema_version";

pub(super) const CHAT_DATABASE_MIGRATIONS: [&str; 12] = [
    r#"
CREATE TABLE IF NOT EXISTS chat_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  suite_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  current_message_id TEXT,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  parent_id TEXT,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  include_in_ai_history INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  api_format TEXT,
  error_code TEXT,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_updated_at
  ON chat_sessions(updated_at);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created_at
  ON chat_messages(session_id, created_at);

CREATE INDEX IF NOT EXISTS idx_chat_messages_parent_id
  ON chat_messages(parent_id);
"#,
    r#"
CREATE TABLE IF NOT EXISTS chat_action_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT,
  event_kind TEXT NOT NULL,
  action_token TEXT,
  emotion TEXT,
  status TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(message_id) REFERENCES chat_messages(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_action_events_session_created_at
  ON chat_action_events(session_id, created_at);

CREATE INDEX IF NOT EXISTS idx_chat_action_events_message_id
  ON chat_action_events(message_id);

CREATE INDEX IF NOT EXISTS idx_chat_action_events_kind_status
  ON chat_action_events(event_kind, status);
"#,
    r#"
CREATE TABLE IF NOT EXISTS chat_attachments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  media_type TEXT NOT NULL,
  display_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  storage_ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_message_id
  ON chat_attachments(message_id);
"#,
    r#"
ALTER TABLE chat_sessions ADD COLUMN title_source TEXT NOT NULL DEFAULT 'default';
ALTER TABLE chat_sessions ADD COLUMN title_generated_at TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_model_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_error_code TEXT;

UPDATE chat_sessions
SET title_source = 'user-renamed'
WHERE trim(title) != '' AND trim(title) != '未命名会话';
"#,
    r#"
ALTER TABLE chat_messages ADD COLUMN endpoint_kind TEXT;
ALTER TABLE chat_messages ADD COLUMN base_url_origin TEXT;
ALTER TABLE chat_messages ADD COLUMN credential_source TEXT;
ALTER TABLE chat_messages ADD COLUMN status_code INTEGER;
ALTER TABLE chat_messages ADD COLUMN failure_stage TEXT;
"#,
    r#"
ALTER TABLE chat_sessions ADD COLUMN selected_configuration_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN selected_model_id TEXT;
"#,
    r#"
ALTER TABLE chat_sessions ADD COLUMN linear_history INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_sessions ADD COLUMN history_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_sessions ADD COLUMN forked_from_session_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN forked_from_message_id TEXT;
ALTER TABLE chat_messages ADD COLUMN sequence INTEGER;
ALTER TABLE chat_messages ADD COLUMN origin_session_id TEXT;
ALTER TABLE chat_messages ADD COLUMN origin_message_id TEXT;
ALTER TABLE chat_messages ADD COLUMN work_request_id TEXT;
CREATE UNIQUE INDEX idx_chat_messages_session_sequence ON chat_messages(session_id, sequence);
"#,
    r#"
DELETE FROM chat_action_events;
DELETE FROM chat_attachments;
DELETE FROM chat_messages;
DELETE FROM chat_sessions;
DELETE FROM chat_meta WHERE key = 'active_session_id';
INSERT INTO chat_meta (key, value, updated_at)
VALUES ('chat_history_v1_imported_at', 'disabled-by-linear-history-reset-v8', datetime('now'))
ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;
INSERT INTO chat_meta (key, value, updated_at)
VALUES ('chat_history_v8_cleanup_pending', '1', datetime('now'))
ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;
"#,
    r#"
ALTER TABLE chat_messages ADD COLUMN context_budget TEXT;
"#,
    r#"
ALTER TABLE chat_messages ADD COLUMN status TEXT;
ALTER TABLE chat_messages ADD COLUMN interruption_reason TEXT;
"#,
    r#"
ALTER TABLE chat_sessions ADD COLUMN companion_day TEXT
  CHECK (companion_day IS NULL OR (suite_id IS NOT NULL AND companion_day GLOB '????-??-??'));
CREATE UNIQUE INDEX idx_chat_companion_day ON chat_sessions(suite_id, companion_day)
  WHERE companion_day IS NOT NULL;
INSERT INTO chat_meta (key, value, updated_at)
SELECT 'work_session_id:' || suite_id, id, datetime('now') FROM chat_sessions
WHERE id = (SELECT value FROM chat_meta WHERE key = 'active_session_id')
  AND suite_id IS NOT NULL AND archived_at IS NULL;
"#,
    r#"
-- ZP-2026-0225: one main chat per suite replaces the per-day companion binding.
-- The newest companion day continues as the main chat; earlier days keep their
-- records as ordinary conversations, findable by the day in their title.
UPDATE chat_sessions
SET companion_day = NULL,
    title = CASE WHEN title GLOB '????-??-??' THEN title || ' 的聊天' ELSE title END
WHERE companion_day IS NOT NULL
  AND id != (SELECT keep.id FROM chat_sessions keep
             WHERE keep.suite_id = chat_sessions.suite_id AND keep.companion_day IS NOT NULL
             ORDER BY keep.companion_day DESC, keep.rowid DESC LIMIT 1);
UPDATE chat_sessions SET title = '主聊天'
WHERE companion_day IS NOT NULL AND title GLOB '????-??-??';
DROP INDEX IF EXISTS idx_chat_companion_day;
CREATE UNIQUE INDEX idx_chat_main_chat_per_suite ON chat_sessions(suite_id)
  WHERE companion_day IS NOT NULL;
"#,
];

pub(super) fn get_chat_meta(connection: &Connection, key: &str) -> Result<Option<String>, String> {
    connection
        .query_row("SELECT value FROM chat_meta WHERE key = ?1", [key], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|error| error.to_string())
}

pub(super) fn set_chat_meta(connection: &Connection, key: &str, value: &str) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO chat_meta (key, value, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at",
            [key, value],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub(super) fn delete_chat_meta(connection: &Connection, key: &str) -> Result<(), String> {
    connection
        .execute("DELETE FROM chat_meta WHERE key = ?1", [key])
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub(super) fn run_chat_database_migrations(connection: &mut Connection) -> Result<(), String> {
    // Lock before reading the version: two windows must not both apply a destructive reset.
    let transaction = connection
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    let current_version = read_chat_database_schema_version(&transaction)?;

    if current_version > CHAT_DATABASE_SCHEMA_VERSION {
        return Err(format!(
            "Chat database schema version {current_version} is newer than supported version {CHAT_DATABASE_SCHEMA_VERSION}",
        ));
    }

    for version in (current_version + 1)..=CHAT_DATABASE_SCHEMA_VERSION {
        let migration_index = usize::try_from(version - 1)
            .map_err(|_| "Invalid chat database migration index".to_string())?;
        let migration = CHAT_DATABASE_MIGRATIONS
            .get(migration_index)
            .ok_or_else(|| format!("Missing chat database migration for version {version}"))?;
        transaction
            .execute_batch(migration)
            .map_err(|error| error.to_string())?;
        write_chat_database_schema_version(&transaction, version)?;
    }

    transaction.commit().map_err(|error| error.to_string())
}

pub(super) fn read_chat_database_schema_version(connection: &Connection) -> Result<i64, String> {
    let table_exists: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'chat_meta'",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;

    if table_exists == 0 {
        return Ok(0);
    }

    let value = connection.query_row(
        "SELECT value FROM chat_meta WHERE key = ?1",
        [CHAT_DATABASE_SCHEMA_VERSION_KEY],
        |row| row.get::<_, String>(0),
    );

    match value {
        Ok(value) => value
            .parse::<i64>()
            .map_err(|_| "Invalid chat database schema version marker".to_string()),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(0),
        Err(error) => Err(error.to_string()),
    }
}

pub(super) fn write_chat_database_schema_version(
    connection: &Connection,
    version: i64,
) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO chat_meta (key, value, updated_at)
             VALUES (?1, ?2, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at",
            [CHAT_DATABASE_SCHEMA_VERSION_KEY, &version.to_string()],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}
