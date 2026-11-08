import type { AiChatErrorKind } from "./ai-chat-events"
import type { AiCredentialRef } from "./ai-credential-store"
import type { AiApiFormat } from "./ai-model-routing"
import type { AiTextStreamProviderId } from "./ai-provider-registry"
import type { AiCredentialPolicy, AiServicePresetId } from "./ai-service-preset-catalog"
import type { AiConnectionDiscoveryRecord } from "./ai-settings-store"

export type AiDiscoveredModelSource = "remote"

export type AiModelDiscoveryConfig =
  | { type: "openai-models"; path?: "/models" | string }
  | { type: "openrouter-models" }
  | { type: "none"; reason?: string }

export type AiDiscoveredModel = {
  id: string
  displayName?: string
  source: AiDiscoveredModelSource
  contextWindowTokens?: number
  maxOutputTokens?: number
  supportsToolCalls?: boolean
  supportsVision?: boolean
}

export type AiModelDiscoveryRequest = {
  providerId: AiTextStreamProviderId
  servicePresetId?: AiServicePresetId
  apiFormat?: AiApiFormat
  credentialRef?: AiCredentialRef
  apiKey?: string
  credentialPolicy?: AiCredentialPolicy
  baseURL?: string
  modelDiscovery?: AiModelDiscoveryConfig
}

export type AiModelDiscoveryResult = {
  ok: boolean
  providerId: AiTextStreamProviderId
  baseURL?: string
  apiFormat: AiApiFormat
  endpointPath?: string
  models: AiDiscoveredModel[]
  lastSeenAt?: string
  statusCode?: number
  errorKind?: AiChatErrorKind
}

export type AiModelDiscoveryRunner = (
  request: AiModelDiscoveryRequest,
) => Promise<AiModelDiscoveryResult>

/**
 * ZP-2026-0088：按排序去重后的模型 ID 计算 FNV-1a 32 位摘要，
 * 作为远端目录内容版本，仅用于对比两次刷新之间目录是否变化。
 */
export function computeAiModelCatalogVersion(models: readonly { id: string }[]): string {
  const ids = [...new Set(models.map((model) => model.id.trim()).filter(Boolean))].sort()
  let hash = 0x811c9dc5

  ids.forEach((id) => {
    for (let index = 0; index < id.length; index += 1) {
      hash ^= id.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
    hash ^= 0x1f
    hash = Math.imul(hash, 0x01000193) >>> 0
  })

  return `catalog:${ids.length}:${hash.toString(16).padStart(8, "0")}`
}

/**
 * ZP-2026-0088：把一次发现结果转成连接级 discovery 记录。
 * 成功记录目录版本与数量；失败只记录失效原因与时间，不清除既有事实。
 */
export function createAiConnectionDiscoveryRecordFromResult(
  result: AiModelDiscoveryResult,
): AiConnectionDiscoveryRecord {
  const refreshedAt = result.lastSeenAt ?? new Date().toISOString()

  if (result.ok) {
    return {
      lastSeenAt: refreshedAt,
      lastRefreshAt: refreshedAt,
      modelCount: result.models.filter((model) => model.id.trim().length > 0).length,
      catalogVersion: computeAiModelCatalogVersion(result.models),
      ...(typeof result.statusCode === "number" ? { statusCode: result.statusCode } : {}),
    }
  }

  return {
    lastRefreshAt: refreshedAt,
    ...(result.errorKind ? { errorKind: result.errorKind } : {}),
    ...(typeof result.statusCode === "number" ? { statusCode: result.statusCode } : {}),
  }
}

export function formatSafeAiModelDiscoveryEndpointPath(
  modelDiscovery: AiModelDiscoveryConfig | undefined,
): string | undefined {
  if (modelDiscovery?.type !== "openai-models") {
    return undefined
  }

  const path = modelDiscovery.path ?? "/models"
  return isSafeAiModelDiscoveryPath(path) ? `GET ${path}` : undefined
}

export function isSafeAiModelDiscoveryPath(path: string): boolean {
  if (!path.startsWith("/")) {
    return false
  }

  if (path.startsWith("//") || path.includes("?") || path.includes("#")) {
    return false
  }

  return !/[\u0000-\u001f\u007f]/u.test(path)
}
