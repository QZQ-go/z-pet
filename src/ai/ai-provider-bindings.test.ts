import { describe, expect, test } from "vitest"
import { AI_SERVICE_PRESET_IDS } from "./ai-service-preset-catalog"
import {
  getAiProviderBinding,
  listAiProviderBindings,
  resolveAiProviderBinding,
} from "./ai-provider-bindings"

describe("Pi provider bindings (ZP-2026-0129 P1)", () => {
  test.each([
    ["openai", "openai"],
    ["openrouter", "openrouter"],
    ["xai", "openai-compatible"],
    ["custom-openai-compatible", "openai-compatible"],
  ] as const)("keeps explicit Chat/Responses override identity for %s", (servicePresetId, providerId) => {
    for (const apiFormat of ["openai-responses", "openai-chat-completions"] as const) {
      const result = resolveAiProviderBinding({ servicePresetId, providerId, modelId: "exact/model", apiFormat, baseURL: "https://custom.example.test/v1" })
      expect(result.reason).toBeUndefined()
      expect(result).toMatchObject({
        servicePresetId,
        wireModelId: "exact/model",
        apiFormat,
        api: apiFormat === "openai-chat-completions" ? "openai-completions" : "openai-responses",
        baseURL: "https://custom.example.test/v1",
      })
    }
  })
  test("accepts the single-model A/G override on openai-compatible connections", () => {
    for (const apiFormat of ["anthropic-messages", "gemini-generate-content"] as const) {
      const result = resolveAiProviderBinding({ servicePresetId: "custom-openai-compatible", providerId: "openai-compatible", modelId: "exact/model", apiFormat, baseURL: "https://custom.example.test/v1" })
      expect(result.reason).toBeUndefined()
      expect(result).toMatchObject({
        servicePresetId: "custom-openai-compatible",
        wireModelId: "exact/model",
        apiFormat,
        api: apiFormat === "anthropic-messages" ? "anthropic-messages" : "google-generative-ai",
        baseURL: "https://custom.example.test/v1",
      })
    }
    // The branded presets keep their own protocol family.
    expect(resolveAiProviderBinding({ servicePresetId: "gemini", providerId: "gemini", modelId: "gemini-2.5-flash", apiFormat: "openai-responses" }).reason).toBe("unsupported-api")
    expect(resolveAiProviderBinding({ servicePresetId: "anthropic", providerId: "anthropic", modelId: "claude-sonnet-4-5", apiFormat: "openai-chat-completions" }).reason).toBe("unsupported-api")
  })

  test("covers every product preset exactly once", () => {    const bindings = listAiProviderBindings()
    expect(bindings.map((binding) => binding.servicePresetId)).toEqual([...AI_SERVICE_PRESET_IDS])
    expect(new Set(bindings.map((binding) => binding.servicePresetId)).size).toBe(26)
    expect(bindings.every((binding) => binding.endpointProfile && binding.authPolicy)).toBe(true)
  })

  test("keeps the four GLM routes and package scopes distinct", () => {
    const ids = ["zhipu-glm", "zhipu-glm-coding", "zai-glm", "zai-glm-coding"] as const
    const profiles = ids.map((id) => getAiProviderBinding(id).endpointProfile)
    expect(new Set(profiles).size).toBe(4)
    expect(getAiProviderBinding("zhipu-glm-coding").upstreamProviderId).toBe("zai-coding-cn")
    expect(getAiProviderBinding("zai-glm-coding").upstreamProviderId).toBe("zai")
    expect(getAiProviderBinding("zai-glm").upstreamProviderId).toBe("openai-compatible")
  })

  test.each([
    ["qwen-dashscope", "dashscope-cn-payg"],
    ["opencode-go", "opencode-go-legacy-chat"],
    ["mistral", "mistral-legacy-chat"],
    ["minimax", "minimax-global-chat"],
    ["openrouter", "openrouter-legacy-chat"],
  ] as const)("keeps %s on its explicit legacy endpoint profile", (id, profile) => {
    expect(getAiProviderBinding(id).endpointProfile).toBe(profile)
    expect(getAiProviderBinding(id).api).toBe("openai-completions")
  })

  test("resolves model override and preset endpoint without reading secrets", () => {
    expect(resolveAiProviderBinding({
      servicePresetId: "deepseek",
      providerId: "openai-compatible",
      modelId: "deepseek-v4-flash",
      upstreamModelId: " provider/deepseek-v4-flash ",
    })).toMatchObject({
      endpointProfile: "deepseek-api",
      api: "openai-completions",
      apiFormat: "openai-chat-completions",
      wireModelId: "provider/deepseek-v4-flash",
      baseURL: "https://api.deepseek.com",
      authPolicy: "required",
    })
  })

  test("rejects cross-provider preset usage and missing compatible endpoints", () => {
    expect(resolveAiProviderBinding({
      servicePresetId: "openai",
      providerId: "openai-compatible",
      modelId: "model",
    }).reason).toBe("provider-mismatch")
    expect(resolveAiProviderBinding({
      providerId: "openai-compatible",
      modelId: "model",
    }).reason).toBe("missing-base-url")
    expect(resolveAiProviderBinding({
      servicePresetId: "does-not-exist",
      providerId: "openai-compatible",
      modelId: "model",
      baseURL: "https://example.test/v1",
    }).reason).toBe("unknown-preset")
    expect(resolveAiProviderBinding({
      servicePresetId: "does-not-exist",
      providerId: "openai-compatible",
      modelId: "model",
    }).reason).toBe("unknown-preset")
    expect(resolveAiProviderBinding({
      servicePresetId: "  custom-openai-compatible  ",
      providerId: "openai-compatible",
      modelId: "model",
      credentialPolicy: "none",
      baseURL: "http://localhost:1234/v1",
    })).toMatchObject({
      servicePresetId: "custom-openai-compatible",
      authPolicy: "none",
    })
  })
})
