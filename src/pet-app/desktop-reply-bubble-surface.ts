import {
	isPetQuickTurnSettledPayload,
	listenToPetQuickTurnSettled,
} from "../chat/pet-quick-turn-events";
import {
	createPetDesktopReplyBubbleController,
	type PetDesktopReplyBubble,
	type PetDesktopReplyBubbleController,
} from "../chat/pet-desktop-reply-bubble";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS } from "../state/pet-preferences-types";
import type { PetQuickReplyExpressionLifecycle } from "./quick-reply-expression-lifecycle";

/**
 * ZP-2026-0076 Wave 3: main-window wiring for the desktop reply bubble.
 *
 * The controller owns dedup / expiry / summary rules; this surface only
 * projects the active bubble into a minimal DOM host and routes clicks to the
 * full chat window with a locate target. Window layout is notified after the
 * content is mounted so it can position the measured bubble beside the pet.
 */
export interface AttachDesktopReplyBubbleSurfaceOptions {
	preferencesService: Pick<PetPreferencesRepositoryService, "getSnapshot" | "subscribe">;
	openChat?: (target: { sessionId: string; messageId: string | undefined }) => void;
	onBubbleVisibilityChange?: (host: HTMLElement | null) => void;
	onInteractiveOverlayChange?: (element: HTMLElement | null) => void;
	listen?: (handler: (payload: unknown) => void) => Promise<() => void>;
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
	createController,
	quickReplyExpressionLifecycle,
	ownerDocument = document,
}: AttachDesktopReplyBubbleSurfaceOptions): () => void {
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
		quickReplyExpressionLifecycle?.onBubbleShown(bubble);
		onBubbleVisibilityChange?.(host);
	}

	const controller = createController
		? createController()
		: createPetDesktopReplyBubbleController({
				getTtlMs: () =>
					(preferencesService.getSnapshot()?.replyBubbleDurationSeconds ?? DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS) * 1_000,
				onBubbleShown: show,
				onBubbleReplaced: show,
				onBubbleDismissed: (_bubble, reason) => {
					quickReplyExpressionLifecycle?.onBubbleDismissed(_bubble);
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
		controller.dismiss();
		quickReplyExpressionLifecycle?.onSuiteChanged(activeSuiteId);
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
		unsubscribePreferences();
		unlisten?.();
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
