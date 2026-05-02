import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import type { AiCredentialPersistenceDriver, AiMemoryCredentialStoreSeed } from "./ai-credential-store"
import { AI_TEXT_STREAM_PROVIDER_IDS, type AiTextStreamProviderId } from "./ai-provider-registry"

export const AI_KEYCHAIN_GET_CREDENTIAL_COMMAND = "ai_get_credential"
export const AI_KEYCHAIN_SET_CREDENTIAL_COMMAND = "ai_set_credential"
export const AI_KEYCHAIN_DELETE_CREDENTIAL_COMMAND = "ai_delete_credential"
export const AI_LOCAL_CREDENTIALS_READ_COMMAND = "ai_read_local_credentials"
export const AI_LOCAL_CREDENTIALS_WRITE_COMMAND = "ai_write_local_credentials"

export type AiTauriCredentialInvoker = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export type CreateTauriKeychainAiCredentialPersistenceInput = {
  invoke?: AiTauriCredentialInvoker
}

function sanitizeKeychainCredential(value: unknown): string | undefined {
  const normalized = typeof value === "string" ? value.trim() : ""
  return normalized || undefined
}

function sanitizeCredentialSnapshot(value: unknown): AiMemoryCredentialStoreSeed {
  if (typeof value !== "object" || value === null) {
    return {}
  }

  const snapshot: AiMemoryCredentialStoreSeed = {}
  const record = value as Partial<Record<AiTextStreamProviderId, unknown>>

  for (const providerId of AI_TEXT_STREAM_PROVIDER_IDS) {
    const credential = sanitizeKeychainCredential(record[providerId])

    if (credential) {
      snapshot[providerId] = credential
    }
  }

  return snapshot
}

export function createTauriKeychainAiCredentialPersistence(
  input: CreateTauriKeychainAiCredentialPersistenceInput = {},
): AiCredentialPersistenceDriver {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))

  return {
    async load() {
      const entries = await Promise.all(
        AI_TEXT_STREAM_PROVIDER_IDS.map(async (providerId) => {
          const credential = await invoke(AI_KEYCHAIN_GET_CREDENTIAL_COMMAND, { providerId })
          return [providerId, sanitizeKeychainCredential(credential)] as const
        }),
      )
      const seed: AiMemoryCredentialStoreSeed = {}

      for (const [providerId, credential] of entries) {
        if (credential) {
          seed[providerId] = credential
        }
      }

      return seed
    },
    async save(snapshot) {
      await Promise.all(
        AI_TEXT_STREAM_PROVIDER_IDS.map((providerId: AiTextStreamProviderId) => {
          const credential = sanitizeKeychainCredential(snapshot[providerId])

          return credential
            ? invoke(AI_KEYCHAIN_SET_CREDENTIAL_COMMAND, { providerId, credential })
            : invoke(AI_KEYCHAIN_DELETE_CREDENTIAL_COMMAND, { providerId })
        }),
      )
    },
  }
}

export function createTauriLocalFileAiCredentialPersistence(
  input: CreateTauriKeychainAiCredentialPersistenceInput = {},
): AiCredentialPersistenceDriver {
  const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))

  return {
    async load() {
      return sanitizeCredentialSnapshot(await invoke(AI_LOCAL_CREDENTIALS_READ_COMMAND))
    },
    async save(snapshot) {
      await invoke(AI_LOCAL_CREDENTIALS_WRITE_COMMAND, {
        credentials: sanitizeCredentialSnapshot(snapshot),
      })
    },
  }
}
