import type { AiSettingsStore } from "./ai-settings-store"

/**
 * ZP-2026-0139：运行中实例的"重读 AI 设置"信号。
 *
 * 外部进程（Agent 脚本 / 运维）在写 `ai-settings.json` 之后启动同一个 binary 并带上
 * `--reload-ai-settings`：单实例插件会把 argv 送到运行中的实例并让第二进程立即退出，
 * Rust 侧据此广播本事件；窗口收到后重读设置文件，外部写入无需重启即可生效。
 * 事件名必须与 `src-tauri/src/platform/single_instance.rs` 中的常量保持一致。
 */
export const AI_SETTINGS_RELOAD_REQUEST_EVENT = "ai-settings-reload-requested"

export type AiSettingsReloadListener = (event: string, handler: () => void) => Promise<() => void>

export interface ListenForAiSettingsReloadRequestsOptions {
	/** 测试注入的监听实现；默认动态导入 `@tauri-apps/api/event`。 */
	listen?: AiSettingsReloadListener
	/** 监听失败或重读失败的上报口；默认静默（best-effort，不影响窗口其它能力）。 */
	onError?: (error: unknown) => void
}

async function loadTauriEventListener(): Promise<AiSettingsReloadListener> {
	const { listen } = await import("@tauri-apps/api/event")
	return (event, handler) => listen(event, handler)
}

/**
 * 订阅重读信号并调用 `store.refresh()`。返回取消订阅函数；监听不可用时返回 no-op。
 * 该函数永不 reject：信号是可选增强，失败不能拖垮窗口的 AI 能力。
 */
export async function listenForAiSettingsReloadRequests(
	store: Pick<AiSettingsStore, "refresh">,
	options: ListenForAiSettingsReloadRequestsOptions = {},
): Promise<() => void> {
	try {
		const listen = options.listen ?? (await loadTauriEventListener())
		return await listen(AI_SETTINGS_RELOAD_REQUEST_EVENT, () => {
			void Promise.resolve(store.refresh?.()).catch((error) => options.onError?.(error))
		})
	} catch (error) {
		options.onError?.(error)
		return () => undefined
	}
}
