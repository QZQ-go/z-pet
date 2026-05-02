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
  adapterPackage: string
  credentialEnvVars: readonly string[]
  defaultModelId: string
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

const PHASE_ONE_TEXT_STREAMING: AiProviderPhaseOneCapabilities = {
  textStreaming: true,
  toolCalls: false,
  vision: false,
  reasoning: false,
}

const PHASE_ONE_OPENAI_COMPATIBLE_WITH_TOOLS: AiProviderPhaseOneCapabilities = {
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
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    adapterPackage: "@ai-sdk/anthropic",
    credentialEnvVars: ["ANTHROPIC_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "claude-sonnet-4-5",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    adapterPackage: "@ai-sdk/google",
    credentialEnvVars: ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "gemini-2.5-flash",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    adapterPackage: "@openrouter/ai-sdk-provider",
    credentialEnvVars: ["OPENROUTER_API_KEY"],
    requiresBaseUrl: false,
    defaultModelId: "openai/gpt-4o-mini",
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  "openai-compatible": {
    id: "openai-compatible",
    displayName: "WeCode / OpenAI-compatible endpoint",
    adapterPackage: "@ai-sdk/openai-compatible",
    credentialEnvVars: ["WECODE_API_KEY"],
    requiresBaseUrl: true,
    defaultModelId: "openai/gpt-5.5",
    defaultBaseURL: "https://api.wecodemaster.com/v1",
    phaseOne: PHASE_ONE_OPENAI_COMPATIBLE_WITH_TOOLS,
  },
}

export function listAiProviders(): AiProviderDescriptor[] {
  return AI_TEXT_STREAM_PROVIDER_IDS.map((providerId) => ({ ...AI_TEXT_STREAM_PROVIDERS[providerId] }))
}

export function getAiProvider(providerId: AiTextStreamProviderId): AiProviderDescriptor {
  return { ...AI_TEXT_STREAM_PROVIDERS[providerId] }
}
