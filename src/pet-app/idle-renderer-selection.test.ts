import { describe, expect, it } from "vitest";
import { createPetPerformanceProfile } from "../runtime/pet-performance-profile";
import { resolveMainPetIdleAnimationRenderer } from "./idle-renderer-selection";

describe("main pet idle renderer selection", () => {
	it("uses rAF for the tested single-display overlay and keeps WAAPI in the small macOS window", () => {
		const profile = createPetPerformanceProfile("mac");
		expect(resolveMainPetIdleAnimationRenderer(profile, undefined, true)).toBe("raf");
		expect(resolveMainPetIdleAnimationRenderer(profile, undefined, false)).toBe("waapi");
	});

	it("preserves the existing rAF choices for low-power and fixed-rate experiments", () => {
		expect(resolveMainPetIdleAnimationRenderer(
			createPetPerformanceProfile("mac", { powerMode: "low-power" }), undefined, false,
		)).toBe("raf");
		expect(resolveMainPetIdleAnimationRenderer(
			createPetPerformanceProfile("mac", { idleExperiment: "continuous-24fps" }), "continuous-24fps", false,
		)).toBe("raf");
	});
});
