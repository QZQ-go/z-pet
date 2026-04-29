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
  toolCalls: false
  vision: false
  reasoning: false
}

export type AiProviderDescriptor = {
  id: AiTextStreamProviderId
  displayName: string
  adapterPackage: string
  credentialEnvVars: readonly string[]
  requiresBaseUrl: boolean
  phaseOne: AiProviderPhaseOneCapabilities
}

const PHASE_ONE_TEXT_STREAMING: AiProviderPhaseOneCapabilities = {
  textStreaming: true,
  toolCalls: false,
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
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  anthropic: {
    id: "anthropic",
    displayName: "Anthropic",
    adapterPackage: "@ai-sdk/anthropic",
    credentialEnvVars: ["ANTHROPIC_API_KEY"],
    requiresBaseUrl: false,
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  gemini: {
    id: "gemini",
    displayName: "Google Gemini",
    adapterPackage: "@ai-sdk/google",
    credentialEnvVars: ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"],
    requiresBaseUrl: false,
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  openrouter: {
    id: "openrouter",
    displayName: "OpenRouter",
    adapterPackage: "@openrouter/ai-sdk-provider",
    credentialEnvVars: ["OPENROUTER_API_KEY"],
    requiresBaseUrl: false,
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
  "openai-compatible": {
    id: "openai-compatible",
    displayName: "OpenAI-compatible endpoint",
    adapterPackage: "@ai-sdk/openai-compatible",
    credentialEnvVars: [],
    requiresBaseUrl: true,
    phaseOne: PHASE_ONE_TEXT_STREAMING,
  },
}

export function listAiProviders(): AiProviderDescriptor[] {
  return AI_TEXT_STREAM_PROVIDER_IDS.map((providerId) => ({ ...AI_TEXT_STREAM_PROVIDERS[providerId] }))
}

export function getAiProvider(providerId: AiTextStreamProviderId): AiProviderDescriptor {
  return { ...AI_TEXT_STREAM_PROVIDERS[providerId] }
}
