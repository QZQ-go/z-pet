import {
  AI_TEXT_STREAM_PROVIDER_IDS,
  type AiTextStreamProviderId,
  getAiProvider,
} from "./ai-provider-registry"
import type { AiApiFormat } from "./ai-model-routing"

export const AI_SETTINGS_KEY = "z-pet.ai-settings.v1"

export type AiSettingsSnapshot = {
  providerId: AiTextStreamProviderId
  serviceName?: string
  modelId: string
  apiFormat?: AiApiFormat
  baseURL?: string
}

export type AiSettingsConfiguration = AiSettingsSnapshot & {
  id: string
}

export type AiSettingsStore = {
  getSnapshot: () => AiSettingsSnapshot
  setSnapshot: (snapshot: unknown) => void
  getConfigurations: () => AiSettingsConfiguration[]
  getActiveConfigurationId: () => string | null
  saveConfiguration: (snapshot: unknown) => AiSettingsConfiguration
  activateConfiguration: (configurationId: string) => void
  deactivateConfiguration: (configurationId: string) => void
  deleteConfiguration: (configurationId: string) => void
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
}

function isAiProviderId(value: unknown): value is AiTextStreamProviderId {
  return typeof value === "string" && AI_TEXT_STREAM_PROVIDER_IDS.includes(value as AiTextStreamProviderId)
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

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function sanitizeAiSettingsSnapshot(value: unknown): AiSettingsSnapshot {
  const candidate = readRecord(value)
  const providerId = isAiProviderId(candidate.providerId) ? candidate.providerId : DEFAULT_AI_SETTINGS.providerId
  const rawModelId = typeof candidate.modelId === "string" ? candidate.modelId.trim() : ""
  const provider = getAiProvider(providerId)
  const modelId = rawModelId || provider.defaultModelId
  const rawBaseURL = typeof candidate.baseURL === "string" ? candidate.baseURL.trim() : ""
  const snapshot: AiSettingsSnapshot = {
    providerId,
    modelId,
  }
  const apiFormat = sanitizeAiApiFormat(providerId, candidate.apiFormat)

  if (apiFormat) {
    snapshot.apiFormat = apiFormat
  }

  if (typeof candidate.serviceName === "string") {
    const serviceName = candidate.serviceName.trim()

    if (serviceName) {
      snapshot.serviceName = serviceName
    }
  }

  if (provider.requiresBaseUrl && (rawBaseURL || provider.defaultBaseURL)) {
    snapshot.baseURL = rawBaseURL || provider.defaultBaseURL
  }

  return snapshot
}

function sanitizeAiSettingsConfigurationServiceName(
  providerId: AiTextStreamProviderId,
  value: unknown,
): string {
  if (typeof value === "string") {
    const serviceName = value.trim()

    if (serviceName) {
      return serviceName
    }
  }

  return getDefaultAiServiceName(providerId)
}

function createAiSettingsConfigurationId(snapshot: AiSettingsSnapshot): string {
  const parts = [snapshot.providerId, snapshot.modelId]

  if (snapshot.apiFormat) {
    parts.push(`format:${snapshot.apiFormat}`)
  }

  parts.push(snapshot.baseURL ?? "")

  return parts
    .map((part) => encodeURIComponent(part))
    .join("__")
}

function sanitizeAiSettingsConfiguration(value: unknown): AiSettingsConfiguration {
  const snapshot = sanitizeAiSettingsSnapshot(value)

  return {
    id: createAiSettingsConfigurationId(snapshot),
    ...snapshot,
    serviceName: sanitizeAiSettingsConfigurationServiceName(
      snapshot.providerId,
      readRecord(value).serviceName,
    ),
  }
}

function sameConfiguration(
  left: AiSettingsConfiguration,
  right: AiSettingsConfiguration,
): boolean {
  return left.id === right.id
}

function dedupeConfigurations(configurations: AiSettingsConfiguration[]): AiSettingsConfiguration[] {
  const nextConfigurations: AiSettingsConfiguration[] = []

  configurations.forEach((configuration) => {
    const existingIndex = nextConfigurations.findIndex((candidate) => sameConfiguration(candidate, configuration))

    if (existingIndex >= 0) {
      nextConfigurations[existingIndex] = configuration
    } else {
      nextConfigurations.push(configuration)
    }
  })

  return nextConfigurations
}

function sanitizeAiSettingsState(value: unknown): AiSettingsState {
  const candidate = readRecord(value)
  const rawConfigurations = Array.isArray(candidate.configurations) ? candidate.configurations : null

  if (rawConfigurations) {
    const configurations = dedupeConfigurations(rawConfigurations.map(sanitizeAiSettingsConfiguration))
    const hasActiveConfigurationId = "activeConfigurationId" in candidate
    const requestedActiveConfigurationId = typeof candidate.activeConfigurationId === "string"
      ? candidate.activeConfigurationId
      : null
    const activeConfigurationId = requestedActiveConfigurationId === null
      ? (hasActiveConfigurationId ? null : configurations[0]?.id ?? null)
      : configurations.some((configuration) => configuration.id === requestedActiveConfigurationId)
        ? requestedActiveConfigurationId
        : configurations[0]?.id ?? null

    return {
      activeConfigurationId,
      configurations,
    }
  }

  if ("providerId" in candidate || "modelId" in candidate || "baseURL" in candidate) {
    const configuration = sanitizeAiSettingsConfiguration(candidate)

    return {
      activeConfigurationId: configuration.id,
      configurations: [configuration],
    }
  }

  return {
    activeConfigurationId: null,
    configurations: [],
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
  }

  if (activeConfiguration.apiFormat) {
    snapshot.apiFormat = activeConfiguration.apiFormat
  }

  if (activeConfiguration.baseURL) {
    snapshot.baseURL = activeConfiguration.baseURL
  }

  return snapshot
}

function cloneConfiguration(configuration: AiSettingsConfiguration): AiSettingsConfiguration {
  return { ...configuration }
}

function createAiSettingsStoreApi(
  readState: () => AiSettingsState,
  writeState: (state: AiSettingsState) => void,
): AiSettingsStore {
  const saveConfiguration = (nextSnapshot: unknown): AiSettingsConfiguration => {
    const configuration = sanitizeAiSettingsConfiguration(nextSnapshot)
    const state = readState()
    const configurations = dedupeConfigurations([...state.configurations, configuration])
    const nextState = {
      activeConfigurationId: configuration.id,
      configurations,
    }

    writeState(nextState)

    return cloneConfiguration(configuration)
  }

  return {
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
    saveConfiguration,
    activateConfiguration(configurationId) {
      const state = readState()

      if (!state.configurations.some((configuration) => configuration.id === configurationId)) {
        return
      }

      writeState({
        ...state,
        activeConfigurationId: configurationId,
      })
    },
    deactivateConfiguration(configurationId) {
      const state = readState()

      if (state.activeConfigurationId !== configurationId) {
        return
      }

      writeState({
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

      writeState({
        activeConfigurationId,
        configurations,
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
