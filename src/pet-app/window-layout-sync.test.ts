// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePetLayoutContract } from "./layout";
import { resolveSubjectFrameAnchorPoint } from "./window-layout";
import { createPetWindowLayoutSyncController } from "./window-layout-sync";
import type { LogicalSizeValue, PetWindowController } from "../shell/pet-window";

const { recordRendererDiagnosticMock } = vi.hoisted(() => ({
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

describe("pet window layout sync", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		recordRendererDiagnosticMock.mockReset();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("waits for the observed window size before completing resize edit exit", async () => {
		const editingLayout = resolvePetLayoutContract(1, true).windowSize;
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		let observedWindowSize: LogicalSizeValue = editingLayout;
		let resolved = false;
		let getWindowOuterSizeCalls = 0;
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
			getWindowOuterSize: vi.fn(async () => {
				getWindowOuterSizeCalls += 1;
				return observedWindowSize;
			}),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
			| "getWindowOuterSize"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		observedWindowSize = runtimeLayout;
		await layoutSync.syncWindowLayout({
			petScale: 1,
			isEditing: false,
			wasEditing: false,
			activeResizeCorner: null,
		});
		observedWindowSize = editingLayout;
		layoutSync.setLastAppliedWindowLayout(editingLayout);
		const syncPromise = layoutSync
			.syncWindowLayout({
				petScale: 1,
				isEditing: false,
				wasEditing: true,
				activeResizeCorner: null,
			})
			.then(() => {
				resolved = true;
			});

		for (let index = 0; index < 4; index += 1) {
			await Promise.resolve();
		}
		expect(getWindowOuterSizeCalls).toBeGreaterThan(0);
		expect(resolved).toBe(false);

		observedWindowSize = runtimeLayout;
		await vi.advanceTimersByTimeAsync(40);
		expect(windowController.syncWindowSizeKeepingCenter).toHaveBeenCalledWith(
			runtimeLayout,
		);
		expect(getWindowOuterSizeCalls).toBeGreaterThan(1);
		await syncPromise;

		expect(resolved).toBe(true);
	});

	it("keeps the subject frame anchored when entering resize editing", async () => {
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		const editingLayout = resolvePetLayoutContract(1, true).windowSize;
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingPoint: vi.fn(async () => {}),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingPoint"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		layoutSync.setLastAppliedWindowLayout(runtimeLayout);
		await layoutSync.syncWindowLayout({
			petScale: 1,
			previousPetScale: 1,
			isEditing: true,
			wasEditing: false,
			activeResizeCorner: null,
		});

		expect(windowController.syncWindowSizeKeepingPoint).toHaveBeenCalledWith(
			editingLayout,
			{
				current: resolveSubjectFrameAnchorPoint(1, false, "top-left", "idle"),
				next: resolveSubjectFrameAnchorPoint(1, true, "top-left", "resize-editing"),
			},
		);
		expect(windowController.syncWindowSizeKeepingCenter).not.toHaveBeenCalled();
	});

	it("waits for the observed window size before completing resize edit entry", async () => {
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		const editingLayout = resolvePetLayoutContract(1, true).windowSize;
		let observedWindowSize: LogicalSizeValue = runtimeLayout;
		let resolved = false;
		let getWindowOuterSizeCalls = 0;
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingPoint: vi.fn(async () => {}),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
			getWindowOuterSize: vi.fn(async () => {
				getWindowOuterSizeCalls += 1;
				return observedWindowSize;
			}),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingPoint"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
			| "getWindowOuterSize"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		layoutSync.setLastAppliedWindowLayout(runtimeLayout);
		const syncPromise = layoutSync
			.syncWindowLayout({
				petScale: 1,
				previousPetScale: 1,
				isEditing: true,
				wasEditing: false,
				activeResizeCorner: null,
			})
			.then(() => {
				resolved = true;
			});

		for (let index = 0; index < 4; index += 1) {
			await Promise.resolve();
		}
		expect(getWindowOuterSizeCalls).toBeGreaterThan(0);
		expect(resolved).toBe(false);

		observedWindowSize = editingLayout;
		await vi.advanceTimersByTimeAsync(40);
		expect(windowController.syncWindowSizeKeepingPoint).toHaveBeenCalledWith(
			editingLayout,
			{
				current: resolveSubjectFrameAnchorPoint(1, false, "top-left", "idle"),
				next: resolveSubjectFrameAnchorPoint(1, true, "top-left", "resize-editing"),
			},
		);
		expect(getWindowOuterSizeCalls).toBeGreaterThan(1);
		await syncPromise;

		expect(resolved).toBe(true);
	});

	it("keeps the subject frame anchored when exiting resize editing", async () => {
		const editingLayout = resolvePetLayoutContract(1, true).windowSize;
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingPoint: vi.fn(async () => {}),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
			getWindowOuterSize: vi.fn(async () => runtimeLayout),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingPoint"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
			| "getWindowOuterSize"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		layoutSync.setLastAppliedWindowLayout(editingLayout);
		await layoutSync.syncWindowLayout({
			petScale: 1,
			previousPetScale: 1,
			isEditing: false,
			wasEditing: true,
			activeResizeCorner: null,
		});

		expect(windowController.syncWindowSizeKeepingPoint).toHaveBeenCalledWith(
			runtimeLayout,
			{
				current: resolveSubjectFrameAnchorPoint(1, true, "top-left", "resize-editing"),
				next: resolveSubjectFrameAnchorPoint(1, false, "top-left", "idle"),
			},
		);
		expect(windowController.syncWindowSizeKeepingCenter).not.toHaveBeenCalled();
	});

	it("keeps the dragged corner anchor when exiting resize editing", async () => {
		const editingLayout = resolvePetLayoutContract(1, true).windowSize;
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingPoint: vi.fn(async () => {}),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
			getWindowOuterSize: vi.fn(async () => runtimeLayout),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingPoint"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
			| "getWindowOuterSize"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		layoutSync.setLastAppliedWindowLayout(editingLayout);
		await layoutSync.syncWindowLayout({
			petScale: 1,
			previousPetScale: 1,
			isEditing: false,
			wasEditing: true,
			activeResizeCorner: "top-right",
		});

		expect(windowController.syncWindowSizeKeepingPoint).toHaveBeenCalledWith(
			runtimeLayout,
			{
				current: resolveSubjectFrameAnchorPoint(1, true, "bottom-left", "resize-editing"),
				next: resolveSubjectFrameAnchorPoint(1, false, "bottom-left", "idle"),
			},
		);
		expect(windowController.syncWindowSizeKeepingCenter).not.toHaveBeenCalled();
	});

	it("uses the previous scale for the current drag anchor while resize editing stays active", async () => {
		const previousScale = 1;
		const nextScale = 1.1;
		const previousLayout = resolvePetLayoutContract(previousScale, true).windowSize;
		const nextLayout = resolvePetLayoutContract(nextScale, true).windowSize;
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingPoint: vi.fn(async () => {}),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingPoint"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		layoutSync.setLastAppliedWindowLayout(previousLayout);
		await layoutSync.syncWindowLayout({
			petScale: nextScale,
			previousPetScale: previousScale,
			isEditing: true,
			wasEditing: true,
			activeResizeCorner: "top-right",
		});

		expect(windowController.syncWindowSizeKeepingPoint).toHaveBeenCalledWith(
			nextLayout,
			{
				current: resolveSubjectFrameAnchorPoint(previousScale, true, "bottom-left", "resize-editing"),
				next: resolveSubjectFrameAnchorPoint(nextScale, true, "bottom-left", "resize-editing"),
			},
		);
		expect(windowController.syncWindowSizeKeepingCenter).not.toHaveBeenCalled();
	});

	it("records resize sync failures without interrupting resize recovery", async () => {
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		const error = new Error("native resize failed");
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingCenter: vi.fn(async () => {
				throw error;
			}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
		layoutSync.setLastAppliedWindowLayout({ width: 1, height: 1 });
		await layoutSync.syncWindowLayout({
			petScale: 1,
			isEditing: false,
			wasEditing: false,
			activeResizeCorner: null,
		});

		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "main",
			category: "window-layout-sync-failed",
			severity: "warn",
			message: "failed to sync pet window layout",
			error,
			payload: {
				width: runtimeLayout.width,
				height: runtimeLayout.height,
				isEditing: false,
				wasEditing: false,
				activeResizeCorner: null,
			},
		});
	});

	it("records initial reveal failures while preserving the rejection", async () => {
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		const error = new Error("native show failed");
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
			showWindow: vi.fn(async () => {
				throw error;
			}),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
			| "showWindow"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();

		await expect(
			layoutSync.syncWindowLayout({
				petScale: 1,
				isEditing: false,
				wasEditing: false,
				activeResizeCorner: null,
			}),
		).rejects.toThrow("native show failed");

		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "main",
			category: "window-initial-reveal-failed",
			severity: "warn",
			message: "failed to reveal initial pet window",
			error,
			payload: {
				width: runtimeLayout.width,
				height: runtimeLayout.height,
				initialReveal: true,
			},
		});
	});

	it("can suppress the initial WebView reveal for native pet surface spikes", async () => {
		const runtimeLayout = resolvePetLayoutContract(1, false).windowSize;
		const windowController = {
			loadSavedWindowOuterPosition: vi.fn(async () => null),
			syncWindowSizeKeepingCenter: vi.fn(async () => {}),
			syncWindowSizeKeepingBottomCenter: vi.fn(async () => {}),
			showWindow: vi.fn(async () => {}),
		} satisfies Pick<
			PetWindowController,
			| "loadSavedWindowOuterPosition"
			| "syncWindowSizeKeepingCenter"
			| "syncWindowSizeKeepingBottomCenter"
			| "showWindow"
		>;
		const layoutSync = createPetWindowLayoutSyncController({
			windowController: windowController as unknown as PetWindowController,
			suppressInitialWindowReveal: true,
		});

		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();

		await layoutSync.syncWindowLayout({
			petScale: 1,
			isEditing: false,
			wasEditing: false,
			activeResizeCorner: null,
		});

		expect(windowController.syncWindowSizeKeepingCenter).toHaveBeenCalledWith(
			runtimeLayout,
		);
		expect(windowController.showWindow).not.toHaveBeenCalled();
	});
});
