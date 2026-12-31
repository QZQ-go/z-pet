import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn as nodeSpawn } from "node:child_process";
import { pathToFileURL } from "node:url";

/**
 * External client for the app-owned install job (ZP-2026-0153).
 *
 * The running app is the only writer of jobs, canonical state and success
 * receipts. This client may only publish an immutable payload plus a ready
 * marker into the published drop directory of one verified instance, then ask
 * that instance to wake. Everything else is read-only status.
 */
export const INSTALL_SCHEMA_VERSION = 1;
export const BUILTIN_PET_SUITE_ID = "default-suite";
export const INSTALL_PROTOCOL_VERSION = 1;
export const INSTALL_WAKE_FLAG = "--install-wake";
export const LIMITS = Object.freeze({
  payloadBytes: 520 * 1024 * 1024,
  payloadFiles: 2048 + 2, // assets, manifest and preview
  payloadDepth: 8,
  requestBytes: 16 * 1024,
  operationId: 128,
});

const IDENTIFIER_PATTERN = /^com\.qzq\.zpet(\.[a-z0-9][a-z0-9.-]*)?$/;
const OPERATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const HEX64_PATTERN = /^[a-f0-9]{64}$/;
const TERMINAL_STATUSES = new Set(["committed", "failed"]);

export const USAGE = `Usage:
  npm run ops:install-zpet -- instances --json
  npm run ops:install-zpet -- install <path> --instance <instance-id> [--operation-id <id>] [--wait] --json
  npm run ops:install-zpet -- install <path> --instance <instance-id> --suite-id <suiteId> --expected-revision <n> [--operation-id <id>] [--wait] --json
  npm run ops:install-zpet -- status <operation-id> --instance <instance-id> --json

Commands:
  instances   List verified running instances of this app profile family.
  install     Create a new suite from a package; with --suite-id and --expected-revision, explicitly upgrade that suite.
  status      Read one previously accepted install or upgrade job.

Options:
  --instance <id>        Target instance id from "instances". Required; there is
                         no guessing by process name or launch order.
  --operation-id <id>    Reuse a previous operation identity for a retry.
  --wait                 Poll until the job is terminal or the timeout expires.
  --timeout <seconds>    --wait budget (default 120). A timeout reports pending.
  --base <path>          Override the platform application-data base directory.
  --json                 Print one machine-readable JSON report.
  --help, -h             Show this help.

The client never writes jobs, canonical state, asset indexes or receipts, never
starts an unverified profile and never retries a delivery with another payload
hash. Exit code 1 means the reported "code" is the failure; "pending" is not a
failure.`;

export function defaultDataBase(platform = process.platform, home = os.homedir(), env = process.env) {
  const paths = platform === "win32" ? path.win32 : path.posix;
  return platform === "darwin" || platform === "win32"
    ? platform === "darwin"
      ? paths.join(home, "Library", "Application Support")
      : env.LOCALAPPDATA || paths.join(home, "AppData", "Local")
    : env.XDG_DATA_HOME || paths.join(home, ".local", "share");
}

export function parseArgs(argv) {
  const options = {
    command: undefined, target: undefined, instanceId: undefined, operationId: undefined,
    suiteId: undefined, expectedRevision: undefined,
    wait: false, timeoutSeconds: 120, json: false, help: false, base: undefined,
  };
  const positional = [];
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--json") options.json = true;
    else if (arg === "--wait") options.wait = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (["--instance", "--operation-id", "--timeout", "--base", "--suite-id", "--expected-revision"].includes(arg)) {
      const value = argv[++index];
      if (!value || value.startsWith("--")) throw new Error("invalid-arguments");
      if (arg === "--instance") options.instanceId = value;
      else if (arg === "--operation-id") options.operationId = value;
      else if (arg === "--suite-id") options.suiteId = value;
      else if (arg === "--base") options.base = path.resolve(value);
      else {
        if (!/^\d{1,19}$/.test(value)) throw new Error("invalid-arguments");
        const numeric = Number(value);
        if (!Number.isSafeInteger(numeric) || numeric < 0) throw new Error("invalid-arguments");
        if (arg === "--expected-revision") options.expectedRevision = numeric;
        else options.timeoutSeconds = numeric;
      }
    } else if (arg.startsWith("--")) throw new Error("invalid-arguments");
    else positional.push(arg);
  }
  if (options.help) return options;
  [options.command, options.target] = positional;
  if (positional.length > 2 || !["instances", "install", "status"].includes(options.command)) throw new Error("invalid-arguments");
  if (options.command === "install" && !options.target) throw new Error("invalid-arguments");
  if (options.suiteId !== undefined && !/^[A-Za-z0-9_.-]{1,160}$/.test(options.suiteId)) throw new Error("invalid-arguments");
  if ((options.suiteId === undefined) !== (options.expectedRevision === undefined)) throw new Error("invalid-arguments");
  if (options.command !== "install" && (options.suiteId !== undefined || options.expectedRevision !== undefined)) throw new Error("invalid-arguments");
  if (options.command === "status" && (!options.target || !OPERATION_ID_PATTERN.test(options.target))) throw new Error("invalid-arguments");
  if (options.operationId !== undefined && !OPERATION_ID_PATTERN.test(options.operationId)) throw new Error("invalid-arguments");
  if (options.command === "status" && options.operationId !== undefined) throw new Error("invalid-arguments");
  return options;
}

export function isProcessRunning(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function boundedString(value, max = 4096) {
  return typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value)
    ? value
    : undefined;
}

/**
 * Reads every published instance descriptor next to a `com.qzq.zpet*`
 * application-data directory. A descriptor only counts when its stored
 * `instance-id` matches, its process is alive and every published path stays
 * inside that data root, so a stale or tampered file cannot redirect a write.
 */
/**
 * ZP-2026-0155：可选的管理能力扩展。字段不完整或目录越界时视为不支持管理，
 * 不影响安装 v1 描述的有效性。
 */
function validateManagementCapability(value, root) {
  if (!value || typeof value !== "object") return undefined;
  if (value.protocolVersion !== 1 || !Number.isSafeInteger(value.runEpoch) || value.runEpoch < 0) return undefined;
  if (!Array.isArray(value.commands) || value.commands.some((command) => typeof command !== "string")) return undefined;
  const instanceId = boundedString(value.instanceId, 128);
  const directories = ["inboxDirectory", "responsesDirectory", "receiptsDirectory"]
    .map((key) => boundedString(value[key]))
    .map((directory, index) => {
      if (!directory) return undefined;
      const resolved = path.resolve(directory);
      return isInside(root, resolved) ? resolved : undefined;
    });
  if (!instanceId || directories.some((directory) => !directory)) return undefined;
  return {
    protocolVersion: value.protocolVersion,
    runEpoch: value.runEpoch,
    commands: value.commands.filter((command) => /^[a-z-]{1,64}$/.test(command)),
    instanceId,
    inboxDirectory: directories[0],
    responsesDirectory: directories[1],
    receiptsDirectory: directories[2],
  };
}

export async function scanInstances(options = {}) {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? os.homedir();
  const env = options.env ?? process.env;
  const base = options.base ?? defaultDataBase(platform, home, env);
  const isRunning = options.isRunning ?? isProcessRunning;
  let entries;
  try {
    entries = await fs.readdir(base, { withFileTypes: true });
  } catch {
    return [];
  }
  const instances = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !IDENTIFIER_PATTERN.test(entry.name)) continue;
    const root = path.join(base, entry.name);
    const descriptor = await readInstanceDescriptor(root, entry.name).catch(() => undefined);
    if (!descriptor) continue;
    instances.push({
      instanceId: descriptor.instanceId,
      identifier: descriptor.identifier,
      appVersion: descriptor.appVersion,
      pid: descriptor.pid,
      protocolVersion: descriptor.protocolVersion,
      running: isRunning(descriptor.pid),
      root,
      execPath: descriptor.execPath,
      dropDirectory: descriptor.dropDirectory,
      jobsDirectory: descriptor.jobsDirectory,
      management: validateManagementCapability(descriptor.management, root),
      packageOperations: Array.isArray(descriptor.packageOperations)
        ? descriptor.packageOperations.filter((value) => ["install", "upgrade", "restore"].includes(value))
        : [],
    });
  }
  instances.sort((left, right) => left.identifier.localeCompare(right.identifier) || left.instanceId.localeCompare(right.instanceId));
  return instances;
}

async function readInstanceDescriptor(root, identifier) {
  const jobRoot = path.join(root, "install-jobs");
  const [descriptorBytes, storedId] = await Promise.all([
    fs.readFile(path.join(jobRoot, "instance.json")),
    fs.readFile(path.join(jobRoot, "instance-id"), "utf8"),
  ]);
  const value = JSON.parse(descriptorBytes.toString("utf8"));
  if (!value || typeof value !== "object") throw new Error("invalid-instance");
  if (value.schemaVersion !== INSTALL_SCHEMA_VERSION || value.protocolVersion !== INSTALL_PROTOCOL_VERSION) throw new Error("unsupported-protocol");
  if (value.identifier !== identifier) throw new Error("instance-identifier-mismatch");
  const instanceId = boundedString(value.instanceId, 128);
  if (!instanceId || instanceId !== storedId.trim()) throw new Error("instance-identity-mismatch");
  if (!Number.isSafeInteger(value.pid) || value.pid <= 0) throw new Error("invalid-instance");
  const dropDirectory = boundedString(value.dropDirectory);
  const jobsDirectory = boundedString(value.jobsDirectory);
  if (value.execPath !== undefined && !boundedString(value.execPath)) throw new Error("invalid-instance");
  if (!dropDirectory || !jobsDirectory) throw new Error("invalid-instance");
  if (!isInside(root, path.resolve(dropDirectory)) || !isInside(root, path.resolve(jobsDirectory))) throw new Error("invalid-instance");
  return { ...value, instanceId, dropDirectory, jobsDirectory };
}

export function newOperationId(now = Date.now()) {
  return `op-${now.toString(36)}-${crypto.randomBytes(6).toString("hex")}`;
}

/**
 * Stable per-operation suite identity. It must be a pure function of the
 * operation identity so a retry reuses the same planned suite instead of
 * tripping the native identity mismatch.
 */
export function plannedIdentity(operationId, { operationKind = "install", suiteId } = {}) {
  const digest = crypto.createHash("sha256").update(operationId).digest("hex");
  return {
    plannedSuiteId: operationKind === "upgrade" ? suiteId : `ext-${digest.slice(0, 16)}`,
    packageInstanceId: `${operationKind}-ext-${digest.slice(16, 28)}`,
  };
}

function hashFileBytes(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

async function hashFile(file) {
  return hashFileBytes(await fs.readFile(file));
}

/**
 * Mirrors the native directory digest: sorted names per directory, `d:<name>`
 * markers for directories, `f:<name>` plus the file digest for files, and a
 * deterministic depth-first walk. A mismatch here only causes a rejected
 * delivery, never a wrong install.
 */
export async function hashDirectory(root) {
  const hasher = crypto.createHash("sha256");
  let total = 0;
  let files = 0;
  const stack = [[root, 0]];
  while (stack.length > 0) {
    const [directory, depth] = stack.pop();
    if (depth > LIMITS.payloadDepth) throw new Error("unsafe-path");
    const names = (await fs.readdir(directory)).sort((left, right) => Buffer.compare(Buffer.from(left), Buffer.from(right)));
    for (const name of names) {
      const child = path.join(directory, name);
      const stats = await fs.lstat(child);
      if (stats.isSymbolicLink()) throw new Error("unsafe-path");
      if (stats.isDirectory()) {
        stack.push([child, depth + 1]);
        hasher.update(`d:${name}\0`);
      } else if (stats.isFile()) {
        files += 1;
        if (files > LIMITS.payloadFiles) throw new Error("payload-too-large");
        total += stats.size;
        if (total > LIMITS.payloadBytes) throw new Error("payload-too-large");
        hasher.update(`f:${name}\0`);
        hasher.update(await hashFile(child));
      } else {
        throw new Error("unsupported-file-type");
      }
    }
  }
  return { hash: hasher.digest("hex"), bytes: total };
}

async function hashSource(source) {
  const stats = await fs.lstat(source);
  if (stats.isSymbolicLink()) throw new Error("unsafe-path");
  if (stats.isDirectory()) return { sourceKind: "directory", ...(await hashDirectory(source)) };
  if (!stats.isFile()) throw new Error("unsupported-file-type");
  const extension = path.extname(source).slice(1).toLowerCase();
  if (extension !== "zpet" && extension !== "zip") throw new Error("invalid-extension");
  if (stats.size === 0) throw new Error("invalid-payload");
  if (stats.size > LIMITS.payloadBytes) throw new Error("payload-too-large");
  return { sourceKind: extension, hash: await hashFile(source), bytes: stats.size };
}

async function copyDirectory(source, target) {
  await fs.mkdir(target, { recursive: true });
  const stack = [[source, target, 0]];
  while (stack.length > 0) {
    const [from, to, depth] = stack.pop();
    if (depth > LIMITS.payloadDepth) throw new Error("unsafe-path");
    for (const name of await fs.readdir(from)) {
      const child = path.join(from, name);
      const stats = await fs.lstat(child);
      if (stats.isSymbolicLink()) throw new Error("unsafe-path");
      if (stats.isDirectory()) {
        const next = path.join(to, name);
        await fs.mkdir(next, { recursive: true });
        stack.push([child, next, depth + 1]);
      }
      else if (stats.isFile()) await fs.copyFile(child, path.join(to, name));
      else throw new Error("unsupported-file-type");
    }
  }
}

async function writeJsonAtomic(target, value) {
  const temporary = `${target}.tmp-${process.pid}`;
  await fs.writeFile(temporary, JSON.stringify(value));
  await fs.rename(temporary, target);
}

/**
 * Publishes one payload into `drop/<operationId>/` and writes the ready marker
 * last. An interrupted delivery therefore never queues an install, and the
 * native side re-hashes whatever really landed.
 */
export async function publishDrop({ instance, payloadPath, operationId, operationKind = "install", suiteId, expectedRevision, now = Date.now(), spawn = nodeSpawn } = {}) {
  if (!instance || !boundedString(instance.dropDirectory)) throw new Error("instance-unavailable");
  if (!OPERATION_ID_PATTERN.test(operationId ?? "")) throw new Error("invalid-operation-id");
  if (suiteId === BUILTIN_PET_SUITE_ID) throw new Error("suite-protected");
  const source = await hashSource(payloadPath);
  if (source.bytes === 0) throw new Error("invalid-payload");
  if (!new Set(["install", "upgrade"]).has(operationKind)
    || (operationKind === "upgrade" && (!boundedString(suiteId, 160) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0))
    || (operationKind === "install" && (suiteId !== undefined || expectedRevision !== undefined))) throw new Error("invalid-arguments");
  const { plannedSuiteId, packageInstanceId } = plannedIdentity(operationId, { operationKind, suiteId });
  const directory = path.join(instance.dropDirectory, operationId);
  const requestPath = path.join(directory, "request.json");
  const existingRequest = await fs.readFile(requestPath, "utf8").catch((error) => {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  });
  let existing;
  if (existingRequest !== undefined) {
    try {
      existing = JSON.parse(existingRequest);
    } catch {
      throw new Error("existing-request-invalid");
    }
    if (existing.operationId !== operationId
      || existing.plannedSuiteId !== plannedSuiteId
      || existing.packageInstanceId !== packageInstanceId
      || existing.payloadSha256 !== source.hash
      || existing.payloadBytes !== source.bytes
      || (existing.operationKind ?? "install") !== operationKind
      || existing.expectedRevision !== expectedRevision) {
      throw new Error("operation-identity-mismatch");
    }
  }
  const payloadName = source.sourceKind === "directory"
    ? "package"
    : `payload.${source.sourceKind}`;
  if (existingRequest !== undefined) {
    let existingPayload;
    try {
      existingPayload = await hashSource(path.join(directory, payloadName));
    } catch {
      throw new Error("existing-request-invalid");
    }
    if (existing.payload !== payloadName
      || existingPayload.sourceKind !== source.sourceKind
      || existingPayload.hash !== source.hash
      || existingPayload.bytes !== source.bytes) {
      throw new Error("operation-identity-mismatch");
    }
    const wake = await wakeInstance(instance, spawn);
    return {
      operationId,
      plannedSuiteId,
      packageInstanceId,
      sourceKind: source.sourceKind,
      payloadSha256: source.hash,
      payloadBytes: source.bytes,
      dropDirectory: directory,
      wake,
    };
  }
  const target = path.join(directory, payloadName);
  await fs.rm(directory, { recursive: true, force: true });
  await fs.mkdir(directory, { recursive: true });
  if (source.sourceKind === "directory") await copyDirectory(payloadPath, target);
  else await fs.copyFile(payloadPath, target);
  const copied = await hashSource(target);
  if (copied.hash !== source.hash || copied.bytes !== source.bytes || copied.sourceKind !== source.sourceKind) {
    await fs.rm(directory, { recursive: true, force: true });
    throw new Error("payload-changed-during-submit");
  }
  const request = {
    schemaVersion: INSTALL_SCHEMA_VERSION,
    operationId,
    plannedSuiteId,
    packageInstanceId,
    ...(operationKind !== "install" ? { operationKind, expectedRevision } : {}),
    payload: payloadName,
    payloadSha256: source.hash,
    payloadBytes: source.bytes,
    createdAt: now,
  };
  const bytes = Buffer.byteLength(JSON.stringify(request));
  if (bytes === 0 || bytes > LIMITS.requestBytes) throw new Error("invalid-request");
  await writeJsonAtomic(path.join(directory, "request.json"), request);
  const wake = await wakeInstance(instance, spawn);
  return {
    operationId,
    plannedSuiteId,
    packageInstanceId,
    sourceKind: source.sourceKind,
    payloadSha256: source.hash,
    payloadBytes: source.bytes,
    dropDirectory: directory,
    wake,
  };
}

async function wakeInstance(instance, spawn) {
  const execPath = boundedString(instance.execPath);
  if (!execPath || typeof spawn !== "function") return "unavailable";
  try {
    const child = spawn(execPath, [INSTALL_WAKE_FLAG], { detached: true, stdio: "ignore" });
    if (child && typeof child.unref === "function") child.unref();
    child?.on?.("error", () => {});
    return "requested";
  } catch {
    return "unavailable";
  }
}

export async function readJobRecord({ instance, operationId } = {}) {
  if (!instance || !boundedString(instance.jobsDirectory)) throw new Error("instance-unavailable");
  if (!OPERATION_ID_PATTERN.test(operationId ?? "")) throw new Error("invalid-operation-id");
  let bytes;
  try {
    bytes = await fs.readFile(path.join(instance.jobsDirectory, `${operationId}.json`));
  } catch {
    throw new Error("job-not-found");
  }
  const value = JSON.parse(bytes.toString("utf8"));
  if (!value || typeof value !== "object" || value.operationId !== operationId) throw new Error("job-not-found");
  // A job copied from another profile must never be reported as this instance's.
  if (value.instanceId !== instance.instanceId) throw new Error("instance-identity-mismatch");
  if (value.schemaVersion !== INSTALL_SCHEMA_VERSION) throw new Error("unsupported-protocol");
  return value;
}

export function summarizeJob(job) {
  return {
    operationId: job.operationId,
    requestId: job.requestId ?? null,
    instanceId: job.instanceId,
    status: job.status,
    attempt: job.attempt ?? 0,
    plannedSuiteId: job.plannedSuiteId ?? null,
    packageInstanceId: job.packageInstanceId ?? null,
    operationKind: job.operationKind ?? "install",
    expectedRevision: job.expectedRevision ?? null,
    sourceKind: job.sourceKind ?? null,
    payloadSha256: HEX64_PATTERN.test(job.payloadSha256 ?? "") ? job.payloadSha256 : null,
    payloadBytes: Number.isSafeInteger(job.payloadBytes) ? job.payloadBytes : null,
    suiteId: job.result?.suiteId ?? null,
    suiteName: job.result?.suiteName ?? null,
    assetCount: job.result?.assetCount ?? null,
    committedRevision: job.result?.committedRevision ?? null,
    errorCode: job.errorCode ?? null,
    createdAt: job.createdAt ?? null,
    updatedAt: job.updatedAt ?? null,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForJob({ instance, operationId, timeoutMs = 120_000, pollMs = 400, readJob = readJobRecord, pause = sleep } = {}) {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  for (;;) {
    const job = await readJob({ instance, operationId }).catch((error) => {
      if (error?.message === "job-not-found") return undefined;
      throw error;
    });
    if (job && TERMINAL_STATUSES.has(job.status)) return { job, timedOut: false };
    if (Date.now() >= deadline) return { job, timedOut: true };
    await pause(Math.min(pollMs, Math.max(0, deadline - Date.now())));
  }
}

function instanceReport(instance) {
  return {
    instanceId: instance.instanceId,
    identifier: instance.identifier,
    appVersion: instance.appVersion,
    pid: instance.pid,
    running: instance.running,
    packageOperations: instance.packageOperations ?? [],
  };
}

async function resolveInstance(options, platform, home, env, base, isRunning) {
  const instances = await scanInstances({ platform, home, env, base, isRunning });
  const running = instances.filter((instance) => instance.running);
  if (!options.instanceId) throw new Error("invalid-arguments");
  const match = running.find((instance) => instance.instanceId === options.instanceId);
  if (!match) throw new Error("instance-unavailable");
  return match;
}

export function formatReport(report) {
  if (!report.ok) return `Failed: ${report.code}`;
  if (report.command === "instances") {
    if (report.instances.length === 0) return "No running z-pet instance published an install endpoint.";
    return report.instances
      .map((instance) => `${instance.instanceId} | ${instance.identifier} | ${instance.appVersion} | pid ${instance.pid}${instance.running ? "" : " | not running"}`)
      .join("\n");
  }
  const lines = [
    `Operation: ${report.operationId}`,
    `Status: ${report.status}${report.timedOut ? " (wait timed out; the job is still owned by the app)" : ""}`,
  ];
  if (report.suiteId) lines.push(`Suite: ${report.suiteName ?? report.suiteId} (${report.suiteId}) | ${report.assetCount ?? 0} assets | revision ${report.committedRevision ?? "?"}`);
  if (report.errorCode) lines.push(`Failure: ${report.errorCode}`);
  lines.push(`Instance: ${report.instanceId}${report.requestId ? ` | Request: ${report.requestId}` : ""}`);
  return lines.join("\n");
}

/**
 * Runs one command. Returns the JSON report plus an exit code; a waited job
 * that is still pending is a successful report, not a failure.
 */
export async function runCommand(argv, deps = {}) {
  const platform = deps.platform ?? process.platform;
  const home = deps.home ?? os.homedir();
  const env = deps.env ?? process.env;
  let options;
  try {
    options = parseArgs(argv);
  } catch {
    return { ok: false, code: "invalid-arguments", exitCode: 1 };
  }
  if (options.help) return { ok: true, code: "help", exitCode: 0, help: USAGE };
  if (options.suiteId === BUILTIN_PET_SUITE_ID) return { ok: false, code: "suite-protected", exitCode: 1 };
  const base = options.base ?? deps.base ?? defaultDataBase(platform, home, env);
  if (options.command === "instances") {
    const instances = await scanInstances({ platform, home, env, base, isRunning: deps.isRunning });
    return {
      ok: true, code: "ok", exitCode: 0, command: "instances",
      instances: instances.map(instanceReport),
    };
  }
  let instance;
  try {
    instance = await resolveInstance(options, platform, home, env, base, deps.isRunning);
  } catch (error) {
    return { ok: false, code: error?.message === "invalid-arguments" ? "invalid-arguments" : "instance-unavailable", exitCode: 1 };
  }
  if (options.command === "status") {
    try {
      const job = await (deps.readJob ?? readJobRecord)({ instance, operationId: options.target });
      const summary = summarizeJob(job);
      return { ok: true, code: "ok", exitCode: 0, command: "status", instanceId: instance.instanceId, ...summary };
    } catch (error) {
      return { ok: false, code: error?.message === "job-not-found" ? "job-not-found" : "job-unreadable", exitCode: 1 };
    }
  }
  const operationId = options.operationId ?? newOperationId();
  const readJob = deps.readJob ?? readJobRecord;
  let existingJob;
  try {
    existingJob = await readJob({ instance, operationId });
  } catch (error) {
    if (error?.message !== "job-not-found") {
      return { ok: false, code: "job-unreadable", exitCode: 1 };
    }
  }
  if (existingJob) {
    let source;
    try {
      source = await hashSource(path.resolve(options.target));
    } catch (error) {
      return { ok: false, code: error?.message || "install-failed", exitCode: 1 };
    }
    const { plannedSuiteId, packageInstanceId } = plannedIdentity(operationId, {
      operationKind: options.suiteId ? "upgrade" : "install",
      suiteId: options.suiteId,
    });
    if (existingJob.sourceKind !== source.sourceKind
      || existingJob.payloadSha256 !== source.hash
      || existingJob.payloadBytes !== source.bytes
      || existingJob.plannedSuiteId !== plannedSuiteId
      || existingJob.packageInstanceId !== packageInstanceId
      || (existingJob.operationKind ?? "install") !== (options.suiteId ? "upgrade" : "install")
      || existingJob.expectedRevision !== options.expectedRevision) {
      return { ok: false, code: "operation-identity-mismatch", exitCode: 1 };
    }
  }
  let published;
  try {
    if (existingJob) {
      const { plannedSuiteId, packageInstanceId } = plannedIdentity(operationId, {
        operationKind: options.suiteId ? "upgrade" : "install",
        suiteId: options.suiteId,
      });
      published = {
        operationId,
        plannedSuiteId,
        packageInstanceId,
        sourceKind: existingJob.sourceKind,
        payloadSha256: existingJob.payloadSha256,
        payloadBytes: existingJob.payloadBytes,
        wake: TERMINAL_STATUSES.has(existingJob.status)
          ? "not-needed"
          : await wakeInstance(instance, deps.spawn ?? nodeSpawn),
      };
    } else {
      published = await publishDrop({
        instance, payloadPath: path.resolve(options.target), operationId, spawn: deps.spawn,
        ...(options.suiteId ? { operationKind: "upgrade", suiteId: options.suiteId, expectedRevision: options.expectedRevision } : {}),
      });
    }
  } catch (error) {
    return { ok: false, code: error?.message || "install-failed", exitCode: 1 };
  }
  const report = {
    ok: true, code: "ok", command: "install", instanceId: instance.instanceId,
    operationId: published.operationId, plannedSuiteId: published.plannedSuiteId,
    packageInstanceId: published.packageInstanceId, sourceKind: published.sourceKind,
    payloadSha256: published.payloadSha256, payloadBytes: published.payloadBytes,
    wake: published.wake, requestId: null, status: "pending", timedOut: false,
    suiteId: null, suiteName: null, assetCount: null, committedRevision: null, errorCode: null,
  };
  if (!options.wait) {
    if (!existingJob) return { ...report, exitCode: 0 };
    const summary = summarizeJob(existingJob);
    return {
      ...report,
      ...summary,
      ok: summary.status !== "failed",
      code: summary.status === "failed" ? "install-failed" : "ok",
      exitCode: summary.status === "failed" ? 1 : 0,
    };
  }
  let outcome;
  try {
    outcome = await waitForJob({
      instance, operationId, timeoutMs: options.timeoutSeconds * 1000,
      readJob, pollMs: deps.pollMs, pause: deps.pause,
    });
  } catch (error) {
    return { ...report, code: error?.message || "job-unreadable", ok: false, exitCode: 1 };
  }
  // No job record yet (still within the native wake/scan window): keep the
  // identity and report pending instead of inventing a failure.
  if (!outcome.job) return { ...report, timedOut: outcome.timedOut, exitCode: 0 };
  const summary = summarizeJob(outcome.job);
  if (summary.operationId !== operationId
    || summary.plannedSuiteId !== published.plannedSuiteId
    || summary.packageInstanceId !== published.packageInstanceId
    || (summary.status !== "failed" && (
      summary.sourceKind !== published.sourceKind
      || summary.payloadSha256 !== published.payloadSha256
      || summary.payloadBytes !== published.payloadBytes
    ))) {
    return { ok: false, code: "operation-identity-mismatch", exitCode: 1 };
  }
  return {
    ...report, ...summary, ok: summary.status !== "failed",
    code: summary.status === "failed" ? "install-failed" : "ok",
    timedOut: outcome.timedOut,
    exitCode: summary.status === "failed" ? 1 : 0,
  };
}

async function main() {
  const report = await runCommand(process.argv.slice(2));
  if (report.code === "help") {
    console.log(USAGE);
    return;
  }
  const json = process.argv.includes("--json");
  if (json) console.log(JSON.stringify(report, null, 2));
  else console.log(report.command ? formatReport(report) : `Failed: ${report.code}`);
  if (report.exitCode !== 0) process.exitCode = report.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error?.message || "install-failed");
    process.exitCode = 1;
  });
}
