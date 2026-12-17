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
import type { HostedPetTurnSettledListener } from "./hosted-chat-pet-projection";
import type { PetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";
import { isSingleDisplayPetOverlayMode } from "./window-mode";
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
	openChat?: (target: { sessionId: string; messageId: string | undefined }) => void;
	onBubbleVisibilityChange?: (host: HTMLElement | null) => void;
	onInteractiveOverlayChange?: (element: HTMLElement | null) => void;
	listenHosted?: (handler: HostedPetTurnSettledListener) => () => void;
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
	// Presence reads may resolve out of order.
	let latestReply = 0;
	let desktopVisibilityEpoch = 0;

	const host = ownerDocument.createElement("div");
	host.className = BUBBLE_HOST_CLASS;
	host.setAttribute("data-pet-reply-bubble-host", "");
	host.setAttribute("role", "status");
	host.setAttribute("aria-live", "polite");
	host.hidden = true;

	function show(bubble: PetDesktopReplyBubble): void {
		renderBubble(host, bubble);
		if (bubble.origin === "quick-input") quickReplyExpressionLifecycle?.onBubbleShown(bubble);
		onBubbleVisibilityChange?.(host);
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
					if (bubble.origin === "quick-input") quickReplyExpressionLifecycle?.onBubbleDismissed(bubble);
					if (reason === "superseded") return;
					renderBubble(host, undefined);
					onBubbleVisibilityChange?.(null);
				},
				onOpenChat: (target) => openChat?.(target),
			});
	const unbindBubbleDismiss = quickReplyExpressionLifecycle?.bindBubbleDismiss(() => controller.dismiss());
	let activeSuiteId = preferencesService.getSnapshot()?.suiteLibrary.activeSuiteId;
	let overlayDemoSequence = 0;
	const overlayDemoEnabled = import.meta.env.DEV && isSingleDisplayPetOverlayMode();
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
		controller.dismiss();
		quickReplyExpressionLifecycle?.onSuiteChanged(activeSuiteId);
	});

	const unsubscribePetVisibility = onPetVisibilityChanged?.((visible) => {
		// A hidden desktop must not replay this reminder when the pet returns.
		if (!visible) {
			desktopVisibilityEpoch++;
			controller.dismiss();
		}
	});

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
		openChat?.({ sessionId: bubble.sessionId, messageId: bubble.assistantMessageId ?? bubble.userMessageId });
		controller.dismiss();
	});

	async function isDesktopShowing(): Promise<boolean> {
		try {
			const snapshot = await readPresenceSnapshot();
			return snapshot?.mainWindowVisible === true && !snapshot.chatWindowOpen;
		} catch {
			return false;
		}
	}

	const detachHosted = listenHosted?.(async (payload, origin, presentReaction) => {
		if (detached || !activeSuiteId || payload.suiteId !== activeSuiteId) return;
		const sequence = ++latestReply;
		const visibilityEpoch = desktopVisibilityEpoch;
		if (!(await isDesktopShowing())) return;
		if (detached || payload.suiteId !== activeSuiteId || sequence !== latestReply
			|| visibilityEpoch !== desktopVisibilityEpoch || payload.settledAt + getTtlMs() <= Date.now()) return;
		if (origin === "quick-input" && quickReplyExpressionLifecycle && !quickReplyExpressionLifecycle.canOfferBubble(payload)) return;
		presentReaction();
		controller.offer(payload, origin);
	});

	ownerDocument.body.appendChild(host);
	onInteractiveOverlayChange?.(host);

	return () => {
		detached = true;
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
function createCloseIcon(ownerDocument: Document): SVGSVGElement {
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
	text.textContent = bubble.summary || "打开聊天查看完整内容。";
	const open = host.ownerDocument.createElement("button");
	open.type = "button";
	open.className = "pet-reply-bubble__open";
	open.dataset.petReplyBubbleOpen = "true";
	open.setAttribute("aria-description", "打开聊天查看这条回复");
	if (bubble.outcome !== "completed") {
		const status = host.ownerDocument.createElement("span");
		status.className = "pet-reply-bubble__status";
		status.textContent = bubble.statusLabel;
		open.append(status);
	}
	open.append(text);
	const close = host.ownerDocument.createElement("button");
	close.type = "button";
	close.className = "pet-reply-bubble__close";
	close.setAttribute("aria-label", "关闭气泡");
	close.dataset.petReplyBubbleClose = "true";
	close.append(createCloseIcon(host.ownerDocument));
	const actions = host.ownerDocument.createElement("div");
	actions.className = "pet-reply-bubble__actions";
	actions.dataset.petOverlayHitExtend = "true";
	actions.append(close);
	host.replaceChildren(open, actions);
}
