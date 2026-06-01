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
  vision: boolean
  usesNativeCredentialBoundary: boolean
}

export type AiModelRouteModelMetadata = {
  apiFormat?: AiApiFormat
  upstreamModelId?: string
  supportsVision?: boolean
}

export type AiModelRouteInput = {
  providerId: AiTextStreamProviderId
  modelId: string
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
}

export function resolveAiModelRoute(input: AiModelRouteInput): AiModelRoute
export function resolveAiModelRoute(
  providerId: AiTextStreamProviderId,
  modelId: string,
  apiFormat?: AiApiFormat,
): AiModelRoute
export function resolveAiModelRoute(
  inputOrProviderId: AiModelRouteInput | AiTextStreamProviderId,
  modelId = "",
  apiFormat?: AiApiFormat,
): AiModelRoute {
  const input = typeof inputOrProviderId === "object"
    ? inputOrProviderId
    : { providerId: inputOrProviderId, modelId, apiFormat }
  const providerId = input.providerId
  const routeModelId = input.model?.upstreamModelId?.trim() || input.modelId
  apiFormat = input.model?.apiFormat ?? input.apiFormat

  if (apiFormat === "openai-chat-completions" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", true, Boolean(input.model?.supportsVision))
  }

  if (apiFormat === "openai-responses" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "openai-responses", "native-openai-responses", "responses", true, Boolean(input.model?.supportsVision))
  }

  if (apiFormat === "anthropic-messages" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "anthropic-messages", "native-anthropic-messages", "messages", true, Boolean(input.model?.supportsVision))
  }

  if (apiFormat === "anthropic-messages" && providerId === "anthropic") {
    return createAiModelRoute(providerId, routeModelId, "anthropic-messages", "native-anthropic-messages", "messages", true, Boolean(input.model?.supportsVision))
  }

  if (providerId === "openai") {
    return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-openai", "sdk-adapter", true, Boolean(input.model?.supportsVision))
  }

  if (providerId === "anthropic") {
    if (apiFormat === "ai-sdk-adapter-fallback") {
      return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-anthropic", "sdk-adapter", false, false)
    }

    return createAiModelRoute(providerId, routeModelId, "anthropic-messages", "native-anthropic-messages", "messages", true, Boolean(input.model?.supportsVision))
  }

  if (providerId === "gemini") {
    if (apiFormat === "ai-sdk-adapter-fallback") {
      return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-google", "sdk-adapter", false, false)
    }

    return createAiModelRoute(providerId, routeModelId, "gemini-generate-content", "native-gemini-generate-content", "generate-content", true, Boolean(input.model?.supportsVision))
  }

  if (providerId === "openrouter") {
    return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-openrouter", "sdk-adapter", true, Boolean(input.model?.supportsVision))
  }

  if (providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "openai-responses", "native-openai-responses", "responses", true, Boolean(input.model?.supportsVision))
  }

  return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-openai-compatible", "chat-completions", false, false)
}

function createAiModelRoute(
  providerId: AiTextStreamProviderId,
  modelId: string,
  apiFormat: AiApiFormat,
  transport: AiProviderTransport,
  endpointKind: AiConnectionEndpointKind,
  toolCalls: boolean,
  vision: boolean,
): AiModelRoute {
  return {
    providerId,
    modelId,
    apiFormat,
    transport,
    endpointKind,
    toolCalls,
    vision,
    usesNativeCredentialBoundary: transport === "native-openai-responses" || transport === "native-openai-chat-completions" || transport === "native-anthropic-messages" || transport === "native-gemini-generate-content",
  }
}
