// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import {
	isSingleDisplayPetOverlayMode,
	resolvePetOverlayViewportPoint,
} from "./window-mode";

describe("pet window mode", () => {
	const originalMode = window.__zpetPetWindowMode;
	afterEach(() => {
		if (originalMode === undefined) delete window.__zpetPetWindowMode;
		else window.__zpetPetWindowMode = originalMode;
	});

	it("only enables the explicitly injected overlay mode", () => {
		window.__zpetPetWindowMode = "small-window";
		expect(isSingleDisplayPetOverlayMode()).toBe(false);
		window.__zpetPetWindowMode = "single-display-overlay";
		expect(isSingleDisplayPetOverlayMode()).toBe(import.meta.env.DEV);
	});

	it("converts global physical cursor coordinates into overlay logical viewport coordinates", () => {
		expect(resolvePetOverlayViewportPoint(
			{ x: 1800, y: 600 },
			{ origin: { x: 800, y: 200 }, scaleFactor: 2 },
		)).toEqual({ x: 100, y: 100 });
	});

	it("uses logical cursor coordinates directly on macOS", () => {
		expect(resolvePetOverlayViewportPoint(
			{ x: 950, y: 430, space: "logical" },
			{ origin: { x: 800, y: 200 }, scaleFactor: 2 },
		)).toEqual({ x: 150, y: 230 });
	});
});
