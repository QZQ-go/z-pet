import { describe, expect, it } from "vitest"
import { getAiModelReasoningOptions, getAiModelThinkingBudgetRange, isAiModelReasoningIntensitySupported } from "./ai-model-reasoning-capabilities"
import type { AiConnectionModel } from "./ai-settings-store"

function model(overrides: Partial<AiConnectionModel> = {}): AiConnectionModel {
  return {
    id: "deepseek-v4-pro",
    enabled: true,
    source: "recommended",
    reasoningProfile: {
      source: "catalog",
      modelId: "deepseek-v4-pro",
      capability: "supported",
      control: "effort",
      apiFormat: "openai-chat-completions",
      servicePresetId: "deepseek",
      endpointProfile: "deepseek-api",
      baseURL: "https://api.deepseek.com",
      thinkingFormat: "deepseek",
      thinkingLevelMap: { off: "disabled", low: "low", medium: "medium", high: "high", max: "max" },
    },
    ...overrides,
  }
}

const route = {
  providerId: "openai-compatible" as const,
  servicePresetId: "deepseek",
  modelId: "deepseek-v4-pro",
  apiFormat: "openai-chat-completions" as const,
  baseURL: "https://api.deepseek.com",
}

describe("model reasoning capability projection", () => {
  it("exposes only explicit levels and confirmed DeepSeek off support", () => {
    expect(getAiModelReasoningOptions({ ...route, model: model() })).toEqual([
      { value: "auto", label: "自动" },
      { value: "off", label: "关闭" },
      { value: "light", label: "轻" },
      { value: "medium", label: "中" },
      { value: "high", label: "高" },
      { value: "max", label: "最大" },
    ])
  })

  it("fails closed when the endpoint, API format or profile capability changes", () => {
    expect(getAiModelReasoningOptions({ ...route, baseURL: "https://proxy.example/v1", model: model() })).toEqual([{ value: "auto", label: "自动" }])
    expect(getAiModelReasoningOptions({ ...route, apiFormat: "openai-responses", model: model() })).toEqual([{ value: "auto", label: "自动" }])
    expect(getAiModelReasoningOptions({ ...route, model: model({ reasoningProfile: {
      ...model().reasoningProfile!, capability: "unknown",
    } }) })).toEqual([{ value: "auto", label: "自动" }])
  })

  it("accepts only currently exposed selections", () => {
    expect(isAiModelReasoningIntensitySupported({ ...route, model: model() }, "medium")).toBe(true)
    expect(isAiModelReasoningIntensitySupported({ ...route, model: model() }, "xhigh")).toBe(false)
  })

  it("returns a token-budget range only for a matching declared budget profile", () => {
    const budgetModel = model({ reasoningProfile: {
      ...model().reasoningProfile!,
      source: "manual",
      control: "token-budget",
      tokenBudget: { min: 1024, max: 16384, step: 1024 },
      requestMapping: { budget: { path: "reasoning.budget_tokens" } },
    } })
    expect(getAiModelReasoningOptions({ ...route, model: budgetModel })).toEqual([{ value: "auto", label: "自动" }])
    expect(getAiModelThinkingBudgetRange({ ...route, model: budgetModel })).toEqual({ min: 1024, max: 16384, step: 1024 })
    expect(getAiModelThinkingBudgetRange({ ...route, baseURL: "https://proxy.example/v1", model: budgetModel })).toBeUndefined()
  })
})
