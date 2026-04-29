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

  test("describes provider packages without embedding credentials", () => {
    expect(getAiProvider("openai")).toMatchObject({
      id: "openai",
      displayName: "OpenAI",
      adapterPackage: "@ai-sdk/openai",
      credentialEnvVars: ["OPENAI_API_KEY"],
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
    })

    expect(getAiProvider("openai-compatible")).toMatchObject({
      id: "openai-compatible",
      adapterPackage: "@ai-sdk/openai-compatible",
      requiresBaseUrl: true,
      credentialEnvVars: [],
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
    })

    expect(JSON.stringify(listAiProviders())).not.toContain("apiKey")
  })
})
