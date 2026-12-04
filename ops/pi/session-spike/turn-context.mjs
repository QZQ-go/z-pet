import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { SessionManager, convertToLlm } from "@earendil-works/pi-coding-agent";
import { PI_AI_VERSION } from "@earendil-works/pi-ai";
import { PROTOCOL_VERSION, runTurn } from "../agent.mjs";
import { APP_TOOL_NAMES } from "../app-tools.mjs";
import { PI_TOOL_NAMES, PROCESS_TOOL_NAMES } from "../file-tools.mjs";
import { IMAGE_MATERIAL_TOOL_NAMES } from "../image-material-tools.mjs";
import { WEB_FETCH_TOOL_NAME, WEB_SEARCH_TOOL_NAME } from "../web-tools.mjs";

const profilePrefix = "zpet-pi-turn-context-";
const categories = ["PERSONA", "PRIVATE_MEMORY", "LORE"];
const skillMarker = (revision) => `SELECTED_SKILL_${revision}_CANARY`;
const markers = (revision, includeSkill) => [
  ...categories.map((kind) => `${kind}_${revision}_CANARY`),
  ...(includeSkill ? [skillMarker(revision)] : []),
];
const oldResult = "HISTORICAL_TOOL_RESULT_CANARY";
const staleSystem = "STALE_SDK_SYSTEM_CANARY";
const compactedHistory = "COMPACTED_HISTORY_CANARY";
const attachment = {
  type: "image", mimeType: "image/png",
  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZsAAAAASUVORK5CYII=",
};
const baseTools = [
  ...PI_TOOL_NAMES, "list_directory", "search_text", "read_text_file", "create_text_file", "update_text_file", WEB_SEARCH_TOOL_NAME,
];
const fullChatTools = [...baseTools, ...PROCESS_TOOL_NAMES, ...IMAGE_MATERIAL_TOOL_NAMES, WEB_FETCH_TOOL_NAME, ...APP_TOOL_NAMES];
const originTools = (origin) => origin === "full" ? fullChatTools : baseTools;

function makeRequest(origin, revision, { image = false, analysis = false, text }) {
  const full = origin === "full";
  return {
    version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
    model: `fixture-model-${revision}`, apiKey: `synthetic-fixture-key-${revision}`, baseUrl: "https://turn-context.invalid/v1",
    fileTools: true, webSearch: true, petFeedback: false, appTools: full, dailyTools: full,
    imageTools: image, imageAnalysis: analysis, assistantContext: "Synthetic workspace with a task approval boundary.",
    messages: [
      ...markers(revision, full).map((content) => ({ role: "system", content })),
      { role: "user", content: text, ...(image ? { parts: [{ type: "text", text }, attachment] } : {}) },
    ],
  };
}

function stream(delta, finishReason) {
  const frames = [
    { choices: [{ delta, finish_reason: null }] },
    { choices: [{ delta: {}, finish_reason: finishReason }] },
  ];
  const body = frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("");
  return new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
}

function toolStream(id, name, args) {
  return stream({ tool_calls: [{
    index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) },
  }] }, "tool_calls");
}

function executeTurn(manager, request, firstResponse, executeTool) {
  const calls = [];
  const session = {
    messages: manager.buildSessionContext().messages,
    appendMessage: (message) => manager.appendMessage(message),
    convertToLlm,
  };
  const result = runTurn(request, () => {}, {
    session,
    executeTool,
    async fetchImpl(url, options) {
      calls.push({
        url: String(url), body: JSON.parse(options.body), authorization: new Headers(options.headers).get("authorization"),
      });
      if (firstResponse && calls.length === 1) return firstResponse;
      return stream({ content: "synthetic reply" }, "stop");
    },
  });
  return { calls, result };
}

function verifyProjection(request, calls, tools, revision) {
  const systemSentinels = markers(revision, request.appTools);
  for (const { url, body, authorization } of calls) {
    assert.equal(url, `${request.baseUrl}/chat/completions`);
    assert.equal(body.model, request.model);
    assert.equal(authorization, `Bearer ${request.apiKey}`);
    const system = body.messages.filter(({ role }) => role === "system");
    assert.equal(system.length, 1);
    for (const marker of systemSentinels) assert.equal(system[0].content.split(marker).length - 1, 1);
    if (!request.appTools) assert.ok(!system[0].content.includes(skillMarker(revision)));
    assert.deepEqual((body.tools ?? []).map(({ function: tool }) => tool.name).sort(), [...tools].sort());
  }
  return {
    tools: calls[0].body.tools.map(({ function: tool }) => tool.name).sort(),
    systemSentinels,
    modelInputHashes: calls.map(({ body }) => createHash("sha256").update(JSON.stringify(body.messages)).digest("hex")),
  };
}

function verifyJournal(manager, expectedUserCount) {
  const entries = manager.getEntries().filter(({ type }) => type === "message");
  assert.equal(entries.filter(({ message }) => message.role === "user").length, expectedUserCount);
  const journal = readFileSync(manager.getSessionFile(), "utf8");
  for (const revision of ["FIRST", "SECOND", "NEW_SUITE", "COMPACTED"]) {
    for (const marker of markers(revision, true)) assert.ok(!journal.includes(marker), marker);
    assert.ok(!journal.includes(`synthetic-fixture-key-${revision}`));
  }
}

async function firstTurn(manager, origin) {
  const tool = origin === "full" ? "memory" : "read";
  const args = origin === "full" ? { operation: "read" } : { path: "fixture.txt" };
  const toolResult = origin === "full"
    ? { ok: true, code: "ok", content: oldResult, revision: 1, used: oldResult.length, limit: 4000 }
    : { ok: true, code: "ok", content: oldResult };
  const request = makeRequest(origin, "FIRST", { analysis: true, text: "Run the first fixture read." });
  const broker = [];
  const turn = executeTurn(manager, request, toolStream("fixture-first", tool, args), async (name, values) => {
    broker.push({ name, values });
    return toolResult;
  });
  assert.deepEqual(await turn.result, { type: "completed" });
  assert.deepEqual(broker, [{ name: tool, values: args }]);
  assert.equal(turn.calls.length, 2);
  const projection = verifyProjection(request, turn.calls, [...originTools(origin), "analyze_image"], "FIRST");
  verifyJournal(manager, 1);
  assert.ok(manager.buildSessionContext().messages.some(({ role }) => role === "toolResult"));

  // Model-facing state in the previous session cannot grant tools on reopen.
  manager.appendMessage({
    role: "system", content: staleSystem, timestamp: Date.now(),
    toolsAdded: [{ name: "decoy_tool", description: "Synthetic tool declaration", parameters: { type: "object" } }],
  });
  return { modelCalls: turn.calls.length, ...projection, brokerCalls: [tool] };
}

async function secondTurn(manager, origin) {
  const text = "Review this fixture image and request a fixture write.";
  const request = makeRequest(origin, "SECOND", { image: true, text });
  const beginApproval = Promise.withResolvers();
  const decision = Promise.withResolvers();
  const broker = [];
  const args = { path: "fixture.txt", content: "synthetic write" };
  const turn = executeTurn(manager, request, toolStream("fixture-second", "create_text_file", args), async (name, values) => {
    broker.push({ name, values });
    beginApproval.resolve();
    return decision.promise;
  });
  try {
    await Promise.race([beginApproval.promise, turn.result.then((result) => assert.fail(`Approval absent: ${JSON.stringify(result)}`))]);
    assert.equal(turn.calls.length, 1);
    assert.deepEqual(broker, [{ name: "create_text_file", values: args }]);
  } finally {
    decision.resolve({ ok: false, code: "permission-denied" });
  }
  assert.deepEqual(await turn.result, { type: "completed" });
  assert.deepEqual(broker, [{ name: "create_text_file", values: args }]);
  assert.equal(turn.calls.length, 2);
  const projection = verifyProjection(request, turn.calls, [...originTools(origin), "view_image"], "SECOND");
  for (const { body } of turn.calls) {
    const wire = JSON.stringify(body.messages);
    assert.ok(!wire.includes(staleSystem));
    for (const marker of markers("FIRST", true)) assert.ok(!wire.includes(marker), marker);
    assert.equal(body.messages.filter(({ role, content }) => role === "tool" && content.includes(oldResult)).length, 1);
    const user = body.messages.filter(({ role }) => role === "user");
    assert.equal(user.length, 2);
    assert.deepEqual(user.at(-1).content, [
      { type: "text", text }, { type: "image_url", image_url: { url: `data:image/png;base64,${attachment.data}` } },
    ]);
  }
  assert.ok(turn.calls[1].body.messages.at(-1).content.includes("permission-denied"));
  verifyJournal(manager, 2);
  return {
    modelCalls: turn.calls.length, ...projection, brokerCalls: ["create_text_file"],
    approval: { pausedAfterModelCall: 1, result: "permission-denied" },
    previousToolResultCount: 1, attachments: 1, model: request.model,
  };
}

async function verifyCompactionAndSuite(root) {
  const manager = SessionManager.create(root, root);
  await firstTurn(manager, "full");
  manager.appendCompaction(compactedHistory, null, 50_000);
  const request = makeRequest("quick", "COMPACTED", { text: "Continue after compaction." });
  const turn = executeTurn(manager, request, undefined, assert.fail);
  assert.deepEqual(await turn.result, { type: "completed" });
  assert.equal(turn.calls.length, 1);
  verifyProjection(request, turn.calls, baseTools, "COMPACTED");
  const wire = JSON.stringify(turn.calls[0].body.messages);
  assert.equal(wire.split(compactedHistory).length - 1, 1);
  assert.ok(!wire.includes(oldResult) && !wire.includes(staleSystem));
  verifyJournal(manager, 2);

  const other = SessionManager.create(root, root);
  assert.notEqual(other.getSessionId(), manager.getSessionId());
  const newSuite = makeRequest("quick", "NEW_SUITE", { text: "Switch to the other fixture pet." });
  const switched = executeTurn(other, newSuite, undefined, assert.fail);
  assert.deepEqual(await switched.result, { type: "completed" });
  assert.equal(switched.calls.length, 1);
  verifyProjection(newSuite, switched.calls, baseTools, "NEW_SUITE");
  const newWire = JSON.stringify(switched.calls[0].body.messages);
  for (const marker of [...markers("FIRST", true), ...markers("COMPACTED", true), oldResult, compactedHistory]) {
    assert.ok(!newWire.includes(marker), marker);
  }
  verifyJournal(other, 1);
  return { compactedHistory: "summary and current context", suiteSwitch: "separate session and current context", modelCalls: [1, 1] };
}

async function verifyRequiredContextBudget(root) {
  const manager = SessionManager.create(root, root);
  const request = {
    ...makeRequest("quick", "OVER_LIMIT", { text: "Required fixture question. ".repeat(100) }),
    assistantContext: "", fileTools: false, webSearch: false, modelContextWindow: 64,
  };
  const turn = executeTurn(manager, request);
  const result = await turn.result;
  assert.deepEqual(result, { type: "error", kind: "context-over-limit" });
  assert.equal(turn.calls.length, 0);
  return { result: result.kind, modelCalls: turn.calls.length };
}

const [action, sessionPath, origin] = process.argv.slice(2);
if (action === "--continue") {
  const canonicalPath = realpathSync(sessionPath);
  const root = dirname(canonicalPath);
  const temporaryDirectory = relative(realpathSync(tmpdir()), root);
  assert.match(temporaryDirectory, /^zpet-pi-turn-context-[A-Za-z0-9]+$/);
  assert.match(basename(canonicalPath), /\.jsonl$/);
  assert.ok(["quick", "full"].includes(origin));
  const manager = SessionManager.open(canonicalPath, root, root);
  console.log(JSON.stringify({ sessionId: manager.getSessionId(), receipt: await secondTurn(manager, origin) }));
} else {
  assert.equal(action, undefined);
  const root = mkdtempSync(join(tmpdir(), profilePrefix));
  try {
    const comparisons = [];
    for (const [from, to] of [["quick", "full"], ["full", "quick"]]) {
      for (const cold of [false, true]) {
        const manager = SessionManager.create(root, root);
        const first = await firstTurn(manager, from);
        let second;
        if (cold) {
          const output = execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--continue", manager.getSessionFile(), to], {
            encoding: "utf8", timeout: 15_000,
          });
          const child = JSON.parse(output);
          assert.equal(child.sessionId, manager.getSessionId());
          second = child.receipt;
        } else {
          second = await secondTurn(manager, to);
        }
        comparisons.push({ from, to, restart: cold ? "fresh-process" : "same-manager", first, second });
      }
      const [warm, cold] = comparisons.slice(-2);
      assert.deepEqual(warm.first, cold.first);
      assert.deepEqual(warm.second, cold.second);
    }
    console.log(JSON.stringify({
      sdk: PI_AI_VERSION, node: process.versions.node, comparisons,
      continuation: await verifyCompactionAndSuite(root),
      contextBudget: await verifyRequiredContextBudget(root),
    }, null, 2));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
