import {
	isPetChatTurnSettledPayload,
	isPetQuickTurnSettledPayload,
	listenToPetChatTurnSettled,
	listenToPetQuickTurnSettled,
	type PetChatTurnSettledPayload,
} from "../chat/pet-quick-turn-events";
import {
	createPetDesktopReplyBubbleController,
	type PetDesktopReplyBubble,
	type PetDesktopReplyBubbleController,
} from "../chat/pet-desktop-reply-bubble";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { isTauriRuntime } from "../shell/runtime-environment";
import {
	tauriPetVisibilityReasonController,
	type PetPresenceSnapshot,
} from "../shell/pet-visibility-reason";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS } from "../state/pet-preferences-types";
import type { HostedPetTurnSettledListener } from "./hosted-chat-pet-projection";
import type { PetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";

type SettledListener = (handler: (payload: unknown) => void) => Promise<() => void>;

/**
 * ZP-2026-0076 Wave 3: main-window wiring for the desktop reply bubble.
 *
 * The controller owns dedup / expiry / summary rules; this surface only
 * projects the active bubble into a minimal DOM host and routes clicks to the
 * full chat window with a locate target. Window layout is notified after the
 * content is mounted so it can position the measured bubble beside the pet.
 *
 * ZP-2026-0194: settled full chat turns arrive on their own event. They share
 * the bubble but stay out of the quick reply expression pairing, and are shown
 * only while the desktop pet is visible with the chat window collapsed. That
 * is re-checked right before showing, because the reply was written while the
 * user could still hide the pet or reopen the chat window.
 */
export interface AttachDesktopReplyBubbleSurfaceOptions {
	preferencesService: Pick<PetPreferencesRepositoryService, "getSnapshot" | "subscribe">;
	openChat?: (target: { sessionId: string; messageId: string | undefined }) => void;
	onBubbleVisibilityChange?: (host: HTMLElement | null) => void;
	onInteractiveOverlayChange?: (element: HTMLElement | null) => void;
	listen?: SettledListener;
	/** Listens for settled full chat turns; defaults to the authenticated native relay. */
	listenChatTurn?: SettledListener;
	listenHosted?: (handler: HostedPetTurnSettledListener) => () => void;
	/** Reads the desktop presence right before a full chat bubble is shown; defaults to the native snapshot. */
	readPresenceSnapshot?: () => Promise<PetPresenceSnapshot | null>;
	/** Subscribes to main window visibility; a hidden desktop drops its full chat bubble. */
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
	listen = (handler) => listenToPetQuickTurnSettled((payload) => handler(payload)),
	listenChatTurn = (handler) => listenToPetChatTurnSettled((payload) => handler(payload)),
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
	const unlisteners: Array<() => void> = [];
	// Numbering arrivals keeps an older full chat reply from replacing a newer one
	// when their presence reads resolve out of order.
	let latestChatTurn = 0;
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
			if (controller.getActive()?.origin === "full-chat" || listenHosted) controller.dismiss();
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

	function handleSettled(payload: unknown): void {
		if (detached || !activeSuiteId || !isPetQuickTurnSettledPayload(payload) || payload.suiteId !== activeSuiteId) {
			return;
		}
		if (quickReplyExpressionLifecycle && !quickReplyExpressionLifecycle.canOfferBubble(payload)) return;
		controller.offer(payload);
	}

	function isCurrentSuiteReply(payload: unknown): payload is PetChatTurnSettledPayload {
		return Boolean(activeSuiteId) && isPetChatTurnSettledPayload(payload) && payload.suiteId === activeSuiteId;
	}

	async function isDesktopShowing(): Promise<boolean> {
		try {
			const snapshot = await readPresenceSnapshot();
			return snapshot?.mainWindowVisible === true && !snapshot.chatWindowOpen;
		} catch {
			return false;
		}
	}

	async function handleChatTurnSettled(payload: unknown): Promise<void> {
		const sequence = ++latestChatTurn;
		if (detached || !isCurrentSuiteReply(payload)) return;
		if (!(await isDesktopShowing())) return;
		if (detached || sequence !== latestChatTurn || !isCurrentSuiteReply(payload)) return;
		controller.offer(payload, "full-chat");
	}

	const detachHosted = listenHosted?.(async (payload, origin, presentReaction) => {
		if (detached || !activeSuiteId || payload.suiteId !== activeSuiteId) return;
		const sequence = ++latestChatTurn;
		const visibilityEpoch = desktopVisibilityEpoch;
		if (!(await isDesktopShowing())) return;
		if (detached || payload.suiteId !== activeSuiteId || sequence !== latestChatTurn
			|| visibilityEpoch !== desktopVisibilityEpoch || payload.settledAt + getTtlMs() <= Date.now()) return;
		if (origin === "quick-input" && quickReplyExpressionLifecycle && !quickReplyExpressionLifecycle.canOfferBubble(payload)) return;
		presentReaction();
		controller.offer(payload, origin);
	});

	function listenFor(settled: SettledListener, handler: (payload: unknown) => void, source: string): void {
		void settled(handler).then((stop) => {
			if (detached) {
				stop();
				return;
			}
			unlisteners.push(stop);
		}).catch((error) => {
			recordRendererDiagnostic({
				surface: "main",
				category: "desktop-reply-bubble-listen",
				severity: "warn",
				message: `failed to listen for ${source} settled events`,
				error,
			});
		});
	}

	listenFor(listen, handleSettled, "quick turn");
	listenFor(listenChatTurn, (payload) => {
		void handleChatTurnSettled(payload);
	}, "full chat turn");

	ownerDocument.body.appendChild(host);
	onInteractiveOverlayChange?.(host);

	return () => {
		detached = true;
		unsubscribePreferences();
		unsubscribePetVisibility?.();
		detachHosted?.();
		for (const unlisten of unlisteners) unlisten();
		unlisteners.length = 0;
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
