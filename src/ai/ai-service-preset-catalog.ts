import type { AiApiFormat } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export const AI_SERVICE_PRESET_IDS = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "custom-openai-compatible",
  "opencode-go",
] as const

export type AiServicePresetId = (typeof AI_SERVICE_PRESET_IDS)[number]

export type AiModelDiscoveryConfig =
  | { type: "openai-models"; path?: "/models" }
  | { type: "openrouter-models" }
  | { type: "none"; reason?: string }

export type AiServicePresetDescriptor = {
  id: AiServicePresetId
  displayName: string
  providerId: AiTextStreamProviderId
  defaultModelId: string
  recommendedModelIds: readonly string[]
  defaultApiFormat: AiApiFormat
  supportedApiFormats: readonly AiApiFormat[]
  defaultBaseURL?: string
  modelDiscovery: AiModelDiscoveryConfig
  baseURLPlaceholder?: string
  helpURL?: string
  note?: string
}

export const OPENCODE_GO_SERVICE_PRESET_BASE_URL = "https://opencode.ai/zen/go/v1"

const AI_SERVICE_PRESETS: Record<AiServicePresetId, AiServicePresetDescriptor> = {
  openai: {
    id: "openai",
    displayName: "OpenAI",
    providerId: "openai",
    defaultModelId: "gpt-4o-mini",
    recommendedModelIds: ["gpt-4o-mini", "gpt-4.1-mini"],
    defaultApiFormat: "ai-sdk-adapter-fallback",
    supportedApiFormats: ["ai-sdk-adapter-fallback"],
    modelDiscovery: { type: "openai-models" },
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    providerId: "anthropic",
    defaultModelId: "claude-sonnet-4-5",
    recommendedModelIds: ["claude-sonnet-4-5", "claude-haiku-4-5"],
    defaultApiFormat: "anthropic-messages",
    supportedApiFormats: ["anthropic-messages", "ai-sdk-adapter-fallback"],
    defaultBaseURL: "https://api.anthropic.com/v1",
    modelDiscovery: { type: "none", reason: "Anthropic models are managed manually for now." },
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    providerId: "gemini",
    defaultModelId: "gemini-2.5-flash",
    recommendedModelIds: ["gemini-2.5-flash", "gemini-2.5-pro"],
    defaultApiFormat: "gemini-generate-content",
    supportedApiFormats: ["gemini-generate-content", "ai-sdk-adapter-fallback"],
    modelDiscovery: { type: "none", reason: "Gemini models are managed manually for now." },
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    providerId: "openrouter",
    defaultModelId: "openai/gpt-4o-mini",
    recommendedModelIds: ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4"],
    defaultApiFormat: "ai-sdk-adapter-fallback",
    supportedApiFormats: ["ai-sdk-adapter-fallback"],
    modelDiscovery: { type: "openrouter-models" },
  },
  "custom-openai-compatible": {
    id: "custom-openai-compatible",
    displayName: "自定义 OpenAI-compatible endpoint",
    providerId: "openai-compatible",
    defaultModelId: "gpt-4o-mini",
    recommendedModelIds: ["gpt-4o-mini", "gpt-4.1-mini", "local-model"],
    defaultApiFormat: "openai-responses",
    supportedApiFormats: ["openai-responses", "openai-chat-completions"],
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: "https://api.example.com/v1",
  },
  "opencode-go": {
    id: "opencode-go",
    displayName: "OpenCode Go",
    providerId: "openai-compatible",
    defaultModelId: "deepseek-v4-flash",
    recommendedModelIds: ["deepseek-v4-flash", "glm-5", "kimi-k2.5"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions", "openai-responses"],
    defaultBaseURL: OPENCODE_GO_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: OPENCODE_GO_SERVICE_PRESET_BASE_URL,
    helpURL: "https://opencode.ai/",
    note: "常规模型走 chat/completions；个别模型后续可在模型级请求格式中单独覆盖。",
  },
}

export function listAiServicePresets(): AiServicePresetDescriptor[] {
  return AI_SERVICE_PRESET_IDS.map((presetId) => ({ ...AI_SERVICE_PRESETS[presetId] }))
}

export function getAiServicePreset(presetId: AiServicePresetId): AiServicePresetDescriptor {
  return { ...AI_SERVICE_PRESETS[presetId] }
}

export function isAiServicePresetId(value: unknown): value is AiServicePresetId {
  return typeof value === "string" && AI_SERVICE_PRESET_IDS.includes(value as AiServicePresetId)
}

export function normalizeAiServiceBaseURL(baseURL: string | undefined): string | undefined {
  const trimmed = baseURL?.trim().replace(/\/+$/, "")
  if (!trimmed) {
    return undefined
  }

  return ["/chat/completions", "/responses", "/messages", "/models"].reduce(
    (current, suffix) => current.endsWith(suffix) ? current.slice(0, -suffix.length).replace(/\/+$/, "") : current,
    trimmed,
  )
}

export function inferAiServicePresetId(input: {
  providerId: AiTextStreamProviderId
  baseURL?: string
}): AiServicePresetId {
  const normalizedBaseURL = normalizeAiServiceBaseURL(input.baseURL)

  if (
    input.providerId === "openai-compatible"
    && normalizedBaseURL === OPENCODE_GO_SERVICE_PRESET_BASE_URL
  ) {
    return "opencode-go"
  }

  if (input.providerId === "openai-compatible") {
    return "custom-openai-compatible"
  }

  return input.providerId
}
