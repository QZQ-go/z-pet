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
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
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
      phaseOne: { textStreaming: true, toolCalls: true, vision: false, reasoning: false },
    })

    expect(getAiProvider("opencode-go")).toMatchObject({
      id: "opencode-go",
      displayName: "OpenCode Go",
      adapterPackage: "@ai-sdk/openai-compatible",
      credentialEnvVars: ["OPENCODE_API_KEY", "OPENCODE_GO_API_KEY"],
      defaultModelId: "kimi-k2.6",
      recommendedModelIds: ["kimi-k2.6", "deepseek-v4-pro", "deepseek-v4-flash", "qwen3.6-plus", "minimax-m2.7", "glm-5.1"],
      phaseOne: { textStreaming: true, toolCalls: false, vision: false, reasoning: false },
    })
    expect(getAiProvider("opencode-go")).not.toHaveProperty("publicModelsEndpoint")

    expect(JSON.stringify(listAiProviders())).not.toContain("apiKey")
    expect(JSON.stringify(listAiProviders())).not.toContain("secret")
  })
})
