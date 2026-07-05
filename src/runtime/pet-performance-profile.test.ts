import { describe, expect, it } from "vitest";
import { createPetPerformanceProfile } from "./pet-performance-profile";

describe("pet performance profile", () => {
	it("uses a conservative but continuous idle cadence on Windows", () => {
		const profile = createPetPerformanceProfile("windows");

		expect(profile.platform).toBe("windows");
		expect(profile.powerMode).toBe("default");
		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.targetFps).toBe(30);
		expect(profile.visualEffects.mode).toBe("default");
		expect(profile.visualEffects.disabledLoopEffectPresets).toEqual([]);
	});

	it("keeps browser preview on the neutral high quality cadence", () => {
		const profile = createPetPerformanceProfile("browser");

		expect(profile.platform).toBe("browser");
		expect(profile.powerMode).toBe("default");
		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.targetFps).toBe(60);
		expect(profile.visualEffects.mode).toBe("default");
		expect(profile.visualEffects.disabledLoopEffectPresets).toEqual([]);
	});

	it("reserves an explicit Windows low power profile without changing the default path", () => {
		const profile = createPetPerformanceProfile("windows", {
			powerMode: "low-power",
		});

		expect(profile.platform).toBe("windows");
		expect(profile.powerMode).toBe("low-power");
		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.targetFps).toBe(15);
		expect(profile.idleAnimation.translateYPx).toBeLessThan(4);
		expect(profile.idleAnimation.rotateDeg).toBeLessThan(1.6);
		expect(profile.idleAnimation.scaleAmplitude).toBeLessThan(0.018);
		expect(profile.visualEffects.mode).toBe("reduced");
		expect(profile.visualEffects.disabledLoopEffectPresets).toEqual([
			"overshoot-bounce",
			"freeze-then-release",
			"peek-hide-reveal",
			"alert-pop",
			"soft-opacity-breath",
		]);
	});

	it("supports an explicit Mac low power profile for idle measurement", () => {
		const profile = createPetPerformanceProfile("mac", {
			powerMode: "low-power",
		});

		expect(profile.platform).toBe("mac");
		expect(profile.powerMode).toBe("low-power");
		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.targetFps).toBe(30);
		expect(profile.idleAnimation.translateYPx).toBeLessThan(4);
		expect(profile.idleAnimation.rotateDeg).toBeLessThan(1.6);
		expect(profile.idleAnimation.scaleAmplitude).toBeLessThan(0.018);
		expect(profile.visualEffects.mode).toBe("reduced");
		expect(profile.visualEffects.disabledLoopEffectPresets).toEqual([
			"overshoot-bounce",
			"freeze-then-release",
			"peek-hide-reveal",
			"alert-pop",
			"soft-opacity-breath",
		]);
	});

	it("still ignores low power requests on Linux for now", () => {
		const profile = createPetPerformanceProfile("linux", {
			powerMode: "low-power",
		});

		expect(profile.platform).toBe("linux");
		expect(profile.powerMode).toBe("default");
		expect(profile.idleAnimation.targetFps).toBe(60);
		expect(profile.visualEffects.mode).toBe("default");
		expect(profile.visualEffects.disabledLoopEffectPresets).toEqual([]);
	});

	it("can apply a Windows continuous 24fps idle experiment", () => {
		const profile = createPetPerformanceProfile("windows", {
			idleExperiment: "continuous-24fps",
		});

		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.cadence).toBe("continuous");
		expect(profile.idleAnimation.targetFps).toBe(24);
	});

	it("can apply a Mac continuous 24fps idle experiment", () => {
		const profile = createPetPerformanceProfile("mac", {
			powerMode: "low-power",
			idleExperiment: "continuous-24fps",
		});

		expect(profile.powerMode).toBe("low-power");
		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.cadence).toBe("continuous");
		expect(profile.idleAnimation.targetFps).toBe(24);
	});

	it("can apply a Windows-only continuous 15fps idle experiment", () => {
		const profile = createPetPerformanceProfile("windows", {
			idleExperiment: "continuous-15fps",
		});

		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.cadence).toBe("continuous");
		expect(profile.idleAnimation.targetFps).toBe(15);
	});

	it("does not apply the 15fps idle experiment on Mac", () => {
		const profile = createPetPerformanceProfile("mac", {
			powerMode: "low-power",
			idleExperiment: "continuous-15fps",
		});

		expect(profile.powerMode).toBe("low-power");
		expect(profile.idleAnimation.cadence).toBe("continuous");
		expect(profile.idleAnimation.targetFps).toBe(30);
	});

	it("can apply a Windows-only static idle experiment", () => {
		const profile = createPetPerformanceProfile("windows", {
			idleExperiment: "static",
		});

		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.cadence).toBe("static");
		expect(profile.idleAnimation.targetFps).toBe(1);
	});

	it("does not apply the static idle experiment on Mac", () => {
		const profile = createPetPerformanceProfile("mac", {
			powerMode: "low-power",
			idleExperiment: "static",
		});

		expect(profile.powerMode).toBe("low-power");
		expect(profile.idleAnimation.cadence).toBe("continuous");
		expect(profile.idleAnimation.targetFps).toBe(30);
	});

	it("does not apply idle experiments outside Windows and Mac", () => {
		const profile = createPetPerformanceProfile("browser", {
			idleExperiment: "continuous-24fps",
		});

		expect(profile.idleAnimation.cadence).toBe("continuous");
		expect(profile.idleAnimation.targetFps).toBe(60);
	});
});
