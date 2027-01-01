import { createPetActionLineBubble } from "../pet-action-line-bubble";
import { playPetActionLine } from "../suite/pet-action-line-timing";
import { createBubbleCloseIcon } from "./desktop-reply-bubble-surface";
import type { SetReplyBubble } from "./reply-bubble-placement";

export interface FirstMeetingLine {
	text: string;
	invitation?: boolean;
	onRevealed?(): void;
	onEnd(): void;
	onDismiss(): void;
}

/** Reserve space for a complete line. Only the close button captures input. */
export function createFirstMeetingSurface(setBubble: SetReplyBubble, overlays: Set<HTMLElement>, doc = document) {
	return ({ text, invitation, onRevealed, onEnd, onDismiss }: FirstMeetingLine) => {
		const { element, measure, show } = createPetActionLineBubble(doc, text);
		element.classList.add("pet-first-meeting");
		element.dataset.petReplyBubbleHost = "";
		element.dataset.petOverlayHit = "close";
		const close = doc.createElement("button");
		close.type = "button";
		close.className = "pet-reply-bubble__close";
		close.dataset.petOverlayHitExtend = "";
		close.setAttribute("aria-label", "结束初次见面");
		close.append(createBubbleCloseIcon(doc));
		close.addEventListener("click", onDismiss);
		element.addEventListener("keydown", event => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			onDismiss();
		});
		element.append(close);

		let timer: ReturnType<typeof setTimeout> | undefined;
		let remaining = invitation ? 20_000 : 1_600;
		let started = 0;
		let revealed = false;
		let stopTyping: (() => void) | undefined;
		const actions = doc.querySelector(".pet-hover-actions");
		function syncReading() {
			if (!revealed || !element.isConnected) return;
			const focused = doc.hasFocus() && (element.contains(doc.activeElement) || actions?.contains(doc.activeElement));
			const paused = focused || element.hasAttribute("data-pet-overlay-hover")
				|| actions?.hasAttribute("data-pet-overlay-hover");
			if (paused && timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
				remaining -= performance.now() - started;
			} else if (!paused && timer === undefined) {
				started = performance.now();
				timer = setTimeout(invitation ? onDismiss : onEnd, remaining);
			}
		}
		const observer = new MutationObserver(syncReading);
		for (const target of [element, actions]) {
			if (target) observer.observe(target, { attributeFilter: ["data-pet-overlay-hover"] });
		}
		doc.defaultView?.addEventListener("focus", syncReading, true);
		doc.defaultView?.addEventListener("blur", syncReading, true);
		doc.body.append(element);
		overlays.add(element);
		setBubble(element, {
			measure(limit) {
				const size = measure(limit);
				// Keep the close target still while typing. The keyboard can appear
				// as early as the first line, so reserve the last line as well.
				if (invitation) {
					element.style.width = size.width + "px";
					element.style.minHeight = size.height + "px";
				}
				return size;
			},
			preferredWidth: () => undefined,
			play() {
				if (!element.isConnected || stopTyping) return;
				stopTyping = playPetActionLine(text, {
					reducedMotion: doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
					show(prefix) {
						if (doc.hidden || element.style.visibility === "hidden") return;
						show(prefix);
						if (prefix === text && !revealed) {
							revealed = true;
							onRevealed?.();
							syncReading();
						}
					},
					onEnd() {
						if (!revealed) onDismiss();
					},
				});
			},
		});
		return () => {
			stopTyping?.();
			clearTimeout(timer);
			observer.disconnect();
			doc.defaultView?.removeEventListener("focus", syncReading, true);
			doc.defaultView?.removeEventListener("blur", syncReading, true);
			overlays.delete(element);
			element.remove();
			setBubble(null);
		};
	};
}
