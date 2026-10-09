import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import type {
	AiCredentialIntentDriver,
	AiCredentialResolveQuery,
	AiCredentialStoreRef,
} from "./ai-credential-store"
import { isAiCredentialStoreRef } from "./ai-credential-store"
import type { AiTextStreamProviderId } from "./ai-provider-registry"

/**
 * ZP-2026-0085：凭据 IPC 只保留 intent 命令——保存 / 删除单个 ref、列出
 * ref（无值）、为发起 provider 请求解析单个明文。批量读取 / 整表写入命令
 * 已从 Tauri handler 移除，普通 WebView 无法再获取全部明文凭据。
 */
export const AI_SAVE_LOCAL_CREDENTIAL_COMMAND = "ai_save_local_credential"
export const AI_DELETE_LOCAL_CREDENTIAL_COMMAND = "ai_delete_local_credential"
export const AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND = "ai_list_local_credential_refs"
export const AI_RESOLVE_LOCAL_CREDENTIAL_COMMAND = "ai_resolve_local_credential"

export type AiTauriCredentialInvoker = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export type CreateTauriCredentialIntentDriverInput = {
	invoke?: AiTauriCredentialInvoker
}

function sanitizeRef(value: unknown): AiCredentialStoreRef | undefined {
	return typeof value === "string" && isAiCredentialStoreRef(value) ? value : undefined
}

function sanitizeKey(value: unknown): string | undefined {
	const normalized = typeof value === "string" ? value.trim() : ""
	return normalized || undefined
}

function isCredentialRefEnumerationBoundaryError(error: unknown): boolean {
	let candidate = error
	if (typeof candidate === "string") {
		try {
			candidate = JSON.parse(candidate)
		} catch {
			return false
		}
	}
	if (candidate instanceof Error && typeof (candidate as Error & { code?: unknown }).code === "string") {
		candidate = {
			code: (candidate as Error & { code: string }).code,
			message: candidate.message,
		}
	}
	if (typeof candidate !== "object" || candidate === null) return false
	const policyError = candidate as { code?: unknown; message?: unknown }
	return policyError.code === "caller-window-not-allowed"
		&& typeof policyError.message === "string"
		&& policyError.message.includes(AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND)
}

export function createTauriLocalFileAiCredentialIntentDriver(
	input: CreateTauriCredentialIntentDriverInput = {},
): AiCredentialIntentDriver {
	const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args))

	return {
		async listRefs() {
			let value: unknown
			try {
				value = await invoke(AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND)
			} catch (error) {
				// Chat windows intentionally cannot enumerate refs. The central IPC
				// policy reports that boundary before the Rust handler can translate it.
				if (isCredentialRefEnumerationBoundaryError(error)) {
					throw new Error("ai-credential-window-not-allowed")
				}
				throw error
			}
			if (!Array.isArray(value)) {
				throw new Error("credential-refs-unavailable")
			}

			return value
				.map(sanitizeRef)
				.filter((ref): ref is AiCredentialStoreRef => Boolean(ref))
		},
		async resolveCredential(query: AiCredentialResolveQuery) {
			const credentialRef = query.credentialRef !== query.providerId
				? query.credentialRef
				: undefined
			const value = await invoke(AI_RESOLVE_LOCAL_CREDENTIAL_COMMAND, {
				providerId: query.providerId,
				...(credentialRef ? { credentialRef } : {}),
			})
			return sanitizeKey(value)
		},
		async saveCredential(credentialRef: AiCredentialStoreRef, key: string) {
			await invoke(AI_SAVE_LOCAL_CREDENTIAL_COMMAND, {
				credentialRef,
				credential: key,
			})
		},
		async deleteCredential(
			credentialRef: AiCredentialStoreRef,
			legacyProviderId?: AiTextStreamProviderId,
		) {
			await invoke(AI_DELETE_LOCAL_CREDENTIAL_COMMAND, {
				credentialRef,
				...(legacyProviderId && legacyProviderId !== credentialRef
					? { legacyProviderId }
					: {}),
			})
		},
	}
}
