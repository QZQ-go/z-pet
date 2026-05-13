import { describe, expect, it } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createConsolePreferencesState } from "./preferences-state";

function createConsoleTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/idle.png",
		working: "/working.png",
		"rest-phone": "/rest-phone.png",
		"rest-tiptoe": "/rest-tiptoe.png",
		"rest-popsicle": "/rest-popsicle.png",
		"rest-looking": "/rest-looking.png",
		"feedback-head-pat": "/feedback-head-pat.png",
		"feedback-shy": "/feedback-shy.png",
		"feedback-phone-call": "/feedback-phone-call.png",
	});
}

describe("console preferences state", () => {
	it("tracks preferences, derived appearance, and local write state together", () => {
		const preferences = createDefaultPetPreferences();
		const controller = createConsolePreferencesState({
			appearance: createConsoleTestAppearance(),
			preferences,
		});

		let wasApplyingLocalWrite = false;
		const nextPreferences = {
			...preferences,
			petScale: 1.25,
		};
		const returnedPreferences = controller.applyLocalPreferenceUpdate(() => {
			wasApplyingLocalWrite = controller.isApplyingLocalPreferenceWrite();
			return nextPreferences;
		});

		expect(wasApplyingLocalWrite).toBe(true);
		expect(controller.isApplyingLocalPreferenceWrite()).toBe(false);
		expect(returnedPreferences).toBe(nextPreferences);
		expect(controller.getPreferences()).toBe(nextPreferences);
		expect(controller.getAppearanceConfig().assets.idle.src).toBe("/idle.png");
	});

	it("refreshes projection from external snapshots while preserving explicit draft writes", () => {
		const preferences = createDefaultPetPreferences();
		const controller = createConsolePreferencesState({
			appearance: createConsoleTestAppearance(),
			preferences,
		});

		controller.setTraitsDraft({
			...controller.getTraitsDraft(),
			name: "Draft name",
		});
		expect(controller.getTraitsDraft().name).toBe("Draft name");

		controller.syncSnapshot({
			...preferences,
			aiPersona: {
				schemaVersion: 1,
				identity: {
					name: "Synced name",
				},
				soul: {
					coreTraits: ["温柔 80"],
				},
				speechStyle: {
					tone: "bright",
				},
			},
		});

		expect(controller.getTraitsDraft().name).toBe("Synced name");
		expect(controller.getTraitsDraft().soulPrompt).toContain("温柔 80");
		expect(controller.getTraitsDraft().soulPrompt).toContain("说话风格：bright");
	});
});
