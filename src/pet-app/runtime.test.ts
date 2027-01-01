// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createFirstMeetingSurface } from "./first-meeting-bubble";
import { createInteractiveOverlayHitTest } from "./runtime";

interface RectSpec {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

function stubRect(element: HTMLElement, spec: RectSpec): void {
	element.getBoundingClientRect = () => ({
		...spec,
		width: spec.right - spec.left,
		height: spec.bottom - spec.top,
		x: spec.left,
		y: spec.top,
		toJSON: () => ({}),
	}) as DOMRect;
}

function createOverlay(spec: RectSpec): HTMLElement {
	const element = document.createElement("div");
	stubRect(element, spec);
	document.body.appendChild(element);
	return element;
}

describe("createInteractiveOverlayHitTest", () => {
	it("hits both circular menu columns and clears hover on gaps, corners and exit", () => {
		const menu = createOverlay({ left: 10, right: 310, top: 30, bottom: 130 });
		menu.dataset.petOverlayHit = "controls";
		const left = document.createElement("button");
		left.dataset.action = "open-chat";
		stubRect(left, { left: 10, right: 50, top: 30, bottom: 70 });
		const right = document.createElement("button");
		right.dataset.action = "resize";
		stubRect(right, { left: 270, right: 310, top: 90, bottom: 130 });
		menu.append(left, right);
		const hitTest = createInteractiveOverlayHitTest(() => [menu]);

		expect(hitTest({ x: 30, y: 50 })).toBe(true);
		expect(left.hasAttribute("data-pet-overlay-hover")).toBe(true);
		expect(right.hasAttribute("data-pet-overlay-hover")).toBe(false);
		expect(hitTest({ x: 290, y: 110 })).toBe(true);
		expect(left.hasAttribute("data-pet-overlay-hover")).toBe(false);
		expect(right.hasAttribute("data-pet-overlay-hover")).toBe(true);
		expect(hitTest({ x: 309, y: 129 })).toBe(false);
		expect(right.hasAttribute("data-pet-overlay-hover")).toBe(false);
		expect(hitTest({ x: 160, y: 80 })).toBe(false);
		expect(hitTest({ x: 30, y: 50 })).toBe(true);
		expect(hitTest({ x: -1, y: 10 })).toBe(false);
		expect(left.hasAttribute("data-pet-overlay-hover")).toBe(false);
		expect(menu.hasAttribute("data-pet-overlay-hover")).toBe(false);
	});

	it("releases circular controls while positioning, hidden or closed", () => {
		const menu = createOverlay({ left: 0, right: 100, top: 0, bottom: 100 });
		menu.dataset.petOverlayHit = "controls";
		const button = document.createElement("button");
		button.dataset.action = "open-chat";
		stubRect(button, { left: 0, right: 40, top: 0, bottom: 40 });
		menu.append(button);
		const hitTest = createInteractiveOverlayHitTest(() => [menu]);
		const point = { x: 20, y: 20 };

		menu.style.visibility = "hidden";
		expect(hitTest(point)).toBe(false);
		menu.style.visibility = "";
		expect(hitTest(point)).toBe(true);
		button.hidden = true;
		expect(hitTest(point)).toBe(false);
		expect(button.hasAttribute("data-pet-overlay-hover")).toBe(false);
		button.hidden = false;
		expect(hitTest(point)).toBe(true);
		expect(button.hasAttribute("data-pet-overlay-hover")).toBe(true);
		menu.hidden = true;
		expect(hitTest(point)).toBe(false);
		expect(button.hasAttribute("data-pet-overlay-hover")).toBe(false);
	});

	it("uses only circular hover-action buttons as interactive overlay pixels", () => {
		const actions = createOverlay({ left: 100, right: 200, top: 100, bottom: 200 });
		actions.dataset.petOverlayHit = "controls";
		const button = document.createElement("button");
		button.dataset.action = "open-quick-input";
		stubRect(button, { left: 100, right: 140, top: 100, bottom: 140 });
		actions.append(button);
		const hitTest = createInteractiveOverlayHitTest(() => [actions]);

		expect(hitTest({ x: 120, y: 120 })).toBe(true);
		expect(hitTest({ x: 100, y: 100 })).toBe(false);
		expect(hitTest({ x: 150, y: 120 })).toBe(false);
	});

	it("hits the overlay's own rect and mirrors hover state onto the host", () => {
		const host = createOverlay({ left: 100, right: 300, top: 50, bottom: 150 });
		const hitTest = createInteractiveOverlayHitTest(() => [host]);

		expect(hitTest({ x: 200, y: 100 })).toBe(true);
		expect(host.hasAttribute("data-pet-overlay-hover")).toBe(true);

		expect(hitTest({ x: 320, y: 100 })).toBe(false);
		expect(host.hasAttribute("data-pet-overlay-hover")).toBe(false);
	});

	it("extends the hit region to marked children protruding outside the host", () => {
		const host = createOverlay({ left: 100, right: 300, top: 50, bottom: 150 });
		const badge = document.createElement("button");
		badge.dataset.petOverlayHitExtend = "true";
		stubRect(badge, { left: 291, right: 311, top: 41, bottom: 61 });
		host.appendChild(badge);
		const hitTest = createInteractiveOverlayHitTest(() => [host]);

		expect(hitTest({ x: 305, y: 45 })).toBe(true);
		expect(host.hasAttribute("data-pet-overlay-hover")).toBe(true);
	});

	it("ignores unmarked children protruding outside the host", () => {
		const host = createOverlay({ left: 100, right: 300, top: 50, bottom: 150 });
		const child = document.createElement("div");
		stubRect(child, { left: 291, right: 311, top: 41, bottom: 61 });
		host.appendChild(child);
		const hitTest = createInteractiveOverlayHitTest(() => [host]);

		expect(hitTest({ x: 305, y: 45 })).toBe(false);
	});

	it("mirrors hover over first-meeting text while only the close button captures clicks", () => {
		const overlays = new Set<HTMLElement>();
		const dispose = createFirstMeetingSurface(() => {}, overlays)({
			text: "点点我的头吧。",
			invitation: true,
			onEnd() {},
			onDismiss() {},
		});
		try {
			const host = [...overlays][0];
			const close = host.querySelector<HTMLButtonElement>("button")!;
			stubRect(host, { left: 100, right: 300, top: 50, bottom: 150 });
			stubRect(close, { left: 291, right: 311, top: 41, bottom: 61 });
			const hitTest = createInteractiveOverlayHitTest(() => [...overlays]);

			expect(hitTest({ x: 200, y: 100 })).toBe(false);
			expect(host.hasAttribute("data-pet-overlay-hover")).toBe(true);
			expect(hitTest({ x: 295, y: 55 })).toBe(true);
			expect(hitTest({ x: 305, y: 45 })).toBe(true);
			expect(host.hasAttribute("data-pet-overlay-hover")).toBe(true);
			expect(hitTest({ x: 325, y: 45 })).toBe(false);
			expect(host.hasAttribute("data-pet-overlay-hover")).toBe(false);

			host.style.visibility = "hidden";
			expect(hitTest({ x: 305, y: 45 })).toBe(false);
			expect(host.hasAttribute("data-pet-overlay-hover")).toBe(false);
		} finally {
			dispose();
		}
	});

	it("skips hidden overlays together with their hit extensions", () => {
		const host = createOverlay({ left: 100, right: 300, top: 50, bottom: 150 });
		host.hidden = true;
		const badge = document.createElement("button");
		badge.dataset.petOverlayHitExtend = "true";
		stubRect(badge, { left: 291, right: 311, top: 41, bottom: 61 });
		host.appendChild(badge);
		const hitTest = createInteractiveOverlayHitTest(() => [host]);

		expect(hitTest({ x: 200, y: 100 })).toBe(false);
		expect(hitTest({ x: 305, y: 45 })).toBe(false);
		expect(host.hasAttribute("data-pet-overlay-hover")).toBe(false);
	});

	it("tolerates missing overlay sources", () => {
		const hitTest = createInteractiveOverlayHitTest(undefined);
		expect(hitTest({ x: 0, y: 0 })).toBe(false);
	});
});
