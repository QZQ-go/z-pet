import { PROTOCOL_VERSION } from "./agent.mjs";
import probeBudget from "../../src/ai/ai-connection-probe-budget.json" with { type: "json" };
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createDiagnosticWriter } from "./diagnostics.mjs";
import {
  PROBE_MAX_OUTPUT_TOKENS,
  PROBE_OPERATION,
  PROBE_PROMPT,
  PROBE_READY_FRAME,
  runProbe,
  runProbeWorker,
  validateProbeRequest,
} from "./probe-worker.mjs";

const request = (overrides = {}) => ({
  version: 7,
  requestId: "probe-test",
  operation: PROBE_OPERATION,
  providerId: "openai-compatible",
  servicePresetId: "custom-openai-compatible",
  apiFormat: "openai-chat-completions",
  baseURL: "https://provider.example/v1",
  model: "fixture-model",
  apiKey: "fixture-secret",
  ...overrides,
});

const chatChunk = (delta, finishReason = null) =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`;

describe("Pi probe operation", () => {
  it("defines a versioned ready handshake", () => {
    expect(PROBE_READY_FRAME).toMatchObject({ version: 7, event: { type: "ready", sdk: "1.5.2" } });
  });

  it("accepts only the fixed profile input and rejects external messages/tools", () => {
    expect(validateProbeRequest(request())).toMatchObject({ model: "fixture-model", apiKey: "fixture-secret" });
    expect(() => validateProbeRequest({ ...request(), messages: [{ role: "user", content: "override" }] })).toThrow("invalid-probe-request");
    expect(() => validateProbeRequest({ ...request(), tools: [] })).toThrow("invalid-probe-request");
  });

  it("uses a fixed prompt, disables tools and enforces a 16-token output budget", async () => {
    let seen;
    let runOptions;
    const result = await runProbe(request(), {
      run: async (input, emit, options) => {
        runOptions = options;
        const { signal } = options;
        seen = input;
        expect(signal.aborted).toBe(false);
        await emit({ type: "text-delta", delta: "ok" });
        return { type: "completed" };
      },
    });
    expect(result).toEqual({ status: "completed", hasAssistantText: true });
    expect(seen).toMatchObject({
      version: PROTOCOL_VERSION,
      maxOutputTokens: PROBE_MAX_OUTPUT_TOKENS,
      fileTools: false,
      webSearch: false,
      petFeedback: false,
      appTools: false,
      messages: [{ role: "user", content: PROBE_PROMPT }],
    });
    expect(runOptions).not.toHaveProperty("reasoning");
  });

  it("does not force reasoning off during a DeepSeek probe", async () => {
    const seenBodies = [];
    await expect(runProbe(request({
      servicePresetId: "deepseek",
      model: "deepseek-chat",
      baseURL: "https://provider.example/v1",
    }), {
      catalogData: { providers: { deepseek: [{
        id: "deepseek-chat",
        provider: "deepseek",
        api: "openai-completions",
        reasoning: true,
        compat: { supportsReasoningEffort: false, maxTokensField: "max_tokens", thinkingFormat: "deepseek" },
        thinkingLevelMap: { minimal: null },
      }] } },
      fetchImpl: async (_url, init) => {
        seenBodies.push(JSON.parse(init.body));
        return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":null}]}\n\n"
          + "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n"
          + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
      },
    })).resolves.toEqual({ status: "completed", hasAssistantText: true });
    expect(seenBodies).toHaveLength(1);
    expect(seenBodies[0]).toMatchObject({ max_tokens: PROBE_MAX_OUTPUT_TOKENS });
    expect(seenBodies[0]).not.toHaveProperty("thinking");
    expect(seenBodies[0]).not.toHaveProperty("reasoning_effort");
  });

  it("does not guess thinking fields for a catalog API mismatch", async () => {
    const seenBodies = [];
    await expect(runProbe(request({
      servicePresetId: "opencode-go",
      model: "deepseek-v4.1-flash",
      baseURL: "https://provider.example/v1",
    }), {
      catalogData: { providers: { "opencode-go": [{
        id: "deepseek-v4.1-flash",
        provider: "opencode-go",
        api: "anthropic-messages",
        reasoning: true,
        compat: { thinkingFormat: "deepseek" },
      }] } },
      fetchImpl: async (_url, init) => {
        seenBodies.push(JSON.parse(init.body));
        return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":null}]}\n\n"
          + "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n"
          + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
      },
    })).resolves.toEqual({ status: "completed", hasAssistantText: true });
    expect(seenBodies).toHaveLength(1);
    expect(seenBodies[0]).toMatchObject({ max_tokens: PROBE_MAX_OUTPUT_TOKENS });
    expect(seenBodies[0].thinking).toBeUndefined();
  });

  it.each([
    ["deepseek", "deepseek", "deepseek-flash", "https://api.deepseek.com"],
    ["zhipu-glm-coding", "zai-coding-cn", "glm-5.3-flash", "https://open.bigmodel.cn/api/coding/paas/v4"],
  ])("gets a visible reply from the matched %s thinking route in one bounded request", async (preset, provider, model, baseURL) => {
    const catalogData = { providers: { [provider]: [{
      id: model, provider, api: "openai-completions", baseUrl: baseURL, reasoning: true,
      compat: { maxTokensField: "max_tokens", thinkingFormat: preset === "deepseek" ? "deepseek" : "zai" },
    }] } };
    const inputs = [];
    const fetchImpl = async (_url, init) => {
      const body = JSON.parse(init.body);
      inputs.push(body);
      // The old limit produced a length terminal with only a reasoning delta.
      const terminal = body.max_tokens > 16
        ? chatChunk({ content: "OK" }) + chatChunk({}, "stop")
        : chatChunk({}, "length");
      return new Response(chatChunk({ reasoning_content: "fixture reasoning" }) + terminal + "data: [DONE]\n\n",
        { headers: { "content-type": "text/event-stream" } });
    };
    const input = request({ servicePresetId: preset, model, baseURL });

    await expect(runProbe(input, { catalogData, fetchImpl }))
      .resolves.toEqual({ status: "completed", hasAssistantText: true });
    expect(inputs).toHaveLength(1);
    expect(inputs[0].max_tokens).toBe(probeBudget.reasoningChatMaxOutputTokens);
    expect(inputs[0]).not.toHaveProperty("thinking");
    expect(inputs[0]).not.toHaveProperty("reasoning_effort");

    await expect(runProbe({ ...input, baseURL: "https://provider.example/v1" }, { catalogData, fetchImpl }))
      .rejects.toThrow("provider-unavailable");
    expect(inputs).toHaveLength(2);
    expect(inputs[1].max_tokens).toBe(PROBE_MAX_OUTPUT_TOKENS);
  });

  it("rejects an empty assistant result", async () => {
    await expect(runProbe(request(), {
      run: async () => ({ type: "completed" }),
    })).rejects.toThrow("probe-empty-text");
  });

  it("allows the resolved Responses route and enforces required credentials", async () => {
    await expect(runProbe(request({ apiKey: "" }), {
      run: async () => ({ type: "completed" }),
    })).rejects.toThrow("missing-credential");
    await expect(runProbe(request({
      providerId: "openai",
      servicePresetId: "openai",
      apiFormat: "openai-responses",
      baseURL: "https://api.openai.com/v1",
    }), {
      run: async (_input, emit) => {
        await emit({ type: "text-delta", delta: "responses" });
        return { type: "completed" };
      },
    })).resolves.toMatchObject({ status: "completed" });
    await expect(runProbe(request({ servicePresetId: undefined, apiKey: "" }), {
      run: async (_input, emit) => {
        await emit({ type: "text-delta", delta: "keyless" });
        return { type: "completed" };
      },
    })).resolves.toMatchObject({ status: "completed" });
  });

  it("rejects unbound compatible requests with a required but missing credential", async () => {
    await expect(runProbe(request({ servicePresetId: undefined, credentialPolicy: "required", apiKey: "" }), {
      run: async () => { throw new Error("must-not-execute"); },
    })).rejects.toThrow("missing-credential");
  });

  it.each(["custom-openai-compatible", undefined])("uses optional and none credential policies for %s keyless routes", async (servicePresetId) => {
    await expect(runProbe(request({ servicePresetId, credentialPolicy: "optional", apiKey: "" }), {
      run: async (input, emit) => {
        expect(input.apiKey).toBe("");
        await emit({ type: "text-delta", delta: "optional-keyless" });
        return { type: "completed" };
      },
    })).resolves.toMatchObject({ status: "completed" });

    await expect(runProbe(request({ servicePresetId, credentialPolicy: "none", apiKey: "should-not-be-forwarded" }), {
      run: async (input, emit) => {
        expect(input.apiKey).toBe("");
        await emit({ type: "text-delta", delta: "none-keyless" });
        return { type: "completed" };
      },
    })).resolves.toMatchObject({ status: "completed" });
  });

  it("passes the resolved credential policy into the shared turn executor", async () => {
    let seenOptions;
    await expect(runProbe(request({ credentialPolicy: "none", apiKey: "must-not-forward" }), {
      run: async (_input, emit, options) => {
        seenOptions = options;
        await emit({ type: "text-delta", delta: "policy-forwarded" });
        return { type: "completed" };
      },
    })).resolves.toMatchObject({ status: "completed" });
    expect(seenOptions.routeInput).toEqual({
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      modelId: "fixture-model",
      apiFormat: "openai-chat-completions",
      credentialPolicy: "none",
      baseURL: "https://provider.example/v1",
    });
  });

  it("runs the real Pi SDK against a fixture and emits one bounded operation result", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    const fetchImpl = async (url, init) => {
      expect(String(url)).toBe("https://provider.example/v1/chat/completions");
      const body = JSON.parse(init.body);
      expect(body.max_tokens).toBe(PROBE_MAX_OUTPUT_TOKENS);
      expect(body.messages.at(-1).content).toBe(PROBE_PROMPT);
      expect(body.tools).toBeUndefined();
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer fixture-secret");
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":null}]}\n\n"
        + "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n"
        + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
    };
    const running = runProbeWorker({ input, output, fetchImpl });
    input.end(`${JSON.stringify(request({ requestId: "sdk-fixture" }))}\n`);
    await running;
    const frames = Buffer.concat(chunks).toString("utf8").trim().split("\n").map(JSON.parse);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({ version: 7, event: { type: "ready", sdk: "1.5.2" } });
    expect(frames[1]).toMatchObject({
      version: 7,
      event: {
        type: "operation-result",
        requestId: "sdk-fixture",
        operation: "probe",
        result: { status: "completed", hasAssistantText: true },
      },
    });
    expect(JSON.stringify(frames)).not.toContain("fixture-secret");
  });

  it("passes real probe request and terminal evidence through the isolated detailed sink", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines = [];
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    const diagnostic = createDiagnosticWriter({ mode: "detailed", write: (line) => lines.push(JSON.parse(line)) });
    const running = runProbeWorker({ input, output, diagnostic, fetchImpl: async () => new Response(
      'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      { headers: { "content-type": "text/event-stream" } },
    ) });
    input.end(`${JSON.stringify(request())}\n`);
    await running;
    expect(lines.find((line) => line.stage === "provider.request").detail.body).toMatchObject({ max_tokens: 16 });
    expect(lines.find((line) => line.stage === "agent.message_end").detail).toMatchObject({ rawStopReason: "stop", hasAssistantText: true, reasoningApplied: "auto" });
    expect(lines.at(-1).stage).toBe("operation.completed");
    expect(JSON.stringify(lines)).not.toContain("fixture-secret");
    expect(Buffer.concat(chunks).toString()).not.toContain("provider.request");
  });

  it("keeps keyless probes keyless even when a process environment key is present", async () => {
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "polluted-environment-secret";
    try {
      const input = new PassThrough();
      const output = new PassThrough();
      const chunks = [];
      output.on("data", (chunk) => chunks.push(chunk));
      const fetchImpl = async (_url, init) => {
        expect(new Headers(init.headers).get("authorization")).toBeNull();
        return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":null}]}\n\n"
          + "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n"
          + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
      };
      const running = runProbeWorker({ input, output, fetchImpl });
      input.end(`${JSON.stringify(request({ requestId: "keyless-fixture", servicePresetId: undefined, credentialPolicy: "none", apiKey: "should-not-be-forwarded" }))}\n`);
      await running;
      const frames = Buffer.concat(chunks).toString("utf8").trim().split("\n").map(JSON.parse);
      expect(frames.at(-1)).toMatchObject({ event: { type: "operation-result", result: { hasAssistantText: true } } });
      expect(JSON.stringify(frames)).not.toContain("polluted-environment-secret");
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    }
  });

  it("does not turn a provider error terminal into a successful result", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    const running = runProbeWorker({
      input,
      output,
      run: async () => ({ type: "error", kind: "provider-unavailable" }),
    });
    input.end(`${JSON.stringify(request({ requestId: "error-terminal" }))}\n`);
    await expect(running).rejects.toThrow("provider-unavailable");
    const frames = Buffer.concat(chunks).toString("utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
    expect(frames).toHaveLength(2);
    expect(frames[0].event.type).toBe("ready");
    expect(frames[1]).toMatchObject({
      version: 7,
      event: { type: "error", requestId: "error-terminal", operation: "probe", kind: "provider-unavailable" },
    });
    expect(JSON.stringify(frames)).not.toContain("message");
  });

  it("forwards only the bounded HTTP status through the error terminal", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    const running = runProbeWorker({
      input,
      output,
      run: async () => ({ type: "error", kind: "rate-limited", status: 429, detail: "private-provider-body" }),
    });
    input.end(`${JSON.stringify(request({ requestId: "status-terminal" }))}\n`);
    await expect(running).rejects.toThrow("rate-limited");
    const frames = Buffer.concat(chunks).toString("utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
    expect(frames[1].event).toEqual({
      type: "error", requestId: "status-terminal", operation: "probe", kind: "rate-limited", status: 429,
    });
  });

  it("does not emit a successful result after cancellation", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    const controller = new AbortController();
    const running = runProbeWorker({ input, output, signal: controller.signal, run: async (_input, _emit, { signal }) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(signal.aborted).toBe(true);
      return { type: "completed" };
    } });
    input.end(`${JSON.stringify(request({ requestId: "cancel-test" }))}\n`);
    setTimeout(() => controller.abort(new Error("cancelled")), 5);
    await expect(running).rejects.toThrow("cancelled");
    const frames = Buffer.concat(chunks).toString("utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
    expect(frames.some((frame) => frame.event.type === "operation-result")).toBe(false);
  });
});
