import { describe, expect, it } from "vitest";
import { resolveModelRoute } from "./model-resolver.mjs";

describe("Pi model resolver", () => {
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
