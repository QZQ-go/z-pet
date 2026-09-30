import type { PetPreferencesRepositoryService } from "./state/pet-preferences-repository-service";
import type { PetThemePreference } from "./state/pet-preferences-types";

/**
 * ZP-2026-0097.4 共享主题运行时（窗口 UI 侧小 helper）。
 *
 * 契约：
 * - 复用窗口已 mount 的 `PetPreferencesRepositoryService`，不新增主题专用 repository、
 *   存储键或事件；state bootstrap 不反向导入 DOM UI。
 * - 挂载时立即把 `getSnapshot().themePreference` 应用到
 *   `document.documentElement.dataset.petTheme`（`data-pet-theme`）；快照未就绪（null）
 *   保留现有属性，不隐式切回 light。
 * - `subscribe` 只跟随已提交快照（service 在 native commit 确认后才 publish）。
 * - focus / visibility 重新可见时调用 `reload()` 追平其他窗口的提交：失败保留旧主题，
 *   不触发新的持久化提交。
 * - 只设置 `data-pet-theme`，不写 html / body 背景与 `color-scheme`（透明宿主仍透明）。
 * - 返回 dispose：移除订阅与监听，避免窗口卸载后异步回调继续更新 DOM。
 *
 * 挂载次数由装配层保证（每窗口一次）；同一 service 允许服务多个 document，
 * 各自持有独立订阅与清理，互不共享 dispose。
 */

export function mountPetTheme(
	service: PetPreferencesRepositoryService,
	documentRef: Document = document,
): () => void {
	const view = documentRef.defaultView;

	function applyTheme(theme: PetThemePreference): void {
		documentRef.documentElement.dataset.petTheme = theme;
	}

	const initialSnapshot = service.getSnapshot();
	if (initialSnapshot) {
		applyTheme(initialSnapshot.themePreference);
	}

	const unsubscribe = service.subscribe((nextPreferences) => {
		applyTheme(nextPreferences.themePreference);
	});

	function catchUpWithCommittedSnapshot(): void {
		// reload 失败（含 not-ready / storage-failure）由 service 保留最后一次成功快照；
		// 这里吞掉异常，主题维持旧值。
		void service.reload().catch(() => undefined);
	}

	function handleVisibilityChange(): void {
		if (documentRef.visibilityState === "visible") {
			catchUpWithCommittedSnapshot();
		}
	}

	view?.addEventListener("focus", catchUpWithCommittedSnapshot);
	documentRef.addEventListener("visibilitychange", handleVisibilityChange);

	let disposed = false;
	function dispose(): void {
		if (disposed) {
			return;
		}
		disposed = true;
		view?.removeEventListener("focus", catchUpWithCommittedSnapshot);
		documentRef.removeEventListener("visibilitychange", handleVisibilityChange);
		unsubscribe();
	}

	return dispose;
}
