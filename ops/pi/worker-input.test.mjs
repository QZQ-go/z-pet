import { MAX_TOOL_CALLS } from "./agent.mjs";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createWorkerInput } from "./worker-input.mjs";
import { validatePetActionResult, validateToolResult } from "./agent.mjs";
import { MAX_TOOL_READ_BYTES, MAX_TOOL_RESULT_FRAME_BYTES } from "./file-tools.mjs";

const request = (fileTools = true) => ({
  version: 4, assistantContext: "Workspace: /pet-space; permission: approval", fileTools, petFeedback: false, model: "deepseek-flash", apiKey: "test-key", baseUrl: "https://opencode.ai/zen/go/v1",
  messages: [{ role: "user", content: "Create a file." }],
});
const args = { path: "hello.txt", content: "hello" };
const success = { ok: true, code: "created", bytes: 5 };
const reply = (id = "tool-1", result = success) => ({ version: 4, type: "tool-result", id, result });
const send = (input, value) => input.write(`${JSON.stringify(value)}\n`);
const channel = () => {
  const input = new PassThrough();
  const controller = new AbortController();
  const events = [];
  const reader = createWorkerInput(input, controller, async (event) => { events.push(event); });
  return { input, controller, events, reader };
};

describe("Pi private tool RPC input", () => {
  it("reads the initial newline without waiting for EOF and handles the bounded sequential RPC budget", async () => {
    const { input, controller, events, reader } = channel();
    send(input, request());
    expect(await reader.readRequest()).toEqual(request());
    expect(input.readableEnded).toBe(false);
    for (let i = 1; i <= MAX_TOOL_CALLS; i++) {
      const pending = reader.executeTool("create_text_file", args, controller.signal);
      expect(events.at(-1)).toEqual({ type: "tool-call", id: `tool-${i}`, name: "create_text_file", arguments: args });
      send(input, reply(`tool-${i}`));
      expect(await pending).toEqual(success);
    }
    await expect(reader.executeTool("create_text_file", args, controller.signal)).rejects.toThrow("tool-unavailable");
    expect(events).toHaveLength(MAX_TOOL_CALLS);
    reader.dispose();
  });

  it("aborts text-only requests when the parent closes stdin", async () => {
    const { input, controller, reader } = channel();
    input.end(`${JSON.stringify(request(false))}\n`);
    await reader.readRequest();
    await new Promise((resolve) => setImmediate(resolve));
    expect(controller.signal.aborted).toBe(true);
    await expect(reader.executeTool("create_text_file", args, controller.signal)).rejects.toThrow("tool-unavailable");
    reader.dispose();
  });

  it.each(["eof", "abort", "wrong-id", "duplicate", "extra-field", "malformed", "oversized"]) ("aborts pending RPCs on %s", async (mode) => {
    const { input, controller, reader } = channel();
    send(input, request());
    await reader.readRequest();
    const pending = reader.executeTool("create_text_file", args, controller.signal);
    const rejected = expect(pending).rejects.toThrow("tool-unavailable");
    if (mode === "eof") input.end();
    else if (mode === "abort") controller.abort();
    else if (mode === "wrong-id") send(input, reply("tool-2"));
    else if (mode === "duplicate") input.write(`${JSON.stringify(reply())}\n${JSON.stringify(reply())}\n`);
    else if (mode === "extra-field") send(input, { ...reply(), secret: "private" });
    else if (mode === "oversized") input.write("x".repeat(MAX_TOOL_RESULT_FRAME_BYTES + 1));
    else input.write("broken\n");
    await rejected;
    expect(controller.signal.aborted).toBe(true);
    reader.dispose();
  });

  it("rejects unsolicited results, partial initial frames and invalid UTF-8", async () => {
    for (const data of [Buffer.from('{"version":3}'), Buffer.from([0xff, 10])]) {
      const { input, controller, reader } = channel();
      const rejected = expect(reader.readRequest()).rejects.toThrow("worker-input");
      input.end(data);
      await rejected;
      expect(controller.signal.aborted).toBe(true);
      reader.dispose();
    }
    const { input, controller, reader } = channel();
    send(input, request());
    await reader.readRequest();
    send(input, reply());
    expect(controller.signal.aborted).toBe(true);
    reader.dispose();
  });

  it("returns sanitized denials and rejects unexpected result properties and values", async () => {
    for (const code of ["invalid-arguments", "invalid-path", "already-exists", "content-too-large", "cancelled", "io-error", "tool-budget", "unsupported-platform"]) {
      expect(validateToolResult({ ok: false, code })).toEqual({ ok: false, code });
    }
    for (const value of [null, { ...success, bytes: MAX_TOOL_READ_BYTES + 1 }, { ...success, bytes: -1 },
      { ...success, bytes: 1.5 }, { ...success, secret: "/private" }, { ok: false, code: "PRIVATE/error" },
      { ok: false, code: "already-exists", bytes: 0 }, { ok: "true", code: "created", bytes: 5 }]) {
      expect(() => validateToolResult(value)).toThrow("invalid-tool-result");
    }
    const { input, controller, reader } = channel();
    send(input, request());
    await reader.readRequest();
    const pending = reader.executeTool("create_text_file", args, controller.signal);
    send(input, reply("tool-1", { ok: false, code: "already-exists" }));
    expect(await pending).toEqual({ ok: false, code: "already-exists" });
    reader.dispose();
  });

  it("accepts a near-limit escaped result with room for the native RPC envelope", async () => {
    const { input, controller, reader } = channel();
    send(input, request());
    await reader.readRequest();
    const pending = reader.executeTool("read", { path: "data.json" }, controller.signal);
    const result = { ok: true, code: "read", content: "\u0001".repeat(10900), bytes: 10900 };
    const encoded = JSON.stringify(reply("tool-1", result));
    expect(Buffer.byteLength(encoded)).toBeGreaterThan(64 * 1024 - 256);
    send(input, reply("tool-1", result));
    await expect(pending).resolves.toEqual(result);
    expect(controller.signal.aborted).toBe(false);
    reader.dispose();
  });

  it("routes pet action RPCs with a separate strict result contract", async () => {
    const { input, controller, events, reader } = channel();
    const action = { actionToken: "expression-happy", emotion: "happy" };
    send(input, { ...request(false), petFeedback: true });
    await reader.readRequest();
    const pending = reader.executeTool("suggest_pet_action", action, controller.signal);
    expect(events).toEqual([{ type: "tool-call", id: "tool-1", name: "suggest_pet_action", arguments: action }]);
    send(input, reply("tool-1", { ok: true, code: "accepted" }));
    await expect(pending).resolves.toEqual({ ok: true, code: "accepted" });
    expect(validatePetActionResult({ ok: false, code: "rejected" })).toEqual({ ok: false, code: "rejected" });
    expect(() => validatePetActionResult({ ok: true, code: "created", path: "/private" })).toThrow();
    reader.dispose();
  });
});
