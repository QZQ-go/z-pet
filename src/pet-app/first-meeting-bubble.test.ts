// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFirstMeetingSurface } from "./first-meeting-bubble";
import type { SetReplyBubble } from "./reply-bubble-placement";

const LINE = "你好呀，小 Z！";
let clearSurface: (() => void) | undefined;

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	clearSurface?.();
	clearSurface = undefined;
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
});

function mountLine({ invitation = true, reducedMotion = true } = {}) {
	vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
	const setBubble = vi.fn<SetReplyBubble>();
	const overlays = new Set<HTMLElement>();
	const onRevealed = vi.fn();
	const onEnd = vi.fn();
	const onDismiss = vi.fn();
	const showLine = createFirstMeetingSurface(setBubble, overlays);
	clearSurface = showLine({ text: LINE, invitation, onRevealed, onEnd, onDismiss });
	const [element, layout] = setBubble.mock.calls[0];
	if (!element || !layout) throw new Error("Expected the first meeting bubble to register for placement");
	return {
		element,
		ink: element.querySelector<HTMLElement>(".pet-reply-bubble__text")!,
		close: element.querySelector<HTMLButtonElement>("button")!,
		play: () => layout.play(),
		clear: () => {
			clearSurface?.();
			clearSurface = undefined;
		},
		overlays, setBubble, onRevealed, onEnd, onDismiss,
	};
}

function mountHoverActions() {
	const actions = document.createElement("div");
	actions.className = "pet-hover-actions";
	const action = document.createElement("button");
	actions.append(action);
	document.body.append(actions);
	return { actions, action };
}

describe("createFirstMeetingSurface", () => {
	it("immediately displays the full line when reduced motion is enabled", async () => {
		const { element, ink, play, onRevealed } = mountLine();
		expect(ink.textContent).toBe("");
		play();
		expect(ink.textContent).toBe(LINE);
		expect(element.getAttribute("aria-label")).toBe(LINE);
		await vi.advanceTimersByTimeAsync(3_000);
		expect(onRevealed).toHaveBeenCalledTimes(1);
	});

	it("announces the full sentence once while the visible text types one glyph at a time", async () => {
		const { element, ink, close, play, onRevealed } = mountLine({ reducedMotion: false });
		const announcedLabels: (string | null)[] = [];
		const observer = new MutationObserver((records) => {
			for (const record of records) {
				announcedLabels.push((record.target as HTMLElement).getAttribute("aria-label"));
			}
		});
		observer.observe(element, { attributeFilter: ["aria-label"] });
		try {
			play();
			expect(ink.textContent).toBe("你");
			expect(ink.closest('[aria-hidden="true"]')).not.toBeNull();
			expect(element.getAttribute("role")).toBe("status");
			expect(element.getAttribute("aria-atomic")).toBe("true");
			expect(close.getAttribute("aria-label")).toBe("结束初次见面");
			expect(onRevealed).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(3_000);
			expect(ink.textContent).toBe(LINE);
			expect(announcedLabels).toEqual([LINE]);
			expect(onRevealed).toHaveBeenCalledTimes(1);
		} finally {
			observer.disconnect();
		}
	});

	it.each(["sentence", "hover actions"])("preserves the remaining invitation timeout while hovering the %s", async (target) => {
		const { actions } = mountHoverActions();
		const { element, play, onDismiss, onEnd } = mountLine();
		const hovered = target === "sentence" ? element : actions;
		play();
		await vi.advanceTimersByTimeAsync(6_000);
		hovered.setAttribute("data-pet-overlay-hover", "");
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(onDismiss).not.toHaveBeenCalled();

		hovered.removeAttribute("data-pet-overlay-hover");
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(13_999);
		expect(onDismiss).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(onDismiss).toHaveBeenCalledTimes(1);
		expect(onEnd).not.toHaveBeenCalled();
	});

	it.each(["close", "hover action"])("pauses the reading timer while the %s has focus", async (target) => {
		const { action } = mountHoverActions();
		const { close, play, onEnd, onDismiss } = mountLine({ invitation: false });
		const focused = target === "close" ? close : action;
		vi.spyOn(document, "hasFocus").mockReturnValue(true);
		focused.focus();
		play();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(onEnd).not.toHaveBeenCalled();

		vi.mocked(document.hasFocus).mockReturnValue(false);
		window.dispatchEvent(new Event("blur"));
		await vi.advanceTimersByTimeAsync(1_599);
		expect(onEnd).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(onEnd).toHaveBeenCalledTimes(1);
		expect(onDismiss).not.toHaveBeenCalled();
	});

	it("handles Escape on the close button without reaching the desktop handler", () => {
		const { close, onDismiss } = mountLine();
		const desktopKeydown = vi.fn();
		document.body.addEventListener("keydown", desktopKeydown, { once: true });
		const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
		try {
			close.dispatchEvent(escape);
			expect(escape.defaultPrevented).toBe(true);
			expect(onDismiss).toHaveBeenCalledTimes(1);
			expect(desktopKeydown).not.toHaveBeenCalled();
		} finally {
			document.body.removeEventListener("keydown", desktopKeydown);
		}
	});

	it.each([true, false])("clears placement, hit testing, and pending callbacks when reduced motion is %s", async (reducedMotion) => {
		const { element, overlays, setBubble, play, clear, onEnd, onDismiss, onRevealed } = mountLine({ reducedMotion });
		play();
		expect(overlays.has(element)).toBe(true);
		clear();
		expect(element.isConnected).toBe(false);
		expect(overlays.has(element)).toBe(false);
		expect(setBubble).toHaveBeenLastCalledWith(null);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(onDismiss).not.toHaveBeenCalled();
		expect(onEnd).not.toHaveBeenCalled();
		expect(onRevealed).toHaveBeenCalledTimes(reducedMotion ? 1 : 0);
	});
});
