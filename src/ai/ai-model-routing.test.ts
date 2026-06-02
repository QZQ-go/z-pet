import { describe, expect, test } from "vitest"

import { listAiProviders } from "./ai-provider-registry"
import { resolveAiModelRoute } from "./ai-model-routing"

describe("AI model routing", () => {
  test("keeps provider preset default API formats aligned with model routing", () => {
    for (const provider of listAiProviders()) {
      expect(resolveAiModelRoute(provider.id, provider.defaultModelId).apiFormat).toBe(provider.defaultApiFormat)
    }
  })

  test("keeps OpenAI-compatible responses on the native transport by default", () => {
    expect(resolveAiModelRoute("openai-compatible", "gpt-4o-mini")).toMatchObject({
      apiFormat: "openai-responses",
      transport: "native-openai-responses",
      endpointKind: "responses",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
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

  test("allows a model-level route to override OpenCode Go models to Messages", () => {
    expect(resolveAiModelRoute({
      providerId: "openai-compatible",
      modelId: "minimax-m2.7",
      apiFormat: "openai-chat-completions",
      model: { apiFormat: "anthropic-messages" },
    })).toMatchObject({
      apiFormat: "anthropic-messages",
      transport: "native-anthropic-messages",
      endpointKind: "messages",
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
  })

  test("keeps provider catalog default route tool call metadata aligned", () => {
    for (const provider of listAiProviders()) {
      const route = resolveAiModelRoute(provider.id, provider.defaultModelId, provider.defaultApiFormat)
      expect(provider.phaseOne.toolCalls).toBe(route.toolCalls)
    }
  })

  test("enables vision from explicit model metadata or known native multimodal model ids", () => {
    expect(resolveAiModelRoute({
      providerId: "openai-compatible",
      modelId: "local-vision",
      model: { supportsVision: true },
    })).toMatchObject({
      providerId: "openai-compatible",
      vision: true,
    })
    expect(resolveAiModelRoute("openai-compatible", "gpt-5.5")).toMatchObject({
      vision: true,
    })
    expect(resolveAiModelRoute("openai-compatible", "openai/gpt-5.5")).toMatchObject({
      vision: true,
    })
    expect(resolveAiModelRoute("openai-compatible", "gpt-4o-mini", "openai-chat-completions")).toMatchObject({
      vision: true,
    })
    expect(resolveAiModelRoute("openai-compatible", "gpt-4.1-mini")).toMatchObject({
      vision: true,
    })
    expect(resolveAiModelRoute("openai-compatible", "local-vision")).toMatchObject({
      vision: false,
    })
    expect(resolveAiModelRoute("openai-compatible", "gpt-3.5-turbo")).toMatchObject({
      vision: false,
    })
    expect(resolveAiModelRoute({
      providerId: "openai-compatible",
      modelId: "gpt-5.5",
      model: { supportsVision: false },
    })).toMatchObject({
      vision: false,
    })
    expect(resolveAiModelRoute("gemini", "gemini-2.5-flash", "ai-sdk-adapter-fallback")).toMatchObject({
      vision: false,
    })
  })

  test("keeps SDK fallback routes text-only even when model metadata reports vision", () => {
    expect(resolveAiModelRoute({
      providerId: "openai",
      modelId: "gpt-4o-mini",
      model: { supportsVision: true },
    })).toMatchObject({
      transport: "sdk-openai",
      vision: false,
    })
    expect(resolveAiModelRoute({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      model: { supportsVision: true },
    })).toMatchObject({
      transport: "sdk-openrouter",
      vision: false,
    })
  })
})
