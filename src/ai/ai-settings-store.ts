import { AI_TEXT_STREAM_PROVIDER_IDS, type AiTextStreamProviderId } from "./ai-provider-registry"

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

const DEFAULT_AI_SETTINGS: AiSettingsSnapshot = {
  providerId: "openai",
  modelId: "gpt-4o-mini",
}

const DEFAULT_MODEL_BY_PROVIDER: Record<AiTextStreamProviderId, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-sonnet-4-5",
  gemini: "gemini-2.5-flash",
  openrouter: "openai/gpt-4o-mini",
  "openai-compatible": "local-model",
}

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
  const modelId = rawModelId || DEFAULT_MODEL_BY_PROVIDER[providerId]
  const rawBaseURL = typeof candidate.baseURL === "string" ? candidate.baseURL.trim() : ""
  const snapshot: AiSettingsSnapshot = {
    providerId,
    modelId,
  }

  if (providerId === "openai-compatible" && rawBaseURL) {
    snapshot.baseURL = rawBaseURL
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
