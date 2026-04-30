import { describe, expect, test } from "vitest"

import { AI_TEXT_STREAM_PROVIDER_IDS, getAiProvider, listAiProviders } from "./ai-provider-registry"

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
      adapterPackage: "@ai-sdk/openai",
      credentialEnvVars: ["OPENAI_API_KEY"],
      defaultModelId: "gpt-4o-mini",
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
    })

    expect(getAiProvider("openai-compatible")).toMatchObject({
      id: "openai-compatible",
      displayName: "WeCode / OpenAI-compatible endpoint",
      adapterPackage: "@ai-sdk/openai-compatible",
      requiresBaseUrl: true,
      credentialEnvVars: ["WECODE_API_KEY"],
      defaultModelId: "openai/gpt-5.5",
      defaultBaseURL: "https://api.wecodemaster.com/v1",
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
    })

    expect(JSON.stringify(listAiProviders())).not.toContain("apiKey")
    expect(JSON.stringify(listAiProviders())).not.toContain("secret")
  })
})
