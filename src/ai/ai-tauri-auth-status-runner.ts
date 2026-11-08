import { invoke as tauriInvoke } from "@tauri-apps/api/core"
import type { AiAuthStatus, AiAuthStatusRequest } from "./ai-auth-status"

export const AI_TAURI_AUTH_STATUS_COMMAND = "ai_get_auth_status"

export type AiTauriAuthStatusInvoker = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>

export type AiAuthStatusRunner = (request: AiAuthStatusRequest) => Promise<AiAuthStatus>

function normalizeAuthStatus(value: unknown): AiAuthStatus {
  if (!isRecord(value)
    || Object.keys(value).some((key) => !["status", "authType", "source", "binding", "reason"].includes(key))
    || !["configured", "missing", "unavailable"].includes(value.status as string)
    || !["api-key", "keyless"].includes(value.authType as string)
    || !["connection", "none", "unavailable"].includes(value.source as string)
    || !isRecord(value.binding)
    || Object.keys(value.binding).some((key) => !["providerId", "upstreamProviderId", "catalogProviderId", "api", "apiFormat", "endpointProfile", "authPolicy", "supported", "status", "servicePresetId", "reason"].includes(key))
    || typeof value.binding.providerId !== "string"
    || typeof value.binding.upstreamProviderId !== "string"
    || typeof value.binding.api !== "string"
    || !["openai-responses", "openai-chat-completions", "anthropic-messages", "gemini-generate-content", "ai-sdk-adapter-fallback"].includes(value.binding.apiFormat as string)
    || typeof value.binding.endpointProfile !== "string"
    || !["required", "optional", "none"].includes(value.binding.authPolicy as string)
    || !Array.isArray(value.binding.supported)
    || typeof value.binding.status !== "string") {
    throw new Error("invalid-ai-auth-status")
  }
  return {
    status: value.status as AiAuthStatus["status"],
    authType: value.authType as AiAuthStatus["authType"],
    source: value.source as AiAuthStatus["source"],
    binding: {
      providerId: value.binding.providerId,
      upstreamProviderId: value.binding.upstreamProviderId,
      ...(typeof value.binding.catalogProviderId === "string" ? { catalogProviderId: value.binding.catalogProviderId } : {}),
      api: value.binding.api,
      apiFormat: value.binding.apiFormat as AiAuthStatus["binding"]["apiFormat"],
      endpointProfile: value.binding.endpointProfile,
      authPolicy: value.binding.authPolicy as AiAuthStatus["binding"]["authPolicy"],
      supported: value.binding.supported.filter((entry): entry is string => typeof entry === "string"),
      status: value.binding.status,
      ...(typeof value.binding.servicePresetId === "string" ? { servicePresetId: value.binding.servicePresetId } : {}),
    },
    ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
  }
}

export function createTauriAiAuthStatusRunner(input: { invoke?: AiTauriAuthStatusInvoker } = {}): AiAuthStatusRunner {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))
  return async (request) => normalizeAuthStatus(await invoke(AI_TAURI_AUTH_STATUS_COMMAND, {
    providerId: request.providerId,
    ...(request.servicePresetId ? { servicePresetId: request.servicePresetId } : {}),
    ...(request.modelId ? { modelId: request.modelId } : {}),
    ...(request.apiFormat ? { apiFormat: request.apiFormat } : {}),
    ...(request.credentialRef ? { credentialRef: request.credentialRef } : {}),
    ...(request.credentialPolicy ? { credentialPolicy: request.credentialPolicy } : {}),
    ...(request.baseURL ? { baseUrl: request.baseURL } : {}),
  }))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
