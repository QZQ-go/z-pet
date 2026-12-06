import type { AiApiFormat } from "./ai-model-routing"

export const AI_TEXT_STREAM_PROVIDER_IDS = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "openai-compatible",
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
      defaultBaseURL?: string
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

export const ANTHROPIC_RECOMMENDED_MODELS = ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"] as const
export const GEMINI_RECOMMENDED_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"] as const

const AI_TEXT_STREAM_PROVIDERS: Record<AiTextStreamProviderId, AiProviderDescriptor> = {
  openai: {
    id: "openai",
    displayName: "OpenAI",
    credentialEnvVars: ["OPENAI_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "gpt-6.2-sol",
    recommendedModelIds: ["gpt-6.2-sol", "gpt-6-luna", "gpt-6.2-astra"],
    defaultApiFormat: "openai-responses",
    supportedApiFormats: ["openai-responses", "openai-chat-completions"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_SDK_TOOLS,
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    credentialEnvVars: ["ANTHROPIC_API_KEY"],
    requiresBaseUrl: true,
    defaultBaseURL: "https://api.anthropic.com/v1",
    defaultModelId: ANTHROPIC_RECOMMENDED_MODELS[0],
    recommendedModelIds: ANTHROPIC_RECOMMENDED_MODELS,
    defaultApiFormat: "anthropic-messages",
    supportedApiFormats: ["anthropic-messages"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS,
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    credentialEnvVars: ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: GEMINI_RECOMMENDED_MODELS[0],
    recommendedModelIds: GEMINI_RECOMMENDED_MODELS,
    defaultApiFormat: "gemini-generate-content",
    supportedApiFormats: ["gemini-generate-content"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS,
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    credentialEnvVars: ["OPENROUTER_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "openai/gpt-6.2-sol",
    recommendedModelIds: ["openai/gpt-6.2-sol", "anthropic/claude-opus-5.5"],
    defaultApiFormat: "openai-chat-completions",
    supportedApiFormats: ["openai-chat-completions", "openai-responses"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_SDK_TOOLS,
  },
  "openai-compatible": {
    id: "openai-compatible",
    displayName: "OpenAI-compatible endpoint",
    credentialEnvVars: ["OPENAI_COMPATIBLE_API_KEY"],
    requiresBaseUrl: true,
    defaultModelId: "gpt-6.2-sol",
    recommendedModelIds: ["gpt-6.2-sol", "gpt-6-luna", "local-model"],
    recommendedModelIdsByApiFormat: {
      "openai-responses": ["gpt-6.2-sol", "gpt-6-luna"],
      "openai-chat-completions": ["gpt-6.2-sol", "gpt-6-luna", "local-model"],
    },
    defaultApiFormat: "openai-responses",
    supportedApiFormats: ["openai-responses", "openai-chat-completions"],
    phaseOne: PHASE_ONE_TEXT_STREAMING_WITH_NATIVE_TOOLS,
  },
}

export function listAiProviders(): AiProviderDescriptor[] {
  return AI_TEXT_STREAM_PROVIDER_IDS.map((providerId) => ({ ...AI_TEXT_STREAM_PROVIDERS[providerId] }))
}

export function getAiProvider(providerId: AiTextStreamProviderId): AiProviderDescriptor {
  return { ...AI_TEXT_STREAM_PROVIDERS[providerId] }
}
