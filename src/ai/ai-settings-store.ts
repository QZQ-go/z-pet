import protectedReasoningPaths from "./ai-reasoning-protected-paths.json"
import {
  AI_TEXT_STREAM_PROVIDER_IDS,
  type AiTextStreamProviderId,
  getAiProvider,
} from "./ai-provider-registry"
import {
  getAiServicePreset,
  inferAiServicePresetId,
  isAiCredentialPolicy,
  isAiServicePresetId,
  normalizeAiServiceBaseURL,
  type AiCredentialPolicy,
  type AiServicePresetId,
} from "./ai-service-preset-catalog"
import type { AiModelDiscoveryConfig } from "./ai-model-discovery"
import type { AiApiFormat } from "./ai-model-routing"
import { isAiChatErrorKind, type AiChatErrorKind } from "./ai-chat-events"
import {
  createAiConnectionCredentialRef,
  isAiConnectionCredentialRef,
  isAiCredentialRef,
  type AiConnectionCredentialRef,
  type AiCredentialRef,
} from "./ai-credential-store"

export const AI_SETTINGS_KEY = "z-pet.ai-settings.v1"

export type AiSettingsSnapshot = {
  providerId: AiTextStreamProviderId
  servicePresetId?: AiServicePresetId
  serviceName?: string
  modelId: string
  apiFormat?: AiApiFormat
  baseURL?: string
  /** ZP-2026-0087：自定义 OpenAI 兼容服务的连接级认证模式覆盖；其余预设忽略。 */
  authPolicy?: AiCredentialPolicy
  credentialRef?: AiCredentialRef
  modelDiscovery?: AiModelDiscoveryConfig
  models?: AiConnectionModel[]
  /** ZP-2026-0088：连接级远端发现状态（目录版本、最近发现时间与失效原因）。 */
  discovery?: AiConnectionDiscoveryRecord
}

/**
 * ZP-2026-0088：远端模型目录的连接级事实。只记录"上次刷新发生了什么"，
 * 不代表服务端当前真实目录；刷新失败不清除已保存模型。
 */
export type AiConnectionDiscoveryRecord = {
  /** 最近一次刷新成功时间；成功时与 lastRefreshAt 一致。 */
  lastSeenAt?: string
  /** 最近一次刷新尝试时间（无论成败）。 */
  lastRefreshAt?: string
  /** 最近一次刷新失败类别；下次成功后清除。 */
  errorKind?: AiChatErrorKind
  /** 最近一次刷新的 HTTP 状态码（仅数字，不含响应体）。 */
  statusCode?: number
  /** 最近一次成功发现的远端模型数量。 */
  modelCount?: number
  /** 远端目录内容版本（按排序后的模型 ID 摘要生成，仅用于对比目录是否变化）。 */
  catalogVersion?: string
}

export type AiConnectionModelSource = "recommended" | "remote" | "manual" | "legacy"
export type AiModelThinkingIntensity = "auto" | "off" | "light" | "minimal" | "medium" | "high" | "xhigh" | "max"
export type AiModelThinkingBudget = number
export type AiModelThinkingToggle = "auto" | "off" | "on"
export type AiPiThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"

export type AiModelReasoningProfile = {
  source: "catalog" | "manual"
  capability: "unknown" | "unsupported" | "supported"
  control: "toggle" | "effort" | "token-budget"
  apiFormat: AiApiFormat
  /** Exact Pi wire model ID this catalog or manual capability was confirmed for. */
  modelId?: string
  servicePresetId?: AiServicePresetId
  endpointProfile?: string
  baseURL?: string
  thinkingLevelMap?: Partial<Record<AiPiThinkingLevel, string | null>>
  thinkingFormat?: string
  tokenBudget?: { min: number; max: number; step?: number }
  requestMapping?: {
    intensity?: {
      path: string
      values: Partial<Record<AiModelThinkingIntensity, string | number | boolean | null>>
    }
    budget?: { path: string }
    toggle?: {
      path: string
      values: Partial<Record<"off" | "on", string | number | boolean | null>>
    }
  }
}

export type AiConnectionModel = {
  id: string
  displayName?: string
  /** Omitted by old inputs; normalized models always distinguish members from candidates. */
  added?: boolean
  enabled: boolean
  source: AiConnectionModelSource
  apiFormat?: AiApiFormat
  contextWindowTokens?: number
  maxOutputTokens?: number
  /** Explicit per-model reasoning policy. Omitted legacy values resolve to Auto. */
  thinkingIntensity?: AiModelThinkingIntensity
  thinkingBudgetTokens?: AiModelThinkingBudget
  thinkingToggle?: AiModelThinkingToggle
  /** Capability comes from a protocol- and endpoint-bound catalog or user declaration. */
  reasoningProfile?: AiModelReasoningProfile
  supportsToolCalls?: boolean
  supportsVision?: boolean
  lastSeenAt?: string
  modelAlias?: string
  upstreamModelId?: string
}

export type AiSettingsConfiguration = AiSettingsSnapshot & {
  id: string
  credentialRef: AiConnectionCredentialRef
  modelIds: string[]
  models: AiConnectionModel[]
  testRevision: number
  connectionTest?: AiConnectionTestRecord
  /** At most one recent result per pool member, with no response bodies or history. */
  modelTests?: AiConnectionTestRecord[]
}

export type AiModelSelection = {
  configurationId: string
  modelId: string
}

export type AiTitleTaskModelConfig = AiModelSelection

/** Historical result for one model, never a prerequisite for using a connection. */
export type AiConnectionTestRecord = {
  modelId: string
  testedAt: string
  ok: boolean
  errorKind?: AiChatErrorKind
}

export type AiSettingsStore = {
  // Form defaults only; runtime consumers must use resolveAiModelSelection.
  getSnapshot: () => AiSettingsSnapshot
  subscribe?: (listener: () => void) => () => void
  refresh?: () => Promise<void>
  /** Awaits queued persistence; rejects when the latest write failed to reach disk. */
  flush?: () => Promise<void>
  /** Durable batch replacement for backup restore; rejects stale input and save failures. */
  replaceState?: (state: unknown, expectedState?: unknown) => Promise<void>
  setSnapshot: (snapshot: unknown) => void
  getConfigurations: () => AiSettingsConfiguration[]
  /** Applies catalog metadata only to a connection snapshot that is still current. */
  refreshCatalogReasoningProfiles?: (
    expected: AiSettingsConfiguration,
    updates: ReadonlyMap<string, AiModelReasoningProfile | undefined>,
  ) => boolean
  getLastUsedModel: () => AiModelSelection | null
  setLastUsedModel: (selection: AiModelSelection | null) => void
  getDefaultChatModel: () => AiModelSelection | null
  setDefaultChatModel: (selection: AiModelSelection | null) => void
  getModelPoolOrder: () => AiModelSelection[]
  setModelPoolOrder: (order: readonly AiModelSelection[]) => void
  hasExplicitModelSelection: () => boolean
  recordConnectionTest: (configurationId: string, result: AiConnectionTestRecord, expectedRevision: number) => boolean
  /** @deprecated Compatibility alias for the last-used selection; no connection activation gate. */
  getActiveConfigurationId: () => string | null
  getTitleTaskModel: () => AiTitleTaskModelConfig | null
  setTitleTaskModel: (config: unknown) => void
  /** ZP-2026-0159 C：图像理解用途选择；未配置返回 null，不做名称猜测。 */
  getImageUnderstandingModel: () => AiModelSelection | null
  setImageUnderstandingModel: (selection: AiModelSelection | null) => void
  saveConfiguration: (snapshot: unknown, options?: { invalidateTests?: boolean }) => AiSettingsConfiguration
  activateConfiguration: (configurationId: string) => void
  deactivateConfiguration: (configurationId: string) => void
  deleteConfiguration: (configurationId: string) => void
}

/** @deprecated Use resolveAiModelSelection with the current conversation's selection. */
export function getActiveAiSettings(store: AiSettingsStore | undefined): AiSettingsConfiguration | undefined {
  const selection = store?.getLastUsedModel()
  const configuration = selection && store?.getConfigurations().find((item) => item.id === selection.configurationId)
  return configuration && selection ? { ...configuration, modelId: selection.modelId } : undefined
}

/** An unbound conversation uses the default, recent, or sole enabled model in that order. */
export function resolveAiModelSelection(
  store: AiSettingsStore | undefined,
  selection?: AiModelSelection | null,
): AiSettingsConfiguration | undefined {
  if (!store || selection === null) return undefined
  const configurations = store.getConfigurations()
  const resolveReference = (reference: AiModelSelection | null): AiSettingsConfiguration | undefined => {
    if (!reference) return undefined
    const configuration = configurations.find((item) => item.id === reference.configurationId)
    return configuration?.models.some((model) => model.id === reference.modelId && model.enabled)
      ? { ...configuration, modelId: reference.modelId }
      : undefined
  }
  if (selection !== undefined) return resolveReference(selection)

  const configured = resolveReference(store.getDefaultChatModel()) ?? resolveReference(store.getLastUsedModel())
  if (configured) return configured

  const candidates = configurations.flatMap((configuration) => configuration.models
    .filter((model) => model.enabled)
    .map((model) => ({ configuration, modelId: model.id })))
  if (candidates.length !== 1) return undefined
  const [{ configuration, modelId }] = candidates
  return { ...configuration, modelId }
}

/** Returns enabled model pool members in priority order for asynchronous readiness checks. */
export function resolveAiModelPoolCandidates(
  store: AiSettingsStore | undefined,
): Array<{ configuration: AiSettingsConfiguration; model: AiConnectionModel }> {
  if (!store) return []
  const configurations = store.getConfigurations()
  const candidates: Array<{ configuration: AiSettingsConfiguration; model: AiConnectionModel }> = []
  for (const selection of store.getModelPoolOrder()) {
    const source = configurations.find((item) => item.id === selection.configurationId)
    const model = source?.models.find((item) => item.id === selection.modelId && item.enabled && (item.added ?? item.enabled))
    if (!source || !model) continue
    candidates.push({ configuration: { ...source, modelId: model.id }, model })
  }
  return candidates
}

export type AiSettingsStorage = Pick<Storage, "getItem" | "setItem">

export function createDefaultAiSettingsSnapshot(): AiSettingsSnapshot {
  const provider = getAiProvider("openai")
  const snapshot: AiSettingsSnapshot = {
    providerId: provider.id,
    modelId: provider.defaultModelId,
  }

  if (provider.defaultBaseURL) {
    snapshot.baseURL = provider.defaultBaseURL
  }

  return snapshot
}

const DEFAULT_AI_SETTINGS = createDefaultAiSettingsSnapshot()

type AiSettingsState = {
  configurations: AiSettingsConfiguration[]
  modelPoolOrder: AiModelSelection[]
  lastUsedModel: AiModelSelection | null
  defaultChatModel: AiModelSelection | null
  modelSelectionInitialized: boolean
  titleTaskModel: AiTitleTaskModelConfig | null
  /** ZP-2026-0159 C：图像理解用途；默认未配置，仅显式选择生效。 */
  imageUnderstandingModel: AiModelSelection | null
}

function isAiProviderId(value: unknown): value is AiTextStreamProviderId {
  return typeof value === "string" && AI_TEXT_STREAM_PROVIDER_IDS.includes(value as AiTextStreamProviderId)
}

function readAiProviderId(value: unknown): AiTextStreamProviderId {
  if (isAiProviderId(value)) {
    return value
  }

  return value === "opencode-go" ? "openai-compatible" : DEFAULT_AI_SETTINGS.providerId
}

function getDefaultAiServiceName(providerId: AiTextStreamProviderId): string {
  return getAiProvider(providerId).displayName
}

function isAiApiFormat(value: unknown): value is AiApiFormat {
  return value === "openai-responses" || value === "openai-chat-completions" || value === "anthropic-messages" || value === "gemini-generate-content" || value === "ai-sdk-adapter-fallback"
}

function sanitizeAiApiFormat(providerId: AiTextStreamProviderId, value: unknown): AiApiFormat | undefined {
  if (!isAiApiFormat(value)) {
    return undefined
  }

  return getAiProvider(providerId).supportedApiFormats.includes(value) ? value : undefined
}

function sanitizeAiModelApiFormat(providerId: AiTextStreamProviderId, value: unknown): AiApiFormat | undefined {
  if (!isAiApiFormat(value)) {
    return undefined
  }

  if (
    providerId === "openai-compatible"
    && (value === "anthropic-messages" || value === "gemini-generate-content")
  ) {
    return value
  }

  return getAiProvider(providerId).supportedApiFormats.includes(value) ? value : undefined
}

function sanitizeAiModelDiscoveryConfig(value: unknown): AiModelDiscoveryConfig | undefined {
  const candidate = readRecord(value)

  if (candidate.type === "openai-models") {
    const path = readOptionalTrimmedString(candidate.path)
    return path ? { type: "openai-models", path } : { type: "openai-models" }
  }

  if (candidate.type === "openrouter-models") {
    return { type: "openrouter-models" }
  }

  if (candidate.type === "none") {
    const reason = readOptionalTrimmedString(candidate.reason)
    return reason ? { type: "none", reason } : { type: "none" }
  }

  return undefined
}

function sanitizeAiServicePresetId(
  providerId: AiTextStreamProviderId,
  baseURL: string | undefined,
  value: unknown,
  legacyProviderId: unknown,
): AiServicePresetId | undefined {
  if (isAiServicePresetId(value) && getAiServicePreset(value).providerId === providerId) {
    return value
  }

  if (legacyProviderId === "opencode-go") {
    return "opencode-go"
  }

  const inferredPresetId = inferAiServicePresetId({ providerId, baseURL })
  return inferredPresetId === "opencode-go" ? inferredPresetId : undefined
}

function sanitizeAiCredentialRef(value: unknown): AiCredentialRef | undefined {
  return isAiCredentialRef(value) ? value : undefined
}

function readOptionalStatusCode(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 999) {
    return undefined
  }

  return Math.round(value)
}

function readOptionalNonNegativeInteger(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined
  }

  return Math.floor(value)
}

function sanitizeAiConnectionDiscoveryRecord(
  value: unknown,
): AiConnectionDiscoveryRecord | undefined {
  const candidate = readRecord(value)
  const record: AiConnectionDiscoveryRecord = {}
  const lastSeenAt = readOptionalTrimmedString(candidate.lastSeenAt)
  const lastRefreshAt = readOptionalTrimmedString(candidate.lastRefreshAt)
  const catalogVersion = readOptionalTrimmedString(candidate.catalogVersion)
  const statusCode = readOptionalStatusCode(candidate.statusCode)
  const modelCount = readOptionalNonNegativeInteger(candidate.modelCount)

  if (lastSeenAt) {
    record.lastSeenAt = lastSeenAt
  }
  if (lastRefreshAt) {
    record.lastRefreshAt = lastRefreshAt
  }
  if (isAiChatErrorKind(candidate.errorKind)) {
    record.errorKind = candidate.errorKind
  }
  if (statusCode) {
    record.statusCode = statusCode
  }
  if (modelCount !== undefined) {
    record.modelCount = modelCount
  }
  if (catalogVersion) {
    record.catalogVersion = catalogVersion
  }

  return Object.keys(record).length > 0 ? record : undefined
}

/**
 * ZP-2026-0087：只持久化自定义 OpenAI 兼容服务的非默认认证模式。
 * "required" 是预设默认，保持省略以兼容既有持久化结构；其余预设忽略覆盖。
 */
function sanitizeAiAuthPolicy(
  servicePresetId: AiServicePresetId | undefined,
  value: unknown,
): AiCredentialPolicy | undefined {
  if (servicePresetId !== "custom-openai-compatible" || !isAiCredentialPolicy(value)) {
    return undefined
  }

  return value === "required" ? undefined : value
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function isAiConnectionModelSource(value: unknown): value is AiConnectionModelSource {
  return value === "recommended" || value === "remote" || value === "manual" || value === "legacy"
}

function isAiModelThinkingIntensity(value: unknown): value is AiModelThinkingIntensity {
  return value === "auto" || value === "off" || value === "light" || value === "minimal"
    || value === "medium" || value === "high" || value === "xhigh" || value === "max"
}

function sanitizeAiModelReasoningProfile(value: unknown, providerId: AiTextStreamProviderId): AiModelReasoningProfile | undefined {
  const candidate = readRecord(value)
  if ((candidate.source !== "catalog" && candidate.source !== "manual")
    || (candidate.capability !== "unknown" && candidate.capability !== "unsupported" && candidate.capability !== "supported")
    || (candidate.control !== "toggle" && candidate.control !== "effort" && candidate.control !== "token-budget")) return undefined

  const apiFormat = sanitizeAiModelApiFormat(providerId, candidate.apiFormat)
  if (!apiFormat) return undefined
  const profile: AiModelReasoningProfile = {
    source: candidate.source,
    capability: candidate.capability,
    control: candidate.control,
    apiFormat,
  }
  const modelId = readOptionalTrimmedString(candidate.modelId)
  if (modelId && modelId.length <= 256) profile.modelId = modelId
  if (isAiServicePresetId(candidate.servicePresetId)) profile.servicePresetId = candidate.servicePresetId
  if (typeof candidate.endpointProfile === "string" && candidate.endpointProfile.length <= 128) {
    profile.endpointProfile = candidate.endpointProfile
  }
  if (typeof candidate.baseURL === "string" && candidate.baseURL.length <= 2048) profile.baseURL = candidate.baseURL
  if (typeof candidate.thinkingFormat === "string" && /^[a-z-]{1,32}$/.test(candidate.thinkingFormat)) {
    profile.thinkingFormat = candidate.thinkingFormat
  }

  const sourceLevels = readRecord(candidate.thinkingLevelMap)
  const levels: AiModelReasoningProfile["thinkingLevelMap"] = {}
  for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const) {
    const mapped = sourceLevels[level]
    if (mapped === null || (typeof mapped === "string" && mapped.length <= 32)) levels[level] = mapped
  }
  if (Object.keys(levels).length) profile.thinkingLevelMap = levels

  const budget = readRecord(candidate.tokenBudget)
  const { min, max, step } = budget
  if (typeof min === "number" && Number.isSafeInteger(min)
    && typeof max === "number" && Number.isSafeInteger(max)
    && min > 0 && max >= min && max <= 1_000_000
    && (step === undefined || (typeof step === "number" && Number.isSafeInteger(step) && step > 0 && step <= max))) {
    profile.tokenBudget = { min, max, ...(step === undefined ? {} : { step }) }
  }

  const mapping = readRecord(candidate.requestMapping)
  const intensityMapping = readRecord(mapping.intensity)
  const path = sanitizeReasoningMappingPath(intensityMapping.path)
  if (path) {
    const values: NonNullable<NonNullable<AiModelReasoningProfile["requestMapping"]>["intensity"]>["values"] = {}
    for (const intensity of ["off", "light", "minimal", "medium", "high", "xhigh", "max"] as const) {
      const mapped = intensityMapping.values && readRecord(intensityMapping.values)[intensity]
      if (mapped === null || typeof mapped === "string" || typeof mapped === "boolean"
        || (typeof mapped === "number" && Number.isFinite(mapped))) {
        if (typeof mapped === "string" && mapped.length > 128) continue
        values[intensity] = mapped
      }
    }
    if (Object.keys(values).length) profile.requestMapping = { intensity: { path, values } }
  }
  const budgetPath = sanitizeReasoningMappingPath(readRecord(mapping.budget).path)
  if (budgetPath) profile.requestMapping = { ...profile.requestMapping, budget: { path: budgetPath } }
  const toggleMapping = readRecord(mapping.toggle)
  const togglePath = sanitizeReasoningMappingPath(toggleMapping.path)
  const toggleValuesSource = readRecord(toggleMapping.values)
  if (togglePath) {
    const values: NonNullable<NonNullable<AiModelReasoningProfile["requestMapping"]>["toggle"]>["values"] = {}
    for (const value of ["off", "on"] as const) {
      const mapped = toggleValuesSource[value]
      if (mapped === null || (typeof mapped === "string" && mapped.length <= 128) || typeof mapped === "boolean"
        || (typeof mapped === "number" && Number.isFinite(mapped))) values[value] = mapped
    }
    if (Object.keys(values).length) profile.requestMapping = { ...profile.requestMapping, toggle: { path: togglePath, values } }
  }
  return profile
}

const protectedReasoningSegments = new Set(protectedReasoningPaths)

export function sanitizeReasoningMappingPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 256) return undefined
  return value.split(".").every((segment) => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(segment)
    && !protectedReasoningSegments.has(segment.toLowerCase().replace(/[-_]/g, "")))
    ? value
    : undefined
}

function readOptionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined
  }

  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function readOptionalPositiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined
}

function readOptionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined
}

function readAiConnectionModelId(value: unknown): string {
  if (typeof value === "string") {
    return value.trim()
  }

  const candidate = readRecord(value)
  const rawModelId = candidate.id ?? candidate.modelId

  return typeof rawModelId === "string" ? rawModelId.trim() : ""
}

function readAiConfigurationModelIds(value: unknown): string[] {
  const rawModelIds = Array.isArray(value) ? value : []
  const modelIds: string[] = []

  rawModelIds.forEach((item) => {
    const record = readRecord(item)
    const modelId = readAiConnectionModelId(item)
    const enabled = typeof item === "string" ? true : record.enabled !== false

    if (modelId && !modelIds.includes(modelId)) {
      if (enabled) {
        modelIds.push(modelId)
      }
    }
  })

  return modelIds
}

function readAiSettingsConfigurationModelIds(candidate: Record<string, unknown>): string[] {
  const modelIds: string[] = []

  for (const modelId of [
    ...readAiConfigurationModelIds(candidate.modelIds),
    ...readAiConfigurationModelIds(candidate.models),
  ]) {
    if (!modelIds.includes(modelId)) {
      modelIds.push(modelId)
    }
  }

  return modelIds
}

function sanitizeAiConnectionModel(
  value: unknown,
  fallbackSource: AiConnectionModelSource,
  providerId: AiTextStreamProviderId,
): AiConnectionModel | null {
  const id = readAiConnectionModelId(value)

  if (!id) {
    return null
  }

  if (typeof value === "string") {
    return {
      id,
      added: true,
      enabled: true,
      source: fallbackSource,
    }
  }

  const candidate = readRecord(value)
  const source = isAiConnectionModelSource(candidate.source)
    ? candidate.source
    : fallbackSource
  const added = typeof candidate.added === "boolean" ? candidate.added : candidate.enabled !== false
  const model: AiConnectionModel = {
    id,
    added,
    enabled: added && candidate.enabled !== false,
    source,
  }
  const displayName = readOptionalTrimmedString(candidate.displayName)
  const apiFormat = sanitizeAiModelApiFormat(providerId, candidate.apiFormat)
  const lastSeenAt = readOptionalTrimmedString(candidate.lastSeenAt)
  const modelAlias = readOptionalTrimmedString(candidate.modelAlias)
  const upstreamModelId = readOptionalTrimmedString(candidate.upstreamModelId)
  const contextWindowTokens = readOptionalPositiveNumber(candidate.contextWindowTokens)
  const maxOutputTokens = readOptionalPositiveNumber(candidate.maxOutputTokens)
  const supportsToolCalls = readOptionalBoolean(candidate.supportsToolCalls)
  const supportsVision = readOptionalBoolean(candidate.supportsVision)
  const thinkingIntensity = isAiModelThinkingIntensity(candidate.thinkingIntensity) ? candidate.thinkingIntensity : undefined
  const thinkingBudgetTokens = readOptionalPositiveNumber(candidate.thinkingBudgetTokens)
  const thinkingToggle = candidate.thinkingToggle === "off" || candidate.thinkingToggle === "on" ? candidate.thinkingToggle : undefined
  const reasoningProfile = sanitizeAiModelReasoningProfile(candidate.reasoningProfile, providerId)

  if (displayName) {
    model.displayName = displayName
  }
  if (apiFormat) {
    model.apiFormat = apiFormat
  }
  if (contextWindowTokens) {
    model.contextWindowTokens = contextWindowTokens
  }
  if (maxOutputTokens) {
    model.maxOutputTokens = maxOutputTokens
  }
  if (thinkingIntensity) {
    model.thinkingIntensity = thinkingIntensity
  }
  if (thinkingBudgetTokens && thinkingBudgetTokens <= 1_000_000) model.thinkingBudgetTokens = thinkingBudgetTokens
  if (thinkingToggle) model.thinkingToggle = thinkingToggle
  if (reasoningProfile) {
    model.reasoningProfile = reasoningProfile
  }
  if (typeof supportsToolCalls === "boolean") {
    model.supportsToolCalls = supportsToolCalls
  }
  if (typeof supportsVision === "boolean") {
    model.supportsVision = supportsVision
  }
  if (lastSeenAt) {
    model.lastSeenAt = lastSeenAt
  }
  if (modelAlias) {
    model.modelAlias = modelAlias
  }
  if (upstreamModelId) {
    model.upstreamModelId = upstreamModelId
  }

  return model
}

function mergeAiConnectionModel(
  existing: AiConnectionModel,
  incoming: AiConnectionModel,
): AiConnectionModel {
  const source = incoming.source === "legacy" && existing.source !== "legacy"
    ? existing.source
    : incoming.source

  return {
    ...existing,
    ...incoming,
    enabled: incoming.enabled,
    source,
  }
}

function sanitizeAiConnectionModels(
  primaryModelId: string,
  modelIdsValue: unknown,
  modelsValue: unknown,
  providerId: AiTextStreamProviderId,
): AiConnectionModel[] {
  const models: AiConnectionModel[] = []
  const pushModel = (model: AiConnectionModel | null): void => {
    if (!model) {
      return
    }

    const existingIndex = models.findIndex((candidate) => candidate.id === model.id)
    if (existingIndex >= 0) {
      models[existingIndex] = mergeAiConnectionModel(models[existingIndex], model)
      return
    }

    models.push(model)
  }

  if (Array.isArray(modelsValue)) {
    modelsValue.forEach((item) => pushModel(sanitizeAiConnectionModel(item, "legacy", providerId)))
    return models
  }

  for (const modelId of [primaryModelId, ...readAiConfigurationModelIds(modelIdsValue)]) {
    pushModel(sanitizeAiConnectionModel(modelId, "legacy", providerId))
  }
  return models
}

export function sanitizeAiSettingsSnapshot(value: unknown): AiSettingsSnapshot {
  const candidate = readRecord(value)
  const providerId = readAiProviderId(candidate.providerId)
  const rawModelId = typeof candidate.modelId === "string" ? candidate.modelId.trim() : ""
  const provider = getAiProvider(providerId)
  const modelIds = readAiSettingsConfigurationModelIds(candidate)
  const legacyServicePresetId = candidate.providerId === "opencode-go" ? "opencode-go" : undefined
  const legacyServicePreset = legacyServicePresetId ? getAiServicePreset(legacyServicePresetId) : null
  const rawBaseURL = typeof candidate.baseURL === "string" ? candidate.baseURL.trim() : ""
  const normalizedBaseURL = normalizeAiServiceBaseURL(rawBaseURL)
    ?? legacyServicePreset?.defaultBaseURL
    ?? ""
  const servicePresetId = sanitizeAiServicePresetId(
    providerId,
    normalizedBaseURL,
    candidate.servicePresetId,
    candidate.providerId,
  )
  const servicePreset = servicePresetId ? getAiServicePreset(servicePresetId) : legacyServicePreset
  const modelId = rawModelId || modelIds[0] || servicePreset?.defaultModelId || provider.defaultModelId
  const snapshot: AiSettingsSnapshot = {
    providerId,
    modelId,
  }
  if (servicePresetId) {
    snapshot.servicePresetId = servicePresetId
  }
  const apiFormat = sanitizeAiApiFormat(
    providerId,
    candidate.apiFormat ?? servicePreset?.defaultApiFormat,
  )

  if (apiFormat) {
    snapshot.apiFormat = apiFormat
  }

  if (typeof candidate.serviceName === "string") {
    const serviceName = candidate.serviceName.trim()

    if (serviceName) {
      snapshot.serviceName = serviceName
    }
  }

  if (provider.requiresBaseUrl && (normalizedBaseURL || servicePreset?.defaultBaseURL || provider.defaultBaseURL)) {
    snapshot.baseURL = normalizedBaseURL || servicePreset?.defaultBaseURL || provider.defaultBaseURL
  }

  const authPolicy = sanitizeAiAuthPolicy(servicePresetId, candidate.authPolicy)
  if (authPolicy) {
    snapshot.authPolicy = authPolicy
  }

  const credentialRef = sanitizeAiCredentialRef(candidate.credentialRef)
  if (credentialRef) {
    snapshot.credentialRef = credentialRef
  }

  const modelDiscovery = sanitizeAiModelDiscoveryConfig(candidate.modelDiscovery)
  if (modelDiscovery) {
    snapshot.modelDiscovery = modelDiscovery
  }

  const discovery = sanitizeAiConnectionDiscoveryRecord(candidate.discovery)
  if (discovery) {
    snapshot.discovery = discovery
  }

  return snapshot
}

function sanitizeAiSettingsConfigurationServiceName(
  providerId: AiTextStreamProviderId,
  servicePresetId: AiServicePresetId | undefined,
  value: unknown,
): string {
  if (typeof value === "string") {
    const serviceName = value.trim()

    if (serviceName) {
      return serviceName
    }
  }

  return servicePresetId ? getAiServicePreset(servicePresetId).displayName : getDefaultAiServiceName(providerId)
}

function createAiSettingsConfigurationId(snapshot: AiSettingsSnapshot): string {
  const serviceName = snapshot.serviceName?.trim()
    || (snapshot.servicePresetId ? getAiServicePreset(snapshot.servicePresetId).displayName : getDefaultAiServiceName(snapshot.providerId))
  const apiFormat = snapshot.apiFormat ?? getAiProvider(snapshot.providerId).defaultApiFormat
  const parts = [
    `servicePreset:${snapshot.servicePresetId ?? ""}`,
    `provider:${snapshot.providerId}`,
    `service:${serviceName}`,
    `format:${apiFormat}`,
    `baseURL:${snapshot.baseURL ?? ""}`,
  ]

  return parts
    .map((part) => encodeURIComponent(part))
    .join("__")
}

function createAiSettingsConfigurationCredentialRef(
  configurationId: string,
  candidate: Record<string, unknown>,
): AiConnectionCredentialRef {
  const credentialRef = sanitizeAiCredentialRef(candidate.credentialRef)

  if (isAiConnectionCredentialRef(credentialRef)) {
    return credentialRef
  }

  return createAiConnectionCredentialRef(configurationId)
}

function sanitizeAiConfigurationModelIds(
  primaryModelId: string,
  value: unknown,
): string[] {
  const enabledModelIds = readAiConfigurationModelIds(value)
  const modelIds = enabledModelIds.includes(primaryModelId)
    ? [primaryModelId, ...enabledModelIds]
    : enabledModelIds
  const uniqueModelIds: string[] = []

  modelIds.forEach((modelId) => {
    if (!uniqueModelIds.includes(modelId)) {
      uniqueModelIds.push(modelId)
    }
  })

  return uniqueModelIds
}

function getEnabledAiConnectionModelIds(models: readonly AiConnectionModel[]): string[] {
  return models
    .filter((model) => model.enabled)
    .map((model) => model.id)
}

function sanitizeConnectionTest(value: unknown): AiConnectionTestRecord | undefined {
  const candidate = readRecord(value)
  const modelId = readOptionalTrimmedString(candidate.modelId)
  const testedAt = readOptionalTrimmedString(candidate.testedAt)
  if (!modelId || !testedAt || !Number.isFinite(Date.parse(testedAt)) || typeof candidate.ok !== "boolean") {
    return undefined
  }
  return {
    modelId,
    testedAt: new Date(testedAt).toISOString(),
    ok: candidate.ok,
    ...(!candidate.ok && isAiChatErrorKind(candidate.errorKind) ? { errorKind: candidate.errorKind } : {}),
  }
}

function sanitizeModelTests(
  value: unknown,
  legacyValue: unknown,
  models: readonly AiConnectionModel[],
): AiConnectionTestRecord[] {
  const records = new Map<string, AiConnectionTestRecord>()
  for (const valueToRead of [legacyValue, ...(Array.isArray(value) ? value : [])]) {
    const record = sanitizeConnectionTest(valueToRead)
    if (record && models.some((model) => model.id === record.modelId && model.added)) {
      records.set(record.modelId, record)
    }
  }
  return Array.from(records.values())
}

function sanitizeAiSettingsConfiguration(value: unknown): AiSettingsConfiguration {
  const candidate = readRecord(value)
  const snapshot = sanitizeAiSettingsSnapshot(value)
  const serviceName = sanitizeAiSettingsConfigurationServiceName(
    snapshot.providerId,
    snapshot.servicePresetId,
    candidate.serviceName,
  )

  // Modern connections retain identity when their name, endpoint or protocol changes.
  // Old flat entries without a connection credential ref still merge by connection parameters.
  const id = (isAiConnectionCredentialRef(candidate.credentialRef) && readOptionalTrimmedString(candidate.id)) || createAiSettingsConfigurationId({
    ...snapshot,
    serviceName,
  })
  const credentialRef = createAiSettingsConfigurationCredentialRef(id, candidate)
  const models = sanitizeAiConnectionModels(
    snapshot.modelId,
    candidate.modelIds,
    candidate.models,
    snapshot.providerId,
  )
  const enabledModelIds = getEnabledAiConnectionModelIds(models)
  const modelTests = sanitizeModelTests(candidate.modelTests, candidate.connectionTest, models)
  const connectionTest = sanitizeConnectionTest(candidate.connectionTest)

  return {
    id,
    ...snapshot,
    serviceName,
    credentialRef,
    modelIds: sanitizeAiConfigurationModelIds(
      snapshot.modelId,
      enabledModelIds,
    ),
    models,
    testRevision: typeof candidate.testRevision === "number" && Number.isSafeInteger(candidate.testRevision)
      && candidate.testRevision >= 0 ? candidate.testRevision : 0,
    ...(modelTests.length > 0 ? { modelTests } : {}),
    ...(connectionTest && modelTests.some((record) => record.modelId === connectionTest.modelId) ? { connectionTest } : {}),
  }
}

function sameConfiguration(
  left: AiSettingsConfiguration,
  right: AiSettingsConfiguration,
): boolean {
  return left.id === right.id
}

function mergeConfigurationModels(
  existing: AiSettingsConfiguration,
  incoming: AiSettingsConfiguration,
): AiSettingsConfiguration {
  const models = sanitizeAiConnectionModels(incoming.modelId, [
    ...existing.modelIds,
    ...incoming.modelIds,
  ], [
    ...existing.models,
    ...incoming.models,
  ], incoming.providerId)

  return {
    ...existing,
    ...incoming,
    apiFormat: incoming.apiFormat ?? existing.apiFormat,
    baseURL: incoming.baseURL ?? existing.baseURL,
    credentialRef: existing.credentialRef,
    modelIds: sanitizeAiConfigurationModelIds(incoming.modelId, [
      ...getEnabledAiConnectionModelIds(models),
    ]),
    models,
  }
}

function getAiSharedRequestConfiguration(configuration: AiSettingsConfiguration): string {
  return JSON.stringify([
    configuration.providerId,
    configuration.servicePresetId,
    configuration.baseURL,
    configuration.apiFormat,
    configuration.authPolicy,
    configuration.credentialRef,
  ])
}

function getAiModelRequestConfiguration(model: AiConnectionModel): string {
  return JSON.stringify([model.apiFormat, model.upstreamModelId, model.modelAlias, model.thinkingIntensity ?? "auto"])
}

function preserveAiModelTests(
  existing: AiSettingsConfiguration,
  incoming: AiSettingsConfiguration,
  invalidateTests: boolean,
): void {
  delete incoming.connectionTest
  delete incoming.modelTests
  if (invalidateTests || getAiSharedRequestConfiguration(existing) !== getAiSharedRequestConfiguration(incoming)) return
  const records = sanitizeModelTests(existing.modelTests, existing.connectionTest, incoming.models)
    .filter((record) => {
      const previousModel = existing.models.find((model) => model.id === record.modelId)
      const model = incoming.models.find((model) => model.id === record.modelId)
      return previousModel && model && getAiModelRequestConfiguration(previousModel) === getAiModelRequestConfiguration(model)
    })
  if (records.length > 0) incoming.modelTests = records
  const latest = records.find((record) => record.modelId === existing.connectionTest?.modelId)
  if (latest) incoming.connectionTest = { ...latest }
}

function dedupeConfigurations(configurations: AiSettingsConfiguration[]): AiSettingsConfiguration[] {
  const nextConfigurations: AiSettingsConfiguration[] = []

  configurations.forEach((configuration) => {
    const existingIndex = nextConfigurations.findIndex((candidate) => sameConfiguration(candidate, configuration))

    if (existingIndex >= 0) {
      nextConfigurations[existingIndex] = mergeConfigurationModels(
        nextConfigurations[existingIndex],
        configuration,
      )
    } else {
      nextConfigurations.push(configuration)
    }
  })

  return nextConfigurations
}

function sanitizeAiTitleTaskModelConfig(
  value: unknown,
  configurations: readonly AiSettingsConfiguration[],
): AiTitleTaskModelConfig | null {
  const candidate = readRecord(value)
  const configurationId = readOptionalTrimmedString(candidate.configurationId ?? candidate.titleTaskConfigurationId)
  const modelId = readOptionalTrimmedString(candidate.modelId ?? candidate.titleTaskModelId)

  if (!configurationId || !modelId) {
    return null
  }

  const configuration = configurations.find((item) => item.id === configurationId)
  if (!configuration) {
    return null
  }

  if (!configuration.models.some((model) => model.id === modelId && model.enabled)) {
    return null
  }

  return { configurationId, modelId }
}

function matchesLegacyModelConfigurationId(
  requestedId: string,
  raw: Record<string, unknown>,
  configuration: AiSettingsConfiguration,
): boolean {
  // Before connections grouped multiple models, IDs were provider__model__[format:]__baseURL.
  // Some persisted entries omitted `id`, so recover that exact identity instead of selecting
  // the first available connection. Raw values also cover renamed providers and normalized URLs.
  const providers = new Set([readOptionalTrimmedString(raw.providerId), configuration.providerId])
  const baseURLs = new Set([readOptionalTrimmedString(raw.baseURL) ?? "", configuration.baseURL ?? ""])
  const formats = new Set([undefined, readOptionalTrimmedString(raw.apiFormat), configuration.apiFormat])
  for (const providerId of providers) {
    if (!providerId) continue
    for (const baseURL of baseURLs) {
      for (const format of formats) {
        const parts = [providerId, configuration.modelId, ...(format ? [`format:${format}`] : []), baseURL]
        if (parts.map(encodeURIComponent).join("__") === requestedId) return true
      }
    }
  }
  return false
}

function sanitizeAiSettingsState(value: unknown): AiSettingsState {
  const candidate = readRecord(value)
  const rawConfigurations = Array.isArray(candidate.configurations) ? candidate.configurations : null

  if (rawConfigurations) {
    const entries = rawConfigurations.map((rawConfiguration) => ({
      raw: readRecord(rawConfiguration),
      configuration: sanitizeAiSettingsConfiguration(rawConfiguration),
    }))
    let configurations = dedupeConfigurations(entries.map((entry) => entry.configuration))
    const requestedActiveId = typeof candidate.activeConfigurationId === "string" ? candidate.activeConfigurationId : null
    const legacyIdMatches = requestedActiveId ? entries.filter((entry) => (
      matchesLegacyModelConfigurationId(requestedActiveId, entry.raw, entry.configuration)
    )) : []
    const legacyActive = requestedActiveId
      ? entries.find((entry) => entry.raw.id === requestedActiveId || entry.configuration.id === requestedActiveId)
        ?? (legacyIdMatches.length === 1 ? legacyIdMatches[0] : undefined)
      : undefined
    // Preserve the selected model when old per-model entries are grouped into a connection.
    if (legacyActive && !("lastUsedModel" in candidate)) {
      configurations = configurations.map((configuration) => configuration.id === legacyActive.configuration.id
        ? { ...configuration, modelId: legacyActive.configuration.modelId,
          modelIds: sanitizeAiConfigurationModelIds(legacyActive.configuration.modelId, configuration.modelIds) }
        : configuration)
    }
    const migrateSelection = (value: unknown): AiModelSelection | null => {
      const selection = readRecord(value)
      const entry = entries.find((item) => item.raw.id === selection.configurationId
        || item.configuration.id === selection.configurationId)
      return sanitizeAiTitleTaskModelConfig(entry
        ? { ...selection, configurationId: entry.configuration.id }
        : value, configurations)
    }
    const hasModelPoolOrder = Array.isArray(candidate.modelPoolOrder)
    const migratedDefault = migrateSelection(candidate.defaultChatModel)
    const migratedRecent = migrateSelection(candidate.lastUsedModel)
    const preferredLegacySelection = [migratedDefault, migratedRecent].find((selection) => {
      if (!selection) return false
      const configuration = configurations.find((item) => item.id === selection.configurationId)
      return configuration?.models.some((model) => model.id === selection.modelId && model.enabled) ?? false
    }) ?? null
    const modelPoolOrder = sanitizeAiModelPoolOrder(
      hasModelPoolOrder ? candidate.modelPoolOrder : undefined,
      configurations,
      preferredLegacySelection,
    )
    return {
      configurations,
      modelPoolOrder,
      lastUsedModel: "lastUsedModel" in candidate
        ? migrateSelection(candidate.lastUsedModel)
        : legacyActive
          ? sanitizeAiTitleTaskModelConfig({
            configurationId: legacyActive.configuration.id,
            modelId: legacyActive.configuration.modelId,
          }, configurations)
          : null,
      defaultChatModel: migrateSelection(candidate.defaultChatModel),
      modelSelectionInitialized: typeof candidate.modelSelectionInitialized === "boolean"
        ? candidate.modelSelectionInitialized
        : "lastUsedModel" in candidate || "activeConfigurationId" in candidate,
      titleTaskModel: migrateSelection(candidate.titleTaskModel),
      imageUnderstandingModel: sanitizeAiImageUnderstandingModel(migrateSelection(candidate.imageUnderstandingModel), configurations),
    }
  }

  if ("providerId" in candidate || "modelId" in candidate || "baseURL" in candidate) {
    const configuration = sanitizeAiSettingsConfiguration(candidate)
    return {
      configurations: [configuration],
      modelPoolOrder: sanitizeAiModelPoolOrder(undefined, [configuration], null),
      lastUsedModel: sanitizeAiTitleTaskModelConfig({ configurationId: configuration.id, modelId: configuration.modelId }, [configuration]),
      defaultChatModel: null,
      modelSelectionInitialized: true,
      titleTaskModel: sanitizeAiTitleTaskModelConfig(candidate.titleTaskModel, [configuration]),
      imageUnderstandingModel: sanitizeAiImageUnderstandingModel(candidate.imageUnderstandingModel, [configuration]),
    }
  }

  return {
    configurations: [],
    modelPoolOrder: [],
    lastUsedModel: null,
    defaultChatModel: null,
    modelSelectionInitialized: false,
    titleTaskModel: null,
    imageUnderstandingModel: null,
  }
}

function sanitizeAiModelPoolOrder(
  value: unknown,
  configurations: readonly AiSettingsConfiguration[],
  preferred: AiModelSelection | null,
): AiModelSelection[] {
  const members = configurations.flatMap((configuration) => configuration.models
    .filter((model) => model.added ?? model.enabled)
    .map((model) => ({ configurationId: configuration.id, modelId: model.id })))
  const memberKeys = new Set(members.map((selection) => `${selection.configurationId}\u0000${selection.modelId}`))
  const ordered: AiModelSelection[] = []
  const seen = new Set<string>()
  const append = (selection: AiModelSelection): void => {
    const key = `${selection.configurationId}\u0000${selection.modelId}`
    if (!memberKeys.has(key) || seen.has(key)) return
    seen.add(key)
    ordered.push(selection)
  }

  if (Array.isArray(value)) {
    for (const raw of value) {
      const record = readRecord(raw)
      const configurationId = readOptionalTrimmedString(record.configurationId)
      const modelId = readOptionalTrimmedString(record.modelId)
      if (configurationId && modelId) append({ configurationId, modelId })
    }
  } else if (preferred) {
    const configuration = configurations.find((item) => item.id === preferred.configurationId)
    if (configuration?.models.some((model) => model.id === preferred.modelId && model.enabled)) append(preferred)
  }

  members.forEach(append)
  return ordered
}

function snapshotFromState(state: AiSettingsState): AiSettingsSnapshot {
  const activeConfiguration = state.configurations.find(
    (configuration) => configuration.id === state.lastUsedModel?.configurationId,
  )

  if (!activeConfiguration) {
    return { ...DEFAULT_AI_SETTINGS }
  }

  const snapshot: AiSettingsSnapshot = {
    providerId: activeConfiguration.providerId,
    modelId: state.lastUsedModel?.modelId ?? activeConfiguration.modelId,
    credentialRef: activeConfiguration.credentialRef,
  }

  if (activeConfiguration.servicePresetId) {
    snapshot.servicePresetId = activeConfiguration.servicePresetId
  }

  if (activeConfiguration.apiFormat) {
    snapshot.apiFormat = activeConfiguration.apiFormat
  }

  if (activeConfiguration.baseURL) {
    snapshot.baseURL = activeConfiguration.baseURL
  }

  if (activeConfiguration.authPolicy) {
    snapshot.authPolicy = activeConfiguration.authPolicy
  }

  if (activeConfiguration.modelDiscovery) {
    snapshot.modelDiscovery = { ...activeConfiguration.modelDiscovery }
  }

  if (activeConfiguration.discovery) {
    snapshot.discovery = { ...activeConfiguration.discovery }
  }

  return snapshot
}

function cloneConfiguration(configuration: AiSettingsConfiguration): AiSettingsConfiguration {
  return {
    ...configuration,
    modelIds: [...configuration.modelIds],
    models: configuration.models.map((model) => ({
      ...model,
      ...(model.reasoningProfile ? { reasoningProfile: structuredClone(model.reasoningProfile) } : {}),
    })),
    ...(configuration.connectionTest ? { connectionTest: { ...configuration.connectionTest } } : {}),
    ...(configuration.modelTests ? { modelTests: configuration.modelTests.map((record) => ({ ...record })) } : {}),
  }
}

function cloneTitleTaskModelConfig(config: AiTitleTaskModelConfig | null): AiTitleTaskModelConfig | null {
  return config ? { ...config } : null
}

function sanitizeAiSettingsStateReferences(state: AiSettingsState): AiSettingsState {
  return {
    ...state,
    modelPoolOrder: sanitizeAiModelPoolOrder(state.modelPoolOrder, state.configurations, null),
    titleTaskModel: sanitizeAiTitleTaskModelConfig(state.titleTaskModel, state.configurations),
    lastUsedModel: sanitizeAiTitleTaskModelConfig(state.lastUsedModel, state.configurations),
    defaultChatModel: sanitizeAiTitleTaskModelConfig(state.defaultChatModel, state.configurations),
    imageUnderstandingModel: sanitizeAiImageUnderstandingModel(state.imageUnderstandingModel, state.configurations),
  }
}

/** ZP-2026-0159 C：图像理解用途只接受启用且显式支持视觉的模型。 */
function sanitizeAiImageUnderstandingModel(
  value: unknown,
  configurations: readonly AiSettingsConfiguration[],
): AiModelSelection | null {
  const selection = sanitizeAiTitleTaskModelConfig(value, configurations)
  if (!selection) return null
  const configuration = configurations.find((item) => item.id === selection.configurationId)
  const model = configuration?.models.find((item) => item.id === selection.modelId && item.enabled)
  return model?.supportsVision === true ? selection : null
}

function createAiSettingsStoreApi(
  readState: () => AiSettingsState,
  writeState: (state: AiSettingsState) => void,
): AiSettingsStore {
  const listeners = new Set<() => void>()
  const commitState = (state: AiSettingsState): void => {
    writeState(sanitizeAiSettingsStateReferences(state))
    listeners.forEach((listener) => listener())
  }

  const saveConfiguration = (nextSnapshot: unknown, options?: { invalidateTests?: boolean }): AiSettingsConfiguration => {
    const state = readState()
    const candidate = readRecord(nextSnapshot)
    const existingById = state.configurations.find((configuration) => configuration.id === candidate.id)
    const configuration = sanitizeAiSettingsConfiguration(existingById
      ? { ...candidate, id: existingById.id, credentialRef: existingById.credentialRef,
        models: Array.isArray(candidate.models) ? candidate.models : existingById.models }
      : nextSnapshot)
    const existing = existingById ?? state.configurations.find((item) => item.id === configuration.id)
    const savedConfiguration = existing && !Array.isArray(candidate.models)
      ? mergeConfigurationModels(existing, configuration)
      : configuration
    // Every save rejects late probes; harmless labels retain their historical result.
    savedConfiguration.testRevision = (existing?.testRevision ?? 0) + 1
    if (existing) preserveAiModelTests(existing, savedConfiguration, options?.invalidateTests === true)
    const configurations = existing
      ? state.configurations.map((item) => item.id === existing.id ? savedConfiguration : item)
      : [...state.configurations, savedConfiguration]
    const enabledModels = configurations.flatMap((item) => item.models.filter((model) => model.enabled)
      .map((model) => ({ configurationId: item.id, modelId: model.id })))
    const firstSelection = !state.modelSelectionInitialized && enabledModels.length === 1
      ? enabledModels[0]
      : null
    commitState({
      ...state,
      configurations,
      lastUsedModel: firstSelection ?? state.lastUsedModel,
      modelSelectionInitialized: state.modelSelectionInitialized
        || savedConfiguration.models.some((model) => model.added)
        || (existing?.models.some((model) => model.added) ?? false),
    })
    return cloneConfiguration(savedConfiguration)
  }

  return {
    async replaceState(nextState, expectedState) {
      if (expectedState !== undefined && JSON.stringify(readState()) !== JSON.stringify(sanitizeAiSettingsState(expectedState))) {
        throw new Error("AI settings changed during backup import")
      }
      commitState(sanitizeAiSettingsState(nextState))
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getSnapshot() {
      return snapshotFromState(readState())
    },
    setSnapshot(nextSnapshot) {
      saveConfiguration(nextSnapshot)
    },
    getConfigurations() {
      return readState().configurations.map(cloneConfiguration)
    },
    refreshCatalogReasoningProfiles(expected, updates) {
      const state = readState()
      const current = state.configurations.find((configuration) => configuration.id === expected.id)
      if (!current || JSON.stringify(current) !== JSON.stringify(expected)) return false

      let changed = false
      const models = current.models.map((model) => {
        if (!updates.has(model.id) || !(model.added ?? model.enabled) || model.reasoningProfile?.source === "manual") return model
        const candidate = updates.get(model.id)
        const profile = sanitizeAiModelReasoningProfile(candidate, current.providerId)
        if (candidate && (profile?.source !== "catalog" || profile.modelId !== (model.upstreamModelId ?? model.id))) return model
        if (JSON.stringify(model.reasoningProfile) === JSON.stringify(profile)) return model
        changed = true
        if (profile) return { ...model, reasoningProfile: profile }
        const withoutProfile = { ...model }
        delete withoutProfile.reasoningProfile
        return withoutProfile
      })
      if (!changed) return false
      commitState({
        ...state,
        configurations: state.configurations.map((configuration) => configuration === current ? { ...current, models } : configuration),
      })
      return true
    },
    getLastUsedModel() {
      return cloneTitleTaskModelConfig(readState().lastUsedModel)
    },
    setLastUsedModel(selection) {
      const state = readState()
      commitState({
        ...state,
        lastUsedModel: sanitizeAiTitleTaskModelConfig(selection, state.configurations),
        modelSelectionInitialized: true,
      })
    },
    getDefaultChatModel() {
      return cloneTitleTaskModelConfig(readState().defaultChatModel)
    },
    setDefaultChatModel(selection) {
      const state = readState()
      commitState({
        ...state,
        defaultChatModel: sanitizeAiTitleTaskModelConfig(selection, state.configurations),
        modelSelectionInitialized: state.modelSelectionInitialized || selection !== null,
      })
    },
    getModelPoolOrder() {
      return readState().modelPoolOrder.map((selection) => ({ ...selection }))
    },
    setModelPoolOrder(order) {
      const state = readState()
      commitState({
        ...state,
        modelPoolOrder: sanitizeAiModelPoolOrder(order, state.configurations, null),
      })
    },
    hasExplicitModelSelection() {
      return readState().modelSelectionInitialized
    },
    recordConnectionTest(configurationId, result, expectedRevision) {
      const state = readState()
      const configuration = state.configurations.find((item) => item.id === configurationId)
      const connectionTest = sanitizeConnectionTest(result)
      if (!configuration || configuration.testRevision !== expectedRevision || !connectionTest
        || !configuration.models.some((model) => model.id === connectionTest.modelId && model.enabled)) return false
      commitState({
        ...state,
        configurations: state.configurations.map((item) => item.id === configurationId
          ? { ...item, connectionTest,
            modelTests: [...(item.modelTests ?? []).filter((record) => record.modelId !== connectionTest.modelId), connectionTest] }
          : item),
      })
      return true
    },
    getActiveConfigurationId() {
      return readState().lastUsedModel?.configurationId ?? null
    },
    getTitleTaskModel() {
      const state = readState()

      return cloneTitleTaskModelConfig(
        sanitizeAiTitleTaskModelConfig(state.titleTaskModel, state.configurations),
      )
    },
    setTitleTaskModel(config) {
      const state = readState()

      commitState({
        ...state,
        titleTaskModel: sanitizeAiTitleTaskModelConfig(config, state.configurations),
      })
    },
    getImageUnderstandingModel() {
      return cloneTitleTaskModelConfig(readState().imageUnderstandingModel)
    },
    setImageUnderstandingModel(selection) {
      const state = readState()

      commitState({
        ...state,
        imageUnderstandingModel: sanitizeAiImageUnderstandingModel(selection, state.configurations),
      })
    },
    saveConfiguration,
    activateConfiguration(configurationId) {
      const state = readState()

      const configuration = state.configurations.find((item) => item.id === configurationId)
      if (!configuration) return
      commitState({
        ...state,
        lastUsedModel: sanitizeAiTitleTaskModelConfig({ configurationId, modelId: configuration.modelId }, state.configurations),
        modelSelectionInitialized: true,
      })
    },
    deactivateConfiguration(configurationId) {
      const state = readState()

      if (state.lastUsedModel?.configurationId !== configurationId) {
        return
      }

      commitState({
        ...state,
        lastUsedModel: null,
        modelSelectionInitialized: true,
      })
    },
    deleteConfiguration(configurationId) {
      const state = readState()
      const configurations = state.configurations.filter((configuration) => configuration.id !== configurationId)
      commitState({ ...state, configurations, modelSelectionInitialized: state.modelSelectionInitialized
        || state.configurations.some((configuration) => configuration.id === configurationId && configuration.models.some((model) => model.added)) })
    },
  }
}

export function createMemoryAiSettingsStore(seed?: unknown): AiSettingsStore {
  let state = sanitizeAiSettingsState(seed)

  return createAiSettingsStoreApi(
    () => state,
    (nextState) => {
      state = sanitizeAiSettingsState(nextState)
    },
  )
}

export function createStorageAiSettingsStore(storage: AiSettingsStorage): AiSettingsStore {
  const readState = (): AiSettingsState => {
    const stored = storage.getItem(AI_SETTINGS_KEY)

    if (!stored) {
      return sanitizeAiSettingsState(undefined)
    }

    try {
      return sanitizeAiSettingsState(JSON.parse(stored))
    } catch {
      return sanitizeAiSettingsState(undefined)
    }
  }

  return createAiSettingsStoreApi(
    readState,
    (nextState) => {
      storage.setItem(AI_SETTINGS_KEY, JSON.stringify(sanitizeAiSettingsState(nextState)))
    },
  )
}
