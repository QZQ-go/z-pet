import { isTauriRuntime } from "../shell/runtime-environment";
import type { AppUpdateAdapter } from "./app-update-service";

/** 仅供本地浏览器验收。刷新即重置，桌面实例由真实宿主决定更新能力。 */
export function isAppUpdatePreview(): boolean {
	return import.meta.env.DEV && typeof window !== "undefined" && !isTauriRuntime()
		&& new URLSearchParams(window.location.search).get("updatePreview") === "available";
}

export const PREVIEW_UPDATE = {
	version: "0.3.1",
	notes: "小 Z 学会了扑蝴蝶，还能在待机时伸个懒腰。\n更新后会保留你当前使用的桌宠。",
};

export function createPreviewUpdateAdapter(): AppUpdateAdapter {
	return {
		supported: true,
		loadSnapshot: async () => ({ status: "available", available: PREVIEW_UPDATE, autoCheckEnabled: true }),
		check: async () => ({ status: "available", available: PREVIEW_UPDATE }),
		async download(_update, onProgress) {
			for (let downloaded = 1; downloaded <= 10; downloaded++) {
				await new Promise(resolve => setTimeout(resolve, 180));
				onProgress({ downloaded, total: 10 });
			}
		},
		async install() {
			throw { code: "update-busy", message: "演示任务正在运行", retryable: true };
		},
	};
}
