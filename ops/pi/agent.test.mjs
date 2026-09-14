import { describe, expect, it, vi } from "vitest";
import { boundedResponse, MAX_RESPONSE_BYTES, runTurn, validatePetActionArguments, validateRequest } from "./agent.mjs";

const input = () => ({
  version: 3, fileTools: false, petFeedback: false, model: "deepseek-flash", apiKey: "test-key", baseUrl: "https://opencode.ai/zen/go/v1",
  messages: [{ role: "system", content: "Persona" }, { role: "user", content: "Earlier" },
    { role: "assistant", content: "History" }, { role: "user", content: "Hello" }],
});
const delta = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`;
const done = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const response = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const toolInput = () => ({ ...input(), fileTools: true });
const toolResponse = (calls = [{ name: "create_text_file", arguments: JSON.stringify({ filename: "hello.txt", content: "hello" }) }], finish = "tool_calls") => {
  const tool_calls = calls.map((call, index) => ({ index, id: `provider-call-${index}`, type: "function", function: call }));
  return response(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls }, finish_reason: null }] })}\n\n`
    + `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`);
};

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
    for (const patch of [{ version: 2 }, { fileTools: undefined }, { petFeedback: undefined }, { extra: true }, { model: "other" }, { baseUrl: "https://example.com" }, { apiKey: "" },
      { messages: [{ role: "tool", content: "result" }] }, { messages: [{ role: "user", content: [{ type: "image" }] }] },
      { messages: [{ role: "user", content: "x".repeat(512 * 1024) }] }]) {
      expect(() => validateRequest({ ...input(), ...patch })).toThrow("invalid-request");
    }
  });

  it("runs a registered tool through Pi and feeds its result into the final model reply", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.tools[0].function.name).toBe("create_text_file");
      if (fetchImpl.mock.calls.length === 1) {
        expect(body.messages[0].content).toContain("Desktop/z-pet-pi-test");
        return toolResponse();
      }
      expect(body.messages.at(-1)).toMatchObject({ role: "tool", content: '{"ok":true,"code":"created","bytes":5}' });
      return response(delta("Created after tool result.") + done);
    });
    expect(await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).toEqual({ type: "completed" });
    expect(executeTool.mock.calls[0][0]).toBe("create_text_file");
    expect(executeTool.mock.calls[0][1]).toEqual({ filename: "hello.txt", content: "hello" });
    expect(executeTool.mock.calls[0][2]).toBeInstanceOf(AbortSignal);
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns a denied broker result to the model without claiming a successful tool", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      if (fetchImpl.mock.calls.length === 1) return toolResponse();
      expect(JSON.parse(init.body).messages.at(-1)).toMatchObject({ role: "tool", content: "already-exists" });
      return response(delta("The existing file was not overwritten.") + done);
    });
    const executeTool = vi.fn(async () => ({ ok: false, code: "already-exists" }));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("completed");
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["unknown tool", [{ name: "shell", arguments: "{}" }], "tool_calls"],
    ["truncated JSON", [{ name: "create_text_file", arguments: '{"filename":"hello.txt","content":"hello"' }], "tool_calls"],
    ["truncated message", [{ name: "create_text_file", arguments: '{"filename":"hello.txt","content":"hello"}' }], "length"],
    ["coerced arguments", [{ name: "create_text_file", arguments: '{"filename":"hello.txt","content":123}' }], "tool_calls"],
    ["extra arguments", [{ name: "create_text_file", arguments: '{"filename":"hello.txt","content":"hello","path":"/tmp"}' }], "tool_calls"],
  ])("rejects %s before any broker call and does not enter a loop", async (_label, calls, finish) => {
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async () => toolResponse(calls, finish));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("caps calls at three and gives the fourth model turn no tool capability", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const fetchImpl = vi.fn(async (_url, init) => {
      if (fetchImpl.mock.calls.length <= 3) return toolResponse();
      expect(JSON.parse(init.body).tools ?? []).toEqual([]);
      return response(delta("Finished three files.") + done);
    });
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("completed");
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(executeTool).toHaveBeenCalledTimes(3);
  });

  it("rejects an over-budget batch and an unsolicited fourth-turn tool", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "created", bytes: 5 }));
    const fetchImpl = vi.fn(async () => toolResponse());
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool })).type).toBe("error");
    expect(executeTool).toHaveBeenCalledTimes(3);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    executeTool.mockClear();
    const calls = Array.from({ length: 4 }, () => ({ name: "create_text_file", arguments: '{"filename":"hello.txt","content":"hello"}' }));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl: async () => toolResponse(calls), executeTool })).type).toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });

  it("does not accept pre-tool text in place of a final assistant reply", async () => {
    let first = true;
    const fetchImpl = async () => {
      if (!first) return response(done);
      first = false;
      return response(delta("I will create it.") + await toolResponse().text());
    };
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool: async () => ({ ok: true, code: "created", bytes: 5 }) })).type).toBe("error");
  });

  it("cancels before execution and while the broker is pending", async () => {
    const controller = new AbortController();
    controller.abort();
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async () => toolResponse());
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool, signal: controller.signal })).type).toBe("error");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(executeTool).not.toHaveBeenCalled();
    const pendingController = new AbortController();
    const pendingTool = vi.fn((_name, _args, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("private failure")), { once: true });
      pendingController.abort();
    }));
    expect((await runTurn(toolInput(), () => {}, { fetchImpl, executeTool: pendingTool, signal: pendingController.signal })).type).toBe("error");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(pendingTool).toHaveBeenCalledTimes(1);
  });

  it("registers one strict pet action tool independently from file work", async () => {
    const action = { actionToken: "expression-happy", emotion: "happy", intensity: "medium", confidence: 0.9 };
    const executeTool = vi.fn(async () => ({ ok: true, code: "accepted" }));
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect((body.tools ?? []).map((tool) => tool.function.name)).toEqual(fetchImpl.mock.calls.length === 1
        ? ["suggest_pet_action"]
        : []);
      if (fetchImpl.mock.calls.length === 1) {
        return toolResponse([{ name: "suggest_pet_action", arguments: JSON.stringify(action) }]);
      }
      return response(delta("Done.") + done);
    });

    expect(await runTurn({ ...input(), petFeedback: true }, () => {}, { fetchImpl, executeTool }))
      .toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledWith("suggest_pet_action", action, expect.any(AbortSignal));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed or unknown pet actions before host execution", async () => {
    for (const value of [
      {},
      { actionToken: "working" },
      { actionToken: "expression-happy", durationHintMs: 10001 },
      { actionToken: "expression-happy", path: "/private" },
    ]) {
      expect(() => validatePetActionArguments(value)).toThrow("invalid-pet-action");
    }
    const executeTool = vi.fn();
    const fetchImpl = vi.fn(async () => toolResponse([{
      name: "suggest_pet_action",
      arguments: JSON.stringify({ actionToken: "working" }),
    }]));
    expect((await runTurn({ ...input(), petFeedback: true }, () => {}, { fetchImpl, executeTool })).type)
      .toBe("error");
    expect(executeTool).not.toHaveBeenCalled();
  });
});
