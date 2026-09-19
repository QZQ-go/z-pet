import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })));
const script = path.resolve('ops/prune-old-chat-sessions.mjs');
function sql(db: string, query: string) { return execFileSync('sqlite3', ['-batch', db, query], { encoding: 'utf8' }).trim(); }
function setup(version = 7) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zpet-prune-old-')); roots.push(root);
  const chat = path.join(root, 'chat'); fs.mkdirSync(chat);
  const db = path.join(chat, 'chat.sqlite');
  sql(db, `PRAGMA foreign_keys=ON;
CREATE TABLE chat_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE chat_sessions(id TEXT PRIMARY KEY);
CREATE TABLE chat_messages(id TEXT PRIMARY KEY,session_id TEXT REFERENCES chat_sessions(id) ON DELETE CASCADE);
CREATE TABLE chat_attachments(id TEXT PRIMARY KEY,message_id TEXT REFERENCES chat_messages(id) ON DELETE CASCADE);
CREATE TABLE chat_action_events(id TEXT PRIMARY KEY,session_id TEXT REFERENCES chat_sessions(id) ON DELETE CASCADE);
INSERT INTO chat_meta VALUES ('schema_version','${version}','now'),('active_session_id','old','now');
INSERT INTO chat_sessions VALUES ('old'); INSERT INTO chat_messages VALUES ('message','old');
INSERT INTO chat_attachments VALUES ('image','message'); INSERT INTO chat_action_events VALUES ('action','old');`);
  for (const name of ['attachments', 'history-backups', 'pending-history-files']) {
    fs.mkdirSync(path.join(chat, name)); fs.writeFileSync(path.join(chat, name, 'old.txt'), 'old data');
  }
  fs.writeFileSync(path.join(root, 'keep.txt'), 'unrelated');
  return { root, chat, db };
}
function run(db: string, apply = false) {
  return JSON.parse(execFileSync(process.execPath, [script, '--db', db, ...(apply ? ['--apply'] : [])], { encoding: 'utf8', timeout: 10_000 }));
}

describe.skipIf(spawnSync('sqlite3', ['--version']).status !== 0)('development chat history cleanup CLI', () => {
  it('previews without changing data, clears old history without a backup, and is repeatable', () => {
    const f = setup();
    expect(run(f.db)).toMatchObject({ status: 'preview', sessionsToDelete: 1 });
    expect(sql(f.db, 'SELECT COUNT(*) FROM chat_messages;')).toBe('1');
    expect(fs.existsSync(path.join(f.chat, 'attachments', 'old.txt'))).toBe(true);
    expect(run(f.db, true)).toMatchObject({ status: 'cleared', deletedSessions: 1, schemaVersion: 7 });
    for (const table of ['chat_sessions', 'chat_messages', 'chat_attachments', 'chat_action_events']) expect(sql(f.db, `SELECT COUNT(*) FROM ${table};`)).toBe('0');
    expect(sql(f.db, "SELECT value FROM chat_meta WHERE key='schema_version';")).toBe('7');
    expect(sql(f.db, "SELECT COUNT(*) FROM chat_meta WHERE key IN ('active_session_id','chat_history_v8_cleanup_pending');")).toBe('0');
    for (const name of ['attachments', 'history-backups', 'pending-history-files']) expect(fs.existsSync(path.join(f.chat, name))).toBe(false);
    expect(fs.readFileSync(path.join(f.root, 'keep.txt'), 'utf8')).toBe('unrelated');
    expect(run(f.db, true).deletedSessions).toBe(0);
  });

  it('keeps v8 new sessions and files on repeated runs', () => {
    const f = setup(8);
    expect(run(f.db, true)).toMatchObject({ status: 'current', deletedSessions: 0 });
    expect(sql(f.db, 'SELECT COUNT(*) FROM chat_sessions;')).toBe('1');
    expect(fs.readFileSync(path.join(f.chat, 'attachments', 'old.txt'), 'utf8')).toBe('old data');
  });

  it('finishes an interrupted v8 reset and unlinks directory symlinks without following them', () => {
    const f = setup(8);
    sql(f.db, "PRAGMA foreign_keys=ON; DELETE FROM chat_sessions; INSERT INTO chat_meta VALUES ('chat_history_v8_cleanup_pending','1','now');");
    fs.rmSync(path.join(f.chat, 'attachments'), {recursive:true});
    const external = path.join(f.root, 'workspace'); fs.mkdirSync(external); fs.writeFileSync(path.join(external, 'keep.txt'), 'keep');
    fs.symlinkSync(external, path.join(f.chat, 'attachments'), process.platform === 'win32' ? 'junction' : 'dir');
    expect(run(f.db, true)).toMatchObject({ status: 'cleared', deletedSessions: 0 });
    expect(fs.readFileSync(path.join(external, 'keep.txt'), 'utf8')).toBe('keep');
    expect(sql(f.db, "SELECT COUNT(*) FROM chat_meta WHERE key='chat_history_v8_cleanup_pending';")).toBe('0');
  });

  it('rolls back database deletion if SQL fails, leaving files untouched', () => {
    const f = setup();
    sql(f.db, "CREATE TRIGGER deny_delete BEFORE DELETE ON chat_sessions BEGIN SELECT RAISE(ABORT, 'injected failure'); END;");
    expect(() => run(f.db, true)).toThrow();
    expect(sql(f.db, 'SELECT COUNT(*) FROM chat_messages;')).toBe('1');
    expect(fs.existsSync(path.join(f.chat, 'attachments', 'old.txt'))).toBe(true);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('retains the reset marker on filesystem failure and completes it on retry', () => {
    const f = setup();
    const attachments = path.join(f.chat, 'attachments');
    fs.chmodSync(attachments, 0o000);
    try {
      expect(() => run(f.db, true)).toThrow();
      expect(sql(f.db, 'SELECT COUNT(*) FROM chat_sessions;')).toBe('0');
      expect(sql(f.db, "SELECT value FROM chat_meta WHERE key='chat_history_v8_cleanup_pending';")).toBe('1');
    } finally { fs.chmodSync(attachments, 0o700); }
    expect(run(f.db, true)).toMatchObject({ status: 'cleared', deletedSessions: 0 });
    expect(sql(f.db, "SELECT COUNT(*) FROM chat_meta WHERE key='chat_history_v8_cleanup_pending';")).toBe('0');
  });

  it('rejects unknown schema and unsafe database paths without deleting files', () => {
    const f = setup(99);
    expect(() => run(f.db, true)).toThrow();
    expect(sql(f.db, 'SELECT COUNT(*) FROM chat_sessions;')).toBe('1');
    const linked = path.join(f.root, 'linked'); fs.symlinkSync(f.chat, linked, process.platform === 'win32' ? 'junction' : 'dir');
    expect(() => run(path.join(linked, 'chat.sqlite'), true)).toThrow();
    expect(fs.existsSync(path.join(f.chat, 'history-backups', 'old.txt'))).toBe(true);
  });
});
