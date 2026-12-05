#!/usr/bin/env node
/**
 * Reproducible performance harness comparing the two desktop chat execution
 * paths of this repository:
 * - the OLD window path (each request spawns a transient Pi worker through a
 *   Tauri streaming responder; tree `.worktrees/zp-0195-7-old`),
 * - the NEW hosted-turn path (the Rust host owns per-attempt Pi session
 *   workers; `chat_turn_submit/stop/list`).
 *
 * Run from the NEW tree root:
 *   node ops/hosted-chat-perf/run.mjs --tree <path-to-tree> --label <name>
 *   node ops/hosted-chat-perf/run.mjs --compare <a.json> <b.json> [<baseline.json>]
 *
 * Results and logs go to local/e2e/hosted-chat-perf/ (override with
 * ZPET_LAB_RESULTS). The OLD tree is any checkout whose desktop chat still
 * runs in the window path; pass its path with --tree.
 *
 * The harness launches `tauri dev --no-watch` inside the measured tree with a
 * throwaway isolated profile (`ZPET_PROFILE_HOME`), a stable harness-owned
 * Tauri identifier (`com.qzq.zpet.perf-<label>`) and a loopback Chat
 * Completions fixture that flushes the first text fragment immediately and
 * then streams the tail at a fixed pace. UI-level timings are measured in the
 * chat window (`ops/hosted-chat-perf/webview.ts`); process-level samples
 * (RSS, worker exit) are collected by this runner via `ps` (macOS) or
 * `Get-CimInstance` (Windows). Every heavy step runs under the shared GUI
 * lock `local/e2e/.gui-lock` (override with ZPET_GUI_LOCK), which other
 * window-opening harnesses in this repository also honour.
 */
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir as home, tmpdir } from 'node:os';
import { createServer as createVite } from 'vite';
import { createE2eCapabilityOverlay } from '../e2e-capability-overlay.mjs';
import {
  aggregateMetric, chunkTail, fixtureReplyPlan, kibToMib, markdownTable, median, metricCell, parseArgs,
} from './lib.mjs';

const windows = process.platform === 'win32';
const supported = (process.platform === 'darwin' && process.arch === 'arm64') || (windows && process.arch === 'x64');
if (!supported) throw new Error('hosted-chat-perf requires macOS arm64 or Windows x64');
const repository = realpathSync(resolve(fileURLToPath(new URL('../..', import.meta.url))));
const resultsRoot = process.env.ZPET_LAB_RESULTS
  ? resolve(process.env.ZPET_LAB_RESULTS)
  : join(repository, 'local', 'e2e', 'hosted-chat-perf');
const lockDir = process.env.ZPET_GUI_LOCK ? resolve(process.env.ZPET_GUI_LOCK) : join(repository, 'local', 'e2e', '.gui-lock');
const identifierPrefix = 'com.qzq.zpet.perf-';
const samePath = (a, b) => windows ? a.toLowerCase() === b.toLowerCase() : a === b;

const argv = process.argv.slice(2);
const args = parseArgs(argv);
const compareRequested = args.has('compare');
// Compare mode takes no value flags: every bare token is a result file.
const cliFiles = compareRequested
  ? argv.filter((token) => !token.startsWith('--')).map((token) => resolve(token))
  : [];

if (compareRequested) {
  runCompare(cliFiles);
} else {
  runMeasurement({
    tree: resolve(String(args.get('tree') ?? repository)),
    label: String(args.get('label') ?? 'unlabeled'),
    samples: Number(args.get('samples') ?? 5),
    turns: Number(args.get('turns') ?? 40),
    levels: Number(args.get('levels') ?? 4),
    paceMs: Number(args.get('pace-ms') ?? 25),
    replyChars: Number(args.get('reply-chars') ?? 400),
    timeoutMin: Number(args.get('timeout-min') ?? 45),
  }).catch((error) => {
    console.error('[perf] measurement failed:', error);
    releaseLock();
    process.exitCode = 1;
  });
}

// ---------------------------------------------------------------------------
// compare mode
// ---------------------------------------------------------------------------
function runCompare(files) {
  if (files.length < 2 || files.some((file) => !existsSync(file))) {
    console.error('usage: node ops/hosted-chat-perf/run.mjs --compare <a.json> <b.json> [<baseline.json>]');
    process.exitCode = 1;
    return;
  }
  const documents = files.map((file) => JSON.parse(readFileSync(file, 'utf8')));
  const [a, b, baseline] = documents;
  const metricNames = [...new Set([
    ...Object.keys(a?.metrics ?? {}),
    ...Object.keys(b?.metrics ?? {}),
    ...Object.keys(baseline?.metrics ?? {}),
  ])];
  const msRows = [];
  const memoryRows = [];
  for (const name of metricNames) {
    const left = a?.metrics?.[name];
    const right = b?.metrics?.[name];
    const base = baseline?.metrics?.[name];
    const note = left?.note || right?.note || base?.note || '';
    const memoryLike = (metric) => metric && (metric.appRssMib !== undefined || metric.totalMib !== undefined
      || metric.unit === 'MiB');
    if (memoryLike(left) || memoryLike(right) || memoryLike(base)) {
      const cell = (metric) => metric?.appRssMib !== undefined || metric?.totalMib !== undefined
        ? memoryCell(metric)
        : metricCell(metric, 'MiB');
      memoryRows.push([name, cell(left), cell(right),
        base ? `${base.median}（${base.min}–${base.max}）` : '—', note]);
      continue;
    }
    const countCell = (metric) => metric && metric.workersAlive !== undefined ? String(metric.workersAlive) : metricCell(metric, 'count');
    msRows.push([name,
      countCell(left),
      countCell(right),
      base ? metricCell({ ...base, n: base.n ?? base.samples?.length ?? 5 }, base.unit ?? 'ms') : '—',
      note]);
  }
  const labelA = a?.label ?? basename(files[0]);
  const labelB = b?.label ?? basename(files[1]);
  const labelBase = baseline?.label ?? (files[2] ? basename(files[2]) : '');
  const align = ['left', 'right', 'right', 'right', 'left'];
  const sections = [];
  if (msRows.length) sections.push(['### 延时与其他标量', markdownTable(msRows, { align, header: ['指标', labelA, labelB, ...(labelBase ? [labelBase] : []), '说明'] })]);
  if (memoryRows.length) sections.push(['### 内存（MiB，进程层；app / 每 worker / 合计）', markdownTable(memoryRows, { align, header: ['指标', labelA, labelB, ...(labelBase ? [labelBase] : []), '说明'] })]);
  const output = [
    `# 桌面聊天路径性能对比：${labelA} vs ${labelB}${labelBase ? `（基线：${labelBase}）` : ''}`,
    '', ...sections.flatMap(([title, table]) => [title, '', table, '']),
  ].join('\n');
  console.log(output);
  mkdirSync(resultsRoot, { recursive: true });
  const target = join(resultsRoot, `perf-compare-${sanitize(labelA)}-vs-${sanitize(labelB)}.md`);
  writeFileSync(target, output);
  console.log(`\n[perf] compare table written to ${target}`);
}

function memoryCell(metric) {
  if (!metric || (metric.appRssMib === undefined && metric.totalMib === undefined)) return '—';
  const perWorker = metric.workerRssMibEach?.length ? median(metric.workerRssMibEach) : undefined;
  return [
    metric.appRssMib !== undefined ? `app ${metric.appRssMib}` : null,
    perWorker !== undefined ? `worker ${Math.round(perWorker * 10) / 10}` : null,
    metric.totalMib !== undefined ? `sum ${metric.totalMib}` : null,
  ].filter(Boolean).join(' / ');
}

// ---------------------------------------------------------------------------
// measurement mode
// ---------------------------------------------------------------------------
async function runMeasurement(options) {
  const { tree, label } = options;
  if (!samePath(process.cwd(), repository)) {
    throw new Error(`Run this harness from the repository root (${repository}); cwd is ${process.cwd()}`);
  }
  if (!existsSync(join(tree, 'package.json')) || !existsSync(join(tree, 'src-tauri', 'tauri.conf.json'))) {
    throw new Error(`--tree ${tree} does not look like a z-pet checkout`);
  }
  await acquireLock();

  const identifier = `${identifierPrefix}${sanitize(label)}`;
  const tempRoot = realpathSync(mkdtempSync(join(tmpdir(), `zpet-perf-${sanitize(label)}-`)));
  const profile = join(tempRoot, 'profile');
  mkdirSync(profile, { recursive: true });
  mkdirSync(resultsRoot, { recursive: true });
  const logFile = join(resultsRoot, `perf-run-${sanitize(label)}-${Date.now()}.log`);

  const state = {
    ...options,
    identifier,
    tempRoot,
    profile,
    logFile,
    startedAt: Date.now(),
    receipts: [],
    measures: new Map(),
    phases: new Map(),
    longState: null,
    lastTurnComplete: null,
    workerExitReceipt: null,
    workerStateAfterDestroy: null,
    held: new Map(),
    requestStart: new Map(),
    lastCompletion: null,
    cmdTickets: new Map(),
    nextTicket: 1,
    memorySamples: new Map(),
    extraModelRequests: 0,
    fixtureError: null,
    appExitedEarly: false,
    outcome: undefined,
    failure: null,
  };
  collectContext(state);

  try {
    console.log(`[perf] label=${label} tree=${tree} commit=${state.treeInfo.commit}`);
    console.log(`[perf] isolated profile=${profile}`);
    console.log(`[perf] identifier=${identifier} log=${logFile}`);
    // A previous failed run with the same stable identifier must not leak
    // WebView storage into this run; the directory belongs to this harness only.
    cleanApplicationSupport(identifier, 'start');
    await startFixtureAndVite(state);
    launchApp(state);
    await waitForOutcome(state);
  } catch (error) {
    state.outcome = 'fail';
    state.failure = String(error?.stack ?? error);
    console.error('[perf]', error);
  } finally {
    await finalize(state);
    releaseLock();
    writeResults(state);
  }
}

function sanitize(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'run';
}

// --- shared GUI lock -------------------------------------------------------
async function acquireLock() {
  for (;;) {
    try {
      mkdirSync(lockDir);
      return;
    } catch {
      console.log(`[perf] GUI lock held by another job, waiting 15 s: ${lockDir}`);
      await new Promise((resolveSleep) => setTimeout(resolveSleep, 15000));
    }
  }
}

function releaseLock() {
  try { rmSync(lockDir, { recursive: true, force: true }); } catch { /* only our lock */ }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { releaseLock(); process.exit(1); });
}

// --- process helpers (macOS + Windows) -------------------------------------
function processRows() {
  if (windows) {
    const output = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,WorkingSetSize | ConvertTo-Json -Compress'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (!output.stdout) return [];
    const list = JSON.parse(output.stdout);
    return (Array.isArray(list) ? list : [list]).map((row) => ({
      pid: row.ProcessId,
      parent: row.ParentProcessId,
      name: String(row.Name ?? ''),
      args: String(row.CommandLine ?? ''),
      rssKib: Math.round(Number(row.WorkingSetSize ?? 0) / 1024),
    }));
  }
  // `comm=` is width-truncated by macOS ps even with -ww, so parse `args=`
  // (never wrapped; ps escapes newlines) and take the executable from argv[0].
  const output = spawnSync('ps', ['-axww', '-o', 'pid=,ppid=,rss=,args='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return (output.stdout ?? '').split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map((match) => {
      const commandLine = match[4];
      return {
        pid: Number(match[1]),
        parent: Number(match[2]),
        rssKib: Number(match[3]),
        args: commandLine,
        name: basename(commandLine.trim().split(/\s+/)[0] ?? ''),
      };
    });
}

function launcherTreeRows(rootPid) {
  if (!rootPid) return [];
  const rows = processRows();
  const tree = [];
  const frontier = [rootPid];
  const seen = new Set([rootPid]);
  while (frontier.length) {
    const parent = frontier.pop();
    for (const row of rows) {
      if (row.parent !== parent || seen.has(row.pid)) continue;
      seen.add(row.pid);
      tree.push(row);
      frontier.push(row.pid);
    }
  }
  return tree;
}

const isAppProcess = (row) => windows ? /^z-pet.*\.exe$/i.test(row.name) : row.name === 'z-pet';
const isChatWorkerScript = (script) => script === 'worker.mjs' || script === 'session-worker.mjs';
const isWorkerBinary = (row) => windows ? /^zpet-node/i.test(row.name) : row.name === 'node' || row.name.startsWith('zpet-node');

function workerScriptOf(row) {
  const tokens = row.args.trim().split(/\s+/);
  return basename(tokens[tokens.length - 1] ?? '');
}

/** Chat workers: private Node children of the app running a chat/session worker script. */
function chatWorkersOf(rows, appPid) {
  if (!appPid) return [];
  return rows.filter((row) => row.parent === appPid && isWorkerBinary(row) && isChatWorkerScript(workerScriptOf(row)));
}

/**
 * The launched `tauri dev` root. Everything (app process, workers) is scoped to
 * its descendant tree, never to a global process-name match: an installed
 * z-pet may be running beside this harness.
 */
let launcherPid = null;

function appAndWorkers() {
  if (!launcherPid) return { app: undefined, workers: [] };
  const rows = launcherTreeRows(launcherPid);
  const app = rows.find(isAppProcess);
  if (!app) return { app: undefined, workers: [] };
  return { app, workers: chatWorkersOf(rows, app.pid) };
}

function sampleOnce() {
  const { app, workers } = appAndWorkers();
  if (!app) return undefined;
  const workerSumKib = workers.reduce((sum, worker) => sum + worker.rssKib, 0);
  return {
    at: Date.now(),
    appRssMib: kibToMib(app.rssKib),
    workerCount: workers.length,
    workerRssMibEach: workers.map((worker) => kibToMib(worker.rssKib)),
    workerScripts: workers.map((worker) => workerScriptOf(worker)),
    workerSumMib: kibToMib(workerSumKib),
    totalMib: kibToMib(app.rssKib + workerSumKib),
  };
}

async function sampleMemoryStable() {
  const reads = [];
  for (let index = 0; index < 3; index += 1) {
    const sample = sampleOnce();
    if (sample) reads.push(sample);
    if (index < 2) await new Promise((resolveSleep) => setTimeout(resolveSleep, 300));
  }
  if (!reads.length) throw new Error('application process not found while sampling memory');
  const pick = (field) => median(reads.map((read) => read[field]));
  return {
    at: Date.now(),
    appRssMib: Math.round(pick('appRssMib') * 10) / 10,
    workerCount: reads[reads.length - 1].workerCount,
    workerRssMibEach: reads[reads.length - 1].workerRssMibEach,
    workerScripts: reads[reads.length - 1].workerScripts,
    workerSumMib: Math.round(pick('workerSumMib') * 10) / 10,
    totalMib: Math.round(pick('totalMib') * 10) / 10,
    reads: reads.length,
  };
}

function workerStateNow() {
  const { workers } = appAndWorkers();
  return {
    workerCount: workers.length,
    workers: workers.map((worker) => ({ pid: worker.pid, script: workerScriptOf(worker), rssMib: kibToMib(worker.rssKib) })),
    at: Date.now(),
  };
}

async function sampleMemoryWhen(state, payload) {
  const wantHolds = payload.wantHolds;
  const wantWorkers = payload.wantWorkers;
  const deadline = Date.now() + 120000;
  for (;;) {
    const holdsOk = wantHolds === undefined
      || (wantHolds === 0 ? state.held.size === 0 : state.held.size >= wantHolds);
    const { app, workers } = appAndWorkers();
    const workersOk = wantWorkers === undefined
      || (wantWorkers === 0 ? workers.length === 0 : workers.length >= wantWorkers);
    if (app && holdsOk && workersOk) break;
    if (Date.now() > deadline) {
      throw new Error(`memory sample conditions not met in 120 s (holds=${state.held.size}/${wantHolds} workers=${workers.length}/${wantWorkers} app=${Boolean(app)})`);
    }
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 200));
  }
  const sample = await sampleMemoryStable();
  sample.point = payload.point;
  state.memorySamples.set(payload.point, sample);
  console.log('[perf] memory sample', payload.point,
    `app=${sample.appRssMib}MiB workers=${sample.workerCount}x${median(sample.workerRssMibEach) || 0}MiB sum=${sample.totalMib}MiB`);
  return sample;
}

/**
 * Metric 3: poll the process tree once per second until the chat worker pids
 * recorded when the model request arrived have exited (up to 300 s). The pids
 * are captured at request time because a worker can exit within ~100 ms of the
 * last stream byte; a completion-time snapshot would miss it entirely.
 */
async function watchPidsExit(watched, startedAtEpochMs) {
  if (!watched.length) {
    return { watchedPids: [], exited: true, exitEpochMs: Date.now(), exitAfterStreamCompleteMs: 0, note: 'no chat worker alive when the request arrived' };
  }
  const deadline = Date.now() + 300000;
  for (;;) {
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 1000));
    const rows = processRows();
    const alive = watched.filter((pid) => rows.some((row) => row.pid === pid));
    if (!alive.length || Date.now() > deadline) {
      return {
        watchedPids: watched,
        exited: !alive.length,
        exitEpochMs: Date.now(),
        exitAfterStreamCompleteMs: Date.now() - startedAtEpochMs,
        note: alive.length ? `workers still alive after 300 s: ${alive.join(',')}` : '',
      };
    }
  }
}

// --- context ---------------------------------------------------------------
function collectContext(state) {
  state.treeInfo = {
    path: state.tree,
    commit: gitOutput(state.tree, ['rev-parse', 'HEAD']) || 'unknown',
    branch: gitOutput(state.tree, ['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown',
  };
  state.machineInfo = collectMachineInfo();
}

function gitOutput(tree, argv) {
  const result = spawnSync('git', ['-C', tree, ...argv], { encoding: 'utf8' });
  return result.status === 0 ? (result.stdout ?? '').trim() : '';
}

function collectMachineInfo() {
  const info = {
    platform: process.platform,
    arch: process.arch,
    os: `${process.platform} ${os.release()}`,
    cpu: os.cpus()[0]?.model ?? '',
    node: process.version,
  };
  if (windows) {
    const system = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_ComputerSystem | Select-Object Model,TotalPhysicalMemory | ConvertTo-Json -Compress'], { encoding: 'utf8' });
    try {
      const parsed = JSON.parse(system.stdout ?? '{}');
      info.model = parsed.Model ?? '';
      info.memory = `${Math.round(Number(parsed.TotalPhysicalMemory ?? 0) / (1024 ** 3))} GiB`;
    } catch { /* keep partial info */ }
    const caption = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      '(Get-CimInstance Win32_OperatingSystem).Caption'], { encoding: 'utf8' });
    info.os = (caption.stdout ?? '').trim() || info.os;
  } else {
    const hardware = spawnSync('system_profiler', ['SPHardwareDataType', '-json'], { encoding: 'utf8' });
    try {
      const entries = JSON.parse(hardware.stdout ?? '{}')?.SPHardwareDataType?.[0] ?? {};
      info.model = entries.machine_model ?? entries.model_identifier ?? '';
      info.chip = entries.chip_name ?? entries.cpu_type ?? '';
      info.memory = entries.physical_memory ?? '';
    } catch { /* keep partial info */ }
    const version = spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' });
    info.os = `macOS ${(version.stdout ?? '').trim()} (darwin ${os.release()})`;
  }
  return info;
}

const DRIVER_ERROR_HOOK = `for (const type of ['error', 'unhandledrejection']) {
  window.addEventListener(type, (event) => {
    const resource = event.target && event.target !== window ? String(event.target.src ?? event.target.href ?? '') : '';
    void fetch('/perf/report', { method: 'POST', mode: 'no-cors', keepalive: true, body: JSON.stringify({
      id: 'driver-error',
      message: String(event.message ?? (event.reason && event.reason.stack) || event.reason || (resource ? 'resource failed to load' : 'unknown')),
      source: String(event.filename ?? resource), line: Number(event.lineno ?? 0),
    }) });
  }, true);
};
`;

// --- fixture + vite --------------------------------------------------------
async function startFixtureAndVite(state) {
  state.model = createFixtureServer(state);
  state.model.listen(0, '127.0.0.1');
  await once(state.model, 'listening');
  const origin = 'http://127.0.0.1:' + state.model.address().port;
  state.origin = origin;
  const driverPath = fileURLToPath(new URL('./webview.ts', import.meta.url));
  // Windows paths have no leading slash; `/@fs` must be followed by exactly one.
  const driverUrl = '/@fs/' + driverPath.split('\\').join('/').replace(/^\/+/, '');
  const query = new URLSearchParams({
    origin,
    samples: String(state.samples),
    turns: String(state.turns),
    levels: String(state.levels),
  });
  state.vite = await createVite({
    configFile: join(state.tree, 'vite.config.ts'),
    root: state.tree,
    cacheDir: join(state.tempRoot, 'vite-cache'),
    server: {
      host: '127.0.0.1', port: 0, strictPort: false, hmr: false,
      fs: { allow: [state.tree, repository] },
      proxy: { '/perf': { target: origin, rewrite: (path) => path.slice('/perf'.length) } },
    },
    plugins: [{
      name: 'zpet-perf-driver',
      transformIndexHtml() {
        // A module that fails to load or throw reaches no report call of its own; surface it to the runner.
        return [
          { tag: 'script', children: DRIVER_ERROR_HOOK },
          { tag: 'script', attrs: { type: 'module', src: `${driverUrl}?${query}` } },
        ];
      },
    }],
  });
  await state.vite.listen();
  state.devUrl = 'http://127.0.0.1:' + state.vite.httpServer.address().port;
  console.log('[perf] fixture origin:', origin, 'devUrl:', state.devUrl);

  const config = createE2eCapabilityOverlay({
    capabilitiesDirectory: join(state.tree, 'src-tauri', 'capabilities'),
    identifier: state.identifier,
  });
  config.productName = 'z-pet Perf';
  config.build = { beforeDevCommand: '', devUrl: state.devUrl };
  config.app.security.capabilities.push({
    identifier: 'perf-e2e-destroy', local: true, windows: ['main', 'pet-chat'],
    permissions: ['core:window:allow-destroy'],
  });
  state.overlayPath = join(state.tempRoot, 'tauri-perf.json');
  writeFileSync(state.overlayPath, JSON.stringify(config));
}

function createFixtureServer(state) {
  const handle = (req, res) => { void route(state, req, res); };
  return createServer(handle);
}

async function route(state, req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/report') return await handleReport(state, req, res);
    if (url.pathname === '/cmd') return await handleCommand(state, req, res);
    if (url.pathname === '/cmd/status') {
      const ticket = state.cmdTickets.get(url.searchParams.get('ticket') ?? '');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(ticket ?? { done: true, error: 'unknown ticket' }));
      return;
    }
    if (url.pathname === '/phase') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ done: Boolean(state.phases.get(url.searchParams.get('name') ?? '')) }));
      return;
    }
    if (url.pathname === '/long-state') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(state.longState ?? {}));
      return;
    }
    if (url.pathname === '/release') {
      const turn = url.searchParams.get('turn') ?? '';
      const releaseHeld = state.held.get(turn);
      res.end();
      if (releaseHeld) releaseHeld();
      return;
    }
    if (url.pathname !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
    await handleModelRequest(state, req, res);
  } catch (error) {
    console.error('[fixture] error on', url.pathname, error);
    state.fixtureError ??= `[${url.pathname}] ${String(error?.stack ?? error)}`;
    res.destroy();
  }
}

async function handleReport(state, req, res) {
  let body = '';
  for await (const chunk of req) body += chunk;
  let receipt;
  try { receipt = JSON.parse(body); } catch { res.end(); return; }
  const { id } = receipt;
  state.receipts.push({ at: Date.now(), ...receipt });
  console.log(new Date().toISOString().slice(11, 23), '[receipt]', id, receipt.scenario ?? receipt.phase ?? receipt.where ?? '');
  res.end();
  if (id === 'measure') {
    const scenario = String(receipt.scenario);
    const list = state.measures.get(scenario) ?? [];
    list.push({ ms: Number(receipt.ms), round: receipt.round, at: Date.now(), conversationId: receipt.conversationId, note: receipt.note });
    state.measures.set(scenario, list);
  }
  if (id === 'phase-done') state.phases.set(String(receipt.phase), true);
  if (id === 'long-built') state.longState = { sessionId: receipt.sessionId, doneMarker: receipt.doneMarker };
  if (id === 'last-turn-complete') state.lastTurnComplete = { sessionId: receipt.sessionId, turn: receipt.turn, t0: receipt.t0, at: Date.now() };
  if (id === 'long-ttfts') state.longConversationTtfts = receipt.ttfts ?? [];
  if (id === 'worker-exit') state.workerExitReceipt = receipt;
  if (id === 'worker-state-after-destroy') state.workerStateAfterDestroy = receipt;
  if (id === 'error' || id === 'driver-error') {
    state.outcome = 'fail';
    state.failure = `[${receipt.where ?? receipt.label ?? 'window'}] ${receipt.message ?? 'driver error'}`
      + (receipt.source ? ` (${String(receipt.source).split('/').slice(-2).join('/')}:${receipt.line ?? 0})` : '')
      // The chat window's state at the failure separates a stuck composer from a rejected turn.
      + (receipt.probe ? `; chat window: ${receipt.probe}` : '');
    stop(state);
  }
  if (id === 'complete') {
    state.outcome = 'pass';
    stop(state);
  }
}

async function handleCommand(state, req, res) {
  let body = '';
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body);
  const ticket = String(state.nextTicket);
  state.nextTicket += 1;
  state.cmdTickets.set(ticket, { done: false });
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ ticket }));
  void executeCommand(state, ticket, payload);
}

async function executeCommand(state, ticket, payload) {
  const entry = state.cmdTickets.get(ticket);
  try {
    let result;
    if (payload.cmd === 'sample-memory') result = await sampleMemoryWhen(state, payload);
    else if (payload.cmd === 'poll-worker-exit') result = await pollWorkerExit(state, payload);
    else if (payload.cmd === 'worker-state') result = workerStateNow();
    else throw new Error('unknown cmd: ' + payload.cmd);
    entry.done = true;
    entry.result = result;
  } catch (error) {
    entry.done = true;
    entry.error = String(error?.message ?? error);
  }
}

async function pollWorkerExit(state, payload) {
  const turn = String(payload.turn);
  const completion = state.lastCompletion;
  if (!completion || completion.turn !== turn) {
    throw new Error(`no completed fixture stream to watch for turn ${turn}`);
  }
  const result = completion.exitPromise ? await completion.exitPromise : { exited: true, note: 'no watcher' };
  return {
    turn,
    requestStartEpochMs: state.requestStart.get(turn) ?? null,
    completionEpochMs: completion.at,
    driverCompleteEpochMs: payload.sinceEpochMs ?? null,
    ...result,
  };
}

async function handleModelRequest(state, req, res) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const lastUser = (body.messages ?? []).filter((message) => message.role === 'user').at(-1);
  const content = lastUser?.content;
  const turn = typeof content === 'string' ? content : (content ?? []).map((part) => part?.text ?? '').join('');
  if (!turn) throw new Error('model request without a user message');
  if (!/^(t\d+a|t\d+b|L\d+|LF|hold-\d+)$/.test(turn)) {
    state.extraModelRequests += 1;
    console.log('[fixture] unexpected model request, answering with a paced reply:', turn.slice(0, 60));
  }
  state.requestStart.set(turn, Date.now());
  // The worker is alive when its model request arrives (it sent the request),
  // so record the pids now: after the last stream byte the worker can exit
  // within ~100 ms and a completion-time snapshot would miss it entirely.
  const workersAtRequest = appAndWorkers().workers.map((worker) => worker.pid);
  console.log(new Date().toISOString().slice(11, 23), '[request]', turn, `held=${state.held.size} workers=${workersAtRequest.length}`);

  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const send = (delta, finish = null) => res.write('data: ' + JSON.stringify({
    id: 'chatcmpl-perf', object: 'chat.completion.chunk', created: 1, model: String(body.model ?? 'perf-fixture'),
    choices: [{ index: 0, delta, finish_reason: finish }],
  }) + '\n\n');
  const end = (reason) => { send({}, reason); res.end('data: [DONE]\n\n'); };

  const plan = fixtureReplyPlan(turn, state.replyChars);
  // The first fragment is flushed immediately; the tail streams at a fixed pace.
  send({ role: 'assistant', content: plan.first });
  const tail = chunkTail(plan.filler + plan.done, 20);
  if (/^hold-/.test(turn)) {
    await new Promise((resolveRelease) => {
      state.held.set(turn, resolveRelease);
      res.on('close', resolveRelease);
    });
    state.held.delete(turn);
    if (res.destroyed) return;
  }
  for (const chunk of tail) {
    if (res.destroyed) return;
    send({ content: chunk });
    await new Promise((resolveSleep) => setTimeout(resolveSleep, state.paceMs));
  }
  if (res.destroyed) return;
  end('stop');
  // Metric 3 anchor: watch the pids captured at request start until exit.
  const completionAt = Date.now();
  state.lastCompletion = { turn, at: completionAt, exitPromise: watchPidsExit(workersAtRequest, completionAt) };
}

// --- launch ----------------------------------------------------------------
function launchApp(state) {
  const cli = join(state.tree, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
  if (!existsSync(cli)) throw new Error(`tauri CLI not found in the measured tree: ${cli}`);
  state.child = spawn(process.execPath, [cli, 'dev', '--no-watch', '--config', state.overlayPath], {
    cwd: state.tree,
    env: {
      ...process.env,
      ZPET_PROFILE_HOME: state.profile,
      ZPET_CREDENTIALS_FILE: join(state.profile, 'credentials.json'),
      ZPET_CHAT_DIAGNOSTICS: 'off',
      NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost',
    },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logChunk = (chunk) => { void appendFile(state.logFile, chunk).catch(() => {}); };
  state.child.stdout.on('data', logChunk);
  state.child.stderr.on('data', logChunk);
  launcherPid = state.child.pid;
  state.child.once('close', (code, signal) => {
    state.appExit = { code, signal, at: Date.now() };
    if (state.outcome === undefined && !state.stopping) {
      state.appExitedEarly = true;
      state.outcome = 'fail';
      state.failure ??= `tauri dev exited before the run finished (code=${code} signal=${signal}); see ${state.logFile}`;
    }
  });
  console.log('[perf] launched tauri dev pid=', state.child.pid);
}

function signalChild(state, signal) {
  const pid = state.child?.pid;
  if (!pid || state.appExit) return;
  if (windows) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try { process.kill(-pid, signal); } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
}

function stop(state) {
  if (state.stopping) return;
  state.stopping = true;
  clearTimeout(state.watchdog);
  signalChild(state, 'SIGINT');
  state.killTimer = setTimeout(() => signalChild(state, 'SIGKILL'), 5000);
}

async function waitForOutcome(state) {
  state.bootWatchdog = setTimeout(() => {
    if (state.receipts.length === 0 && state.outcome === undefined) {
      state.outcome = 'fail';
      state.failure ??= 'the injected driver sent no receipt within 3 min of launch; see the app log for the page load';
      stop(state);
    }
  }, 180_000);
  state.watchdog = setTimeout(() => {
    state.outcome = 'fail';
    state.failure ??= `run exceeded ${state.timeoutMin} min`;
    stop(state);
  }, state.timeoutMin * 60000);
  for (;;) {
    if (state.outcome !== undefined) break;
    if (state.appExitedEarly) break;
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 500));
  }
}

async function finalize(state) {
  clearTimeout(state.bootWatchdog);
  clearTimeout(state.watchdog);
  clearTimeout(state.killTimer);
  if (state.child?.pid && !state.appExit) stop(state);
  if (state.child) {
    await Promise.race([
      once(state.child, 'close'),
      new Promise((resolveSleep) => setTimeout(resolveSleep, 15000)),
    ]).catch(() => {});
    await killLeftoverWorkers();
  }
  if (state.model) {
    state.model.closeAllConnections?.();
    await new Promise((resolveClose) => state.model.close(() => resolveClose()));
  }
  if (state.vite) await state.vite.close().catch(() => {});
}

/** Kill chat workers orphaned by a hard app kill (scoped: private Node binary only). */
async function killLeftoverWorkers() {
  const { workers } = appAndWorkers();
  for (const worker of workers) {
    console.log('[perf] killing leftover worker', worker.pid, workerScriptOf(worker));
    try {
      if (windows) spawnSync('taskkill', ['/PID', String(worker.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(worker.pid, 'SIGKILL');
    } catch { /* already gone */ }
  }
}

// --- results ---------------------------------------------------------------
function writeResults(state) {
  const outcome = state.outcome === 'pass' && !state.failure ? 'pass' : 'fail';
  const jsonPath = join(resultsRoot, `perf-${sanitize(state.label)}-${process.platform}-${process.arch}.json`);
  const mdPath = join(resultsRoot, `perf-${sanitize(state.label)}-${process.platform}-${process.arch}.md`);
  const document = {
    schema: 'z-pet-hosted-chat-perf/1',
    label: state.label,
    status: outcome,
    tree: state.treeInfo,
    machine: state.machineInfo,
    build: { profile: 'debug', command: 'node_modules/@tauri-apps/cli/tauri.js dev --no-watch', chatDiagnostics: 'off' },
    run: {
      startedAt: state.startedAt, finishedAt: Date.now(), samples: state.samples, turns: state.turns,
      levels: state.levels, paceMs: state.paceMs, replyChars: state.replyChars,
      driverPath: 'ops/hosted-chat-perf/webview.ts',
    },
    metrics: buildMetrics(state),
    aux: {
      receiptCount: state.receipts.length,
      extraModelRequests: state.extraModelRequests,
      fixtureError: state.fixtureError,
      workerExitReceipt: state.workerExitReceipt,
      workerStateAfterDestroy: state.workerStateAfterDestroy,
      lastTurnComplete: state.lastTurnComplete,
      memorySamples: Object.fromEntries(state.memorySamples),
      longConversationTtfts: state.longConversationTtfts ?? [],
      failure: state.failure,
      logFile: state.logFile,
      isolatedProfile: state.tempRoot,
    },
  };
  writeFileSync(jsonPath, JSON.stringify(document, null, 2));
  writeFileSync(mdPath, renderRunMarkdown(document));
  console.log(`\n[perf] outcome=${outcome} json=${jsonPath}\n`);
  console.log(renderRunMarkdown(document));
  if (outcome === 'pass') {
    discardTree(state.tempRoot);
    cleanApplicationSupport(state.identifier, 'end');
  } else {
    console.error(`[perf] kept isolated directories for diagnostics: ${state.tempRoot}`);
    console.error(`[perf] application support (kept on failure): ${applicationSupportPaths(state.identifier).join(', ')}`);
    console.error(`[perf] run log: ${state.logFile}`);
  }
  process.exitCode = outcome === 'pass' ? 0 : 1;
}

function buildMetrics(state) {
  const metrics = {};
  const scenarioNotes = {
    'ttft-cold-first-turn': '发送点击到聊天窗出现第一条非空助手正文；应用启动后的第一个新对话（n=1）',
    'ttft-warm-second-turn': '同一对话的第二轮，同口径',
    'ttft-new-conversation': '后续每个新对话的首轮，同口径',
    'reopen-transcript-ready': '销毁聊天窗后按会话重开：open 调用到最后一条助手正文可见且发送可用（跨窗口 Date.now()）',
    'ttft-after-reopen': '重开后的跟进轮首段正文延时',
  };
  for (const [scenario, list] of state.measures) {
    metrics[scenario] = aggregateMetric(scenario, {
      unit: 'ms', layer: 'ui-chat-window', samples: list.map((entry) => entry.ms),
      note: scenarioNotes[scenario] ?? '',
    });
  }
  const exit = state.workerExitReceipt;
  if (exit) {
    const completionToExit = Number(exit.exitAfterStreamCompleteMs ?? Number.NaN);
    const driverCompleteAt = state.lastTurnComplete?.at;
    metrics['worker-exit-after-last-turn'] = {
      name: 'worker-exit-after-last-turn', unit: 'ms', layer: 'process',
      samples: driverCompleteAt !== undefined && Number.isFinite(exit.exitEpochMs)
        ? [exit.exitEpochMs - driverCompleteAt] : [],
      n: 1, median: completionToExit, min: completionToExit, max: completionToExit,
      note: '最后一轮模型流结束到该轮 chat worker 进程退出（fixture 完成锚点，1 s 轮询粒度）',
      exited: exit.exited, watchedPids: exit.watchedPids, detail: exit.note ?? '',
    };
    const requestStart = exit.requestStartEpochMs;
    if (typeof requestStart === 'number' && Number.isFinite(exit.exitEpochMs)) {
      const lifetime = exit.exitEpochMs - requestStart;
      metrics['worker-lifetime-from-request'] = {
        name: 'worker-lifetime-from-request', unit: 'ms', layer: 'process',
        samples: [lifetime], n: 1, median: lifetime, min: lifetime, max: lifetime,
        note: '该轮模型请求开始到 worker 进程退出（旧窗口路径瞬态 worker 生命周期口径）',
      };
    }
  }
  const afterDestroy = state.workerStateAfterDestroy;
  metrics['worker-exit-after-window-destroy'] = {
    name: 'worker-exit-after-window-destroy', unit: 'count', layer: 'process',
    samples: [], n: 0, median: Number.NaN, min: Number.NaN, max: Number.NaN,
    note: '聊天窗销毁后仍存活的 chat worker 数（两条路径的 worker 都按轮次退出）',
    workersAlive: afterDestroy?.workerCount ?? null,
    workers: afterDestroy?.workers ?? [],
  };
  const memoryNotes = {
    'mem-idle': '聊天窗打开且无轮次',
    'mem-1-streaming': '1 个会话的模型流被 fixture 挂起（worker 已启动）',
    'mem-2-streaming': '2 个会话同时流式',
    'mem-4-streaming': '4 个会话同时流式',
    'mem-after-reclaim': '释放全部挂起流、等待 worker 退出后的空闲内存',
  };
  for (const [name, sample] of state.memorySamples) {
    metrics[name] = {
      name, unit: 'MiB', layer: 'process',
      samples: [sample.appRssMib], n: 1, median: sample.appRssMib, min: sample.appRssMib, max: sample.appRssMib,
      appRssMib: sample.appRssMib, workerCount: sample.workerCount,
      workerRssMibEach: sample.workerRssMibEach, workerSumMib: sample.workerSumMib, totalMib: sample.totalMib,
      workerScripts: sample.workerScripts, reads: sample.reads,
      note: memoryNotes[name] ?? '',
    };
  }
  const single = state.memorySamples.get('mem-1-streaming');
  const pair = state.memorySamples.get('mem-2-streaming');
  if (single?.workerRssMibEach?.length) {
    metrics['worker-rss-single-streaming'] = aggregateMetric('worker-rss-single-streaming', {
      unit: 'MiB', layer: 'process', samples: single.workerRssMibEach,
      note: '单会话流式时每个 chat worker 的 RSS（可与 spike 基线「一个活动会话」对照）',
    });
  }
  if (pair?.workerRssMibEach?.length) {
    metrics['worker-rss-per-worker-two-streaming'] = aggregateMetric('worker-rss-per-worker-two-streaming', {
      unit: 'MiB', layer: 'process', samples: pair.workerRssMibEach,
      note: '两会话同时流式时每个 chat worker 的 RSS',
    });
  }
  return metrics;
}

function renderRunMarkdown(document) {
  const { metrics } = document;
  const msRows = [];
  const memoryRows = [];
  for (const metric of Object.values(metrics)) {
    if (metric.unit === 'MiB' && metric.appRssMib !== undefined) {
      memoryRows.push([
        metric.name, `${metric.appRssMib}`,
        `${metric.workerCount} × ${metric.workerRssMibEach?.length ? Math.round(median(metric.workerRssMibEach) * 10) / 10 : 0}`,
        `${metric.totalMib}`, metric.note,
      ]);
      continue;
    }
    if (metric.name === 'worker-exit-after-window-destroy') {
      msRows.push([metric.name, metric.layer, String(metric.workersAlive ?? '—'), `alive=${metric.workersAlive ?? '—'}`, metric.note]);
      continue;
    }
    msRows.push([metric.name, metric.layer, String(metric.n), metricCell(metric, metric.unit), metric.note]);
  }
  const lines = [
    `# 桌面聊天路径性能：${document.label}（${document.tree?.branch ?? '?'} @ ${String(document.tree?.commit ?? '?').slice(0, 12)}）`,
    '',
    `- 机器：${document.machine?.model ?? '?'}（${document.machine?.chip ?? '?'}），${document.machine?.os ?? '?'}，内存 ${document.machine?.memory ?? '?'}`,
    `- 构建：${document.build?.profile}（tauri dev --no-watch），聊天诊断关闭`,
    `- 样本：首段延时 ${document.run?.samples} 轮；长会话 ${document.run?.turns} 轮（回复 ≈${document.run?.replyChars} 字符，尾部步进 ${document.run?.paceMs} ms）`,
    `- 结果：${document.status}`,
    '',
    '### 指标',
    '',
    markdownTable(msRows, { align: ['left', 'left', 'right', 'right', 'left'], header: ['指标', '层', 'n', '中位数', '最小–最大 / 说明', '说明'] }),
    '',
  ];
  if (memoryRows.length) {
    lines.push('### 内存（MiB，进程层）', '', markdownTable(memoryRows, {
      align: ['left', 'right', 'right', 'right', 'left'],
      header: ['场景', 'app RSS', 'worker（数量 × 每个中位）', 'app+worker 合计', '说明'],
    }), '');
  }
  return lines.join('\n');
}

// --- cleanup ---------------------------------------------------------------
function applicationSupportPaths(identifier) {
  if (windows) {
    return [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).map((base) => join(base, identifier));
  }
  return [join(home(), 'Library', 'Application Support', identifier)];
}

function cleanApplicationSupport(identifier, phase) {
  if (!identifier.startsWith(identifierPrefix)) throw new Error(`refusing to clean foreign identifier ${identifier}`);
  for (const path of applicationSupportPaths(identifier)) {
    try { rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
    catch (error) { console.error(`[perf] could not remove ${path} at ${phase}:`, error?.code ?? error?.message); }
  }
}

function discardTree(path) {
  try { rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  catch (error) { console.error('[perf] could not remove the isolated directory:', error?.code ?? error?.message); }
}
