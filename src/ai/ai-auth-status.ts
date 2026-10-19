import type { AiApiFormat } from "./ai-model-routing"
import type { AiCredentialRef } from "./ai-credential-store"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import type { AiCredentialPolicy, AiServicePresetId } from "./ai-service-preset-catalog"

export type AiAuthStatusValue = "configured" | "missing" | "unavailable"
export type AiAuthType = "api-key" | "keyless"
export type AiAuthStatusSource = "connection" | "none" | "unavailable"

export type AiAuthStatusBinding = {
  providerId: string
  upstreamProviderId: string
  catalogProviderId?: string
  api: string
  apiFormat: AiApiFormat
  endpointProfile: string
  authPolicy: AiCredentialPolicy
  supported: readonly string[]
  status: string
  servicePresetId?: string
}

export type AiAuthStatus = {
  status: AiAuthStatusValue
  authType: AiAuthType
  source: AiAuthStatusSource
  binding: AiAuthStatusBinding
  reason?: string
}

export type AiAuthStatusRequest = {
  providerId: AiTextStreamProviderId
  servicePresetId?: AiServicePresetId
  modelId?: string
  apiFormat?: AiApiFormat
  credentialRef?: AiCredentialRef
  credentialPolicy?: AiCredentialPolicy
  baseURL?: string
}
