import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_TOOL_CALL_FRAME_BYTES, MAX_TOOL_WRITE_BYTES } from "./file-tools.mjs";
import { PROTOCOL_VERSION } from "./agent.mjs";

// Spawning the checkout worker resolves the full Pi SDK from node_modules
// (~650ms idle on Windows), so 1s waitFor defaults flake under suite load.
vi.setConfig({ testTimeout: 15_000 });

const children = new Set();

// A SIGKILLed host orphans the worker: on Linux CI the container's PID 1
// adopts it without reaping, so an exited worker can linger as a zombie that
// still answers kill(pid, 0). Treat the zombie /proc state as reclaimed.
const workerReclaimed = (pid) => {
  try { process.kill(pid, 0); } catch { return true; }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).startsWith("Z");
  } catch { return false; }
};
const request = (fileTools = false) => ({
  version: PROTOCOL_VERSION, assistantContext: "Workspace: /pet-space", fileTools, webSearch: false, petFeedback: false, appTools: false, model: "deepseek-flash", apiKey: "fixture-key", baseUrl: "https://opencode.ai/inference/go/openai/v1",
  messages: [{ role: "user", content: "Lifecycle fixture" }],
});

async function worker(mode, fileTools = false) {
  const child = spawn(process.execPath, [fileURLToPath(new URL("./fixture-lifecycle-worker.mjs", import.meta.url)), mode], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  children.add(child);
  const exited = once(child, "exit");
  const frames = [];
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => frames.push(JSON.parse(line).event));
  child.once("close", () => { children.delete(child); lines.close(); });
  await vi.waitFor(() => expect(frames[0]).toMatchObject({ type: "ready", sdk: "1.5.2", node: process.versions.node }), { timeout: 10_000 });
  child.stdin.write(`${JSON.stringify(request(fileTools))}\n`);
  await vi.waitFor(() => expect(frames[1]).toEqual({ type: "text-delta", delta: "started" }), { timeout: 10_000 });
  return { child, exited, frames, stderr: () => stderr };
}

afterEach(async () => {
  await Promise.all([...children].map(async (child) => {
    const exited = once(child, "close");
    child.kill("SIGKILL");
    await exited;
  }));
});

describe("Pi worker process lifecycle", () => {
  it("passes the validated reasoning choice from the worker request into runTurn options", async () => {
    const source = `import { runWorker } from ${JSON.stringify(new URL("./worker-runtime.mjs", import.meta.url).href)};
      await runWorker({ run: async (_request, emit, { reasoning }) => {
        await emit({ type: "text-delta", delta: reasoning });
        return { type: "completed" };
      } });`;
    const child = spawn(process.execPath, ["--input-type=module", "--eval", source], { stdio: ["pipe", "pipe", "pipe"] });
    children.add(child);
    const exited = once(child, "close");
    child.once("close", () => children.delete(child));
    child.stderr.resume();
    const lines = createInterface({ input: child.stdout });
    const events = [];
    lines.on("line", (line) => events.push(JSON.parse(line).event));
    child.stdin.write(`${JSON.stringify({ ...request(), reasoning: "low" })}\n`);
    expect(await exited).toEqual([0, null]);
    expect(events.map((event) => event.type)).toEqual(["ready", "text-delta", "completed"]);
    expect(events[1].delta).toBe("low");
    lines.close();
  });

  it("batches token-sized deltas and flushes text before tools and completion", async () => {
    const fragment = "你🙂\u0001";
    const count = 64_000;
    const source = `import { runWorker } from ${JSON.stringify(new URL("./worker-runtime.mjs", import.meta.url).href)};
      await runWorker({ run: async (_request, emit, { executeTool, signal }) => {
        for (const delta of ["开始", "🙂"]) await emit({ type: "text-delta", delta });
        await executeTool("create_text_file", { path: "batch.txt", content: "fixture" }, signal);
        for (let index = 0; index < ${count}; index++) {
          await emit({ type: "text-delta", delta: ${JSON.stringify(fragment)} });
        }
        return { type: "completed" };
      } });`;
    const child = spawn(process.execPath, ["--input-type=module", "--eval", source], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    children.add(child);
    const exited = once(child, "close");
    child.once("close", () => children.delete(child));
    child.stderr.resume();
    const lines = createInterface({ input: child.stdout });
    const frames = [];
    lines.on("line", (line) => frames.push({ event: JSON.parse(line).event, bytes: Buffer.byteLength(line) + 1 }));
    try {
      child.stdin.write(`${JSON.stringify(request(true))}\n`);
      await vi.waitFor(() => expect(frames.at(-1)?.event.type).toBe("tool-call"), { timeout: 10_000 });
      expect(frames.slice(1, -1).map(({ event }) => event.delta).join("")).toBe("开始🙂");
      const id = frames.at(-1).event.id;
      const toolIndex = frames.length - 1;
      child.stdin.write(`${JSON.stringify({ version: PROTOCOL_VERSION, type: "tool-result", id, result: { ok: true, code: "created", bytes: 7 } })}\n`);
      expect(await exited).toEqual([0, null]);
      expect(frames.at(-1)?.event.type).toBe("completed");
      const reply = frames.slice(toolIndex + 1, -1);
      expect(reply.length).toBeLessThan(count / 10);
      expect(reply.every(({ event, bytes }) => event.type === "text-delta" && bytes <= 65536)).toBe(true);
      expect(reply.map(({ event }) => event.delta).join("")).toBe(fragment.repeat(count));
    } finally { lines.close(); }
  });

  it("transmits the maximum write payload even when JSON expands each byte sixfold", async () => {
    const source = `import { runWorker } from ${JSON.stringify(new URL("./worker-runtime.mjs", import.meta.url).href)};
      await runWorker({ run: async (_request, _emit, { executeTool, signal }) => {
        const result = await executeTool("write", { path: "control.txt", content: String.fromCharCode(1).repeat(${MAX_TOOL_WRITE_BYTES}) }, signal);
        if (!result.ok) throw new Error("fixture-write");
        return { type: "completed" };
      } });`;
    const child = spawn(process.execPath, ["--input-type=module", "--eval", source], { stdio: ["pipe", "pipe", "pipe"] });
    children.add(child);
    const exited = once(child, "close");
    child.once("close", () => children.delete(child));
    child.stderr.resume();
    const lines = createInterface({ input: child.stdout });
    const frames = [];
    lines.on("line", (line) => frames.push({ event: JSON.parse(line).event, bytes: Buffer.byteLength(line) + 1 }));
    try {
      child.stdin.write(`${JSON.stringify(request(true))}\n`);
      await vi.waitFor(() => expect(frames.at(-1)?.event.type).toBe("tool-call"), { timeout: 10_000 });
      expect(frames[1].bytes).toBeGreaterThan(MAX_TOOL_WRITE_BYTES * 6);
      expect(frames[1].bytes).toBeLessThanOrEqual(MAX_TOOL_CALL_FRAME_BYTES);
      expect(frames[1].event.arguments.content.length).toBe(MAX_TOOL_WRITE_BYTES);
      child.stdin.write(`${JSON.stringify({ version: PROTOCOL_VERSION, type: "tool-result", id: frames[1].event.id, result: { ok: true, code: "created", bytes: MAX_TOOL_WRITE_BYTES } })}\n`);
      expect(await exited).toEqual([0, null]);
      expect(frames.map(({ event }) => event.type)).toEqual(["ready", "tool-call", "completed"]);
    } finally { lines.close(); }
  });

  it.each(["detailed", "metadata", "off"])("isolates safe %s stderr diagnostics from stdout protocol", async (mode) => {
    const source = `import { runWorker } from ${JSON.stringify(new URL("./worker-runtime.mjs", import.meta.url).href)};
      await runWorker({ run: async (request, _emit, { diagnostic }) => {
        console.error("malformed SDK chunk " + request.apiKey);
        console.log("SDK output " + request.apiKey);
        diagnostic("fixture.request", { body: { messages: request.messages, apiKey: request.apiKey } });
        throw new Error("fixture SDK failure " + request.apiKey, { cause: new Error("underlying reason") });
      } });`;
    const child = spawn(process.execPath, ["--input-type=module", "--eval", source], {
      stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ZPET_CHAT_DIAGNOSTICS: mode },
    });
    children.add(child);
    const exited = once(child, "close");
    child.once("close", () => children.delete(child));
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.stdin.write(`${JSON.stringify(request())}\n`);
    expect(await exited).toEqual([1, null]);
    const frames = stdout.trim().split("\n").map((line) => JSON.parse(line));
    expect(frames.map((frame) => frame.version)).toEqual([PROTOCOL_VERSION, PROTOCOL_VERSION]);
    expect(frames.map((frame) => frame.event.type)).toEqual(["ready", "error"]);
    expect(frames[1].event).toEqual({ type: "error", kind: "provider-unavailable" });
    if (mode === "detailed") {
      const diagnostics = stderr.trim().split("\n").map((line) => JSON.parse(line));
      expect(diagnostics.find((event) => event.stage === "fixture.request").detail.body.messages[0].content).toBe("Lifecycle fixture");
      expect(diagnostics.find((event) => event.stage === "worker.exception").detail.error)
        .toMatchObject({ name: "Error", message: "fixture SDK failure [redacted]", cause: { message: "underlying reason" } });
      expect(diagnostics.find((event) => event.stage === "worker.console.error").detail.values).toEqual(["malformed SDK chunk [redacted]"]);
      expect(stderr).not.toContain("fixture-key");
    } else expect(stderr).toBe("");
  });

  it("omits console and exception text for private desktop replies even in detailed mode", async () => {
    const source = `import { runWorker } from ${JSON.stringify(new URL("./worker-runtime.mjs", import.meta.url).href)};
      await runWorker({ run: async (request) => {
        console.error(request.messages[0].content);
        throw new Error(request.messages[0].content);
      } });`;
    const child = spawn(process.execPath, ["--input-type=module", "--eval", source], {
      stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ZPET_CHAT_DIAGNOSTICS: "detailed" },
    });
    children.add(child);
    const exited = once(child, "close");
    child.once("close", () => children.delete(child));
    child.stdout.resume();
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.stdin.write(JSON.stringify({ ...request(), assistantContext: "", touchReply: true }) + "\n");
    expect(await exited).toEqual([1, null]);
    expect(JSON.parse(stderr)).toEqual({ stage: "worker.exception", detail: {} });
  });

  it("parent closure before the first request exits without unhandled errors", async () => {
    const child = spawn(process.execPath, [fileURLToPath(new URL("./worker.mjs", import.meta.url))], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    children.add(child);
    const exited = once(child, "exit");
    child.once("close", () => children.delete(child));
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.stdout.resume();
    child.stdin.end();
    expect(await exited).toEqual([1, null]);
    expect(stderr).toBe("");
  });

  it("completes normally with one terminal frame and a clean exit", async () => {
    const { exited, frames, stderr } = await worker("completed");
    expect(await exited).toEqual([0, null]);
    expect(frames.map((event) => event.type)).toEqual(["ready", "text-delta", "completed"]);
    expect(stderr()).toBe("");
  });

  it.each([false, true])("stdin EOF ends a live request with fileTools=%s and suppresses late work", async (fileTools) => {
    const { child, exited, frames, stderr } = await worker("waiting", fileTools);
    child.stdin.end();
    expect(await exited).toEqual([1, null]);
    expect(frames.map((event) => event.type)).toEqual(["ready", "text-delta"]);
    expect(stderr()).toBe("");
  });

  it("parent loss cancels a pending tool RPC without a second tool or reply", async () => {
    const { child, exited, frames } = await worker("tool", true);
    await vi.waitFor(() => expect(frames[2]?.type).toBe("tool-call"), { timeout: 10_000 });
    child.stdin.end();
    expect(await exited).toEqual([1, null]);
    expect(frames.map((event) => event.type)).toEqual(["ready", "text-delta", "tool-call"]);
  });

  // Windows kill("SIGTERM") is an uncatchable TerminateProcess; the graceful
  // SIGTERM-handler path under test only exists on POSIX.
  it.skipIf(process.platform === "win32").each(["waiting", "hung"])("SIGTERM reclaims a %s executor within the shutdown deadline", async (mode) => {
    const { child, exited, frames, stderr } = await worker(mode);
    child.kill("SIGTERM");
    expect(await exited).toEqual([1, null]);
    expect(frames.map((event) => event.type)).toEqual(["ready", "text-delta"]);
    expect(stderr()).toBe("");
  });

  it("the worker deadline cancels an otherwise silent turn", async () => {
    const { exited, frames, stderr } = await worker("deadline");
    expect(await exited).toEqual([1, null]);
    expect(frames.map((event) => event.type)).toEqual(["ready", "text-delta"]);
    expect(stderr()).toBe("");
  });

  it.skipIf(process.platform === "win32")("an abrupt host exit closes its pipes and reclaims the worker", async () => {
    const parent = spawn(process.execPath, [fileURLToPath(new URL("./fixture-lifecycle-parent.mjs", import.meta.url))], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.add(parent);
    const exited = once(parent, "exit");
    parent.once("close", () => children.delete(parent));
    const frames = [];
    const lines = createInterface({ input: parent.stdout });
    lines.on("line", (line) => frames.push(JSON.parse(line).event));
    let pid;
    try {
      await vi.waitFor(() => expect(frames.at(-1)).toEqual({ type: "text-delta", delta: "started" }), { timeout: 10_000 });
      pid = frames[0].pid;
      expect(pid).toBeGreaterThan(0);
      parent.kill("SIGKILL");
      await exited;
      await vi.waitFor(() => expect(workerReclaimed(pid)).toBe(true), { timeout: 10_000 });
    } finally {
      lines.close();
      if (pid) {
        try { process.kill(pid, "SIGKILL"); } catch { /* Already reaped. */ }
      }
    }
  });
});
