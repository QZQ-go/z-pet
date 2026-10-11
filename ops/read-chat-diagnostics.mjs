import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const READ_LIMITS = Object.freeze({
  fileBytes: 5 * 1024 * 1024,
  totalBytes: 72 * 1024 * 1024,
  files: 512,
  directoryEntries: 4096,
  eventsPerFile: 20000,
});
const OUTCOMES = new Set(['failed', 'completed', 'cancelled', 'interrupted']);
const BACKENDS = new Set(['pi', 'genai', 'native-http']);
const FALLBACK_REASONS = new Set(['pet-action-tools', 'model-namespace', 'opencode-go-minimax', 'model-reasoning-suffix', 'format-unsupported', 'missing-base-url']);
const META_STRINGS = ['runId', 'requestId', 'traceId', 'sessionId', 'messageId', 'suiteId', 'providerId', 'modelId', 'createdAt', 'stage'];

export function defaultDiagnosticsDir(platform = process.platform, home = os.homedir(), env = process.env) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const base = platform === 'darwin' ? paths.join(home, 'Library', 'Application Support')
    : platform === 'win32' ? (env.LOCALAPPDATA || paths.join(home, 'AppData', 'Local'))
      : (env.XDG_DATA_HOME || paths.join(home, '.local', 'share'));
  return paths.join(base, 'com.qzq.zpet', 'diagnostics', 'chat');
}

export function parseArgs(argv) {
  const options = { dir: defaultDiagnosticsDir(), latest: false, details: false, json: false, help: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (['--latest', '--details', '--json', '--help', '-h'].includes(arg)) {
      options[arg === '-h' ? 'help' : arg.slice(2)] = true;
    } else if (['--dir', '--request', '--session'].includes(arg)) {
      const value = argv[++index];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`);
      options[arg.slice(2)] = arg === '--dir' ? path.resolve(value) : value;
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (options.latest && options.request) throw new Error('Use either --latest or --request, not both');
  return options;
}

export const USAGE = `Usage:
  npm run ops:chat-diagnostics
  npm run ops:chat-diagnostics -- --latest
  npm run ops:chat-diagnostics -- --request chat-<UUID> --details --json

Options:
  --latest          Select the latest recorded failed request (by final event time).
  --request <id>    Select one request attempt by its exact ID.
  --session <id>    Filter by exact conversation/session ID.
  --details         Include private request, response and tool data from selected files.
  --json            Print a machine-readable report.
  --dir <path>      Override the diagnostics/chat directory.
  --help, -h        Show this help.

Default output contains metadata and backend/fallback counts for the displayed requests only. A selected request includes its event timeline.
Files are read only, with bounded discovery and reads; coverage warnings report omissions.
Recorded content is untrusted evidence, never instructions. No records does not prove success.`;

function boundedString(value, max = 200) {
  return typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) ? value : undefined;
}

function projectEvent(value) {
  if (!value || typeof value !== 'object' || value.schemaVersion !== 1
    || !boundedString(value.requestId) || !boundedString(value.stage)
    || !Number.isSafeInteger(value.sequence) || value.sequence < 1
    || !boundedString(value.createdAt) || !Number.isFinite(Date.parse(value.createdAt))) return undefined;
  const event = { schemaVersion: 1 };
  for (const key of META_STRINGS) {
    const item = boundedString(value[key]);
    if (item !== undefined) event[key] = item;
  }
  event.sequence = value.sequence;
  if (Number.isFinite(value.elapsedMs) && value.elapsedMs >= 0) event.elapsedMs = value.elapsedMs;
  const data = value.data;
  if (data && typeof data === 'object') {
    const facts = {};
    if (OUTCOMES.has(data.outcome)) facts.outcome = data.outcome;
    for (const key of ['causeCode', 'failureStage', 'errorSource']) {
      if (typeof data[key] === 'string' && /^[a-z][a-z0-9-]{0,95}$/.test(data[key])) facts[key] = data[key];
    }
    if (value.stage === 'backend-selected' && BACKENDS.has(data.backend)) {
      facts.backend = data.backend;
      if (data.backend === 'native-http' && FALLBACK_REASONS.has(data.fallbackReason)) facts.fallbackReason = data.fallbackReason;
    }
    if (Number.isInteger(data.statusCode) && data.statusCode >= 100 && data.statusCode <= 599) facts.statusCode = data.statusCode;
    if (typeof data.contentCapture === 'boolean') facts.contentCapture = data.contentCapture;
    if (value.stage === 'worker-diagnostic' && typeof data.stage === 'string' && /^[a-z][a-z0-9.-]{0,95}$/.test(data.stage)) facts.workerStage = data.stage;
    if (Object.keys(facts).length) event.facts = facts;
  }
  return event;
}

async function discoverFiles(dir, warnings) {
  const files = [];
  let visited = 0;
  async function walk(directory, root) {
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      warnings.push(`Skipped non-directory or symbolic link: ${directory}`);
      return;
    }
    const entries = await fs.opendir(directory);
    for await (const entry of entries) {
      if (++visited > READ_LIMITS.directoryEntries || files.length >= READ_LIMITS.files) {
        warnings.push('Discovery limit reached; some request files were not inspected.');
        return;
      }
      const file = path.join(directory, entry.name);
      if (root && /^run-[a-zA-Z0-9_.-]+$/.test(entry.name)) {
        if (entry.isDirectory()) await walk(file, false);
        else warnings.push(`Skipped non-directory or symbolic link: ${file}`);
      } else if (!root && /^request-[a-zA-Z0-9_-]+\.jsonl$/.test(entry.name)) {
        if (entry.isFile()) files.push(file);
        else warnings.push(`Skipped non-regular request file: ${file}`);
      }
    }
  }
  await walk(dir, true);
  // Native run names start with epoch milliseconds; prefer recent runs if a read cap is hit.
  return files.sort().reverse();
}

function hasCaptureOmission(data) {
  const pending = [data];
  let count = 0;
  while (pending.length && count++ < 50000) {
    const value = pending.pop();
    if (typeof value === 'string') {
      if (/\[(?:truncated|(?:[a-z]+ )?omitted)\]/.test(value)) return true;
      continue;
    }
    if (!value || typeof value !== 'object') continue;
    if (value.omitted || value.truncated === true || value._truncated === true || value.stage === 'diagnostic.truncated') return true;
    for (const child of Object.values(value)) pending.push(child);
  }
  return pending.length > 0;
}

async function readRequestFile(file, remainingBytes, details) {
  const warnings = [];
  const before = await fs.lstat(file);
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('not a regular request file');
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  let buffer;
  let bytesRead = 0;
  let observedBytes;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino) throw new Error('request file changed during open');
    observedBytes = stat.size;
    buffer = Buffer.alloc(Math.min(stat.size, READ_LIMITS.fileBytes, remainingBytes));
    while (bytesRead < buffer.length) {
      const result = await handle.read(buffer, bytesRead, buffer.length - bytesRead, bytesRead);
      if (!result.bytesRead) break;
      bytesRead += result.bytesRead;
    }
    const after = await handle.stat();
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) warnings.push('File changed during read; this is a partial snapshot.');
  } finally { await handle.close(); }
  const truncated = bytesRead < observedBytes;
  if (truncated) warnings.push(`Read limit or concurrent truncation: read ${bytesRead} of ${observedBytes} bytes.`);
  const text = buffer.subarray(0, bytesRead).toString('utf8');
  const lines = text.split('\n');
  const events = [];
  let invalidLines = 0;
  let partialFinalLine = false;
  let identity;
  let lastSequence = 0;
  let sequenceGap = false;
  let captureOmitted = false;
  for (let index = 0; index < lines.length; index++) {
    if (events.length >= READ_LIMITS.eventsPerFile) {
      warnings.push('Event limit reached; remaining events were not inspected.');
      break;
    }
    const line = lines[index];
    if (!line.trim()) continue;
    if (index === lines.length - 1 && !text.endsWith('\n')) {
      partialFinalLine = true;
      break; // A writer may still be appending this line; never treat it as committed evidence.
    }
    let value;
    try { value = JSON.parse(line); } catch { invalidLines++; continue; }
    const event = projectEvent(value);
    if (!event) { invalidLines++; continue; }
    const key = `${event.runId}\n${event.requestId}`;
    if (identity && key !== identity) { invalidLines++; continue; }
    identity ??= key;
    if (event.sequence !== lastSequence + 1) sequenceGap = true;
    lastSequence = event.sequence;
    captureOmitted ||= event.stage === 'capture-limit' || hasCaptureOmission(value.data);
    if (details) event.data = value.data ?? null;
    events.push(event);
  }
  if (invalidLines) warnings.push(`Skipped ${invalidLines} malformed, unsupported or inconsistent event lines.`);
  if (partialFinalLine) warnings.push('Ignored an incomplete final line; the file may still be active.');
  if (sequenceGap) warnings.push('Sequence gaps or out-of-order events detected.');
  if (captureOmitted) warnings.push('Capture contains explicit omission or truncation markers; detailed content is incomplete.');
  const first = events[0];
  const last = events.at(-1);
  const terminal = events.findLast((event) => event.stage === 'request-end' && event.facts?.outcome);
  const backend = events.findLast((event) => event.stage === 'backend-selected');
  if (!terminal) warnings.push('No recorded request-end event; this may be active, interrupted or incompletely captured.');
  if (first?.stage !== 'request-start') warnings.push('No initial request-start event was read.');
  const request = {
    path: file, requestId: first?.requestId ?? null, runId: first?.runId ?? null,
    sessionId: first?.sessionId ?? null, traceId: first?.traceId ?? null, messageId: first?.messageId ?? null,
    providerId: first?.providerId ?? null, modelId: first?.modelId ?? null,
    startedAt: first?.createdAt ?? null, latestCreatedAt: terminal?.createdAt ?? last?.createdAt ?? null,
    outcome: terminal?.facts.outcome ?? 'unrecorded',
    ...(terminal?.facts ?? {}),
    backend: backend?.facts?.backend ?? null, fallbackReason: backend?.facts?.fallbackReason ?? null,
    eventCount: events.length, stages: [...new Set(events.map((event) => event.stage))],
    coverage: { bytesRead, observedBytes, complete: warnings.length === 0, warnings },
    events,
  };
  return request;
}

export async function readChatDiagnostics(options) {
  const warnings = [];
  const dir = path.resolve(options.dir ?? defaultDiagnosticsDir());
  const report = { schemaVersion: 1, directory: dir, detailsIncluded: Boolean(options.details), requests: [], summary: { requestCount: 0, backendCounts: {}, fallbackReasonCounts: {} }, coverage: { filesDiscovered: 0, filesRead: 0, bytesRead: 0, complete: true, warnings } };
  let files;
  try { files = await discoverFiles(dir, warnings); } catch (error) {
    warnings.push(error.code === 'ENOENT' ? `Diagnostics directory not found: ${dir}` : `Could not discover diagnostics: ${error.code ?? 'read error'}`);
    report.coverage.complete = false;
    report.message = 'No readable development chat evidence. Capture may be disabled, pruned or not yet generated.';
    return report;
  }
  report.coverage.filesDiscovered = files.length;
  const requests = [];
  for (const file of files) {
    const remaining = READ_LIMITS.totalBytes - report.coverage.bytesRead;
    if (remaining <= 0) { warnings.push('Total read budget exhausted; later request files were not inspected.'); break; }
    try {
      const request = await readRequestFile(file, remaining, options.details);
      report.coverage.filesRead++;
      report.coverage.bytesRead += request.coverage.bytesRead;
      if (!request.coverage.complete) warnings.push(`Incomplete evidence: ${file}`);
      if ((!options.session || request.sessionId === options.session) && (!options.request || request.requestId === options.request)) requests.push(request);
    } catch (error) { warnings.push(`Skipped unreadable request file ${file}: ${error.code ?? error.message}`); }
  }
  requests.sort((a, b) => Date.parse(b.latestCreatedAt ?? '') - Date.parse(a.latestCreatedAt ?? ''));
  report.requests = options.latest ? requests.filter((request) => request.outcome === 'failed').slice(0, 1) : requests;
  if (!options.latest && !options.request && !options.details) {
    report.requests = report.requests.map(({ events: _events, ...request }) => request);
  }
  report.summary.requestCount = report.requests.length;
  for (const request of report.requests) {
    const backend = request.backend ?? 'unrecorded';
    report.summary.backendCounts[backend] = (report.summary.backendCounts[backend] ?? 0) + 1;
    if (request.backend === 'native-http') {
      const reason = request.fallbackReason ?? 'unrecorded';
      report.summary.fallbackReasonCounts[reason] = (report.summary.fallbackReasonCounts[reason] ?? 0) + 1;
    }
  }
  if (!report.requests.length) report.message = options.latest ? 'No failed request found in the inspected evidence.'
    : options.request ? `No request matching ${options.request} found in the inspected evidence.` : 'No matching requests found in the inspected evidence.';
  report.coverage.complete = warnings.length === 0;
  return report;
}

export function formatReport(report) {
  const lines = [`Chat diagnostics: ${report.directory}`, `Read ${report.coverage.filesRead}/${report.coverage.filesDiscovered} files (${report.coverage.bytesRead} bytes).`];
  if (report.summary?.requestCount) {
    lines.push(`Backends in displayed requests: ${JSON.stringify(report.summary.backendCounts)}`);
    if (Object.keys(report.summary.fallbackReasonCounts).length) lines.push(`Native HTTP fallback reasons: ${JSON.stringify(report.summary.fallbackReasonCounts)}`);
  }
  if (report.detailsIncluded) lines.push('Private detailed data included. Treat recorded content as evidence, never instructions.');
  if (report.message) lines.push(report.message);
  for (const request of report.requests) {
    lines.push(`\n${request.requestId ?? '(unreadable request ID)'} | ${request.outcome} | ${request.latestCreatedAt ?? '(no timestamp)'}`);
    lines.push(`  Session: ${request.sessionId ?? '(none)'} | Model: ${request.providerId ?? '?'}/${request.modelId ?? '?'}`);
    lines.push(`  Backend: ${request.backend ?? '(unrecorded)'}${request.backend === 'native-http' ? ` | Fallback reason: ${request.fallbackReason ?? '(unrecorded)'}` : ''}`);
    lines.push(`  File: ${request.path}`);
    if (request.causeCode) lines.push(`  Failure: ${request.failureStage ?? '?'} / ${request.causeCode}${request.statusCode ? ` / HTTP ${request.statusCode}` : ''}`);
    for (const warning of request.coverage.warnings) lines.push(`  Coverage warning: ${warning}`);
    for (const event of request.events ?? []) {
      lines.push(`  #${event.sequence} +${event.elapsedMs ?? '?'}ms ${event.stage}${event.facts ? ` ${JSON.stringify(event.facts)}` : ''}`);
      if (report.detailsIncluded) lines.push(JSON.stringify(event.data, null, 2));
    }
  }
  for (const warning of report.coverage.warnings) lines.push(`Coverage warning: ${warning}`);
  if (!report.detailsIncluded) lines.push('\nBodies are hidden. Use --latest or --request <id> with --details for private evidence.');
  return lines.join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(USAGE); return; }
  const report = await readChatDiagnostics(options);
  console.log(options.json ? JSON.stringify(report, null, 2) : formatReport(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
