import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { arch, homedir, platform, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createVite } from 'vite';
import { createE2eCapabilityOverlay } from '../e2e-capability-overlay.mjs';
import { prepareDevResources } from '../prepare-dev-resources.mjs';
import { checkpointNames, imageBase64, turns } from './fixtures.mjs';
import { createForkProvider } from './provider.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const windows = platform() === 'win32' && arch() === 'x64';
if (!windows && (platform() !== 'darwin' || arch() !== 'arm64')) throw new Error('This WebView fixture requires macOS arm64 or Windows x64');
const sqlite = windows ? await import('node:sqlite') : undefined;
if (process.cwd() !== resolve(root)) throw new Error('Run this fixture from the repository root');

prepareDevResources();
const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'zpet-fork-e2e-')));
const profile = join(sandbox, 'profile');
mkdirSync(profile);
const fixtureFile = join(sandbox, 'work.txt');
const fixtureText = 'Original operation result for fork acceptance';
writeFileSync(fixtureFile, fixtureText);
const directory = join(profile, 'data', 'conversations');
const chat = join(directory, 'chat.sqlite');
const host = join(directory, 'hosted-turns.sqlite');
const sessions = join(directory, 'pi-sessions');
const targetDirectory = process.env.CARGO_TARGET_DIR
  ? resolve(process.env.CARGO_TARGET_DIR)
  : join('src-tauri', 'target');
const binary = resolve(targetDirectory, 'debug', windows ? 'z-pet.exe' : 'z-pet');
const identifier = `com.qzq.zpet.fork-e2e-${Date.now()}-${process.pid}`;
const state = {};
const provider = createForkProvider({ fixtureFile, fixtureText, state });
let phase;
let origin;
let vite;
let child;
let error;
let interrupted = false;

function kill(signal = 'SIGKILL') {
  if (!child?.pid) return;
  if (windows) {
    if (child.exitCode === null && child.signalCode === null) {
      spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    }
    return;
  }
  try { process.kill(-child.pid, signal); }
  catch (error) {
    if (error.code !== 'ESRCH' && !(error.code === 'EPERM' && (child.exitCode !== null || child.signalCode !== null))) throw error;
  }
}
function signal() { interrupted = true; kill(); }
process.on('SIGINT', signal);
process.on('SIGTERM', signal);

async function handle(req, res) {
  let body = '';
  if (req.method === 'POST') {
    for await (const chunk of req) body += chunk;
    body = JSON.parse(body);
  }
  if (req.url === '/v1/chat/completions') return provider.handle(req, res, body);
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/stage') {
    res.end(JSON.stringify({ stage: phase.name, checkpoint: phase.checkpoint, state, origin }));
  } else if (req.url === '/ready') {
    if (req.method === 'POST') phase.ready = true;
    res.end(JSON.stringify({ ready: Boolean(phase.ready) }));
  } else if (req.url === '/error') {
    console.error('[model counts]', Object.fromEntries(provider.requests));
    throw new Error(body.label + ': ' + body.message);
  } else if (req.url === '/crashing') {
    equal(phase.name, 'crash');
    phase.armed = true;
    res.end('{}');
  } else if (req.url === '/done' || req.url === '/kill') {
    phase.finished = true;
    Object.assign(state, body);
    res.end('{}');
    kill(req.url === '/kill' ? 'SIGKILL' : 'SIGTERM');
  } else {
    res.writeHead(404).end('{}');
  }
}
const server = createServer((req, res) => {
  void handle(req, res).catch(failure => {
    error ??= failure;
    console.error('[fixture]', failure.message);
    res.destroy();
    kill();
  });
});

function sql(database, query) {
  if (sqlite) {
    const db = new sqlite.DatabaseSync(database);
    try {
      if (query.startsWith('SELECT ')) return JSON.stringify(db.prepare(query).all());
      db.exec(query);
      return '';
    } finally {
      db.close();
    }
  }
  return execFileSync('/usr/bin/sqlite3', ['-batch', '-json', database, query], { encoding: 'utf8' });
}
const rows = (database, query) => JSON.parse(sql(database, query) || '[]');
const id = value => "'" + value.replaceAll("'", "''") + "'";
function compareSource() {
  const condition = [state.source.sessionId, state.originalImage.sessionId].map(id).join(',');
  const stored = rows(host, `SELECT * FROM turn_sessions WHERE conversation_id IN (${condition}) ORDER BY conversation_id`);
  equal(stored.length, 2, 'both sources have durable bindings');
  return {
    sessions: stored,
    displaySessions: sql(chat, `SELECT * FROM chat_sessions WHERE id IN (${condition}) ORDER BY id`),
    users: sql(host, `SELECT * FROM turn_user_messages WHERE conversation_id IN (${condition}) ORDER BY message_id`),
    attempts: sql(host, `SELECT * FROM turn_attempts WHERE conversation_id IN (${condition}) ORDER BY sequence`),
    projection: sql(chat, `SELECT * FROM chat_messages WHERE session_id IN (${condition}) ORDER BY id`),
    attachments: sql(chat, `SELECT * FROM chat_attachments WHERE session_id IN (${condition}) ORDER BY id`),
    piFiles: stored.map(row => readFileSync(join(sessions, row.pi_session_file))),
  };
}
function attachmentPath(attachment) {
  ok(attachment.storageRef.startsWith('chat/attachments/'), 'controlled attachment storage');
  return join(directory, attachment.storageRef.slice('chat/'.length));
}
function assertIndependentImage(original, copy) {
  const a = attachmentPath(original);
  const b = attachmentPath(copy);
  ok(a !== b && statSync(a).ino !== statSync(b).ino, 'independent image files');
  deepStrictEqual(readFileSync(a), readFileSync(b), 'branch image bytes match source');
  equal(readFileSync(b).toString('base64'), imageBase64, 'branch image bytes match original fixture');
}
function simulateLostProjection() {
  const targets = [state.created.a, state.created.b, state.created.second, state.created.image].map(id).join(',');
  sql(chat, `PRAGMA foreign_keys = ON; DELETE FROM chat_messages WHERE session_id IN (${targets})`);
  sql(host, `UPDATE turn_attempts SET projection_pending = 1 WHERE conversation_id IN (${targets})`);
}
function assertNoOrphans() {
  const files = readdirSync(sessions, { recursive: true }).filter(path => statSync(join(sessions, path)).isFile());
  const bindings = rows(host, 'SELECT pi_session_file FROM turn_sessions WHERE pi_session_file IS NOT NULL');
  deepStrictEqual(files.sort(), bindings.map(row => row.pi_session_file).sort(), 'all Pi files have exactly one binding');
  const attachments = readdirSync(join(directory, 'attachments'), { recursive: true })
    .map(path => join('attachments', path)).filter(path => statSync(join(directory, path)).isFile());
  const refs = rows(chat, 'SELECT storage_ref FROM chat_attachments');
  deepStrictEqual(attachments.map(path => path.split(sep).join('/')).sort(), refs.map(row => row.storage_ref.slice('chat/'.length)).sort(), 'every stored attachment has one row');
  const projections = new Set(rows(chat, 'SELECT id FROM chat_sessions').map(row => row.id));
  const turns = rows(host, 'SELECT conversation_id FROM turn_sessions');
  ok(turns.every(row => projections.has(row.conversation_id)), 'every hosted binding has a display session');
}
async function runStage(name, { checkpoint, build = false } = {}) {
  if (interrupted) throw new Error('Fixture interrupted');
  phase = { name, checkpoint };
  const args = build ? ['node_modules/@tauri-apps/cli/tauri.js', 'dev', '--no-watch', '--config', join(sandbox, 'tauri.json')] : [];
  child = spawn(build ? process.execPath : binary, args, {
    env: {
      ...process.env,
      ZPET_HOSTED_CHAT_FORK: name === 'rebuild' ? '0' : '1',
      ZPET_PROFILE_HOME: profile,
      ZPET_CREDENTIALS_FILE: join(profile, 'credentials.json'),
      ZPET_CHAT_DIAGNOSTICS: 'off',
      ZPET_FORK_E2E_CRASH_AT: name === 'crash' ? checkpoint : '',
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost',
    },
    detached: true,
    stdio: 'inherit',
  });
  const timeout = setTimeout(() => {
    error = new Error('Timed out in ' + name);
    kill();
  }, build ? 240_000 : 90_000);
  try {
    const [code, signal] = await once(child, 'close');
    if (error) throw error;
    if (name === 'crash') {
      ok(phase.armed && code === 88 && signal === null, 'injected process exit at ' + checkpoint);
    } else {
      ok(phase.finished, name + ' exited before its acceptance checks');
    }
  } finally {
    clearTimeout(timeout);
    kill();
    child = undefined;
  }
  console.log('[stage]', name, checkpoint ?? '', 'passed');
}

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  vite = await createVite({
    cacheDir: join(sandbox, 'vite-cache'),
    server: {
      host: '127.0.0.1',
      port: 1421,
      strictPort: false,
      hmr: false,
      proxy: { '/fork-qa': { target: origin, rewrite: path => path.slice('/fork-qa'.length) } },
    },
    plugins: [{
      name: 'hosted-fork-e2e',
      transformIndexHtml: () => [{
        tag: 'script', attrs: { type: 'module', src: '/ops/hosted-chat-fork-webview-e2e/webview.ts' },
      }],
    }],
  });
  await vite.listen();
  const config = createE2eCapabilityOverlay({ capabilitiesDirectory: 'src-tauri/capabilities', identifier });
  config.productName = 'z-pet Fork QA';
  config.build = { beforeDevCommand: '', devUrl: 'http://127.0.0.1:' + vite.httpServer.address().port };
  config.app.security.capabilities.push({
    identifier: 'hosted-fork-e2e-profile-check', local: true, windows: ['main', 'pet-chat'],
    permissions: ['core:path:allow-resolve-directory'],
  }, {
    identifier: 'hosted-fork-e2e-resize', local: true, windows: ['pet-chat'],
    permissions: ['core:window:allow-set-min-size', 'core:window:allow-set-max-size'],
  });
  writeFileSync(join(sandbox, 'tauri.json'), JSON.stringify(config));
  await runStage('seed', { build: true });
  const standingProviderRequests = new Map(provider.requests);
  await runStage('recovered');
  const snapshot = compareSource();
  await runStage('create');
  deepStrictEqual(compareSource(), snapshot, 'source rows, attachment metadata and Pi bytes match before and after');
  deepStrictEqual(provider.requests, standingProviderRequests, 'zero model requests for recovered source and new forks');
  assertIndependentImage(state.originalImage.attachment, state.created.attachment);
  state.imageForkReference = `zpet-attachment:${state.created.image}/${state.created.attachment.id}`;
  simulateLostProjection();
  await runStage('rebuild');
  ok(!existsSync(attachmentPath(state.originalImage.attachment)), 'deleting source removed its image');
  await runStage('image-follow-up');
  await runStage('seed-crash');
  const beforeCrashes = new Map(provider.requests);
  const resumed = new Set();
  for (const checkpoint of checkpointNames) {
    const before = rows(host, 'SELECT conversation_id FROM turn_sessions').length;
    await runStage('crash', { checkpoint });
    const request = id('fork-crash-' + checkpoint);
    const [saved] = rows(host, `SELECT intent_json, phase FROM hosted_forks WHERE request_id = ${request}`);
    const targetId = JSON.parse(saved.intent_json).session.id;
    const expectedPhase = checkpoint === 'before-receipt' ? 2
      : ['host', 'projection-transaction', 'projection'].includes(checkpoint) ? 1 : 0;
    equal(saved.phase, expectedPhase, 'durable request is at the expected checkpoint');
    await runStage('resume-crash', { checkpoint });
    equal(state.resumed.checkpoint, checkpoint);
    equal(state.resumed.id, targetId, 'retry returns the ID reserved before shutdown');
    ok(!resumed.has(state.resumed.id), 'different requests produce distinct forks');
    resumed.add(state.resumed.id);
    assertIndependentImage(state.crashSource.attachment, state.resumed.attachment);
    const extra = state.resumed.another ? 1 : 0;
    if (extra) {
      ok(!resumed.has(state.resumed.another.id), 'explicit new action has a fresh fork identity');
      assertIndependentImage(state.crashSource.attachment, state.resumed.another.attachment);
    }
    equal(rows(host, 'SELECT conversation_id FROM turn_sessions').length, before + 1 + extra, 'one hosted binding per branch request');
    assertNoOrphans();
  }
  deepStrictEqual(provider.requests, beforeCrashes, 'zero model requests during all crash and replay cases');
  const expected = new Map([
    [turns.source, 3], [turns.oldTail, 1], [turns.newTail, 1], [turns.stop, 1], [turns.failure, 1],
    [turns.image, 4], ['vision', 3], [turns.interruption, 1], [turns.continueA, 1], [turns.continueB, 1],
    [turns.imageFollowUp, 2],
  ]);
  deepStrictEqual(provider.requests, expected, 'only intended loopback model requests');
  console.log('[outcome]', JSON.stringify({
    status: 'pass', requests: [...provider.requests.values()].reduce((total, value) => total + value, 0),
    recoveryCheckpoints: checkpointNames, projectionRebuilds: state.rebuilt, originalSearchHits: state.searchHits,
    sourceRecordsAndPiUnchanged: true, createModelRequests: 0, createToolOperations: state.createToolOperations,
    reopenToolOperations: state.reopenedToolOperations, imageReadableAfterSourceDeletion: state.imageReadableAfterSourceDeletion,
    viewports: state.viewports,
  }));
} finally {
  kill();
  process.off('SIGINT', signal);
  process.off('SIGTERM', signal);
  server.closeAllConnections();
  server.close();
  await vite?.close();
  const support = windows
    ? [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).map(base => join(base, identifier))
    : [join(homedir(), 'Library', 'Application Support', identifier)];
  for (const path of [sandbox, ...support]) rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
