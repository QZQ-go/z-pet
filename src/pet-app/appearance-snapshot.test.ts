import { describe, expect, it } from "vitest";
import {
	createAppearancePreviewSources,
	createSuiteScopedAppearanceSources,
} from "../state/pet-appearance-preferences";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetPreferences } from "../state/pet-preferences";
import { createPetAppAppearanceSnapshotFromPreferences } from "./appearance-snapshot";

function createAppearanceSnapshotTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/idle.webp",
		working: "/working.webp",
		"rest-phone": "/rest-phone.webp",
		"rest-tiptoe": "/rest-tiptoe.webp",
		"rest-popsicle": "/rest-popsicle.webp",
		"rest-looking": "/rest-looking.webp",
		"feedback-head-pat": "/feedback-head-pat.webp",
		"feedback-shy": "/feedback-shy.webp",
		"feedback-phone-call": "/feedback-phone-call.webp",
		expression: "/expression.webp",
	});
}

function createAppearanceSnapshotPreferences(
	overrides: Partial<Pick<PetPreferences, "appearanceSources" | "suiteLibrary">>,
): Pick<PetPreferences, "appearanceSources" | "suiteLibrary"> {
	return {
		appearanceSources: {},
		suiteLibrary: {
			activeSuiteId: "default-suite",
			suites: [
				{
					id: "default-suite",
					name: "Default",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
			],
		},
		...overrides,
	};
}

describe("appearance-snapshot", () => {
	it("applies saved sources and returns the suite-scoped sources used", () => {
		const preferences = createAppearanceSnapshotPreferences({
			appearanceSources: {
				idle: "/custom-idle.webp",
				"feedback-shy": "/custom-shy.webp",
			},
		});

		const snapshot = createPetAppAppearanceSnapshotFromPreferences({
			baseAppearance: createAppearanceSnapshotTestAppearance(),
			preferences,
		});

		expect(snapshot.appearanceSources).toEqual(
			createSuiteScopedAppearanceSources(preferences),
		);
		expect(createAppearancePreviewSources(snapshot.appearance)).toMatchObject({
			idle: "/custom-idle.webp",
			"feedback-shy": "/custom-shy.webp",
			working: "/working.webp",
		});
	});

	it("preserves non-default suite blank optional fallbacks", () => {
		const preferences = createAppearanceSnapshotPreferences({
			appearanceSources: {
				idle: "/ganyu-idle.webp",
			},
			suiteLibrary: {
				activeSuiteId: "user-ganyu-suite",
				suites: [
					{
						id: "default-suite",
						name: "Default",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
					{
						id: "user-ganyu-suite",
						name: "Q Ganyu",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "/ganyu-idle.webp",
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		const snapshot = createPetAppAppearanceSnapshotFromPreferences({
			baseAppearance: createAppearanceSnapshotTestAppearance(),
			preferences,
		});

		expect(snapshot.appearanceSources).toMatchObject({
			idle: "/ganyu-idle.webp",
			"feedback-thinking": "",
			expression: "",
			"expression-singing": "",
			"expression-crying": "",
			"expression-angry": "",
		});
		expect(createAppearancePreviewSources(snapshot.appearance)).toMatchObject({
			idle: "/ganyu-idle.webp",
			"feedback-thinking": "",
			expression: "",
			"expression-singing": "",
			"expression-crying": "",
			"expression-angry": "",
		});
	});
});
