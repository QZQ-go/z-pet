import type { AiTextStreamProviderId } from "./ai-provider-registry"

export type AiCredentialStoreStatus = {
  providerId: AiTextStreamProviderId
  status: "configured" | "missing"
}

export type AiCredentialStore = {
  getCredential: (providerId: AiTextStreamProviderId) => string | undefined
  setCredential: (providerId: AiTextStreamProviderId, key: string) => void | Promise<void>
  deleteCredential: (providerId: AiTextStreamProviderId) => void | Promise<void>
  getCredentialStatus: (providerId: AiTextStreamProviderId) => AiCredentialStoreStatus
}

export type AiMemoryCredentialStoreSeed = Partial<Record<AiTextStreamProviderId, string>>

export type AiCredentialPersistenceDriver = {
  load: () => Promise<AiMemoryCredentialStoreSeed | undefined>
  save: (snapshot: AiMemoryCredentialStoreSeed) => Promise<void>
}

function normalizeCredential(value: string | undefined): string | undefined {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

export function createMemoryAiCredentialStore(seed: AiMemoryCredentialStoreSeed = {}): AiCredentialStore {
  const credentials = new Map<AiTextStreamProviderId, string>()

  for (const [providerId, key] of Object.entries(seed) as [AiTextStreamProviderId, string][]) {
    const normalized = normalizeCredential(key)

    if (normalized) {
      credentials.set(providerId, normalized)
    }
  }

  return {
    getCredential(providerId) {
      return credentials.get(providerId)
    },
    setCredential(providerId, key) {
      const normalized = normalizeCredential(key)

      if (!normalized) {
        credentials.delete(providerId)
        return
      }

      credentials.set(providerId, normalized)
    },
    deleteCredential(providerId) {
      credentials.delete(providerId)
    },
    getCredentialStatus(providerId) {
      return {
        providerId,
        status: credentials.has(providerId) ? "configured" : "missing",
      }
    },
  }
}

function createSnapshot(store: AiCredentialStore): AiMemoryCredentialStoreSeed {
  const snapshot: AiMemoryCredentialStoreSeed = {}
  const providerIds: AiTextStreamProviderId[] = [
    "openai",
    "anthropic",
    "gemini",
    "openrouter",
    "openai-compatible",
  ]

  for (const providerId of providerIds) {
    const key = store.getCredential(providerId)

    if (key) {
      snapshot[providerId] = key
    }
  }

  return snapshot
}

export async function createPersistentAiCredentialStore(
  driver: AiCredentialPersistenceDriver,
): Promise<AiCredentialStore> {
  const store = createMemoryAiCredentialStore(await driver.load())

  return {
    getCredential(providerId) {
      return store.getCredential(providerId)
    },
    async setCredential(providerId, key) {
      store.setCredential(providerId, key)
      await driver.save(createSnapshot(store))
    },
    async deleteCredential(providerId) {
      store.deleteCredential(providerId)
      await driver.save(createSnapshot(store))
    },
    getCredentialStatus(providerId) {
      return store.getCredentialStatus(providerId)
    },
  }
}
