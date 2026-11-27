import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../pet-app/runtime-environment";

/**
 * ZP-2026-0181：用户 profile 里 renderer 需要的非敏感位置，由原生解析。
 *
 * canonical user data 在 `~/.zpet/data`（隔离 profile 在其对应目录），前端不再从
 * Tauri 的 AppData 推导任何路径。这里只拿到路径字符串，不读取文件；凭据、助理
 * 私有数据与工作区不会经此暴露。
 */
export interface UserProfilePaths {
	/** AI 设置 store 文件；plugin-store 以这个绝对路径打开。 */
	settingsStorePath: string;
}

export type UserProfilePathsLoader = () => Promise<UserProfilePaths>;

let cached: Promise<UserProfilePaths> | undefined;

/** 同一 WebView 内复用一次解析结果；路径只取决于进程环境，运行期不会变化。 */
export function loadUserProfilePaths(): Promise<UserProfilePaths> {
	if (!isTauriRuntime()) {
		return Promise.reject(new Error("user profile paths require the desktop runtime"));
	}
	return (cached ??= invoke<UserProfilePaths>("user_profile_paths"));
}
