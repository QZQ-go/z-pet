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

export function resolveAiModelRoute(
  providerId: AiTextStreamProviderId,
  modelId: string,
  apiFormat?: AiApiFormat,
): AiModelRoute {
  if (apiFormat === "openai-chat-completions" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, modelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", true)
  }

  if (apiFormat === "openai-responses" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, modelId, "openai-responses", "native-openai-responses", "responses", true)
  }

  if (apiFormat === "anthropic-messages" && providerId === "anthropic") {
    return createAiModelRoute(providerId, modelId, "anthropic-messages", "native-anthropic-messages", "messages", true)
  }

  if (providerId === "openai") {
    return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-openai", "sdk-adapter", true)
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
    return createAiModelRoute(providerId, modelId, "ai-sdk-adapter-fallback", "sdk-openrouter", "sdk-adapter", true)
  }

  if (providerId === "openai-compatible") {
    return createAiModelRoute(providerId, modelId, "openai-responses", "native-openai-responses", "responses", true)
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
