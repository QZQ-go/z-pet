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
 * full chat window with a locate target. The visual placement (interactive
 * overlay layout, window bounds) is the follow-up UI pass.
 */
export interface AttachDesktopReplyBubbleSurfaceOptions {
	openChat?: (target: { sessionId: string; messageId: string | undefined }) => void;
	listen?: (handler: (payload: unknown) => void) => Promise<() => void>;
	createController?: () => PetDesktopReplyBubbleController;
	ownerDocument?: Document;
}

const BUBBLE_HOST_CLASS = "pet-reply-bubble-host";

export function attachDesktopReplyBubbleSurface({
	openChat,
	listen = (handler) => listenToPetQuickTurnSettled((payload) => handler(payload)),
	createController,
	ownerDocument = document,
}: AttachDesktopReplyBubbleSurfaceOptions = {}): () => void {
	let detached = false;
	let unlisten: (() => void) | undefined;

	const host = ownerDocument.createElement("div");
	host.className = BUBBLE_HOST_CLASS;
	host.setAttribute("data-pet-reply-bubble-host", "");
	host.hidden = true;

	const controller = createController
		? createController()
		: createPetDesktopReplyBubbleController({
				onBubbleShown: (bubble) => renderBubble(host, bubble),
				onBubbleReplaced: (bubble) => renderBubble(host, bubble),
				onBubbleDismissed: () => renderBubble(host, undefined),
				onOpenChat: (target) => openChat?.(target),
			});

	host.addEventListener("click", (event) => {
		const bubble = controller.getActive();
		if (!bubble) return;
		if (event.target instanceof Element && event.target.closest("[data-pet-reply-bubble-close]")) {
			controller.dismiss();
			return;
		}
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

	return () => {
		detached = true;
		unlisten?.();
		controller.dispose();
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
	const status = host.ownerDocument.createElement("span");
	status.className = "pet-reply-bubble__status";
	status.textContent = bubble.statusLabel;
	const text = host.ownerDocument.createElement("span");
	text.className = "pet-reply-bubble__text";
	text.textContent = bubble.summary || "打开聊天查看完整内容。";
	const close = host.ownerDocument.createElement("button");
	close.type = "button";
	close.className = "pet-reply-bubble__close";
	close.setAttribute("aria-label", "关闭气泡");
	close.dataset.petReplyBubbleClose = "true";
	close.textContent = "×";
	host.replaceChildren(status, text, close);
}
