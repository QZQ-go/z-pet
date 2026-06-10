import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const APP_IDENTIFIER = 'com.qzq.zpet';
const CHAT_DATABASE_RELATIVE_PATH = path.join('chat', 'chat.sqlite');

function printUsage() {
  console.log(`Usage:
  npm run ops:prune-empty-chat-sessions
  npm run ops:prune-empty-chat-sessions -- --apply
  npm run ops:prune-empty-chat-sessions -- --db /path/to/chat.sqlite --apply

Options:
  --apply       Delete empty chat sessions. Without this flag, the script only previews.
  --db <path>   Use a specific chat SQLite database.
  --help        Show this help text.`);
}

function parseArgs(argv) {
  const options = {
    apply: false,
    dbPath: undefined,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--apply') {
      options.apply = true;
      continue;
    }

    if (arg === '--db') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error('--db requires a path');
      }
      options.dbPath = path.resolve(value);
      index += 1;
      continue;
    }

    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    }

    throw new Error(`Unknown option: ${arg}`);
  }

  return options;
}

function defaultAppLocalDataDir() {
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', APP_IDENTIFIER);
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, APP_IDENTIFIER);
  }

  const xdgDataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(xdgDataHome, APP_IDENTIFIER);
}

function defaultChatDatabasePath() {
  return path.join(defaultAppLocalDataDir(), CHAT_DATABASE_RELATIVE_PATH);
}

async function runSqlite(dbPath, sql, options = {}) {
  const args = ['-batch'];
  if (options.readonly) {
    args.push('-readonly');
  }
  if (options.json) {
    args.push('-json');
  }
  args.push(dbPath, sql);

  const result = await execFileAsync('sqlite3', args, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    timeout: 15_000,
  });

  return result.stdout.trim();
}

async function queryJson(dbPath, sql) {
  const output = await runSqlite(dbPath, sql, { json: true, readonly: true });
  return output ? JSON.parse(output) : [];
}

async function assertChatDatabase(dbPath) {
  const rows = await queryJson(dbPath, `
SELECT name
FROM sqlite_master
WHERE type = 'table' AND name IN ('chat_sessions', 'chat_messages', 'chat_meta')
ORDER BY name;
`);
  const tableNames = new Set(rows.map((row) => row.name));

  for (const tableName of ['chat_meta', 'chat_messages', 'chat_sessions']) {
    if (!tableNames.has(tableName)) {
      throw new Error(`Not a z-pet chat database: missing ${tableName}`);
    }
  }
}

async function listEmptySessions(dbPath) {
  return queryJson(dbPath, `
SELECT
  s.id,
  s.title,
  s.title_source AS titleSource,
  s.created_at AS createdAt,
  s.updated_at AS updatedAt
FROM chat_sessions AS s
WHERE NOT EXISTS (
  SELECT 1
  FROM chat_messages AS m
  WHERE m.session_id = s.id
)
ORDER BY s.updated_at DESC, s.created_at DESC, s.id ASC;
`);
}

async function getSessionCount(dbPath) {
  const rows = await queryJson(dbPath, 'SELECT COUNT(*) AS count FROM chat_sessions;');
  return Number(rows[0]?.count ?? 0);
}

async function pruneEmptySessions(dbPath) {
  await runSqlite(dbPath, `
PRAGMA foreign_keys = ON;
BEGIN IMMEDIATE;
DELETE FROM chat_sessions
WHERE NOT EXISTS (
  SELECT 1
  FROM chat_messages AS m
  WHERE m.session_id = chat_sessions.id
);
DELETE FROM chat_meta
WHERE key = 'active_session_id'
  AND value NOT IN (SELECT id FROM chat_sessions);
COMMIT;
`);
}

function printSessionPreview(sessions) {
  const preview = sessions.slice(0, 20);
  for (const session of preview) {
    console.log(`- ${session.id} | ${session.title} | updated ${session.updatedAt}`);
  }

  if (sessions.length > preview.length) {
    console.log(`...and ${sessions.length - preview.length} more`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const dbPath = options.dbPath ?? defaultChatDatabasePath();

  if (!fs.existsSync(dbPath)) {
    console.log(`Chat database not found: ${dbPath}`);
    return;
  }

  await assertChatDatabase(dbPath);

  const beforeCount = await getSessionCount(dbPath);
  const emptySessions = await listEmptySessions(dbPath);
  console.log(`Chat database: ${dbPath}`);
  console.log(`Total sessions: ${beforeCount}`);
  console.log(`Empty sessions: ${emptySessions.length}`);

  if (emptySessions.length > 0) {
    printSessionPreview(emptySessions);
  }

  if (!options.apply) {
    console.log('Dry run only. Re-run with --apply to delete these empty sessions.');
    return;
  }

  if (emptySessions.length === 0) {
    console.log('Nothing to delete.');
    return;
  }

  await pruneEmptySessions(dbPath);
  const afterCount = await getSessionCount(dbPath);
  console.log(`Deleted empty sessions: ${beforeCount - afterCount}`);
  console.log(`Remaining sessions: ${afterCount}`);
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exitCode = 1;
});
