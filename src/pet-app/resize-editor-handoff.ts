import { invoke } from "@tauri-apps/api/core";
import type { PetVisualCalibration } from "../asset-store/pet-visual-scaling";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
	listenPetResizeEditorEvent,
	PET_RESIZE_EDITOR_APPLY_EVENT,
	PET_RESIZE_EDITOR_CANCEL_EVENT,
	PET_RESIZE_EDITOR_CLOSED_EVENT,
	PET_RESIZE_EDITOR_READY_EVENT,
	type PetResizeEditorApplyPayload,
	type PetResizeEditorCancelPayload,
	type PetResizeEditorInitPayload,
	type PetResizeEditorReadyPayload,
	type PetResizeEditorVisualGeometryPayload,
} from "../resize-editor/events";
import { isDcompNativePetSurfaceSpikeMode } from "../shell/native-pet-surface-spike";
import {
	arePhysicalPointsEqual,
	DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX,
	resolveResizeEditorSafeMainWindowPosition,
} from "../shell/pet-resize-editor-geometry";
import {
	closePetResizeEditorWindow,
	emitPetResizeEditorInitPayload,
	isPetResizeEditorWindowOpen,
	openPetResizeEditorWindow,
	resolveResizeEditorOverlayMetrics,
	type ResizeEditorMainWindowMetrics,
	type ResizeEditorOverlayMetrics,
} from "../shell/pet-resize-editor-window";
import type { LogicalSizeValue, PetWindowController, PhysicalPoint } from "../shell/pet-window";
import { createWindowHandoffId } from "../shell/window-handoff-id";
import { clampPetScale } from "../state/pet-preferences";
import { resolvePetLayoutContract, resolvePetResizeEditorSliderWindowLayout, resolvePetWindowLayout } from "./layout";
import { createPetResizeEditorSession } from "./resize-editor-session";
import { resolveSubjectFrameAnchorPoint } from "./window-layout";

const PREVIEW_READY_TIMEOUT_MS = 1_500;
const EDITOR_PRESENCE_INTERVAL_MS = 250;

interface PetResizeEditorHandoffOptions {
	onActiveChange?(active: boolean): void;
	windowController: PetWindowController;
	overlayWindow: boolean;
	maxPetScale: number;
	getCurrentScale(): number;
	getVisualCalibration(): PetVisualCalibration | undefined;
	resolvePreview(): Promise<{
		src: string;
		visualScale: number;
		calibration?: PetVisualCalibration;
		geometry: PetResizeEditorVisualGeometryPayload;
	}>;
	applyScale(scale: number): void;
	persistScale(scale: number): Promise<unknown>;
	setLastAppliedWindowLayout(layout: LogicalSizeValue): void;
}

export function createPetResizeEditorHandoff({
	onActiveChange,
	windowController,
	overlayWindow,
	maxPetScale,
	getCurrentScale,
	getVisualCalibration,
	resolvePreview,
	applyScale,
	persistScale,
	setLastAppliedWindowLayout,
}: PetResizeEditorHandoffOptions) {
	async function syncFinalPetScaleKeepingBottomCenter(
		nextScale: number,
		previousScale: number,
		nextBottomCenterPhysicalPx?: PhysicalPoint,
	): Promise<void> {
		if (overlayWindow) return;
		const calibration = getVisualCalibration();
		windowController.setWindowPlacementLayout?.(resolvePetLayoutContract(nextScale, false, undefined, calibration));
		const nextLayout = resolvePetWindowLayout(nextScale, false, undefined, calibration);

		if (
			nextBottomCenterPhysicalPx &&
			windowController.setWindowOuterPosition
		) {
			const scaleFactor = await windowController.getScaleFactor();
			const nextBottomCenterAnchor = resolveSubjectFrameAnchorPoint(
				nextScale,
				false,
				"bottom-center",
				undefined,
				calibration,
			);
			const nextPosition = {
				x: Math.round(
					nextBottomCenterPhysicalPx.x - nextBottomCenterAnchor.x * scaleFactor,
				),
				y: Math.round(
					nextBottomCenterPhysicalPx.y - nextBottomCenterAnchor.y * scaleFactor,
				),
			};
			await windowController.syncWindowSizeKeepingCenter?.(nextLayout);
			await windowController.setWindowOuterPosition(nextPosition);
			await windowController.saveWindowOuterPosition?.(nextPosition);
			setLastAppliedWindowLayout(nextLayout);
			return;
		}

		if (windowController.syncWindowSizeKeepingPoint) {
			await windowController.syncWindowSizeKeepingPoint(nextLayout, {
				current: resolveSubjectFrameAnchorPoint(
					previousScale,
					false,
					"bottom-center",
					undefined,
					calibration,
				),
				next: resolveSubjectFrameAnchorPoint(nextScale, false, "bottom-center", undefined, calibration),
			});
			setLastAppliedWindowLayout(nextLayout);
			return;
		}

		await windowController.syncWindowSizeKeepingBottomCenter(nextLayout);
		setLastAppliedWindowLayout(nextLayout);
	}

	const resizeEditorSession = createPetResizeEditorSession();
	let resizeEditorDcompSuspended = false;

	async function suspendDcompForResizeEditor(): Promise<void> {
		if (!isDcompNativePetSurfaceSpikeMode() || resizeEditorDcompSuspended) {
			return;
		}

		resizeEditorDcompSuspended = true;
		await invoke("hide_native_pet_dcomp_surface_spike").catch(() => undefined);
	}

	async function resumeDcompAfterResizeEditor(): Promise<void> {
		if (!isDcompNativePetSurfaceSpikeMode() || !resizeEditorDcompSuspended) {
			return;
		}

		await invoke("show_native_pet_dcomp_surface_spike").catch(() => undefined);
		resizeEditorDcompSuspended = false;
	}

	async function open(): Promise<void> {
		if (!resizeEditorSession.beginOpen()) return;
		onActiveChange?.(true);

		const handoffId = createWindowHandoffId();
		const unlisteners: Array<() => void> = [];
		let presenceWatchdog: number | undefined;
		let retired = false;
		let editorOpened = false;
		let hideMainWindow: Promise<void> | undefined;
		let restorePosition: (() => Promise<void>) | undefined;

		function cleanup(): void {
			retired = true;
			window.clearInterval(presenceWatchdog);
			while (unlisteners.length > 0) unlisteners.pop()?.();
		}

		async function finish(): Promise<void> {
			await resumeDcompAfterResizeEditor();
			resizeEditorSession.finish();
			onActiveChange?.(false);
		}

		async function restore(restoreOriginalPosition: boolean): Promise<void> {
			try {
				if (restoreOriginalPosition) await restorePosition?.();
			} finally {
				try {
					if (editorOpened) {
						await hideMainWindow?.catch(() => undefined);
						await windowController.showWindowTransient?.();
					}
				} finally {
					await finish();
				}
			}
		}

		function beginTerminal(receivedHandoffId: string | undefined, kind: "apply" | "cancel"): boolean {
			if (receivedHandoffId !== handoffId || retired || !resizeEditorSession.beginTerminal(kind)) {
				return false;
			}
			cleanup();
			return true;
		}

		function cancel(receivedHandoffId?: string): void {
			if (!beginTerminal(receivedHandoffId, "cancel")) return;
			void restore(true);
		}

		async function commit(payload: PetResizeEditorApplyPayload): Promise<void> {
			if (!beginTerminal(payload.handoffId, "apply")) return;
			try {
				const previousScale = getCurrentScale();
				const nextScale = clampPetScale(payload.petScale, { max: maxPetScale });
				applyScale(nextScale);
				await syncFinalPetScaleKeepingBottomCenter(nextScale, previousScale, payload.previewBottomCenterPhysicalPx);
				void persistScale(nextScale);
			} finally {
				await restore(false);
			}
		}

		try {
			const [outerPositionPhysicalPx, outerSizeLogicalPx, scaleFactor] = await Promise.all([
				windowController.getWindowOuterPosition(),
				windowController.getWindowOuterSize?.() ?? Promise.resolve(null),
				windowController.getScaleFactor(),
			]);
			if (!outerPositionPhysicalPx || !outerSizeLogicalPx) {
				await finish();
				return;
			}

			const preview = await resolvePreview();
			const petScale = getCurrentScale();
			const maxEditableScale = Math.max(petScale, maxPetScale);
			const editorSizeLogicalPx = resolvePetResizeEditorSliderWindowLayout(maxEditableScale, preview.calibration);
			const placement = await resolveEditorPlacement({
				outerPositionPhysicalPx,
				outerSizeLogicalPx,
				outerSizePhysicalPx: {
					width: Math.round(outerSizeLogicalPx.width * scaleFactor),
					height: Math.round(outerSizeLogicalPx.height * scaleFactor),
				},
				scaleFactor,
			}, petScale, maxEditableScale, preview.calibration, editorSizeLogicalPx);
			if (!placement) {
				await finish();
				return;
			}

			const { overlay, mainWindow } = placement;
			const visiblePosition = mainWindow.outerPositionPhysicalPx;
			const didMove = !arePhysicalPointsEqual(visiblePosition, outerPositionPhysicalPx);
			if (didMove) {
				restorePosition = async () => { await windowController.setWindowOuterPosition?.(outerPositionPhysicalPx); };
				await windowController.setWindowOuterPosition?.(visiblePosition);
			}
			recordRendererDiagnostic({
				surface: "main",
				category: "resize-editor-handoff-geometry",
				severity: "info",
				message: "resolved isolated resize editor handoff geometry",
				payload: {
					petScale,
					maxPetScale,
					originalWindowX: outerPositionPhysicalPx.x,
					originalWindowY: outerPositionPhysicalPx.y,
					visibleWindowX: visiblePosition.x,
					visibleWindowY: visiblePosition.y,
					windowWidth: outerSizeLogicalPx.width,
					windowHeight: outerSizeLogicalPx.height,
					overlayX: overlay.originPhysicalPx.x,
					overlayY: overlay.originPhysicalPx.y,
					overlayWidth: overlay.sizeLogicalPx.width,
					overlayHeight: overlay.sizeLogicalPx.height,
					overlayScaleFactor: overlay.scaleFactor,
					visibleViewportInsetX: DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX.x,
					visibleViewportInsetY: DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX.y,
					didMove,
				},
			});

			const initPayload: PetResizeEditorInitPayload = {
				handoffId,
				petScale,
				visualScale: preview.visualScale,
				visualCalibration: preview.calibration,
				maxPetScale,
				visualSnapshot: { mode: "idle", frontAssetSrc: preview.src, backAssetSrc: preview.src },
				mainWindow,
				overlay,
				visualGeometry: preview.geometry,
			};

			await suspendDcompForResizeEditor();
			unlisteners.push(await listenPetResizeEditorEvent<PetResizeEditorApplyPayload>(
				PET_RESIZE_EDITOR_APPLY_EVENT,
				({ payload }) => { void commit(payload); },
			));
			for (const event of [PET_RESIZE_EDITOR_CANCEL_EVENT, PET_RESIZE_EDITOR_CLOSED_EVENT]) {
				unlisteners.push(await listenPetResizeEditorEvent<PetResizeEditorCancelPayload>(
					event, ({ payload }) => cancel(payload.handoffId),
				));
			}

			const ready = await waitForResizeEditorPreview(initPayload);
			unlisteners.push(ready.cancel);
			const opened = await openPetResizeEditorWindow({ mainWindow, initPayload, editorSizeLogicalPx });
			if (retired) {
				cleanup();
				return;
			}
			if (!opened) {
				cleanup();
				await restore(true);
				return;
			}

			editorOpened = true;
			const previewReady = await ready.result;
			if (retired) return;
			if (previewReady && resizeEditorSession.markEditing()) {
				presenceWatchdog = window.setInterval(() => {
					void isPetResizeEditorWindowOpen().then((isOpen) => {
						if (!isOpen) cancel(handoffId);
					});
				}, EDITOR_PRESENCE_INTERVAL_MS);
				hideMainWindow = windowController.hideWindowTransient?.();
				await hideMainWindow;
				return;
			}

			cleanup();
			await closePetResizeEditorWindow();
			await restore(true);
		} catch (error) {
			if (!retired) {
				cleanup();
				await restore(true);
			}
			throw error;
		}
	}

	return { open, isActive: resizeEditorSession.isActive };
}

async function waitForResizeEditorPreview(init: PetResizeEditorInitPayload) {
	let settled = false;
	let stop: (() => void) | undefined;
	let timeout: number | undefined;
	let resolveResult!: (ready: boolean) => void;
	const result = new Promise<boolean>((resolve) => { resolveResult = resolve; });

	function settle(ready: boolean): void {
		if (settled) return;
		settled = true;
		window.clearTimeout(timeout);
		stop?.();
		resolveResult(ready);
	}

	stop = await listenPetResizeEditorEvent<PetResizeEditorReadyPayload>(
		PET_RESIZE_EDITOR_READY_EVENT,
		({ payload }) => {
			if (settled) return;
			if (payload.phase === "boot") {
				void emitPetResizeEditorInitPayload(init);
			} else if (payload.phase === "preview" && payload.handoffId === init.handoffId) {
				settle(true);
			}
		},
	);
	if (settled) stop();
	else timeout = window.setTimeout(() => settle(false), PREVIEW_READY_TIMEOUT_MS);
	return { result, cancel: () => settle(false) };
}

async function resolveEditorPlacement(
	mainWindow: PetResizeEditorInitPayload["mainWindow"],
	petScale: number,
	maxEditableScale: number,
	calibration: PetVisualCalibration | undefined,
	editorSize: LogicalSizeValue,
): Promise<{ mainWindow: PetResizeEditorInitPayload["mainWindow"]; overlay: ResizeEditorOverlayMetrics } | null> {
	const maxLayout = resolvePetLayoutContract(maxEditableScale, false, undefined, calibration);
	const subjectAnchor = resolveSubjectFrameAnchorPoint(petScale, false, "bottom-center", undefined, calibration);
	let position = mainWindow.outerPositionPhysicalPx;
	let overlay: ResizeEditorOverlayMetrics | null = null;
	for (let iteration = 0; iteration < 4; iteration += 1) {
		const candidate: ResizeEditorMainWindowMetrics = { ...mainWindow, outerPositionPhysicalPx: position };
		overlay = await resolveResizeEditorOverlayMetrics(candidate, "work-area", editorSize);
		if (!overlay) return null;
		const safePosition = resolveResizeEditorSafeMainWindowPosition({
			mainWindowPositionPhysicalPx: position,
			overlay,
			subjectAnchorLogicalPx: subjectAnchor,
			subjectSizeLogicalPx: maxLayout.subjectFrameSize,
		});
		if (arePhysicalPointsEqual(safePosition, position)) break;
		position = safePosition;
	}
	return overlay && { mainWindow: { ...mainWindow, outerPositionPhysicalPx: position }, overlay };
}
