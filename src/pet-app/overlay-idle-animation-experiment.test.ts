// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startOverlayIdleRendererExperiment } from "./overlay-idle-animation-experiment";
import { createInteractiveOverlayHitTest } from "./runtime";

describe("overlay idle renderer experiment", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("__zpetPetWindowMode", "single-display-overlay");
		vi.stubGlobal("__zpetPetOverlayDevFixtures", true);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("keeps the window clean without the explicit experimental switch", () => {
		vi.stubEnv("VITE_ZPET_OVERLAY_IDLE_AB", "");
		const setRenderer = vi.fn();
		const root = document.createElement("div");
		const overlays = new Set<HTMLElement>();
		const stop = startOverlayIdleRendererExperiment(setRenderer, root, overlays);
		expect(root.childElementCount).toBe(0);
		expect(overlays.size).toBe(0);
		stop();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("switches the idle driver and registers the button as its own hit region", () => {
		vi.stubEnv("VITE_ZPET_OVERLAY_IDLE_AB", "1");
		const setRenderer = vi.fn();
		const root = document.createElement("div");
		const bubble = document.createElement("div");
		const overlays = new Set([bubble as HTMLElement]);
		const stop = startOverlayIdleRendererExperiment(setRenderer, root, overlays);
		const button = root.querySelector("button")!;
		vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 144, 32));
		const hit = createInteractiveOverlayHitTest(() => [...overlays]);
		expect(hit({ x: 130, y: 210 })).toBe(true);
		expect(hit({ x: 95, y: 210 })).toBe(false);
		expect(button.textContent).toContain("B · 静息 rAF");
		button.click();
		expect(button.textContent).toContain("A · 静息 WAAPI");
		expect(button.getAttribute("aria-pressed")).toBe("false");
		expect(setRenderer).toHaveBeenLastCalledWith("waapi");
		button.click();
		expect(button.textContent).toContain("B · 静息 rAF");
		expect(setRenderer).toHaveBeenLastCalledWith("raf");
		expect(setRenderer).toHaveBeenCalledTimes(2);

		stop();
		button.click();
		expect(setRenderer).toHaveBeenCalledTimes(2);
		expect(root.childElementCount).toBe(0);
		expect(overlays).toEqual(new Set([bubble]));
	});
});
