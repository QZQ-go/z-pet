import { describe, expect, it, vi } from "vitest";
import { runTurn, validateRequest } from "./agent.mjs";
import { runProbe } from "./probe-worker.mjs";
import { resolveAuthStatus, resolveAuthStatusWithPi } from "./auth-status-worker.mjs";
import { getBuiltinCatalogData } from "./model-catalog-dev.mjs";
import { resolveCatalogModelMetadata } from "./model-catalog-runtime.mjs";
import { piBaseUrlForRoute } from "./model-resolver.mjs";
import { anthropicEmptyStopStream, anthropicTextStream, geminiEmptyStopStream, geminiTextStream } from "./anthropic-gemini-fixture.mjs";

const ANTHROPIC_BASE = "https://api.anthropic.com/v1";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const anthropicInput = (patch = {}) => ({
  version: 6, providerId: "anthropic", servicePresetId: "anthropic", apiFormat: "anthropic-messages",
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
    ["anthropic", probeRequest(), (init) => {
      const body = JSON.parse(init.body);
      expect(body.max_tokens).toBe(16);
      expect(body.messages).toEqual([{ role: "user", content: [{ type: "text", text: "Reply with a short confirmation.", cache_control: { type: "ephemeral" } }] }]);
      // An explicit "off" would become a NaN thinking budget in Pi 1.3.0;
      // the probe omits it so thinking stays deterministically disabled.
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
