import {
  AI_TEXT_STREAM_PROVIDER_IDS,
  type AiTextStreamProviderId,
  getAiProvider,
} from "./ai-provider-registry"
import {
  getAiServicePreset,
  inferAiServicePresetId,
  isAiServicePresetId,
  normalizeAiServiceBaseURL,
  type AiServicePresetId,
} from "./ai-service-preset-catalog"
import type { AiModelDiscoveryConfig } from "./ai-model-discovery"
import type { AiApiFormat } from "./ai-model-routing"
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
  credentialRef?: AiCredentialRef
  modelDiscovery?: AiModelDiscoveryConfig
  models?: AiConnectionModel[]
}

export type AiConnectionModelSource = "recommended" | "remote" | "manual" | "legacy"

export type AiConnectionModel = {
  id: string
  displayName?: string
  enabled: boolean
  source: AiConnectionModelSource
  apiFormat?: AiApiFormat
  contextWindowTokens?: number
  maxOutputTokens?: number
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
}

export type AiTitleTaskModelConfig = {
  configurationId: string
  modelId: string
}

export type AiSettingsStore = {
  // Form defaults only; runtime consumers must use getActiveAiSettings.
  getSnapshot: () => AiSettingsSnapshot
  subscribe?: (listener: () => void) => () => void
  refresh?: () => Promise<void>
  setSnapshot: (snapshot: unknown) => void
  getConfigurations: () => AiSettingsConfiguration[]
  getActiveConfigurationId: () => string | null
  getTitleTaskModel: () => AiTitleTaskModelConfig | null
  setTitleTaskModel: (config: unknown) => void
  saveConfiguration: (snapshot: unknown) => AiSettingsConfiguration
  activateConfiguration: (configurationId: string) => void
  deactivateConfiguration: (configurationId: string) => void
  deleteConfiguration: (configurationId: string) => void
}

/** An absent active connection is a normal runtime state, never a catalog default. */
export function getActiveAiSettings(store: AiSettingsStore | undefined): AiSettingsConfiguration | undefined {
  const activeId = store?.getActiveConfigurationId()
  return activeId ? store?.getConfigurations().find((item) => item.id === activeId) : undefined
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
  activeConfigurationId: string | null
  configurations: AiSettingsConfiguration[]
  titleTaskModel: AiTitleTaskModelConfig | null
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

  if (providerId === "openai-compatible" && value === "anthropic-messages") {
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

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function isAiConnectionModelSource(value: unknown): value is AiConnectionModelSource {
  return value === "recommended" || value === "remote" || value === "manual" || value === "legacy"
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
      enabled: true,
      source: fallbackSource,
    }
  }

  const candidate = readRecord(value)
  const source = isAiConnectionModelSource(candidate.source)
    ? candidate.source
    : fallbackSource
  const model: AiConnectionModel = {
    id,
    enabled: candidate.enabled !== false,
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

  pushModel({
    id: primaryModelId,
    enabled: true,
    source: "legacy",
  })

  readAiConfigurationModelIds(modelIdsValue).forEach((modelId) => {
    pushModel({
      id: modelId,
      enabled: true,
      source: "legacy",
    })
  })

  if (Array.isArray(modelsValue)) {
    modelsValue.forEach((item) => pushModel(sanitizeAiConnectionModel(item, "legacy", providerId)))
  }

  return models.length > 0
    ? models
    : [{ id: primaryModelId, enabled: true, source: "legacy" }]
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

  const credentialRef = sanitizeAiCredentialRef(candidate.credentialRef)
  if (credentialRef) {
    snapshot.credentialRef = credentialRef
  }

  const modelDiscovery = sanitizeAiModelDiscoveryConfig(candidate.modelDiscovery)
  if (modelDiscovery) {
    snapshot.modelDiscovery = modelDiscovery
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
  const modelIds = [primaryModelId, ...readAiConfigurationModelIds(value)]
  const uniqueModelIds: string[] = []

  modelIds.forEach((modelId) => {
    if (!uniqueModelIds.includes(modelId)) {
      uniqueModelIds.push(modelId)
    }
  })

  return uniqueModelIds.length > 0 ? uniqueModelIds : [primaryModelId]
}

function getEnabledAiConnectionModelIds(models: readonly AiConnectionModel[]): string[] {
  return models
    .filter((model) => model.enabled)
    .map((model) => model.id)
}

function sanitizeAiSettingsConfiguration(value: unknown): AiSettingsConfiguration {
  const candidate = readRecord(value)
  const snapshot = sanitizeAiSettingsSnapshot(value)
  const serviceName = sanitizeAiSettingsConfigurationServiceName(
    snapshot.providerId,
    snapshot.servicePresetId,
    candidate.serviceName,
  )

  const id = createAiSettingsConfigurationId({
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

  const enabledModelIds = getEnabledAiConnectionModelIds(configuration.models)
  const modelIds = enabledModelIds.length > 0 ? enabledModelIds : configuration.modelIds
  if (!modelIds.includes(modelId)) {
    return null
  }

  return { configurationId, modelId }
}

function sanitizeAiSettingsState(value: unknown): AiSettingsState {
  const candidate = readRecord(value)
  const rawConfigurations = Array.isArray(candidate.configurations) ? candidate.configurations : null

  if (rawConfigurations) {
    const sanitizedEntries = rawConfigurations.map((rawConfiguration) => ({
      rawConfiguration: readRecord(rawConfiguration),
      configuration: sanitizeAiSettingsConfiguration(rawConfiguration),
    }))
    let configurations = dedupeConfigurations(
      sanitizedEntries.map((entry) => entry.configuration),
    )
    const hasActiveConfigurationId = "activeConfigurationId" in candidate
    const requestedActiveConfigurationId = typeof candidate.activeConfigurationId === "string"
      ? candidate.activeConfigurationId
      : null
    let activeSanitizedConfiguration = requestedActiveConfigurationId
      ? sanitizedEntries.find((entry) => entry.rawConfiguration.id === requestedActiveConfigurationId)
        ?? sanitizedEntries.find((entry) => entry.configuration.id === requestedActiveConfigurationId)
      : hasActiveConfigurationId
        ? null
        : sanitizedEntries[0] ?? null
    const activeConfigurationId = requestedActiveConfigurationId === null
      ? (hasActiveConfigurationId ? null : configurations[0]?.id ?? null)
      : activeSanitizedConfiguration
        ? activeSanitizedConfiguration.configuration.id
        : configurations.some((configuration) => configuration.id === requestedActiveConfigurationId)
        ? requestedActiveConfigurationId
        : configurations[0]?.id ?? null

    if (!activeSanitizedConfiguration && activeConfigurationId) {
      activeSanitizedConfiguration = sanitizedEntries.find((entry) => (
        entry.configuration.id === activeConfigurationId
      )) ?? null
    }

    if (activeSanitizedConfiguration) {
      configurations = configurations.map((configuration) => {
        if (configuration.id !== activeSanitizedConfiguration.configuration.id) {
          return configuration
        }

        return {
          ...configuration,
          modelId: activeSanitizedConfiguration.configuration.modelId,
          modelIds: sanitizeAiConfigurationModelIds(
            activeSanitizedConfiguration.configuration.modelId,
            configuration.modelIds,
          ),
          models: sanitizeAiConnectionModels(
            activeSanitizedConfiguration.configuration.modelId,
            configuration.modelIds,
            configuration.models,
            configuration.providerId,
          ),
        }
      })
    }

    return {
      activeConfigurationId,
      configurations,
      titleTaskModel: sanitizeAiTitleTaskModelConfig(candidate.titleTaskModel, configurations),
    }
  }

  if ("providerId" in candidate || "modelId" in candidate || "baseURL" in candidate) {
    const configuration = sanitizeAiSettingsConfiguration(candidate)

    return {
      activeConfigurationId: configuration.id,
      configurations: [configuration],
      titleTaskModel: sanitizeAiTitleTaskModelConfig(candidate.titleTaskModel, [configuration]),
    }
  }

  return {
    activeConfigurationId: null,
    configurations: [],
    titleTaskModel: null,
  }
}

function snapshotFromState(state: AiSettingsState): AiSettingsSnapshot {
  const activeConfiguration = state.configurations.find(
    (configuration) => configuration.id === state.activeConfigurationId,
  )

  if (!activeConfiguration) {
    return { ...DEFAULT_AI_SETTINGS }
  }

  const snapshot: AiSettingsSnapshot = {
    providerId: activeConfiguration.providerId,
    modelId: activeConfiguration.modelId,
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

  if (activeConfiguration.modelDiscovery) {
    snapshot.modelDiscovery = { ...activeConfiguration.modelDiscovery }
  }

  return snapshot
}

function cloneConfiguration(configuration: AiSettingsConfiguration): AiSettingsConfiguration {
  return {
    ...configuration,
    modelIds: [...configuration.modelIds],
    models: configuration.models.map((model) => ({ ...model })),
  }
}

function cloneTitleTaskModelConfig(config: AiTitleTaskModelConfig | null): AiTitleTaskModelConfig | null {
  return config ? { ...config } : null
}

function sanitizeAiSettingsStateReferences(state: AiSettingsState): AiSettingsState {
  return {
    ...state,
    titleTaskModel: sanitizeAiTitleTaskModelConfig(state.titleTaskModel, state.configurations),
  }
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

  const saveConfiguration = (nextSnapshot: unknown): AiSettingsConfiguration => {
    const configuration = sanitizeAiSettingsConfiguration(nextSnapshot)
    const state = readState()
    const configurations = dedupeConfigurations([...state.configurations, configuration])
    const savedConfiguration = configurations.find((candidate) => candidate.id === configuration.id)
      ?? configuration
    const nextState = {
      activeConfigurationId: configuration.id,
      configurations,
      titleTaskModel: state.titleTaskModel,
    }

    commitState(nextState)

    return cloneConfiguration(savedConfiguration)
  }

  return {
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
    getActiveConfigurationId() {
      return readState().activeConfigurationId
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
    saveConfiguration,
    activateConfiguration(configurationId) {
      const state = readState()

      if (!state.configurations.some((configuration) => configuration.id === configurationId)) {
        return
      }

      commitState({
        ...state,
        activeConfigurationId: configurationId,
      })
    },
    deactivateConfiguration(configurationId) {
      const state = readState()

      if (state.activeConfigurationId !== configurationId) {
        return
      }

      commitState({
        ...state,
        activeConfigurationId: null,
      })
    },
    deleteConfiguration(configurationId) {
      const state = readState()
      const configurations = state.configurations.filter((configuration) => configuration.id !== configurationId)
      const activeConfigurationId = state.activeConfigurationId === configurationId
        ? configurations[0]?.id ?? null
        : state.activeConfigurationId

      commitState({
        activeConfigurationId,
        configurations,
        titleTaskModel: state.titleTaskModel,
      })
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
