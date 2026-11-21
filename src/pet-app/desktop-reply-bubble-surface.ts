import {
	isPetQuickTurnSettledPayload,
	listenToPetQuickTurnSettled,
	type PetQuickTurnSettledPayload,
} from "../chat/pet-quick-turn-events";
import {
	createPetDesktopReplyBubbleController,
	type PetDesktopReplyBubble,
	type PetDesktopReplyBubbleController,
} from "../chat/pet-desktop-reply-bubble";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";

/**
 * ZP-2026-0076 Wave 3: main-window wiring for the desktop reply bubble.
 *
 * The controller owns dedup / expiry / summary rules; this surface only
 * projects the active bubble into a minimal DOM host and routes clicks to the
 * full chat window with a locate target. Window layout is notified after the
 * content is mounted so it can position the measured bubble beside the pet.
 */
export interface AttachDesktopReplyBubbleSurfaceOptions {
	openChat?: (target: { sessionId: string; messageId: string | undefined }) => void;
	getTtlMs?: () => number;
	onBubbleVisibilityChange?: (host: HTMLElement | null) => void;
	onInteractiveOverlayChange?: (element: HTMLElement | null) => void;
	listen?: (handler: (payload: unknown) => void) => Promise<() => void>;
	createController?: () => PetDesktopReplyBubbleController;
	ownerDocument?: Document;
}

const BUBBLE_HOST_CLASS = "pet-reply-bubble-host";

export function attachDesktopReplyBubbleSurface({
	openChat,
	getTtlMs,
	onBubbleVisibilityChange,
	onInteractiveOverlayChange,
	listen = (handler) => listenToPetQuickTurnSettled((payload) => handler(payload)),
	createController,
	ownerDocument = document,
}: AttachDesktopReplyBubbleSurfaceOptions = {}): () => void {
	let detached = false;
	let unlisten: (() => void) | undefined;

	const host = ownerDocument.createElement("div");
	host.className = BUBBLE_HOST_CLASS;
	host.setAttribute("data-pet-reply-bubble-host", "");
	host.setAttribute("role", "status");
	host.setAttribute("aria-live", "polite");
	host.hidden = true;

	function show(bubble: PetDesktopReplyBubble): void {
		renderBubble(host, bubble);
		onBubbleVisibilityChange?.(host);
	}

	const controller = createController
		? createController()
		: createPetDesktopReplyBubbleController({
				getTtlMs,
				onBubbleShown: show,
				onBubbleReplaced: show,
				onBubbleDismissed: (_bubble, reason) => {
					if (reason === "superseded") return;
					renderBubble(host, undefined);
					onBubbleVisibilityChange?.(null);
				},
				onOpenChat: (target) => openChat?.(target),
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
		if (detached || !isPetQuickTurnSettledPayload(payload)) {
			return;
		}
		controller.offer(payload as PetQuickTurnSettledPayload);
	}

	void listen(handleSettled).then((stop) => {
		if (detached) {
			stop();
			return;
		}
		unlisten = stop;
	}).catch((error) => {
		recordRendererDiagnostic({
			surface: "main",
			category: "desktop-reply-bubble-listen",
			severity: "warn",
			message: "failed to listen for quick turn settled events",
			error,
		});
	});

	ownerDocument.body.appendChild(host);
	onInteractiveOverlayChange?.(host);

	return () => {
		detached = true;
		unlisten?.();
		controller.dispose();
		onInteractiveOverlayChange?.(null);
		host.remove();
	};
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
	close.textContent = "×";
	host.replaceChildren(open, close);
}
