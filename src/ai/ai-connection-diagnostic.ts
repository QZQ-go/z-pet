import type { AiChatErrorKind } from "./ai-chat-events"
import { type AiApiFormat, resolveAiModelRoute } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export type AiConnectionEndpointKind = "responses" | "chat-completions" | "messages" | "sdk-adapter"

export type AiConnectionCredentialSource = "z-pet-local-file" | "z-pet-keychain" | "stored" | "env-var" | "missing"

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
  modelId: string
  apiKey?: string
  baseURL?: string
}

export type AiConnectionTestRunner = (
  request: AiConnectionTestRequest,
) => Promise<AiConnectionDiagnostic>

export function getAiConnectionEndpointKind(
  providerId: AiTextStreamProviderId,
  modelId: string,
): AiConnectionEndpointKind {
  return resolveAiModelRoute(providerId, modelId).endpointKind
}

export function getAiConnectionApiFormat(
  providerId: AiTextStreamProviderId,
  modelId: string,
): AiApiFormat {
  return resolveAiModelRoute(providerId, modelId).apiFormat
}

export function redactAiConnectionBaseURL(baseURL: string | undefined): string | undefined {
  const normalized = baseURL?.trim()
  if (!normalized) {
    return undefined
  }

  try {
    return new URL(normalized).origin
  } catch {
    return undefined
  }
}
