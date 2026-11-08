import type { AiChatErrorKind } from "./ai-chat-events"
import type { AiCredentialRef } from "./ai-credential-store"
import { type AiApiFormat, type AiModelRouteModelMetadata, resolveAiModelRoute } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import { normalizeAiServiceBaseURL, type AiCredentialPolicy, type AiServicePresetId } from "./ai-service-preset-catalog"

export type AiConnectionEndpointKind = "responses" | "chat-completions" | "messages" | "generate-content" | "sdk-adapter"

export type AiConnectionCredentialSource = "z-pet-local-file" | "z-pet-keychain" | "stored" | "env-var" | "missing" | "not-required"

export type AiConnectionDiagnostic = {
  ok: boolean
  providerId: AiTextStreamProviderId
  modelId: string
  baseURL?: string
  apiFormat: AiApiFormat
  endpointKind: AiConnectionEndpointKind
  credentialSource: AiConnectionCredentialSource
  statusCode?: number
  errorKind?: AiChatErrorKind
}

export type AiConnectionTestRequest = {
  providerId: AiTextStreamProviderId
  servicePresetId?: AiServicePresetId
  modelId: string
  apiFormat?: AiApiFormat
  model?: AiModelRouteModelMetadata | null
  credentialRef?: AiCredentialRef
  apiKey?: string
  credentialPolicy?: AiCredentialPolicy
  baseURL?: string
}

export type AiConnectionTestRunner = (
  request: AiConnectionTestRequest,
) => Promise<AiConnectionDiagnostic>

export function getAiConnectionEndpointKind(
  providerId: AiTextStreamProviderId,
  modelId: string,
  apiFormat?: AiApiFormat,
  model?: AiModelRouteModelMetadata | null,
): AiConnectionEndpointKind {
  return resolveAiModelRoute({ providerId, modelId, apiFormat, model }).endpointKind
}

export function getAiConnectionApiFormat(
  providerId: AiTextStreamProviderId,
  modelId: string,
  apiFormat?: AiApiFormat,
  model?: AiModelRouteModelMetadata | null,
): AiApiFormat {
  return resolveAiModelRoute({ providerId, modelId, apiFormat, model }).apiFormat
}

export function redactAiConnectionBaseURL(baseURL: string | undefined): string | undefined {
  const trimmed = baseURL?.trim()
  if (!trimmed) {
    return undefined
  }

  try {
    const url = new URL(trimmed)
    return normalizeAiServiceBaseURL(`${url.origin}${url.pathname}`)
  } catch {
    return undefined
  }
}

export function formatAiConnectionEndpointPath(
  endpointKind: AiConnectionEndpointKind,
): string {
  if (endpointKind === "responses") {
    return "POST /responses"
  }

  if (endpointKind === "chat-completions") {
    return "POST /chat/completions"
  }

  if (endpointKind === "messages") {
    return "POST /messages"
  }

  if (endpointKind === "generate-content") {
    return "POST /models/{model}:generateContent"
  }

  return "SDK adapter"
}
