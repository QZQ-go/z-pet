// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReplyBubblePlacement, resolveBubblePosition, resolveBubbleSide } from "./reply-bubble-placement";
import { combinePetOverlayLayouts, fitPetOverlayInWindow } from "./control-surface-menu";
import { resolvePetLayoutContract } from "./layout";
import { createWindowControllerSpy } from "./test-helpers";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import { createDesktopPetLineSurface } from "./desktop-pet-line-surface";

const { readPetSpeechAnchor } = vi.hoisted(() => ({ readPetSpeechAnchor: vi.fn() }));
vi.mock("./pet-speech-anchor", () => ({ readPetSpeechAnchor }));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("pet speech bubble placement", () => {
	it("uses only the visible aligned canvas and holds the tail through prefix changes and a native reflow", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		const root = document.createElement("div");
		root.innerHTML = `<div data-pet-subject-frame>
			<div data-pet-face-visibility="hidden"><canvas class="pet-clip"></canvas></div>
			<div data-pet-face-visibility="visible"><canvas class="pet-clip"></canvas></div></div>`;
		let scale = 1;
		let layout = resolvePetLayoutContract(1, false);
		const origin = () => ({ x: 620 - layout.subjectFrameOffset.x, y: 270 - layout.subjectFrameOffset.y });
		const frame = () => new DOMRect(layout.subjectFrameOffset.x, layout.subjectFrameOffset.y,
			layout.subjectFrameSize.width, layout.subjectFrameSize.height);
		vi.spyOn(root.firstElementChild!, "getBoundingClientRect").mockImplementation(frame);
		const canvas = root.querySelectorAll("canvas")[1];
		const canvasRead = vi.spyOn(canvas, "getBoundingClientRect").mockImplementation(() => {
			const rect = frame();
			const ratio = rect.height / 440;
			return new DOMRect(rect.left - 40 * ratio, rect.top - 32 * ratio, 400 * ratio, 520 * ratio);
		});
		const applyLayout = vi.fn(async (next?: typeof layout) => { layout = next ?? resolvePetLayoutContract(scale, false); });
		const placement = createReplyBubblePlacement(root, {
			...createWindowControllerSpy(), getWindowOuterPosition: async () => ({ x: origin().x * 2, y: origin().y * 2 }),
			getScaleFactor: async () => 2, getWorkAreaAt: async () => ({ position: { x: 0, y: 0 }, size: { width: 3200, height: 1800 } }),
		}, { blocked: () => false, currentLayout: () => layout, petScale: () => scale, applyLayout });
		const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 140, 74));
		const present = createDesktopPetLineSurface(placement.setBubble);
		let reveal!: (prefix: string) => boolean;
		const close = present("画面外的长句", view => {
			reveal = view.show;
			reveal("画");
		}, { center: { x: -0.3, y: 0.1 }, tip: { x: 0.8, y: 0.6 } });
		await vi.advanceTimersByTimeAsync(1);
		const element = document.querySelector<HTMLElement>("[data-pet-directed-bubble]")!;
		function tip() {
			const [dx, dy] = element.style.transformOrigin.split(" ").map(Number.parseFloat);
			return [origin().x + parseFloat(element.style.left) + dx, origin().y + parseFloat(element.style.top) + dy];
		}
		expect(tip()).toEqual([900, 550]);
		expect(origin().x).toBeLessThanOrEqual(390);
		expect(origin().x + layout.windowSize.width).toBeGreaterThan(980);
		expect(origin().y + layout.windowSize.height).toBeGreaterThan(758);
		const path = element.querySelector("path");
		expect(path).not.toBeNull();
		canvas.dataset.frame = "197";
		root.dispatchEvent(new Event("pet-speech-anchor-change"));
		reveal("画面外的长句");
		await vi.advanceTimersByTimeAsync(32);
		expect(element.querySelector("path")).toBe(path);
		expect(element.getAttribute("aria-label")).toBe("画面外的长句");
		expect(measure).toHaveBeenCalledOnce();
		expect(canvasRead).toHaveBeenCalledOnce();
		expect(readPetSpeechAnchor).not.toHaveBeenCalled();
		placement.reflowScale();
		scale = 0.5;
		await vi.advanceTimersByTimeAsync(32);
		expect(tip()).toEqual([760, 410]);
		expect(applyLayout).toHaveBeenCalledTimes(2);
		measure.mockRestore();
		close();
		await vi.advanceTimersByTimeAsync(32);
		expect(layout).toEqual(resolvePetLayoutContract(scale, false));
	});

	it("restores authored placement after moving away from an overlay edge without another entrance or native query", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		vi.stubGlobal("__zpetPetWindowMode", "single-display-overlay");
		vi.stubGlobal("innerWidth", 1100);
		vi.stubGlobal("innerHeight", 760);
		const root = document.createElement("div");
		root.innerHTML = '<div data-pet-face-visibility="visible"><canvas class="pet-clip"></canvas></div>';
		const center = new DOMRect(300, 250, 400, 300);
		const canvas = vi.spyOn(root.querySelector("canvas")!, "getBoundingClientRect").mockReturnValue(center);
		const getWorkAreaAt = vi.fn(async () => null);
		const applyLayout = vi.fn(async () => {});
		const placement = createReplyBubblePlacement(root, { ...createWindowControllerSpy(), getWorkAreaAt }, {
			blocked: () => false, currentLayout: () => resolvePetLayoutContract(1, false), petScale: () => 1, applyLayout,
		});
		const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 180, 80));
		const enter = vi.fn(({ show }: { show(prefix: string): boolean }) => show("在"));
		const release = createDesktopPetLineSurface(placement.setBubble)("在这里", enter, {
			center: { x: -0.25, y: 0.2 }, tip: { x: 0.85, y: 0.6 },
		});
		const bubble = document.querySelector<HTMLElement>("[data-pet-directed-bubble]")!;
		const attachment = () => [parseFloat(bubble.style.left), parseFloat(bubble.style.top)];
		const initial = attachment();
		expect(initial[0]).toBeGreaterThan(180);
		canvas.mockReturnValue(new DOMRect(-90, -60, 400, 300));
		placement.schedule();
		await vi.advanceTimersByTimeAsync(32);
		expect(attachment()[0]).toBeLessThanOrEqual(180);
		expect(attachment()[1]).toBeLessThanOrEqual(80);
		canvas.mockReturnValue(center);
		placement.schedule();
		await vi.advanceTimersByTimeAsync(32);
		expect(attachment()).toEqual(initial);
		expect(bubble.querySelector("button, [tabindex], [data-pet-overlay-hit-extend]")).toBeNull();
		expect(enter).toHaveBeenCalledOnce();
		expect(measure).toHaveBeenCalledOnce();
		expect(getWorkAreaAt).not.toHaveBeenCalled();
		expect(applyLayout).not.toHaveBeenCalled();
		measure.mockRestore();
		release();
	});

	it("drops stale display queries and fits the aligned canvas in a negative-origin workspace", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		const root = document.createElement("div");
		root.innerHTML = '<div data-pet-subject-frame data-pet-face-visibility="visible"><canvas class="pet-clip"></canvas></div>';
		const idle = resolvePetLayoutContract(1, false);
		vi.spyOn(root.firstElementChild!, "getBoundingClientRect").mockReturnValue(new DOMRect(36, 36, 320, 440));
		vi.spyOn(root.querySelector("canvas")!, "getBoundingClientRect").mockReturnValue(new DOMRect(-420, -100, 720, 600));
		const monitor = { position: { x: -3200, y: -500 }, size: { width: 3200, height: 1800 } };
		let finishOld!: (value: typeof monitor) => void;
		const getWorkAreaAt = vi.fn(async () => monitor)
			.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
		const applyLayout = vi.fn(async (_next?: typeof idle) => {});
		const placement = createReplyBubblePlacement(root, {
			...createWindowControllerSpy(), getWindowOuterPosition: async () => ({ x: -3000, y: -400 }),
			getScaleFactor: async () => 2, getWorkAreaAt,
		}, { blocked: () => false, currentLayout: () => idle, petScale: () => 1, applyLayout });
		const measure = vi.fn(() => ({ width: 180, height: 72 }));
		const place = vi.fn();
		const play = vi.fn();
		placement.setBubble(document.createElement("div"), {
			measure, play, preferredWidth: () => undefined,
			manual: { placement: { center: { x: 0.22, y: 0.05 }, tip: { x: 0.9, y: 0.45 } }, place },
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(getWorkAreaAt).toHaveBeenCalledWith({ x: -2608, y: 112 });
		placement.schedule();
		await vi.advanceTimersByTimeAsync(16);
		expect(measure).toHaveBeenCalledExactlyOnceWith(1600);
		expect(applyLayout.mock.calls[0][0]?.subjectFrameOffset).toEqual({ x: 136, y: 86 });
		expect(place).toHaveBeenCalledWith(expect.objectContaining({
			body: { left: 0, top: 0, width: 180, height: 72 }, tip: { x: 328, y: 220 },
		}));
		finishOld({ ...monitor, position: { x: 0, y: 0 } });
		await vi.advanceTimersByTimeAsync(16);
		expect(play).toHaveBeenCalledOnce();
		expect(applyLayout).toHaveBeenCalledOnce();
		placement.setBubble(null);
	});

	it("switches from directed to automatic speech during a scale change without inheriting the width or tail", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		const root = document.createElement("div");
		root.innerHTML = '<div data-pet-subject-frame data-pet-face-visibility="visible"><canvas class="pet-clip"></canvas></div>';
		let scale = 1;
		let layout = resolvePetLayoutContract(scale, false);
		const frame = () => new DOMRect(layout.subjectFrameOffset.x, layout.subjectFrameOffset.y,
			layout.subjectFrameSize.width, layout.subjectFrameSize.height);
		vi.spyOn(root.firstElementChild!, "getBoundingClientRect").mockImplementation(frame);
		vi.spyOn(root.querySelector("canvas")!, "getBoundingClientRect").mockImplementation(frame);
		const placement = createReplyBubblePlacement(root, {
			...createWindowControllerSpy(), getWindowOuterPosition: async () => ({ x: 600 - frame().left, y: 200 - frame().top }),
			getScaleFactor: async () => 1, getWorkAreaAt: async () => ({ position: { x: 0, y: 0 }, size: { width: 1600, height: 900 } }),
		}, { blocked: () => false, currentLayout: () => layout, petScale: () => scale,
			applyLayout: async next => { layout = next ?? resolvePetLayoutContract(scale, false); },
		});
		const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
			.mockReturnValueOnce(new DOMRect(0, 0, 310, 74)).mockReturnValue(new DOMRect(0, 0, 80, 48));
		const present = createDesktopPetLineSurface(placement.setBubble);
		const close = present("手动句", view => view.show("手"), { center: { x: -0.6, y: 0.5 }, tip: { x: 0.2, y: 0.4 } });
		await vi.advanceTimersByTimeAsync(0);
		expect(document.querySelector("[data-pet-directed-bubble] path")).not.toBeNull();
		placement.reflowScale();
		scale = 0.5;
		close();
		readPetSpeechAnchor.mockReturnValue({ left: frame().left + 80, right: frame().left + 200, y: frame().top + 120 });
		const release = present("自动句", view => view.show("自"));
		await vi.advanceTimersByTimeAsync(0);
		measure.mockRestore();
		const bubble = document.querySelector<HTMLElement>("[data-pet-action-line]")!;
		expect(bubble.textContent).toBe("自");
		expect(bubble.style.getPropertyValue("--pet-reply-max-width")).toBe("80px");
		expect(bubble.style.left).toBe(frame().left + 100 + 18 + "px");
		expect(bubble.style.top).toBe(frame().top + 60 - 30 + "px");
		expect(document.querySelector("[data-pet-directed-bubble]")).toBeNull();
		release();
	});

	it("places the first glyph in the drawing frame and reserves the fractional width of both ellipses", () => {
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		readPetSpeechAnchor.mockReturnValue({ left: 300, right: 440, y: 260 });
		const placement = createReplyBubblePlacement(document.createElement("div"), createWindowControllerSpy(), {
			blocked: () => false, currentLayout: () => resolvePetLayoutContract(1, false), petScale: () => 1,
			applyLayout: async () => {},
		});
		const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 92.3, 48.5));
		const close = createDesktopPetLineSurface(placement.setBubble)("喵呜……", view => view.show("喵"));
		rect.mockRestore();
		const bubble = document.querySelector<HTMLElement>("[data-pet-action-line]")!;
		expect(bubble.textContent).toBe("喵");
		expect(bubble.style.getPropertyValue("--pet-reply-max-width")).toBe("93px");
		expect(document.querySelectorAll(".pet-reply-bubble-host")).toHaveLength(1);
		close();
	});

	it("confirms the current plain-text action bubble once, after placement, with no interactive targets", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		readPetSpeechAnchor.mockReturnValue({ left: 300, right: 440, y: 260 });
		const root = document.createElement("div");
		const applied = vi.fn(async () => {});
		let blocked = true;
		const placement = createReplyBubblePlacement(root, createWindowControllerSpy(), {
			blocked: () => blocked, currentLayout: () => resolvePetLayoutContract(1, false), petScale: () => 1, applyLayout: applied,
		});
		const present = createDesktopPetLineSurface(placement.setBubble);
		const old = vi.fn();
		const current = vi.fn(({ show }: { show(prefix: string): boolean }) => show("<"));
		const closeOld = present("上一句", old);
		await vi.advanceTimersByTimeAsync(100);
		const closeCurrent = present("<img src=x>原样显示", current);
		closeOld();
		const bubble = document.querySelector<HTMLElement>("[data-pet-action-line]")!;
		expect(bubble.textContent).toBe("");
		expect(bubble.hasAttribute("aria-label")).toBe(false);
		expect(bubble.querySelector("button, img, a, [tabindex], [data-pet-reply-bubble-open]")).toBeNull();
		expect(bubble.style.visibility).toBe("hidden");
		expect(current).not.toHaveBeenCalled();
		blocked = false;
		await vi.advanceTimersByTimeAsync(100);
		placement.schedule();
		await vi.advanceTimersByTimeAsync(100);
		expect(bubble.style.visibility).toBe("");
		expect(bubble.textContent).toBe("<");
		expect(bubble.querySelector("[aria-hidden=true]")!.textContent).toBe("<");
		expect(bubble.getAttribute("aria-label")).toBe("<img src=x>原样显示");
		expect(current).toHaveBeenCalledOnce();
		expect(old).not.toHaveBeenCalled();
		const { show } = current.mock.calls[0][0];
		expect(show("<img src=x>原样显示")).toBe(true);
		expect(bubble.querySelector("img")).toBeNull();
		expect(bubble.textContent).toBe("<img src=x>原样显示");
		closeCurrent();
		expect(show("迟到了")).toBe(false);
		expect(bubble.isConnected).toBe(false);
	});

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

	it("keeps the bubble at the cheek when the keyboard extends the opposite edge", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		const idle = resolvePetLayoutContract(1, false);
		const keyboard = fitPetOverlayInWindow({ x: -20, y: 180 }, { width: 40, height: 90 }, idle, 1).layout;
		readPetSpeechAnchor.mockReturnValue({ left: 100, right: 250, y: 140 });
		const placement = createReplyBubblePlacement(document.createElement("div"), {
			...createWindowControllerSpy(), getWindowOuterPosition: async () => ({ x: 500, y: 150 }),
			getScaleFactor: async () => 1, getWorkAreaAt: async () => ({ position: { x: 0, y: 0 }, size: { width: 1440, height: 900 } }),
		}, {
			blocked: () => false, currentLayout: () => idle, petScale: () => 1,
			applyLayout: async next => next && combinePetOverlayLayouts(next, keyboard),
		});
		const bubble = document.createElement("div");
		placement.setBubble(bubble, { measure: () => ({ width: 210, height: 80 }), preferredWidth: () => 210, play() {} });
		await vi.advanceTimersByTimeAsync(32);
		expect(parseFloat(bubble.style.left) - keyboard.subjectFrameOffset.x).toBe(250 + 18 - idle.subjectFrameOffset.x);
		placement.setBubble(null);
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

	it("holds the cheek across bubbles, follows the frame and remeasures only a changed portrait", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
		vi.stubGlobal("innerWidth", 820);
		const root = document.createElement("div");
		root.innerHTML = '<div data-pet-subject-frame><div data-pet-face-visibility="visible"><img class="pet-image" src="/a.webp"></div></div>';
		const frame = vi.spyOn(root.firstElementChild!, "getBoundingClientRect").mockReturnValue(new DOMRect(260, 100, 300, 400));
		const placement = createReplyBubblePlacement(root, createWindowControllerSpy(), {
			blocked: () => false, applyLayout: async () => {}, currentLayout: () => resolvePetLayoutContract(1, false), petScale: () => 1,
		});
		const bubble = document.createElement("div");
		const speech = {
			measure: () => ({ width: 120, height: 50 }),
			preferredWidth: () => 280,
			play() { bubble.dataset.petSpeech = "speaking"; },
		};
		const show = async () => {
			bubble.dataset.petSpeech = "waiting";
			placement.setBubble(bubble, speech);
			await vi.advanceTimersByTimeAsync(32);
		};
		readPetSpeechAnchor.mockReturnValue({ left: 316, right: 512, y: 280 });
		await show();
		expect(bubble.dataset.petReplyBubbleSide).toBe("left");
		expect([bubble.style.left, bubble.style.top]).toEqual(["298px", "250px"]);
		readPetSpeechAnchor.mockReturnValue({ left: 319, right: 505, y: 275 });
		root.dispatchEvent(new Event("pet-speech-anchor-change"));
		await vi.advanceTimersByTimeAsync(32);
		await show();
		expect([bubble.style.left, bubble.style.top]).toEqual(["298px", "250px"]);
		expect(readPetSpeechAnchor).toHaveBeenCalledOnce();
		frame.mockReturnValue(new DOMRect(270, 120, 300, 400));
		placement.schedule();
		await vi.advanceTimersByTimeAsync(32);
		expect([bubble.style.left, bubble.style.top]).toEqual(["308px", "270px"]);
		root.querySelector("img")!.src = "/b.webp";
		await show();
		expect([bubble.style.left, bubble.style.top]).toEqual(["301px", "245px"]);
		placement.setBubble(null);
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
