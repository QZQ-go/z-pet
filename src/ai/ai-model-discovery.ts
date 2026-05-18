import type { AiChatErrorKind } from "./ai-chat-events"
import type { AiCredentialRef } from "./ai-credential-store"
import type { AiApiFormat } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

export type AiDiscoveredModelSource = "remote"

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
  baseURL?: string
}

export type AiModelDiscoveryResult = {
  ok: boolean
  providerId: AiTextStreamProviderId
  baseURL?: string
  apiFormat: AiApiFormat
  models: AiDiscoveredModel[]
  lastSeenAt?: string
  statusCode?: number
  errorKind?: AiChatErrorKind
}

export type AiModelDiscoveryRunner = (
  request: AiModelDiscoveryRequest,
) => Promise<AiModelDiscoveryResult>
