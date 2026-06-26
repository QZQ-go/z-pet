import { describe, expect, it } from "vitest";
import { createPetPerformanceProfile } from "./pet-performance-profile";

describe("pet performance profile", () => {
	it("uses a conservative but continuous idle cadence on Windows", () => {
		const profile = createPetPerformanceProfile("windows");

		expect(profile.platform).toBe("windows");
		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.targetFps).toBe(30);
	});

	it("keeps browser preview on the neutral high quality cadence", () => {
		const profile = createPetPerformanceProfile("browser");

		expect(profile.platform).toBe("browser");
		expect(profile.idleAnimation.enabled).toBe(true);
		expect(profile.idleAnimation.targetFps).toBe(60);
	});
});
