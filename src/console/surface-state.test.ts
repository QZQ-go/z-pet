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

		expect(fallbackState.getSnapshot().activeSection).toBe("general");
		expect(removedParametersState.getSnapshot().activeSection).toBe("general");

		const state = createConsoleSurfaceState({
			initialSection: "suite",
		});
		state.setActiveSection("gallery");
		state.setOpenGalleryMenuId("gallery-item-1");
		state.setGallerySourceFilter("system");
		state.setGallerySearchQuery("手机");
		state.setGalleryUsageFilter("action-group-used");
		state.setGalleryPage(3);
		state.setOpenSuiteMenuId("suite-1");
		state.setPendingDeleteSuiteId("suite-2");
		state.setIsExportingSuitePackage(true);
		state.setIsImportingSuitePackage(true);

		expect(state.getSnapshot()).toEqual({
			activeSection: "gallery",
			openGalleryMenuId: "gallery-item-1",
			galleryMediaFilter: "all",
			gallerySourceFilter: "system",
			gallerySearchQuery: "手机",
			galleryUsageFilter: "action-group-used",
			galleryPage: 3,
			gallerySelectionMode: false,
			gallerySelectionSuiteId: null,
			gallerySelectedItemIds: [],
			pendingGalleryDeleteRequest: null,
			isDeletingGalleryItems: false,
			openSuiteMenuId: "suite-1",
			pendingDeleteSuiteId: "suite-2",
			pendingDeleteSpaceProbe: null,
			recentlyImportedSuiteId: null,
			isExportingSuitePackage: true,
			isImportingSuitePackage: true,
		});
	});

	it("keeps gallery selection suite scoped and freezes delete requests", () => {
		const state = createConsoleSurfaceState({ initialSection: "gallery" });
		state.setGallerySelectionMode(true);
		state.setGallerySelectionSuiteId("suite-a");
		state.setGallerySelectionMode(true);
		state.setGallerySelectedItemIds(["one", "one", "two"]);
		state.setPendingGalleryDeleteRequest({ suiteId: "suite-a", itemIds: ["one", "two"] });
		state.setIsDeletingGalleryItems(true);

		expect(state.getSnapshot().gallerySelectedItemIds).toEqual(["one", "two"]);
		expect(state.getSnapshot().pendingGalleryDeleteRequest).toEqual({
			suiteId: "suite-a",
			itemIds: ["one", "two"],
		});

		state.reconcileGallerySelection("suite-a", ["two"]);
		expect(state.getSnapshot().gallerySelectedItemIds).toEqual(["two"]);
		expect(state.getSnapshot().pendingGalleryDeleteRequest).toEqual({
			suiteId: "suite-a",
			itemIds: ["one", "two"],
		});

		state.setGallerySelectionSuiteId("suite-b");
		expect(state.getSnapshot().gallerySelectionMode).toBe(false);
		expect(state.getSnapshot().gallerySelectedItemIds).toEqual([]);
		expect(state.getSnapshot().pendingGalleryDeleteRequest).toBeNull();
		expect(state.getSnapshot().isDeletingGalleryItems).toBe(true);
	});

	it("defaults the gallery source filter to all images with an empty search query", () => {
		const state = createConsoleSurfaceState({ initialSection: "gallery" });
		const snapshot = state.getSnapshot();

		expect(snapshot.gallerySourceFilter).toBe("all");
		expect(snapshot.gallerySearchQuery).toBe("");
	});

	it("keeps gallery source filter and search query when leaving the gallery section", () => {
		const state = createConsoleSurfaceState({ initialSection: "gallery" });
		state.setGallerySelectionMode(true);
		state.toggleGallerySelectedItemId("one");
		state.setGallerySourceFilter("system");
		state.setGallerySearchQuery("手机");

		state.setActiveSection("traits");

		expect(state.getSnapshot().gallerySelectionMode).toBe(false);
		expect(state.getSnapshot().gallerySelectedItemIds).toEqual([]);
		expect(state.getSnapshot().gallerySourceFilter).toBe("system");
		expect(state.getSnapshot().gallerySearchQuery).toBe("手机");
	});

	it.each(["exit-selection", "leave-gallery"] as const)("clears selection and confirmation when %s", (reason) => {
		const state = createConsoleSurfaceState({ initialSection: "gallery" });
		state.setGallerySelectionSuiteId("suite-a");
		state.setGallerySelectionMode(true);
		state.toggleGallerySelectedItemId("one");
		state.setPendingGalleryDeleteRequest({ suiteId: "suite-a", itemIds: ["one"] });

		if (reason === "exit-selection") {
			state.setGallerySelectionMode(false);
		} else {
			state.setActiveSection("traits");
		}

		expect(state.getSnapshot().gallerySelectionMode).toBe(false);
		expect(state.getSnapshot().gallerySelectionSuiteId).toBeNull();
		expect(state.getSnapshot().gallerySelectedItemIds).toEqual([]);
		expect(state.getSnapshot().pendingGalleryDeleteRequest).toBeNull();
	});

	it("returns detached selection and request arrays", () => {
		const state = createConsoleSurfaceState({ initialSection: "gallery" });
		const ids = ["one", "two"];
		state.setGallerySelectedItemIds(ids);
		state.setPendingGalleryDeleteRequest({ suiteId: "suite-a", itemIds: ids });
		ids.push("caller-mutated");
		const snapshot = state.getSnapshot();
		(snapshot.gallerySelectedItemIds as string[]).push("snapshot-mutated");
		(snapshot.pendingGalleryDeleteRequest!.itemIds as string[]).push("snapshot-mutated");

		expect(state.getSnapshot().gallerySelectedItemIds).toEqual(["one", "two"]);
		expect(state.getSnapshot().pendingGalleryDeleteRequest?.itemIds).toEqual(["one", "two"]);
	});
});
