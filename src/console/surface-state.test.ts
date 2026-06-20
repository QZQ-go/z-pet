import { describe, expect, it } from "vitest";
import { createConsoleSurfaceState } from "./surface-state";

describe("console surface state", () => {
	it("normalizes the initial section and tracks surface UI flags", () => {
		const fallbackState = createConsoleSurfaceState({
			initialSection: "missing",
		});
		const removedParametersState = createConsoleSurfaceState({
			initialSection: "parameters",
		});

		expect(fallbackState.getSnapshot().activeSection).toBe("traits");
		expect(removedParametersState.getSnapshot().activeSection).toBe("traits");

		const state = createConsoleSurfaceState({
			initialSection: "suite",
		});
		state.setActiveSection("gallery");
		state.setOpenGalleryMenuId("gallery-item-1");
		state.setGalleryUsageFilter("action-group-used");
		state.setGalleryPage(3);
		state.setOpenSuiteMenuId("suite-1");
		state.setSelectedSuiteId("suite-1");
		state.setPendingDeleteSuiteId("suite-2");
		state.setIsExportingSuitePackage(true);
		state.setIsImportingSuitePackage(true);

		expect(state.getSnapshot()).toEqual({
			activeSection: "gallery",
			openGalleryMenuId: "gallery-item-1",
			galleryUsageFilter: "action-group-used",
			galleryPage: 3,
			openSuiteMenuId: "suite-1",
			selectedSuiteId: "suite-1",
			pendingDeleteSuiteId: "suite-2",
			recentlyImportedSuiteId: null,
			isExportingSuitePackage: true,
			isImportingSuitePackage: true,
		});
	});
});
