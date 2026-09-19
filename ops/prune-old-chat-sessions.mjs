import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RESET_VERSION = 8;
const PENDING = 'chat_history_v8_cleanup_pending';
const CLEANUP_DIRECTORIES = ['attachments', 'history-backups', 'pending-history-files'];

export function defaultChatDatabasePath() {
  const data = process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support')
    : process.platform === 'win32'
      ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
      : process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(data, 'com.qzq.zpet', 'chat', 'chat.sqlite');
}

function parseArgs(args) {
  const options = { apply: false, db: defaultChatDatabasePath() };
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--apply') options.apply = true;
    else if (args[index] === '--db' && args[index + 1] && !args[index + 1].startsWith('--')) options.db = path.resolve(args[++index]);
    else if (args[index] === '--help' || args[index] === '-h') options.help = true;
    else throw new Error(`Unknown or incomplete option: ${args[index]}`);
  }
  return options;
}

// Keep the SQLite write lock across filesystem cleanup, so the native reset and
// this tool cannot clear the marker and save new attachments under each other.
function openSqlite(db, readonly) {
  const child = spawn('sqlite3', ['-batch', '-bail', ...(readonly ? ['-readonly'] : []), db], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '', errors = '', pending, sequence = 0, ended = false;
  const completion = new Promise((resolve, reject) => {
    child.on('error', error => { ended = true; pending?.reject(error); pending = undefined; reject(error); });
    child.on('close', code => {
      ended = true;
      const error = new Error(errors.trim() || `sqlite3 exited with code ${code}`);
      pending?.reject(error); pending = undefined;
      if (code === 0) resolve(); else reject(error);
    });
  });
  // A command handles the same rejection; keep early process exits from becoming unhandled.
  completion.catch(() => undefined);
  child.stdin.on('error', error => { pending?.reject(error); pending = undefined; });
  child.stderr.on('data', chunk => { errors += chunk; });
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, ''); buffer = buffer.slice(index + 1);
      if (pending && line === pending.token) {
        const current = pending; pending = undefined; current.resolve(current.lines.join('\n'));
      } else pending?.lines.push(line);
    }
  });
  return {
    command(sql) {
      if (ended) return Promise.reject(new Error(errors.trim() || 'SQLite connection closed'));
      if (pending) return Promise.reject(new Error('Concurrent SQLite command'));
      return new Promise((resolve, reject) => {
        const token = `ZPET_RECEIPT_${++sequence}`;
        pending = { token, lines: [], resolve, reject };
        child.stdin.write(`${sql}\n.print ${token}\n`);
      });
    },
    async close() { child.stdin.end(); await completion; },
  };
}

export async function pruneOldChatSessions({ db: inputPath, apply = false }) {
  const db = path.resolve(inputPath);
  const root = path.dirname(db);
  // Cleanup is intentionally confined to the standard chat data directory.
  if (path.basename(db) !== 'chat.sqlite' || path.basename(root) !== 'chat') throw new Error('--db must point to a chat/chat.sqlite database');
  try {
    const info = await fs.lstat(db);
    if (!info.isFile() || info.isSymbolicLink() || (await fs.lstat(root)).isSymbolicLink()) throw new Error('Refusing a linked or non-regular chat database path');
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'missing', database: db, deletedSessions: 0 };
    throw error;
  }
  const sqlite = openSqlite(db, !apply);
  const query = async sql => JSON.parse(await sqlite.command(sql) || '[]');
  let transaction = false;
  try {
    await sqlite.command('.timeout 5000\n.mode json\nPRAGMA foreign_keys = ON;');
    const tables = new Set((await query("SELECT name FROM sqlite_master WHERE type='table';")).map(row => row.name));
    for (const table of ['chat_meta', 'chat_sessions', 'chat_messages']) {
      if (!tables.has(table)) throw new Error(`Not a z-pet chat database: missing ${table}`);
    }
    if (apply) { await sqlite.command('BEGIN IMMEDIATE;'); transaction = true; }
    const versionValue = (await query("SELECT value FROM chat_meta WHERE key='schema_version';"))[0]?.value;
    const version = Number(versionValue);
    if (!Number.isInteger(version) || version < 1 || version > RESET_VERSION) throw new Error(`Unsupported chat schema version: ${versionValue ?? 'missing'}`);
    const sessions = Number((await query('SELECT COUNT(*) AS count FROM chat_sessions;'))[0].count);
    let cleanupPending = (await query(`SELECT value FROM chat_meta WHERE key='${PENDING}';`)).length > 0;
    const old = version < RESET_VERSION;
    if (!apply) return { status: old || cleanupPending ? 'preview' : 'current', database: db, schemaVersion: version, sessionsToDelete: old ? sessions : 0, cleanupPending, cleanupDirectories: old || cleanupPending ? CLEANUP_DIRECTORIES : [] };
    if (old) {
      await sqlite.command(`${['chat_action_events', 'chat_attachments', 'chat_messages', 'chat_sessions'].filter(table => tables.has(table)).map(table => `DELETE FROM ${table};`).join('\n')}
DELETE FROM chat_meta WHERE key='active_session_id';
INSERT INTO chat_meta (key,value,updated_at) VALUES ('chat_history_v1_imported_at','disabled-by-linear-history-reset-v8',datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at;
INSERT INTO chat_meta (key,value,updated_at) VALUES ('${PENDING}','1',datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at;
COMMIT;`);
      transaction = false;
      // Commit the reset before files are removed. Failures leave a durable marker.
      await sqlite.command('BEGIN IMMEDIATE;'); transaction = true;
      cleanupPending = (await query(`SELECT value FROM chat_meta WHERE key='${PENDING}';`)).length > 0;
    }
    if (cleanupPending) {
      for (const name of CLEANUP_DIRECTORIES) {
        const target = path.join(root, name);
        let info;
        try { info = await fs.lstat(target); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
        if (info.isSymbolicLink()) await fs.unlink(target);
        else await fs.rm(target, { recursive: info.isDirectory(), force: true });
      }
      if (process.platform !== 'win32') {
        const directory = await fs.open(root, 'r');
        try { await directory.sync(); } finally { await directory.close(); }
      }
      await sqlite.command(`DELETE FROM chat_meta WHERE key='${PENDING}';`);
    }
    await sqlite.command('COMMIT;'); transaction = false;
    return { status: old || cleanupPending ? 'cleared' : 'current', database: db, schemaVersion: version, deletedSessions: old ? sessions : 0 };
  } finally {
    if (transaction) await sqlite.command('ROLLBACK;').catch(() => undefined);
    await sqlite.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: npm run ops:prune-old-chat-sessions -- [--db /path/chat/chat.sqlite] [--apply]\nDefault: preview only. --apply deletes pre-v8 chat history and old chat files without backup.\nClose the desktop app before applying. Current v8 sessions are preserved. Requires sqlite3 on PATH.');
    return;
  }
  console.log(JSON.stringify(await pruneOldChatSessions(options), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
