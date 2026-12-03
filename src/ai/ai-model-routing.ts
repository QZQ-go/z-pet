import type { AiConnectionEndpointKind } from "./ai-connection-diagnostic"
import type { AiTextStreamProviderId } from "./ai-provider-catalog"
import type { AiServicePresetId } from "./ai-service-preset-catalog"
import type { AiModelReasoningProfile, AiModelThinkingIntensity, AiModelThinkingToggle, AiSettingsConfiguration, AiTitleTaskModelConfig } from "./ai-settings-store"

export type AiProviderTransport =
  | "native-openai-responses"
  | "native-openai-chat-completions"
  | "native-anthropic-messages"
  | "native-gemini-generate-content"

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
  contextWindowTokens?: number
  maxOutputTokens?: number
  thinkingIntensity?: AiModelThinkingIntensity
  thinkingBudgetTokens?: number
  thinkingToggle?: AiModelThinkingToggle
  reasoningProfile?: AiModelReasoningProfile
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

/**
 * ZP-2026-0088：视觉能力只承认显式 metadata（远端发现或用户确认）。
 * 未验证模型不从名称猜测；unknown 一律按“不支持”保守处理，
 * 避免为了顺利发送而把图片发给能力未知的服务端。
 */
function getNativeRouteVisionCapability(
  model: AiModelRouteModelMetadata | null | undefined,
): boolean {
  return model?.supportsVision === true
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

  // ZP-2026-0129 default switch: every desktop route runs on the host's Pi
  // executor. The unset/legacy SDK adapter format normalizes to the
  // provider's own protocol (OpenAI → Responses, OpenRouter → Chat
  // Completions, Anthropic/Gemini → their native protocols); explicit
  // per-model and per-connection protocol choices keep winning.
  if (providerId === "openai") {
    return apiFormat === "openai-chat-completions"
      ? createAiModelRoute(providerId, routeModelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", true, getNativeRouteVisionCapability(input.model))
      : createAiModelRoute(providerId, routeModelId, "openai-responses", "native-openai-responses", "responses", true, getNativeRouteVisionCapability(input.model))
  }

  if (providerId === "openrouter") {
    return apiFormat === "openai-responses"
      ? createAiModelRoute(providerId, routeModelId, "openai-responses", "native-openai-responses", "responses", true, getNativeRouteVisionCapability(input.model))
      : createAiModelRoute(providerId, routeModelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", true, getNativeRouteVisionCapability(input.model))
  }

  if (providerId === "anthropic") {
    return createAiModelRoute(providerId, routeModelId, "anthropic-messages", "native-anthropic-messages", "messages", true, getNativeRouteVisionCapability(input.model))
  }

  if (providerId === "gemini") {
    return createAiModelRoute(providerId, routeModelId, "gemini-generate-content", "native-gemini-generate-content", "generate-content", true, getNativeRouteVisionCapability(input.model))
  }

  // openai-compatible connections keep their explicit per-model protocol
  // overrides (including single-model A/G coverage) and default to Responses.
  if (apiFormat === "anthropic-messages") {
    return createAiModelRoute(providerId, routeModelId, "anthropic-messages", "native-anthropic-messages", "messages", true, getNativeRouteVisionCapability(input.model))
  }
  if (apiFormat === "gemini-generate-content") {
    return createAiModelRoute(providerId, routeModelId, "gemini-generate-content", "native-gemini-generate-content", "generate-content", true, getNativeRouteVisionCapability(input.model))
  }
  if (apiFormat === "openai-chat-completions") {
    return createAiModelRoute(providerId, routeModelId, "openai-chat-completions", "native-openai-chat-completions", "chat-completions", true, getNativeRouteVisionCapability(input.model))
  }

  return createAiModelRoute(providerId, routeModelId, "openai-responses", "native-openai-responses", "responses", true, getNativeRouteVisionCapability(input.model))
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
        contextWindowTokens: configuredModel.contextWindowTokens,
        maxOutputTokens: configuredModel.maxOutputTokens,
        thinkingIntensity: configuredModel.thinkingIntensity,
        thinkingBudgetTokens: configuredModel.thinkingBudgetTokens,
        thinkingToggle: configuredModel.thinkingToggle,
        reasoningProfile: configuredModel.reasoningProfile,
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
    // Every desktop route now crosses the host credential boundary; the flag
    // stays as the runner capability contract.
    usesNativeCredentialBoundary: true,
  }
}
