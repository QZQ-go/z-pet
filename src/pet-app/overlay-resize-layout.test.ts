import { describe, expect, it } from "vitest";
import { resolveOverlayResizeLayout } from "./overlay-resize-layout";

describe("single-display resize controls", () => {
	const toolbar = { width: 156, height: 40 };
	const visual = { x: 430, y: 150, width: 240, height: 400 };
	const viewport = { width: 1100, height: 760 };

	it("centers the toolbar beneath the visible sprite when it fits", () => {
		const layout = resolveOverlayResizeLayout(visual, viewport, toolbar, 10);
		expect(layout.toolbar).toEqual({ x: 472, y: 578 });
	});

	it.each([724, 760])("flips above the frame at the default or bottom edge (feet at %i)", (feet) => {
		const layout = resolveOverlayResizeLayout({ ...visual, y: feet - visual.height }, viewport, toolbar, 10);
		expect(layout.toolbar.y + toolbar.height).toBeLessThan(layout.frame.top);
		expect(layout.frame.bottom).toBeLessThan(viewport.height);
	});

	it.each([0, 400])("keeps the toolbar and handles inside a short work area (x=%i)", (x) => {
		const layout = resolveOverlayResizeLayout(
			{ x, y: 0, width: 160, height: 420 }, { width: 560, height: 420 }, toolbar, 10,
		);
		expect(layout.frame.left).toBeGreaterThan(0);
		expect(layout.frame.right).toBeLessThan(560);
		expect(layout.toolbar.x).toBeGreaterThan(0);
		expect(layout.toolbar.x + toolbar.width).toBeLessThan(560);
		if (x === 0) expect(layout.toolbar.x).toBeGreaterThan(layout.frame.right);
		else expect(layout.toolbar.x + toolbar.width).toBeLessThan(layout.frame.left);
	});
});
