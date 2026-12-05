import { MAX_TOOL_CALLS, MAX_IMAGE_DATA_CHARS, MAX_REQUEST_BYTES, MAX_REQUEST_LINE_BYTES } from "./agent.mjs";
import { PROTOCOL_VERSION } from "./agent.mjs";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createWorkerInput } from "./worker-input.mjs";
import { validatePetActionResult, validateToolResult } from "./agent.mjs";
import { MAX_TOOL_READ_BYTES, MAX_TOOL_RESULT_FRAME_BYTES } from "./file-tools.mjs";

const request = (fileTools = true) => ({
  version: PROTOCOL_VERSION, assistantContext: "Workspace: /pet-space; permission: approval", fileTools, webSearch: false, petFeedback: false, appTools: false, model: "deepseek-flash", apiKey: "test-key", baseUrl: "https://opencode.ai/inference/go/openai/v1",
  messages: [{ role: "user", content: "Create a file." }],
});
const args = { path: "hello.txt", content: "hello" };
const success = { ok: true, code: "created", bytes: 5 };
const PNG_DATA = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yNH8AAAAASUVORK5CYII=";
const imageResult = { ok: true, code: "viewed", path: "a.png", mimeType: "image/png", hash: "a".repeat(64), bytes: 77, width: 1, height: 1 };
const reply = (id = "tool-1", result = success) => ({ version: PROTOCOL_VERSION, type: "tool-result", id, result });
const send = (input, value) => input.write(`${JSON.stringify(value)}\n`);
const channel = () => {
  const input = new PassThrough();
  const controller = new AbortController();
  const events = [];
  const reader = createWorkerInput(input, controller, async (event) => { events.push(event); });
  return { input, controller, events, reader };
};

describe("Pi private tool RPC input", () => {
  it("keeps the worker alive after native hatch status returns all eleven fields", async () => {
    const { input, controller, events, reader } = channel();
    send(input, { ...request(false), appTools: true });
    await reader.readRequest();
    const task = {
      taskId: "hatch-abc123", status: "running", phase: "generate", petName: "小宠",
      interaction: null, progress: { stage: "generate" }, failure: null,
      artifact: { kind: "zpet-package", available: false, hasPreview: false },
      availableImages: [], availableImagesTruncated: false, retryActions: [],
    };
    const status = { ok: true, code: "ok", task };
    const pending = reader.executeTool("pet_hatch_status", { taskId: task.taskId }, controller.signal);
    send(input, reply("tool-1", status));
    await expect(pending).resolves.toEqual(status);
    expect(controller.signal.aborted).toBe(false);

    const cancelled = { ok: true, code: "ok", task: { ...task, status: "cancelled", phase: "cleanup",
      retryActions: [{ id: "resume-submission:idle:main", kind: "resume-submission", slotId: "idle:main" }],
    } };
    const next = reader.executeTool("pet_hatch_cancel", { taskId: task.taskId }, controller.signal);
    send(input, reply("tool-2", cancelled));
    await expect(next).resolves.toEqual(cancelled);
    expect(controller.signal.aborted).toBe(false);
    expect(events.map((event) => event.name)).toEqual(["pet_hatch_status", "pet_hatch_cancel"]);
    reader.dispose();
  });

  it("still closes the worker on a hatch retry result leaking provider fields", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(false), appTools: true });
    await reader.readRequest();
    const pending = reader.executeTool("pet_hatch_status", { taskId: "hatch-abc123" }, controller.signal);
    send(input, reply("tool-1", { ok: true, code: "ok", task: {
      taskId: "hatch-abc123", status: "cancelled", phase: "cleanup",
      retryActions: [{ id: "resume-submission:idle:main", kind: "resume-submission", slotId: "idle:main", providerJobId: "private-job" }],
    } }));
    await expect(pending).rejects.toThrow("tool-unavailable");
    expect(controller.signal.aborted).toBe(true);
    reader.dispose();
  });

  it("returns allowlisted image failures without pixels and accepts only matching successful pixel frames", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(), imageTools: true });
    await reader.readRequest();

    const failed = { ok: false, code: "permission-denied" };
    const denied = reader.executeTool("view_image", { path: "a.png" }, controller.signal);
    send(input, reply("tool-1", failed));
    await expect(denied).resolves.toEqual(failed);

    const viewed = reader.executeTool("view_image", { path: "a.png" }, controller.signal);
    send(input, { ...reply("tool-2", imageResult), image: { mimeType: "image/png", data: PNG_DATA } });
    await expect(viewed).resolves.toEqual({ result: imageResult, image: { mimeType: "image/png", data: PNG_DATA } });
    expect(controller.signal.aborted).toBe(false);
    reader.dispose();
  });

  it.each([
    ["success without pixels", reply("tool-1", imageResult)],
    ["failed result with pixels", { ...reply("tool-1", { ok: false, code: "not-found" }), image: { mimeType: "image/png", data: PNG_DATA } }],
    ["string ok with failure code", reply("tool-1", { ok: "false", code: "not-found" })],
    ["null ok with failure code", reply("tool-1", { ok: null, code: "not-found" })],
    ["numeric ok with failure code", reply("tool-1", { ok: 0, code: "not-found" })],
    ["mime mismatch", { ...reply("tool-1", imageResult), image: { mimeType: "image/jpeg", data: PNG_DATA } }],
    ["invalid base64", { ...reply("tool-1", imageResult), image: { mimeType: "image/png", data: "AA==!" } }],
    ["cancelled as a recoverable result", reply("tool-1", { ok: false, code: "cancelled" })],
  ])("terminates malformed image tool results (%s)", async (_name, frame) => {
    const { input, controller, reader } = channel();
    send(input, { ...request(), imageTools: true });
    await reader.readRequest();
    const pending = reader.executeTool("view_image", { path: "a.png" }, controller.signal);
    send(input, frame);
    await expect(pending).rejects.toThrow("tool-unavailable");
    expect(controller.signal.aborted).toBe(true);
    reader.dispose();
  });

  it("keeps analysis text-only and rejects pixels on an analyze_image result", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(), imageAnalysis: true });
    await reader.readRequest();
    const pending = reader.executeTool("analyze_image", { path: "a.png", prompt: "describe" }, controller.signal);
    send(input, { ...reply("tool-1", { ...imageResult, code: "analyzed", analysis: "A pixel." }), image: { mimeType: "image/png", data: PNG_DATA } });
    await expect(pending).rejects.toThrow("tool-unavailable");
    expect(controller.signal.aborted).toBe(true);
    reader.dispose();
  });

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

  it("admits an image-bearing request line above the text budget but below the image ceiling", async () => {
    const { input, reader } = channel();
    const imageRequest = {
      ...request(false),
      providerId: "anthropic",
      messages: [{ role: "user", content: "describe", parts: [
        { type: "text", text: "describe" },
        { type: "image", mimeType: "image/png", data: "A".repeat(600 * 1024) },
      ] }],
    };
    const line = `${JSON.stringify(imageRequest)}\n`;
    expect(line.length).toBeGreaterThan(MAX_REQUEST_BYTES);
    expect(line.length).toBeLessThan(MAX_REQUEST_LINE_BYTES);
    input.write(line);
    const validated = await reader.readRequest();
    expect(validated.messages[0].parts).toHaveLength(2);
    // The image ceiling itself still bounds the input: exceeding every allowed
    // image budget fails the stream instead of buffering unbounded input.
    const oversized = `${JSON.stringify({ ...imageRequest, messages: [{ role: "user", content: "", parts: [
      { type: "image", mimeType: "image/png", data: "A".repeat(MAX_IMAGE_DATA_CHARS) },
      { type: "image", mimeType: "image/png", data: "A".repeat(MAX_IMAGE_DATA_CHARS) },
      { type: "image", mimeType: "image/png", data: "A".repeat(MAX_IMAGE_DATA_CHARS) },
      { type: "image", mimeType: "image/png", data: "A".repeat(MAX_IMAGE_DATA_CHARS) },
      { type: "image", mimeType: "image/png", data: "A".repeat(MAX_IMAGE_DATA_CHARS) },
    ] }] })}\n`;
    expect(oversized.length).toBeGreaterThan(MAX_REQUEST_LINE_BYTES);
    input.write(oversized);
    await new Promise((resolve) => setImmediate(resolve));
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

  it("accepts generated AI connection identities up to the native byte limit", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(false), appTools: true });
    await reader.readRequest();
    const pending = reader.executeTool("ai_connection_list", {}, controller.signal);
    const connection = {
      connectionId: "界".repeat(170) + "ok",
      name: "Hosted QA", provider: "openai-compatible", defaultModel: null,
      credentialPresent: true, available: true, reason: null,
    };
    const result = { ok: true, code: "ok", connections: [connection] };
    send(input, reply("tool-1", result));
    await expect(pending).resolves.toEqual(result);
    expect(controller.signal.aborted).toBe(false);
    const rejected = reader.executeTool("ai_connection_list", {}, controller.signal);
    send(input, reply("tool-2", { ...result, connections: [{ ...connection, connectionId: connection.connectionId + "!" }] }));
    await expect(rejected).rejects.toThrow("tool-unavailable");
    reader.dispose();
  });
});


describe("search tool RPC", () => {
  it("routes the strict search result independently of file tools and applies its eight-call budget", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(false), webSearch: true });
    await reader.readRequest();
    const result = { ok: true, code: "ok", provider: "exa", query: "Tauri", content: "excerpt", sources: [{ title: "Tauri", url: "https://v2.tauri.app/" }], truncated: false, retrievedAt: 1 };
    for (let i = 1; i <= 8; i++) {
      const pending = reader.executeTool("web_search", { query: "Tauri" }, controller.signal);
      send(input, reply(`tool-${i}`, result));
      expect(await pending).toEqual(result);
    }
    await expect(reader.executeTool("web_search", { query: "Tauri" }, controller.signal)).rejects.toThrow("tool-unavailable");
    reader.dispose();
  });

  it("rejects a search result carrying an unexpected upstream payload", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(), webSearch: true });
    await reader.readRequest();
    const pending = reader.executeTool("web_search", { query: "Tauri" }, controller.signal);
    send(input, reply("tool-1", { ok: false, code: "search-unavailable", rawBody: "private" }));
    await expect(pending).rejects.toThrow("tool-unavailable");
    expect(controller.signal.aborted).toBe(true);
    reader.dispose();
  });

  it("shares the total work budget with file operations", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(), webSearch: true });
    await reader.readRequest();
    for (let i = 1; i <= MAX_TOOL_CALLS; i++) {
      const pending = reader.executeTool("create_text_file", args, controller.signal);
      send(input, reply(`tool-${i}`));
      await pending;
    }
    await expect(reader.executeTool("web_search", { query: "Tauri" }, controller.signal)).rejects.toThrow("tool-unavailable");
    reader.dispose();
  });
});

describe("app tool RPC", () => {
  const capabilities = {
    ok: true, code: "ok", toolVersion: 12, appVersion: "0.2.4", platform: "darwin",
    capabilities: Array.from({ length: 64 }, (_, index) => ({
      name: `capability_${index}`, permissions: "read-only", sideEffects: "none",
      available: true, reason: null, userChoice: false, reversible: true,
    })),
  };

  it("routes app tool RPCs with their own result contract and budget", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(false), appTools: true });
    await reader.readRequest();
    const pending = reader.executeTool("app_list_capabilities", {}, controller.signal);
    send(input, reply("tool-1", capabilities));
    expect(await pending).toEqual(capabilities);
    // File tools stay disabled for an app-only request.
    await expect(reader.executeTool("create_text_file", args, controller.signal)).rejects.toThrow("tool-unavailable");
    reader.dispose();
  });

  it("rejects capability lists that exceed the manifest entry limit", async () => {
    const { input, controller, reader } = channel();
    send(input, { ...request(false), appTools: true });
    await reader.readRequest();
    const pending = reader.executeTool("app_list_capabilities", {}, controller.signal);
    send(input, reply("tool-1", { ...capabilities, capabilities: [...capabilities.capabilities, {
      ...capabilities.capabilities[0], name: "capability_over_limit",
    }] }));
    await expect(pending).rejects.toThrow("tool-unavailable");
    expect(controller.signal.aborted).toBe(true);
    reader.dispose();
  });

  it("rejects app tool RPCs when appTools is disabled and fails on unexpected payload fields", async () => {
    const { input, controller, reader } = channel();
    send(input, request());
    await reader.readRequest();
    await expect(reader.executeTool("app_list_capabilities", {}, controller.signal)).rejects.toThrow("tool-unavailable");
    const { input: on, controller: enabled, reader: open } = channel();
    send(on, { ...request(false), appTools: true });
    await open.readRequest();
    const pending = open.executeTool("suite_list", {}, enabled.signal);
    send(on, reply("tool-1", { ok: true, code: "ok", suites: [], preferences: "private" }));
    await expect(pending).rejects.toThrow("tool-unavailable");
    expect(enabled.signal.aborted).toBe(true);
    reader.dispose();
    open.dispose();
  });
});
