import { emit, listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "../shell/runtime-environment";
import { isAppUpdatePreview, PREVIEW_UPDATE } from "./app-update-preview";

export interface AppUpdateNoticeState {
	version: string | null;
	shown: boolean;
}

/** 主桌宠只接收通知所需的版本。快照与下载安装仍由控制台调用。 */
export async function listenForAppUpdateNotice(
	onState: (state: AppUpdateNoticeState) => void,
): Promise<() => void> {
	if (import.meta.env.DEV && isAppUpdatePreview()) {
		onState({ version: PREVIEW_UPDATE.version, shown: false });
	}
	if (!import.meta.env.PROD || !isTauriRuntime()) return () => {};
	const unlisten = await listen<AppUpdateNoticeState>("app-update-notice-state", ({ payload }) => {
		if (typeof payload?.shown !== "boolean") return;
		if (payload.version === null || typeof payload.version === "string") onState(payload);
	});
	try {
		// 注册先于读取，主窗重建或较晚挂载也能收到宿主已有的候选。
		await emit("app-update-notice", { kind: "sync" });
	} catch (error) {
		unlisten();
		throw error;
	}
	return unlisten;
}

export async function markAppUpdateNotice(kind: "shown" | "viewed", version: string): Promise<void> {
	if (import.meta.env.PROD && isTauriRuntime()) {
		await emit("app-update-notice", { kind, version });
	}
}
