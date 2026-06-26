import { describe, expect, it } from "vitest";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { createInitialPetAppStageViewModel } from "./initial-view-model";

function createInitialViewModelAppearance() {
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

describe("initial-view-model", () => {
	it("creates the first pet stage render model from appearance and saved preferences", () => {
		const viewModel = createInitialPetAppStageViewModel({
			mode: "idle",
			frontAssetSrc: "/front.webp",
			backAssetSrc: "/back.webp",
			petScale: 1.25,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12000,
				restDurationMs: 4500,
			},
			performancePowerMode: "low-power",
			appearance: createInitialViewModelAppearance(),
			appearanceSources: {
				idle: "/custom-idle.webp",
				expression: "",
			},
		});

		expect(viewModel.visualSnapshot).toEqual({
			mode: "idle",
			frontAssetSrc: "/front.webp",
			backAssetSrc: "/back.webp",
		});
		expect(viewModel.petScale).toBe(1.25);
		expect(viewModel.settingsUi).toMatchObject({
			isOpen: false,
			idleRestDelayMs: 12000,
			restDurationMs: 4500,
			performancePowerMode: "low-power",
			customizedSlots: {
				idle: true,
			},
		});
		expect(viewModel.settingsUi?.appearancePreviewSources.idle).toBe(
			"/idle.webp",
		);
		expect(viewModel.settingsUi?.customizedSlots.expression).toBeUndefined();
		expect(
			viewModel.contextMenuGroups
				?.flatMap((group) => group.actions)
				.find((action) => action.id === "toggle-low-power"),
		).toMatchObject({
			label: "省电模式",
			checked: true,
		});
		expect(viewModel.resizeUi).toEqual({
			isMenuOpen: false,
			menuX: 0,
			menuY: 0,
			isEditing: false,
			scaleLabel: "100%",
		});
	});
});
