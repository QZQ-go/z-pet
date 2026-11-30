import { describe, expect, test } from "vitest"
import { projectAiModelCatalog, toAiCatalogModel, type AiModelCatalogDto } from "./ai-model-catalog"

const catalog: AiModelCatalogDto = {
  schemaVersion: 1,
  sdkVersion: "1.5.2",
  catalogRevision: "pi:1.5.2:test",
  profileId: "openai-api",
  upstreamProviderId: "openai",
  models: [{
    id: "gpt-test",
    providerId: "openai",
    displayName: "GPT Test",
    api: "openai-responses",
    contextWindowTokens: 128000,
    supportsVision: true,
    supportsToolCalls: "unknown",
  }],
}

describe("Pi model catalog projection (ZP-2026-0129 P1)", () => {
  test("keeps catalog candidates separate from user membership", () => {
    const existing = [{
      id: "gpt-test",
      displayName: "My name",
      enabled: true,
      added: true,
      source: "manual" as const,
      apiFormat: "openai-chat-completions" as const,
      modelAlias: "local-alias",
    }]
    const candidates = projectAiModelCatalog(catalog, {
      api: "openai-responses",
      apiFormat: "openai-responses",
      wireModelId: "gpt-test",
      endpointProfile: "openai-api",
      upstreamProviderId: "openai",
      catalogProviderId: "openai",
    }, existing)
    expect(candidates[0]).toMatchObject({ source: "user", catalogRevision: "pi:1.5.2:test" })
    expect(candidates[0].model).toEqual(existing[0])
  })

  test("does not add new catalog items to the user's pool or turn unknown into false", () => {
    const candidates = projectAiModelCatalog(catalog, {
      api: "openai-responses",
      apiFormat: "openai-responses",
      wireModelId: "gpt-test",
      endpointProfile: "openai-api",
      upstreamProviderId: "openai",
      catalogProviderId: "openai",
      servicePresetId: "openai",
    })
    expect(candidates[0].model).toMatchObject({
      id: "gpt-test",
      enabled: false,
      added: false,
      source: "recommended",
      supportsVision: true,
      contextWindowTokens: 128000,
    })
    expect(candidates[0].model.supportsToolCalls).toBeUndefined()
  })

  test("does not project a catalog from another endpoint or provider binding", () => {
    const existing = [{
      id: "manual",
      enabled: true,
      added: true,
      source: "manual" as const,
    }]
    expect(projectAiModelCatalog(catalog, {
      api: "openai-responses",
      apiFormat: "openai-responses",
      wireModelId: "gpt-test",
      endpointProfile: "openrouter-legacy-chat",
      upstreamProviderId: "openrouter",
      catalogProviderId: "openrouter",
    }, existing)).toEqual([{ model: existing[0], source: "user" }])
  })

  test("normalizes only bounded Pi model fields", () => {
    expect(toAiCatalogModel({
      id: "model",
      provider: "openai",
      name: "Model",
      api: "openai-responses",
      input: ["text", "image"],
      contextWindow: 100,
      maxTokens: 20,
    })).toEqual({
      id: "model",
      providerId: "openai",
      displayName: "Model",
      api: "openai-responses",
      contextWindowTokens: 100,
      maxOutputTokens: 20,
      supportsVision: true,
      supportsToolCalls: "unknown",
    })
    expect(toAiCatalogModel({ id: "", provider: "openai" })).toBeUndefined()
  })

  test("accepts the worker catalog DTO field names without losing capabilities", () => {
    expect(toAiCatalogModel({
      id: "grok-4.3",
      providerId: "xai",
      displayName: "Grok 4.3",
      api: "openai-responses",
      contextWindowTokens: 1_000_000,
      maxOutputTokens: 30_000,
      supportsVision: true,
      supportsToolCalls: "unknown",
    })).toEqual({
      id: "grok-4.3",
      providerId: "xai",
      displayName: "Grok 4.3",
      api: "openai-responses",
      contextWindowTokens: 1_000_000,
      maxOutputTokens: 30_000,
      supportsVision: true,
      supportsToolCalls: "unknown",
    })
  })

  test("projects only explicit reasoning metadata for its matching provider and API", () => {
    const reasoningCatalog: AiModelCatalogDto = {
      ...catalog,
      models: [{
        id: "gpt-reasoning",
        providerId: "openai",
        api: "openai-responses",
        reasoning: true,
        compat: { supportsReasoningEffort: true },
        thinkingLevelMap: { off: null, low: "low", medium: "medium", high: "high", max: "max" },
      }],
    }
    const binding = {
      api: "openai-responses" as const,
      apiFormat: "openai-responses" as const,
      wireModelId: "gpt-reasoning",
      endpointProfile: "openai-api",
      upstreamProviderId: "openai",
      catalogProviderId: "openai",
      servicePresetId: "openai" as const,
    }
    const projected = projectAiModelCatalog(reasoningCatalog, binding)
    expect(projected[0].model.reasoningProfile).toEqual({
      source: "catalog",
      capability: "supported",
      control: "effort",
      apiFormat: "openai-responses",
      servicePresetId: "openai",
      endpointProfile: "openai-api",
      thinkingLevelMap: { off: null, low: "low", medium: "medium", high: "high", max: "max" },
    })
    expect(projectAiModelCatalog({
      ...reasoningCatalog,
      models: [{ ...reasoningCatalog.models[0], api: "openai-completions" }],
    }, binding)[0].model.reasoningProfile).toBeUndefined()
    expect(projectAiModelCatalog({
      ...reasoningCatalog,
      models: [{ ...reasoningCatalog.models[0], providerId: "anthropic" }],
    }, binding)).toEqual([])
    expect(projectAiModelCatalog({
      ...reasoningCatalog,
      models: [{ ...reasoningCatalog.models[0], providerId: "anthropic" }],
    }, binding, [{ id: "gpt-reasoning", enabled: true, source: "manual" }])).toMatchObject([
      { model: { id: "gpt-reasoning" }, source: "user" },
    ])
  })

  test("does not infer selectable effort levels from reasoning support alone", () => {
    const projected = projectAiModelCatalog({
      ...catalog,
      models: [{ id: "gpt-reasoning", providerId: "openai", api: "openai-responses", reasoning: true }],
    }, {
      api: "openai-responses",
      apiFormat: "openai-responses",
      wireModelId: "gpt-reasoning",
      endpointProfile: "openai-api",
      upstreamProviderId: "openai",
      catalogProviderId: "openai",
      servicePresetId: "openai",
    })

    expect(projected[0].model.reasoningProfile).toMatchObject({ capability: "unknown", control: "toggle" })
    expect(projected[0].model.reasoningProfile?.thinkingLevelMap).toBeUndefined()
  })
})
