import { describe, expect, it, vi } from "vitest";
import probeBudget from "../../src/ai/ai-connection-probe-budget.json" with { type: "json" };
import { runTurn, validateRequest } from "./agent.mjs";
import { PROTOCOL_VERSION } from "./agent.mjs";
import { runProbe } from "./probe-worker.mjs";
import { resolveAuthStatusWithPi } from "./auth-status-worker.mjs";
import { getBuiltinCatalogData } from "./model-catalog-dev.mjs";
import { resolveCatalogModelMetadata } from "./model-catalog-runtime.mjs";
import { createDiagnosticWriter } from "./diagnostics.mjs";
import { responseEvent, responsesTextStream, responsesToolStream } from "./responses-fixture.mjs";

const input = (patch = {}) => ({
  version: PROTOCOL_VERSION, providerId: "openai", servicePresetId: "openai", apiFormat: "openai-responses",
  model: "fixture-exact-model", apiKey: "sk-fixture-key", baseUrl: "https://api.openai.com/v1",
  assistantContext: "", fileTools: false, webSearch: false, petFeedback: false, appTools: false,
  messages: [{ role: "system", content: "Pet persona" }, { role: "user", content: "Earlier" },
    { role: "assistant", content: "History" }, { role: "user", content: "Hello" }], ...patch,
});
const probe = (patch = {}) => ({ version: 7, requestId: "responses-probe", operation: "probe",
  providerId: "openai", servicePresetId: "openai", apiFormat: "openai-responses",
  baseURL: "https://api.openai.com/v1", model: "fixture-exact-model", apiKey: "sk-fixture-key", ...patch });
const response = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });

describe("Pi Responses text slice", () => {
  it.each([
    ["openai", "openai", "https://api.openai.com/v1"],
    ["openrouter", "openrouter", "https://openrouter.ai/api/v1"],
    ["openai-compatible", "custom-openai-compatible", "https://custom.example/exact/v1"],
    ["openai-compatible", "xai", "https://api.x.ai/v1"],
  ])("runs %s/%s through the real Responses API with exact connection identity", async (providerId, servicePresetId, baseUrl) => {
    const events = [];
    const fetchImpl = vi.fn(async (url, init) => {
      expect(String(url)).toBe(`${baseUrl}/responses`);
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer sk-fixture-key");
      const body = JSON.parse(init.body);
      expect(body).toMatchObject({ model: "fixture-exact-model", max_output_tokens: 120, stream: true, store: false });
      expect(body.input.map((message) => typeof message.content === "string" ? message.content : message.content.map((part) => part.text).join(""))).toEqual(["Pet persona", "Earlier", "History", "Hello"]);
      expect(body.tools).toBeUndefined();
      return response(responsesTextStream("Hello 😊"));
    });
    expect(await runTurn(input({ providerId, servicePresetId, baseUrl, maxOutputTokens: 120 }), (event) => events.push(event), { fetchImpl })).toEqual({ type: "completed" });
    expect(events).toEqual([{ type: "text-delta", delta: "Hello 😊" }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps an explicit OpenAI Chat override on Chat", async () => {
    const fetchImpl = vi.fn(async (url) => {
      expect(String(url)).toBe("https://api.openai.com/v1/chat/completions");
      return response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    });
    expect(await runTurn(input({ apiFormat: "openai-chat-completions" }), () => {}, { fetchImpl })).toEqual({ type: "completed" });
  });

  it("leaves reasoning selection on the OpenAI model default in Auto", async () => {
    const catalogData = getBuiltinCatalogData(["openai"]);
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.reasoning).toBeUndefined();
      expect(body.max_output_tokens).toBe(128000);
      return response(responsesTextStream("Auto response."));
    });

    expect(await runTurn(input({ model: "gpt-5.2" }), () => {}, { fetchImpl, catalogData }))
      .toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("maps an explicitly supported Responses effort to the final request body", async () => {
    const catalogData = getBuiltinCatalogData(["openai"]);
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.reasoning).toEqual({ effort: "medium", summary: "auto" });
      expect(body.include).toContain("reasoning.encrypted_content");
      return response(responsesTextStream("Reasoned response."));
    });

    await expect(runTurn(input({ model: "gpt-5-mini" }), () => {}, {
      fetchImpl,
      catalogData,
      reasoning: "medium",
    })).resolves.toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects an unsupported Responses effort before network access", async () => {
    const catalogData = getBuiltinCatalogData(["openai"]);
    const fetchImpl = vi.fn();

    await expect(runTurn(input({ model: "gpt-5-mini" }), () => {}, {
      fetchImpl,
      catalogData,
      reasoning: "xhigh",
    })).resolves.toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["none", "optional"])("keeps custom %s Responses keyless despite ambient credentials", async (credentialPolicy) => {
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "ambient-must-not-send";
    try {
      const fetchImpl = vi.fn(async (_url, init) => {
        expect(new Headers(init.headers).get("authorization")).toBeNull();
        expect(JSON.parse(init.body).max_output_tokens).toBe(16);
        return response(responsesTextStream("ok"));
      });
      await expect(runProbe(probe({ providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", credentialPolicy, apiKey: credentialPolicy === "none" ? "ignored-synthetic-key" : "" }), { fetchImpl })).resolves.toEqual({ status: "completed", hasAssistantText: true });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    }
  });

  it("enforces the required credential before network and never raises a caller budget below 16", async () => {
    const fetchImpl = vi.fn();
    await expect(runProbe(probe({ apiKey: "" }), { fetchImpl })).rejects.toThrow("missing-credential");
    expect(await runTurn(input({ maxOutputTokens: 15 }), () => {}, { fetchImpl })).toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).not.toHaveBeenCalled();
    // The openai preset stays on OpenAI protocols; anthropic-messages belongs to the P3 slice.
    expect(() => validateRequest(input({ providerId: "anthropic", apiFormat: "anthropic-messages" }))).not.toThrow();
    expect(await runTurn(input({ providerId: "anthropic", apiFormat: "anthropic-messages" }), () => {}, { fetchImpl }))
      .toEqual({ type: "error", kind: "provider-mismatch" });
  });

  it.each(["completed", "incomplete"])("accepts the existing %s probe terminal only with visible assistant text", async (status) => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.max_output_tokens).toBe(16);
      expect(body.tools).toBeUndefined();
      expect(body.input).toHaveLength(1);
      return response(responsesTextStream("ok", { status, reason: status === "incomplete" ? "max_output_tokens" : undefined }));
    });
    await expect(runProbe(probe(), { fetchImpl })).resolves.toEqual({ status: "completed", hasAssistantText: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["empty", responsesTextStream("")],
    ["truncated stream", responsesTextStream("partial", { omitTerminal: true })],
    ["filtered", responsesTextStream("partial", { status: "incomplete", reason: "content_filter" })],
    ["queued", responsesTextStream("partial", { status: "queued" })],
    ["in progress", responsesTextStream("partial", { status: "in_progress" })],
    ["missing status", responsesTextStream("partial", { status: null })],
    ["mismatched event", responsesTextStream("partial", { status: "incomplete", reason: "max_output_tokens" }).replace('response.incomplete', 'response.completed')],
    ["event after done", responsesTextStream("ok") + responseEvent({ type: "response.output_text.delta", output_index: 0, delta: "late" })],
    ["duplicate done", responsesTextStream("ok") + responseEvent({ type: "response.completed", response: { status: "completed", output: [] } })],
    ["error", responseEvent({ type: "response.failed", response: { status: "failed", error: { code: "rejected", message: "private" } } })],
    ["completed with error", responseEvent({ type: "response.completed", response: { status: "completed", error: { code: "rejected" }, output_text: "partial" } })],
    ["refusal", responseEvent({ type: "response.completed", response: { status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "refusal", refusal: "No" }] }] } })],
    ["user echo", responseEvent({ type: "response.completed", response: { status: "completed", output: [{ type: "message", role: "user", content: [{ type: "output_text", text: "echo" }] }] } })],
    ["reasoning only", responseEvent({ type: "response.completed", response: { status: "completed", output: [{ type: "reasoning", content: [{ type: "output_text", text: "thinking" }] }] } })],
    ["unsolicited tool", responsesToolStream("suggest_pet_action", { actionToken: "expression-happy" })],
  ])("rejects %s without replay", async (_label, body) => {
    const fetchImpl = vi.fn(async () => response(body));
    await expect(runProbe(probe(), { fetchImpl })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("cancels a stalled Responses stream without replay", async () => {
    const controller = new AbortController();
    let cancelObserved = false;
    let firstDelta;
    const received = new Promise((resolve) => { firstDelta = resolve; });
    const fetchImpl = vi.fn(async (_url, init) => response(new ReadableStream({ start(stream) {
      stream.enqueue(new TextEncoder().encode(responsesTextStream("first", { omitTerminal: true })));
      init.signal.addEventListener("abort", () => { cancelObserved = true; stream.error(new Error("cancelled")); });
    } })));
    const running = runTurn(input(), firstDelta, { signal: controller.signal, fetchImpl });
    await received; controller.abort();
    expect((await running).type).toBe("error");
    expect(cancelObserved).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("preserves the bounded pet feedback tool and persona in Responses", async () => {
    const executeTool = vi.fn(async () => ({ ok: true, code: "accepted" }));
    const events = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(JSON.stringify(body.input)).toContain("Pet persona");
      if (fetchImpl.mock.calls.length === 1) {
        expect(body.tools.map((tool) => tool.name)).toEqual(["suggest_pet_action"]);
        return response(responsesToolStream("suggest_pet_action", { actionToken: "expression-happy", emotion: "happy" }));
      }
      expect(body.tools).toBeUndefined();
      expect(body.input.some((item) => item.type === "function_call_output" && item.output.includes("accepted"))).toBe(true);
      return response(responsesTextStream("Happy 😊"));
    });
    expect(await runTurn(input({ petFeedback: true }), (event) => events.push(event), { executeTool, fetchImpl })).toEqual({ type: "completed" });
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(events.map((event) => event.delta).join("")).toBe("Happy 😊");
  });

  it("checks Responses auth in the same isolated temporary store", async () => {
    const { model, ...authRequest } = probe();
    const result = await resolveAuthStatusWithPi({ ...authRequest, operation: "auth-status", modelId: model, credentialPolicy: "required", credentialStatus: "configured" });
    expect(result).toMatchObject({ status: "configured", source: "connection", binding: { api: "openai-responses" } });
    expect(JSON.stringify(result)).not.toContain("sk-fixture-key");
  });

  it("refuses an SDK auth heuristic that removes the fixed Responses ceiling", async () => {
    const fetchImpl = vi.fn();
    await expect(runProbe(probe({ apiKey: "opaque-non-api-key" }), { fetchImpl })).rejects.toThrow("provider-unavailable");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("uses official Responses compatibility metadata only at the exact catalog endpoint", () => {
    const catalogData = getBuiltinCatalogData(["openai"]);
    expect(resolveCatalogModelMetadata(input({ model: "gpt-5-mini" }), catalogData)?.reasoning).toBe(true);
    expect(resolveCatalogModelMetadata(input({ model: "gpt-5-mini", baseUrl: "https://proxy.example/v1" }), catalogData)).toBeUndefined();
    expect(resolveCatalogModelMetadata(input({ model: "gpt-5-mini", api: "openai-completions" }), catalogData)).toBeUndefined();
  });

  it("keeps the matched Go reasoning probe on the provider automatic reasoning behavior", async () => {
    const lines = [];
    const diagnostic = createDiagnosticWriter({ mode: "detailed", write: (line) => lines.push(JSON.parse(line)) });
    const catalogData = getBuiltinCatalogData(["opencode-go"]);
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.max_tokens).toBe(probeBudget.reasoningChatMaxOutputTokens);
      expect(body.reasoning_effort).toBeUndefined();
      expect(body.thinking).toBeUndefined();
      return response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    });
    await expect(runProbe(probe({ providerId: "openai-compatible", servicePresetId: "opencode-go", apiFormat: "openai-chat-completions", model: "kimi-k3", baseURL: "https://opencode.ai/inference/go/openai/v1" }), { fetchImpl, catalogData, diagnostic })).resolves.toMatchObject({ status: "completed" });
    expect(lines.find((line) => line.stage === "agent.message_end").detail.reasoningApplied).toBe("auto");
    expect(lines.some((line) => line.stage === "agent.reasoning")).toBe(false);
  });
});
