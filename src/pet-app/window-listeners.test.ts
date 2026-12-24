// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachPetWindowListeners } from "./window-listeners";
import { createWindowControllerSpy, flushMicrotasks } from "./test-helpers";
import type { PetControlSurface } from "./control-surface";
import type { PetMode } from "../runtime/pet-state";

const { recordRendererDiagnosticMock } = vi.hoisted(() => ({
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

function createRuntimeSpy() {
	return {
		setRenderingActive: vi.fn(),
		syncInteractivityFromCursor: vi.fn(async () => {}),
		enableCursorWindowGeometryCache: vi.fn(),
		invalidateCursorWindowGeometry: vi.fn(),
	};
}

describe("pet window listeners", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		recordRendererDiagnosticMock.mockReset();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it.each([true, false])("invalidates cursor geometry on native events and caches only with complete subscriptions (%s)", async (subscribed) => {
		const windowController = createWindowControllerSpy();
		if (!subscribed) vi.spyOn(windowController, "onScaleChanged").mockResolvedValue(null);
		const runtime = createRuntimeSpy();
		attachPetWindowListeners({
			windowController,
			runtime,
			controlSurface: { isResizeEditing: () => false, getWindowLayoutMode: () => "idle" } as PetControlSurface,
			maxPetScale: 1, shouldDeferNativeResizeCorrection: false,
			getCurrentEffectivePetScale: () => 1, getCurrentMode: () => "idle",
			setLastAppliedWindowLayout: vi.fn(), applyPetScale: vi.fn(), refreshVisualBounds: vi.fn(),
		});
		await flushMicrotasks(4);
		expect(runtime.enableCursorWindowGeometryCache).toHaveBeenCalledTimes(subscribed ? 1 : 0);

		await windowController.triggerMove({ x: 200, y: 400 });
		await windowController.triggerResize({ width: 500, height: 700 });
		await windowController.triggerScaleChange();
		expect(runtime.invalidateCursorWindowGeometry).toHaveBeenCalledTimes(subscribed ? 3 : 2);
	});

	it("leaves cursor polling and native geometry to the overlay during resize editing", async () => {
		const windowController = createWindowControllerSpy();
		const setInterval = vi.spyOn(window, "setInterval");
		attachPetWindowListeners({
			windowController,
			runtime: createRuntimeSpy(),
			controlSurface: { isResizeEditing: () => true } as PetControlSurface,
			maxPetScale: 1,
			shouldDeferNativeResizeCorrection: false,
			getCurrentEffectivePetScale: () => 1,
			getCurrentMode: () => "idle",
			setLastAppliedWindowLayout: vi.fn(),
			applyPetScale: vi.fn(),
			refreshVisualBounds: vi.fn(),
			overlayWindow: true,
		});
		expect(setInterval).not.toHaveBeenCalled();
		await windowController.triggerMove({ x: 0, y: 24 });
		await windowController.triggerResize({ width: 1440, height: 876 });
		expect(windowController.syncWindowSizeCalls).toEqual([]);
		expect(windowController.saveWindowOuterPositionCalls).toEqual([]);
	});

	it("does not persist temporary menu frame positions as the next launch position", async () => {
		const windowController = createWindowControllerSpy();
		let menuActive = true;
		attachPetWindowListeners({
			windowController,
			runtime: createRuntimeSpy(),
			controlSurface: { isContextMenuLayoutActive: () => menuActive } as PetControlSurface,
			maxPetScale: 1, shouldDeferNativeResizeCorrection: false,
			getCurrentEffectivePetScale: () => 1, getCurrentMode: () => 'idle',
			setLastAppliedWindowLayout: vi.fn(), applyPetScale: vi.fn(), refreshVisualBounds: vi.fn(),
		});
		await windowController.triggerMove({ x: 120, y: 200 });
		expect(windowController.saveWindowOuterPositionCalls).toEqual([]);
		menuActive = false;
		await windowController.triggerMove({ x: 300, y: 400 });
		expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 300, y: 400 }]);
	});

	it("saves drag positions in the expanded reply layout and ignores stale native events after restoration", async () => {
		const windowController = createWindowControllerSpy();
		let expanded = true;
		let transitioning = true;
		let version = 1;
		const current = vi.spyOn(windowController, "getWindowOuterPosition");
		attachPetWindowListeners({
			windowController,
			runtime: createRuntimeSpy(),
			controlSurface: {
				hasReplyBubbleLayout: () => expanded,
				getReplyBubbleLayoutVersion: () => version,
				isReplyBubbleWindowTransitioning: () => transitioning,
			} as PetControlSurface,
			maxPetScale: 1, shouldDeferNativeResizeCorrection: false,
			getCurrentEffectivePetScale: () => 1, getCurrentMode: () => 'idle',
			setLastAppliedWindowLayout: vi.fn(), applyPetScale: vi.fn(), refreshVisualBounds: vi.fn(),
		});
		await windowController.triggerMove({ x: 120, y: 200 });
		expect(windowController.saveWindowOuterPositionCalls).toEqual([]);
		transitioning = false;
		current.mockResolvedValue({ x: 155, y: 210 });
		await windowController.triggerMove({ x: 155, y: 210 });
		expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 155, y: 210 }]);
		expanded = false;
		++version;
		current.mockResolvedValue({ x: 367, y: 210 });
		await windowController.triggerMove({ x: 155, y: 210 });
		expect(windowController.saveWindowOuterPositionCalls).toHaveLength(1);
		await windowController.triggerMove({ x: 367, y: 210 });
		await windowController.triggerMove({ x: 155, y: 210 });
		expect(windowController.saveWindowOuterPositionCalls).toEqual([{ x: 155, y: 210 }, { x: 367, y: 210 }]);
	});

	it("records a low-sensitivity diagnostic when resize correction fails", async () => {
		const windowController = createWindowControllerSpy();
		windowController.syncWindowSizeKeepingCenter = vi.fn(async () => {
			throw new Error("resize sync failed");
		});

		const setLastAppliedWindowLayout = vi.fn();
		const controlSurface = {
			isResizeEditing: () => true,
			hasActiveManualResizeSession: () => false,
			getActiveResizeCorner: () => null,
			syncResizePreviewScale: vi.fn(),
		} satisfies Pick<
			PetControlSurface,
			| "isResizeEditing"
			| "hasActiveManualResizeSession"
			| "getActiveResizeCorner"
			| "syncResizePreviewScale"
		>;
		const runtime = createRuntimeSpy();

		attachPetWindowListeners({
			windowController,
			runtime,
			controlSurface: controlSurface as unknown as PetControlSurface,
			maxPetScale: 2,
			shouldDeferNativeResizeCorrection: false,
			getCurrentEffectivePetScale: () => 1,
			getCurrentMode: () => "idle" as PetMode,
			setLastAppliedWindowLayout,
			applyPetScale: vi.fn(),
			refreshVisualBounds: vi.fn(),
		});

		await windowController.triggerResize({ width: 500, height: 700 });
		await flushMicrotasks(4);

		expect(controlSurface.syncResizePreviewScale).toHaveBeenCalled();
		expect(setLastAppliedWindowLayout).toHaveBeenCalled();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(
			expect.objectContaining({
				surface: "main",
				category: "window-resize-correction-failed",
				severity: "warn",
				message: "failed to correct observed pet window resize",
				error: expect.any(Error),
				payload: expect.objectContaining({
					requestedWidth: 500,
					requestedHeight: 700,
					targetWidth: expect.any(Number),
					targetHeight: expect.any(Number),
					observedDraftPetScale: expect.any(Number),
					isResizeEditing: true,
					hasActiveManualResizeSession: false,
					activeResizeCorner: null,
					shouldDeferNativeResizeCorrection: false,
				}),
			}),
		);
	});

	it("treats native resize echo as draft scale only and does not persist configured pet scale", async () => {
		const windowController = createWindowControllerSpy();
		const controlSurface = {
			isResizeEditing: () => true,
			hasActiveManualResizeSession: () => false,
			getActiveResizeCorner: () => null,
			syncResizePreviewScale: vi.fn(),
		} satisfies Pick<
			PetControlSurface,
			| "isResizeEditing"
			| "hasActiveManualResizeSession"
			| "getActiveResizeCorner"
			| "syncResizePreviewScale"
		>;
		const runtime = createRuntimeSpy();

		attachPetWindowListeners({
			windowController,
			runtime,
			controlSurface: controlSurface as unknown as PetControlSurface,
			maxPetScale: 2,
			shouldDeferNativeResizeCorrection: false,
			getCurrentEffectivePetScale: () => 1,
			getCurrentMode: () => "idle" as PetMode,
			setLastAppliedWindowLayout: vi.fn(),
			applyPetScale: vi.fn(),
			refreshVisualBounds: vi.fn(),
		});

		await windowController.triggerResize({ width: 544, height: 832 });
		await flushMicrotasks(4);

		expect(controlSurface.syncResizePreviewScale).toHaveBeenCalledWith(
			expect.closeTo(1.25),
		);
	});

	it("forwards shell visibility changes to runtime rendering activity", async () => {
		const windowController = createWindowControllerSpy();
		const controlSurface = {
			isResizeEditing: () => false,
			hasActiveManualResizeSession: () => false,
			getActiveResizeCorner: () => null,
			getWindowLayoutMode: () => "idle",
			syncResizePreviewScale: vi.fn(),
		} satisfies Pick<
			PetControlSurface,
			| "isResizeEditing"
			| "hasActiveManualResizeSession"
			| "getActiveResizeCorner"
			| "getWindowLayoutMode"
			| "syncResizePreviewScale"
		>;
		const runtime = createRuntimeSpy();

		attachPetWindowListeners({
			windowController,
			runtime,
			controlSurface: controlSurface as unknown as PetControlSurface,
			maxPetScale: 2,
			shouldDeferNativeResizeCorrection: false,
			getCurrentEffectivePetScale: () => 1,
			getCurrentMode: () => "idle" as PetMode,
			setLastAppliedWindowLayout: vi.fn(),
			applyPetScale: vi.fn(),
			refreshVisualBounds: vi.fn(),
		});

		await windowController.triggerVisibilityChange(false);
		await windowController.triggerVisibilityChange(true);

		expect(runtime.setRenderingActive).toHaveBeenNthCalledWith(1, false);
		expect(runtime.setRenderingActive).toHaveBeenNthCalledWith(2, true);
	});
});
