#!/usr/bin/env node
// Real WebView/model acceptance with synthetic history and an existing opaque credential ref.
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createE2eCapabilityOverlay } from "./e2e-capability-overlay.mjs";
import { readChatDiagnostics } from "./read-chat-diagnostics.mjs";
import { summarizeHistoryEvidence } from "./chat-history-evidence.mjs";

const root = resolve(new URL("..", import.meta.url).pathname);
const args = process.argv.slice(2);
const option = (name) => args[args.indexOf(name) + 1];
if (!args.includes("--connection") || process.platform !== "darwin") {
  throw new Error("Usage on macOS: node ops/run-chat-history-e2e.mjs --connection <saved service name> [--model <id>] [--settings <file>]");
}
const settingsPath = args.includes("--settings") ? option("--settings")
  : join(homedir(), ".zpet", "data", "settings", "ai-settings.json");
const allowed = ["id", "providerId", "servicePresetId", "serviceName", "modelId", "apiFormat", "baseURL", "authPolicy", "credentialRef", "modelIds", "models"];
function findConnection(value) {
  if (!value || typeof value !== "object") return undefined;
  if (!Array.isArray(value) && value.serviceName === option("--connection") && value.providerId) {
    return Object.fromEntries(allowed.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]));
  }
  for (const child of Object.values(value)) {
    const found = findConnection(child);
    if (found) return found;
  }
}
const connection = findConnection(JSON.parse(readFileSync(settingsPath, "utf8")));
if (!connection || connection.apiFormat !== "openai-chat-completions" || !connection.credentialRef) {
  throw new Error("A saved plain-text Chat Completions connection with an opaque credential ref is required");
}
if (args.includes("--model")) connection.modelId = option("--model");
const runId = Date.now().toString();
const identifier = `com.qzq.zpet.history-${runId}`;
const configDir = mkdtempSync(join(tmpdir(), "zpet-history-config-"));
const overlay = join(configDir, "tauri.history.json");
const appData = join(homedir(), "Library/Application Support", identifier);
const reportDir = join(root, "local/e2e/chat-history", runId);
mkdirSync(reportDir, { recursive: true });
const config = createE2eCapabilityOverlay({
  capabilitiesDirectory: join(root, "src-tauri/capabilities"), identifier,
  reportingWindows: ["pet-chat"],
});
config.app.security.capabilities.push({
  identifier: "history-profile-e2e", local: true, windows: ["main", "pet-chat"],
  permissions: ["core:path:allow-resolve-directory"],
});
writeFileSync(overlay, JSON.stringify(config));
const env = { ...process.env, PATH: `${join(homedir(), ".cargo/bin")}:${process.env.PATH ?? ""}` };

function run(command, params, extraEnv = {}, timeout = 900_000) {
  return new Promise((resolveRun) => {
    const child = spawn(command, params, { cwd: root, env: { ...env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", timedOut = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      killTimer = setTimeout(() => child.kill("SIGKILL"), 5_000);
    }, timeout);
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    // Build/runtime stderr is drained, never copied into the low-sensitivity report.
    child.stderr.resume();
    child.once("error", () => { clearTimeout(timer); clearTimeout(killTimer); resolveRun({ stdout, code: null, timedOut, spawnFailed: true }); });
    child.once("close", (code) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      resolveRun({ stdout, code, timedOut, spawnFailed: false });
    });
  });
}

const report = { date: new Date().toISOString(), model: connection.modelId, identifier,
  status: "chat-history-run-failed", phase: "build", process: null, results: [], evidence: null, failure: null };
const reportPath = join(reportDir, "report.json");
try {
  console.log(`[chat-history-e2e] building isolated ${identifier}`);
  const build = await run("npx", ["tauri", "build", "--debug", "--no-bundle", "--config", overlay]);
  report.process = { code: build.code, timedOut: build.timedOut, spawnFailed: build.spawnFailed };
  if (build.code !== 0 || build.timedOut || build.spawnFailed) throw new Error("isolated-build-failed");
  report.phase = "webview";
  console.log(`[chat-history-e2e] running ${connection.modelId} with five synthetic sessions`);
  const runtime = await run(join(root, "src-tauri/target/debug/z-pet"), [], {
    ZPET_AI_PERSISTENCE_E2E: "1", ZPET_AI_PERSISTENCE_E2E_ACTION: "chat-history",
    ZPET_HISTORY_E2E_CONNECTION: JSON.stringify(connection), ZPET_E2E_EXIT: "1",
    ZPET_E2E_HISTORY_SEED: "1",
    ZPET_AI_BACKEND: "pi", ZPET_CHAT_DIAGNOSTICS: "detailed",
  }, 240_000);
  report.process = { code: runtime.code, timedOut: runtime.timedOut, spawnFailed: runtime.spawnFailed };
  const marker = "ZPET_E2E_RESULT:";
  report.results = runtime.stdout.split("\n").filter((line) => line.includes(marker)).flatMap((line) => {
    try {
      const result = JSON.parse(line.slice(line.indexOf(marker) + marker.length));
      return result.operation === "chat-history" ? [result] : [];
    } catch { return []; }
  });
  report.phase = "diagnostic-evidence";
  report.evidence = summarizeHistoryEvidence(await readChatDiagnostics({ dir: join(appData, "diagnostics/chat"), details: true, session: "history-e2e-session-5" }));
  if (runtime.code !== 0 || runtime.timedOut || runtime.spawnFailed) throw new Error(runtime.timedOut ? "isolated-webview-timeout" : "isolated-webview-failed");
  if (!report.results.length || report.results.some((result) => result.status !== "chat-history-ok")) throw new Error("production-chat-check-failed");
  if (report.evidence.status !== "chat-history-evidence-ok") throw new Error("precise-model-evidence-failed");
  report.status = "chat-history-run-ok";
  report.phase = "complete";
} catch (error) {
  report.failure = error instanceof Error && /^[a-z-]+$/.test(error.message) ? error.message : "acceptance-run-failed";
  if (!report.evidence) {
    try { report.evidence = summarizeHistoryEvidence(await readChatDiagnostics({ dir: join(appData, "diagnostics/chat"), details: true, session: "history-e2e-session-5" })); }
    catch { report.failure = "diagnostic-evidence-read-failed"; }
  }
} finally {
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  rmSync(configDir, { recursive: true, force: true });
  // Detailed synthetic prompts/results exist only in this temporary profile.
  rmSync(appData, { recursive: true, force: true });
}
console.log(JSON.stringify(report));
console.log(`[chat-history-e2e] ${report.status}; report: ${reportPath}`);
if (report.status !== "chat-history-run-ok") process.exitCode = 1;
