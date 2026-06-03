import type { AiChatErrorKind } from "./ai-chat-events"
import type { AiCredentialRef } from "./ai-credential-store"
import type { AiApiFormat } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import type { AiCredentialPolicy } from "./ai-service-preset-catalog"

export type AiDiscoveredModelSource = "remote"

export type AiModelDiscoveryConfig =
  | { type: "openai-models"; path?: "/models" | string }
  | { type: "openrouter-models" }
  | { type: "none"; reason?: string }

export type AiDiscoveredModel = {
  id: string
  displayName?: string
  source: AiDiscoveredModelSource
  contextWindowTokens?: number
  maxOutputTokens?: number
  supportsToolCalls?: boolean
  supportsVision?: boolean
}

export type AiModelDiscoveryRequest = {
  providerId: AiTextStreamProviderId
  apiFormat?: AiApiFormat
  credentialRef?: AiCredentialRef
  apiKey?: string
  credentialPolicy?: AiCredentialPolicy
  baseURL?: string
  modelDiscovery?: AiModelDiscoveryConfig
}

export type AiModelDiscoveryResult = {
  ok: boolean
  providerId: AiTextStreamProviderId
  baseURL?: string
  apiFormat: AiApiFormat
  endpointPath?: string
  models: AiDiscoveredModel[]
  lastSeenAt?: string
  statusCode?: number
  errorKind?: AiChatErrorKind
}

export type AiModelDiscoveryRunner = (
  request: AiModelDiscoveryRequest,
) => Promise<AiModelDiscoveryResult>

export function formatSafeAiModelDiscoveryEndpointPath(
  modelDiscovery: AiModelDiscoveryConfig | undefined,
): string | undefined {
  if (modelDiscovery?.type !== "openai-models") {
    return undefined
  }

  const path = modelDiscovery.path ?? "/models"
  return isSafeAiModelDiscoveryPath(path) ? `GET ${path}` : undefined
}

export function isSafeAiModelDiscoveryPath(path: string): boolean {
  if (!path.startsWith("/")) {
    return false
  }

  if (path.startsWith("//") || path.includes("?") || path.includes("#")) {
    return false
  }

  return !/[\u0000-\u001f\u007f]/u.test(path)
}
