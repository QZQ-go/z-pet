import { describe, expect, test } from "vitest"

import {
  AI_TEXT_STREAM_PROVIDER_IDS,
  getAiProvider,
  listAiProviders,
} from "./ai-provider-registry"

describe("AI provider registry", () => {
  test("lists the first-phase text streaming providers", () => {
    expect(AI_TEXT_STREAM_PROVIDER_IDS).toEqual([
      "openai",
      "anthropic",
      "gemini",
      "openrouter",
      "openai-compatible",
      "opencode-go",
    ])

    expect(listAiProviders().map((provider) => provider.id)).toEqual(AI_TEXT_STREAM_PROVIDER_IDS)
  })

  test("describes provider packages, defaults, and env fallbacks without embedding credentials", () => {
    expect(getAiProvider("openai")).toMatchObject({
      id: "openai",
      displayName: "OpenAI",
      adapterPackage: "@ai-sdk/openai",
      credentialEnvVars: ["OPENAI_API_KEY"],
      defaultModelId: "gpt-4o-mini",
      recommendedModelIds: ["gpt-4o-mini", "gpt-4.1-mini"],
      defaultApiFormat: "ai-sdk-adapter-fallback",
      supportedApiFormats: ["ai-sdk-adapter-fallback"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("openai-compatible")).toMatchObject({
      id: "openai-compatible",
      displayName: "WeCode / OpenAI-compatible endpoint",
      adapterPackage: "@ai-sdk/openai-compatible",
      requiresBaseUrl: true,
      credentialEnvVars: ["WECODE_API_KEY"],
      defaultModelId: "openai/gpt-5.5",
      recommendedModelIds: ["openai/gpt-5.5", "gpt-5.5"],
      defaultBaseURL: "https://api.wecodemaster.com/v1",
      defaultApiFormat: "openai-responses",
      supportedApiFormats: ["openai-responses", "openai-chat-completions"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("anthropic")).toMatchObject({
      id: "anthropic",
      defaultApiFormat: "anthropic-messages",
      supportedApiFormats: ["anthropic-messages", "ai-sdk-adapter-fallback"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("gemini")).toMatchObject({
      id: "gemini",
      defaultApiFormat: "gemini-generate-content",
      supportedApiFormats: ["gemini-generate-content", "ai-sdk-adapter-fallback"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("opencode-go")).toMatchObject({
      id: "opencode-go",
      displayName: "OpenCode Go",
      adapterPackage: "@ai-sdk/openai-compatible",
      credentialEnvVars: ["OPENCODE_API_KEY", "OPENCODE_GO_API_KEY"],
      defaultModelId: "kimi-k2.6",
      recommendedModelIds: ["kimi-k2.6", "deepseek-v4-pro", "deepseek-v4-flash", "qwen3.6-plus", "minimax-m2.7", "glm-5.1"],
      defaultApiFormat: "openai-chat-completions",
      supportedApiFormats: ["openai-chat-completions"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })
    expect(getAiProvider("openrouter")).toMatchObject({
      id: "openrouter",
      defaultApiFormat: "ai-sdk-adapter-fallback",
      supportedApiFormats: ["ai-sdk-adapter-fallback"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })
    expect(getAiProvider("opencode-go")).not.toHaveProperty("publicModelsEndpoint")

    expect(JSON.stringify(listAiProviders())).not.toContain("apiKey")
    expect(JSON.stringify(listAiProviders())).not.toContain("secret")
  })

  test("keeps provider preset API format defaults and advanced options in the catalog", () => {
    const providers = listAiProviders()

    for (const provider of providers) {
      expect(provider.supportedApiFormats.length).toBeGreaterThan(0)
      expect(provider.supportedApiFormats).toContain(provider.defaultApiFormat)
    }

    expect(Object.fromEntries(
      providers.map((provider) => [
        provider.id,
        {
          defaultApiFormat: provider.defaultApiFormat,
          supportedApiFormats: provider.supportedApiFormats,
        },
      ]),
    )).toEqual({
      openai: {
        defaultApiFormat: "ai-sdk-adapter-fallback",
        supportedApiFormats: ["ai-sdk-adapter-fallback"],
      },
      anthropic: {
        defaultApiFormat: "anthropic-messages",
        supportedApiFormats: ["anthropic-messages", "ai-sdk-adapter-fallback"],
      },
      gemini: {
        defaultApiFormat: "gemini-generate-content",
        supportedApiFormats: ["gemini-generate-content", "ai-sdk-adapter-fallback"],
      },
      openrouter: {
        defaultApiFormat: "ai-sdk-adapter-fallback",
        supportedApiFormats: ["ai-sdk-adapter-fallback"],
      },
      "openai-compatible": {
        defaultApiFormat: "openai-responses",
        supportedApiFormats: ["openai-responses", "openai-chat-completions"],
      },
      "opencode-go": {
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions"],
      },
    })
  })
})
