import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import type { AiCredentialIntentDriver, AiCredentialStoreRef, AiListedCredentialRef } from "./ai-credential-store"
import { isAiConnectionCredentialRef, isAiCredentialStoreRef } from "./ai-credential-store"

/**
 * ZP-2026-0085：凭据 IPC 只保留 intent 命令——保存 / 删除单个 ref、列出
 * ref（无值）。批量读取 / 整表写入命令已从 Tauri handler 移除，普通 WebView
 * 无法再获取全部明文凭据。
 *
 * ZP-2026-0165：单项明文解析命令也已退役。聊天、标题、连接测试、auth-status
 * 与模型发现都由原生侧直接读取凭据，renderer 没有任何读回已保存 secret 的
 * IPC。
 */
export const AI_SAVE_LOCAL_CREDENTIAL_COMMAND = "ai_save_local_credential"
export const AI_DELETE_LOCAL_CREDENTIAL_COMMAND = "ai_delete_local_credential"
export const AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND = "ai_list_local_credential_refs"

export type AiTauriCredentialInvoker = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export type CreateTauriCredentialIntentDriverInput = {
	invoke?: AiTauriCredentialInvoker
}

function sanitizeRef(value: unknown): AiListedCredentialRef | undefined {
	if (isAiCredentialStoreRef(value)) return value
	if (value && typeof value === "object" && "cleared" in value && isAiConnectionCredentialRef(value.cleared)) {
		return { cleared: value.cleared }
	}
	return undefined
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
				value = await invoke(AI_LIST_LOCAL_CREDENTIAL_REFS_COMMAND, { includeCleared: true })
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
				.filter((ref): ref is AiListedCredentialRef => Boolean(ref))
		},
		async saveCredential(credentialRef: AiCredentialStoreRef, key: string) {
			await invoke(AI_SAVE_LOCAL_CREDENTIAL_COMMAND, {
				credentialRef,
				credential: key,
			})
		},
		async deleteCredential(credentialRef, scope) {
			await invoke(AI_DELETE_LOCAL_CREDENTIAL_COMMAND, {
				credentialRef,
				...(scope === "block-legacy-fallback" ? { blockLegacyFallback: true }
					: scope && scope !== credentialRef ? { legacyProviderId: scope } : {}),
			})
		},
	}
}
