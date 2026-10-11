import type { AiChatErrorKind } from "./ai-chat-events"
import { isBackupAiCredentialRef } from "./ai-credential-store"

export type AiCredentialSource = "stored" | "env"

export type AiCredentialAvailableResult = {
  status: "available"
  source: AiCredentialSource
  /** ZP-2026-0085：只有需要 TS 侧发起请求（sdk fetch）时才解析并携带明文。 */
  key?: string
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
  /**
   * ZP-2026-0085：intent store 无法提供明文时的存在性信号（refs 集合）。
   * native 路径只需要它就能判定 available；sdk fetch 路径仍需 storedKey。
   */
  storedConfigured?: boolean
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

  if (input.storedConfigured) {
    return {
      status: "available",
      source: "stored",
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
