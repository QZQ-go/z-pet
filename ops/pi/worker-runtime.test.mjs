import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

// Spawning the checkout worker resolves the full Pi SDK from node_modules
// (~650ms idle on Windows), so 1s waitFor defaults flake under suite load.
vi.setConfig({ testTimeout: 15_000 });

const children = new Set();
const request = (fileTools = false) => ({
  version: 4, assistantContext: "Workspace: /pet-space; permission: approval", fileTools, petFeedback: false, model: "deepseek-flash", apiKey: "fixture-key", baseUrl: "https://opencode.ai/zen/go/v1",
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
  await vi.waitFor(() => expect(frames[0]).toMatchObject({ type: "ready", sdk: "0.85.1", node: process.versions.node }), { timeout: 10_000 });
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
      await vi.waitFor(() => expect(frames.at(-1)).toEqual({ type: "text-delta", delta: "started" }));
      pid = frames[0].pid;
      expect(pid).toBeGreaterThan(0);
      parent.kill("SIGKILL");
      await exited;
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 2000 });
    } finally {
      lines.close();
      if (pid) {
        try { process.kill(pid, "SIGKILL"); } catch { /* Already reaped. */ }
      }
    }
  });
});
