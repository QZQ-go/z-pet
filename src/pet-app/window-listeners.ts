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
import type { LogicalSizeValue, PetWindowController } from "../shell/pet-window";
import { resolveResizeAnchorFromActiveCorner } from "./window-layout";
import type { PetVisualCalibration } from "../asset-store/pet-visual-scaling";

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
	onWindowGeometryChange?: () => void;
	windowController: PetWindowController;
	runtime: Pick<PetRuntime, "setRenderingActive" | "syncInteractivityFromCursor"
		| "enableCursorWindowGeometryCache" | "invalidateCursorWindowGeometry">;
	controlSurface: PetControlSurface;
	maxPetScale: number;
	getVisualCalibration?: () => PetVisualCalibration | undefined;
	shouldDeferNativeResizeCorrection: boolean;
	getCurrentEffectivePetScale: () => number;
	getCurrentMode: () => PetMode;
	setLastAppliedWindowLayout: (layout: LogicalSizeValue | null) => void;
	overlayWindow?: boolean;
	applyPetScale: (
		scale: number,
		options?: {
			resizeLayoutActive?: boolean;
			layoutMode?: PetWindowLayoutMode;
		},
	) => void;
	refreshVisualBounds: (mode?: PetMode) => void;
	shouldPersistWindowPosition?: () => boolean;
	/** Main window visibility changed (desktop pet shown or hidden), after the runtime follows it. */
	onVisibilityChanged?: (visible: boolean) => void;
}

export function attachPetWindowListeners({
	windowController,
	runtime,
	controlSurface,
	maxPetScale,
	getVisualCalibration = () => undefined,
	shouldDeferNativeResizeCorrection,
	getCurrentEffectivePetScale,
	getCurrentMode,
	setLastAppliedWindowLayout,
	overlayWindow = false,
	applyPetScale,
	refreshVisualBounds,
	shouldPersistWindowPosition = () => true,
	onWindowGeometryChange,
	onVisibilityChanged,
}: AttachPetWindowListenersOptions): void {
	void windowController.onFocusChanged((focused) => {
		if (overlayWindow && !focused) controlSurface.cancelOverlayGesture();
	});
	void windowController.onVisibilityChanged?.((visible) => {
		if (!visible) controlSurface.closeContextMenu?.({ immediate: true });
		runtime.setRenderingActive(visible);
		// Deactivation invalidates pending hit tests, including queued writes.
		if (overlayWindow && !visible) controlSurface.cancelOverlayGesture();
		onVisibilityChanged?.(visible);
	});
	let moveSequence = 0;
	const moved = windowController.onMoved?.(async (position) => {
		const sequence = ++moveSequence;
		runtime.invalidateCursorWindowGeometry();
		onWindowGeometryChange?.();
		// Menu frames are temporary; only user positioning should be persisted.
		// 窗口位置事实源是 Host Shell 的 pet-window-state.json；
		// preferences 中的旧字段只作为只读 legacy 迁移来源，不再回写。
		if (overlayWindow || !shouldPersistWindowPosition() || controlSurface.isContextMenuLayoutActive?.() || controlSurface.isReplyBubbleWindowTransitioning?.()) return;
		const version = controlSurface.getReplyBubbleLayoutVersion?.() ?? 0;
		if (version > 0) {
			// A move notification from a previous frame can arrive after restoration.
			// Pair each accepted origin with the layout that produced that frame.
			const actual = await windowController.getWindowOuterPosition();
			if (sequence !== moveSequence || version !== controlSurface.getReplyBubbleLayoutVersion?.()
				|| controlSurface.isContextMenuLayoutActive?.() || controlSurface.isReplyBubbleWindowTransitioning?.()
				|| actual?.x !== position.x || actual.y !== position.y) return;
		}
		void windowController.saveWindowOuterPosition?.(position);
	});
	const scaleChanged = windowController.onScaleChanged?.(() => {
		runtime.invalidateCursorWindowGeometry();
		onWindowGeometryChange?.();
		if (controlSurface.isContextMenuLayoutActive?.()) {
			controlSurface.closeContextMenu({ immediate: true });
			return;
		}
		const currentMode = getCurrentMode();
		if (!controlSurface.hasReplyBubbleLayout?.()) {
			applyPetScale(getCurrentEffectivePetScale(), {
				resizeLayoutActive: controlSurface.isResizeEditing(),
				layoutMode: controlSurface.getWindowLayoutMode(),
			});
		}
		refreshVisualBounds(currentMode);
		window.dispatchEvent(new Event("resize"));
	});
	const resized = windowController.onResized?.((size) => {
		runtime.invalidateCursorWindowGeometry();
		// A work-area resize is never a pet-scale edit.
		if (overlayWindow || !controlSurface.isResizeEditing()) {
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
			getVisualCalibration(),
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
			getVisualCalibration(),
		);
		controlSurface.syncResizePreviewScale(observedDraftPetScale);

		const expectedLayout = resolvePetWindowLayout(
			observedDraftPetScale,
			true,
			"resize-editing",
			getVisualCalibration(),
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
	void Promise.all([moved, scaleChanged, resized]).then((subscriptions) => {
		if (subscriptions.every(Boolean)) runtime.enableCursorWindowGeometryCache();
	}).catch((error) => {
		recordWindowListenerDiagnostic("cursor-window-geometry-listener-failed", "failed to listen for pet window geometry", error);
	});

	// 跨窗口 preferences 同步由 repository service 的 revision 订阅承接；
	// 本层不再监听 PREFERENCES_KEY storage 事件。

	if (!overlayWindow) {
		const cursorPoll = window.setInterval(() => {
			void runtime.syncInteractivityFromCursor();
		}, CURSOR_POLL_INTERVAL_MS);
		window.addEventListener("beforeunload", () => window.clearInterval(cursorPoll), { once: true });
	}
}
