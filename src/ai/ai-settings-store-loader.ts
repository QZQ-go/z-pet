import { invoke } from "@tauri-apps/api/core"

/**
 * ZP-2026-0181：AI 设置文件（`ai-settings.json`）的落盘方式。
 *
 * 文件里同时保存 AI 连接（`state`）和首启向导记录（`firstRunSetup`），由各自的
 * plugin-store 读取、缓存并在窗口间通知。plugin-store 自己的 `save()` 是整文件覆盖、
 * 不原子：写入中断会留下空文件或半份文件。这里保留它的读取与通知，只把落盘换成宿主
 * 的原子提交（同目录独占创建临时文件 → fsync → 改名），内容仍是同一个缓存的全部分量。
 */

export type AtomicSettingsStore = {
	get<T>(key: string): Promise<T | undefined>
	set(key: string, value: unknown): Promise<void>
	save(): Promise<void>
	entries?(): Promise<Array<[key: string, value: unknown]>>
	reload?(options?: { ignoreDefaults?: boolean }): Promise<void>
	onKeyChange?<T>(key: string, cb: (value: T | undefined) => void): Promise<() => void>
}

export type AiSettingsFileWriter = (content: Record<string, unknown>) => Promise<void>

/** 宿主按用户 profile 解析同一个文件并原子写入；调用方只给内容，给不了路径。 */
export async function writeAiSettingsFile(content: Record<string, unknown>): Promise<void> {
	await invoke<void>("user_profile_write_settings", { content })
}

export function withAtomicSettingsWrite(
	store: AtomicSettingsStore,
	writeFile: AiSettingsFileWriter = writeAiSettingsFile,
): AtomicSettingsStore {
	const wrapped: AtomicSettingsStore = {
		get: (key) => store.get(key),
		set: (key, value) => store.set(key, value),
		save: async () => {
			if (!store.entries) throw new Error("AI settings store cannot be serialized")
			await writeFile(Object.fromEntries(await store.entries()))
		},
	}
	// 底层没有的能力不凭空提供：测试替身可以缺 reload / onKeyChange。
	if (store.reload) wrapped.reload = (options) => store.reload!(options)
	if (store.onKeyChange) wrapped.onKeyChange = (key, cb) => store.onKeyChange!(key, cb)
	return wrapped
}
