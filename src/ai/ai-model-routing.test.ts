import { describe, expect, test } from "vitest"

import { listAiProviders } from "./ai-provider-registry"
import { OPENCODE_GO_BASE_URL, resolveAiModelRoute } from "./ai-model-routing"

describe("AI model routing", () => {
  test("keeps provider preset default API formats aligned with model routing", () => {
    for (const provider of listAiProviders()) {
      expect(resolveAiModelRoute(provider.id, provider.defaultModelId).apiFormat).toBe(provider.defaultApiFormat)
    }
  })

  test("keeps WeCode on the native OpenAI responses transport", () => {
    expect(resolveAiModelRoute("openai-compatible", "openai/gpt-5.5")).toMatchObject({
      apiFormat: "openai-responses",
      transport: "native-openai-responses",
      endpointKind: "responses",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
  })

  test("routes OpenCode Go models by protocol family", () => {
    expect(resolveAiModelRoute("opencode-go", "kimi-k2.6")).toMatchObject({
      apiFormat: "openai-chat-completions",
      transport: "native-openai-chat-completions",
      endpointKind: "chat-completions",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
    expect(resolveAiModelRoute("opencode-go", "minimax-m2.7")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      transport: "sdk-anthropic",
      endpointKind: "messages",
      usesNativeCredentialBoundary: false,
      toolCalls: false,
    })
    expect(resolveAiModelRoute("opencode-go", "qwen3.6-plus")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      transport: "sdk-alibaba",
      endpointKind: "chat-completions",
      usesNativeCredentialBoundary: false,
      toolCalls: false,
    })
    expect(OPENCODE_GO_BASE_URL).toBe("https://opencode.ai/zen/go/v1")
  })

  test("allows OpenAI-compatible endpoints to explicitly use chat-completions", () => {
    expect(resolveAiModelRoute("openai-compatible", "local-model", "openai-chat-completions")).toMatchObject({
      apiFormat: "openai-chat-completions",
      transport: "native-openai-chat-completions",
      endpointKind: "chat-completions",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
  })

  test("routes Anthropic Messages API through the native credential boundary by default", () => {
    expect(resolveAiModelRoute("anthropic", "claude-sonnet-4-5")).toMatchObject({
      apiFormat: "anthropic-messages",
      transport: "native-anthropic-messages",
      endpointKind: "messages",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
    expect(resolveAiModelRoute("anthropic", "claude-sonnet-4-5", "ai-sdk-adapter-fallback")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      transport: "sdk-anthropic",
      endpointKind: "sdk-adapter",
      usesNativeCredentialBoundary: false,
      toolCalls: false,
    })
  })

  test("routes Gemini GenerateContent through the native credential boundary by default", () => {
    expect(resolveAiModelRoute("gemini", "gemini-2.5-flash")).toMatchObject({
      apiFormat: "gemini-generate-content",
      transport: "native-gemini-generate-content",
      endpointKind: "generate-content",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
    expect(resolveAiModelRoute("gemini", "gemini-2.5-flash", "ai-sdk-adapter-fallback")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      transport: "sdk-google",
      endpointKind: "sdk-adapter",
      usesNativeCredentialBoundary: false,
      toolCalls: false,
    })
  })

  test("enables tool calls only for verified AI SDK fallback routes", () => {
    expect(resolveAiModelRoute("openai", "gpt-4.1-mini")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      transport: "sdk-openai",
      usesNativeCredentialBoundary: false,
      toolCalls: true,
    })
    expect(resolveAiModelRoute("openrouter", "openai/gpt-4o-mini")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      transport: "sdk-openrouter",
      usesNativeCredentialBoundary: false,
      toolCalls: true,
    })
    expect(resolveAiModelRoute("anthropic", "claude-sonnet-4-5", "ai-sdk-adapter-fallback")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      toolCalls: false,
    })
    expect(resolveAiModelRoute("gemini", "gemini-2.5-flash", "ai-sdk-adapter-fallback")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      toolCalls: false,
    })
    expect(resolveAiModelRoute("opencode-go", "qwen3.6-plus")).toMatchObject({
      apiFormat: "ai-sdk-adapter-fallback",
      toolCalls: false,
    })
  })

  test("keeps provider catalog default route tool call metadata aligned", () => {
    for (const provider of listAiProviders()) {
      const route = resolveAiModelRoute(provider.id, provider.defaultModelId, provider.defaultApiFormat)
      expect(provider.phaseOne.toolCalls).toBe(route.toolCalls)
    }
  })
})
