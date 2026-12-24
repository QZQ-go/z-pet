// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
	canUsePetOverlayDevFixtures,
	isSingleDisplayPetOverlayMode,
	resolvePetOverlayViewportPoint,
} from "./window-mode";

describe("pet window mode", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	it.each([true, false])("follows the native mode in dev and release (dev=%s)", (dev) => {
		vi.stubEnv("DEV", dev);
		expect(isSingleDisplayPetOverlayMode()).toBe(false);
		vi.stubGlobal("__zpetPetWindowMode", "small-window");
		expect(isSingleDisplayPetOverlayMode()).toBe(false);
		vi.stubGlobal("__zpetPetWindowMode", "single-display-overlay");
		expect(isSingleDisplayPetOverlayMode()).toBe(true);
		expect(canUsePetOverlayDevFixtures()).toBe(false);
		vi.stubGlobal("__zpetPetOverlayDevFixtures", true);
		expect(canUsePetOverlayDevFixtures()).toBe(dev);
		vi.stubGlobal("__zpetPetWindowMode", "small-window");
		expect(canUsePetOverlayDevFixtures()).toBe(false);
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
