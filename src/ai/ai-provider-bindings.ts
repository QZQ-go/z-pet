import bindingsDocument from "./ai-provider-bindings.json"
import type { AiApiFormat } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import {
  AI_SERVICE_PRESET_IDS,
  getAiServicePreset,
  isAiServicePresetId,
  type AiCredentialPolicy,
  type AiServicePresetId,
} from "./ai-service-preset-catalog"

export type AiPiApi =
  | "openai-completions"
  | "openai-responses"
  | "anthropic-messages"
  | "google-generative-ai"

export type AiPiBindingStatus = "supported" | "legacy-only" | "unsupported"

export type AiProviderBinding = {
  servicePresetId: AiServicePresetId
  upstreamProviderId: string
  catalogProviderId?: string
  api: AiPiApi
  endpointProfile: string
  authPolicy: AiCredentialPolicy
  supported: readonly ("text" | "image" | "tools")[]
  status: AiPiBindingStatus
}

export type AiProviderBindingResolution = AiProviderBinding & {
  providerId: AiTextStreamProviderId
  modelId: string
  wireModelId: string
  apiFormat: AiApiFormat
  baseURL?: string
  reason?: "missing-base-url" | "unsupported-api" | "unknown-preset" | "provider-mismatch"
}

type BindingJson = {
  upstreamProviderId: string
  catalogProviderId: string | null
  api: AiPiApi
  endpointProfile: string
  authPolicy: AiCredentialPolicy
  supported: readonly ("text" | "image" | "tools")[]
  status?: AiPiBindingStatus
}

const rawBindings = bindingsDocument.bindings as Record<string, BindingJson>

if (bindingsDocument.schemaVersion !== 1 || bindingsDocument.sdkVersion !== "1.5.2") {
  throw new Error("Unsupported AI provider binding document")
}

for (const servicePresetId of AI_SERVICE_PRESET_IDS) {
  if (!rawBindings[servicePresetId]) {
    throw new Error(`Missing AI provider binding: ${servicePresetId}`)
  }
}

export function listAiProviderBindings(): AiProviderBinding[] {
  return AI_SERVICE_PRESET_IDS.map((servicePresetId) => normalizeBinding(servicePresetId))
}

export function getAiProviderBinding(servicePresetId: AiServicePresetId): AiProviderBinding {
  return normalizeBinding(servicePresetId)
}

export function resolveAiProviderBinding(input: {
  servicePresetId?: AiServicePresetId | string
  providerId: AiTextStreamProviderId
  modelId: string
  upstreamModelId?: string
  apiFormat?: AiApiFormat
  baseURL?: string
  credentialPolicy?: AiCredentialPolicy
}): AiProviderBindingResolution {
  const requestedPresetId = typeof input.servicePresetId === "string"
    ? input.servicePresetId.trim()
    : input.servicePresetId
  const validPresetId = requestedPresetId && isAiServicePresetId(requestedPresetId)
    ? requestedPresetId
    : undefined
  const binding = validPresetId
    ? normalizeBinding(validPresetId)
    : createFallbackBinding(input.providerId)
  const preset = validPresetId ? getAiServicePreset(validPresetId) : undefined
  const apiFormat = input.apiFormat ?? preset?.defaultApiFormat ?? defaultApiFormat(input.providerId)
  const api = resolvePiApi(apiFormat, binding.api)
  const baseURL = input.baseURL?.trim() || preset?.defaultBaseURL
  const authPolicy = validPresetId === "custom-openai-compatible" && input.credentialPolicy
    ? input.credentialPolicy
    : binding.authPolicy
  const reason = requestedPresetId && !validPresetId
      ? "unknown-preset"
      : validPresetId && input.providerId !== preset?.providerId
        ? "provider-mismatch"
        : apiFormat !== "ai-sdk-adapter-fallback" && !isSupportedApiFormat(apiFormat, binding, input.providerId)
          ? "unsupported-api"
          : input.providerId === "openai-compatible" && !baseURL
            ? "missing-base-url"
            : undefined

  return {
    ...binding,
    providerId: input.providerId,
    modelId: input.modelId,
    wireModelId: input.upstreamModelId?.trim() || input.modelId,
    api,
    apiFormat,
    authPolicy,
    ...(baseURL ? { baseURL } : {}),
    ...(reason ? { reason } : {}),
  }
}

function normalizeBinding(servicePresetId: AiServicePresetId): AiProviderBinding {
  const binding = rawBindings[servicePresetId]
  return {
    servicePresetId,
    upstreamProviderId: binding.upstreamProviderId,
    ...(binding.catalogProviderId ? { catalogProviderId: binding.catalogProviderId } : {}),
    api: binding.api,
    endpointProfile: binding.endpointProfile,
    authPolicy: binding.authPolicy,
    supported: [...binding.supported],
    status: binding.status ?? "supported",
  }
}

function createFallbackBinding(providerId: AiTextStreamProviderId): AiProviderBinding {
  const api = defaultPiApi(providerId)
  return {
    servicePresetId: "custom-openai-compatible",
    upstreamProviderId: providerId,
    api,
    endpointProfile: "legacy-unbound",
    authPolicy: providerId === "openai-compatible" ? "required" : "optional",
    supported: ["text", "tools"],
    status: "legacy-only",
  }
}

function defaultApiFormat(providerId: AiTextStreamProviderId): AiApiFormat {
  // ZP-2026-0129 default switch: matches the Rust normalization — OpenAI
  // resolves to Responses, OpenRouter keeps Chat Completions.
  if (providerId === "openai") return "openai-responses"
  if (providerId === "anthropic") return "anthropic-messages"
  if (providerId === "gemini") return "gemini-generate-content"
  if (providerId === "openrouter") return "openai-chat-completions"
  return "openai-chat-completions"
}

function defaultPiApi(providerId: AiTextStreamProviderId): AiPiApi {
  if (providerId === "anthropic") return "anthropic-messages"
  if (providerId === "gemini") return "google-generative-ai"
  if (providerId === "openai") return "openai-responses"
  return "openai-completions"
}

function resolvePiApi(apiFormat: AiApiFormat, fallback: AiPiApi): AiPiApi {
  if (apiFormat === "openai-responses") return "openai-responses"
  if (apiFormat === "openai-chat-completions") return "openai-completions"
  if (apiFormat === "ai-sdk-adapter-fallback") return fallback
  if (apiFormat === "anthropic-messages") return "anthropic-messages"
  if (apiFormat === "gemini-generate-content") return "google-generative-ai"
  return fallback
}

function isSupportedApiFormat(
  apiFormat: AiApiFormat,
  binding: AiProviderBinding,
  providerId: AiTextStreamProviderId,
): boolean {
  if (apiFormat === "ai-sdk-adapter-fallback") return true
  // An openai-compatible connection accepts every wire format: the settings UI
  // offers the single-model A/G protocol overrides per model, the connection
  // carries an explicit user root, and the host route gate allows the same set.
  if (providerId === "openai-compatible") return true
  if (["openai", "openrouter", "xai", "custom-openai-compatible"].includes(binding.servicePresetId)
    && ["openai-responses", "openai-chat-completions"].includes(apiFormat)
    && ["openai-responses", "openai-completions"].includes(binding.api)) return true
  return (apiFormat === "openai-responses" && binding.api === "openai-responses")
    || (apiFormat === "openai-chat-completions" && binding.api === "openai-completions")
    || (apiFormat === "anthropic-messages" && binding.api === "anthropic-messages")
    || (apiFormat === "gemini-generate-content" && binding.api === "google-generative-ai")
}
