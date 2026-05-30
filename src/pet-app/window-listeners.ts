import { areLogicalSizesEqual, resolvePetScaleFromWindowSize, resolvePetWindowLayout } from "./layout";
import type { PetControlSurface } from "./control-surface";
import type { PetRuntime } from "../runtime/pet-runtime";
import type { PetMode } from "../runtime/pet-state";
import { PREFERENCES_KEY } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import type { LogicalSizeValue, PetWindowController } from "../shell/pet-window";
import { resolveResizeAnchorFromActiveCorner } from "./window-layout";

const CURSOR_POLL_INTERVAL_MS = 100;

interface AttachPetWindowListenersOptions {
	windowController: PetWindowController;
	preferencesService: PetPreferencesService;
	runtime: PetRuntime;
	controlSurface: PetControlSurface;
	maxPetScale: number;
	shouldDeferNativeResizeCorrection: boolean;
	getCurrentPetScale: () => number;
	getCurrentMode: () => PetMode;
	setLastAppliedWindowLayout: (layout: LogicalSizeValue | null) => void;
	applyPetScale: (scale: number, options?: { resizeLayoutActive?: boolean }) => void;
	refreshVisualBounds: (mode?: PetMode) => void;
}

export function attachPetWindowListeners({
	windowController,
	preferencesService,
	runtime,
	controlSurface,
	maxPetScale,
	shouldDeferNativeResizeCorrection,
	getCurrentPetScale,
	getCurrentMode,
	setLastAppliedWindowLayout,
	applyPetScale,
	refreshVisualBounds,
}: AttachPetWindowListenersOptions): void {
	void windowController.onFocusChanged(() => {});
	void windowController.onMoved?.((position) => {
		preferencesService.setPetWindowPosition(position);
		void windowController.saveWindowOuterPosition?.(position);
	});
	void windowController.onScaleChanged?.(() => {
		const currentMode = getCurrentMode();
		applyPetScale(getCurrentPetScale(), {
			resizeLayoutActive: controlSurface.isResizeEditing(),
		});
		refreshVisualBounds(currentMode);
		window.dispatchEvent(new Event("resize"));
	});
	void windowController.onResized?.((size) => {
		if (!controlSurface.isResizeEditing()) {
			return;
		}

		if (controlSurface.hasActiveManualResizeSession()) {
			return;
		}

		const activeResizeCorner = controlSurface.getActiveResizeCorner();
		const currentPetScale = getCurrentPetScale();
		const staleRuntimeLayout = resolvePetWindowLayout(currentPetScale, false);
		if (!activeResizeCorner && areLogicalSizesEqual(size, staleRuntimeLayout)) {
			return;
		}

		if (shouldDeferNativeResizeCorrection && activeResizeCorner) {
			return;
		}

		const nextScale = resolvePetScaleFromWindowSize(size, maxPetScale, true);
		controlSurface.syncResizePreviewScale(nextScale);

		const expectedLayout = resolvePetWindowLayout(nextScale, true);
		if (areLogicalSizesEqual(size, expectedLayout)) {
			setLastAppliedWindowLayout(expectedLayout);
			return;
		}

		const correction =
			activeResizeCorner && windowController.syncWindowSizeKeepingAnchor
				? windowController.syncWindowSizeKeepingAnchor(
						expectedLayout,
						resolveResizeAnchorFromActiveCorner(activeResizeCorner),
					)
				: (windowController.syncWindowSizeKeepingCenter?.(expectedLayout) ??
					windowController.syncWindowSizeKeepingBottomCenter(expectedLayout));

		void correction
			.catch(() => {})
			.then(() => {
				setLastAppliedWindowLayout(expectedLayout);
			});
	});

	window.addEventListener("storage", (event) => {
		if (event.key && event.key !== PREFERENCES_KEY) {
			return;
		}

		preferencesService.reloadFromStorage();
	});

	window.setInterval(() => {
		void runtime.syncInteractivityFromCursor();
	}, CURSOR_POLL_INTERVAL_MS);
}
