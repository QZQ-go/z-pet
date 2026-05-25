export const CHAT_DATABASE_SCHEMA_VERSION = 1;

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
];

export function getChatDatabaseMigrationStatements(): readonly string[] {
	return CHAT_DATABASE_MIGRATIONS;
}
