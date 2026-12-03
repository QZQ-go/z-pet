import {
	DEFAULT_AI_FIRST_RUN_SETUP_RECORD,
	deferAiFirstRunSetup,
	sanitizeAiFirstRunSetupRecord,
	type AiFirstRunSetupRecord,
} from "./ai-first-run-setup"
import { isTauriRuntime } from "../shell/runtime-environment"
import { withAiSettingsFileLock } from "./ai-settings-file-lock"
import {
	AI_SETTINGS_FILE_MISSING,
	createNativeAiSettingsStore,
	type AiSettingsAppStoreLike,
} from "./ai-settings-store-loader"

/**
 * ZP-2026-0086：首启向导记录的持久化。
 *
 * 记录保存在 AI 设置同一个 app store 文件（`ai-settings.json`）的独立 key 下，
 * 与连接 / 凭据事实分离：读不到记录时按"从未交互"处理（fail-open，最多
 * 导致向导重新提供一次），不影响任何 AI 连接语义。纯浏览器 demo 使用显式
 * browser-local storage，不是桌面事实源。
 */

export const AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY = "firstRunSetup"
export const AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY = "z-pet.ai-first-run-setup.v1"

export interface AiFirstRunSetupRecordStore {
	getRecord(): AiFirstRunSetupRecord
	/** 记录一次"稍后设置"；写入 best-effort，失败时保持内存态。 */
	defer(): AiFirstRunSetupRecord
	/** 清除推迟记录（显式重置 / 测试）。 */
	reset(): AiFirstRunSetupRecord
}

export type AiFirstRunSetupAppStoreLike = AiSettingsAppStoreLike
type AiFirstRunSetupAppStoreLoader = () => Promise<AiFirstRunSetupAppStoreLike>

function createRecordStoreApi(
	readRecord: () => AiFirstRunSetupRecord,
	writeRecord: (record: AiFirstRunSetupRecord) => void,
): AiFirstRunSetupRecordStore {
	return {
		getRecord: () => sanitizeAiFirstRunSetupRecord(readRecord()),
		defer() {
			const next = deferAiFirstRunSetup()
			writeRecord(next)
			return sanitizeAiFirstRunSetupRecord(next)
		},
		reset() {
			const next = { ...DEFAULT_AI_FIRST_RUN_SETUP_RECORD }
			writeRecord(next)
			return next
		},
	}
}

export async function createTauriAppScopedAiFirstRunSetupRecordStore({
	loadStore,
}: {
	loadStore?: AiFirstRunSetupAppStoreLoader
} = {}): Promise<AiFirstRunSetupRecordStore> {
	const appStore = loadStore ? await loadStore() : createNativeAiSettingsStore()
	let canonicalFileObserved = false
	let initiallyAbsent = false
	async function reloadCanonical(allowInitialMissing = false): Promise<boolean> {
		if (!appStore.reload) return true
		try {
			await appStore.reload()
			canonicalFileObserved = true
			return true
		} catch (error) {
			if (!canonicalFileObserved && error === AI_SETTINGS_FILE_MISSING
				&& (initiallyAbsent || (allowInitialMissing
					&& await appStore.get<unknown>(AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY) === undefined
					&& await appStore.get<unknown>("state") === undefined))) {
				initiallyAbsent = true
				return false
			}
			throw error
		}
	}
	// Read the canonical file before treating an absent record as pending.
	const stored = await withAiSettingsFileLock(async () => {
		const present = await reloadCanonical(true)
		return present ? appStore.get<unknown>(AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY) : undefined
	})
	let record = sanitizeAiFirstRunSetupRecord(stored)

	return createRecordStoreApi(
		() => record,
		(next) => {
			record = sanitizeAiFirstRunSetupRecord(next)
			void withAiSettingsFileLock(async () => {
				for (let attempt = 0; ; attempt += 1) {
					await reloadCanonical()
					await appStore.set(AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY, record)
					try {
						await appStore.save()
						canonicalFileObserved = true
						return
					} catch (error) {
						if (error !== "settings-write-conflict" || attempt >= 3) throw error
					}
				}
			}).catch(() => undefined)
		},
	)
}

/** 显式 browser-local 通道（浏览器 demo / 测试）；不是桌面事实源。 */
export function createBrowserLocalAiFirstRunSetupRecordStore(
	storage: Pick<Storage, "getItem" | "setItem">,
): AiFirstRunSetupRecordStore {
	function readStored(): unknown {
		try {
			const raw = storage.getItem(AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY)
			return raw ? JSON.parse(raw) : undefined
		} catch {
			return undefined
		}
	}

	return createRecordStoreApi(
		() => sanitizeAiFirstRunSetupRecord(readStored()),
		(next) => {
			try {
				storage.setItem(AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY, JSON.stringify(next))
			} catch {
				// 写失败保持调用方内存态；记录本身 fail-open。
			}
		},
	)
}

export function createMemoryAiFirstRunSetupRecordStore(
	seed?: unknown,
): AiFirstRunSetupRecordStore {
	let record = sanitizeAiFirstRunSetupRecord(seed)

	return createRecordStoreApi(
		() => record,
		(next) => {
			record = sanitizeAiFirstRunSetupRecord(next)
		},
	)
}

/**
 * 按运行环境解析默认记录 store：桌面走 ai-settings.json app store，
 * 纯浏览器 demo 走显式 browser-local；解析失败回退内存实现（fail-open）。
 */
export async function createDefaultAiFirstRunSetupRecordStore(options: {
	isTauri?: () => boolean
	loadStore?: AiFirstRunSetupAppStoreLoader
	browserStorage?: Pick<Storage, "getItem" | "setItem">
} = {}): Promise<AiFirstRunSetupRecordStore> {
	const isTauri = options.isTauri ?? isTauriRuntime

	try {
		if (isTauri()) {
			return await createTauriAppScopedAiFirstRunSetupRecordStore({
				loadStore: options.loadStore,
			})
		}
	} catch {
		// 桌面 app store 加载失败 → fail-open 内存记录。
	}

	const browserStorage = options.browserStorage ?? (globalThis as { localStorage?: Storage }).localStorage
	return browserStorage
		? createBrowserLocalAiFirstRunSetupRecordStore(browserStorage)
		: createMemoryAiFirstRunSetupRecordStore()
}
