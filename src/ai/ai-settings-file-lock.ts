/**
 * ZP-2026-0139：`ai-settings.json` 在同一个 WebView 内的写序列串行化。
 *
 * 该文件被两个模块共用（`ai-settings-persistence.ts` 的 `state` 与
 * `ai-first-run-setup-persistence.ts` 的 `firstRunSetup`），而 plugin-store 的
 * `save()` 是用整个内存缓存覆盖写文件、`reload()` 是用磁盘内容替换缓存。两者
 * 交错时，后写入者的 `reload` 会把前者尚未落盘的缓存改动丢掉，所以
 * "reload → set → save" 必须作为整体排队。
 *
 * 跨窗口仍存在非原子的读改写窗口（另一个窗口的 reload 可能落在本窗口
 * set/save 之间），属任务文档记录的已知残余风险，不由本模块承担。
 */

let aiSettingsFileQueue: Promise<unknown> = Promise.resolve();

export function withAiSettingsFileLock<T>(task: () => Promise<T>): Promise<T> {
	const result = aiSettingsFileQueue.then(task, task);
	aiSettingsFileQueue = result.catch(() => undefined);
	return result;
}
