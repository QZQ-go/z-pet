import { describe, expect, test } from "vitest"

import { createAiConnectionCredentialRef } from "./ai-credential-store"
import { listAiProviders } from "./ai-provider-registry"
import { resolveAiModelRoute, resolveAiTitleTaskModelRoute } from "./ai-model-routing"

describe("AI model routing", () => {
  test.each([
    ["openai-responses", "native-openai-responses", "responses"],
    ["openai-chat-completions", "native-openai-chat-completions", "chat-completions"],
  ] as const)("preserves explicit OpenAI %s overrides through the host boundary", (apiFormat, transport, endpointKind) => {
    expect(resolveAiModelRoute({
      providerId: "openai",
      modelId: "local-alias",
      apiFormat: "ai-sdk-adapter-fallback",
      model: { apiFormat, upstreamModelId: "provider/exact-model", supportsVision: true },
    })).toMatchObject({
      modelId: "provider/exact-model", apiFormat, transport, endpointKind,
      usesNativeCredentialBoundary: true, vision: true,
    })
    expect(resolveAiModelRoute("openai", "local-alias")).toMatchObject({
      apiFormat: "openai-responses",
      transport: "native-openai-responses",
      usesNativeCredentialBoundary: true,
    })
  })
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

  test("allows a model-level route to override custom endpoints to Gemini GenerateContent", () => {
    expect(resolveAiModelRoute({
      providerId: "openai-compatible",
      modelId: "gemini-3-flash",
      apiFormat: "openai-chat-completions",
      model: { apiFormat: "gemini-generate-content" },
    })).toMatchObject({
      apiFormat: "gemini-generate-content",
      transport: "native-gemini-generate-content",
      endpointKind: "generate-content",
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
      apiFormat: "anthropic-messages",
      transport: "native-anthropic-messages",
      endpointKind: "messages",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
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
      apiFormat: "gemini-generate-content",
      transport: "native-gemini-generate-content",
      endpointKind: "generate-content",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
  })

  test("keeps every preset on its native route with tool call metadata", () => {
    expect(resolveAiModelRoute("openai", "gpt-4.1-mini")).toMatchObject({
      apiFormat: "openai-responses",
      transport: "native-openai-responses",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
    expect(resolveAiModelRoute("openrouter", "openai/gpt-4o-mini")).toMatchObject({
      apiFormat: "openai-chat-completions",
      transport: "native-openai-chat-completions",
      usesNativeCredentialBoundary: true,
      toolCalls: true,
    })
    expect(resolveAiModelRoute("anthropic", "claude-sonnet-4-5")).toMatchObject({
      apiFormat: "anthropic-messages",
      toolCalls: true,
    })
    expect(resolveAiModelRoute("gemini", "gemini-2.5-flash")).toMatchObject({
      apiFormat: "gemini-generate-content",
      toolCalls: true,
    })
  })

  test("keeps provider catalog default route tool call metadata aligned", () => {
    for (const provider of listAiProviders()) {
      const route = resolveAiModelRoute(provider.id, provider.defaultModelId, provider.defaultApiFormat)
      expect(provider.phaseOne.toolCalls).toBe(route.toolCalls)
    }
  })

  test("enables vision only from explicit model metadata, never from model id names (ZP-2026-0088)", () => {
    expect(resolveAiModelRoute({
      providerId: "openai-compatible",
      modelId: "local-vision",
      model: { supportsVision: true },
    })).toMatchObject({
      providerId: "openai-compatible",
      vision: true,
    })
    expect(resolveAiModelRoute({
      providerId: "openai-compatible",
      modelId: "local-vision",
      model: { supportsVision: false },
    })).toMatchObject({
      vision: false,
    })
    // 未验证模型不从 gpt-4o / gpt-4.1 / gpt-5 等名称猜测视觉能力；unknown 一律保守为 false。
    expect(resolveAiModelRoute("openai-compatible", "gpt-5.5")).toMatchObject({
      vision: false,
    })
    expect(resolveAiModelRoute("openai-compatible", "openai/gpt-5.5")).toMatchObject({
      vision: false,
    })
    expect(resolveAiModelRoute("openai-compatible", "gpt-4o-mini", "openai-chat-completions")).toMatchObject({
      vision: false,
    })
    expect(resolveAiModelRoute("openai-compatible", "gpt-4.1-mini")).toMatchObject({
      vision: false,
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
    // 名称像多模态的模型，只有远端发现 metadata 确认后才放行图片。
    expect(resolveAiModelRoute({
      providerId: "openai-compatible",
      modelId: "gpt-4o-mini",
      model: { supportsVision: true },
    })).toMatchObject({
      vision: true,
    })
    expect(resolveAiModelRoute("gemini", "gemini-2.5-flash", "ai-sdk-adapter-fallback")).toMatchObject({
      vision: false,
    })
    expect(resolveAiModelRoute("openai", "gpt-4o-mini")).toMatchObject({ vision: false })
  })

  test("gates branded preset vision through explicit model metadata", () => {
    expect(resolveAiModelRoute({
      providerId: "openai",
      modelId: "gpt-4o-mini",
      model: { supportsVision: true },
    })).toMatchObject({
      transport: "native-openai-responses",
      vision: true,
    })
    expect(resolveAiModelRoute({
      providerId: "openrouter",
      modelId: "openai/gpt-4o-mini",
      model: { supportsVision: true },
    })).toMatchObject({
      transport: "native-openai-chat-completions",
      vision: true,
    })
    expect(resolveAiModelRoute("openai", "gpt-4o-mini")).toMatchObject({
      vision: false,
    })
  })

  test("resolves title task model references through connection and model route metadata", () => {
    const configuration = {
      testRevision: 0,
      id: "icu",
      providerId: "openai-compatible" as const,
      serviceName: "ICU",
      modelId: "gpt-5.5",
      modelIds: ["gpt-5.5", "minimax-m2.7"],
      credentialRef: createAiConnectionCredentialRef("icu"),
      apiFormat: "openai-chat-completions" as const,
      baseURL: "https://opencode.ai/inference/go/openai/v1",
      models: [
        {
          id: "gpt-5.5",
          enabled: true,
          source: "manual" as const,
        },
        {
          id: "minimax-m2.7",
          enabled: true,
          source: "manual" as const,
          apiFormat: "anthropic-messages" as const,
          upstreamModelId: "provider/minimax-m2.7",
          supportsVision: false,
          contextWindowTokens: 204_800,
          maxOutputTokens: 32_000,
          thinkingIntensity: "high" as const,
        },
      ],
    }

    expect(resolveAiTitleTaskModelRoute({
      titleTaskModel: {
        configurationId: "icu",
        modelId: "minimax-m2.7",
      },
      configurations: [configuration],
    })).toMatchObject({
      configurationId: "icu",
      providerId: "openai-compatible",
      modelId: "minimax-m2.7",
      credentialRef: "ai-connection:icu",
      baseURL: "https://opencode.ai/inference/go/openai/v1",
      apiFormat: "openai-chat-completions",
      model: {
        apiFormat: "anthropic-messages",
        upstreamModelId: "provider/minimax-m2.7",
        supportsVision: false,
        contextWindowTokens: 204_800,
        maxOutputTokens: 32_000,
        thinkingIntensity: "high",
      },
      route: {
        providerId: "openai-compatible",
        modelId: "provider/minimax-m2.7",
        apiFormat: "anthropic-messages",
        transport: "native-anthropic-messages",
        endpointKind: "messages",
      },
    })
  })

  test("skips title task model routes when the reference is missing or disabled", () => {
    const configuration = {
      testRevision: 0,
      id: "anthropic",
      providerId: "anthropic" as const,
      serviceName: "Anthropic",
      modelId: "claude-sonnet-4-5",
      modelIds: ["claude-sonnet-4-5"],
      credentialRef: createAiConnectionCredentialRef("anthropic"),
      models: [
        {
          id: "claude-sonnet-4-5",
          enabled: false,
          source: "recommended" as const,
        },
      ],
    }

    expect(resolveAiTitleTaskModelRoute({
      titleTaskModel: null,
      configurations: [configuration],
    })).toBeUndefined()
    expect(resolveAiTitleTaskModelRoute({
      titleTaskModel: {
        configurationId: "missing",
        modelId: "claude-sonnet-4-5",
      },
      configurations: [configuration],
    })).toBeUndefined()
    expect(resolveAiTitleTaskModelRoute({
      titleTaskModel: {
        configurationId: "anthropic",
        modelId: "claude-sonnet-4-5",
      },
      configurations: [configuration],
    })).toBeUndefined()
  })
})
