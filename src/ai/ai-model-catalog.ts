import type { AiApiFormat } from "./ai-model-routing"
import { getAiProvider } from "./ai-provider-catalog"
import type { AiConnectionModel, AiModelReasoningProfile, AiPiThinkingLevel } from "./ai-settings-store"
import { getAiServicePreset, normalizeAiServiceBaseURL, type AiServicePresetId } from "./ai-service-preset-catalog"
import type { AiPiApi, AiProviderBindingResolution } from "./ai-provider-bindings"

export type AiCatalogCapability = boolean | "unknown"

export type AiModelCatalogModel = {
  id: string
  providerId: string
  displayName?: string
  api?: AiPiApi
  contextWindowTokens?: number
  maxOutputTokens?: number
  supportsVision?: AiCatalogCapability
  supportsToolCalls?: AiCatalogCapability
  reasoning?: boolean
  compat?: {
    supportsReasoningEffort?: boolean
    thinkingFormat?: string
    forceAdaptiveThinking?: boolean
  }
  thinkingLevelMap?: Partial<Record<AiPiThinkingLevel, string | null>>
}

export type AiModelCatalogDto = {
  schemaVersion: 1
  sdkVersion: string
  catalogRevision: string
  generatedAt?: string
  profileId: string
  upstreamProviderId: string
  models: readonly AiModelCatalogModel[]
  binding?: AiModelCatalogBindingSummary
  nextCursor?: string
}

export type AiModelCatalogBindingSummary = Pick<
  AiProviderBindingResolution,
  "providerId" | "upstreamProviderId" | "catalogProviderId" | "api" | "apiFormat" | "endpointProfile" | "authPolicy" | "supported" | "status"
> & {
  servicePresetId?: string
  reason?: AiProviderBindingResolution["reason"]
}

export type AiModelCatalogCandidate = {
  model: AiConnectionModel
  source: "catalog" | "user"
  catalogRevision?: string
}

/**
 * Project-level projection of the Pi catalog. It intentionally returns a
 * separate candidate instead of spreading upstream metadata into settings.
 */
export function projectAiModelCatalog(
  catalog: AiModelCatalogDto,
  binding: Pick<AiProviderBindingResolution, "apiFormat" | "wireModelId" | "endpointProfile">
    & Partial<Pick<AiProviderBindingResolution, "api" | "upstreamProviderId" | "catalogProviderId" | "servicePresetId" | "baseURL">>,
  existing: readonly AiConnectionModel[] = [],
): AiModelCatalogCandidate[] {
  const byId = new Map(existing.map((model) => [model.id, model]))
  const candidates: AiModelCatalogCandidate[] = []
  const expectedCatalogProviderId = binding.catalogProviderId ?? binding.upstreamProviderId
  const preset = binding.servicePresetId ? getAiServicePreset(binding.servicePresetId) : undefined
  const expectedBaseURL = preset?.defaultBaseURL ?? (preset ? getAiProvider(preset.providerId).defaultBaseURL : undefined)
  const endpointMatchesPreset = !binding.servicePresetId
    || (expectedBaseURL
      ? binding.baseURL !== undefined && normalizeAiServiceBaseURL(binding.baseURL) === normalizeAiServiceBaseURL(expectedBaseURL)
      : binding.baseURL === undefined)
  const catalogMatchesBinding = catalog.profileId === binding.endpointProfile
    && endpointMatchesPreset
    && (!expectedCatalogProviderId || catalog.upstreamProviderId === expectedCatalogProviderId)
  if (!catalogMatchesBinding) {
    return existing.map((model) => ({ model: { ...model }, source: "user" as const }))
  }
  for (const entry of catalog.models) {
    if (expectedCatalogProviderId && entry.providerId !== expectedCatalogProviderId) continue
    const existingModel = byId.get(entry.id)
    if (existingModel) {
      candidates.push({ model: { ...existingModel }, source: "user", catalogRevision: catalog.catalogRevision })
      continue
    }
    const modelApiMatchesBinding = compatibleApi(entry.api, binding.apiFormat, binding.api)
    const reasoningProfile = modelApiMatchesBinding && entry.api
      ? projectReasoningProfile(entry, binding)
      : undefined
    candidates.push({
      model: {
        id: entry.id,
        ...(entry.displayName ? { displayName: entry.displayName } : {}),
        enabled: false,
        added: false,
        source: "recommended",
        ...(modelApiMatchesBinding ? { apiFormat: binding.apiFormat } : {}),
        ...(knownPositive(entry.contextWindowTokens) ? { contextWindowTokens: entry.contextWindowTokens } : {}),
        ...(knownPositive(entry.maxOutputTokens) ? { maxOutputTokens: entry.maxOutputTokens } : {}),
        ...(entry.supportsVision !== "unknown" && entry.supportsVision !== undefined ? { supportsVision: entry.supportsVision } : {}),
        ...(entry.supportsToolCalls !== "unknown" && entry.supportsToolCalls !== undefined ? { supportsToolCalls: entry.supportsToolCalls } : {}),
        ...(reasoningProfile ? { reasoningProfile } : {}),
      },
      source: "catalog",
      catalogRevision: catalog.catalogRevision,
    })
  }
  for (const model of existing) {
    if (!candidates.some((candidate) => candidate.source === "user" && candidate.model.id === model.id)) {
      candidates.push({ model: { ...model }, source: "user" })
    }
  }
  return candidates
}

export function toAiCatalogModel(value: unknown): AiModelCatalogModel | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id.trim()) {
    return undefined
  }
  const provider = typeof value.providerId === "string" ? value.providerId : value.provider
  if (typeof provider !== "string" || !provider.trim()) return undefined
  const model: AiModelCatalogModel = { id: value.id.trim(), providerId: provider.trim() }
  if (typeof value.name === "string" && value.name.trim()) model.displayName = value.name.trim()
  if (typeof value.displayName === "string" && value.displayName.trim()) model.displayName = value.displayName.trim()
  if (isPiApi(value.api)) model.api = value.api
  if (typeof value.reasoning === "boolean") model.reasoning = value.reasoning
  const compat = projectCompat(value.compat)
  if (compat) model.compat = compat
  const thinkingLevelMap = projectThinkingLevelMap(value.thinkingLevelMap)
  if (thinkingLevelMap) model.thinkingLevelMap = thinkingLevelMap
  const contextWindow = isPositiveInteger(value.contextWindowTokens) ? value.contextWindowTokens : value.contextWindow
  const maxOutputTokens = isPositiveInteger(value.maxOutputTokens) ? value.maxOutputTokens : value.maxTokens
  if (isPositiveInteger(contextWindow)) model.contextWindowTokens = contextWindow
  if (isPositiveInteger(maxOutputTokens)) model.maxOutputTokens = maxOutputTokens
  model.supportsVision = typeof value.supportsVision === "boolean"
    ? value.supportsVision
    : capability(value.input, "image")
  model.supportsToolCalls = typeof value.supportsToolCalls === "boolean"
    ? value.supportsToolCalls
    : capability(value, "supportsToolCalls")
  return model
}

function projectReasoningProfile(
  model: AiModelCatalogModel,
  binding: { apiFormat: AiApiFormat; endpointProfile: string; servicePresetId?: AiServicePresetId; baseURL?: string },
): AiModelReasoningProfile | undefined {
  if (typeof model.reasoning !== "boolean" || !binding.servicePresetId) return undefined
  const hasMappedLevels = Object.values(model.thinkingLevelMap ?? {}).some((value) => typeof value === "string")
  const hasThinkingFormat = typeof model.compat?.thinkingFormat === "string"
  const capability = model.reasoning === false
    ? "unsupported"
    : model.compat?.supportsReasoningEffort === true || hasMappedLevels || hasThinkingFormat
      ? "supported"
      : "unknown"
  return {
    source: "catalog",
    capability,
    control: model.compat?.supportsReasoningEffort === true || hasMappedLevels ? "effort" : "toggle",
    apiFormat: binding.apiFormat,
    ...(binding.servicePresetId ? { servicePresetId: binding.servicePresetId } : {}),
    endpointProfile: binding.endpointProfile,
    ...(binding.baseURL ? { baseURL: binding.baseURL } : {}),
    ...(model.thinkingLevelMap ? { thinkingLevelMap: model.thinkingLevelMap } : {}),
  }
}

function projectCompat(value: unknown): AiModelCatalogModel["compat"] {
  if (!isRecord(value)) return undefined
  const compat: NonNullable<AiModelCatalogModel["compat"]> = {}
  for (const key of ["supportsReasoningEffort", "forceAdaptiveThinking"] as const) {
    if (typeof value[key] === "boolean") compat[key] = value[key]
  }
  if (typeof value.thinkingFormat === "string" && /^[a-z-]{1,32}$/.test(value.thinkingFormat)) {
    compat.thinkingFormat = value.thinkingFormat
  }
  return Object.keys(compat).length ? compat : undefined
}

function projectThinkingLevelMap(value: unknown): AiModelCatalogModel["thinkingLevelMap"] {
  if (!isRecord(value)) return undefined
  const levels: NonNullable<AiModelCatalogModel["thinkingLevelMap"]> = {}
  for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const) {
    const mapped = value[level]
    if (mapped === null || (typeof mapped === "string" && mapped.length <= 32)) levels[level] = mapped
  }
  return Object.keys(levels).length ? levels : undefined
}

function compatibleApi(api: AiPiApi | undefined, apiFormat: AiApiFormat, resolvedApi?: AiPiApi): boolean {
  if (!api) return true
  const effectiveApi = apiFormat === "ai-sdk-adapter-fallback"
    ? (resolvedApi ?? "openai-completions")
    : apiFormat === "openai-responses" ? "openai-responses"
      : apiFormat === "openai-chat-completions" ? "openai-completions"
        : apiFormat === "anthropic-messages" ? "anthropic-messages"
          : apiFormat === "gemini-generate-content" ? "google-generative-ai"
            : undefined
  return (api === "openai-responses" && effectiveApi === "openai-responses")
    || (api === "openai-completions" && effectiveApi === "openai-completions")
    || (api === "anthropic-messages" && effectiveApi === "anthropic-messages")
    || (api === "google-generative-ai" && effectiveApi === "google-generative-ai")
}

function capability(value: unknown, key: string): AiCatalogCapability {
  if (isRecord(value) && value[key] === true) return true
  if (isRecord(value) && value[key] === false) return false
  if (Array.isArray(value) && value.some((item) => item === key)) return true
  return "unknown"
}

function knownPositive(value: unknown): value is number {
  return isPositiveInteger(value)
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
}

function isPiApi(value: unknown): value is AiPiApi {
  return value === "openai-completions" || value === "openai-responses" || value === "anthropic-messages" || value === "google-generative-ai"
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
