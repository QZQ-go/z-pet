import type { AiApiFormat } from "./ai-model-routing"
import type { AiModelDiscoveryConfig } from "./ai-model-discovery"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export const AI_SERVICE_PRESET_IDS = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "deepseek",
  "qwen-dashscope",
  "moonshot-kimi",
  "siliconflow",
  "custom-openai-compatible",
  "opencode-go",
] as const

export type AiServicePresetId = (typeof AI_SERVICE_PRESET_IDS)[number]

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
export const DEEPSEEK_SERVICE_PRESET_BASE_URL = "https://api.deepseek.com"
export const QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1"
export const MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL = "https://api.moonshot.ai/v1"
export const SILICONFLOW_SERVICE_PRESET_BASE_URL = "https://api.siliconflow.cn/v1"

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
  deepseek: {
    id: "deepseek",
    displayName: "DeepSeek",
    providerId: "openai-compatible",
    defaultModelId: "deepseek-v4-flash",
    recommendedModelIds: ["deepseek-v4-flash", "deepseek-v4-pro"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: DEEPSEEK_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "none", reason: "DeepSeek documents current model IDs directly; use built-in recommendations or add models manually." },
    baseURLPlaceholder: DEEPSEEK_SERVICE_PRESET_BASE_URL,
    helpURL: "https://api-docs.deepseek.com/",
  },
  "qwen-dashscope": {
    id: "qwen-dashscope",
    displayName: "Qwen / DashScope",
    providerId: "openai-compatible",
    defaultModelId: "qwen-plus",
    recommendedModelIds: ["qwen-plus", "qwen3.6-plus", "qwen-turbo"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "none", reason: "DashScope documents model lists separately; use built-in recommendations or add models manually." },
    baseURLPlaceholder: QWEN_DASHSCOPE_SERVICE_PRESET_BASE_URL,
    helpURL: "https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope",
    note: "默认使用北京地域 OpenAI Chat 接口；新加坡或美国地域可在 API 地址中改为对应 DashScope endpoint。",
  },
  "moonshot-kimi": {
    id: "moonshot-kimi",
    displayName: "Moonshot / Kimi",
    providerId: "openai-compatible",
    defaultModelId: "kimi-k2.6",
    recommendedModelIds: ["kimi-k2.6", "kimi-k2.5", "moonshot-v1-128k-vision-preview"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: MOONSHOT_KIMI_SERVICE_PRESET_BASE_URL,
    helpURL: "https://platform.kimi.ai/docs/api/overview",
  },
  siliconflow: {
    id: "siliconflow",
    displayName: "SiliconFlow",
    providerId: "openai-compatible",
    defaultModelId: "Qwen/Qwen3-235B-A22B",
    recommendedModelIds: [
      "Qwen/Qwen3-235B-A22B",
      "deepseek-ai/DeepSeek-R1",
      "Qwen/Qwen3-Coder-480B-A35B-Instruct",
    ],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    defaultBaseURL: SILICONFLOW_SERVICE_PRESET_BASE_URL,
    modelDiscovery: { type: "openai-models" },
    baseURLPlaceholder: SILICONFLOW_SERVICE_PRESET_BASE_URL,
    helpURL: "https://docs.siliconflow.cn/en/api-reference/chat-completions/chat-completions",
  },
  "custom-openai-compatible": {
    id: "custom-openai-compatible",
    displayName: "自定义 OpenAI 兼容服务",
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
    note: "常规模型走 OpenAI Chat Completions；个别模型可在高级模型设置中覆盖兼容模式为 Anthropic Messages。",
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
    const matchedPreset = listAiServicePresets().find(
      (preset) => preset.providerId === "openai-compatible"
        && preset.id !== "custom-openai-compatible"
        && normalizeAiServiceBaseURL(preset.defaultBaseURL) === normalizedBaseURL,
    )

    if (matchedPreset) {
      return matchedPreset.id
    }
  }

  if (input.providerId === "openai-compatible") {
    return "custom-openai-compatible"
  }

  return input.providerId
}
