import { describe, expect, it } from "vitest";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { createAppearancePreviewSources } from "../state/pet-appearance-preferences";
import { sanitizePetPreferences } from "../state/pet-preferences";
import { createConsolePreferencesProjection } from "./preferences-projection";

function createProjectionTestAppearance() {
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

describe("preferences-projection", () => {
	it("creates traits draft from a saved AI persona", () => {
		const preferences = sanitizePetPreferences({
			aiPersona: {
				schemaVersion: 1,
				identity: {
					name: "小纸",
					avatarSrc: "data:image/png;base64,AVATAR",
					species: "paper spirit",
				},
				soul: {
					coreTraits: ["温柔 80", "幽默 65"],
					relationshipToUser: "写代码搭子",
				},
				speechStyle: {
					tone: "轻快",
					catchphrases: ["收到"],
				},
				behaviorHints: {
					responseLength: "short",
				},
			},
		});

		const projection = createConsolePreferencesProjection({
			appearance: createProjectionTestAppearance(),
			preferences,
		});

		expect(projection.traitsDraft).toMatchObject({
			name: "小纸",
			avatarSrc: "data:image/png;base64,AVATAR",
			identityBrief: "paper spirit",
			soulPrompt: "温柔 80\n幽默 65\n与用户关系：写代码搭子\n说话风格：轻快\n口癖：收到\n回复长短：short",
		});
	});

	it("uses an empty traits draft when preferences omit AI persona", () => {
		const projection = createConsolePreferencesProjection({
			appearance: createProjectionTestAppearance(),
			preferences: sanitizePetPreferences({
				suiteLibrary: {
					activeSuiteId: "suite-user",
					suites: [
						{
							id: "suite-user",
							name: "Q版流萤",
							provenance: { type: "user" },
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			}),
		});

		expect(projection.traitsDraft).toMatchObject({
			name: "",
			avatarSrc: "",
			identityBrief: "",
			soulPrompt: "",
			memorySummary: "",
		});
	});

	it("projects suite-scoped appearance sources into the console appearance config", () => {
		const preferences = sanitizePetPreferences({
			appearanceSources: {
				idle: "/custom-idle.webp",
			},
		});

		const projection = createConsolePreferencesProjection({
			appearance: createProjectionTestAppearance(),
			preferences,
		});

		expect(createAppearancePreviewSources(projection.appearanceConfig)).toMatchObject({
			idle: "/custom-idle.webp",
			working: "/working.webp",
		});
	});
});
