#!/usr/bin/env node
// ZP-2026-0226: replay the same synthetic main-chat histories through the
// packaged session worker and report what each turn actually sent. Run it
// before and after a trigger change with the same scenarios; the companion
// mode is only accepted by a worker whose session binding carries the
// main-chat marker.
//
//   node ops/pi/measure-companion-compaction.mjs [--modes independent,companion] [--json <path>] [--keep]
//
// The loopback fixture answers every request with fixed text and reports no
// usage, so provider usage is unknown here: the numbers
// are request counts and wire sizes, not tokens or cost. Each scenario seeds
// a Pi session with Chinese prose whose canaries let the report tell which
// raw turns the final request still carried.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { PROTOCOL_VERSION } from "./protocol-versions.mjs";
import { buildRuntime } from "./build-runtime.mjs";
import { SessionManager } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js";

const args = process.argv.slice(2);
const option = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const modes = (option("--modes") ?? "independent,companion").split(",").filter((mode) => ["independent", "companion"].includes(mode));
const jsonPath = option("--json");
if (modes.length === 0) throw new Error("no known mode requested");

const fixture = `import fs from "node:fs";
const seen = process.env.ZPET_SESSION_SEEN;
const sse = (frames) => frames.map((frame) => "data: " + JSON.stringify(frame) + "\\n\\n").join("") + "data: [DONE]\\n\\n";
const chunk = (delta, finish_reason = null) => ({ choices: [{ delta, finish_reason }] });
const text = (content) => typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => part?.text ?? "").join("") : "";
globalThis.fetch = async (_url, init) => {
  const request = JSON.parse(init.body);
  const dialogue = request.messages.filter((message) => message.role !== "system");
  const summary = request.messages[0]?.role === "system" && text(request.messages[0].content).startsWith("You are a context summarization assistant");
  const calls = new Set(dialogue.flatMap((message) => (message.tool_calls ?? []).map((call) => call.id)));
  const results = new Set(dialogue.filter((message) => message.role === "tool").map((message) => message.tool_call_id));
  fs.appendFileSync(seen, JSON.stringify({
    summary, bytes: Buffer.byteLength(init.body), tools: request.tools?.length ?? 0,
    previousSummary: init.body.includes("<previous-summary>"),
    turnPrefix: init.body.includes("**Turn Context (split turn):**") === false && init.body.includes("Create a concise checkpoint of the user's request"),
    canaries: [...new Set(init.body.match(/CANARY_[A-Z0-9]+/g) ?? [])].sort(),
    roles: dialogue.map((message) => message.role === "tool" ? "t" : message.role === "assistant" ? "a" : message.role === "user" ? "u" : message.role).join(""),
    ...(process.env.ZPET_SESSION_DIALOGUE ? { dialoguePreview: dialogue.map((message) => (message.role === "tool" ? "t" : message.role[0]) + ":" + text(message.content).replace(/。.*/s, "").slice(0, 28)) } : {}),
    chars: dialogue.reduce((total, message) => total + text(message.content).length, 0),
    unpaired: [...calls].filter((id) => !results.has(id)).length + [...results].filter((id) => !calls.has(id)).length,
    toolMessages: dialogue.filter((message) => message.tool_calls || message.role === "tool" || message.role === "assistant")
      .map((message) => JSON.stringify({ role: message.role, tool_calls: message.tool_calls, tool_call_id: message.tool_call_id, content: text(message.content).slice(0, 40) })),
  }) + "\\n");
  if (summary) return new Response(sse([chunk({ content: "FIXTURE_MODEL_SUMMARY" }), chunk({}, "stop")]),
    { headers: { "content-type": "text/event-stream" } });
  return new Response(sse([chunk({ content: "好的，这是夹具回复。" }), chunk({}, "stop")]),
    { headers: { "content-type": "text/event-stream" } });
};
`;

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (text) => ({ role: "assistant", content: [{ type: "text", text }], api: "openai-completions",
  provider: "openai-compatible", model: "fixture-model", stopReason: "stop", timestamp: Date.now(), usage });
// Pure CJK prose: Pi's generic estimate plus the worker's Chinese correction
// lands near one token per character, so 1,000 characters ≈ 1,000 tokens.
const prose = (canary, characters) => `${canary}。` + "我们聊到杭州的路线、住宿和天气，也谈到照片整理的进度，还有下周要一起完成的事情。".repeat(Math.ceil(characters / 44)).slice(0, characters);

const scenarios = [
  { name: "A 短对话", turns: [], question: "在吗", expect: "1 request, no summary" },
  { name: "B 很大的固定提示", turns: [], question: "在吗", system: "SYSTEM_RULE ".repeat(7_000), expect: "1 request, no summary" },
  { name: "C 无可压缩前缀", turns: [{ user: prose("CANARY_U0", 40_000) }], question: "接着说", expect: "companion: budget reached, nothing older to summarize, 1 request" },
  { name: "D 长中文对话", turns: Array.from({ length: 10 }, (_, index) => ({ user: prose(`CANARY_U${index}`, 1_200), assistant: assistant(prose(`CANARY_A${index}`, 3_200)) })),
    question: "按第二版路线改成两天，住宿还没定", expect: "companion: 1 compaction, old canaries summarized" },
];
const followUps = [
  { name: "E 整理后的短问候", question: "在吗", expect: "1 request, no summary (no re-trigger)" },
  ...Array.from({ length: 6 }, (_, index) => ({ name: `F${index + 1} 再次积累`, question: prose(`CANARY_F${index}`, 5_000), expect: "companion: second compaction continues the previous summary" })),
];
const toolScenario = {
  name: "G 大段工具结果后的追问",
  turns: [
    ...Array.from({ length: 6 }, (_, index) => ({ user: prose(`CANARY_U${index}`, 1_000), assistant: assistant(prose(`CANARY_A${index}`, 1_500)) })),
    { user: "读取一个很大的文件", toolCall: { role: "assistant", content: [{ type: "toolCall", id: "call-huge", name: "read", arguments: { path: "huge-note.txt" } }],
      api: "openai-completions", provider: "openai-compatible", model: "fixture-model", stopReason: "toolUse", timestamp: Date.now(), usage },
    toolResult: prose("CANARY_TOOL", 25_000), assistant: assistant("文件内容我已经看完了。") },
  ],
  question: "文件里提到的第二版路线改成两天", fileTools: true, expect: "companion: tool result summarized, pairings valid",
};

const root = await mkdtemp(path.join(tmpdir(), "z-pet companion compaction "));
const started = performance.now();
const pi = path.join(root, "pi");
await buildRuntime({ outputDirectory: pi });
await writeFile(path.join(root, "session-fixture.mjs"), fixture);
console.log(`built runtime in ${Math.round(performance.now() - started)} ms`);

function seed(mode, name, turns) {
  const sessions = path.join(root, `${mode}-${name}-sessions`);
  mkdirSync(sessions);
  const id = `session-${mode}-${name}-0123456789abcdef0123456789abcdef`.slice(0, 60);
  const manager = SessionManager.create(root, sessions, { id });
  for (const turn of turns) {
    manager.appendMessage({ role: "user", content: turn.user, timestamp: Date.now() });
    if (turn.toolCall) {
      manager.appendMessage(turn.toolCall);
      manager.appendMessage({ role: "toolResult", toolCallId: turn.toolCall.content[0].id, toolName: turn.toolCall.content[0].name,
        content: [{ type: "text", text: turn.toolResult }], isError: false, timestamp: Date.now() });
    }
    if (turn.assistant) manager.appendMessage(turn.assistant);
  }
  // A session without entries has no file yet: the worker creates it on the
  // first durable write, so the binding omits `file` until then.
  return { sessions, id, ...(turns.length ? { file: path.basename(manager.getSessionFile()) } : {}), leaf: turns.length ? manager.getLeafId() : null };
}

function runWorker(sessions, request) {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn(process.execPath, ["--import", pathToFileURL(path.join(root, "session-fixture.mjs")).href, path.join(pi, "session-worker.mjs")], {
      cwd: root, env: { PATH: path.dirname(process.execPath), HOME: root, NODE_PATH: "", NODE_OPTIONS: "",
        ZPET_SESSION_SEEN: path.join(root, "seen.jsonl"), ZPET_CHAT_DIAGNOSTICS: "detailed",
        ...(args.includes("--dialogue") ? { ZPET_SESSION_DIALOGUE: "1" } : {}) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const frames = [];
    let stderr = "";
    let buffer = "";
    const timeout = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("worker timed out")); }, 30_000);
    child.on("error", (error) => { clearTimeout(timeout); reject(error); });
    child.stdin.on("error", () => {});
    child.stderr.on("data", (bytes) => { stderr += bytes; });
    child.stdout.on("data", (bytes) => {
      buffer += bytes;
      for (;;) {
        const newline = buffer.indexOf("\n");
        if (newline < 0) break;
        const frame = JSON.parse(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        frames.push(frame.event);
      }
    });
    child.stdin.write(`${JSON.stringify(request)}\n`);
    child.on("close", (code) => {
      clearTimeout(timeout);
      const diagnostics = stderr.split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
      // A worker that produced no frame failed before its first commit: show why.
      if (frames.length === 0) console.error(`worker produced no frame (code ${code}):\n${stderr.slice(0, 4_000)}`);
      resolve({ code, frames, diagnostics, wallMs: Math.round(performance.now() - started) });
    });
  });
}

const seenPath = path.join(root, "seen.jsonl");
const attempt = (label) => ({ attemptId: `${label}-attempt`, submissionId: `${label}-submission`, messageId: `${label}-message`, retryOf: null });
const rows = [];
for (const mode of modes) {
  for (const scenario of [...scenarios, toolScenario]) {
    const key = scenario.name.split(" ")[0];
    const seeded = seed(mode, key, scenario.turns);
    const sequence = [scenario, ...(key === "D" ? followUps : [])];
    let boundary = seeded.leaf;
    for (const [index, step] of sequence.entries()) {
      await writeFile(seenPath, "");
      const result = await runWorker(seeded.sessions, {
        version: PROTOCOL_VERSION, providerId: "openai-compatible", apiFormat: "openai-chat-completions",
        model: "fixture-model", apiKey: "", baseUrl: "https://session.invalid/v1", assistantContext: "",
        fileTools: step.fileTools === true, webSearch: false, petFeedback: false, appTools: false,
        piSessionId: seeded.id,
        session: { dir: seeded.sessions, cwd: root, ...(seeded.file ? { file: seeded.file } : {}), id: seeded.id, branchFrom: boundary, attempt: attempt(`${key}${index}`),
          ...(mode === "companion" ? { companion: true } : {}) },
        messages: [...(step.system ? [{ role: "system", content: step.system }] : []), { role: "user", content: step.question }],
      });
      const seen = (await readFile(seenPath, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
      const turn = seen.filter((entry) => !entry.summary).at(-1);
      const compactions = result.frames.filter((frame) => frame.type === "session-commit" && frame.entry.type === "compaction").length;
      const lastCommit = result.frames.filter((frame) => frame.type === "session-commit").at(-1)?.entry.id;
      if (lastCommit) boundary = lastCommit;
      const compactionDiagnostics = result.diagnostics.filter((event) => event.stage === "agent.compaction").map((event) => event.detail);
      const rejection = result.diagnostics.find((event) => event.stage === "agent.context_rejected")?.detail;
      rows.push({
        mode, scenario: step.name, code: result.code, terminal: result.frames.at(-1)?.type,
        error: result.frames.at(-1)?.type === "error" ? result.frames.at(-1).kind : undefined,
        failure: result.diagnostics.find((event) => ["agent.failed", "agent.exception", "session.unavailable", "agent.route_error", "worker.request_error"].includes(event.stage))?.detail,
        requests: seen.length, summaries: seen.filter((entry) => entry.summary).length,
        turnRequests: seen.length - seen.filter((entry) => entry.summary).length,
        summaryPrevious: seen.filter((entry) => entry.summary).map((entry) => entry.previousSummary ? "update" : "initial"),
        turnPrefix: seen.some((entry) => entry.turnPrefix),
        compactions, wallMs: result.wallMs,
        requestBytes: seen.reduce((bytes, entry) => bytes + entry.bytes, 0),
        turnBytes: turn?.bytes, turnChars: turn?.chars, turnRoles: turn?.roles, unpaired: turn?.unpaired,
        canaries: turn?.canaries ?? [], toolCanary: turn?.canaries.includes("CANARY_TOOL") ?? false,
        compaction: compactionDiagnostics.map((detail) => ({ summarySource: detail.summarySource, trigger: detail.trigger, historyTokens: detail.historyTokens, estimatedTokens: detail.estimatedTokens, requiredTokens: detail.requiredTokens, keepRecentTokens: detail.keepRecentTokens })),
        skipped: result.diagnostics.some((event) => event.stage === "compaction.skipped"),
        turnPreview: turn?.dialoguePreview,
        rejection,
        ...(args.includes("--debug") ? { stages: result.diagnostics.map((event) => `${event.stage} ${JSON.stringify(event.detail).slice(0, 300)}`), toolMessages: turn?.toolMessages } : {}),
      });
    }
  }
}

const columns = ["场景", "模式", "终态", "请求", "摘要请求", "整理条目", "摘要类型", "请求总字节", "主请求字节", "主请求对话字符", "原文 CANARY 数", "工具原文", "未配对", "耗时 ms"];
console.log(`\n| ${columns.join(" | ")} |`);
console.log(`| ${columns.map(() => "---").join(" | ")} |`);
for (const row of rows) {
  console.log(`| ${row.scenario} | ${row.mode} | ${row.terminal}${row.error ? ` (${row.error}${row.failure ? `: ${JSON.stringify(row.failure)}` : ""})` : ""}${row.rejection ? ` (${row.rejection.reason})` : ""} | ${row.requests} | ${row.summaries} | ${row.compactions} | ${row.summaryPrevious.join(",") || "-"} | ${row.requestBytes} | ${row.turnBytes ?? "-"} | ${row.turnChars ?? "-"} | ${row.canaries.length} | ${row.toolCanary ? "有" : "无"} | ${row.unpaired ?? "-"} | ${row.wallMs} |`);
}
console.log("\n主请求角色序列与 CANARY 清单：");
for (const row of rows.filter((row) => row.turnRoles)) console.log(`- ${row.scenario} / ${row.mode}: ${row.turnRoles} · ${row.canaries.join(" ") || "-"}${row.skipped ? " · compaction.skipped" : ""}`);
if (args.includes("--dialogue")) {
  console.log("\n主请求逐条消息：");
  for (const row of rows.filter((row) => row.mode === "companion" && ["D 长中文对话", "F6 再次积累", "G 大段工具结果后的追问"].includes(row.scenario))) {
    console.log(`- ${row.scenario}: ${row.turnPreview.join(" | ")}`);
  }
}
const diagnostics = rows.filter((row) => row.compaction.length > 0).map((row) => `${row.scenario} / ${row.mode}: ${JSON.stringify(row.compaction)}`);
if (diagnostics.length) console.log(`\nagent.compaction 诊断：\n- ${diagnostics.join("\n- ")}`);
if (args.includes("--debug")) {
  for (const row of rows.filter((row) => row.error || row.unpaired)) {
    console.log(`\n[debug] ${row.scenario} / ${row.mode}: ${JSON.stringify(row.stages ?? row.error)}`);
    if (row.toolMessages?.length) console.log(`[debug] tool messages: ${row.toolMessages.join(" | ")}`);
  }
}
// D through F6 share the same session. Count all requests, including the
// summaries, so a smaller final prompt cannot hide the cost of getting there.
const sequences = modes.map((mode) => {
  const sequence = rows.filter((row) => row.mode === mode && /^(D|E|F\d+) /.test(row.scenario));
  const sum = (key) => sequence.reduce((total, row) => total + row[key], 0);
  return { mode, requests: sum("requests"), summaries: sum("summaries"), requestBytes: sum("requestBytes"), wallMs: sum("wallMs") };
});
console.log("\nD–F6 连续回放（含摘要请求，模型用量与缓存未知）", sequences);
const report = { protocolVersion: PROTOCOL_VERSION, modes, generatedAt: new Date().toISOString(), rows, sequences };
if (jsonPath) await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
if (!args.includes("--keep")) await rm(root, { recursive: true, force: true });
else console.log(`\nkept ${root}`);
if (rows.some((row) => row.code !== 0 || row.terminal !== "completed" || row.unpaired !== 0)) process.exitCode = 1;
