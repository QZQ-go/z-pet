import {
	createPetDesktopReplyBubbleController,
	type PetDesktopReplyBubble,
	type PetDesktopReplyBubbleController,
} from "../chat/pet-desktop-reply-bubble";
import { isTauriRuntime } from "../shell/runtime-environment";
import {
	tauriPetVisibilityReasonController,
	type PetPresenceSnapshot,
} from "../shell/pet-visibility-reason";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS } from "../state/pet-preferences-types";
import type { HostedPetActivityListener, HostedPetTurnSettledListener } from "./hosted-chat-pet-projection";
import { createQuickReplyPlayback } from "./quick-reply-playback";
import { initialSpeechWidth, type SetReplyBubble } from "./reply-bubble-placement";
import { createDesktopPetActivity } from "./desktop-pet-activity";
import type { PetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";
import { canUsePetOverlayDevFixtures } from "./window-mode";
import { createPetOverlayDemoReplyPayload } from "./pet-overlay-demo-reply";

/**
 * ZP-2026-0076 Wave 3: main-window wiring for the desktop reply bubble.
 *
 * The controller owns dedup / expiry / summary rules; this surface only
 * projects the active bubble into a minimal DOM host and routes clicks to the
 * full chat window with a locate target. Window layout is notified after the
 * content is mounted so it can position the measured bubble beside the pet.
 *
 * The host projects settled turns from both chat entry points. The surface
 * checks that the pet is still visible with the chat window collapsed before
 * showing a bubble. Only quick replies take part in expression pairing.
 */
export interface AttachDesktopReplyBubbleSurfaceOptions {
	preferencesService: Pick<PetPreferencesRepositoryService, "getSnapshot" | "subscribe">;
	openChat?: (target: { suiteId?: string; sessionId: string; messageId: string | undefined }) => void;
	onBubbleVisibilityChange?: SetReplyBubble;
	onInteractiveOverlayChange?: (element: HTMLElement | null) => void;
	listenHosted?: (onSettled: HostedPetTurnSettledListener, onActivity: HostedPetActivityListener) => () => void;
	/** Reads the desktop presence right before a bubble is shown. */
	readPresenceSnapshot?: () => Promise<PetPresenceSnapshot | null>;
	/** Subscribes to main window visibility and dismisses the bubble when the pet is hidden. */
	onPetVisibilityChanged?: (listener: (visible: boolean) => void) => () => void;
	createController?: () => PetDesktopReplyBubbleController;
	quickReplyExpressionLifecycle?: PetQuickReplyExpressionLifecycle;
	ownerDocument?: Document;
}

const BUBBLE_HOST_CLASS = "pet-reply-bubble-host pet-speech-bubble";

export function attachDesktopReplyBubbleSurface({
	preferencesService,
	openChat,
	onBubbleVisibilityChange,
	onInteractiveOverlayChange,
	listenHosted,
	readPresenceSnapshot = () => (isTauriRuntime()
		? tauriPetVisibilityReasonController.readPresenceSnapshot()
		: Promise.resolve(null)),
	onPetVisibilityChanged,
	createController,
	quickReplyExpressionLifecycle,
	ownerDocument = document,
}: AttachDesktopReplyBubbleSurfaceOptions): () => void {
	let detached = false;
	let pointerInside = false;
	// Presence reads may resolve out of order.
	let latestQuick = 0;
	let latestBackground = 0;
	let playback: ReturnType<typeof createQuickReplyPlayback> | undefined;
	let desktopVisibilityEpoch = 0;

	const host = ownerDocument.createElement("div");
	host.className = BUBBLE_HOST_CLASS;
	host.setAttribute("data-pet-reply-bubble-host", "");
	host.setAttribute("role", "status");
	host.setAttribute("aria-live", "polite");
	host.setAttribute("aria-atomic", "true");
	host.hidden = true;

	const activity = createDesktopPetActivity({
		host, isDesktopShowing,
		hasReply: () => Boolean(controller.getActive()),
		onVisibilityChange(element) {
			// Native click-through uses overlay geometry independently of CSS.
			if (element) onInteractiveOverlayChange?.(null);
			onBubbleVisibilityChange?.(element);
		},
	});

	/**
	 * ZP-2026-0229: the pose of the paragraph is applied first, so the sprite
	 * settles before the face anchor is sampled. Placement then waits for the
	 * flip and types the first glyph only when the tail already points at the face.
	 */
	async function placeSegment(current: ReturnType<typeof createQuickReplyPlayback>) {
		const bubble = controller.getActive();
		if (!bubble) return;
		const prepared = bubble.origin === "quick-input"
			? quickReplyExpressionLifecycle?.prepareSpeechSegment(bubble, current.currentSegment())
			: undefined;
		if (prepared) {
			await prepared;
			if (detached || playback !== current) return;
		}
		if (onBubbleVisibilityChange) onBubbleVisibilityChange(host, current);
		else {
			current.measure(ownerDocument.documentElement.clientWidth);
			current.play();
		}
	}

	function show(bubble: PetDesktopReplyBubble): void {
		activity.yieldToReply();
		renderBubble(host, bubble);
		onInteractiveOverlayChange?.(host);
		let created: ReturnType<typeof createQuickReplyPlayback> | undefined;
		if (bubble.speech) {
			created = createQuickReplyPlayback({
				host, ...bubble.speech, truncated: bubble.truncated,
				onNext: () => void placeSegment(created!),
				onEnd: () => controller.dismiss(),
			});
			playback = created;
			created.checkFirstParagraphBudget(() => initialSpeechWidth(ownerDocument.querySelector("#app") ?? ownerDocument.body));
		}
		// Accepting the reply occupies the pet and fixes the pose of the first paragraph.
		if (bubble.origin === "quick-input") quickReplyExpressionLifecycle?.onBubbleShown(bubble, created?.plan);
		if (created) void placeSegment(created);
		else onBubbleVisibilityChange?.(host);
		syncReading();
	}

	const getTtlMs = () =>
		(preferencesService.getSnapshot()?.replyBubbleDurationSeconds ?? DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS) * 1_000;
	const controller = createController
		? createController()
		: createPetDesktopReplyBubbleController({
				getTtlMs,
				onBubbleShown: show,
				onBubbleReplaced: show,
				onBubbleDismissed: (bubble, reason) => {
					playback?.dispose();
					playback = undefined;
					if (bubble.origin === "quick-input") quickReplyExpressionLifecycle?.onBubbleDismissed(bubble);
					if (reason === "superseded") return;
					pointerInside = false;
					host.removeAttribute("data-pet-overlay-hover");
					renderBubble(host, undefined);
					onBubbleVisibilityChange?.(null);
					activity.resume();
				},
				onOpenChat: (target) => openChat?.(target),
			});
	const unbindBubbleDismiss = quickReplyExpressionLifecycle?.bindBubbleDismiss(() => controller.dismiss());
	let activeSuiteId = preferencesService.getSnapshot()?.suiteLibrary.activeSuiteId;
	let overlayDemoSequence = 0;
	const overlayDemoEnabled = canUsePetOverlayDevFixtures();
	const showOverlayDemoReply = (): void => {
		controller.offer(
			createPetOverlayDemoReplyPayload(Date.now(), activeSuiteId, ++overlayDemoSequence),
			"full-chat",
		);
	};
	const handleOverlayDemoKeyDown = (event: KeyboardEvent): void => {
		if (!overlayDemoEnabled || !event.altKey || !event.shiftKey || event.code !== "KeyR") return;
		if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable='true']")) return;
		event.preventDefault();
		showOverlayDemoReply();
	};
	if (overlayDemoEnabled) {
		window.addEventListener("keydown", handleOverlayDemoKeyDown);
		const demoUrl = new URL(window.location.href);
		if (demoUrl.searchParams.get("petOverlayDemoReply") === "1") {
			demoUrl.searchParams.delete("petOverlayDemoReply");
			window.history.replaceState(window.history.state, "", demoUrl);
			window.setTimeout(showOverlayDemoReply, 0);
		}
	}

	const unsubscribePreferences = preferencesService.subscribe(({ suiteLibrary }) => {
		if (suiteLibrary.activeSuiteId === activeSuiteId) return;
		activeSuiteId = suiteLibrary.activeSuiteId;
		desktopVisibilityEpoch++;
		activity.update(undefined);
		controller.dismiss();
		quickReplyExpressionLifecycle?.onSuiteChanged(activeSuiteId);
	});

	const unsubscribePetVisibility = onPetVisibilityChanged?.((visible) => {
		activity.setVisible(visible);
		// A hidden desktop must not replay this reminder when the pet returns.
		if (!visible) {
			desktopVisibilityEpoch++;
			controller.dismiss();
		}
	});

	// macOS may report a hit on an unfocused WebView only via cursor polling.
	function syncReading(): void {
		if (!controller.getActive()) return;
		const reading = pointerInside || host.hasAttribute("data-pet-overlay-hover")
			|| (ownerDocument.hasFocus() && host.contains(ownerDocument.activeElement));
		// The transparent action row is only a hit target while it is visible.
		host.querySelector(".pet-reply-bubble__actions")?.toggleAttribute("data-pet-overlay-hit-extend", reading);
		if (playback) playback.setReading(reading);
		else controller.setReading(reading);
		if (reading) host.removeAttribute("data-pet-revealing");
	}
	host.addEventListener("pointerenter", () => { pointerInside = true; syncReading(); });
	host.addEventListener("pointerleave", () => { pointerInside = false; syncReading(); });
	host.addEventListener("focusin", syncReading);
	host.addEventListener("focusout", () => queueMicrotask(syncReading));
	ownerDocument.defaultView?.addEventListener("focus", syncReading);
	ownerDocument.defaultView?.addEventListener("blur", syncReading);
	const hover = new MutationObserver(syncReading);
	hover.observe(host, { attributes: true, attributeFilter: ["data-pet-overlay-hover"] });

	host.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			controller.dismiss();
		}
	});

	host.addEventListener("click", (event) => {
		const bubble = controller.getActive();
		if (!bubble) return;
		if (event.target instanceof Element && event.target.closest("[data-pet-reply-bubble-close]")) {
			controller.dismiss();
			return;
		}
		if (!(event.target instanceof Element) || !event.target.closest("[data-pet-reply-bubble-open]")) return;
		controller.openActive();
		controller.dismiss();
	});

	async function isDesktopShowing(): Promise<boolean | undefined> {
		try {
			const snapshot = await readPresenceSnapshot();
			if (snapshot?.mainWindowVisible == null) return undefined;
			return snapshot.mainWindowVisible && !snapshot.chatWindowOpen && snapshot.visibilityReason === "visible";
		} catch {
			return undefined;
		}
	}

	const detachHosted = listenHosted?.(async (payload, origin, presentReaction) => {
		if (detached || !activeSuiteId || payload.suiteId !== activeSuiteId) return;
		// A background completion can still be found through unread history.
		// It must never invalidate a pending quick read or steal a spoken target.
		const quick = origin === "quick-input";
		if (!quick && playback) return;
		const sequence = quick ? ++latestQuick : ++latestBackground;
		if (quick) latestBackground++;
		const visibilityEpoch = desktopVisibilityEpoch;
		if (!(await isDesktopShowing())) return;
		if (detached || payload.suiteId !== activeSuiteId || visibilityEpoch !== desktopVisibilityEpoch
			|| payload.settledAt + getTtlMs() <= Date.now()) return;
		if (quick) {
			if (sequence !== latestQuick || quickReplyExpressionLifecycle?.canOfferBubble(payload) === false) return;
		} else if (sequence !== latestBackground || playback) return;
		if (controller.offer(payload, origin)) presentReaction();
	}, (next) => {
		if (!detached && (!next || next.suiteId === activeSuiteId)) activity.update(next);
	});

	ownerDocument.body.appendChild(host);
	onInteractiveOverlayChange?.(host);

	return () => {
		detached = true;
		hover.disconnect();
		ownerDocument.defaultView?.removeEventListener("focus", syncReading);
		ownerDocument.defaultView?.removeEventListener("blur", syncReading);
		activity.update(undefined);
		unsubscribePreferences();
		if (overlayDemoEnabled) window.removeEventListener("keydown", handleOverlayDemoKeyDown);
		unsubscribePetVisibility?.();
		detachHosted?.();
		controller.dispose();
		unbindBubbleDismiss?.();
		quickReplyExpressionLifecycle?.dispose();
		onInteractiveOverlayChange?.(null);
		host.remove();
	};
}

const CLOSE_ICON_PATH = "M5.5 5.5 L18.5 18.5 M18.5 5.5 L5.5 18.5";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/* 贴纸式 ×：同一 path 画两遍，深色粗描边垫底、白色字形压上，锐利边缘在
   任意桌面背景上都干净（文字 glyph + 模糊光晕在白底会糊成灰渍）。 */
export function createBubbleCloseIcon(ownerDocument: Document): SVGSVGElement {
	const icon = ownerDocument.createElementNS(SVG_NAMESPACE, "svg");
	icon.setAttribute("viewBox", "0 0 24 24");
	icon.setAttribute("width", "18");
	icon.setAttribute("height", "18");
	icon.setAttribute("aria-hidden", "true");
	for (const className of ["pet-reply-bubble__close-outline", "pet-reply-bubble__close-glyph"]) {
		const path = ownerDocument.createElementNS(SVG_NAMESPACE, "path");
		path.setAttribute("class", className);
		path.setAttribute("d", CLOSE_ICON_PATH);
		icon.append(path);
	}
	return icon;
}

function renderBubble(host: HTMLElement, bubble: PetDesktopReplyBubble | undefined): void {
	host.removeAttribute("data-pet-revealing");
	if (!bubble) {
		host.hidden = true;
		host.replaceChildren();
		delete host.dataset.petReplyBubbleOutcome;
		return;
	}

	host.hidden = false;
	host.dataset.petReplyBubbleOutcome = bubble.outcome;
	const text = host.ownerDocument.createElement("span");
	text.className = "pet-reply-bubble__text";
	const open = host.ownerDocument.createElement("button");
	open.type = "button";
	open.className = "pet-reply-bubble__open";
	open.dataset.petReplyBubbleOpen = "true";
	open.setAttribute("aria-description", "打开聊天并定位到这条消息");
	if (bubble.outcome !== "completed") {
		const status = host.ownerDocument.createElement("span");
		status.className = "pet-reply-bubble__status";
		status.textContent = bubble.statusLabel;
		open.append(status);
		text.textContent = bubble.outcome === "failed" ? "打开聊天查看原因或重试" : "打开聊天查看记录";
	} else if (bubble.speech) {
		text.setAttribute("aria-hidden", "true");
	} else if (bubble.summary) {
		open.setAttribute("aria-label", bubble.summary);
		text.setAttribute("aria-hidden", "true");
		renderSpeech(host, text, bubble.summary);
	} else {
		text.textContent = "打开聊天查看完整内容。";
	}
	open.append(text);
	if (bubble.outcome === "completed" && (bubble.summary || bubble.speech)) {
		const more = host.ownerDocument.createElement("span");
		more.dataset.petReplyBubbleMore = bubble.truncated ? "truncated" : "auto";
		more.textContent = "查看完整回复";
		more.setAttribute("aria-hidden", "true");
		more.hidden = Boolean(bubble.speech) || !bubble.truncated;
		open.append(more);
	}
	const close = host.ownerDocument.createElement("button");
	close.type = "button";
	close.className = "pet-reply-bubble__close";
	close.setAttribute("aria-label", "关闭气泡");
	close.dataset.petReplyBubbleClose = "true";
	close.append(createBubbleCloseIcon(host.ownerDocument));
	const actions = host.ownerDocument.createElement("div");
	actions.className = "pet-reply-bubble__actions";
	actions.append(close);
	host.replaceChildren(open, actions);
}

/** Lay out and announce the entire preview once. Only the ink fades in. */
function renderSpeech(host: HTMLElement, text: HTMLElement, summary: string): void {
	const motion = host.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: no-preference)");
	if (!motion?.matches) {
		text.textContent = summary;
		return;
	}
	let elapsed = 0;
	const beats = Array.from(new Intl.Segmenter().segment(summary), ({ segment }) => {
		const start = elapsed;
		elapsed += /[。！？!?…]/u.test(segment) ? 140 : /[，、,；：]/u.test(segment) ? 85 : 38;
		return { segment, start };
	});
	// Keep most of even the shortest configured lifetime available for reading.
	const speed = Math.min(1, 1400 / elapsed);
	for (const { segment, start } of beats) {
		const glyph = text.ownerDocument.createElement("span");
		glyph.textContent = segment;
		glyph.style.animationDelay = Math.round(start * speed) + "ms";
		text.append(glyph);
	}
	host.setAttribute("data-pet-revealing", "");
}
