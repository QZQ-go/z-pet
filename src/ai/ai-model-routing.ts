import type { AiConnectionEndpointKind } from "./ai-connection-diagnostic"
import type { AiTextStreamProviderId } from "./ai-provider-catalog"
import type { AiServicePresetId } from "./ai-service-preset-catalog"
import type { AiSettingsConfiguration, AiTitleTaskModelConfig } from "./ai-settings-store"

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

export type AiResolvedTitleTaskModelRoute = {
  configurationId: string
  providerId: AiTextStreamProviderId
  modelId: string
  apiFormat?: AiApiFormat
  baseURL?: string
  servicePresetId?: AiServicePresetId
  authPolicy?: AiSettingsConfiguration["authPolicy"]
  credentialRef: AiSettingsConfiguration["credentialRef"]
  model?: AiModelRouteModelMetadata
  route: AiModelRoute
}

function inferModelVisionCapability(modelId: string): boolean {
  const normalizedModelId = modelId.trim().toLocaleLowerCase()
  const openAiModelId = normalizedModelId.startsWith("openai/")
    ? normalizedModelId.slice("openai/".length)
    : normalizedModelId

  return (
    /^gpt-4o(?:$|[-.])/.test(openAiModelId)
    || /^gpt-4\.1(?:$|[-.])/.test(openAiModelId)
    || /^gpt-5(?:$|[-.])/.test(openAiModelId)
  )
}

function getNativeRouteVisionCapability(
  modelId: string,
  model: AiModelRouteModelMetadata | null | undefined,
): boolean {
  if (typeof model?.supportsVision === "boolean") {
    return model.supportsVision
  }

  return inferModelVisionCapability(modelId)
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
    return createAiModelRoute(providerId, routeModelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", true, getNativeRouteVisionCapability(routeModelId, input.model))
  }

  if (apiFormat === "openai-responses" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "openai-responses", "native-openai-responses", "responses", true, getNativeRouteVisionCapability(routeModelId, input.model))
  }

  if (apiFormat === "anthropic-messages" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "anthropic-messages", "native-anthropic-messages", "messages", true, getNativeRouteVisionCapability(routeModelId, input.model))
  }

  if (apiFormat === "gemini-generate-content" && providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "gemini-generate-content", "native-gemini-generate-content", "generate-content", true, getNativeRouteVisionCapability(routeModelId, input.model))
  }

  if (apiFormat === "anthropic-messages" && providerId === "anthropic") {
    return createAiModelRoute(providerId, routeModelId, "anthropic-messages", "native-anthropic-messages", "messages", true, getNativeRouteVisionCapability(routeModelId, input.model))
  }

  if (providerId === "openai") {
    return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-openai", "sdk-adapter", true, false)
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
    return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-openrouter", "sdk-adapter", true, false)
  }

  if (providerId === "openai-compatible") {
    return createAiModelRoute(providerId, routeModelId, "openai-responses", "native-openai-responses", "responses", true, getNativeRouteVisionCapability(routeModelId, input.model))
  }

  return createAiModelRoute(providerId, routeModelId, "ai-sdk-adapter-fallback", "sdk-openai-compatible", "chat-completions", false, false)
}

export function resolveAiTitleTaskModelRoute(input: {
  titleTaskModel: AiTitleTaskModelConfig | null | undefined
  configurations: readonly AiSettingsConfiguration[]
}): AiResolvedTitleTaskModelRoute | undefined {
  const titleTaskModel = input.titleTaskModel
  if (!titleTaskModel) {
    return undefined
  }

  const configuration = input.configurations.find(
    (candidate) => candidate.id === titleTaskModel.configurationId,
  )
  if (!configuration) {
    return undefined
  }

  const configuredModel = configuration.models.find(
    (candidate) => candidate.id === titleTaskModel.modelId,
  )
  if (configuredModel && !configuredModel.enabled) {
    return undefined
  }
  if (!configuredModel && !configuration.modelIds.includes(titleTaskModel.modelId)) {
    return undefined
  }

  const routeModelMetadata = configuredModel
    ? {
        apiFormat: configuredModel.apiFormat,
        upstreamModelId: configuredModel.upstreamModelId,
        supportsVision: configuredModel.supportsVision,
      }
    : undefined
  const route = resolveAiModelRoute({
    providerId: configuration.providerId,
    modelId: titleTaskModel.modelId,
    apiFormat: configuration.apiFormat,
    model: routeModelMetadata,
  })
  const resolved: AiResolvedTitleTaskModelRoute = {
    configurationId: configuration.id,
    providerId: configuration.providerId,
    modelId: titleTaskModel.modelId,
    credentialRef: configuration.credentialRef,
    route,
  }

  if (configuration.apiFormat) {
    resolved.apiFormat = configuration.apiFormat
  }
  if (configuration.baseURL) {
    resolved.baseURL = configuration.baseURL
  }
  if (configuration.servicePresetId) {
    resolved.servicePresetId = configuration.servicePresetId
  }
  if (configuration.authPolicy) {
    resolved.authPolicy = configuration.authPolicy
  }
  if (routeModelMetadata) {
    resolved.model = routeModelMetadata
  }

  return resolved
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
