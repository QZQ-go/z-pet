#!/usr/bin/env node
/**
 * Upgrade -> rollback -> re-switch drill between the OLD window-path app and
 * the NEW hosted-turn app on one throwaway drill profile.
 *
 * Usage (from the NEW tree root):
 *   node ops/upgrade-drill/run.mjs --old-tree /path/to/old-tree [--keep-going]
 *     [--stop-after seed|upgrade|migration|rollback|reswitch]
 *
 * Phases (single throwaway profile P, one fixed Tauri identifier):
 *   seed     OLD tree app, window path: fixture connection + conversations C1/C2/C3,
 *            baseline from SQLite and DOM, verified `--export-profile`, copy P -> P-seed.
 *   upgrade  NEW tree app on P: settings intact, conversations become read-only history
 *            with a notice, send in C1 lands in a NEW hosted session, N1 completes two
 *            hosted turns, verified `--export-profile`, staging migration + real
 *            TurnStore/WebView verification of the migrated profile P-migrated.
 *   rollback OLD tree app on P after OLD `--restore-profile` of the pre-upgrade backup:
 *            original conversations back, window-path send works, record what the old
 *            version shows for post-upgrade data (N1 / the C1 fork session).
 *   reswitch NEW tree app on P after NEW `--restore-profile` of the post-upgrade backup:
 *            C1-C3, the fork session and N1 back as they were, sending works.
 *
 * Results: local/e2e/upgrade-drill/upgrade-drill-<platform>-<arch>.{json,md} plus a
 * per-run log directory under local/e2e/upgrade-drill/upgrade-drill-run-<id>/
 * (override the directory with ZPET_LAB_RESULTS). GUI runs take the shared
 * lock local/e2e/.gui-lock (override with ZPET_GUI_LOCK).
 */

import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, platform, arch, tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createServer as createVite } from 'vite';
import { createE2eCapabilityOverlay } from '../e2e-capability-overlay.mjs';
import { prepareDevResources } from '../prepare-dev-resources.mjs';

const windows = process.platform === 'win32';
const repository = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const samePath = (a, b) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
if (!samePath(process.cwd(), repository)) {
  throw new Error('Run this drill from the NEW tree root');
}

// ---------------------------------------------------------------------------
// Argument parsing and fixed layout
// ---------------------------------------------------------------------------

function parseArguments(argv) {
  const options = { keepGoing: false, stopAfter: null, oldTree: null };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--keep-going') options.keepGoing = true;
    else if (value === '--stop-after') options.stopAfter = argv[++index];
    else if (value === '--old-tree') options.oldTree = argv[++index];
    else throw new Error(`Unknown argument: ${value}`);
  }
  if (!options.oldTree) throw new Error('Usage: node ops/upgrade-drill/run.mjs --old-tree <old tree root> [--keep-going] [--stop-after <phase>]');
  options.oldTree = resolve(options.oldTree);
  if (!existsSync(join(options.oldTree, 'src-tauri', 'tauri.conf.json'))) {
    throw new Error(`--old-tree does not look like a z-pet tree: ${options.oldTree}`);
  }
  if (samePath(options.oldTree, repository)) throw new Error('--old-tree must differ from the NEW tree');
  if (options.stopAfter && !['seed', 'upgrade', 'migration', 'rollback', 'reswitch'].includes(options.stopAfter)) {
    throw new Error(`--stop-after must name a phase, got: ${options.stopAfter}`);
  }
  return options;
}

const options = { keepGoing: false, oldTree: null };
let runId = '';
const rolloutRoot = process.env.ZPET_LAB_RESULTS
  ? resolve(process.env.ZPET_LAB_RESULTS)
  : join(repository, 'local', 'e2e', 'upgrade-drill');
let runDirectory = '';
let backupsDirectory = '';
let scratchDirectory = '';
const guiLock = process.env.ZPET_GUI_LOCK ? resolve(process.env.ZPET_GUI_LOCK) : join(repository, 'local', 'e2e', '.gui-lock');
let resultJsonPath = '';
let resultMarkdownPath = '';
let identifier = '';
let profile = '';
let profileSeedSnapshot = '';
let stagingConversations = '';
let profileMigrated = '';
let credentialsFile = '';
let oldBinary = '';
let newBinary = '';

function prepareRunLayout() {
  Object.assign(options, parseArguments(process.argv.slice(2)));
  runId = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + process.pid;
  runDirectory = join(rolloutRoot, `upgrade-drill-run-${runId}`);
  backupsDirectory = join(runDirectory, 'backups');
  scratchDirectory = join(runDirectory, 'scratch');
  resultJsonPath = join(rolloutRoot, `upgrade-drill-${platform()}-${arch()}.json`);
  resultMarkdownPath = join(rolloutRoot, `upgrade-drill-${platform()}-${arch()}.md`);
  identifier = `com.qzq.zpet.upgrade-drill-${runId}`;
  profile = join(runDirectory, 'profile');
  profileSeedSnapshot = join(runDirectory, 'profile-seed');
  stagingConversations = join(runDirectory, 'staging', 'data', 'conversations');
  profileMigrated = join(runDirectory, 'profile-migrated');
  credentialsFile = join(profile, 'credentials.json');
  oldBinary = join(options.oldTree, 'src-tauri', 'target', 'debug', windows ? 'z-pet.exe' : 'z-pet');
  newBinary = join(repository, 'src-tauri', 'target', 'debug', windows ? 'z-pet.exe' : 'z-pet');
  for (const directory of [rolloutRoot, runDirectory, backupsDirectory, scratchDirectory]) mkdirSync(directory, { recursive: true });
  mkdirSync(profile);
}

const log = (...parts) => console.log(new Date().toISOString().slice(11, 23), '[drill]', ...parts);
const logError = (...parts) => console.error(new Date().toISOString().slice(11, 23), '[drill]', ...parts);

// ---------------------------------------------------------------------------
// Small pure helpers (also exercised by run.test.mjs)
// ---------------------------------------------------------------------------

/** Extracts plain text from a Chat Completions message content (string or parts array). */
export function contentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter(part => part && (part.type === 'text' || typeof part.text === 'string'))
      .map(part => part.text ?? '')
      .join('');
  }
  return '';
}

/** Keep only user/assistant entries of a request, normalized to {role, text}. */
export function conversationMessages(requestMessages) {
  return (requestMessages ?? [])
    .filter(message => message?.role === 'user' || message?.role === 'assistant')
    .map(message => ({ role: message.role, text: contentText(message.content) }));
}

/** The turn id is the last user message text of the request. */
export function turnIdOf(requestMessages) {
  const users = (requestMessages ?? []).filter(message => message?.role === 'user');
  return contentText(users.at(-1)?.content);
}

/** Compare a request's user/assistant sequence with the expected one. */
export function matchesSequence(actual, expected) {
  return actual.length === expected.length
    && actual.every((message, index) => message.role === expected[index].role && message.text === expected[index].text);
}

/**
 * Messages of one conversation in linear-history order: walk parent links from
 * current_message_id, matching what the window path rendered and what the
 * staging migration replays into Pi.
 */
export function linearMessages(rows, currentMessageId) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const reversed = [];
  const visited = new Set();
  let cursor = currentMessageId ?? null;
  while (cursor != null) {
    if (visited.has(cursor)) throw new Error(`message parent cycle at ${cursor}`);
    visited.add(cursor);
    const row = byId.get(cursor);
    if (!row) throw new Error(`current path references missing message ${cursor}`);
    reversed.push(row);
    cursor = row.parent_id ?? null;
  }
  return reversed.reverse();
}

/** Aggregate check results; names of failed checks become the phase failures. */
export function collectChecks(checks) {
  return checks.map(check => (typeof check === 'string' ? { name: check, pass: false, detail: 'missing' } : check));
}

export function failedChecks(checks) {
  return collectChecks(checks).filter(check => !check.pass).map(check => check.name);
}

// ---------------------------------------------------------------------------
// Check / receipt bookkeeping
// ---------------------------------------------------------------------------

let results = null;

function prepareResults() {
  results = {
    run: {
      runId,
      startedAt: new Date().toISOString(),
      platform: platform(),
      arch: arch(),
      identifier,
      newTree: repository,
      oldTree: options.oldTree,
      keepGoing: options.keepGoing,
    },
    phases: {},
  };
}

function writeResults() {
  writeFileSync(resultJsonPath, `${JSON.stringify(results, null, 2)}\n`);
}

function recordPhase(name, data) {
  results.phases[name] = { ...(results.phases[name] ?? {}), ...data };
  writeResults();
}

// ---------------------------------------------------------------------------
// Loopback Chat Completions fixture
// ---------------------------------------------------------------------------

const fixtureRequests = new Map();
let fixtureServer = null;
let fixtureOrigin = null;

function startFixture() {
  fixtureServer = createServer((request, response) => {
    void handleFixture(request, response).catch(error => {
      logError('[fixture error]', error);
      response.destroy();
    });
  });
  return new Promise(resolvePromise => {
    fixtureServer.listen(0, '127.0.0.1', () => {
      fixtureOrigin = `http://127.0.0.1:${fixtureServer.address().port}`;
      log('fixture listening', fixtureOrigin);
      resolvePromise();
    });
  });
}

async function handleFixture(request, response) {
  const url = new URL(request.url, fixtureOrigin);
  if (url.pathname === '/report') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const receipt = JSON.parse(body);
    log('[receipt]', receipt.id, JSON.stringify(receipt).slice(0, 600));
    receiptChannel(receipt);
    response.end();
    return;
  }
  if (url.pathname === '/requests') {
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(Object.fromEntries(fixtureRequests)));
    return;
  }
  if (url.pathname !== '/v1/chat/completions') {
    response.writeHead(404).end();
    return;
  }
  let raw = '';
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  const turn = turnIdOf(body.messages);
  const record = {
    turn,
    messages: conversationMessages(body.messages),
    tools: (body.tools ?? []).map(tool => tool?.function?.name).filter(Boolean),
    at: new Date().toISOString(),
  };
  const list = fixtureRequests.get(turn) ?? [];
  list.push(record);
  fixtureRequests.set(turn, list);
  log('[request]', turn, list.length, record.tools.length);
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
  });
  const send = (delta, finish = null) => response.write(`data: ${JSON.stringify({
    id: 'chatcmpl-drill-fixture', object: 'chat.completion.chunk', created: 1, model: body.model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`);
  send({ role: 'assistant', content: `${turn}-reply` });
  send({}, 'stop');
  response.end('data: [DONE]\n\n');
}

/** One slot per receipt id; the runner decides what each phase waits for. */
let receiptWaiter = null;
const receipts = new Map();

function receiptChannel(receipt) {
  receipts.set(receipt.id, receipt);
  if (receiptWaiter && receiptWaiter.ids.includes(receipt.id)) {
    const waiter = receiptWaiter;
    receiptWaiter = null;
    waiter.resolve(receipt);
  }
}

function waitForReceipt(ids, timeoutMs) {
  for (const id of ids) if (receipts.has(id)) return Promise.resolve(receipts.get(id));
  return new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      receiptWaiter = null;
      rejectPromise(new Error(`timed out waiting for receipt ${ids.join(' / ')}`));
    }, timeoutMs);
    receiptWaiter = {
      ids,
      resolve: receipt => {
        clearTimeout(timer);
        resolvePromise(receipt);
      },
    };
  });
}

// ---------------------------------------------------------------------------
// GUI lock (only one GUI run / heavy build at a time on this machine)
// ---------------------------------------------------------------------------

function acquireGuiLock() {
  for (;;) {
    try {
      mkdirSync(guiLock);
      log('gui lock acquired');
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      log('gui lock held by another job; retrying in 15 s');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000);
    }
  }
}

function releaseGuiLock() {
  try {
    rmSync(guiLock, { recursive: true, force: true });
    log('gui lock released');
  } catch {
    // The lock lives in an ignored directory; losing it must not mask the outcome.
  }
}

// ---------------------------------------------------------------------------
// Application process handling (macOS and Windows)
// ---------------------------------------------------------------------------

let appChild = null;
let appClosed = true;

function signalAppGroup(signal) {
  if (!appChild?.pid || appClosed) return;
  if (windows) {
    spawnSync('taskkill', ['/PID', String(appChild.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-appChild.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

async function stopApp() {
  if (!appChild || appClosed) return;
  signalAppGroup('SIGINT');
  const timeout = setTimeout(() => signalAppGroup('SIGKILL'), 15000);
  try {
    await once(appChild, 'close');
  } finally {
    clearTimeout(timeout);
  }
  appClosed = true;
  // Give SQLite sidecars and Pi workers a moment to finish releasing files.
  await new Promise(resolvePromise => setTimeout(resolvePromise, 1200));
  log('application stopped');
}

async function launchApp(tree, mode, driverQuery, profileOverride = profile) {
  const launchProfile = profileOverride;
  const launchCredentials = launchProfile === profile ? credentialsFile : join(launchProfile, 'credentials.json');
  const driverUrl = `${join(repository, 'ops', 'upgrade-drill', 'webview.ts').replace(/\\/g, '/')}`;
  const dev = await createVite({
    root: tree,
    cacheDir: join(scratchDirectory, `vite-cache-${basename(tree)}-${mode}`),
    configFile: join(tree, 'vite.config.ts'),
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      hmr: false,
      fs: { allow: [repository, options.oldTree] },
      proxy: { '/drill': { target: fixtureOrigin, rewrite: path => path.slice('/drill'.length) } },
    },
    optimizeDeps: { force: true },
    plugins: [{
      name: 'upgrade-drill',
      transformIndexHtml() {
        const query = new URLSearchParams({ origin: fixtureOrigin, mode, ...driverQuery });
        return [{
          tag: 'script',
          attrs: { type: 'module', src: `/@fs/${driverUrl.replace(/^\/+/, '')}?${query}` },
        }];
      },
    }],
  });
  await dev.listen();
  const devUrl = `http://127.0.0.1:${dev.httpServer.address().port}`;
  log('vite serving', basename(tree), 'at', devUrl);
  const overlay = join(scratchDirectory, `tauri-${mode}.json`);
  const config = createE2eCapabilityOverlay({
    capabilitiesDirectory: join(tree, 'src-tauri', 'capabilities'),
    identifier,
  });
  config.build = { beforeDevCommand: '', devUrl };
  writeFileSync(overlay, JSON.stringify(config));
  prepareDevResources({ cwd: tree });
  const tauriCli = join(tree, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  log('launching', basename(tree), 'application on profile', launchProfile);
  appChild = spawn(process.execPath, [tauriCli, 'dev', '--no-watch', '--config', overlay], {
    cwd: tree,
    env: {
      ...process.env,
      ZPET_PROFILE_HOME: launchProfile,
      ZPET_CREDENTIALS_FILE: launchCredentials,
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost',
    },
    detached: !windows,
    stdio: 'inherit',
  });
  appClosed = false;
  appChild.once('close', () => { appClosed = true; });
  return async completionIds => {
    const receiptPromise = waitForReceipt(completionIds, 600000);
    const exitedTooEarly = once(appChild, 'close').then(() => {
      throw new Error(`application exited before the phase receipt arrived (${completionIds.join(' / ')})`);
    });
    try {
      return await Promise.race([receiptPromise, exitedTooEarly]);
    } finally {
      await stopApp();
      await dev.close();
    }
  };
}

// ---------------------------------------------------------------------------
// Profile CLI, SQLite reads, migration
// ---------------------------------------------------------------------------

function cliEnv() {
  return {
    ...process.env,
    ZPET_PROFILE_HOME: profile,
    ZPET_CREDENTIALS_FILE: credentialsFile,
  };
}

function runProfileCli(binary, args, label) {
  if (!existsSync(binary)) throw new Error(`${label} binary is missing: ${binary}`);
  const run = spawnSync(binary, args, { env: cliEnv(), encoding: 'utf8', timeout: 120000 });
  const parsed = { label, args, exitCode: run.status, stdout: run.stdout?.trim() ?? '', stderr: run.stderr?.trim() ?? '' };
  try {
    parsed.receipt = JSON.parse(parsed.stdout);
  } catch {
    parsed.receipt = null;
  }
  log(`[cli] ${label}`, 'exit', run.status, parsed.receipt ? `ok=${parsed.receipt.ok}` : parsed.stderr.slice(0, 200));
  return parsed;
}

function exportProfile(binary, label) {
  const before = existsSync(backupsDirectory) ? readdirSync(backupsDirectory) : [];
  const run = runProfileCli(binary, ['--export-profile', '--to', backupsDirectory], `${label} export-profile`);
  if (run.exitCode !== 0 || run.receipt?.ok !== true) {
    throw new Error(`${label} --export-profile failed: exit ${run.exitCode} ${run.stderr}`);
  }
  const created = readdirSync(backupsDirectory).filter(name => !before.includes(name) && !name.startsWith('.'));
  if (created.length !== 1) throw new Error(`expected exactly one new export directory, got ${JSON.stringify(created)}`);
  const directory = join(backupsDirectory, created[0]);
  recordPhase('exports', { [label]: { run, directory } });
  return { run, directory };
}

function restoreProfile(binary, exportDirectory, label) {
  const run = runProfileCli(binary, ['--restore-profile', exportDirectory], `${label} restore-profile`);
  if (run.exitCode !== 0 || run.receipt?.ok !== true) {
    throw new Error(`${label} --restore-profile failed: exit ${run.exitCode} ${run.stderr}`);
  }
  return run;
}

/** Copies the profile directory while the application is not running. */
function snapshotProfile(from, to) {
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true, force: false, errorOnExist: true });
  log('profile snapshot', to);
}

/** Opens a copy of chat.sqlite so WAL sidecars never get touched in place. */
function readChatStore(conversationsDirectory, tag) {
  if (!existsSync(join(conversationsDirectory, 'chat.sqlite'))) return null;
  const copyRoot = join(scratchDirectory, `sqlite-read-${tag}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(copyRoot, { recursive: true });
  for (const suffix of ['chat.sqlite', 'chat.sqlite-wal', 'chat.sqlite-shm']) {
    const source = join(conversationsDirectory, suffix);
    if (existsSync(source)) cpSync(source, join(copyRoot, suffix));
  }
  const database = new DatabaseSync(join(copyRoot, 'chat.sqlite'));
  try {
    const sessions = database.prepare('SELECT id, title, suite_id, current_message_id, created_at, updated_at FROM chat_sessions ORDER BY created_at, id').all();
    const attachments = database.prepare('SELECT count(*) AS count FROM chat_attachments').get().count;
    let actionEvents = 0;
    try {
      actionEvents = database.prepare('SELECT count(*) AS count FROM chat_action_events').get().count;
    } catch {
      actionEvents = -1;
    }
    const conversations = sessions.map(session => {
      const rows = database.prepare('SELECT id, parent_id, role, content, include_in_ai_history, created_at FROM chat_messages WHERE session_id = ?').all(session.id);
      let messages;
      try {
        messages = linearMessages(rows, session.current_message_id);
      } catch {
        messages = rows;
      }
      return {
        id: session.id,
        title: session.title,
        suiteId: session.suite_id,
        messageCount: rows.length,
        linearMessageCount: messages.length,
        messages: messages.map(message => ({ role: message.role, text: message.content, included: message.include_in_ai_history === 1 })),
      };
    });
    let activeSessionId = null;
    try {
      activeSessionId = database.prepare("SELECT value FROM chat_meta WHERE key = 'active_session_id'").get()?.value ?? null;
    } catch {
      activeSessionId = null;
    }
    const schemaVersion = database.prepare("SELECT value FROM chat_meta WHERE key = 'schema_version'").get()?.value ?? null;
    return {
      schemaVersion,
      activeSessionId,
      attachments,
      actionEvents,
      sessionCount: sessions.length,
      conversations,
    };
  } finally {
    database.close();
    rmSync(copyRoot, { recursive: true, force: true });
  }
}

function hostedStoreFacts(conversationsDirectory) {
  const turnDatabase = join(conversationsDirectory, 'hosted-turns.sqlite');
  const facts = { hostedTurnsDatabasePresent: existsSync(turnDatabase) };
  if (facts.hostedTurnsDatabasePresent) {
    const copyRoot = join(scratchDirectory, `turns-read-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
    mkdirSync(copyRoot, { recursive: true });
    for (const suffix of ['hosted-turns.sqlite', 'hosted-turns.sqlite-wal', 'hosted-turns.sqlite-shm']) {
      const source = join(conversationsDirectory, suffix);
      if (existsSync(source)) cpSync(source, join(copyRoot, suffix));
    }
    const database = new DatabaseSync(join(copyRoot, 'hosted-turns.sqlite'));
    try {
      facts.hostedSessions = database.prepare('SELECT count(*) AS count FROM turn_sessions').get().count;
      facts.hostedAttempts = database.prepare('SELECT count(*) AS count FROM turn_attempts').get().count;
    } catch (error) {
      facts.error = String(error);
    } finally {
      database.close();
      rmSync(copyRoot, { recursive: true, force: true });
    }
  }
  return facts;
}

function conversationDirectory() {
  return join(profile, 'data', 'conversations');
}

function requestsFor(turn) {
  return fixtureRequests.get(turn) ?? [];
}

function requestCheck(name, turn, expectedSequence, extra = {}) {
  const list = requestsFor(turn);
  if (list.length !== 1) {
    return { name: `${name}: exactly one fixture request for ${turn}`, pass: false, detail: `saw ${list.length}` };
  }
  const actual = list[0].messages;
  const pass = matchesSequence(actual, expectedSequence);
  return {
    name: `${name}: fixture request history for ${turn}`,
    pass,
    detail: pass ? 'sequence matched' : `expected ${JSON.stringify(expectedSequence)} got ${JSON.stringify(actual)}`,
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// Phase implementations
// ---------------------------------------------------------------------------

function baselineFromReceipts(seedReceipt) {
  const baseline = {};
  for (const key of ['c1', 'c2', 'c3']) {
    const observed = seedReceipt.conversations[key];
    const row = seedReceipt.sidebar.find(item => item.id === seedReceipt.ids[key]);
    baseline[key] = {
      id: seedReceipt.ids[key],
      title: row?.title ?? '',
      texts: (observed?.transcript ?? []).map(entry => entry.text),
      roles: (observed?.transcript ?? []).map(entry => entry.role),
    };
  }
  return baseline;
}

function encodedBaseline(baseline) {
  return { baseline: JSON.stringify(baseline) };
}

async function phaseSeed() {
  log('--- phase: seed (OLD tree, window path) ---');
  recordPhase('seed', { startedAt: new Date().toISOString() });
  receipts.clear();
  fixtureRequests.clear();
  const completion = await launchApp(options.oldTree, 'seed', {});
  let receipt;
  try {
    receipt = await completion(['seeded', 'error']);
  } finally {
    recordPhase('seed', { finishedAt: new Date().toISOString(), requests: Object.fromEntries(fixtureRequests) });
  }
  if (receipt.id === 'error') throw new Error(`seed phase driver error: ${receipt.message}`);
  if (receipt.id !== 'seeded') throw new Error(`seed phase ended unexpectedly: ${receipt.id}`);
  const configuredReceipt = receipts.get('configured') ?? null;
  if (!configuredReceipt) throw new Error('seed phase never reported the configured fixture connection');

  const store = readChatStore(conversationDirectory(), 'seed');
  if (!store) throw new Error('chat.sqlite was not created by the seed phase');
  recordPhase('seed', { domReceipt: receipt, configuredReceipt, store });

  const checks = [];
  for (const key of ['c1', 'c2', 'c3']) {
    const id = receipt.ids[key];
    const domConversation = receipt.conversations[key];
    const storeConversation = store.conversations.find(item => item.id === id);
    const domTitle = receipt.sidebar.find(item => item.id === id)?.title ?? '';
    checks.push({ name: `seed: conversation ${key} exists in DOM`, pass: Boolean(id && domConversation), detail: id ?? 'missing' });
    checks.push({
      name: `seed: conversation ${key} exists in chat.sqlite`,
      pass: Boolean(storeConversation),
      detail: storeConversation ? `${storeConversation.messageCount} messages` : 'missing',
    });
    if (storeConversation && domConversation) {
      const domTexts = domConversation.transcript.map(entry => entry.text);
      const storeTexts = storeConversation.messages.map(message => message.text);
      checks.push({
        name: `seed: ${key} message texts agree between DOM and store`,
        pass: domTexts.length === storeTexts.length && domTexts.every((text, index) => text === storeTexts[index]),
        detail: `dom=${domTexts.length} store=${storeTexts.length}`,
      });
      checks.push({
        name: `seed: ${key} title agrees between DOM and store`,
        pass: domTitle === storeConversation.title,
        detail: `dom="${domTitle}" store="${storeConversation.title}"`,
      });
    }
    const expectedTurns = { c1: 3, c2: 2, c3: 1 }[key];
    const turnNames = { c1: ['seed-c1-1', 'seed-c1-2', 'seed-c1-3'], c2: ['seed-c2-1', 'seed-c2-2'], c3: ['seed-c3-1'] }[key];
    checks.push({
      name: `seed: ${key} completed ${expectedTurns} fixture turns`,
      pass: turnNames.every(turn => requestsFor(turn).length === 1),
      detail: turnNames.map(turn => `${turn}=${requestsFor(turn).length}`).join(' '),
    });
  }
  checks.push({
    name: 'seed: C2 renamed to 演练-改名',
    pass: receipt.sidebar.some(item => item.id === receipt.ids.c2 && item.title === '演练-改名'),
    detail: receipt.sidebar.find(item => item.id === receipt.ids.c2)?.title ?? 'missing',
  });

  const exportResult = exportProfile(oldBinary, 'pre-upgrade');
  snapshotProfile(profile, profileSeedSnapshot);

  const failures = failedChecks(checks);
  recordPhase('seed', {
    status: failures.length ? 'fail' : 'pass',
    checks,
    exportReceipt: exportResult.run.receipt,
    exportDirectory: exportResult.directory,
    seedSnapshot: profileSeedSnapshot,
    failures,
  });
  return { receipt, baseline: baselineFromReceipts(receipt), failures };
}

async function phaseUpgrade(baseline) {
  log('--- phase: upgrade (NEW tree, hosted turns) ---');
  recordPhase('upgrade', { startedAt: new Date().toISOString() });
  receipts.clear();
  const seedReceipt = results.phases.seed.domReceipt;
  const connection = seedReceipt.connection;
  const completion = await launchApp(repository, 'upgrade', {
    expectedConfigurationId: connection.configurationId,
    expectedCredentialRef: connection.credentialRef,
    expectedModelId: connection.defaultModel,
    ...encodedBaseline(baseline),
  });
  let upgradeReceipt;
  const phaseReceipts = {};
  try {
    upgradeReceipt = await completion(['upgrade-done', 'error']);
    for (const id of ['settings-checked', 'chat-probe', 'upgrade-conv-c1', 'upgrade-conv-c2', 'upgrade-conv-c3', 'c1-fork', 'n1-done']) {
      if (receipts.has(id)) phaseReceipts[id] = receipts.get(id);
    }
  } finally {
    recordPhase('upgrade', { finishedAt: new Date().toISOString(), requests: Object.fromEntries(fixtureRequests), receipts: phaseReceipts });
  }
  if (upgradeReceipt.id === 'error') throw new Error(`upgrade phase driver error: ${upgradeReceipt.message} chat=${JSON.stringify(upgradeReceipt.chat ?? null)}`);
  if (upgradeReceipt.id !== 'upgrade-done') throw new Error(`upgrade phase ended unexpectedly: ${upgradeReceipt.id}`);

  const settings = phaseReceipts['settings-checked'];
  const checks = [];
  checks.push({
    name: 'upgrade: fixture connection still configured',
    pass: Boolean(settings?.found && settings.credentialRef === connection.credentialRef),
    detail: `found=${settings?.found} credentialRefMatch=${settings?.credentialRef === connection.credentialRef}`,
  });
  checks.push({
    name: 'upgrade: default chat model kept',
    pass: Boolean(settings?.defaultChatModel?.configurationId === connection.configurationId
      && settings?.defaultChatModel?.modelId === connection.defaultModel),
    detail: JSON.stringify(settings?.defaultChatModel ?? null),
  });
  const probe = phaseReceipts['chat-probe'];
  checks.push({
    name: 'upgrade: chat window probe came from the chat window',
    pass: Boolean(probe?.chatWindowPresent),
    detail: `label=${probe?.label ?? null}`,
  });
  checks.push({
    name: 'upgrade: no first-run setup prompt in the chat window',
    pass: Boolean(probe && probe.chatWindowPresent && !probe.configureAiPresent),
    detail: `configureAiPresent=${probe?.configureAiPresent}`,
  });
  checks.push({
    name: 'upgrade: no error notice in the chat window',
    pass: Boolean(probe && Array.isArray(probe.alertTexts) && probe.alertTexts.length === 0),
    detail: JSON.stringify(probe?.alertTexts ?? null),
  });

  for (const key of ['c1', 'c2', 'c3']) {
    const observed = phaseReceipts[`upgrade-conv-${key}`]?.observed;
    const expectedTexts = baseline[key].texts;
    checks.push({
      name: `upgrade: ${key} still listed with its baseline title`,
      pass: Boolean(observed?.sidebar?.some(item => item.id === baseline[key].id && item.title === baseline[key].title)),
      detail: JSON.stringify(observed?.sidebar?.find(item => item.id === baseline[key].id) ?? null),
    });
    const observedTexts = (observed?.transcript ?? []).map(entry => entry.text);
    checks.push({
      name: `upgrade: ${key} shows the same messages as the baseline`,
      pass: observedTexts.length === expectedTexts.length && expectedTexts.every((text, index) => observedTexts[index] === text),
      detail: `baseline=${expectedTexts.length} observed=${observedTexts.length}`,
    });
    checks.push({
      name: `upgrade: ${key} shows the read-only history notice`,
      pass: Boolean(observed?.legacyNoticeText?.includes('旧版本会话')),
      detail: JSON.stringify(observed?.legacyNoticeText ?? null),
    });
    checks.push({
      name: `upgrade: ${key} offers no enabled retry / regenerate / edit / fork control`,
      pass: observed?.mutation?.present > 0 ? observed.mutation.enabled === 0 : true,
      detail: JSON.stringify(observed?.mutation ?? null),
    });
  }

  const fork = phaseReceipts['c1-fork'];
  checks.push({
    name: 'upgrade: the fork send started inside C1',
    pass: fork?.observed?.before === baseline.c1.id,
    detail: `before=${fork?.observed?.before} expected=${baseline.c1.id}`,
  });
  checks.push({
    name: 'upgrade: send inside C1 landed in a new conversation',
    pass: Boolean(fork?.to && fork.to !== fork.from),
    detail: `from=${fork?.from} to=${fork?.to}`,
  });
  const forkTranscript = (fork?.observed?.transcript ?? []).map(entry => ({ role: entry.role, text: entry.text }));
  checks.push({
    name: 'upgrade: the new conversation contains only the new turn',
    pass: forkTranscript.length === 2 && forkTranscript[0]?.text === 'after-upgrade-c1' && forkTranscript[1]?.text === 'after-upgrade-c1-reply',
    detail: JSON.stringify(forkTranscript),
  });
  checks.push(requestCheck('upgrade step 3', 'after-upgrade-c1', [{ role: 'user', text: 'after-upgrade-c1' }]));
  const c1TextsAfter = (fork?.c1After?.transcript ?? []).map(entry => entry.text);
  checks.push({
    name: 'upgrade: C1 itself is unchanged afterwards',
    pass: c1TextsAfter.length === baseline.c1.texts.length && baseline.c1.texts.every((text, index) => c1TextsAfter[index] === text)
      && !c1TextsAfter.some(text => text.includes('after-upgrade-c1')),
    detail: `messages=${c1TextsAfter.length}`,
  });
  checks.push({
    name: 'upgrade: C1 still shows the read-only notice afterwards',
    pass: Boolean(fork?.c1After?.legacyNoticeText?.includes('旧版本会话')),
    detail: JSON.stringify(fork?.c1After?.legacyNoticeText ?? null),
  });

  const n1 = phaseReceipts['n1-done'];
  const n1Texts = (n1?.second?.transcript ?? []).map(entry => entry.text);
  checks.push({
    name: 'upgrade: N1 completed two hosted turns',
    pass: n1Texts.includes('hosted-n1-1') && n1Texts.includes('hosted-n1-1-reply')
      && n1Texts.includes('hosted-n1-2') && n1Texts.includes('hosted-n1-2-reply'),
    detail: JSON.stringify(n1Texts),
  });
  checks.push(requestCheck('upgrade step 4', 'hosted-n1-2', [
    { role: 'user', text: 'hosted-n1-1' },
    { role: 'assistant', text: 'hosted-n1-1-reply' },
    { role: 'user', text: 'hosted-n1-2' },
  ]));

  const postExport = exportProfile(newBinary, 'post-upgrade');
  const postManifest = JSON.parse(readFileSync(join(postExport.directory, 'manifest.json'), 'utf8'));
  const postPaths = postManifest.files.map(file => file.path);
  checks.push({
    name: 'upgrade: post-upgrade export carries the hosted turn store and Pi sessions',
    pass: postPaths.includes('data/conversations/hosted-turns.sqlite')
      && postPaths.some(path => path.startsWith('data/conversations/pi-sessions/')),
    detail: `${postPaths.filter(path => path.startsWith('data/conversations/')).join(', ')}`,
  });
  const storeAfterUpgrade = readChatStore(conversationDirectory(), 'upgrade-after');
  const upgradeFacts = hostedStoreFacts(conversationDirectory());
  checks.push({
    name: 'upgrade: chat index now also contains the two new hosted conversations',
    pass: Boolean(storeAfterUpgrade?.conversations.some(item => item.id === upgradeReceipt.s3)
      && storeAfterUpgrade?.conversations.some(item => item.id === upgradeReceipt.n1)),
    detail: `sessions=${storeAfterUpgrade?.sessionCount} hosted=${JSON.stringify(upgradeFacts)}`,
  });

  const failures = failedChecks(checks);
  recordPhase('upgrade', {
    status: failures.length ? 'fail' : 'pass',
    checks,
    postUpgrade: { receipt: postExport.run.receipt, directory: postExport.directory, paths: postPaths },
    ids: { s3: upgradeReceipt.s3, n1: upgradeReceipt.n1 },
    storeAfterUpgrade,
    hostedFacts: upgradeFacts,
    failures,
  });
  return { upgradeReceipt, postExport, failures };
}

async function phaseMigration(baseline) {
  log('--- phase: migration (staging importer + real TurnStore/WebView verification) ---');
  recordPhase('migration', { startedAt: new Date().toISOString() });
  const preUpgradeDirectory = results.phases.seed.exportDirectory;
  const source = join(preUpgradeDirectory, 'data', 'data', 'conversations');
  rmSync(join(runDirectory, 'staging'), { recursive: true, force: true });
  mkdirSync(join(runDirectory, 'staging'), { recursive: true });
  const migration = spawnSync(process.execPath, [
    'ops/migrate-legacy-conversations.mjs', '--source', source, '--target', stagingConversations,
  ], { cwd: repository, encoding: 'utf8', timeout: 180000 });
  let receipt = null;
  try {
    receipt = JSON.parse(migration.stdout);
  } catch {
    receipt = null;
  }
  recordPhase('migration', {
    migrationExitCode: migration.status,
    migrationStdout: migration.stdout?.slice(0, 8000) ?? '',
    migrationStderr: migration.stderr?.slice(0, 4000) ?? '',
    receipt,
  });
  if (migration.status !== 0 || !receipt) {
    throw new Error(`staging migration failed (exit ${migration.status}): ${migration.stderr}`);
  }

  snapshotProfile(profileSeedSnapshot, profileMigrated);
  rmSync(join(profileMigrated, 'data', 'conversations'), { recursive: true, force: true });
  cpSync(stagingConversations, join(profileMigrated, 'data', 'conversations'), { recursive: true });

  receipts.clear();
  fixtureRequests.clear();
  const completion = await launchApp(repository, 'migrated', encodedBaseline(baseline), profileMigrated);
  let migratedReceipt;
  const phaseReceipts = {};
  try {
    migratedReceipt = await completion(['migrated-done', 'error']);
    for (const id of ['chat-probe', 'migrated-conv-c1', 'migrated-conv-c2', 'migrated-conv-c3', 'migrated-followup']) {
      if (receipts.has(id)) phaseReceipts[id] = receipts.get(id);
    }
  } finally {
    recordPhase('migration', { appFinishedAt: new Date().toISOString(), requests: Object.fromEntries(fixtureRequests), receipts: phaseReceipts });
  }
  if (migratedReceipt.id === 'error') throw new Error(`migrated phase driver error: ${migratedReceipt.message} chat=${JSON.stringify(migratedReceipt.chat ?? null)}`);
  if (migratedReceipt.id !== 'migrated-done') throw new Error(`migrated phase ended unexpectedly: ${migratedReceipt.id}`);

  const checks = [];
  const migratedIds = Object.keys(receipt.mappings ?? {});
  checks.push({
    name: 'migration: all three seeded conversations migrated',
    pass: receipt.migratedSessionCount === 3 && ['c1', 'c2', 'c3'].every(key => migratedIds.includes(baseline[key].id)),
    detail: `migrated=${receipt.migratedSessionCount} ids=${JSON.stringify(migratedIds)}`,
  });
  checks.push({
    name: 'migration: no conversation skipped for a hard reason',
    pass: (receipt.skipped ?? []).every(item => item.reason === 'empty-or-unselected-history'),
    detail: JSON.stringify(receipt.skipped ?? []),
  });
  checks.push({
    name: 'migration: staging wrote hosted bindings and Pi sessions',
    pass: receipt.targetHostedSessionCount >= 3 && receipt.migratedAttemptCount === 6 && receipt.migratedMessageCount === 12,
    detail: `sessions=${receipt.targetHostedSessionCount} attempts=${receipt.migratedAttemptCount} messages=${receipt.migratedMessageCount}`,
  });

  for (const key of ['c1', 'c2', 'c3']) {
    const observed = phaseReceipts[`migrated-conv-${key}`]?.observed;
    const expectedTexts = baseline[key].texts;
    const observedTexts = (observed?.transcript ?? []).map(entry => entry.text);
    checks.push({
      name: `migration: ${key} opens without the read-only notice`,
      pass: observed?.legacyNoticeText == null,
      detail: JSON.stringify(observed?.legacyNoticeText ?? null),
    });
    checks.push({
      name: `migration: ${key} shows the seeded history`,
      pass: observedTexts.length === expectedTexts.length && expectedTexts.every((text, index) => observedTexts[index] === text),
      detail: `baseline=${expectedTexts.length} observed=${observedTexts.length}`,
    });
    checks.push({
      name: `migration: ${key} offers writable conversation controls`,
      pass: observed?.mutation?.enabled > 0,
      detail: JSON.stringify(observed?.mutation ?? null),
    });
  }
  const followUp = phaseReceipts['migrated-followup']?.observed;
  checks.push({
    name: 'migration: follow-up turn stayed inside the migrated C2',
    pass: followUp?.conversationId === baseline.c2.id && followUp?.before === baseline.c2.id,
    detail: `conversationId=${followUp?.conversationId} before=${followUp?.before} expected=${baseline.c2.id}`,
  });
  const followUpTexts = (followUp?.transcript ?? []).map(entry => entry.text);
  checks.push({
    name: 'migration: follow-up transcript is seeded history plus the new turn',
    pass: baseline.c2.texts.every((text, index) => followUpTexts[index] === text)
      && followUpTexts.includes('migrated-followup-c2') && followUpTexts.includes('migrated-followup-c2-reply'),
    detail: JSON.stringify(followUpTexts.map(text => text.slice(0, 40))),
  });
  checks.push(requestCheck('migration follow-up', 'migrated-followup-c2', [
    { role: 'user', text: 'seed-c2-1' },
    { role: 'assistant', text: 'seed-c2-1-reply' },
    { role: 'user', text: 'seed-c2-2' },
    { role: 'assistant', text: 'seed-c2-2-reply' },
    { role: 'user', text: 'migrated-followup-c2' },
  ]));

  const failures = failedChecks(checks);
  recordPhase('migration', { status: failures.length ? 'fail' : 'pass', checks, failures });
  return { failures };
}

async function phaseRollback(baseline) {
  log('--- phase: rollback (OLD tree on restored pre-upgrade backup) ---');
  recordPhase('rollback', { startedAt: new Date().toISOString() });
  const preUpgradeDirectory = results.phases.seed.exportDirectory;
  const restore = restoreProfile(oldBinary, preUpgradeDirectory, 'rollback');
  const restoredStore = readChatStore(conversationDirectory(), 'rollback-restore');
  const restoredFacts = hostedStoreFacts(conversationDirectory());
  recordPhase('rollback', {
    restoreReceipt: restore.receipt,
    restoredStore,
    restoredFacts,
  });

  receipts.clear();
  fixtureRequests.clear();
  const completion = await launchApp(options.oldTree, 'rollback', encodedBaseline(baseline));
  let rollbackReceipt;
  const phaseReceipts = {};
  try {
    rollbackReceipt = await completion(['rollback-done', 'error']);
    for (const id of ['chat-probe']) if (receipts.has(id)) phaseReceipts[id] = receipts.get(id);
  } finally {
    recordPhase('rollback', { appFinishedAt: new Date().toISOString(), requests: Object.fromEntries(fixtureRequests), receipts: phaseReceipts });
  }
  if (rollbackReceipt.id === 'error') throw new Error(`rollback phase driver error: ${rollbackReceipt.message} chat=${JSON.stringify(rollbackReceipt.chat ?? null)}`);
  if (rollbackReceipt.id !== 'rollback-done') throw new Error(`rollback phase ended unexpectedly: ${rollbackReceipt.id}`);

  const storeAfter = readChatStore(conversationDirectory(), 'rollback-after');

  const checks = [];
  checks.push({
    name: 'rollback: restore receipt verified',
    pass: restore.receipt?.verified === true,
    detail: `verified=${restore.receipt?.verified} preRestore=${restore.receipt?.pre_restore ?? null}`,
  });
  const probe = phaseReceipts['chat-probe'];
  checks.push({
    name: 'rollback: no error notice in the chat window',
    pass: Boolean(probe && Array.isArray(probe.alertTexts) && probe.alertTexts.length === 0 && !probe.configureAiPresent),
    detail: `alerts=${JSON.stringify(probe?.alertTexts ?? null)} configureAi=${probe?.configureAiPresent}`,
  });
  for (const key of ['c1', 'c2', 'c3']) {
    const observed = rollbackReceipt.conversations[key];
    const observedTexts = (observed?.transcript ?? []).map(entry => entry.text);
    checks.push({
      name: `rollback: ${key} present with its original messages`,
      pass: observedTexts.length === baseline[key].texts.length && baseline[key].texts.every((text, index) => observedTexts[index] === text),
      detail: `baseline=${baseline[key].texts.length} observed=${observedTexts.length}`,
    });
  }
  const c2Turn = rollbackReceipt.c2Turn;
  checks.push({
    name: 'rollback: new turn stayed inside C2 through the window path',
    pass: c2Turn?.conversationId === baseline.c2.id && c2Turn?.before === baseline.c2.id,
    detail: `conversationId=${c2Turn?.conversationId} before=${c2Turn?.before}`,
  });
  const c2Texts = (c2Turn?.transcript ?? []).map(entry => entry.text);
  checks.push({
    name: 'rollback: reply appended and visible in C2',
    pass: c2Texts.includes('rollback-c2-turn') && c2Texts.includes('rollback-c2-turn-reply'),
    detail: `messages=${c2Texts.length}`,
  });
  checks.push({
    name: 'rollback: the new C2 turn is persisted in chat.sqlite',
    pass: Boolean(storeAfter?.conversations.find(item => item.id === baseline.c2.id)?.messages.some(message => message.text === 'rollback-c2-turn-reply')),
    detail: storeAfter ? 'store read back' : 'store missing',
  });

  // Observation: what does the old version show for data created after the upgrade?
  const sidebarIds = (rollbackReceipt.sidebar ?? []).map(item => item.id);
  const postUpgradeIds = {
    s3: results.phases.upgrade.ids.s3,
    n1: results.phases.upgrade.ids.n1,
  };
  const observation = {
    sidebarCount: sidebarIds.length,
    s3Visible: sidebarIds.includes(postUpgradeIds.s3),
    n1Visible: sidebarIds.includes(postUpgradeIds.n1),
    storeSessions: storeAfter?.sessionCount ?? null,
    storeHasS3: Boolean(storeAfter?.conversations.some(item => item.id === postUpgradeIds.s3)),
    storeHasN1: Boolean(storeAfter?.conversations.some(item => item.id === postUpgradeIds.n1)),
    hosted: restoredFacts,
    sidebar: rollbackReceipt.sidebar,
  };
  checks.push({
    name: 'rollback: post-upgrade conversations are gone from the restored profile',
    pass: !observation.s3Visible && !observation.n1Visible && !observation.storeHasS3 && !observation.storeHasN1,
    detail: JSON.stringify({ s3Visible: observation.s3Visible, n1Visible: observation.n1Visible, storeHasS3: observation.storeHasS3, storeHasN1: observation.storeHasN1 }),
  });
  checks.push({
    name: 'rollback: restored profile has no hosted turn store',
    pass: observation.hosted.hostedTurnsDatabasePresent === false,
    detail: JSON.stringify(observation.hosted),
  });

  const failures = failedChecks(checks);
  recordPhase('rollback', {
    status: failures.length ? 'fail' : 'pass',
    checks,
    postUpgradeDataObservation: observation,
    storeAfter,
    failures,
  });
  return { failures, observation };
}

async function phaseReswitch(baseline) {
  log('--- phase: reswitch (NEW tree on restored post-upgrade backup) ---');
  recordPhase('reswitch', { startedAt: new Date().toISOString() });
  const postUpgradeDirectory = results.phases.upgrade.postUpgrade.directory;
  const restore = restoreProfile(newBinary, postUpgradeDirectory, 'reswitch');
  const store = readChatStore(conversationDirectory(), 'reswitch-restore');
  const facts = hostedStoreFacts(conversationDirectory());
  recordPhase('reswitch', { restoreReceipt: restore.receipt, store, facts });

  const s3Texts = ['after-upgrade-c1', 'after-upgrade-c1-reply'];
  const n1Texts = ['hosted-n1-1', 'hosted-n1-1-reply', 'hosted-n1-2', 'hosted-n1-2-reply'];
  receipts.clear();
  fixtureRequests.clear();
  const completion = await launchApp(repository, 'reswitch', {
    upgradeState: JSON.stringify({
      s3: results.phases.upgrade.ids.s3,
      n1: results.phases.upgrade.ids.n1,
      s3Texts,
      n1Texts,
    }),
    ...encodedBaseline(baseline),
  });
  let reswitchReceipt;
  const phaseReceipts = {};
  try {
    reswitchReceipt = await completion(['reswitch-done', 'error']);
    for (const id of ['chat-probe']) if (receipts.has(id)) phaseReceipts[id] = receipts.get(id);
  } finally {
    recordPhase('reswitch', { appFinishedAt: new Date().toISOString(), requests: Object.fromEntries(fixtureRequests), receipts: phaseReceipts });
  }
  if (reswitchReceipt.id === 'error') throw new Error(`reswitch phase driver error: ${reswitchReceipt.message} chat=${JSON.stringify(reswitchReceipt.chat ?? null)}`);
  if (reswitchReceipt.id !== 'reswitch-done') throw new Error(`reswitch phase ended unexpectedly: ${reswitchReceipt.id}`);

  const checks = [];
  checks.push({
    name: 'reswitch: restore receipt verified',
    pass: restore.receipt?.verified === true,
    detail: `verified=${restore.receipt?.verified}`,
  });
  checks.push({
    name: 'reswitch: restored conversations partition contains the hosted store again',
    pass: facts.hostedTurnsDatabasePresent === true && facts.hostedSessions >= 2,
    detail: JSON.stringify(facts),
  });
  checks.push({
    name: 'reswitch: restored chat index contains the fork session and N1',
    pass: Boolean(store?.conversations.some(item => item.id === results.phases.upgrade.ids.s3)
      && store?.conversations.some(item => item.id === results.phases.upgrade.ids.n1)),
    detail: `sessions=${store?.sessionCount}`,
  });
  const probe = phaseReceipts['chat-probe'];
  checks.push({
    name: 'reswitch: no error notice in the chat window',
    pass: Boolean(probe && Array.isArray(probe.alertTexts) && probe.alertTexts.length === 0 && !probe.configureAiPresent),
    detail: JSON.stringify(probe?.alertTexts ?? null),
  });
  const sidebarIds = (reswitchReceipt.sidebar ?? []).map(item => item.id);
  const expectedIds = {
    c1: baseline.c1.id, c2: baseline.c2.id, c3: baseline.c3.id,
    s3: results.phases.upgrade.ids.s3, n1: results.phases.upgrade.ids.n1,
  };
  checks.push({
    name: 'reswitch: C1-C3, the fork session and N1 are all listed again',
    pass: Object.values(expectedIds).every(id => sidebarIds.includes(id)),
    detail: `sidebar=${JSON.stringify(sidebarIds)} expected=${JSON.stringify(expectedIds)}`,
  });
  for (const key of ['c1', 'c2', 'c3']) {
    const observed = reswitchReceipt.conversations[key];
    const observedTexts = (observed?.transcript ?? []).map(entry => entry.text);
    checks.push({
      name: `reswitch: ${key} shows its baseline messages`,
      pass: observedTexts.length === baseline[key].texts.length && baseline[key].texts.every((text, index) => observedTexts[index] === text),
      detail: `baseline=${baseline[key].texts.length} observed=${observedTexts.length}`,
    });
    checks.push({
      name: `reswitch: ${key} is read-only history again (notice shown)`,
      pass: Boolean(observed?.legacyNoticeText?.includes('旧版本会话')),
      detail: JSON.stringify(observed?.legacyNoticeText ?? null),
    });
  }
  const s3 = reswitchReceipt.hosted?.s3;
  checks.push({
    name: 'reswitch: fork session shows its hosted turn without the legacy notice',
    pass: s3?.legacyNoticeText == null && (s3?.transcript ?? []).map(entry => entry.text).join('|').includes('after-upgrade-c1-reply'),
    detail: JSON.stringify({ notice: s3?.legacyNoticeText ?? null, messages: (s3?.transcript ?? []).length }),
  });
  const n1 = reswitchReceipt.hosted?.n1;
  checks.push({
    name: 'reswitch: N1 shows both hosted turns without the legacy notice',
    pass: n1?.legacyNoticeText == null && n1Texts.every(text => (n1?.transcript ?? []).map(entry => entry.text).some(text2 => text2 === text)),
    detail: JSON.stringify({ notice: n1?.legacyNoticeText ?? null, messages: (n1?.transcript ?? []).length }),
  });
  const n1Turn = reswitchReceipt.hosted?.n1Turn;
  checks.push({
    name: 'reswitch: sending in N1 stays in N1 and completes',
    pass: n1Turn?.conversationId === expectedIds.n1 && (n1Turn?.transcript ?? []).map(entry => entry.text).some(text => text === 'reswitch-n1-turn-reply'),
    detail: `conversationId=${n1Turn?.conversationId}`,
  });
  checks.push(requestCheck('reswitch', 'reswitch-n1-turn', [
    { role: 'user', text: 'hosted-n1-1' },
    { role: 'assistant', text: 'hosted-n1-1-reply' },
    { role: 'user', text: 'hosted-n1-2' },
    { role: 'assistant', text: 'hosted-n1-2-reply' },
    { role: 'user', text: 'reswitch-n1-turn' },
  ]));

  const failures = failedChecks(checks);
  recordPhase('reswitch', { status: failures.length ? 'fail' : 'pass', checks, failures });
  return { failures };
}

// ---------------------------------------------------------------------------
// Markdown summary
// ---------------------------------------------------------------------------

function markdownSummary() {
  const lines = [];
  lines.push('# 升级 / 回退 / 再切换 演练结果');
  lines.push('');
  lines.push(`- 运行：${results.run.startedAt}（identifier \`${identifier}\`）`);
  lines.push(`- NEW tree：\`${repository}\``);
  lines.push(`- OLD tree：\`${options.oldTree}\``);
  lines.push(`- 演练 profile：成功时已删除；失败时保留在 \`${profile}\``);
  lines.push('');
  const phaseTitle = {
    seed: 'seed（旧版窗口路径写入）',
    upgrade: 'upgrade（新版宿主轮次接管）',
    migration: 'migration（一次性迁移工具 + 真实 TurnStore/WebView 验证）',
    rollback: 'rollback（恢复升级前备份回到旧版）',
    reswitch: 'reswitch（恢复升级后备份回到新版）',
  };
  for (const [name, title] of Object.entries(phaseTitle)) {
    const phase = results.phases[name];
    if (!phase) continue;
    lines.push(`## ${title}`);
    lines.push('');
    lines.push(`状态：**${phase.status ?? '(interrupted)'}**`);
    lines.push('');
    for (const check of phase.checks ?? []) {
      lines.push(`- ${check.pass ? 'PASS' : 'FAIL'} ${check.name}${check.detail ? ` — ${check.detail}` : ''}`);
    }
    if (name === 'seed' && results.phases.exports?.['pre-upgrade']) {
      const receipt = results.phases.exports['pre-upgrade'].run.receipt;
      lines.push('');
      lines.push(`升级前备份回执：file_count=${receipt.file_count} total_bytes=${receipt.total_bytes} manifest_sha256=${receipt.manifest_sha256} parts=${JSON.stringify(receipt.parts)} 目录 \`${results.phases.exports['pre-upgrade'].directory}\``);
    }
    if (name === 'upgrade' && results.phases.exports?.['post-upgrade']) {
      const receipt = results.phases.exports['post-upgrade'].run.receipt;
      lines.push('');
      lines.push(`升级后备份回执：file_count=${receipt.file_count} total_bytes=${receipt.total_bytes} manifest_sha256=${receipt.manifest_sha256} 目录 \`${results.phases.exports['post-upgrade'].directory}\``);
    }
    if (name === 'migration' && phase.receipt) {
      lines.push('');
      lines.push(`迁移回执：migratedSessionCount=${phase.receipt.migratedSessionCount} migratedMessageCount=${phase.receipt.migratedMessageCount} migratedAttemptCount=${phase.receipt.migratedAttemptCount} skipped=${JSON.stringify(phase.receipt.skipped)}`);
    }
    if (name === 'rollback' && phase.restoreReceipt) {
      lines.push('');
      lines.push(`恢复回执：verified=${phase.restoreReceipt.verified} units=${JSON.stringify(phase.restoreReceipt.units)} 被替换原件位置=${phase.restoreReceipt.pre_restore ?? '（无）'}`);
    }
    if (name === 'rollback' && phase.postUpgradeDataObservation) {
      const observation = phase.postUpgradeDataObservation;
      lines.push('');
      lines.push(`升级后新增数据在旧版中的表现：侧栏可见 s3=${observation.s3Visible} n1=${observation.n1Visible}；chat.sqlite 会话数=${observation.storeSessions}（含 s3=${observation.storeHasS3} n1=${observation.storeHasN1}）；hosted-turns.sqlite 存在=${observation.hosted.hostedTurnsDatabasePresent}。恢复按分区整体替换，升级后数据不在升级前备份里，因此旧版看不到它们。`);
    }
    if (name === 'reswitch' && phase.restoreReceipt) {
      lines.push('');
      lines.push(`恢复回执：verified=${phase.restoreReceipt.verified} units=${JSON.stringify(phase.restoreReceipt.units)}`);
    }
    lines.push('');
  }
  const anyFail = Object.values(results.phases).some(phase => phase.status === 'fail');
  lines.push(`总体：**${anyFail ? 'FAIL' : 'PASS'}**（详细回执与请求记录见 ${resultJsonPath}）`);
  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

function applicationSupportDirectories() {
  if (windows) {
    return [process.env.APPDATA, process.env.LOCALAPPDATA]
      .filter(Boolean)
      .map(base => join(base, identifier));
  }
  return [
    join(homedir(), 'Library', 'Application Support', identifier),
    join(homedir(), 'Library', 'WebKit', 'z-pet', 'WebsiteDataStore', identifier),
    join(homedir(), 'Library', 'Caches', identifier),
  ];
}

function discardDrillData() {
  for (const path of [profile, profileSeedSnapshot, profileMigrated, join(runDirectory, 'staging')]) {
    try {
      rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch (error) {
      logError('could not remove', path, error.code ?? error.message);
    }
  }
  for (const path of applicationSupportDirectories()) {
    try {
      if (existsSync(path)) {
        rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
        log('removed application data', path);
      }
    } catch (error) {
      logError('could not remove', path, error.code ?? error.message);
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function statOrNull(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

async function main() {
  // Wait for the GUI lock before creating any run directories.
  acquireGuiLock();
  prepareRunLayout();
  prepareResults();
  await startFixture();
  log('drill run', runId, 'identifier', identifier);

  let baseline = null;
  let phaseFailure = null;
  const sequence = [
    ['seed', () => phaseSeed()],
    ['upgrade', () => phaseUpgrade(baseline)],
    ['migration', () => phaseMigration(baseline)],
    ['rollback', () => phaseRollback(baseline)],
    ['reswitch', () => phaseReswitch(baseline)],
  ];
  for (const [name, run] of sequence) {
    try {
      const outcome = await run();
      if (name === 'seed') baseline = outcome.baseline;
      if (outcome.failures?.length) {
        phaseFailure = { phase: name, failures: outcome.failures };
        if (!options.keepGoing) break;
      }
    } catch (error) {
      logError(`phase ${name} threw`, error);
      recordPhase(name, { status: 'fail', error: String(error?.stack ?? error) });
      phaseFailure = { phase: name, error: String(error?.message ?? error) };
      if (!options.keepGoing) break;
    }
    if (options.stopAfter === name) {
      log('stopping after phase', name, 'as requested');
      phaseFailure = { phase: name, stopped: true };
      break;
    }
  }

  results.finishedAt = new Date().toISOString();
  results.outcome = phaseFailure ? 'fail' : 'pass';
  writeResults();
  writeFileSync(resultMarkdownPath, markdownSummary());
  log('outcome', results.outcome, phaseFailure ? JSON.stringify(phaseFailure) : '');
  fixtureServer?.closeAllConnections();
  await new Promise(resolvePromise => fixtureServer?.close(() => resolvePromise()) ?? resolvePromise());

  if (results.outcome === 'pass') {
    discardDrillData();
    log('drill data removed; kept artifacts:', backupsDirectory, 'and', runDirectory);
  } else {
    logError('drill failed; kept:', profile, profileSeedSnapshot, profileMigrated, stagingConversations, applicationSupportDirectories().join(', '));
  }
  releaseGuiLock();
  process.exitCode = results.outcome === 'pass' ? 0 : 1;
}

process.on('SIGINT', () => {
  void (async () => {
    await stopApp();
    releaseGuiLock();
    process.exit(130);
  })();
});
process.on('SIGTERM', () => {
  void (async () => {
    await stopApp();
    releaseGuiLock();
    process.exit(143);
  })();
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
