import { describe, expect, it } from "vitest";
import { listAiServicePresets } from "../../src/ai/ai-service-preset-catalog.ts";
import { providerIdForPreset, resolveModelRoute } from "./model-resolver.mjs";

describe("Pi model resolver", () => {
  it.each([
    ["openai", "openai"],
    ["anthropic", "anthropic"],
    ["gemini", "gemini"],
    ["openrouter", "openrouter"],
    ["opencode-go", "openai-compatible"],
    ["deepseek", "openai-compatible"],
  ])("maps %s to its product provider id", (servicePresetId, providerId) => {
    expect(providerIdForPreset(servicePresetId)).toBe(providerId);
  });

  it("does not invent a provider for an unknown preset", () => {
    expect(providerIdForPreset("unknown-preset")).toBeUndefined();
  });

  it.each(listAiServicePresets())("accepts the product provider for $id", (preset) => {
    const route = resolveModelRoute({
      servicePresetId: preset.id,
      providerId: preset.providerId,
      modelId: preset.defaultModelId,
      baseURL: preset.defaultBaseURL ?? (preset.id === "custom-openai-compatible" ? "https://fixture.invalid/v1" : undefined),
    });
    expect(route.reason).toBeUndefined();
  });

  it("preserves the OpenCode Go product identity and legacy Chat endpoint", () => {
    const route = resolveModelRoute({
      servicePresetId: "opencode-go",
      providerId: "openai-compatible",
      modelId: "deepseek-v4-flash",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    });
    expect(route.reason).toBeUndefined();
    expect(route).toMatchObject({
      upstreamProviderId: "opencode-go",
      endpointProfile: "opencode-go-legacy-chat",
      api: "openai-completions",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
    });
  });

  it.each([
    ["opencode-go", "openai"],
    ["opencode-go", "openrouter"],
    ["openai", "openai-compatible"],
    ["anthropic", "openai-compatible"],
    ["gemini", "openai-compatible"],
  ])("rejects preset %s with mismatched provider %s", (servicePresetId, providerId) => {
    expect(resolveModelRoute({
      servicePresetId,
      providerId,
      modelId: "fixture-model",
      baseURL: "https://fixture.invalid/v1",
    }).reason).toBe("provider-mismatch");
  });

  it.each(["required", "optional", "none"])("honors explicit %s auth for an unbound compatible connection", (credentialPolicy) => {
    expect(resolveModelRoute({
      providerId: "openai-compatible",
      modelId: "fixture-model",
      baseURL: "https://fixture.invalid/v1",
      credentialPolicy,
    })).toMatchObject({ endpointProfile: "legacy-unbound", authPolicy: credentialPolicy });
  });

  it("keeps the legacy optional policy when no compatible policy is supplied", () => {
    expect(resolveModelRoute({
      providerId: "openai-compatible",
      modelId: "fixture-model",
      baseURL: "https://fixture.invalid/v1",
    }).authPolicy).toBe("optional");
  });

  it("keeps fixed preset authentication even when a caller requests none", () => {
    expect(resolveModelRoute({
      servicePresetId: "opencode-go",
      providerId: "openai-compatible",
      modelId: "fixture-model",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
      credentialPolicy: "none",
    }).authPolicy).toBe("required");
  });

  it("uses the binding API when the request omits an explicit API format", () => {
    expect(resolveModelRoute({
      servicePresetId: "xai",
      providerId: "openai-compatible",
      modelId: "grok-4.3",
    })).toMatchObject({
      apiFormat: "openai-responses",
      api: "openai-responses",
      endpointProfile: "xai-responses",
    });
  });

  it("keeps OpenRouter on its legacy Chat binding", () => {
    expect(resolveModelRoute({
      servicePresetId: "openrouter",
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
    })).toMatchObject({
      apiFormat: "openai-chat-completions",
      api: "openai-completions",
      endpointProfile: "openrouter-legacy-chat",
    });
  });

  it.each([
    ["openai", "openai", "openai-chat-completions", "openai-completions"],
    ["openrouter", "openrouter", "openai-responses", "openai-responses"],
    ["xai", "openai-compatible", "openai-chat-completions", "openai-completions"],
    ["custom-openai-compatible", "openai-compatible", "openai-responses", "openai-responses"],
  ])("preserves an explicit %s model protocol override", (servicePresetId, providerId, apiFormat, api) => {
    const route = resolveModelRoute({ servicePresetId, providerId, apiFormat, modelId: "exact-model", baseURL: "https://exact.example/v1" });
    expect(route.reason).toBeUndefined();
    expect(route).toMatchObject({ modelId: "exact-model", wireModelId: "exact-model", baseURL: "https://exact.example/v1", api });
  });

  it.each(["custom-openai-compatible", "deepseek", "opencode-go"])(
    "accepts the single-model A/G override on the %s openai-compatible connection", (servicePresetId) => {
      for (const [apiFormat, api] of [
        ["anthropic-messages", "anthropic-messages"],
        ["gemini-generate-content", "google-generative-ai"],
      ]) {
        const route = resolveModelRoute({ servicePresetId, providerId: "openai-compatible", apiFormat, modelId: "exact-model", baseURL: "https://exact.example/v1" });
        expect(route.reason).toBeUndefined();
        expect(route).toMatchObject({ apiFormat, api, baseURL: "https://exact.example/v1" });
      }
    });

  it("keeps the branded preset protocol families closed to foreign overrides", () => {
    expect(resolveModelRoute({
      servicePresetId: "anthropic", providerId: "anthropic", apiFormat: "openai-responses", modelId: "claude-fixture", baseURL: "https://proxy.example/v1",
    })).toMatchObject({ reason: "unsupported-api" });
    expect(resolveModelRoute({
      servicePresetId: "gemini", providerId: "gemini", apiFormat: "anthropic-messages", modelId: "gemini-fixture", baseURL: "https://proxy.example/v1",
    })).toMatchObject({ reason: "unsupported-api" });
  });

  it("rejects an unknown explicit API instead of silently changing protocol", () => {
    expect(resolveModelRoute({
      servicePresetId: "deepseek",
      providerId: "openai-compatible",
      modelId: "deepseek-chat",
      apiFormat: "future-wire-api",
      baseURL: "https://api.deepseek.com",
    })).toMatchObject({
      apiFormat: "openai-chat-completions",
      reason: "unsupported-api",
    });
  });

  it("normalizes whitespace around the preset before applying its binding", () => {
    expect(resolveModelRoute({
      servicePresetId: " custom-openai-compatible ",
      providerId: "openai-compatible",
      modelId: "local-model",
      credentialPolicy: "none",
      baseURL: "http://localhost:1234/v1",
    })).toMatchObject({
      servicePresetId: "custom-openai-compatible",
      authPolicy: "none",
    });
  });
});
