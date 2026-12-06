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
    ])

    expect(listAiProviders().map((provider) => provider.id)).toEqual(AI_TEXT_STREAM_PROVIDER_IDS)
  })

  test("describes provider packages, defaults, and env fallbacks without embedding credentials", () => {
    expect(getAiProvider("openai")).toMatchObject({
      id: "openai",
      displayName: "OpenAI",
      credentialEnvVars: ["OPENAI_API_KEY"],
      defaultModelId: "gpt-6.2-sol",
      recommendedModelIds: ["gpt-6.2-sol", "gpt-6-luna", "gpt-6.2-astra"],
      defaultApiFormat: "openai-responses",
      supportedApiFormats: ["openai-responses", "openai-chat-completions"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("openai-compatible")).toMatchObject({
      id: "openai-compatible",
      displayName: "OpenAI-compatible endpoint",
      requiresBaseUrl: true,
      credentialEnvVars: ["OPENAI_COMPATIBLE_API_KEY"],
      defaultModelId: "gpt-6.2-sol",
      recommendedModelIds: ["gpt-6.2-sol", "gpt-6-luna", "local-model"],
      defaultApiFormat: "openai-responses",
      supportedApiFormats: ["openai-responses", "openai-chat-completions"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("anthropic")).toMatchObject({
      id: "anthropic",
      defaultApiFormat: "anthropic-messages",
      supportedApiFormats: ["anthropic-messages"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("gemini")).toMatchObject({
      id: "gemini",
      defaultApiFormat: "gemini-generate-content",
      supportedApiFormats: ["gemini-generate-content"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("openrouter")).toMatchObject({
      id: "openrouter",
      defaultApiFormat: "openai-chat-completions",
      supportedApiFormats: ["openai-chat-completions", "openai-responses"],
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(JSON.stringify(listAiProviders())).not.toContain("apiKey")
    expect(JSON.stringify(listAiProviders())).not.toContain("secret")
    expect(JSON.stringify(listAiProviders())).not.toContain("WeCode")
    expect(JSON.stringify(listAiProviders())).not.toContain("OpenCode Go")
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
        defaultApiFormat: "openai-responses",
        supportedApiFormats: ["openai-responses", "openai-chat-completions"],
      },
      anthropic: {
        defaultApiFormat: "anthropic-messages",
        supportedApiFormats: ["anthropic-messages"],
      },
      gemini: {
        defaultApiFormat: "gemini-generate-content",
        supportedApiFormats: ["gemini-generate-content"],
      },
      openrouter: {
        defaultApiFormat: "openai-chat-completions",
        supportedApiFormats: ["openai-chat-completions", "openai-responses"],
      },
      "openai-compatible": {
        defaultApiFormat: "openai-responses",
        supportedApiFormats: ["openai-responses", "openai-chat-completions"],
      },
    })
  })
})
