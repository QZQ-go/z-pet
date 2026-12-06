import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch, cpus, platform, release, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = mkdtempSync(join(tmpdir(), "zpet-pi-session-headless-"));
const entriesRoot = join(root, "data", "conversations", "pi-session-spike");
const decoyDir = join(root, "decoy-pi");
const env = {
  PATH: process.env.PATH,
  TMPDIR: tmpdir(),
  HOME: root,
  USERPROFILE: root,
  PI_CODING_AGENT_DIR: decoyDir,
  PI_OFFLINE: "1",
  ZPET_PROFILE_HOME: root,
};
const workerFile = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const children = new Set();

function put(relativePath, contents) {
  const path = join(decoyDir, relativePath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

function setupDecoys() {
  put("AGENTS.md", "GLOBAL_PI_MARKER");
  put("skills/global-decoy/SKILL.md", "---\nname: global-decoy\ndescription: Synthetic global skill marker\n---\nGLOBAL_PI_MARKER");
  put("prompts/global-decoy.md", "GLOBAL_PI_MARKER");
  put("auth.json", JSON.stringify({ openai: { type: "api_key", key: "decoy-api-key" } }));
  put("settings.json", JSON.stringify({ retry: { enabled: true, maxRetries: 1, baseDelayMs: 1 } }));
  put("extensions/global-decoy.js", "export default function(pi) { pi.registerCommand('global-decoy', { handler() {} }); }");
}

function openWorker() {
  const spawnedAt = performance.now();
  const child = spawn(process.execPath, [workerFile], { env, stdio: ["pipe", "pipe", "inherit"] });
  children.add(child);
  const closed = once(child, "close").finally(() => children.delete(child));
  child.stdin.on("error", () => {});
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const seen = [];
  return {
    seen,
    spawnedAt,
    send: (type, sessionId, turnId, scenario) => child.stdin.write(`${JSON.stringify({ type, sessionId, turnId, scenario })}\n`),
    async until(type, sessionId) {
      const timer = setTimeout(() => child.kill("SIGKILL"), 8000);
      try {
        for (;;) {
          const line = await lines.next();
          if (line.done) throw new Error(`Worker closed before ${type}`);
          const event = JSON.parse(line.value);
          if (event.type === "error") throw new Error(event.error);
          seen.push(event);
          if (event.type === type && (sessionId === undefined || sessionId === event.sessionId)) return event;
        }
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      child.stdin.end();
      assert.deepEqual(await closed, [0, null]);
    },
    async kill() {
      child.kill("SIGKILL");
      assert.deepEqual(await closed, [null, "SIGKILL"]);
    },
  };
}

function runOnce(file) {
  const before = performance.now();
  const output = execFileSync(process.execPath, [fileURLToPath(new URL(file, import.meta.url))], {
    env, encoding: "utf8", timeout: 8000,
  });
  return { result: JSON.parse(output.trim().split("\n").at(-1)), totalMs: performance.now() - before };
}

async function contextAndConfig() {
  const defaults = runOnce("./defaults.mjs").result;
  assert.deepEqual(defaults.activeTools, ["read", "bash", "edit", "write"]);
  assert.equal(defaults.extensions, 1);
  assert.deepEqual(defaults.skills, ["global-decoy"]);
  assert.deepEqual(defaults.prompts, ["global-decoy"]);
  assert.equal(defaults.agentContext, true);
  assert.deepEqual(defaults.credentialProviders, ["openai"]);
  assert.equal(defaults.failedModelCalls, 2);
  assert.deepEqual(defaults.retryEvents, ["auto_retry_start", "auto_retry_end"]);

  const worker = openWorker();
  await worker.until("ready");
  worker.send("configuration");
  const { type: _type, pid: _pid, ...restricted } = await worker.until("configuration");
  assert.deepEqual(restricted, {
    extensions: 0, skills: 0, prompts: 0, themes: 0, contextFiles: 0, credentialProviders: [],
    sessionRetry: false, providerRetries: 0,
  });

  worker.send("start", "two-turns", "turn-one", "first");
  const first = await worker.until("turn-started", "two-turns");
  const firstFinal = await worker.until("turn-finished", "two-turns");
  assert.equal(firstFinal.final.text, "remembered amber");
  assert.equal(firstFinal.idle, true);
  worker.send("dispose", "two-turns");
  await worker.until("disposed", "two-turns");

  worker.send("start", "two-turns", "turn-two", "second");
  const second = await worker.until("turn-started", "two-turns");
  const context = await worker.until("model-started", "two-turns");
  const step = await worker.until("model-step-ended", "two-turns");
  const piTurn = await worker.until("pi-turn-ended", "two-turns");
  const run = await worker.until("run-ended", "two-turns");
  const settled = await worker.until("run-settled", "two-turns");
  const secondFinal = await worker.until("turn-finished", "two-turns");
  assert.equal(first.piSessionId, second.piSessionId);
  assert.deepEqual(context.messages.slice(1).map(({ role, text }) => [role, text]), [
    ["user", "Remember the word amber."],
    ["assistant", "remembered amber"],
    ["user", "Which word did I ask you to remember?"],
  ]);
  assert.match(context.messages[0].text, /^Z-Pet session spike system prompt/);
  assert.doesNotMatch(context.messages[0].text, /GLOBAL_PI_MARKER/);
  assert.deepEqual(context.tools, []);
  assert.equal(context.maxRetries, 0);
  assert.equal(step.finalReadable, false);
  assert.equal(piTurn.persistedLastMessage.text, "recalled amber");
  assert.equal(run.willRetry, false);
  assert.equal(settled.entries.at(-1).text, "recalled amber");
  assert.equal(secondFinal.entries.at(-1).text, "recalled amber");
  assert.equal(secondFinal.idle, true);

  worker.send("start", "no-retry", "turn-one", "retry");
  const failed = await worker.until("turn-finished", "no-retry");
  assert.equal(failed.status, "failed");
  assert.equal(failed.modelCalls, 1);
  await worker.close();
  return {
    defaults, restricted, restrictedFailedModelCalls: failed.modelCalls,
    continuity: {
      samePiId: true,
      roundTwoInput: context.messages.slice(1),
      signals: [step.type, piTurn.type, run.type, settled.type, secondFinal.type],
      readableAtMessageEnd: step.finalReadable,
      persistedAnswerAtTurnEnd: piTurn.persistedLastMessage.text,
      persistedAnswerAtSettled: settled.entries.at(-1).text,
      idleAfterPrompt: secondFinal.idle,
    },
  };
}

function readCounter(sessionId) {
  const path = join(entriesRoot, `${sessionId}.counter`);
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").length : 0;
}

function recoverHostRecord(events) {
  const { turnId } = events[0];
  return {
    status: "interrupted", turnId,
    projection: events.filter((event) => event.type === "fragment").map((event) => event.delta).join(""),
    toolCallId: events.find((event) => event.type === "approval-pending").toolCallId,
    approvalWasGranted: events.some((event) => event.type === "approved"),
    toolCompleted: events.some((event) => event.type === "tool-succeeded"),
    actionableApproval: false,
  };
}

async function crashAfterApproval(approve) {
  const sessionId = approve ? "crash-after-tool" : "crash-pending";
  const turnId = "turn-one";
  const journal = join(entriesRoot, `${sessionId}.host.jsonl`);
  const record = (type, fields) => appendFileSync(journal, `${JSON.stringify({ type, sessionId, turnId, ...fields })}\n`, { flush: true });

  const before = openWorker();
  const { pid: beforePid } = await before.until("ready");
  record("accepted");
  before.send("start", sessionId, turnId, "crash");
  const started = await before.until("turn-started", sessionId);
  const approval = await before.until("tool-approval-requested", sessionId);
  record("approval-pending", { toolCallId: approval.toolCallId });
  assert.equal(readCounter(sessionId), 0);
  if (approve) {
    record("approved", { toolCallId: approval.toolCallId });
    before.send("approve", sessionId, turnId);
    const tool = await before.until("tool-execution-ended", sessionId);
    assert.equal(tool.isError, false);
    record("tool-succeeded", { toolCallId: tool.toolCallId });
    const nextCall = await before.until("model-started", sessionId);
    assert.equal(nextCall.call, 2);
    assert.deepEqual(nextCall.tools, ["increment_counter"]);
    assert.equal(nextCall.messages.at(-1).role, "toolResult");
    const fragment = await before.until("text-delta", sessionId);
    record("fragment", { delta: fragment.delta });
    const pause = await before.until("stream-paused", sessionId);
    assert.equal(pause.call, 2);
  }
  const countBefore = readCounter(sessionId);
  assert.equal(countBefore, approve ? 1 : 0);
  await before.kill();

  const after = openWorker();
  const { pid: afterPid } = await after.until("ready");
  assert.notEqual(beforePid, afterPid);
  const beforeRead = readCounter(sessionId);
  after.send("inspect", sessionId);
  const history = await after.until("inspected", sessionId);
  after.send("inspect", sessionId);
  await after.until("inspected", sessionId);
  await after.close();

  const afterClose = readCounter(sessionId);
  assert.equal(beforeRead, countBefore);
  assert.equal(afterClose, countBefore);
  assert.equal(history.piSessionId, started.piSessionId);
  assert.deepEqual(after.seen.map(({ type }) => type), ["ready", "inspected", "inspected"]);
  assert.equal(history.entries.some((entry) => entry.text === "unsaved final fragment"), false);
  assert.equal(history.entries.some((entry) => entry.role === "toolResult"), approve);
  assert.equal(history.entries.some((entry) => entry.type === "approval-pending"), false);
  const events = readFileSync(journal, "utf8").trim().split("\n").map(JSON.parse);
  const host = recoverHostRecord(events);
  assert.equal(host.approvalWasGranted, approve);
  assert.equal(host.toolCompleted, approve);
  assert.equal(host.actionableApproval, false);
  assert.equal(host.projection, approve ? "unsaved final fragment" : "");
  return {
    signal: "SIGKILL",
    count: { beforeKill: countBefore, afterReopen: beforeRead, afterSecondRead: afterClose },
    piEntries: history.entries.map(({ type, role, stopReason }) => [type, role, stopReason].filter(Boolean).join("/")),
    recoveredHost: host,
    runtimeReadEvents: after.seen.map(({ type }) => type),
  };
}

async function benchmark(index) {
  const baseline = runOnce("./core-baseline.mjs");
  const worker = openWorker();
  const ready = await worker.until("ready");
  const spawnToReadyMs = performance.now() - worker.spawnedAt;
  const session = `bench-${index}`;
  const other = `${session}-other`;
  const start = async (sessionId, turnId, scenario) => {
    const startAt = performance.now();
    worker.send("start", sessionId, turnId, scenario);
    const delta = await worker.until("text-delta", sessionId);
    return { toFirstDeltaMs: performance.now() - startAt, text: delta.delta };
  };
  const rss = async (expectedActive) => {
    worker.send("rss");
    const event = await worker.until("rss");
    assert.equal(event.active, expectedActive);
    return event.rssBytes;
  };

  const first = await start(session, "turn-one", "first");
  assert.equal((await worker.until("turn-finished", session)).status, "completed");
  const idle = await rss(0);
  const reuse = await start(session, "turn-two", "second");
  assert.equal(reuse.text, "recalled amber");
  assert.equal((await worker.until("turn-finished", session)).status, "completed");

  const activeOne = await start(session, "turn-three", "paused");
  await worker.until("stream-paused", session);
  const single = await rss(1);
  const activeTwo = await start(other, "turn-one", "paused");
  await worker.until("stream-paused", other);
  const dual = await rss(2);
  worker.send("abort", session, "turn-three");
  assert.equal((await worker.until("turn-finished", session)).status, "stopped");
  await rss(1);
  worker.send("abort", other, "turn-one");
  assert.equal((await worker.until("turn-finished", other)).status, "stopped");

  worker.send("dispose", session);
  await worker.until("disposed", session);
  worker.send("dispose", other);
  await worker.until("disposed", other);
  const disposed = await rss(0);
  assert.equal(worker.seen.at(-1).sessions, 0);
  await worker.close();

  const reopened = openWorker();
  await reopened.until("ready");
  reopened.send("inspect", session);
  const stored = await reopened.until("inspected", session);
  assert.equal(stored.entries.at(-1).stopReason, "aborted");
  assert.ok(stored.entries.some((entry) => entry.text === "recalled amber"));
  reopened.send("inspect", other);
  const concurrent = await reopened.until("inspected", other);
  assert.equal(concurrent.entries.at(-1).stopReason, "aborted");
  assert.equal(concurrent.entries.at(-1).text, "first fragment");
  await reopened.close();
  return {
    node: ready.node,
    coldCoreProcessToReplyMs: baseline.totalMs,
    idleCoreRssBytes: baseline.result.readyRssBytes,
    coldWorkerToReadyMs: spawnToReadyMs,
    readyRssBytes: ready.rssBytes,
    coldSessionToFirstDeltaMs: first.toFirstDeltaMs,
    idleRssBytes: idle,
    reusedSessionToFirstDeltaMs: reuse.toFirstDeltaMs,
    oneActiveToFirstDeltaMs: activeOne.toFirstDeltaMs,
    oneActiveRssBytes: single,
    secondActiveToFirstDeltaMs: activeTwo.toFirstDeltaMs,
    twoActiveRssBytes: dual,
    disposedRssBytes: disposed,
  };
}

try {
  setupDecoys();
  const sdk = await contextAndConfig();
  const crash = await crashAfterApproval(true);
  const crashWithPendingApproval = await crashAfterApproval(false);
  const samples = [];
  for (let index = 0; index < 5; index++) samples.push(await benchmark(index));
  const median = (name) => samples.map((sample) => sample[name]).sort((a, b) => a - b)[2];
  const units = (name, value) => name.endsWith("RssBytes") ? Math.round(value / 1024 / 1024 * 10) / 10 : Math.round(value * 100) / 100;
  const statistics = Object.fromEntries(Object.keys(samples[0]).filter((name) => name !== "node").map((name) => {
    const values = samples.map((sample) => sample[name]);
    return [name.replace(/RssBytes$/, "RssMiB"), {
      median: units(name, median(name)),
      min: units(name, Math.min(...values)),
      max: units(name, Math.max(...values)),
    }];
  }));
  console.log(JSON.stringify({
    sdk, crash, crashWithPendingApproval,
    benchmark: {
      environment: { platform: platform(), arch: arch(), release: release(), cpu: cpus()[0]?.model, node: samples[0].node },
      samples: samples.length,
      allSessionsReopened: true,
      statistics,
    },
  }, null, 2));
} finally {
  for (const child of children) child.kill("SIGKILL");
  rmSync(root, { recursive: true, force: true });
}
