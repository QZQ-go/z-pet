#!/usr/bin/env node

// ZP-2026-0023.1: macOS native paste/readback/send smoke.
// The only text injection path in this runner is the compiled AX helper.

import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { platform, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";
import { startAiLoopbackProviderFixture, hashSyntheticUserText } from "./ai-loopback-provider-fixture.mjs";
import {
  acquireDesktopInputLock,
  createMacOSAccessibilityDriver,
  createSanitizedInputFacts,
  ensureMacOSNativeHelper,
  getMacOSInputPermissions,
  DesktopInputError,
} from "./desktop-input-driver.mjs";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "..");
const RESULT_PREFIX = "ZPET_E2E_RESULT:";
const CASES = [
  ["ascii", "ASCII-check-123"],
  ["zh", "中文输入测试：春风得意"],
  ["mixed", "中文 mixed OpenCode Go 2+2"],
  ["punctuation", "你好，世界！这是中文标点。"],
  ["emoji", "emoji 😀 🐱‍👤 𠮷"],
];

function usage() {
  console.log("Usage: npm run ops:desktop-input-e2e [-- --help|--dry-run|--check-permissions|--request-permissions|--repeat N|--timeout MS]");
  console.log("Requires macOS Accessibility permission for the stable helper identity.");
}

function args(argv) {
  const value = (name, fallback) => {
    const index = argv.indexOf(name);
    return index >= 0 ? Number(argv[index + 1]) : fallback;
  };
  return { help: argv.includes("--help"), dryRun: argv.includes("--dry-run"), checkPermissions: argv.includes("--check-permissions"), requestPermissions: argv.includes("--request-permissions"), repeat: Math.max(1, value("--repeat", 1)), timeout: Math.max(5_000, value("--timeout", 30_000)) };
}

function hashFile(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function sourceFacts() {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: ROOT, encoding: "utf8" }).trim().length > 0;
  return { commit, dirty };
}

function run(command, commandArgs, options = {}) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, commandArgs, { cwd: ROOT, env: { ...process.env, ...options.env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => { try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); } rejectRun(new Error(`Timed out: ${command} ${commandArgs.join(" ")}`)); }, options.timeoutMs ?? 900_000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => { clearTimeout(timer); rejectRun(error); });
    child.on("close", (code) => { clearTimeout(timer); code === 0 || options.acceptAnyExit ? resolveRun({ child, code, stdout, stderr }) : rejectRun(new Error(`Command failed (${code}): ${stderr.slice(-3000)}`)); });
  });
}

function stop(child) {
  if (!child) return;
  try { process.kill(-child.pid, "SIGTERM"); } catch { try { child.kill("SIGTERM"); } catch {} }
}

function readLatestPersistedUserMessage(databasePath) {
  if (!existsSync(databasePath)) return null;
  try {
    const output = execFileSync("sqlite3", ["-readonly", "-json", databasePath,
      "SELECT id, session_id, content FROM chat_messages WHERE role = 'user' ORDER BY created_at DESC, rowid DESC LIMIT 1;"],
      { encoding: "utf8", timeout: 3000, maxBuffer: 64 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    const rows = JSON.parse(output || "[]");
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

async function waitForPersistedUserMessage(databasePath, expectedHash, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let latest = null;
  while (Date.now() < deadline) {
    latest = readLatestPersistedUserMessage(databasePath);
    if (latest && hashSyntheticUserText(latest.content) === expectedHash) return latest;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  return latest;
}

async function waitForFixtureUserRequest(fixture, beforeRequestCount, expectedHash, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let observations = [];
  while (Date.now() < deadline) {
    observations = fixture.observations().filter((entry) => entry.method === "POST" && entry.path.endsWith("/chat/completions"));
    const newRequests = observations.slice(beforeRequestCount);
    if (newRequests.some((entry) => entry.userTextSha256 === expectedHash)) return observations;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  return observations;
}

async function launchApp({ binary, env, timeout }) {
  const child = spawn(binary, [], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const ready = new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error("desktop-input preparation timed out")), timeout);
    child.stdout.on("data", (chunk) => {
      for (const line of String(chunk).split("\n")) {
        const at = line.indexOf(RESULT_PREFIX);
        if (at < 0) continue;
        try {
          const result = JSON.parse(line.slice(at + RESULT_PREFIX.length).trim());
          if (result.operation === "desktop-input") { clearTimeout(timer); resolveReady(result); }
        } catch {}
      }
    });
    child.once("exit", (code) => { clearTimeout(timer); rejectReady(new Error(`desktop-input app exited before ready (${code}): ${stderr.slice(-1000)}`)); });
  });
  return { child, stdout: () => stdout, stderr: () => stderr, ready };
}

async function build(configPath, targetDir) {
  await run("npx", ["tauri", "build", "--debug", "--no-bundle", "--config", configPath], {
    env: { CARGO_TARGET_DIR: targetDir },
    timeoutMs: 15 * 60_000,
  });
  const binary = join(targetDir, "debug", "z-pet");
  if (!existsSync(binary)) throw new Error("debug binary missing after build");
  return binary;
}

async function main() {
  const options = args(process.argv.slice(2));
  if (options.help) { usage(); return; }
  if (platform() !== "darwin") throw new DesktopInputError("unsupported-platform", "desktop-input-e2e currently targets macOS.");
  if (options.checkPermissions || options.requestPermissions) {
    const permissions = await getMacOSInputPermissions({ request: options.requestPermissions });
    console.log(JSON.stringify(permissions, null, 2));
    if (!permissions.trusted || !permissions.eventPost) process.exitCode = 1;
    return;
  }
  if (!existsSync(join(ROOT, "src-tauri", "capabilities"))) throw new Error("capabilities directory missing");
  const lock = await acquireDesktopInputLock({ waitMs: 0 });
  const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`;
  const reportDir = join(ROOT, "local", "e2e", "desktop-input", runId);
  const tempRoot = mkdtempSync(join(tmpdir(), "zpet-desktop-input-"));
  const fixture = startAiLoopbackProviderFixture({ captureSyntheticUser: true });
  const identifier = `com.qzq.zpet.desktop-input-${process.pid}`;
  let app;
  const report = { schema: "zpet-desktop-input-e2e/1", runId, identifier, inputMethod: "paste", cases: [], cleanup: {}, outcome: "failed" };
  const cleanup = () => { stop(app?.child); void fixture.close(); rmSync(tempRoot, { recursive: true, force: true }); lock.release(); };
  process.once("exit", cleanup);
  process.once("SIGINT", () => { cleanup(); process.exit(130); });
  process.once("SIGTERM", () => { cleanup(); process.exit(143); });
  try {
    const fixtureAddress = await fixture.address();
    const fixtureBase = `http://${fixtureAddress.host}:${fixtureAddress.port}`;
    const configPath = join(tempRoot, "tauri.desktop-input.json");
    writeFileSync(configPath, JSON.stringify(createE2eCapabilityOverlay({
      capabilitiesDirectory: join(ROOT, "src-tauri", "capabilities"), identifier, aiStoreMain: true,
    }), null, 2));
    if (options.dryRun) {
      console.log(JSON.stringify({ runId, identifier, cases: CASES.map(([id]) => id), fixture: "loopback", helper: "macos-native-input-helper.swift" }, null, 2));
      report.outcome = "dry-run";
    } else {
      const helper = ensureMacOSNativeHelper();
      const targetDir = join(tempRoot, "target");
      report.source = sourceFacts();
      const binary = await build(configPath, targetDir);
      report.binary = { path: binary, sha256: hashFile(binary) };
      app = await launchApp({ binary, env: {
        HOME: tempRoot,
        ZPET_AI_PERSISTENCE_E2E: "1",
        ZPET_AI_PERSISTENCE_E2E_ACTION: "desktop-input",
        ZPET_AI_E2E_FIXTURE_BASE: fixtureBase,
        ZPET_AI_BACKEND: "native",
        ZPET_E2E_EXIT: "0",
      }, timeout: options.timeout });
      const ready = await app.ready;
      if (ready.status !== "desktop-input-ready") throw new Error(`preparation failed: ${JSON.stringify(ready)}`);
      const driver = createMacOSAccessibilityDriver({ pid: app.child.pid, timeoutMs: options.timeout });
      const databasePath = join(tempRoot, "Library", "Application Support", identifier, "chat", "chat.sqlite");
      const preflight = await driver.preflight();
      report.target = { pid: app.child.pid, bundleIdentifier: preflight.bundleIdentifier, applicationName: preflight.applicationName, processPath: preflight.processPath, processStart: preflight.processStart, helperPath: helper.helperPath, helperHash: hashFile(helper.helperPath), accessibilityTrusted: preflight.trusted === true, eventPostAllowed: preflight.eventPost === true };
      for (let repeat = 0; repeat < options.repeat; repeat += 1) {
        for (const [caseId, text] of CASES) {
          const startedAt = Date.now();
          try {
            const beforeRequests = fixture.observations().filter((entry) => entry.method === "POST" && entry.path.endsWith("/chat/completions")).length;
            const result = await driver.pasteAndSend(text);
            const facts = createSanitizedInputFacts({ expected: text, actual: result.readback });
            const expectedHash = facts.expectedHash;
            const observedRequests = await waitForFixtureUserRequest(fixture, beforeRequests, expectedHash, options.timeout);
            const persisted = await waitForPersistedUserMessage(databasePath, expectedHash, options.timeout);
            const requestDelta = observedRequests.length - beforeRequests;
            if (requestDelta !== 1) throw new DesktopInputError("request-count-mismatch", "Expected exactly one fixture generation request.", { requestDelta });
            if (!persisted || hashSyntheticUserText(persisted.content) !== expectedHash) {
              throw new DesktopInputError("persistence-mismatch", "Persisted user message did not match the native readback.", { expectedHash, actualHash: persisted ? hashSyntheticUserText(persisted.content) : null });
            }
            report.cases.push({ caseId, repeat: repeat + 1, status: "passed", durationMs: Date.now() - startedAt, ...facts, sent: result.sent === true, fixtureRequestDelta: requestDelta, persistedMessageId: persisted.id, persistedSessionId: persisted.session_id, persistedHash: hashSyntheticUserText(persisted.content), clipboardRestored: result.clipboardRestored === true, clipboardInterference: result.clipboardInterference === true });
          } catch (error) {
            const details = error instanceof DesktopInputError ? error.details : {};
            report.cases.push({ caseId, repeat: repeat + 1, status: "failed", code: error.code ?? "native-helper-failed", durationMs: Date.now() - startedAt, ...details });
            throw error;
          }
        }
      }
      const observations = fixture.observations();
      const userObservations = observations.filter((entry) => entry.method === "POST" && entry.path.endsWith("/chat/completions") && entry.userTextSha256);
      const expectedHashes = Array.from({ length: options.repeat }, () => CASES.map(([, text]) => ({ hash: hashSyntheticUserText(text), scalars: [...text].length }))).flat();
      const fixtureChecks = expectedHashes.map((expected, index) => {
        const actual = userObservations[index];
        return { id: `fixture:user-${index + 1}`, ok: actual?.userTextSha256 === expected.hash && actual?.userTextScalarCount === expected.scalars, expectedHash: expected.hash, actualHash: actual?.userTextSha256 ?? null, expectedScalars: expected.scalars, actualScalars: actual?.userTextScalarCount ?? null };
      });
      report.fixture = {
        requestCount: observations.filter((entry) => entry.method === "POST").length,
        userRequestCount: userObservations.length,
        checks: fixtureChecks,
        observations: observations.map(({ scenario, method, path, status, userMessageCount, userTextSha256, userTextScalarCount }) => ({ scenario, method, path, status, ...(userMessageCount ? { userMessageCount, userTextSha256, userTextScalarCount } : {}) })),
      };
      if (fixtureChecks.some((check) => !check.ok)) throw new DesktopInputError("fixture-input-mismatch", "Fixture user message observations did not match the native input cases.", { checks: fixtureChecks });
      report.outcome = report.cases.every((entry) => entry.status === "passed") ? "passed" : "failed";
    }
  } catch (error) {
    report.error = { code: error.code ?? "desktop-input-e2e-failed", message: error.message };
  } finally {
    report.cleanup = { appStopRequested: Boolean(app?.child), fixtureClosed: true, clipboard: "restored-by-native-helper-or-reported-interference" };
    mkdirSync(reportDir, { recursive: true });
    writeFileSync(join(reportDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
    console.log(`[desktop-input-e2e] report: ${join(reportDir, "report.json")}`);
    cleanup();
  }
  if (report.outcome !== "passed" && report.outcome !== "dry-run") process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`[desktop-input-e2e] FAILED: ${error.message}`); process.exitCode = 1; });
}

export { CASES, args };
