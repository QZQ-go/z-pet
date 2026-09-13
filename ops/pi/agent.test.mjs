import { describe, expect, it, vi } from "vitest";
import { boundedResponse, MAX_RESPONSE_BYTES, runTurn, validateRequest } from "./agent.mjs";

const input = () => ({
  version: 1, model: "deepseek-flash", apiKey: "test-key", baseUrl: "https://opencode.ai/zen/go/v1",
  messages: [{ role: "system", content: "Persona" }, { role: "user", content: "Earlier" },
    { role: "assistant", content: "History" }, { role: "user", content: "Hello" }],
});
const delta = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`;
const done = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const response = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });

describe("Pi experiment", () => {
  it("uses the real Pi agent and provider SDK with persona, history and Go headers", async () => {
    const events = [];
    const fetchImpl = vi.fn(async (url, init) => {
      expect(String(url)).toBe(`${input().baseUrl}/chat/completions`);
      const headers = new Headers(init.headers);
      expect(headers.get("authorization")).toBe("Bearer test-key");
      expect(headers.get("x-opencode-session")).toBe("z-pet");
      const body = JSON.parse(init.body);
      expect(body.model).toBe("deepseek-flash");
      expect(body.messages.map((message) => message.content)).toEqual(["Persona", "Earlier", "History", "Hello"]);
      expect(body.tools).toBeUndefined();
      return response(delta("hello") + delta("hello") + done);
    });
    expect(await runTurn(input(), (event) => events.push(event), { fetchImpl })).toEqual({ type: "completed" });
    expect(events).toEqual([{ type: "text-delta", delta: "hello" }, { type: "text-delta", delta: "hello" }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each(["", delta("partial"), "data: broken\n\n", done])("rejects empty, truncated or malformed streams: %s", async (body) => {
    expect(await runTurn(input(), () => {}, { fetchImpl: async () => response(body) })).toEqual({ type: "error", kind: "provider-unavailable" });
  });

  it.each([[401, "invalid-credential"], [403, "invalid-credential"], [404, "model-unavailable"], [429, "rate-limited"], [500, "provider-unavailable"]])("sanitizes HTTP %i errors without retries", async (status, kind) => {
    const fetchImpl = vi.fn(async () => new Response("private provider details and test-key", { status }));
    expect(await runTurn(input(), () => {}, { fetchImpl })).toEqual({ type: "error", kind, status });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("delivers the first delta before completion and aborts a silent response", async () => {
    const controller = new AbortController();
    let cancelled = false;
    let first;
    const firstDelta = new Promise((resolve) => { first = resolve; });
    const fetchImpl = async (_url, init) => response(new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode(delta("first")));
        init.signal.addEventListener("abort", () => { cancelled = true; stream.error(new Error("aborted")); });
      },
    }));
    const run = runTurn(input(), () => first(), { signal: controller.signal, fetchImpl });
    await firstDelta;
    controller.abort();
    expect((await run).type).toBe("error");
    expect(cancelled).toBe(true);
  });

  it("bounds raw response bodies before SDK parsing", async () => {
    let cancelled = false;
    const raw = new Response(new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(1024)); },
      cancel() { cancelled = true; },
    }));
    await expect((await boundedResponse(raw, 2048)).text()).rejects.toThrow("response-budget");
    expect(cancelled).toBe(true);
    expect(MAX_RESPONSE_BYTES).toBe(4 * 1024 * 1024);
  });

  it("splits large Unicode deltas into valid independent IPC strings", async () => {
    const text = "x".repeat(4095) + String.fromCodePoint(0x1f600) + "y".repeat(10000);
    const events = [];
    expect((await runTurn(input(), (event) => events.push(event), { fetchImpl: async () => response(delta(text) + done) })).type).toBe("completed");
    expect(events.map((event) => event.delta).join("")).toBe(text);
    expect(events.every((event) => event.delta.isWellFormed() && event.delta.length <= 4096)).toBe(true);
  });

  it("does not execute unsolicited tools or make a second model call", async () => {
    const body = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "shell", arguments: '{}' } }] }, finish_reason: null }] })}\n\n`
      + 'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n';
    const fetchImpl = vi.fn(async () => response(body));
    expect((await runTurn(input(), () => {}, { fetchImpl })).type).toBe("error");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects unsupported protocols, endpoints, images, roles and request budgets", () => {
    for (const patch of [{ version: 2 }, { model: "other" }, { baseUrl: "https://example.com" }, { apiKey: "" },
      { messages: [{ role: "tool", content: "result" }] }, { messages: [{ role: "user", content: [{ type: "image" }] }] },
      { messages: [{ role: "user", content: "x".repeat(512 * 1024) }] }]) {
      expect(() => validateRequest({ ...input(), ...patch })).toThrow("invalid-request");
    }
  });
});
