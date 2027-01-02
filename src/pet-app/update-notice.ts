import { ArrowUp, createElement, X } from "lucide";
import { PET_FLIP_TRANSITION_CLASS } from "../runtime/pet-runtime-contract";
import { openPetConsoleWindow } from "../shell/pet-console-window";
import { tauriPetVisibilityReasonController } from "../shell/pet-visibility-reason";
import { isTauriRuntime } from "../shell/runtime-environment";
import { listenForAppUpdateNotice, markAppUpdateNotice, type AppUpdateNoticeState } from "../update/app-update-notice";
import { readMenuVisualBounds } from "./control-surface-menu";
import { resolvePetLayoutContract } from "./layout";
import type { MountedPetAppElements } from "./mounted-elements";

// A newly shown desktop window can lag its WebView during startup.
const RETRY_DELAYS = [1_000, 4_000];

function createNotice(dismiss: () => void) {
	const bar = document.createElement("div");
	bar.className = "pet-update-notice";
	bar.dataset.petOverlayHit = "pill";
	bar.setAttribute("role", "status");
	const view = document.createElement("button");
	view.type = "button";
	view.className = "pet-update-notice__view";
	const action = document.createElement("strong");
	action.textContent = "查看";
	view.append(createElement(ArrowUp, { "aria-hidden": "true" }), "z-pet 有新版本", action);
	view.addEventListener("click", () => {
		dismiss();
		void openPetConsoleWindow({ section: "app-update" });
	});
	const close = document.createElement("button");
	close.type = "button";
	close.className = "pet-update-notice__dismiss";
	close.setAttribute("aria-label", "关闭更新提醒");
	close.append(createElement(X, { "aria-hidden": "true" }));
	close.addEventListener("click", dismiss);
	bar.append(view, close);
	return bar;
}

function startReading(bar: HTMLElement, dismiss: () => void) {
	let remaining = 8_000;
	let started = 0;
	let timer: number | undefined;
	function sync() {
		const paused = bar.hasAttribute("data-pet-overlay-hover") || (document.hasFocus() && bar.contains(document.activeElement));
		if (paused && timer !== undefined) {
			window.clearTimeout(timer);
			timer = undefined;
			remaining -= performance.now() - started;
		} else if (!paused && timer === undefined) {
			started = performance.now();
			timer = window.setTimeout(dismiss, remaining);
		}
	}
	function escape(event: KeyboardEvent) {
		if (event.key === "Escape" && !event.defaultPrevented) {
			event.preventDefault();
			dismiss();
		}
	}
	// Background WebViews can receive only the native hit sample, without DOM hover.
	const hover = new MutationObserver(sync);
	hover.observe(bar, { attributeFilter: ["data-pet-overlay-hover"] });
	window.addEventListener("focus", sync, true);
	window.addEventListener("blur", sync, true);
	window.addEventListener("keydown", escape);
	sync();
	return () => {
		window.clearTimeout(timer);
		hover.disconnect();
		window.removeEventListener("focus", sync, true);
		window.removeEventListener("blur", sync, true);
		window.removeEventListener("keydown", escape);
	};
}

async function desktopShowing() {
	if (!isTauriRuntime()) return true;
	const presence = await tauriPetVisibilityReasonController.readPresenceSnapshot().catch(() => undefined);
	return presence?.mainWindowVisible && !presence.chatWindowOpen && presence.visibilityReason === "visible";
}

export function attachPetUpdateNotice(
	{ stage, card, contextMenu, resizeOverlay, hoverActions }: MountedPetAppElements,
	overlays: Set<HTMLElement>, occupied: () => boolean,
) {
	const shown = new Set<string>();
	let version: string | null = null;
	let disposed = false;
	let attempt = 0;
	let waiting: number | undefined;
	let presenceRetries = 0;
	let subscriptionTimer: number | undefined;
	let unsubscribe: (() => void) | undefined;
	let stopReading: (() => void) | undefined;
	const bar = createNotice(dismiss);
	const observer = new MutationObserver(refresh);

	function cancelPending() {
		++attempt;
		presenceRetries = 0;
		window.clearTimeout(waiting);
		waiting = undefined;
	}

	function idle() {
		if (document.hidden || occupied() || !stage.isConnected || !stage.classList.contains("pet--idle")) return false;
		if (stage.hasAttribute("data-pet-pressed") || stage.hasAttribute("data-pet-resize-handoff")) return false;
		if (!contextMenu.hidden || !resizeOverlay.hidden || !hoverActions.hidden) return false;
		if (card.classList.contains(PET_FLIP_TRANSITION_CLASS) || !card.getBoundingClientRect().width) return false;
		const image = card.querySelector<HTMLImageElement>('[data-pet-face-visibility="visible"] .pet-image');
		return !!image?.naturalWidth && !resizeOverlay.hasAttribute("data-visual-geometry-pending");
	}

	function position() {
		const scale = Number(stage.style.getPropertyValue("--pet-scale")) || 1;
		const pet = readMenuVisualBounds(card, resolvePetLayoutContract(scale, false), scale);
		// Even the minimum small window has a 36px margin. Keep its native frame fixed.
		const below = pet.y < 36 && window.innerHeight - pet.y - pet.height >= 36;
		const room = below ? window.innerHeight - pet.y - pet.height : pet.y;
		bar.toggleAttribute("data-compact", room < 50);
		const { width, height } = bar.getBoundingClientRect();
		const left = pet.x + (pet.width - width) / 2;
		const top = below ? pet.y + pet.height + 4 : pet.y - height - 4;
		bar.style.left = Math.max(4, Math.min(left, window.innerWidth - width - 4)) + "px";
		bar.style.top = Math.max(4, Math.min(top, window.innerHeight - height - 4)) + "px";
	}

	function dismiss() {
		version = null;
		cancelPending();
		observer.disconnect();
		window.removeEventListener("resize", refresh);
		card.removeEventListener("load", refresh, true);
		stopReading?.();
		stopReading = undefined;
		overlays.delete(bar);
		bar.removeAttribute("data-pet-overlay-hover");
		bar.remove();
	}

	function refresh() {
		if (!version) return;
		if (!idle()) {
			if (stopReading) dismiss();
			else cancelPending();
			return;
		}
		if (stopReading) return position();
		if (waiting !== undefined) return;
		// Allow input and pose handoffs to settle before checking native presence.
		const current = attempt;
		waiting = window.setTimeout(async () => {
			const visible = await desktopShowing();
			if (current !== attempt) return;
			waiting = undefined;
			if (!version || !idle()) return;
			if (!visible) {
				if (presenceRetries < RETRY_DELAYS.length) {
					presenceRetries++;
					refresh();
				}
				return;
			}
			document.body.append(bar);
			position();
			overlays.add(bar);
			stopReading = startReading(bar, dismiss);
			shown.add(version);
			void markAppUpdateNotice("shown", version).catch(() => {});
		}, RETRY_DELAYS[presenceRetries - 1] ?? 250);
	}

	function onState(state: AppUpdateNoticeState) {
		if (disposed) return;
		if (state.version && state.shown) shown.add(state.version);
		if (state.version === version && (stopReading || !state.shown)) return;
		dismiss();
		if (!state.version || shown.has(state.version)) return;
		version = state.version;
		// Watch only while a candidate is pending or on screen. The guide's progress
		// row stays on the stage between lines and disappears when the guide ends.
		// The animation driver writes --pet-idle-transform to stage.style every frame.
		// The root receives the same calibrated bounds without the breathing transform.
		observer.observe(stage, { childList: true, attributeFilter: ["class", "data-pet-pressed", "data-pet-resize-handoff"] });
		const root = stage.closest("#app");
		if (root) observer.observe(root, { attributeFilter: ["style"] });
		observer.observe(card, { attributeFilter: ["class"] });
		observer.observe(resizeOverlay, { attributeFilter: ["hidden", "data-visual-geometry-pending"] });
		observer.observe(contextMenu, { attributeFilter: ["hidden"] });
		observer.observe(hoverActions, { attributeFilter: ["hidden"] });
		card.addEventListener("load", refresh, true);
		window.addEventListener("resize", refresh);
		refresh();
	}

	async function subscribe(retry: number) {
		try {
			const stop = await listenForAppUpdateNotice(onState);
			if (disposed) stop();
			else unsubscribe = stop;
		} catch {
			if (disposed || retry >= RETRY_DELAYS.length) return;
			subscriptionTimer = window.setTimeout(() => void subscribe(retry + 1), RETRY_DELAYS[retry]);
		}
	}
	void subscribe(0);
	return {
		refresh,
		dispose() {
			disposed = true;
			dismiss();
			window.clearTimeout(subscriptionTimer);
			unsubscribe?.();
		},
	};
}
