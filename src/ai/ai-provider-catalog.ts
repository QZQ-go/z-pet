import type { AiApiFormat } from "./ai-model-routing"

export const AI_TEXT_STREAM_PROVIDER_IDS = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "openai-compatible",
  "opencode-go",
] as const

export type AiTextStreamProviderId = (typeof AI_TEXT_STREAM_PROVIDER_IDS)[number]

export type AiProviderPhaseOneCapabilities = {
  textStreaming: true
  toolCalls: boolean
  vision: false
  reasoning: false
}

type AiProviderDescriptorBase = {
  id: AiTextStreamProviderId
  displayName: string
  adapterPackage: string
  credentialEnvVars: readonly string[]
  defaultModelId: string
  recommendedModelIds: readonly string[]
  recommendedModelIdsByApiFormat?: Partial<Record<AiApiFormat, readonly string[]>>
  defaultApiFormat: AiApiFormat
  supportedApiFormats: readonly AiApiFormat[]
  phaseOne: AiProviderPhaseOneCapabilities
}

export type AiProviderDescriptor =
  | (AiProviderDescriptorBase & {
      requiresBaseUrl: true
      defaultBaseURL: string
    })
  | (AiProviderDescriptorBase & {
      requiresBaseUrl: false
      defaultBaseURL?: never
    })

const PHASE_ONE_TEXT_STREAMING_WITH_SDK_TOOLS: AiProviderPhaseOneCapabilities = {
  textStreaming: true,
  toolCalls: true,
  vision: false,
  reasoning: false,
}

const PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS: AiProviderPhaseOneCapabilities = {
  textStreaming: true,
  toolCalls: true,
  vision: false,
  reasoning: false,
}

const AI_TEXT_STREAM_PROVIDERS: Record<AiTextStreamProviderId, AiProviderDescriptor> = {
  openai: {
    id: "openai",
    displayName: "OpenAI",
    adapterPackage: "@ai-sdk/openai",
    credentialEnvVars: ["OPENAI_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "gpt-4o-mini",
    recommendedModelIds: ["gpt-4o-mini", "gpt-4.1-mini"],
    defaultApiFormat: "ai-sdk-adapter-fallback",
    supportedApiFormats: ["ai-sdk-adapter-fallback"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_SDK_TOOLS,
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    adapterPackage: "@ai-sdk/anthropic",
    credentialEnvVars: ["ANTHROPIC_API_KEY"],
    requiresBaseUrl: true,
    defaultBaseURL: "https://api.anthropic.com/v1",
    defaultModelId: "claude-sonnet-4-5",
    recommendedModelIds: ["claude-sonnet-4-5", "claude-haiku-4-5"],
    defaultApiFormat: "anthropic-messages",
    supportedApiFormats: ["anthropic-messages", "ai-sdk-adapter-fallback"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS,
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    adapterPackage: "@ai-sdk/google",
    credentialEnvVars: ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "gemini-2.5-flash",
    recommendedModelIds: ["gemini-2.5-flash", "gemini-2.5-pro"],
    defaultApiFormat: "gemini-generate-content",
    supportedApiFormats: ["gemini-generate-content", "ai-sdk-adapter-fallback"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS,
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    adapterPackage: "@openrouter/ai-sdk-provider",
    credentialEnvVars: ["OPENROUTER_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "openai/gpt-4o-mini",
    recommendedModelIds: ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4"],
    defaultApiFormat: "ai-sdk-adapter-fallback",
    supportedApiFormats: ["ai-sdk-adapter-fallback"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_SDK_TOOLS,
  },
  "openai-compatible": {
    id: "openai-compatible",
    displayName: "WeCode / OpenAI-compatible endpoint",
    adapterPackage: "@ai-sdk/openai-compatible",
    credentialEnvVars: ["WECODE_API_KEY"],
    requiresBaseUrl: true,
    defaultModelId: "openai/gpt-5.5",
    recommendedModelIds: ["openai/gpt-5.5", "gpt-5.5"],
    recommendedModelIdsByApiFormat: {
      "openai-responses": ["openai/gpt-5.5", "gpt-5.5"],
      "openai-chat-completions": ["gpt-4o-mini", "gpt-4.1-mini", "local-model"],
    },
    defaultBaseURL: "https://api.wecodemaster.com/v1",
    defaultApiFormat: "openai-responses",
    supportedApiFormats: ["openai-responses", "openai-chat-completions"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS,
  },
  "opencode-go": {
    id: "opencode-go",
    displayName: "OpenCode Go",
    adapterPackage: "@ai-sdk/openai-compatible",
    credentialEnvVars: ["OPENCODE_API_KEY", "OPENCODE_GO_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "kimi-k2.6",
    recommendedModelIds: [
      "kimi-k2.6",
      "deepseek-v4-pro",
      "deepseek-v4-flash",
      "qwen3.6-plus",
      "minimax-m2.7",
      "glm-5.1",
    ],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS,
  },
}

export function listAiProviders(): AiProviderDescriptor[] {
  return AI_TEXT_STREAM_PROVIDER_IDS.map((providerId) => ({ ...AI_TEXT_STREAM_PROVIDERS[providerId] }))
}

export function getAiProvider(providerId: AiTextStreamProviderId): AiProviderDescriptor {
  return { ...AI_TEXT_STREAM_PROVIDERS[providerId] }
}
