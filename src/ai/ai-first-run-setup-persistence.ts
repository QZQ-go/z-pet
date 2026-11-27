import {
	DEFAULT_AI_FIRST_RUN_SETUP_RECORD,
	deferAiFirstRunSetup,
	sanitizeAiFirstRunSetupRecord,
	type AiFirstRunSetupRecord,
} from "./ai-first-run-setup"
import { isTauriRuntime } from "../pet-app/runtime-environment"
import { withAiSettingsFileLock } from "./ai-settings-file-lock"
import { resolveAiSettingsStorePath } from "./ai-settings-persistence"
import { withAtomicSettingsWrite } from "./ai-settings-store-loader"

/**
 * ZP-2026-0086：首启向导记录的持久化。
 *
 * 记录保存在 AI 设置同一个 app store 文件（`ai-settings.json`）的独立 key 下，
 * 与连接 / 凭据事实分离：读不到记录时按"从未交互"处理（fail-open，最多
 * 导致向导重新提供一次），不影响任何 AI 连接语义。纯浏览器 demo 使用显式
 * browser-local storage，不是桌面事实源。
 */

/** 设置文件名；桌面运行时的实际位置由原生按用户 profile 解析（ZP-2026-0181）。 */
export const AI_FIRST_RUN_SETUP_APP_STORE_PATH = "ai-settings.json"
export const AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY = "firstRunSetup"
export const AI_FIRST_RUN_SETUP_BROWSER_STORAGE_KEY = "z-pet.ai-first-run-setup.v1"

export interface AiFirstRunSetupRecordStore {
	getRecord(): AiFirstRunSetupRecord
	/** 记录一次"稍后设置"；写入 best-effort，失败时保持内存态。 */
	defer(): AiFirstRunSetupRecord
	/** 清除推迟记录（显式重置 / 测试）。 */
	reset(): AiFirstRunSetupRecord
}

export type AiFirstRunSetupAppStoreLike = {
	get<T>(key: string): Promise<T | undefined>
	set(key: string, value: unknown): Promise<void>
	save(): Promise<void>
	/** ZP-2026-0139：写入前重读磁盘，避免整文件覆盖掉外部写入的 `state`。 */
	reload?(options?: { ignoreDefaults?: boolean }): Promise<void>
}

export type AiFirstRunSetupAppStoreLoader = (
	path: string,
	options?: { defaults: Record<string, unknown>; autoSave?: boolean | number },
) => Promise<AiFirstRunSetupAppStoreLike>

async function loadDefaultTauriStore(
	path: string,
	options?: { defaults: Record<string, unknown>; autoSave?: boolean | number },
): Promise<AiFirstRunSetupAppStoreLike> {
	const { load } = await import("@tauri-apps/plugin-store")

	// 与 AI 连接同一份文件：plugin-store 的 save() 整文件覆盖且不原子，落盘交给宿主
	// 原子提交（ZP-2026-0181），读取与跨窗口通知照旧。
	return withAtomicSettingsWrite(await load(path, options))
}

function isMissingNativeStoreFile(error: unknown): boolean {
	// plugin-store serializes Rust IO errors as plain strings. Other failures,
	// including a missing Windows parent (os error 3), are not fresh records.
	return typeof error === "string"
		&& !/^Failed to (?:deserialize|serialize) store\./.test(error)
		&& /^[^\r\n]+ \(os error 2\)$/.test(error)
}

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
	loadStore = loadDefaultTauriStore,
	resolveStorePath = resolveAiSettingsStorePath,
}: {
	loadStore?: AiFirstRunSetupAppStoreLoader
	/** ZP-2026-0181：设置文件路径由原生按用户 profile 解析；测试可注入。 */
	resolveStorePath?: () => Promise<string>
} = {}): Promise<AiFirstRunSetupRecordStore> {
	const appStore = await loadStore(await resolveStorePath(), {
		defaults: {},
		autoSave: false,
	})
	let canonicalFileObserved = false
	let initiallyAbsent = false
	async function reloadCanonical(allowInitialMissing = false): Promise<boolean> {
		if (!appStore.reload) return true
		try {
			await appStore.reload({ ignoreDefaults: true })
			canonicalFileObserved = true
			return true
		} catch (error) {
			if (!canonicalFileObserved && isMissingNativeStoreFile(error)
				&& (initiallyAbsent || (allowInitialMissing
					&& await appStore.get<unknown>(AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY) === undefined
					&& await appStore.get<unknown>("state") === undefined))) {
				initiallyAbsent = true
				return false
			}
			throw error
		}
	}
	// Initial plugin load ignores IO/JSON errors. Verify disk before treating
	// the cache as a record; the default record factory remains fail-open.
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
				// ZP-2026-0139：先重读再写。落盘写入的是整个内存缓存（ZP-2026-0181 起经
				// 宿主原子提交），缓存里没有的 key（例如 Agent 刚写入的 `state`）会被抹掉；
				// 重读让本模块只改动自己负责的 key。
				await reloadCanonical()
				await appStore.set(AI_FIRST_RUN_SETUP_APP_STORE_STATE_KEY, record)
				await appStore.save()
				canonicalFileObserved = true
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
	resolveStorePath?: () => Promise<string>
	browserStorage?: Pick<Storage, "getItem" | "setItem">
} = {}): Promise<AiFirstRunSetupRecordStore> {
	const isTauri = options.isTauri ?? isTauriRuntime

	try {
		if (isTauri()) {
			return await createTauriAppScopedAiFirstRunSetupRecordStore({
				loadStore: options.loadStore,
				resolveStorePath: options.resolveStorePath,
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
