// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createQuickReplyPlayback } from "./quick-reply-playback";

function fixture(text: string) {
	const host = document.createElement("div");
	host.innerHTML = '<button data-pet-reply-bubble-open><span class="pet-reply-bubble__text" style="line-height:10px"></span><span data-pet-reply-bubble-more></span></button>';
	// Each simulated line fits one glyph per 10px. The playback still uses
	// the production sentence splitter and its actual three-line limit.
	vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
		const max = parseInt(this.closest("div")?.style.getPropertyValue("--pet-reply-max-width") ?? "0");
		return 10 * Math.ceil(Array.from(this.textContent ?? "").length * 10 / max);
	});
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
		return new DOMRect(0, 0, parseInt(this.style.getPropertyValue("--pet-reply-max-width")), this.offsetHeight);
	});
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(10);
	const playback = createQuickReplyPlayback({ host, text, durationMs: 5000, onNext: vi.fn(), onEnd: vi.fn() });
	return { host, playback };
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("quick reply reflow", () => {
	it("excludes an unseen emotion when the first paragraph alone fills the bubble budget", () => {
		const { playback } = fixture("第二句。".repeat(100) + "😢");
		playback.checkFirstParagraphBudget(() => 20);
		expect(playback.currentSegment()).toMatchObject({
			paragraph: 0, last: true, spokenParagraph: { text: "第二句。".repeat(96) },
		});
		playback.dispose();
	});

	it.each([50, 460, 1000])("refits a live bubble at %i ms without losing the remaining text or the paragraph", async ms => {
		vi.useFakeTimers();
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		const original = "小麻雀来了。小麻雀走了。";
		const { playback, host } = fixture(original + "\n\n明天见。");
		playback.measure(80);
		playback.play();
		await vi.advanceTimersByTimeAsync(ms);
		const ink = host.querySelector(".pet-reply-bubble__text")!;
		const before = ink.textContent!;
		playback.measure(20);
		expect(ink.textContent).toBe(before.slice(0, 6));
		expect(playback.currentSegment()).toMatchObject({ index: 0, paragraph: 0, text: "小麻雀来了。" });
		const spoken = [playback.currentSegment().text];
		for (let index = 1; index <= 2; index++) {
			await vi.runAllTimersAsync();
			playback.measure(20);
			playback.play();
			const segment = playback.currentSegment();
			expect(segment).toMatchObject({ index, paragraph: index - 1, last: index === 2 });
			spoken.push(segment.text);
		}
		expect(spoken.join("")).toBe(original + "明天见。");
		playback.dispose();
		expect(vi.getTimerCount()).toBe(0);
	});
});
