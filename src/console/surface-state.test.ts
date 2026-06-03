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

		expect(fallbackState.getSnapshot().activeSection).toBe("overview");
		expect(removedParametersState.getSnapshot().activeSection).toBe("overview");

		const state = createConsoleSurfaceState({
			initialSection: "suite",
		});
		state.setActiveSection("gallery");
		state.setOpenGalleryMenuId("gallery-item-1");
		state.setOpenSuiteMenuId("suite-1");
		state.setPendingDeleteSuiteId("suite-2");
		state.setIsExportingSuitePackage(true);
		state.setIsImportingSuitePackage(true);

		expect(state.getSnapshot()).toEqual({
			activeSection: "gallery",
			openGalleryMenuId: "gallery-item-1",
			openSuiteMenuId: "suite-1",
			pendingDeleteSuiteId: "suite-2",
			recentlyImportedSuiteId: null,
			isExportingSuitePackage: true,
			isImportingSuitePackage: true,
		});
	});
});
