// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startOverlayLeaseFreezeFixture } from "./overlay-lease-freeze-fixture";

describe("overlay lease freeze fixture", () => {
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

	it("never freezes without a positive delay", () => {
		for (const value of ["", "0", "-5", "not-a-number"]) {
			vi.stubEnv("VITE_ZPET_OVERLAY_LEASE_FREEZE_MS", value);
			const onFrozen = vi.fn();
			const allowed = startOverlayLeaseFreezeFixture(onFrozen);
			expect(allowed()).toBe(true);
			vi.advanceTimersByTime(60_000);
			expect(allowed()).toBe(true);
			expect(onFrozen).not.toHaveBeenCalled();
		}
		expect(vi.getTimerCount()).toBe(0);
	});

	it("stops every renewal once the delay elapses and reports it once", () => {
		vi.stubEnv("VITE_ZPET_OVERLAY_LEASE_FREEZE_MS", "15000");
		const onFrozen = vi.fn();
		const allowed = startOverlayLeaseFreezeFixture(onFrozen);
		vi.advanceTimersByTime(14_999);
		expect(allowed()).toBe(true);
		expect(onFrozen).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(allowed()).toBe(false);
		expect(onFrozen).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(30_000);
		expect(allowed()).toBe(false);
		expect(onFrozen).toHaveBeenCalledTimes(1);
	});
});
