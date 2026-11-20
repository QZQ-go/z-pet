import { AI_TEXT_STREAM_PROVIDER_IDS, type AiTextStreamProviderId } from "./ai-provider-registry"

export type AiConnectionCredentialRef = `ai-connection:${string}`
export type AiProviderEnvCredentialRef = `provider-env:${AiTextStreamProviderId}`
export type HatchProviderCredentialRef = "hatch-provider:email" | "hatch-provider:password"
export type AiCredentialRef = AiTextStreamProviderId | AiConnectionCredentialRef | AiProviderEnvCredentialRef | HatchProviderCredentialRef
export type AiCredentialStoreRef = AiTextStreamProviderId | AiConnectionCredentialRef | HatchProviderCredentialRef
export type AiListedCredentialRef = AiCredentialStoreRef | { cleared: AiConnectionCredentialRef }
export type AiCredentialDeletionScope = AiTextStreamProviderId | "block-legacy-fallback"

export type AiCredentialStoreStatus = {
  providerId?: AiTextStreamProviderId
  credentialRef?: AiCredentialRef
  status: "configured" | "missing"
}

export type AiCredentialStore = {
  refresh?: () => Promise<void>
  /** 同步读取；desktop intent store 不持有明文，只返回已解析缓存。 */
  getCredential: (credentialRef: AiCredentialRef, legacyProviderId?: AiTextStreamProviderId) => string | undefined
  setCredential: (credentialRef: AiCredentialStoreRef, key: string) => void | Promise<void>
  /** ZP-2026-0085：删除连接级 ref 时可一并清理旧 provider id fallback key。 */
  deleteCredential: (credentialRef: AiCredentialStoreRef, scope?: AiCredentialDeletionScope) => void | Promise<void>
  getCredentialStatus: (credentialRef: AiCredentialRef, legacyProviderId?: AiTextStreamProviderId) => AiCredentialStoreStatus
  /** 只反映"哪些 ref 已配置"；intent store 永不通过它暴露明文值。 */
  getSnapshot: () => AiMemoryCredentialStoreSeed
}

export type AiMemoryCredentialStoreSeed = Record<string, string | undefined>

/**
 * ZP-2026-0085 intent driver：单项保存 / 删除、列出 ref（无值）。
 *
 * ZP-2026-0165：单项明文解析已退役——driver 不再能读回已保存的 secret，
 * 需要凭据的请求由原生侧直接读取凭据文件。
 */
export type AiCredentialIntentDriver = {
  listRefs: () => Promise<readonly AiListedCredentialRef[]>
  saveCredential: (credentialRef: AiCredentialStoreRef, key: string) => Promise<void>
  deleteCredential: (credentialRef: AiCredentialStoreRef, scope?: AiCredentialDeletionScope) => Promise<void>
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

      if (storedCredential !== undefined || !legacyProviderId || storageRef === legacyProviderId || isBackupAiCredentialRef(storageRef)) {
        return storedCredential || undefined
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
    deleteCredential(credentialRef, scope) {
      if (scope === "block-legacy-fallback") {
        if (!isAiConnectionCredentialRef(credentialRef)) throw new Error("Expected a connection credential ref")
        credentials.set(credentialRef, "")
        return
      }
      credentials.delete(credentialRef)
      if (scope && scope !== credentialRef) {
        credentials.delete(scope)
      }
    },
    getCredentialStatus(credentialRef, legacyProviderId) {
      const storageRef = normalizeCredentialRef(credentialRef)
      const isConfigured = storageRef ? Boolean(credentials.get(storageRef)) : false
      const hasLegacyCredential = Boolean(
        legacyProviderId && storageRef !== legacyProviderId && (!storageRef || !credentials.has(storageRef))
          && !isBackupAiCredentialRef(storageRef) && credentials.has(legacyProviderId),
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
      return Object.fromEntries([...credentials].filter(([, key]) => key))
    },
  }
}

/**
 * ZP-2026-0093：窗口边界拒绝是预期结果，不是存储故障。
 *
 * `ai_list_local_credential_refs` 只允许设置表面窗口（pet-console / main /
 * pet-lab）调用；聊天、快速输入、故事等窗口按 ZP-2026-0085 边界拿不到
 * refs 枚举，它们的存在性判断走原生 `ai_has_chat_credential`。此前 intent
 * store 在构造时无条件 await 枚举，导致
 * 真实 pet-chat / pet-quick-input / pet-story 窗口的整个 AI 持久化
 * bootstrap 以 load-failed 降级（发行 E2E 捕获）。枚举的窗口边界拒绝
 * 必须被吞掉；其他失败（如凭据文件不可读）仍然抛出，保持 0084 的
 * 显性降级语义。
 */
function isCredentialWindowBoundaryRejection(error: unknown): boolean {
  const message = typeof error === "string"
    ? error
    : error instanceof Error
      ? error.message
      : undefined
  return message?.includes("ai-credential-window-not-allowed") ?? false
}

/**
 * ZP-2026-0085 intent credential store：桌面默认实现。只维护"已配置 ref
 * 集合"与写入意图，不把凭据表明文读进 WebView；需要凭据的请求由原生侧
 * 自行读取，renderer 没有解析明文的入口（ZP-2026-0165）。
 */
export async function createIntentAiCredentialStore(
  driver: AiCredentialIntentDriver,
): Promise<AiCredentialStore> {
  const refs = new Map<AiCredentialStoreRef, "configured" | "cleared">()
  async function refresh() {
    try {
      const entries = await driver.listRefs()
      refs.clear()
      for (const entry of entries) {
        if (typeof entry === "string") refs.set(entry, "configured")
        else refs.set(entry.cleared, "cleared")
      }
    } catch (error) {
      if (!isCredentialWindowBoundaryRejection(error)) throw error
    }
  }
  await refresh()

  return {
    refresh,
    getCredential() {
      // 意图 store 不持有明文；同步接口仅供接口兼容，恒为 undefined。
      return undefined
    },
    async setCredential(credentialRef, key) {
      const normalized = normalizeCredential(key)
      if (!normalized) {
        await driver.deleteCredential(credentialRef)
        refs.delete(credentialRef)
        return
      }

      await driver.saveCredential(credentialRef, normalized)
      refs.set(credentialRef, "configured")
    },
    async deleteCredential(credentialRef, scope) {
      await driver.deleteCredential(credentialRef, scope)
      if (scope === "block-legacy-fallback") {
        refs.set(credentialRef, "cleared")
      } else {
        refs.delete(credentialRef)
        if (scope) refs.delete(scope)
      }
    },
    getCredentialStatus(credentialRef, legacyProviderId) {
      const state = isAiCredentialStoreRef(credentialRef) ? refs.get(credentialRef) : undefined
      const isConfigured = state === "configured"
      const hasLegacyCredential = Boolean(
        legacyProviderId
          && credentialRef !== legacyProviderId
          && !isBackupAiCredentialRef(credentialRef)
          && state !== "cleared"
          && refs.has(legacyProviderId),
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
      // 只暴露 ref 存在性，值恒为 undefined，防止明文进入诊断 / 导出。
      return Object.fromEntries([...refs].filter(([, status]) => status === "configured").map(([ref]) => [ref, undefined]))
    },
  }
}
