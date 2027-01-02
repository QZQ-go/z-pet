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

function mountLine({ text = LINE, invitation = true, reducedMotion = true } = {}) {
	vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
	const setBubble = vi.fn<SetReplyBubble>();
	const overlays = new Set<HTMLElement>();
	const onRevealed = vi.fn();
	const onEnd = vi.fn();
	const onDismiss = vi.fn();
	const showLine = createFirstMeetingSurface(setBubble, overlays);
	clearSurface = showLine({ text, invitation, onRevealed, onEnd, onDismiss });
	const [element, layout] = setBubble.mock.calls[0];
	if (!element || !layout) throw new Error("Expected the first meeting bubble to register for placement");
	return {
		element,
		ink: element.querySelector<HTMLElement>(".pet-reply-bubble__text")!,
		close: element.querySelector<HTMLButtonElement>("button")!,
		measure: layout.measure,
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
	it("reserves the smallest complete invitation that fits while the visible text is still typing", async () => {
		const text = "点点我的头吧。初次见面，只许摸一下哦！";
		const { element, ink, measure, play } = mountLine({ text, reducedMotion: false });
		const width = (probe: HTMLElement) => Number.parseFloat(probe.style.width || probe.style.getPropertyValue("--pet-reply-max-width"));
		const height = (probe: HTMLElement) => width(probe) >= 210 ? 74 : width(probe) >= 145 ? 100 : 126;
		const bubble = (sample: HTMLElement) => sample.closest<HTMLElement>(".pet-first-meeting")!;
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
			expect(this.textContent).toBe(text);
			expect(this.lang).toBe(element.lang);
			return new DOMRect(0, 0, width(this), height(this));
		});
		vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
			return height(this);
		});
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
			return Math.max(0, width(bubble(this)) - 55);
		});
		vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
			// A candidate can preserve the line count but clip the end of a line.
			return Math.max(this.clientWidth, height(bubble(this)) === 74 ? 170 : 100);
		});

		expect(measure(348)).toEqual({ width: 225, height: 74 });
		play();
		expect(ink.textContent).toBe("点");
		expect(element.style.width).toBe("225px");
		expect(element.style.minHeight).toBe("74px");

		expect(measure(180)).toEqual({ width: 155, height: 100 });
		expect(element.style.width).toBe("155px");
		expect(element.style.minHeight).toBe("100px");
		await vi.advanceTimersByTimeAsync(3_000);
		expect(ink.textContent).toBe(text);
		expect(element.style.width).toBe("155px");
	});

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

	it.each(["sentence", "hover actions", "progress"])("preserves the remaining invitation timeout while hovering the %s", async (target) => {
		const { actions } = mountHoverActions();
		if (target === "progress") actions.className = "pet-meeting-progress";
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
