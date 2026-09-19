import {
	areLogicalSizesEqual,
	type PetWindowLayoutMode,
	resolvePetScaleFromWindowSize,
	resolvePetWindowLayout,
} from "./layout";
import type { PetControlSurface } from "./control-surface";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import type { PetRuntime } from "../runtime/pet-runtime";
import type { PetMode } from "../runtime/pet-state";
import { PREFERENCES_KEY } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import type { LogicalSizeValue, PetWindowController } from "../shell/pet-window";
import { resolveResizeAnchorFromActiveCorner } from "./window-layout";
import { persistPetHostPreference } from './preferences-persistence';

const CURSOR_POLL_INTERVAL_MS = 100;

function recordWindowListenerDiagnostic(
	category: string,
	message: string,
	error?: unknown,
	payload?: Record<string, string | number | boolean | null>,
): void {
	recordRendererDiagnostic({
		surface: "main",
		category,
		severity: "warn",
		message,
		error,
		payload,
	});
}

interface AttachPetWindowListenersOptions {
	windowController: PetWindowController;
	preferencesService: PetPreferencesService;
	runtime: PetRuntime;
	controlSurface: PetControlSurface;
	maxPetScale: number;
	shouldDeferNativeResizeCorrection: boolean;
	getCurrentEffectivePetScale: () => number;
	getCurrentMode: () => PetMode;
	setLastAppliedWindowLayout: (layout: LogicalSizeValue | null) => void;
	applyPetScale: (
		scale: number,
		options?: {
			resizeLayoutActive?: boolean;
			layoutMode?: PetWindowLayoutMode;
		},
	) => void;
	refreshVisualBounds: (mode?: PetMode) => void;
	shouldPersistWindowPosition?: () => boolean;
}

export function attachPetWindowListeners({
	windowController,
	preferencesService,
	runtime,
	controlSurface,
	maxPetScale,
	shouldDeferNativeResizeCorrection,
	getCurrentEffectivePetScale,
	getCurrentMode,
	setLastAppliedWindowLayout,
	applyPetScale,
	refreshVisualBounds,
	shouldPersistWindowPosition = () => true,
}: AttachPetWindowListenersOptions): void {
	void windowController.onFocusChanged(() => {});
	void windowController.onVisibilityChanged?.((visible) => {
		if (!visible) controlSurface.closeContextMenu?.();
		runtime.setRenderingActive(visible);
	});
	void windowController.onMoved?.((position) => {
		// Menu frames are temporary; only user positioning should be persisted.
		if (!shouldPersistWindowPosition() || controlSurface.isContextMenuLayoutActive?.()) return;
		persistPetHostPreference(() => preferencesService.setPetWindowPosition(position), 'legacy-window-position');
		void windowController.saveWindowOuterPosition?.(position);
	});
	void windowController.onScaleChanged?.(() => {
		if (controlSurface.isContextMenuLayoutActive?.()) {
			controlSurface.closeContextMenu();
			return;
		}
		const currentMode = getCurrentMode();
		applyPetScale(getCurrentEffectivePetScale(), {
			resizeLayoutActive: controlSurface.isResizeEditing(),
			layoutMode: controlSurface.getWindowLayoutMode(),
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
		const currentEffectivePetScale = getCurrentEffectivePetScale();
		const staleRuntimeLayout = resolvePetWindowLayout(
			currentEffectivePetScale,
			false,
			"idle",
		);
		if (!activeResizeCorner && areLogicalSizesEqual(size, staleRuntimeLayout)) {
			return;
		}

		if (shouldDeferNativeResizeCorrection && activeResizeCorner) {
			return;
		}

		const observedDraftPetScale = resolvePetScaleFromWindowSize(
			size,
			maxPetScale,
			true,
			"resize-editing",
		);
		controlSurface.syncResizePreviewScale(observedDraftPetScale);

		const expectedLayout = resolvePetWindowLayout(
			observedDraftPetScale,
			true,
			"resize-editing",
		);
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
			.catch((error) => {
				recordWindowListenerDiagnostic(
					"window-resize-correction-failed",
					"failed to correct observed pet window resize",
					error,
					{
						requestedWidth: size.width,
						requestedHeight: size.height,
						targetWidth: expectedLayout.width,
						targetHeight: expectedLayout.height,
						observedDraftPetScale,
						isResizeEditing: controlSurface.isResizeEditing(),
						hasActiveManualResizeSession: controlSurface.hasActiveManualResizeSession(),
						activeResizeCorner,
						shouldDeferNativeResizeCorrection,
					},
				);
			})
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
