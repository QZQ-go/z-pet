import {
  AI_TEXT_STREAM_PROVIDER_IDS,
  type AiTextStreamProviderId,
  getAiProvider,
} from "./ai-provider-registry"

export const AI_SETTINGS_KEY = "z-pet.ai-settings.v1"

export type AiSettingsSnapshot = {
  providerId: AiTextStreamProviderId
  modelId: string
  baseURL?: string
}

export type AiSettingsStore = {
  getSnapshot: () => AiSettingsSnapshot
  setSnapshot: (snapshot: unknown) => void
}

export type AiSettingsStorage = Pick<Storage, "getItem" | "setItem">

export function createDefaultAiSettingsSnapshot(): AiSettingsSnapshot {
  const provider = getAiProvider("openai-compatible")

  return {
    providerId: provider.id,
    modelId: provider.defaultModelId,
    baseURL: provider.defaultBaseURL,
  }
}

const DEFAULT_AI_SETTINGS = createDefaultAiSettingsSnapshot()

function isAiProviderId(value: unknown): value is AiTextStreamProviderId {
  return typeof value === "string" && AI_TEXT_STREAM_PROVIDER_IDS.includes(value as AiTextStreamProviderId)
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

  if (providerId === "openai-compatible") {
    snapshot.baseURL = rawBaseURL || provider.defaultBaseURL
  }

  return snapshot
}

export function createMemoryAiSettingsStore(seed: unknown = DEFAULT_AI_SETTINGS): AiSettingsStore {
  let snapshot = sanitizeAiSettingsSnapshot(seed)

  return {
    getSnapshot() {
      return { ...snapshot }
    },
    setSnapshot(nextSnapshot) {
      snapshot = sanitizeAiSettingsSnapshot(nextSnapshot)
    },
  }
}

export function createStorageAiSettingsStore(storage: AiSettingsStorage): AiSettingsStore {
  return {
    getSnapshot() {
      const stored = storage.getItem(AI_SETTINGS_KEY)

      if (!stored) {
        return { ...DEFAULT_AI_SETTINGS }
      }

      try {
        return sanitizeAiSettingsSnapshot(JSON.parse(stored))
      } catch {
        return { ...DEFAULT_AI_SETTINGS }
      }
    },
    setSnapshot(nextSnapshot) {
      storage.setItem(AI_SETTINGS_KEY, JSON.stringify(sanitizeAiSettingsSnapshot(nextSnapshot)))
    },
  }
}
