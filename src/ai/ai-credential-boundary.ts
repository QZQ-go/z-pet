import type { AiChatErrorKind } from "./ai-chat-events"
import { isBackupAiCredentialRef } from "./ai-credential-store"

export type AiCredentialSource = "stored" | "env"

export type AiCredentialAvailableResult = {
  status: "available"
  source: AiCredentialSource
  key: string
  envVarName?: string
}

export type AiCredentialMissingResult = {
  status: "missing"
  providerId: string
  error: Extract<AiChatErrorKind, "missing-credential">
}

export type AiCredentialResult = AiCredentialAvailableResult | AiCredentialMissingResult

export type ResolveAiCredentialInput = {
  providerId: string
  credentialRef?: string
  storedKey?: string
  env: Readonly<Record<string, string | undefined>>
  envVarNames: readonly string[]
}

function normalizeCredential(value: string | undefined): string | undefined {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

export function resolveAiCredential(input: ResolveAiCredentialInput): AiCredentialResult {
  const storedKey = normalizeCredential(input.storedKey)

  if (storedKey) {
    return {
      status: "available",
      source: "stored",
      key: storedKey,
    }
  }

  for (const envVarName of isBackupAiCredentialRef(input.credentialRef) ? [] : input.envVarNames) {
    const envKey = normalizeCredential(input.env[envVarName])

    if (envKey) {
      return {
        status: "available",
        source: "env",
        envVarName,
        key: envKey,
      }
    }
  }

  return {
    status: "missing",
    providerId: input.providerId,
    error: "missing-credential",
  }
}
