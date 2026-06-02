export const CHAT_DATABASE_SCHEMA_VERSION = 4;

export const CHAT_DATABASE_MIGRATIONS: readonly string[] = [
	`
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
`,
	`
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
`,
	`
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
`,
	`
ALTER TABLE chat_sessions ADD COLUMN title_source TEXT NOT NULL DEFAULT 'default';
ALTER TABLE chat_sessions ADD COLUMN title_generated_at TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_model_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_error_code TEXT;
`,
];

export function getChatDatabaseMigrationStatements(): readonly string[] {
	return CHAT_DATABASE_MIGRATIONS;
}
