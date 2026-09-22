import { describe, expect, it } from "vitest";
import { createInitialPetAppStageViewModel } from "./initial-view-model";

describe("initial-view-model", () => {
	it("creates the first pet stage render model from appearance and saved preferences", () => {
		const viewModel = createInitialPetAppStageViewModel({
			mode: "idle",
			frontAssetSrc: "/front.webp",
			backAssetSrc: "/back.webp",
			petScale: 1.25,
		});

		expect(viewModel.visualSnapshot).toEqual({
			mode: "idle",
			frontAssetSrc: "/front.webp",
			backAssetSrc: "/back.webp",
		});
		expect(viewModel.petScale).toBe(1.25);
		expect(viewModel).not.toHaveProperty("settingsUi");
		expect(
			viewModel.contextMenuGroups
				?.flatMap((group) => group.actions)
				.find((action) => action.id === "toggle-low-power"),
		).toBeUndefined();
		expect(viewModel.resizeUi).toEqual({
			isMenuOpen: false,
			menuX: 0,
			menuY: 0,
			isEditing: false,
			scaleLabel: "100%",
		});
	});
});
