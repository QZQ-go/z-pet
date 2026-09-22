import { AI_TEXT_STREAM_PROVIDER_IDS, type AiTextStreamProviderId } from "./ai-provider-registry"

export type AiConnectionCredentialRef = `ai-connection:${string}`
export type AiProviderEnvCredentialRef = `provider-env:${AiTextStreamProviderId}`
export type HatchProviderCredentialRef = "hatch-provider:email" | "hatch-provider:password"
export type AiCredentialRef = AiTextStreamProviderId | AiConnectionCredentialRef | AiProviderEnvCredentialRef | HatchProviderCredentialRef
export type AiCredentialStoreRef = AiTextStreamProviderId | AiConnectionCredentialRef | HatchProviderCredentialRef

export type AiCredentialStoreStatus = {
  providerId?: AiTextStreamProviderId
  credentialRef?: AiCredentialRef
  status: "configured" | "missing"
}

export type AiCredentialStore = {
  refresh?: () => Promise<void>
  getCredential: (credentialRef: AiCredentialRef, legacyProviderId?: AiTextStreamProviderId) => string | undefined
  setCredential: (credentialRef: AiCredentialStoreRef, key: string) => void | Promise<void>
  deleteCredential: (credentialRef: AiCredentialStoreRef) => void | Promise<void>
  getCredentialStatus: (credentialRef: AiCredentialRef, legacyProviderId?: AiTextStreamProviderId) => AiCredentialStoreStatus
  getSnapshot: () => AiMemoryCredentialStoreSeed
}

export type AiMemoryCredentialStoreSeed = Record<string, string | undefined>

export type AiCredentialPersistenceDriver = {
  load: () => Promise<AiMemoryCredentialStoreSeed | undefined>
  save: (snapshot: AiMemoryCredentialStoreSeed) => Promise<void>
}

function normalizeCredential(value: string | undefined): string | undefined {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

export function createAiConnectionCredentialRef(connectionId: string): AiConnectionCredentialRef {
  return `ai-connection:${connectionId.trim()}`
}

/** Imported endpoints must never borrow another local subscription implicitly. */
export function isBackupAiCredentialRef(value: unknown): boolean {
  return typeof value === "string" && value.startsWith("ai-connection:backup-")
}

export function isAiProviderCredentialRef(value: unknown): value is AiTextStreamProviderId {
  return typeof value === "string" && AI_TEXT_STREAM_PROVIDER_IDS.includes(value as AiTextStreamProviderId)
}

export function isAiConnectionCredentialRef(value: unknown): value is AiConnectionCredentialRef {
  if (typeof value !== "string" || !value.startsWith("ai-connection:")) {
    return false
  }

  const id = value.slice("ai-connection:".length).trim()
  return id.length > 0 && id.length <= 512 && !/[\u0000-\u001f\u007f]/.test(id)
}

export function isHatchProviderCredentialRef(value: unknown): value is HatchProviderCredentialRef {
  return value === "hatch-provider:email" || value === "hatch-provider:password"
}

export function isAiCredentialStoreRef(value: unknown): value is AiCredentialStoreRef {
  return isAiProviderCredentialRef(value) || isAiConnectionCredentialRef(value) || isHatchProviderCredentialRef(value)
}

export function isAiCredentialRef(value: unknown): value is AiCredentialRef {
  if (isAiCredentialStoreRef(value)) {
    return true
  }

  if (typeof value !== "string" || !value.startsWith("provider-env:")) {
    return false
  }

  return isAiProviderCredentialRef(value.slice("provider-env:".length))
}

function normalizeCredentialRef(value: AiCredentialRef): AiCredentialStoreRef | undefined {
  return isAiCredentialStoreRef(value) ? value : undefined
}

export function createMemoryAiCredentialStore(seed: AiMemoryCredentialStoreSeed = {}): AiCredentialStore {
  const credentials = new Map<AiCredentialStoreRef, string>()

  for (const [credentialRef, key] of Object.entries(seed)) {
    if (!isAiCredentialStoreRef(credentialRef)) {
      continue
    }

    const normalized = normalizeCredential(key)

    if (normalized) {
      credentials.set(credentialRef, normalized)
    }
  }

  return {
    getCredential(credentialRef, legacyProviderId) {
      const storageRef = normalizeCredentialRef(credentialRef)
      const storedCredential = storageRef ? credentials.get(storageRef) : undefined

      if (storedCredential || !legacyProviderId || storageRef === legacyProviderId || isBackupAiCredentialRef(storageRef)) {
        return storedCredential
      }

      return credentials.get(legacyProviderId)
    },
    setCredential(credentialRef, key) {
      const normalized = normalizeCredential(key)

      if (!normalized) {
        credentials.delete(credentialRef)
        return
      }

      credentials.set(credentialRef, normalized)
    },
    deleteCredential(credentialRef) {
      credentials.delete(credentialRef)
    },
    getCredentialStatus(credentialRef, legacyProviderId) {
      const storageRef = normalizeCredentialRef(credentialRef)
      const isConfigured = storageRef ? credentials.has(storageRef) : false
      const hasLegacyCredential = Boolean(
        legacyProviderId && storageRef !== legacyProviderId && !isBackupAiCredentialRef(storageRef) && credentials.has(legacyProviderId),
      )

      if (isAiProviderCredentialRef(credentialRef)) {
        return {
          providerId: credentialRef,
          status: isConfigured ? "configured" : "missing",
        }
      }

      return {
        credentialRef,
        ...(legacyProviderId ? { providerId: legacyProviderId } : {}),
        status: isConfigured || hasLegacyCredential ? "configured" : "missing",
      }
    },
    getSnapshot() {
      return Object.fromEntries(credentials.entries())
    },
  }
}

function createSnapshot(store: AiCredentialStore): AiMemoryCredentialStoreSeed {
  return store.getSnapshot()
}

export async function createPersistentAiCredentialStore(
  driver: AiCredentialPersistenceDriver,
): Promise<AiCredentialStore> {
  let store = createMemoryAiCredentialStore(await driver.load())
  let pending = Promise.resolve()
  const enqueue = (action: () => Promise<void>): Promise<void> => {
    const result = pending.then(action)
    pending = result.catch(() => undefined)
    return result
  }
  const refresh = () => enqueue(async () => { store = createMemoryAiCredentialStore(await driver.load()) })
  const mutate = (update: (current: AiCredentialStore) => void) => enqueue(async () => {
    const current = createMemoryAiCredentialStore(await driver.load())
    update(current)
    await driver.save(createSnapshot(current))
    store = current
  })

  return {
    refresh,
    getCredential(credentialRef, legacyProviderId) {
      return store.getCredential(credentialRef, legacyProviderId)
    },
    async setCredential(providerId, key) {
      await mutate((current) => { current.setCredential(providerId, key) })
    },
    async deleteCredential(providerId) {
      await mutate((current) => { current.deleteCredential(providerId) })
    },
    getCredentialStatus(credentialRef, legacyProviderId) {
      return store.getCredentialStatus(credentialRef, legacyProviderId)
    },
    getSnapshot() {
      return store.getSnapshot()
    },
  }
}
