// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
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
