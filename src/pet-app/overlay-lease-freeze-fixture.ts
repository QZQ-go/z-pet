import { canUsePetOverlayDevFixtures } from "./window-mode";

/**
 * ZP-2026-0212 开发夹具：到达 `VITE_ZPET_OVERLAY_LEASE_FREEZE_MS` 后冻结覆盖层穿透租约的
 * 所有续期，让页面在不重载、不崩溃的前提下模拟"停止响应"，用来在真实桌面上测宿主
 * 看门狗的到期恢复。只在隔离开发实例下生效；返回的谓词在冻结后恒为 false。
 */
export function startOverlayLeaseFreezeFixture(onFrozen: () => void, signal?: AbortSignal): () => boolean {
	if (!canUsePetOverlayDevFixtures()) return () => true;
	const raw = import.meta.env.VITE_ZPET_OVERLAY_LEASE_FREEZE_MS;
	if (!raw) return () => true;
	const delayMs = Number(raw);
	if (!Number.isFinite(delayMs) || delayMs <= 0) return () => true;

	let frozen = false;
	const timer = window.setTimeout(() => {
		frozen = true;
		onFrozen();
	}, delayMs);
	signal?.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
	return () => !frozen;
}
