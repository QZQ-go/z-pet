import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import { isTauriRuntime } from "../pet-app/runtime-environment"

/**
 * ZP-2026-0085：本机凭据存储策略提示。桌面读取原生
 * `ai_get_credential_storage_health`（只读、无 secret），把平台策略与
 * 风险如实展示给用户；浏览器 demo 显示显式沙箱语义。
 */

export type AiCredentialStorageHealthReport = {
	platform: string
	policy: string
	risk_notice: string
	directory_private: boolean | null
	file_private: boolean | null
}

export function formatAiCredentialStorageNotice(health: AiCredentialStorageHealthReport): string {
	const base = health.policy === "windows-user-profile-acl"
		? "本机凭据文件，依赖用户目录 ACL 保护；Windows 无应用级文件权限，同一用户下的进程可读取明文。"
		: "本机凭据文件（目录 0700 / 文件 0600）；同一系统用户下的其他进程仍可能读取明文。"
	const permissionsLoose = health.directory_private === false || health.file_private === false

	return permissionsLoose
		? `${base} 检测到权限异常，下次读写时会自动收紧；如持续异常请检查本机目录权限。`
		: base
}

export type AiCredentialStorageNoticeReader = () => Promise<string>

export function createTauriAiCredentialStorageNoticeReader(
	invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> = ((command, args) => tauriInvoke(command, args)),
): AiCredentialStorageNoticeReader {
	return async () => {
		const health = await invoke("ai_get_credential_storage_health") as AiCredentialStorageHealthReport
		return formatAiCredentialStorageNotice(health)
	}
}

export function createDefaultAiCredentialStorageNoticeReader(): AiCredentialStorageNoticeReader {
	if (!isTauriRuntime()) {
		return async () => "浏览器沙箱：本页凭据只保存在当前会话内存中，不会写入本机凭据文件。"
	}

	return createTauriAiCredentialStorageNoticeReader()
}
