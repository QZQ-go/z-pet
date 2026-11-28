#!/usr/bin/env node
// macOS debug WebView acceptance of the explicitly selected bundled Pi backend.
// An isolated identifier + HOME and a loopback fixture keep user data untouched.
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { arch, homedir, platform, release, tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";
import { readChatDiagnostics } from "./read-chat-diagnostics.mjs";
import { classifyPiResponsesRequest, PI_RESPONSES_FIXTURE_CHAT_OUTPUT_TOKENS, PI_RESPONSES_FIXTURE_MODEL, PI_RESPONSES_FIXTURE_TOKEN, startPiResponsesWebviewFixture } from "./pi-responses-webview-fixture.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RESULT_PREFIX = "ZPET_E2E_RESULT:";
const RUN_TIMEOUT_MS = 240_000;
const BUILD_TIMEOUT_MS = 15 * 60_000;
const LOG_LIMIT_BYTES = 16 * 1024 * 1024;
export const PI_RESPONSES_WEBVIEW_ACTIONS = ["pi-responses-save", "pi-responses-run", "pi-responses-reopen"];
const SCENARIOS = ["probe", "chat", "title", "cancel", "failure"];
const CONTENT_OMISSION_WARNING = "Capture contains explicit omission or truncation markers; detailed content is incomplete.";
const activeChildren = new Set();
// Windows WebView2 runs a full Chromium profile inside the isolated HOME
// (WEBVIEW2_USER_DATA_FOLDER). Its engine caches compile the page script —
// including values typed into the settings form — and keep process locks after
// exit. Those are browser runtime artifacts rather than application storage, so
// they are reported as platform artifacts instead of being counted as business
// data. Everything else under the isolated HOME stays fully scanned.
const WINDOWS_PLATFORM_ARTIFACT_PREFIXES = ["webview2", "AppData/Local/Microsoft"];

function check(id, ok, expected, actual) { return { id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) }; }
function redact(text) { return String(text).replaceAll(PI_RESPONSES_FIXTURE_TOKEN, "[fixture-token-redacted]"); }
function sha256(file) { return createHash("sha256").update(readFileSync(file)).digest("hex"); }
function log(message) { console.log(`[pi-responses-webview-e2e] ${message}`); }

export function createPiResponsesWebviewOverlay(capabilitiesDirectory, identifier) {
  const overlay = createE2eCapabilityOverlay({ capabilitiesDirectory, identifier, aiStoreMain: true });
  overlay.app.security.capabilities.push({
    identifier: "pi-responses-webview-e2e", local: true, windows: ["main", "pet-chat"],
    permissions: ["core:path:allow-resolve-directory", "core:window:allow-set-min-size", "core:window:allow-set-max-size"],
  });
  return overlay;
}

export function parsePiResponsesResult(stdout, action, resultFile) {
  const stdoutFrames = [];
  let malformed = 0;
  for (const line of stdout.split(/\r?\n/)) {
    const index = line.indexOf(RESULT_PREFIX);
    if (index < 0) continue;
    try { stdoutFrames.push(JSON.parse(line.slice(index + RESULT_PREFIX.length).trim())); } catch { malformed++; }
  }
  let fileFrame;
  if (resultFile && existsSync(resultFile)) {
    try { fileFrame = JSON.parse(readFileSync(resultFile, "utf8")); } catch { malformed++; }
  }
  // The app reports on two carriers on purpose: stdout always, plus a
  // low-sensitivity result file for Windows, where stdout was assumed
  // unreliable. Both carriers are observed on Windows, so the same payload
  // arriving twice is one result; duplicate stdout frames or a stdout/file
  // conflict still fail.
  const carriers = stdoutFrames.length + (fileFrame === undefined ? 0 : 1);
  const carriersAgree = stdoutFrames.length === 0 || fileFrame === undefined
    || JSON.stringify(stdoutFrames[0]) === JSON.stringify(fileFrame);
  const exactlyOne = malformed === 0 && stdoutFrames.length <= 1 && carriersAgree && carriers > 0;
  const result = exactlyOne ? (stdoutFrames[0] ?? fileFrame) : undefined;
  const validChecks = Array.isArray(result?.checks) && result.checks.length > 0
    && result.checks.every((entry) => entry && typeof entry.id === "string" && typeof entry.ok === "boolean");
  const checks = [
    check("result:one-valid-frame", exactlyOne, 1, exactlyOne ? 1 : carriers),
    check("result:matching-operation", result?.operation === action, action, result?.operation ?? null),
    check("result:reported-ok", result?.ok === true, true, result?.ok ?? null),
    check("result:checks-complete", validChecks && result.checks.every((entry) => entry.ok), true, validChecks ? result.checks.filter((entry) => !entry.ok).map((entry) => entry.id) : null),
  ];
  return { result: result ?? null, checks };
}

export function createPiResponsesObservationChecks(action, observations) {
  if (action !== "pi-responses-run") return [check("fixture:no-generated-requests", observations.length === 0, 0, observations.length)];
  const checks = [
    check("fixture:exact-request-count", observations.length === 5, 5, observations.length),
    check("fixture:responses-route-only", observations.length > 0 && observations.every((entry) => entry.method === "POST" && entry.path === "/v1/responses" && entry.queryPresent === false), true),
  ];
  const cancellation = observations.find((entry) => entry.scenario === "cancel");
  const failure = observations.find((entry) => entry.scenario === "failure");
  checks.push(check("fixture:cancel-released-before-next-request", Number.isSafeInteger(cancellation?.abortOrder)
    && Number.isSafeInteger(failure?.requestStartOrder) && cancellation.abortOrder < failure.requestStartOrder
    && Number.isFinite(cancellation?.abortedAtMs) && Number.isFinite(failure?.requestStartedAtMs) && cancellation.abortedAtMs <= failure.requestStartedAtMs, true));
  for (const scenario of SCENARIOS) {
    const entries = observations.filter((entry) => entry.scenario === scenario);
    checks.push(check(`fixture:${scenario}-exactly-once`, entries.length === 1, 1, entries.length));
    const entry = entries[0];
    if (!entry) continue;
    const expectedTermination = scenario === "cancel" ? "client-aborted" : scenario === "failure" ? "http-error" : "completed";
    const expectedOutputTokens = scenario === "probe" ? 16 : PI_RESPONSES_FIXTURE_CHAT_OUTPUT_TOKENS;
    checks.push(
      check(`fixture:${scenario}-wire-contract`, entry.modelId === PI_RESPONSES_FIXTURE_MODEL && entry.authorization === "present" && entry.authorizationValid === true
        && entry.stream === true && entry.store === false && entry.maxOutputTokens === expectedOutputTokens, true),
      check(`fixture:${scenario}-status`, entry.status === (scenario === "failure" ? 503 : 200), scenario === "failure" ? 503 : 200, entry.status),
      check(`fixture:${scenario}-termination`, entry.termination === expectedTermination && entry.aborted === (scenario === "cancel"), expectedTermination, entry.termination),
    );
    if (["probe", "title"].includes(scenario)) checks.push(check(`fixture:${scenario}-no-tools`, entry.toolCount === 0, 0, entry.toolCount));
    if (scenario === "probe") checks.push(check("fixture:probe-fixed-budget-input", entry.maxOutputTokens === 16 && entry.minimalProbeInput === true && entry.inputCount === 1, true));
  }
  return checks;
}

function diagnosticOmissionFacts(request) {
  const allowedReasons = new Set(["depth-limit", "image-content", "string-byte-limit"]);
  const reasons = new Set();
  let structuralOmission = false;
  const inspect = (value, depth) => {
    if (typeof value === "string") {
      if (/\[(?:truncated|(?:[a-z]+ )?omitted)\]/.test(value)) {
        reasons.add("bounded-content-marker");
        if (depth < 2) structuralOmission = true;
      }
      return;
    }
    if (!value || typeof value !== "object") return;
    if (value.omitted) {
      if (depth > 0 && allowedReasons.has(value.reason)) reasons.add(value.reason);
      else { structuralOmission = true; reasons.add("structural-omission"); }
    }
    if (value.truncated === true || value._truncated === true) { structuralOmission = true; reasons.add("structural-truncation"); }
    if (value.stage === "diagnostic.truncated") { structuralOmission = true; reasons.add("worker-capture-limit"); }
    for (const item of Object.values(value)) inspect(item, depth + 1);
  };
  for (const event of request.events ?? []) {
    if (event.stage === "capture-limit") { structuralOmission = true; reasons.add("request-capture-limit"); }
    inspect(event.data, 0);
  }
  if (request.coverage.warnings.includes(CONTENT_OMISSION_WARNING) && reasons.size === 0) structuralOmission = true;
  return { structuralOmission, reasons: [...reasons].sort() };
}

export function projectPiResponsesDiagnostics(report) {
  // The developer journal deliberately bounds deeply nested tool schemas. That
  // content warning is retained separately; it must not disguise missing files,
  // malformed frames, sequence gaps or an absent terminal as complete evidence.
  const structuralCoverageComplete = report.coverage.filesRead === report.coverage.filesDiscovered
    && report.coverage.warnings.every((warning) => warning.startsWith("Incomplete evidence: "))
    && report.requests.every((request) => request.coverage.warnings.every((warning) => warning === CONTENT_OMISSION_WARNING)
      && !diagnosticOmissionFacts(request).structuralOmission);
  return {
    coverage: { complete: report.coverage.complete, structuralComplete: structuralCoverageComplete, filesDiscovered: report.coverage.filesDiscovered, filesRead: report.coverage.filesRead, warningCount: report.coverage.warnings.length },
    requests: report.requests.map((request) => {
      const providerRequests = (request.events ?? []).filter((event) => event.stage === "worker-diagnostic" && event.data?.stage === "provider.request");
      const terminalEvents = (request.events ?? []).filter((event) => event.stage === "request-end");
      const omissions = diagnosticOmissionFacts(request);
      const requestFacts = providerRequests.map((event) => {
        const detail = event.data.detail;
        return { scenario: classifyPiResponsesRequest(detail?.body), operation: detail?.endpoint?.operation ?? null, modelId: detail?.body?.model ?? null,
          stream: detail?.body?.stream ?? null, store: detail?.body?.store ?? null, maxOutputTokens: detail?.body?.max_output_tokens ?? null };
      });
      return { requestId: request.requestId, sessionId: request.sessionId, backend: request.backend, outcome: request.outcome,
        providerId: request.providerId, modelId: request.modelId, coverageComplete: request.coverage.complete,
        coverageWarnings: request.coverage.warnings.map((warning) => warning === CONTENT_OMISSION_WARNING ? "bounded-content-omitted" : "incomplete-structural-evidence"),
        contentOmissionReasons: omissions.reasons, structuralOmission: omissions.structuralOmission,
        stageNames: request.stages, terminalCount: terminalEvents.length, providerRequests: requestFacts,
        workerStages: [...new Set((request.events ?? []).filter((event) => event.stage === "worker-diagnostic").map((event) => event.data?.stage).filter((stage) => typeof stage === "string"))],
        ...(request.statusCode ? { statusCode: request.statusCode } : {}),
      };
    }),
  };
}

export function createPiResponsesDiagnosticChecks(diagnostics) {
  const networkRequests = diagnostics.requests.flatMap((request) => request.providerRequests.map((wire) => ({ ...wire, request })));
  const checks = [
    check("diagnostics:complete-request-lifecycle", diagnostics.coverage.structuralComplete, true),
    check("diagnostics:pi-only", diagnostics.requests.length > 0 && diagnostics.requests.every((request) => request.backend === "pi"), true),
    check("diagnostics:five-outbound-requests", networkRequests.length === 5, 5, networkRequests.length),
  ];
  for (const scenario of SCENARIOS) {
    const matching = networkRequests.filter((entry) => entry.scenario === scenario);
    const expectedOutcome = scenario === "cancel" ? "cancelled" : scenario === "failure" ? "failed" : "completed";
    checks.push(check(`diagnostics:${scenario}-single-pi-terminal`, matching.length === 1 && matching[0].request.backend === "pi"
      && matching[0].request.terminalCount === 1 && matching[0].request.outcome === expectedOutcome && matching[0].operation === "responses", expectedOutcome, matching[0]?.request.outcome ?? null));
  }
  return checks;
}

export function scanPiResponsesSecrets(root, excludedFile, platformArtifactPrefixes = [], secretValues = [PI_RESPONSES_FIXTURE_TOKEN]) {
  let scannedFiles = 0;
  let scannedBytes = 0;
  const leakedPaths = [];
  const unreadablePaths = [];
  const platformArtifacts = [];
  function walk(directory, depth) {
    if (depth > 20) { unreadablePaths.push(relative(root, directory)); return; }
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (path === excludedFile) continue;
      const relativePath = relative(root, path).split("\\").join("/");
      if (platformArtifactPrefixes.some((prefix) => relativePath === prefix || relativePath.startsWith(`${prefix}/`))) {
        platformArtifacts.push(relativePath);
        continue;
      }
      if (entry.isDirectory()) walk(path, depth + 1);
      else if (entry.isFile()) {
        try {
          const size = statSync(path).size;
          if (scannedFiles >= 10_000 || size > 32 * 1024 * 1024 || scannedBytes + size > 256 * 1024 * 1024) throw new Error("scan limit");
          const bytes = readFileSync(path); scannedFiles++; scannedBytes += bytes.length;
          if (secretValues.some((secret) => bytes.includes(Buffer.from(secret)))) leakedPaths.push(relative(root, path));
        } catch { unreadablePaths.push(relative(root, path)); }
      } else if (entry.isSymbolicLink()) unreadablePaths.push(relative(root, path));
    }
  }
  try { walk(root, 0); } catch { unreadablePaths.push("[directory-read-failed]"); }
  return { scannedFiles, scannedBytes, leakedPaths, unreadablePaths, platformArtifacts, complete: unreadablePaths.length === 0 };
}

function mergeSecretScans(scans) {
  return {
    scannedFiles: scans.reduce((total, scan) => total + scan.scannedFiles, 0),
    scannedBytes: scans.reduce((total, scan) => total + scan.scannedBytes, 0),
    leakedPaths: scans.flatMap((scan) => scan.leakedPaths),
    unreadablePaths: scans.flatMap((scan) => scan.unreadablePaths),
    platformArtifacts: scans.flatMap((scan) => scan.platformArtifacts ?? []),
    complete: scans.every((scan) => scan.complete),
  };
}

function runProcess(command, args, { env, timeoutMs }) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, { cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    activeChildren.add(child);
    let stdout = "", stderr = "", bytes = 0, overflow = false, timedOut = false, spawnError = false;
    const stdoutDecoder = new StringDecoder("utf8"), stderrDecoder = new StringDecoder("utf8");
    const kill = (signal) => {
      if (platform() === "win32" && child.pid) {
        try { execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch {}
        return;
      }
      try { process.kill(-child.pid, signal); } catch { child.kill(signal); }
    };
    const timer = setTimeout(() => { timedOut = true; kill("SIGTERM"); setTimeout(() => kill("SIGKILL"), 2000).unref(); }, timeoutMs);
    const capture = (target, chunk) => {
      bytes += chunk.length; if (bytes > LOG_LIMIT_BYTES) { overflow = true; return; }
      if (target === "stdout") stdout += stdoutDecoder.write(chunk); else stderr += stderrDecoder.write(chunk);
    };
    child.stdout.on("data", (chunk) => capture("stdout", chunk)); child.stderr.on("data", (chunk) => capture("stderr", chunk));
    child.on("error", () => { spawnError = true; });
    child.on("close", (exitCode, signal) => { clearTimeout(timer); activeChildren.delete(child); stdout += stdoutDecoder.end(); stderr += stderrDecoder.end(); resolveRun({ stdout, stderr, exitCode, signal, timedOut, overflow, spawnError }); });
  });
}

function buildEnvironment(home, fixtureOrigin, action, resultFile) {
  const env = { ...process.env, HOME: home, ZPET_AI_BACKEND: "pi", ZPET_PI_NODE: "",
    ZPET_AI_PERSISTENCE_E2E: "1", ZPET_AI_PERSISTENCE_E2E_ACTION: action, ZPET_AI_E2E_FIXTURE_BASE: fixtureOrigin,
    ZPET_E2E_EXIT: "1", ZPET_E2E_RESULT_FILE: resultFile, ZPET_CHAT_DIAGNOSTICS: "detailed", ZPET_PI_PET_FEEDBACK: "", ZPET_PI_FILE_TOOLS: "",
    VITE_ZPET_NATIVE_SURFACE_SPIKE: "", VITE_ZPET_DCOMP_PERSIST: "", VITE_ZPET_DCOMP_FLIP_SMOKE: "",
    ZPET_DCOMP_SOLID_SMOKE: "", ZPET_DCOMP_FLIP_SMOKE: "", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
  for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"]) delete env[name];
  if (platform() === "win32") {
    env.USERPROFILE = home;
    env.APPDATA = join(home, "AppData", "Roaming");
    env.LOCALAPPDATA = join(home, "AppData", "Local");
    env.WEBVIEW2_USER_DATA_FOLDER = join(home, "webview2");
  }
  return env;
}

export async function main() {
  if (!((platform() === "darwin" && arch() === "arm64") || (platform() === "win32" && arch() === "x64"))) {
    throw new Error("Pi Responses WebView acceptance requires macOS Apple Silicon or Windows x64");
  }
  const stamp = Date.now().toString();
  const identifier = `com.qzq.zpet.pi-responses-${stamp}`;
  // The private memory store rejects symlinks in ancestors, including macOS /var.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "zpet-pi-responses-webview-")));
  const home = join(root, "home"); mkdirSync(home);
  const config = join(root, "tauri.e2e.json");
  const reportDir = join(REPO_ROOT, "local", "e2e", "pi-responses-webview", stamp); mkdirSync(reportDir, { recursive: true });
  // The app process receives an isolated LOCALAPPDATA on Windows (see
  // buildEnvironment), so read the same isolated location rather than the
  // runner's own environment, which still points at the real user profile.
  // Chat history and diagnostics live in Local App Data, while AI settings use
  // Roaming App Data on Windows; macOS uses one Application Support directory.
  const appData = platform() === "win32"
    ? join(home, "AppData", "Local", identifier)
    : join(home, "Library", "Application Support", identifier);
  const roamingData = platform() === "win32"
    ? join(home, "AppData", "Roaming", identifier)
    : appData;
  const originalConfigHash = sha256(join(REPO_ROOT, "src-tauri", "tauri.conf.json"));
  const targetDir = process.env.CARGO_TARGET_DIR ? resolve(REPO_ROOT, process.env.CARGO_TARGET_DIR) : join(REPO_ROOT, "src-tauri", "target");
  const binary = join(targetDir, "debug", platform() === "win32" ? "z-pet.exe" : "z-pet");
  const report = { schema: "zpet-pi-responses-webview-e2e/1", meta: { generatedAt: new Date().toISOString(), identifier, platform: platform(), arch: arch(), release: release(), node: process.version, renderer: "WebView", backend: "pi", fixture: "loopback-only" }, outcome: "fail", actions: [], checks: [], fixtureObservations: [], coverage: { notCovered: ["Real provider accounts or paid requests", "Linux, DComp, installers or release default switching (NSIS installation is covered separately)"] } };
  try { report.meta.commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim(); report.meta.workingTreeDirty = Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: REPO_ROOT, encoding: "utf8" }).trim()); } catch { report.meta.commit = "unavailable"; }
  let fixture;
  let interrupted = false;
  const interrupt = () => {
    interrupted = true;
    for (const child of activeChildren) {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  };
  process.on("SIGINT", interrupt); process.on("SIGTERM", interrupt);
  try {
    if (platform() === "win32") {
      for (const directory of [join(home, "AppData", "Local"), join(home, "AppData", "Roaming"), join(home, "webview2")]) {
        mkdirSync(directory, { recursive: true });
      }
    }
    writeFileSync(config, JSON.stringify(createPiResponsesWebviewOverlay(join(REPO_ROOT, "src-tauri", "capabilities"), identifier)));
    const cargoBin = join(homedir(), ".cargo", "bin");
    const env = { ...process.env, PATH: [dirname(process.execPath), cargoBin, process.env.PATH].filter(Boolean).join(delimiter), VITE_ZPET_NATIVE_SURFACE_SPIKE: "", VITE_ZPET_DCOMP_PERSIST: "", VITE_ZPET_DCOMP_FLIP_SMOKE: "" };
    log(`report: ${reportDir}`); log("building isolated debug WebView binary");
    const build = await runProcess(process.execPath, [join(REPO_ROOT, "node_modules", "@tauri-apps", "cli", "tauri.js"), "build", "--debug", "--no-bundle", "--config", config], { env, timeoutMs: BUILD_TIMEOUT_MS });
    writeFileSync(join(reportDir, "build.stdout.log"), redact(build.stdout)); writeFileSync(join(reportDir, "build.stderr.log"), redact(build.stderr));
    report.checks.push(check("build:isolated-debug-success", build.exitCode === 0 && !build.timedOut && !build.overflow && !build.spawnError, 0, build.exitCode));
    if (!report.checks.at(-1).ok) throw new Error("isolated-build-failed");
    report.meta.binarySha256 = sha256(binary); report.meta.packageLockSha256 = sha256(join(REPO_ROOT, "package-lock.json"));
    report.meta.piArtifactSha256 = Object.fromEntries(["worker.mjs", "probe-worker.mjs", "auth-status-worker.mjs", "runtime-manifest.json"].flatMap((name) => {
      const file = join(REPO_ROOT, "src-tauri", "resources", "pi", name);
      return existsSync(file) ? [[name, sha256(file)]] : [];
    }));
    fixture = await startPiResponsesWebviewFixture();
    for (const action of PI_RESPONSES_WEBVIEW_ACTIONS) {
      if (interrupted) throw new Error("runner-interrupted");
      const before = fixture.getObservations().length;
      log(`running ${action}`);
      const resultFile = join(reportDir, `${action}.result.json`);
      const run = await runProcess(binary, [], { env: buildEnvironment(home, fixture.origin, action, resultFile), timeoutMs: RUN_TIMEOUT_MS });
      const parsed = parsePiResponsesResult(run.stdout, action, resultFile);
      const actionChecks = [
        check("process:clean-exit", run.exitCode === 0 && !run.timedOut && !run.spawnError, 0, run.exitCode),
        check("process:complete-logs", !run.overflow, false, run.overflow),
        check("secret:absent-from-app-output", !run.stdout.includes(PI_RESPONSES_FIXTURE_TOKEN) && !run.stderr.includes(PI_RESPONSES_FIXTURE_TOKEN), true),
        ...parsed.checks, ...createPiResponsesObservationChecks(action, fixture.getObservations().slice(before)),
      ];
      writeFileSync(join(reportDir, `${action}.stdout.log`), redact(run.stdout)); writeFileSync(join(reportDir, `${action}.stderr.log`), redact(run.stderr));
      report.actions.push({ action, result: JSON.parse(redact(JSON.stringify(parsed.result))), checks: actionChecks });
      log(`${action}: ${actionChecks.every((entry) => entry.ok) ? "pass" : "fail"}`);
      if (actionChecks.some((entry) => !entry.ok)) break;
    }
    report.fixtureObservations = fixture.getObservations();
    report.checks.push(check("fixture:no-observation-overflow", fixture.getDroppedObservationCount() === 0, 0, fixture.getDroppedObservationCount()));
    const detailed = await readChatDiagnostics({ dir: join(appData, "diagnostics", "chat"), details: true });
    report.diagnostics = projectPiResponsesDiagnostics(detailed);
    report.checks.push(...createPiResponsesDiagnosticChecks(report.diagnostics));
    const platformArtifactPrefixes = platform() === "win32" ? WINDOWS_PLATFORM_ARTIFACT_PREFIXES : [];
    report.secretScan = mergeSecretScans([
      scanPiResponsesSecrets(home, join(home, ".zpet", "credentials.json"), platformArtifactPrefixes),
      scanPiResponsesSecrets(appData, undefined, platformArtifactPrefixes),
    ]);
    report.checks.push(check("secret:isolated-data-fully-scanned", report.secretScan.complete, true), check("secret:absent-outside-credential-store", report.secretScan.leakedPaths.length === 0, 0, report.secretScan.leakedPaths.length));
    report.checks.push(// 非默认 identifier 的实例由壳层隔离到 application support 下的 profile（ZP-2026-0181）。
    check("storage:isolated-settings-persisted", existsSync(join(roamingData, "profile", "data", "settings", "ai-settings.json")), true), check("storage:isolated-credentials-persisted", existsSync(join(home, ".zpet", "credentials.json")), true));
  } catch (error) {
    report.error = redact(error instanceof Error ? error.message : "runner-failed").slice(0, 1000);
    report.checks.push(check("runner:no-exception", false));
  } finally {
    if (fixture) { report.fixtureObservations = fixture.getObservations(); await fixture.close(); }
    report.checks.push(check("configuration:production-file-unchanged", sha256(join(REPO_ROOT, "src-tauri", "tauri.conf.json")) === originalConfigHash, true));
    report.checks.push(check("actions:all-three-completed", report.actions.length === PI_RESPONSES_WEBVIEW_ACTIONS.length, 3, report.actions.length));
    report.checks.push(check("secret:absent-from-report", !JSON.stringify(report).includes(PI_RESPONSES_FIXTURE_TOKEN), true));
    report.outcome = report.checks.every((entry) => entry.ok) && report.actions.every((action) => action.checks.every((entry) => entry.ok)) ? "pass" : "fail";
    writeFileSync(join(reportDir, "report.json"), `${redact(JSON.stringify(report, null, 2))}\n`);
    const reportScan = scanPiResponsesSecrets(reportDir);
    report.reportSecretScan = reportScan;
    report.checks.push(check("secret:report-and-logs-fully-scanned", reportScan.complete, true), check("secret:absent-from-report-and-logs", reportScan.leakedPaths.length === 0, 0, reportScan.leakedPaths.length));
    if (report.checks.some((entry) => !entry.ok)) report.outcome = "fail";
    writeFileSync(join(reportDir, "report.json"), `${redact(JSON.stringify(report, null, 2))}\n`);
    if (process.env.ZPET_E2E_KEEP_ISOLATED === "1") log(`isolated data kept at ${root}`);
    else {
      try {
        rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      } catch {
        // WebView2 keeps the isolated profile locked for a moment after the app
        // exits; a leftover temp directory must not turn a passed run into a failure.
        log(`isolated data could not be removed yet: ${root}`);
      }
    }
    process.removeListener("SIGINT", interrupt); process.removeListener("SIGTERM", interrupt);
    log(`${report.outcome.toUpperCase()}: ${join(reportDir, "report.json")}`);
  }
  if (report.outcome !== "pass") process.exitCode = 1;
  return { report, reportDir };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`[pi-responses-webview-e2e] ${redact(error.message)}`); process.exitCode = 1; });
}
