import { describe, expect, it, vi } from "vitest";
import { runTurn, validateRequest } from "./agent.mjs";
import { PROTOCOL_VERSION } from "./agent.mjs";
import { runProbe } from "./probe-worker.mjs";
import { resolveAuthStatus, resolveAuthStatusWithPi } from "./auth-status-worker.mjs";
import { getBuiltinCatalogData } from "./model-catalog-dev.mjs";
import { resolveCatalogModelMetadata } from "./model-catalog-runtime.mjs";
import { piBaseUrlForRoute } from "./model-resolver.mjs";
import { anthropicEmptyStopStream, anthropicTextStream, geminiEmptyStopStream, geminiTextStream } from "./anthropic-gemini-fixture.mjs";

const ANTHROPIC_BASE = "https://api.anthropic.com/v1";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const anthropicInput = (patch = {}) => ({
  version: PROTOCOL_VERSION, providerId: "anthropic", servicePresetId: "anthropic", apiFormat: "anthropic-messages",
  model: "claude-fixture", apiKey: "sk-ant-fixture-key", baseUrl: ANTHROPIC_BASE,
  assistantContext: "", fileTools: false, webSearch: false, petFeedback: false, appTools: false,
  messages: [{ role: "system", content: "Pet persona" }, { role: "user", content: "Earlier" },
    { role: "assistant", content: "History" }, { role: "user", content: "Hello" }], ...patch,
});
const geminiInput = (patch = {}) => ({
  ...anthropicInput(), providerId: "gemini", servicePresetId: "gemini", apiFormat: "gemini-generate-content",
  model: "gemini-fixture", apiKey: "goog-fixture-key", baseUrl: GEMINI_BASE, ...patch,
});
const probeRequest = (patch = {}) => ({ version: 7, requestId: "ag-probe", operation: "probe",
  providerId: "anthropic", servicePresetId: "anthropic", apiFormat: "anthropic-messages",
  baseURL: ANTHROPIC_BASE, model: "claude-fixture", apiKey: "sk-ant-fixture-key", ...patch });
const response = (body) => new Response(body, { headers: { "content-type": "text/event-stream" } });

describe("Pi Anthropic / Gemini text slice", () => {
  it("runs anthropic text through the real Messages API with the converted official root", async () => {
    const events = [];
    const fetchImpl = vi.fn(async (url, init) => {
      // z-pet saves the official profile with /v1; the SDK root must not duplicate it.
      // The Pi adapter uses the SDK beta surface, which appends ?beta=true to the same endpoint.
      expect(String(url)).toBe("https://api.anthropic.com/v1/messages?beta=true");
      const headers = new Headers(init.headers);
      expect(headers.get("x-api-key")).toBe("sk-ant-fixture-key");
      expect(headers.get("anthropic-version")).toBeTruthy();
      expect(headers.get("authorization")).toBeNull();
      const body = JSON.parse(init.body);
      expect(body.model).toBe("claude-fixture");
      expect(body.max_tokens).toBe(120);
      expect(body.stream).toBe(true);
      expect(body.system.map((block) => block.text).join("")).toContain("Pet persona");
      expect(body.messages.map((message) => [message.role,
        typeof message.content === "string" ? message.content : message.content.map((block) => block.text).join("")])).toEqual([
        ["user", "Earlier"], ["assistant", "History"], ["user", "Hello"],
      ]);
      expect(body.tools).toBeUndefined();
      return response(anthropicTextStream("Hello 😊"));
    });
    expect(await runTurn(anthropicInput({ maxOutputTokens: 120 }), (event) => events.push(event), { fetchImpl })).toEqual({ type: "completed" });
    expect(events).toEqual([{ type: "text-delta", delta: "Hello 😊" }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps an anthropic proxy root with /v1 on the identical final URL", async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      expect(String(url)).toBe("https://proxy.example.com/v1/messages?beta=true");
      expect(new Headers(init.headers).get("x-api-key")).toBe("sk-ant-fixture-key");
      return response(anthropicTextStream("ok"));
    });
    expect(await runTurn(anthropicInput({ baseUrl: "https://proxy.example.com/v1" }), () => {}, { fetchImpl })).toEqual({ type: "completed" });
  });

  it("runs gemini text through the real GenerateContent API with connection-scoped auth", async () => {
    const events = [];
    const globalFetch = globalThis.fetch;
    const fetchImpl = vi.fn(async (url, init) => {
      expect(String(url)).toBe(`${GEMINI_BASE}/models/gemini-fixture:streamGenerateContent?alt=sse`);
      const headers = new Headers(init.headers);
      expect(headers.get("x-goog-api-key")).toBe("goog-fixture-key");
      expect(headers.get("authorization")).toBeNull();
      const body = JSON.parse(init.body);
      expect(body.systemInstruction.parts.map((part) => part.text).join("")).toContain("Pet persona");
      expect(body.contents.map((message) => [message.role, message.parts.map((part) => part.text).join("")])).toEqual([
        ["user", "Earlier"], ["model", "History"], ["user", "Hello"],
      ]);
      expect(body.generationConfig.maxOutputTokens).toBe(120);
      expect(body.tools).toBeUndefined();
      return response(geminiTextStream("Hello 😊"));
    });
    expect(await runTurn(geminiInput({ maxOutputTokens: 120 }), (event) => events.push(event), { fetchImpl })).toEqual({ type: "completed" });
    expect(events).toEqual([{ type: "text-delta", delta: "Hello 😊" }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // The adapter only accepts the module-global fetch; the swap must not outlive the turn.
    expect(globalThis.fetch).toBe(globalFetch);
  });

  it("maps an explicitly supported Anthropic adaptive effort into the final Messages body", async () => {
    const catalogData = getBuiltinCatalogData(["anthropic"]);
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.thinking).toMatchObject({ type: "adaptive", display: "summarized" });
      expect(body.output_config).toEqual({ effort: "xhigh" });
      return response(anthropicTextStream("Adaptive response."));
    });

    await expect(runTurn(anthropicInput({ model: "claude-fable-5" }), () => {}, {
      fetchImpl,
      catalogData,
      reasoning: "xhigh",
    })).resolves.toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects an unsupported Anthropic effort before network access", async () => {
    const catalogData = getBuiltinCatalogData(["anthropic"]);
    const fetchImpl = vi.fn();

    await expect(runTurn(anthropicInput({ model: "claude-fable-5" }), () => {}, {
      fetchImpl,
      catalogData,
      reasoning: "low",
    })).resolves.toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("maps an explicitly supported Gemini effort to the GenerateContent request body", async () => {
    const catalogData = getBuiltinCatalogData(["google"]);
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.generationConfig.thinkingConfig).toEqual({ includeThoughts: true, thinkingLevel: "MEDIUM" });
      return response(geminiTextStream("Reasoned response."));
    });

    await expect(runTurn(geminiInput({ model: "gemini-3.1-flash-lite" }), () => {}, {
      fetchImpl,
      catalogData,
      reasoning: "medium",
    })).resolves.toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["gemini-pro-latest", ["low", "medium", "high"]],
    ["gemini-robotics-er-2-preview", ["minimal", "low", "medium", "high"]],
  ])("preserves separate thinking levels for the official %s route", async (model, levels) => {
    const catalogData = getBuiltinCatalogData(["google"]);
    const proxyBase = "https://proxy.example/v1";
    const fetchImpl = vi.fn(async () => response(geminiTextStream("ok")));
    for (const reasoning of [undefined, ...levels]) {
      const input = reasoning === undefined ? geminiInput({ model }) : geminiInput({ model, reasoning });
      await expect(runTurn(input, () => {}, { fetchImpl, catalogData })).resolves.toEqual({ type: "completed" });
    }
    const requests = fetchImpl.mock.calls.map(([url, init]) => {
      expect(String(url)).toBe(`${GEMINI_BASE}/models/${model}:streamGenerateContent?alt=sse`);
      return JSON.parse(init.body).generationConfig.thinkingConfig;
    });
    expect(requests).toEqual([
      undefined,
      ...levels.map((level) => ({ includeThoughts: true, thinkingLevel: level.toUpperCase() })),
    ]);
    await expect(runTurn(geminiInput({ model, baseUrl: proxyBase, reasoning: "high", reasoningCatalogSelection: true }), () => {}, {
      fetchImpl, catalogData,
    })).resolves.toEqual({ type: "completed" });
    expect(String(fetchImpl.mock.lastCall[0])).toBe(`${proxyBase}/models/${model}:streamGenerateContent?alt=sse`);
    expect(JSON.parse(fetchImpl.mock.lastCall[1].body).generationConfig.thinkingConfig).toBeUndefined();
  });

  it("rejects an unsupported Gemini effort before network access", async () => {
    const catalogData = getBuiltinCatalogData(["google"]);
    const fetchImpl = vi.fn();

    await expect(runTurn(geminiInput({ model: "gemini-3.1-flash-lite" }), () => {}, {
      fetchImpl,
      catalogData,
      reasoning: "xhigh",
    })).resolves.toEqual({ type: "error", kind: "unsupported-capability" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["Anthropic Messages", anthropicInput(), "thinking.budget_tokens", anthropicTextStream("ok")],
    ["Gemini GenerateContent", geminiInput(), "generationConfig.thinkingConfig.thinkingBudget", geminiTextStream("ok")],
  ])("merges the explicit custom budget into the final %s body", async (_name, fixture, path, stream) => {
    const baseUrl = "https://custom.example/v1";
    const input = {
      ...fixture,
      baseUrl,
      providerId: "openai-compatible",
      servicePresetId: "custom-openai-compatible",
      reasoningProfile: {
        source: "manual",
        capability: "supported",
        control: "token-budget",
        modelId: fixture.model,
        apiFormat: fixture.apiFormat,
        servicePresetId: "custom-openai-compatible",
        endpointProfile: "custom-compatible",
        baseURL: baseUrl,
        tokenBudget: { min: 1024, max: 4096 },
        requestMapping: { budget: { path } },
      },
    };
    const fetchImpl = vi.fn(async () => response(stream));
    for (const reasoningBudget of [undefined, 2048]) {
      const request = reasoningBudget === undefined ? input : { ...input, reasoningBudget };
      await expect(runTurn(request, () => {}, { fetchImpl })).resolves.toEqual({ type: "completed" });
    }
    const bodies = fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(bodies.map((body) => path.split(".").reduce((part, key) => part?.[key], body))).toEqual([undefined, 2048]);
    expect(bodies[0].messages ?? bodies[0].contents).toEqual(bodies[1].messages ?? bodies[1].contents);
    expect(bodies[0].max_tokens ?? bodies[0].generationConfig?.maxOutputTokens)
      .toEqual(bodies[1].max_tokens ?? bodies[1].generationConfig?.maxOutputTokens);
  });

  it.each([
    ["anthropic", anthropicInput(), "sk-ant-fixture-key", anthropicTextStream("ok")],
    ["gemini", geminiInput(), "goog-fixture-key", geminiTextStream("ok")],
  ])("keeps %s on connection credentials despite polluted ambient env", async (_name, input, key, stream) => {
    const ambient = input.providerId === "anthropic" ? "ANTHROPIC_API_KEY" : "GEMINI_API_KEY";
    const previous = process.env[ambient];
    process.env[ambient] = "ambient-must-not-send";
    try {
      const fetchImpl = vi.fn(async (_url, init) => {
        const headers = new Headers(init.headers);
        expect(headers.get(input.providerId === "anthropic" ? "x-api-key" : "x-goog-api-key")).toBe(key);
        return response(stream);
      });
      expect(await runTurn(input, () => {}, { fetchImpl })).toEqual({ type: "completed" });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      if (previous === undefined) delete process.env[ambient];
      else process.env[ambient] = previous;
    }
  });

  it.each([
    ["claude-sonnet-4-6", "anthropic", 128000],
    ["claude-haiku-4-5", "anthropic", 64000],
    ["claude-fable-5", "anthropic", 128000],
    ["gemini-3.5-flash-lite", "gemini", 65536],
    ["gemini-3.8-flash", "gemini", 65536],
  ])("uses provider Auto behavior for the %s probe and chat request", async (model, provider, chatBudget) => {
    const isGemini = provider === "gemini";
    const input = isGemini ? geminiInput({ model }) : anthropicInput({ model });
    const catalogData = getBuiltinCatalogData([isGemini ? "google" : "anthropic"]);
    const budgets = [];
    const fetchImpl = vi.fn(async (url, init) => {
      const body = JSON.parse(init.body);
      if (isGemini) {
        expect(String(url)).toBe(`${GEMINI_BASE}/models/${model}:streamGenerateContent?alt=sse`);
        expect(body.generationConfig.thinkingConfig).toBeUndefined();
        budgets.push(body.generationConfig.maxOutputTokens);
        return response(geminiTextStream("ok"));
      }
      expect(String(url)).toBe("https://api.anthropic.com/v1/messages?beta=true");
      expect(body.model).toBe(model);
      expect(body.thinking).toBeUndefined();
      expect(body.output_config).toBeUndefined();
      budgets.push(body.max_tokens);
      return response(anthropicTextStream("ok"));
    });
    const request = probeRequest({ providerId: provider, servicePresetId: provider, model,
      apiFormat: input.apiFormat, apiKey: input.apiKey, baseURL: input.baseUrl });
    await expect(runProbe(request, { fetchImpl, catalogData })).resolves.toMatchObject({ hasAssistantText: true });
    await expect(runTurn(input, () => {}, { fetchImpl, catalogData })).resolves.toEqual({ type: "completed" });
    expect(budgets).toEqual([16, chatBudget]);
  });

  it.each([
    ["anthropic", probeRequest(), (init) => {
      const body = JSON.parse(init.body);
      expect(body.max_tokens).toBe(16);
      expect(body.messages).toEqual([{ role: "user", content: [{ type: "text", text: "Reply with a short confirmation.", cache_control: { type: "ephemeral" } }] }]);
      // The fixed-budget probe omits Anthropic thinking configuration.
      expect(body.thinking).toBeUndefined();
    }, anthropicTextStream("ok")],
    ["gemini", probeRequest({ providerId: "gemini", servicePresetId: "gemini", apiFormat: "gemini-generate-content", baseURL: GEMINI_BASE, apiKey: "goog-fixture-key" }), (init) => {
      const body = JSON.parse(init.body);
      expect(body.generationConfig.maxOutputTokens).toBe(16);
      expect(body.contents).toEqual([{ role: "user", parts: [{ text: "Reply with a short confirmation." }] }]);
    }, geminiTextStream("ok")],
  ])("probes %s with the fixed 16-token no-tool prompt", async (_name, request, assertBody, stream) => {
    const fetchImpl = vi.fn(async (_url, init) => {
      assertBody(init);
      return response(stream);
    });
    await expect(runProbe(request, { fetchImpl })).resolves.toEqual({ status: "completed", hasAssistantText: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["anthropic", probeRequest(), anthropicEmptyStopStream()],
    ["gemini", probeRequest({ providerId: "gemini", servicePresetId: "gemini", apiFormat: "gemini-generate-content", baseURL: GEMINI_BASE, apiKey: "goog-fixture-key" }), geminiEmptyStopStream()],
  ])("rejects a %s probe without visible assistant text", async (_name, request, stream) => {
    const fetchImpl = vi.fn(async () => response(stream));
    await expect(runProbe(request, { fetchImpl })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("accepts a length terminal from anthropic budget truncation", async () => {
    const fetchImpl = vi.fn(async () => response(anthropicTextStream("partial", { stopReason: "max_tokens" })));
    expect(await runTurn(anthropicInput({ maxOutputTokens: 16 }), () => {}, { fetchImpl })).toEqual({ type: "completed" });
  });

  it("fails an anthropic refusal terminal without exposing provider details", async () => {
    const fetchImpl = vi.fn(async () => response(anthropicTextStream("partial", { stopReason: "refusal" })));
    const events = [];
    const diagnostic = (stage, detail) => events.push({ stage, detail });
    expect(await runTurn(anthropicInput(), () => {}, { fetchImpl, diagnostic })).toEqual({ type: "error", kind: "provider-unavailable" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(events.some((event) => event.stage === "agent.message_error")).toBe(true);
  });

  it("enforces the required credential before network for both providers", async () => {
    const fetchImpl = vi.fn();
    await expect(runProbe(probeRequest({ apiKey: "" }), { fetchImpl })).rejects.toThrow("missing-credential");
    await expect(runProbe(probeRequest({ providerId: "gemini", servicePresetId: "gemini", apiFormat: "gemini-generate-content", baseURL: GEMINI_BASE, apiKey: "" }), { fetchImpl })).rejects.toThrow("missing-credential");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts the new provider and api formats in the v6 request contract", () => {
    expect(() => validateRequest(anthropicInput())).not.toThrow();
    expect(() => validateRequest(geminiInput())).not.toThrow();
    expect(() => validateRequest(anthropicInput({ providerId: "mystery" }))).toThrow("invalid-request");
    expect(() => validateRequest(anthropicInput({ apiFormat: "mystery" }))).toThrow("invalid-request");
  });

  it("refuses a protocol that does not match the connection's binding before network", async () => {
    const fetchImpl = vi.fn();
    // A gemini connection cannot silently become an OpenAI Responses route.
    expect(await runTurn(geminiInput({ apiFormat: "openai-responses" }), () => {}, { fetchImpl }))
      .toEqual({ type: "error", kind: "unsupported-api" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports auth status through the shared resolver with provider bindings", async () => {
    const result = await resolveAuthStatusWithPi({
      version: 7, requestId: "ag-auth", operation: "auth-status", providerId: "anthropic",
      servicePresetId: "anthropic", apiFormat: "anthropic-messages", baseURL: ANTHROPIC_BASE,
      modelId: "claude-fixture", credentialPolicy: "required", credentialStatus: "configured",
      apiKey: "sk-ant-fixture-key",
    });
    expect(result).toMatchObject({ status: "configured", authType: "api-key", source: "connection" });
    expect(result.binding).toMatchObject({ servicePresetId: "anthropic", upstreamProviderId: "anthropic" });
    expect(resolveAuthStatus({
      version: 7, requestId: "ag-auth-missing", operation: "auth-status", providerId: "gemini",
      servicePresetId: "gemini", apiFormat: "gemini-generate-content", credentialPolicy: "required",
      credentialStatus: "missing",
    })).toMatchObject({ status: "missing", authType: "api-key" });
  });

  it("merges catalog execution metadata only for the matching official endpoint", () => {
    const catalogData = getBuiltinCatalogData(["anthropic"]);
    const official = resolveCatalogModelMetadata(
      { servicePresetId: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-fable-5", api: "anthropic-messages" },
      catalogData,
    );
    expect(official).toMatchObject({ reasoning: true, thinkingLevelMap: { off: null } });
    expect(resolveCatalogModelMetadata(
      { servicePresetId: "anthropic", baseUrl: "https://proxy.example.com", model: "claude-fable-5", api: "anthropic-messages" },
      catalogData,
    )).toBeUndefined();
  });

  it("converts exactly the anthropic /v1 endpoint suffix", () => {
    expect(piBaseUrlForRoute({ api: "anthropic-messages", baseURL: "https://api.anthropic.com/v1" })).toBe("https://api.anthropic.com");
    expect(piBaseUrlForRoute({ api: "anthropic-messages", baseURL: "https://proxy.example.com/v1/" })).toBe("https://proxy.example.com");
    expect(piBaseUrlForRoute({ api: "anthropic-messages", baseURL: "https://proxy.example.com" })).toBe("https://proxy.example.com");
    expect(piBaseUrlForRoute({ api: "anthropic-messages", baseURL: "https://proxy.example.com/v12" })).toBe("https://proxy.example.com/v12");
    expect(piBaseUrlForRoute({ api: "openai-responses", baseURL: "https://api.openai.com/v1" })).toBe("https://api.openai.com/v1");
    expect(piBaseUrlForRoute({ api: "google-generative-ai", baseURL: GEMINI_BASE })).toBe(GEMINI_BASE);
    expect(piBaseUrlForRoute({ api: "anthropic-messages" })).toBeUndefined();
  });
});

describe("Pi image message contract", () => {
  const imagePart = (data = "YWJj", mimeType = "image/png") => ({ type: "image", mimeType, data });
  const imageInput = (provider, patch = {}) => ({
    ...(provider === "anthropic" ? anthropicInput() : geminiInput()),
    messages: [
      { role: "system", content: "Pet persona" },
      { role: "user", content: "What is in this picture?", parts: [{ type: "text", text: "What is in this picture?" }, imagePart()] },
    ],
    ...patch,
  });

  it("accepts bounded image parts on user messages, including image-only turns", () => {
    expect(() => validateRequest(imageInput("anthropic"))).not.toThrow();
    expect(() => validateRequest(imageInput("gemini"))).not.toThrow();
    expect(() => validateRequest(imageInput("anthropic", {
      messages: [{ role: "user", content: "", parts: [imagePart("YWJj", "image/jpeg"), imagePart("ZGVm", "image/webp")] }],
    }))).not.toThrow();
  });

  it.each([
    ["image part on an assistant message", { messages: [
      { role: "user", content: "hi" }, { role: "assistant", content: "look", parts: [imagePart()] },
    ] }],
    ["image part on a system message", { messages: [
      { role: "system", content: "persona", parts: [imagePart()] }, { role: "user", content: "hi" },
    ] }],
    ["unsupported media type", { messages: [{ role: "user", content: "", parts: [imagePart("YWJj", "image/gif")] }] }],
    ["non-base64 data", { messages: [{ role: "user", content: "", parts: [imagePart("not base64!")] }] }],
    ["empty image data", { messages: [{ role: "user", content: "", parts: [imagePart("")] }] }],
    ["oversized image data", { messages: [{ role: "user", content: "", parts: [imagePart("A".repeat(8 * 1024 * 1024 + 1))] }] }],
    ["more than four images", { messages: [
      { role: "user", content: "many", parts: [imagePart(), imagePart(), imagePart(), imagePart(), imagePart()] },
    ] }],
    ["empty parts array", { messages: [{ role: "user", content: "hi", parts: [] }] }],
    ["unknown part type", { messages: [{ role: "user", content: "", parts: [{ type: "video", data: "x" }] }] }],
    ["empty text-only message with parts", { messages: [{ role: "user", content: "", parts: [{ type: "text", text: "  " }] }] }],
    ["text frame beyond the 512 KiB budget", { messages: [{ role: "user", content: "", parts: [
      { type: "text", text: "a".repeat(600 * 1024) }, imagePart(),
    ] }] }],
  ])("rejects %s", (name, patch) => {
    expect(() => validateRequest(imageInput("anthropic", patch))).toThrow("invalid-request");
  });

  it("keeps image data outside the text frame budget", () => {
    // A bounded image payload larger than the whole 512 KiB text budget stays valid.
    expect(() => validateRequest(imageInput("anthropic", {
      messages: [{ role: "user", content: "describe", parts: [
        { type: "text", text: "describe" }, imagePart("A".repeat(600 * 1024)),
      ] }],
    }))).not.toThrow();
  });

  it("sends anthropic image parts as base64 source blocks without silent downgrade", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      const blocks = body.messages.at(-1).content;
      const imageBlock = blocks.find((block) => block.type === "image");
      // The adapter may add its own cache_control hint on the last block.
      expect(imageBlock).toMatchObject({
        type: "image",
        source: { type: "base64", media_type: "image/png", data: "YWJj" },
      });
      // The image must reach the provider, not Pi's non-vision placeholder.
      expect(JSON.stringify(body)).toContain("YWJj");
      expect(JSON.stringify(body)).not.toContain("model does not support images");
      return response(anthropicTextStream("A chart"));
    });
    expect(await runTurn(imageInput("anthropic"), () => {}, { fetchImpl })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("sends gemini image parts as inlineData without a data URL prefix", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      const parts = body.contents.at(-1).parts;
      expect(parts).toEqual([
        { text: "What is in this picture?" },
        { inlineData: { mimeType: "image/png", data: "YWJj" } },
      ]);
      return response(geminiTextStream("A chart"));
    });
    expect(await runTurn(imageInput("gemini"), () => {}, { fetchImpl })).toEqual({ type: "completed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps an image-only turn promptable and preserves earlier image history", async () => {
    const seen = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      seen.push(JSON.parse(init.body).messages);
      return response(anthropicTextStream("ok"));
    });
    expect(await runTurn(imageInput("anthropic", {
      messages: [
        { role: "user", content: "", parts: [imagePart("YWJj")] },
        { role: "assistant", content: "It is a circle." },
        { role: "user", content: "", parts: [imagePart("ZGVm", "image/jpeg")] },
      ],
    }), () => {}, { fetchImpl })).toEqual({ type: "completed" });
    expect(seen.at(-1).map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    const historyImage = seen.at(-1)[0].content.find((block) => block.type === "image");
    expect(historyImage.source).toEqual({ type: "base64", media_type: "image/png", data: "YWJj" });
  });

  it("merges consecutive user turns while keeping their parts order", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      // Both user turns collapse into one provider turn with text and image blocks.
      expect(body.messages).toHaveLength(1);
      expect(body.messages[0].content.map((block) => block.type)).toEqual(["text", "image", "text"]);
      return response(anthropicTextStream("ok"));
    });
    expect(await runTurn(imageInput("anthropic", {
      messages: [
        { role: "user", content: "first", parts: [{ type: "text", text: "first" }, imagePart()] },
        { role: "user", content: "second" },
      ],
    }), () => {}, { fetchImpl })).toEqual({ type: "completed" });
  });
});
