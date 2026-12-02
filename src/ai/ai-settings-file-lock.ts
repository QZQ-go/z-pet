/**
 * ZP-2026-0139：同一 WebView 内串行处理 AI 设置文件的读改写。
 * 宿主在提交时检查磁盘快照，处理来自其他窗口的并发写入。
 */

let aiSettingsFileQueue: Promise<unknown> = Promise.resolve();

export function withAiSettingsFileLock<T>(task: () => Promise<T>): Promise<T> {
	const result = aiSettingsFileQueue.then(task, task);
	aiSettingsFileQueue = result.catch(() => undefined);
	return result;
}
