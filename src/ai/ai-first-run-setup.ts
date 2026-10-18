import type { AiSettingsStore } from "./ai-settings-store"

/**
 * ZP-2026-0086：AI 首次启动配置向导状态机。
 *
 * 本模块只回答"向导该不该出现、退出后怎么恢复"，不保存连接或凭据事实：
 * - 是否已配置以 settings store 的模型池成员为唯一事实；
 * - 向导记录只表达用户是否明确选过"稍后设置"；
 * - 四条路径（API Key / 账号连接 / 本地模型 / 稍后设置）的退出与恢复语义
 *   由 AI_FIRST_RUN_SETUP_PATH_SEMANTICS 描述，供向导 UI 与入口共用。
 */

/** 首启向导的四条路径。 */
export type AiFirstRunSetupPathId = "api-key" | "account" | "local-model" | "later"

/** 向导交互记录；配置完成不写记录（以模型池成员为事实），只记录显式推迟。 */
export type AiFirstRunSetupRecord = {
	status: "pending" | "deferred"
	/** 最近一次选择"稍后设置"的时间（ISO 8601 字符串）。 */
	deferredAt?: string
}

export const DEFAULT_AI_FIRST_RUN_SETUP_RECORD: AiFirstRunSetupRecord = { status: "pending" }

export function sanitizeAiFirstRunSetupRecord(value: unknown): AiFirstRunSetupRecord {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return { ...DEFAULT_AI_FIRST_RUN_SETUP_RECORD }
	}

	const candidate = value as Record<string, unknown>
	const status = candidate.status === "deferred" ? "deferred" : "pending"
	const deferredAt = typeof candidate.deferredAt === "string" && Number.isFinite(Date.parse(candidate.deferredAt))
		? new Date(candidate.deferredAt).toISOString()
		: undefined

	return status === "deferred"
		? { status, ...(deferredAt ? { deferredAt } : {}) }
		: { ...DEFAULT_AI_FIRST_RUN_SETUP_RECORD }
}

/** 用户选择"稍后设置"时写入的下一条记录。 */
export function deferAiFirstRunSetup(
	deferredAt: string = new Date().toISOString(),
): AiFirstRunSetupRecord {
	return { status: "deferred", deferredAt }
}

/** 本机是否已保存任何 AI 服务；零模型服务不表示已完成模型设置。 */
export function hasAnyAiConnection(store: AiSettingsStore | undefined): boolean {
	return (store?.getConfigurations().length ?? 0) > 0
}

/** 停用模型仍属于模型池；只有候选或空服务不算已完成设置。 */
export function hasAddedAiChatModel(store: AiSettingsStore | undefined): boolean {
	return store?.getConfigurations().some((configuration) =>
		configuration.models.some((model) => model.added ?? model.enabled)) ?? false
}

/** 是否存在已启用的聊天模型候选；演示模式只为零配置用户提供。 */
export function hasEnabledAiChatModel(store: AiSettingsStore | undefined): boolean {
	return store?.getConfigurations().some((configuration) =>
		configuration.models.some((model) => model.enabled)) ?? false
}

/**
 * 向导可见性决策：
 * - configured：本机模型池已有成员 → 不再出现向导；
 * - offer：未配置且从未推迟 → 首次打开聊天 / 首启可自动提供向导；
 * - resume：未配置但选过"稍后设置" → 不自动弹出，入口仍可恢复向导。
 */
export type AiFirstRunSetupDecision =
	| { kind: "configured" }
	| { kind: "offer" }
	| { kind: "resume" }

export function resolveAiFirstRunSetupDecision(input: {
	aiSettingsStore?: AiSettingsStore
	record?: AiFirstRunSetupRecord | null
}): AiFirstRunSetupDecision {
	if (hasAddedAiChatModel(input.aiSettingsStore)) {
		return { kind: "configured" }
	}

	const record = input.record ? sanitizeAiFirstRunSetupRecord(input.record) : DEFAULT_AI_FIRST_RUN_SETUP_RECORD
	return record.status === "deferred" || input.aiSettingsStore?.hasExplicitModelSelection()
		? { kind: "resume" }
		: { kind: "offer" }
}

/** 四条路径的退出与恢复语义（ZP-2026-0086 验收第 3 条）。 */
export interface AiFirstRunSetupPathSemantics {
	id: AiFirstRunSetupPathId
	/** 路径完成后的退出状态；配置类路径以已保存连接为持久事实，不依赖向导记录。 */
	exit: "configured" | "deferred"
	/** 退出后向导入口是否仍应保留。 */
	resumable: boolean
	/** 该路径完成后聊天是否立即可用真实模型回复。 */
	enablesRealChat: boolean
	/** 演示模式在该路径退出后是否应让位给真实回复。 */
	exitsDemoMode: boolean
}

export const AI_FIRST_RUN_SETUP_PATH_SEMANTICS: Record<AiFirstRunSetupPathId, AiFirstRunSetupPathSemantics> = {
	"api-key": { id: "api-key", exit: "configured", resumable: false, enablesRealChat: true, exitsDemoMode: true },
	account: { id: "account", exit: "configured", resumable: false, enablesRealChat: true, exitsDemoMode: true },
	"local-model": { id: "local-model", exit: "configured", resumable: false, enablesRealChat: true, exitsDemoMode: true },
	later: { id: "later", exit: "deferred", resumable: true, enablesRealChat: false, exitsDemoMode: false },
}

export function getAiFirstRunSetupPathSemantics(
	path: AiFirstRunSetupPathId,
): AiFirstRunSetupPathSemantics {
	return AI_FIRST_RUN_SETUP_PATH_SEMANTICS[path]
}
