// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReplyBubblePlacement, resolveBubblePosition, resolveBubbleSide } from "./reply-bubble-placement";
import { fitPetOverlayInWindow } from "./control-surface-menu";
import { resolvePetLayoutContract } from "./layout";
import { createWindowControllerSpy } from "./test-helpers";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";

const { readPetSpeechAnchor } = vi.hoisted(() => ({ readPetSpeechAnchor: vi.fn() }));
vi.mock("./pet-speech-anchor", () => ({ readPetSpeechAnchor }));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("pet speech bubble placement", () => {
	it("grows on the open side of a secondary monitor and preserves the subject across expansion and restoration", () => {
		const idle = resolvePetLayoutContract(0.5, false);
		const work = { x: -1000, y: -40, width: 1320, height: 980 };
		const anchor = { left: 80, right: 150, y: 60 };
		const width = 320;
		const height = 100;
		const {side, maxWidth} = resolveBubbleSide(anchor, work, width);
		expect(side).toBe("left");
		expect(maxWidth).toBeGreaterThanOrEqual(width);
		const origin = resolveBubblePosition(anchor, work, side, width, height);
		const plan = fitPetOverlayInWindow(origin, { width, height }, idle, 0.5);
		const originShift = idle.subjectFrameOffset.x - plan.layout.subjectFrameOffset.x;
		expect(originShift).toBeLessThan(0);
		expect(originShift + plan.position.x + width).toBe(anchor.left - 18);
		// The placement saved during a drag uses the same subject screen x on the next idle launch.
		const draggedExpandedOrigin = -800;
		const savedSubjectX = draggedExpandedOrigin + plan.layout.subjectFrameOffset.x;
		const restoredIdleOrigin = savedSubjectX - idle.subjectFrameOffset.x;
		expect(restoredIdleOrigin).toBe(draggedExpandedOrigin - originShift);
	});

	it("reserves room below the bubble for the hover action row without moving the tail", () => {
		const work = { x: 0, y: 0, width: 500, height: 200 };
		const anchor = { left: 400, right: 460, y: 190 };
		const withoutReserve = resolveBubblePosition(anchor, work, "left", 200, 80);
		const withReserve = resolveBubblePosition(anchor, work, "left", 200, 80, 30);
		expect(withoutReserve.y).toBe(200 - 18 - 80);
		expect(withReserve.y).toBe(200 - 18 - 80 - 30);
		expect(withReserve.tailY).toBe(withoutReserve.tailY);
	});

	it("limits wrapping width on small viewports and keeps the tail within the panel near the top", () => {
		const work = { x: 0, y: 0, width: 500, height: 360 };
		const anchor = { left: 225, right: 280, y: 3 };
		const { side, maxWidth } = resolveBubbleSide(anchor, work, 320);
		expect(side).toBe("left");
		expect(maxWidth).toBeLessThan(320);
		const panel = resolveBubblePosition(anchor, work, side, maxWidth, 106);
		expect(panel.x).toBeGreaterThanOrEqual(18);
		expect(panel.y).toBe(18);
		expect(panel.tailY).toBe(16);
	});

	it("rescales an expanded reply in one layout while the DOM still measures the old face", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		const root = document.createElement("div");
		root.innerHTML = '<div data-pet-subject-frame></div>';
		let scale = 1;
		let layout = resolvePetLayoutContract(scale, false);
		const anchor = { left: 0.4, right: 0.6, y: 0.3 };
		const frameRect = () => new DOMRect(layout.subjectFrameOffset.x, layout.subjectFrameOffset.y,
			layout.subjectFrameSize.width, layout.subjectFrameSize.height);
		vi.spyOn(root.firstElementChild!, "getBoundingClientRect").mockImplementation(frameRect);
		readPetSpeechAnchor.mockImplementation(() => {
			const rect = frameRect();
			return { left: rect.left + rect.width * anchor.left, right: rect.left + rect.width * anchor.right,
				y: rect.top + rect.height * anchor.y };
		});
		const bubble = document.createElement("div");
		vi.spyOn(bubble, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 100));
		const applyLayout = vi.fn(async (next?: typeof layout) => { layout = next ?? resolvePetLayoutContract(scale, false); });
		const placement = createReplyBubblePlacement(root, {
			...createWindowControllerSpy(), getWindowOuterPosition: async () => ({ x: 120, y: 100 }),
			getScaleFactor: async () => 1, getWorkAreaAt: async () => ({ position: { x: 0, y: 0 }, size: { width: 1440, height: 900 } }),
		}, { blocked: () => false, currentLayout: () => layout, petScale: () => scale, applyLayout });
		placement.setBubble(bubble);
		await vi.advanceTimersByTimeAsync(32);
		expect(bubble.dataset.petReplyBubbleSide).toBe("right");
		expect(bubble.dataset.petSpeechBubbleSide).toBe("left");
		const previousFrame = frameRect();
		applyLayout.mockClear();
		scale = 0.5;
		expect(placement.reflowScale()).toBe(true);
		await vi.advanceTimersByTimeAsync(32);
		expect(applyLayout).toHaveBeenCalledTimes(1);
		const newFrame = frameRect();
		expect(newFrame.width).toBe(previousFrame.width / 2);
		expect(newFrame.left).toBe(previousFrame.left);
		expect(parseFloat(bubble.style.left)).toBeCloseTo(newFrame.left + newFrame.width * anchor.right + 18);
		expect(parseFloat(bubble.style.top) + parseFloat(bubble.style.getPropertyValue("--pet-reply-tail-y")))
			.toBeCloseTo(newFrame.top + newFrame.height * anchor.y);
		placement.setBubble(null);
		await vi.advanceTimersByTimeAsync(32);
		expect(layout).toEqual(resolvePetLayoutContract(0.5, false));
	});

	it("waits for the incoming cheek instead of flashing the frame fallback during a flip", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		const root = document.createElement("div");
		root.innerHTML = '<div class="pet-card pet-card--flipping"></div>';
		readPetSpeechAnchor.mockReturnValue(null);
		const placement = createReplyBubblePlacement(root, createWindowControllerSpy(), {
			blocked: () => false, applyLayout: async () => {}, currentLayout: () => resolvePetLayoutContract(1, false), petScale: () => 1,
		});
		const bubble = document.createElement("div");
		placement.setBubble(bubble);
		await vi.advanceTimersByTimeAsync(PET_FLIP_TRANSITION_MS);
		expect(bubble.style.visibility).toBe("hidden");
		readPetSpeechAnchor.mockReturnValue({ left: 100, right: 192, y: 120 });
		root.firstElementChild!.classList.remove("pet-card--flipping");
		await vi.advanceTimersByTimeAsync(40);
		expect(bubble.style.left).toBe("210px");
		expect(bubble.style.visibility).toBe("");
		placement.setBubble(null);
	});

	it("shows a reply when no sprite is measurable and restores idle layout on dismissal", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		readPetSpeechAnchor.mockReturnValue(null);
		const applyLayout = vi.fn(async () => {});
		const placement = createReplyBubblePlacement(document.createElement("div"), createWindowControllerSpy(), {
			blocked: () => false, applyLayout, currentLayout: () => resolvePetLayoutContract(1, false), petScale: () => 1,
		});
		const bubble = document.createElement("div");
		placement.setBubble(bubble);
		expect(bubble.style.visibility).toBe("hidden");
		await vi.advanceTimersByTimeAsync(600);
		expect(bubble.style.visibility).toBe("");
		placement.setBubble(null);
		await vi.advanceTimersByTimeAsync(32);
		expect(applyLayout).toHaveBeenCalledWith();
	});
});
