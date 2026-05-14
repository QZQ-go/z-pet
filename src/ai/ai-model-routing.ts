import type { AiConnectionEndpointKind } from "./ai-connection-diagnostic"
import type { AiTextStreamProviderId } from "./ai-provider-catalog"

export type AiProviderTransport =
  | "native-openai-responses"
  | "native-openai-chat-completions"
  | "native-anthropic-messages"
  | "native-gemini-generate-content"
  | "sdk-openai"
  | "sdk-anthropic"
  | "sdk-google"
  | "sdk-openrouter"
  | "sdk-openai-compatible"
  | "sdk-alibaba"

export type AiApiFormat =
  | "openai-responses"
  | "openai-chat-completions"
  | "anthropic-messages"
  | "gemini-generate-content"
  | "ai-sdk-adapter-fallback"

export type AiModelRoute = {
  providerId: AiTextStreamProviderId
  modelId: string
  apiFormat: AiApiFormat
  transport: AiProviderTransport
  endpointKind: AiConnectionEndpointKind
  toolCalls: boolean
  usesNativeCredentialBoundary: boolean
}

const OPENCODE_GO_OPENAI_COMPATIBLE_MODELS = new Set([
  "glm-5",
  "glm-5.1",
  "kimi-k2.5",
  "kimi-k2.6",
  "mimo-v2-pro",
  "mimo-v2-omni",
  "mimo-v2.5-pro",
  "mimo-v2.5",
  "deepseek-v4-pro",
  "deepseek-v4-flash",
])

const OPENCODE_GO_ANTHROPIC_MODELS = new Set([
  "minimax-m2.5",
  "minimax-m2.7",
])

const OPENCODE_GO_ALIBABA_MODELS = new Set([
  "qwen3.5-plus",
  "qwen3.6-plus",
])

export const OPENCODE_GO_BASE_URL = "https://opencode.ai/zen/go/v1"

export function resolveAiModelRoute(
  providerId: AiTextStreamProviderId,
  modelId: string,
  apiFormat?: AiApiFormat,
): AiModelRoute {
  if (apiFormat === "openai-chat-completions" && (providerId === "openai-compatible" || providerId === "opencode-go")) {
    const toolCalls = providerId === "openai-compatible"
      ? true
      : OPENCODE_GO_OPENAI_COMPATIBLE_MODELS.has(modelId.trim().toLowerCase())
    return createAiModelRoute(providerId, modelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", toolCalls)
  }

  if (apiFormat === "openai-responses" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, modelId, "openai-responses", "native-openai-responses", "responses", true)
  }

  if (apiFormat === "anthropic-messages" && providerId === "anthropic") {
    return createAiModelRoute(providerId, modelId, "anthropic-messages", "native-anthropic-messages", "messages", true)
  }

  if (providerId === "openai") {
    return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-openai", "sdk-adapter", false)
  }

  if (providerId === "anthropic") {
    if (apiFormat === "ai-sdk-adapter-fallback") {
      return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-anthropic", "sdk-adapter", false)
    }

    return createAiModelRoute(providerId, modelId, "anthropic-messages", "native-anthropic-messages", "messages", true)
  }

  if (providerId === "gemini") {
    if (apiFormat === "ai-sdk-adapter-fallback") {
      return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-google", "sdk-adapter", false)
    }

    return createAiModelRoute(providerId, modelId, "gemini-generate-content", "native-gemini-generate-content", "generate-content", true)
  }

  if (providerId === "openrouter") {
    return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-openrouter", "sdk-adapter", false)
  }

  if (providerId === "openai-compatible") {
    return createAiModelRoute(providerId, modelId, "openai-responses", "native-openai-responses", "responses", true)
  }

  const normalizedModelId = modelId.trim().toLowerCase()

  if (OPENCODE_GO_ANTHROPIC_MODELS.has(normalizedModelId)) {
    return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-anthropic", "messages", false)
  }

  if (OPENCODE_GO_ALIBABA_MODELS.has(normalizedModelId)) {
    return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-alibaba", "chat-completions", false)
  }

  if (OPENCODE_GO_OPENAI_COMPATIBLE_MODELS.has(normalizedModelId)) {
    return createAiModelRoute(providerId, modelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", true)
  }

  if (normalizedModelId.length > 0) {
    return createAiModelRoute(providerId, modelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", false)
  }

  return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-openai-compatible", "chat-completions", false)
}

function createAiModelRoute(
  providerId: AiTextStreamProviderId,
  modelId: string,
  apiFormat: AiApiFormat,
  transport: AiProviderTransport,
  endpointKind: AiConnectionEndpointKind,
  toolCalls: boolean,
): AiModelRoute {
  return {
    providerId,
    modelId,
    apiFormat,
    transport,
    endpointKind,
    toolCalls,
    usesNativeCredentialBoundary: transport === "native-openai-responses" || transport === "native-openai-chat-completions" || transport === "native-anthropic-messages" || transport === "native-gemini-generate-content",
  }
}
