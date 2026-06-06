import type { PetAppearanceConfig } from "./asset-store/pet-appearance";
import type { ComputedPetAssetGeometryEvent } from "./asset-store/pet-asset-geometry";
import type { InstalledAssetRegistry } from "./asset-store/pet-asset-registry";
import { attachPetChatActionRuntimeBridge } from "./pet-app/chat-action-bridge";
import { createMountedPetControlSurface } from "./pet-app/control-surface";
import { createPetAppInitialMountState } from "./pet-app/initial-mount-state";
import { renderInitialPetAppStage } from "./pet-app/initial-rendering";
import { collectMountedPetAppElements } from "./pet-app/mounted-elements";
import { createPetAppPreferencesSnapshotController } from "./pet-app/preferences-snapshot";
import { createMountedPetRuntime } from "./pet-app/runtime";
import { attachPetWindowListeners } from "./pet-app/window-listeners";
import { createPetWindowLayoutSyncController } from "./pet-app/window-layout-sync";
import { createPetAppVisualGeometryController } from "./pet-app/visual-geometry";
import { applyPetScaleStyle } from "./pet-app/scale-style";
import {
	resolvePetLayoutContract,
	resolvePetWindowLayout,
} from "./pet-app/layout";
import { resolveSubjectFrameAnchorPoint } from "./pet-app/window-layout";
import type { PetHitTester } from "./runtime/pet-hit-test";
import type { PetRuntime } from "./runtime/pet-runtime";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "./runtime/pet-runtime-contract";
import type { PetMode } from "./runtime/pet-state";
import type { PetControlSurface } from "./pet-app/control-surface";
import { clampPetScale } from "./state/pet-preferences";
import {
	createPetWindowController,
	type PetWindowController,
} from "./shell/pet-window";
import { defaultPetChatHandoffController } from "./shell/pet-chat-handoff";
import {
	closePetResizeEditorWindow,
	emitPetResizeEditorInitPayload,
	openPetResizeEditorWindow,
	resolveResizeEditorOverlayMetrics,
} from "./shell/pet-resize-editor-window";
import { listen } from "@tauri-apps/api/event";
import {
	PET_RESIZE_EDITOR_APPLY_EVENT,
	PET_RESIZE_EDITOR_CANCEL_EVENT,
	PET_RESIZE_EDITOR_CLOSED_EVENT,
	PET_RESIZE_EDITOR_READY_EVENT,
	type PetResizeEditorApplyPayload,
	type PetResizeEditorInitPayload,
	type PetResizeEditorReadyPayload,
} from "./resize-editor/events";

interface MountPetAppOptions {
	appearance: PetAppearanceConfig;
	hitTester?: PetHitTester;
	windowController?: PetWindowController;
	storage?: Storage;
	installedAssetRegistry?: InstalledAssetRegistry;
	persistComputedAssetGeometry?: (event: {
		assetId: string;
		alphaThreshold: number;
		geometry: ComputedPetAssetGeometryEvent["geometry"];
	}) => Promise<void> | void;
}

export { resolvePetLayoutContract } from "./pet-app/layout";
export { createPetRuntimeProjection } from "./pet-app/runtime-projection";
export { PET_VISUAL_FRAME_ALPHA_THRESHOLD } from "./pet-app/visual-geometry";

export function mountPetApp(
	root: HTMLElement,
	{
		appearance,
		hitTester,
		installedAssetRegistry,
		persistComputedAssetGeometry,
		windowController = createPetWindowController(),
		storage,
	}: MountPetAppOptions,
): void {
	const {
		preferencesService,
		initialPreferences,
		state,
		maxPetScale,
		shouldDeferNativeResizeCorrection,
		initialPetScale,
		initialRuntimeProjection,
		initialAppearance,
		initialAppearanceSources,
		activeImageManager,
		savedWindowPosition,
		initialAsset,
	} = createPetAppInitialMountState({
		appearance,
		storage,
		installedAssetRegistry,
	});
	let currentPetScale = initialPetScale;
	let currentMode: PetMode = state.mode;

	root.innerHTML = renderInitialPetAppStage({
		mode: state.mode,
		frontAssetSrc: initialAsset.src,
		backAssetSrc: initialAsset.src,
		petScale: initialPetScale,
		schedulerConfig: initialPreferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG,
		appearance: initialAppearance,
		appearanceSources: initialAppearanceSources,
	});

	const mountedElements = collectMountedPetAppElements(root);
	const windowLayoutSync = createPetWindowLayoutSyncController({
		windowController,
		initialWindowPosition: savedWindowPosition,
	});
	const visualGeometryController = createPetAppVisualGeometryController({
		root,
		elements: mountedElements,
		imageManager: activeImageManager,
		installedAssetRegistry,
		persistComputedAssetGeometry,
	});

	function applyPetScale(
		scale: number,
		options: { resizeLayoutActive?: boolean } = {},
	): void {
		currentPetScale = scale;
		applyPetScaleStyle({
			root,
			stage: mountedElements.stage,
			scale,
			resizeLayoutActive: options.resizeLayoutActive ?? false,
		});
		visualGeometryController.applyMeasuredVisualFrame();
	}

	function refreshVisualBounds(mode: PetMode = currentMode): void {
		visualGeometryController.refreshVisualBounds(mode);
	}

	function createResizeEditorHandoffId(): string {
		return globalThis.crypto?.randomUUID?.() ??
			`resize-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	}

	function readCurrentVisualGeometryLogicalPx(): PetResizeEditorInitPayload["visualGeometryLogicalPx"] {
		const readPixelValue = (property: string): number | null => {
			const value = root.style.getPropertyValue(property).trim();
			const parsed = Number.parseFloat(value);

			return Number.isFinite(parsed) ? parsed : null;
		};
		const left = readPixelValue("--pet-visual-left-px");
		const top = readPixelValue("--pet-visual-top-px");
		const right = readPixelValue("--pet-visual-right-px");
		const bottom = readPixelValue("--pet-visual-bottom-px");

		if (
			left === null ||
			top === null ||
			right === null ||
			bottom === null
		) {
			return undefined;
		}

		return { left, top, right, bottom };
	}

	async function listenForResizeEditorPreviewReady(
		handoffId: string,
		onBootReady: () => void | Promise<void>,
	): Promise<{
		previewReady: Promise<boolean>;
		unlisten: () => void;
	}> {
		let settled = false;
		let timeoutId: number | null = null;
		let resolvePreviewReady: (isReady: boolean) => void = () => {};
		const previewReady = new Promise<boolean>((resolve) => {
			resolvePreviewReady = resolve;
		});

		const settle = (isReady: boolean): void => {
			if (settled) {
				return;
			}

			settled = true;
			if (timeoutId !== null) {
				window.clearTimeout(timeoutId);
				timeoutId = null;
			}
			unlisten();
			resolvePreviewReady(isReady);
		};

		const unlisten = await listen<PetResizeEditorReadyPayload>(
			PET_RESIZE_EDITOR_READY_EVENT,
			(event) => {
				if (settled) {
					return;
				}

				if (event.payload.phase === "boot") {
					void onBootReady();
					return;
				}

				if (
					event.payload.phase !== "preview" ||
					event.payload.handoffId !== handoffId
				) {
					return;
				}

				settle(true);
			},
		);

		timeoutId = window.setTimeout(() => {
			settle(false);
		}, 1500);

		return {
			previewReady,
			unlisten() {
				if (timeoutId !== null) {
					window.clearTimeout(timeoutId);
					timeoutId = null;
				}
				unlisten();
			},
		};
	}

	async function syncFinalPetScaleKeepingBottomCenter(
		nextScale: number,
		previousScale: number,
		nextBottomCenterPhysicalPx?: { x: number; y: number },
	): Promise<void> {
		const nextLayout = resolvePetWindowLayout(nextScale, false);

		if (
			nextBottomCenterPhysicalPx &&
			windowController.setWindowOuterPosition
		) {
			const scaleFactor = await windowController.getScaleFactor();
			const nextBottomCenterAnchor = resolveSubjectFrameAnchorPoint(
				nextScale,
				false,
				"bottom-center",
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
			windowLayoutSync.setLastAppliedWindowLayout(nextLayout);
			return;
		}

		if (windowController.syncWindowSizeKeepingPoint) {
			await windowController.syncWindowSizeKeepingPoint(nextLayout, {
				current: resolveSubjectFrameAnchorPoint(
					previousScale,
					false,
					"bottom-center",
				),
				next: resolveSubjectFrameAnchorPoint(nextScale, false, "bottom-center"),
			});
			windowLayoutSync.setLastAppliedWindowLayout(nextLayout);
			return;
		}

		await windowController.syncWindowSizeKeepingBottomCenter(nextLayout);
		windowLayoutSync.setLastAppliedWindowLayout(nextLayout);
	}

	async function openWindowsResizeEditor(): Promise<void> {
		const [outerPositionPhysicalPx, outerSizeLogicalPx, scaleFactor] =
			await Promise.all([
				windowController.getWindowOuterPosition(),
				windowController.getWindowOuterSize?.() ?? Promise.resolve(null),
				windowController.getScaleFactor(),
			]);

		if (!outerPositionPhysicalPx || !outerSizeLogicalPx) {
			return;
		}

		const outerSizePhysicalPx = {
			width: Math.round(outerSizeLogicalPx.width * scaleFactor),
			height: Math.round(outerSizeLogicalPx.height * scaleFactor),
		};
		const mainWindow = {
			outerPositionPhysicalPx,
			outerSizePhysicalPx,
			outerSizeLogicalPx,
			scaleFactor,
		};
		const handoffId = createResizeEditorHandoffId();
		const idleAsset = activeImageManager.resolveSnapshot("idle");
		const workingAsset = activeImageManager.resolveSnapshot("working");
		const editorSizeLogicalPx = resolvePetLayoutContract(maxPetScale, true).windowSize;
		const overlay = await resolveResizeEditorOverlayMetrics(
			mainWindow,
			"work-area",
			editorSizeLogicalPx,
		);

		if (!overlay) {
			return;
		}

		const initPayload: PetResizeEditorInitPayload = {
			handoffId,
			petScale: currentPetScale,
			maxPetScale,
			visualSnapshot: {
				mode: "idle",
				frontAssetSrc: idleAsset.src,
				backAssetSrc: workingAsset.src,
			},
			visualGeometryLogicalPx: readCurrentVisualGeometryLogicalPx(),
			mainWindow: {
				outerPositionPhysicalPx,
				outerSizePhysicalPx,
				outerSizeLogicalPx,
				scaleFactor,
			},
			overlay,
		};
		let restored = false;
		const restoreMainWindow = async (): Promise<void> => {
			if (restored) {
				return;
			}

			restored = true;
			await windowController.showWindowTransient?.();
		};
		const unlisteners: Array<() => void> = [];
		const cleanup = (): void => {
			while (unlisteners.length > 0) {
				unlisteners.pop()?.();
			}
		};

		unlisteners.push(
			await listen<PetResizeEditorApplyPayload>(
				PET_RESIZE_EDITOR_APPLY_EVENT,
				(event) => {
					if (event.payload.handoffId !== handoffId) {
						return;
					}

					cleanup();
					const previousScale = currentPetScale;
					const nextScale = clampPetScale(event.payload.petScale, {
						max: maxPetScale,
					});
					applyPetScale(nextScale);
					void syncFinalPetScaleKeepingBottomCenter(
						nextScale,
						previousScale,
						event.payload.previewBottomCenterPhysicalPx,
					)
						.then(() => {
							preferencesService.setPetScale(nextScale);
						})
						.finally(restoreMainWindow);
				},
			),
		);
		const handleCancel = (payloadHandoffId?: string): void => {
			if (payloadHandoffId && payloadHandoffId !== handoffId) {
				return;
			}

			cleanup();
			void restoreMainWindow();
		};
		unlisteners.push(
			await listen(PET_RESIZE_EDITOR_CANCEL_EVENT, (event) => {
				handleCancel(
					(event.payload as { handoffId?: string } | undefined)?.handoffId,
				);
			}),
		);
		unlisteners.push(
			await listen(PET_RESIZE_EDITOR_CLOSED_EVENT, (event) => {
				handleCancel(
					(event.payload as { handoffId?: string } | undefined)?.handoffId,
				);
			}),
		);

		const readyListener = await listenForResizeEditorPreviewReady(handoffId, () => {
			void emitPetResizeEditorInitPayload(initPayload);
		});
		const openedOverlay = await openPetResizeEditorWindow({
			mainWindow,
			initPayload,
			editorSizeLogicalPx,
		});

		if (!openedOverlay) {
			cleanup();
			readyListener.unlisten();
			return;
		}

		if (await readyListener.previewReady) {
			await windowController.hideWindowTransient?.();
			return;
		}

		cleanup();
		void closePetResizeEditorWindow();
	}

	let runtime: PetRuntime;
	let controlSurface: PetControlSurface;
	const getRuntime = (): PetRuntime => runtime;
	const getControlSurface = (): PetControlSurface => controlSurface;

	runtime = createMountedPetRuntime({
		elements: mountedElements,
		windowController,
		state,
		imageManager: activeImageManager,
		initialPreferences,
		initialRuntimeProjection,
		getControlSurface,
		getActiveHitTester: () =>
			preferencesSnapshotController.getActiveHitTester(),
		onModeChanged(mode) {
			currentMode = mode;
			refreshVisualBounds(mode);
		},
	});
	const preferencesSnapshotController =
		createPetAppPreferencesSnapshotController({
			baseAppearance: appearance,
			initialPreferences,
			imageManager: activeImageManager,
			providedHitTester: hitTester,
			runtime: getRuntime(),
			maxPetScale,
			getCurrentPetScale: () => currentPetScale,
			getCurrentMode: () => currentMode,
			isResizeEditing: () => controlSurface.isResizeEditing(),
			applyPetScale,
			refreshVisualBounds,
			syncWindowLayout: windowLayoutSync.syncWindowLayout,
		});

	preferencesService.subscribe((nextPreferences) => {
		preferencesSnapshotController.applySnapshot(nextPreferences);
	});

	attachPetChatActionRuntimeBridge({
		getAvailableActionTokens: () =>
			preferencesSnapshotController.getActiveRuntimeProjection()
				.availableActionGroupModes,
		getTriggerBindings: () =>
			preferencesSnapshotController.getActiveRuntimeProjection()
				.triggerBindings,
		dispatchRuntimeCommand(command) {
			return runtime.dispatch(command);
		},
		isChatStageActive: () =>
			defaultPetChatHandoffController.getState() === "chatDocked",
	});

	controlSurface = createMountedPetControlSurface({
		elements: mountedElements,
		initialPetScale,
		getActiveAppearance: preferencesSnapshotController.getActiveAppearance,
		maxPetScale,
		preferencesService,
		windowController,
		applyPetScale,
		syncWindowLayout: windowLayoutSync.syncWindowLayout,
		openResizeEditor: openWindowsResizeEditor,
		dispatchRuntimeCommand(command) {
			void runtime.dispatch(command);
		},
	});

	runtime.attach();
	controlSurface.attach();
	visualGeometryController.applyDefaultVisualGeometry();
	refreshVisualBounds(currentMode);

	void runtime.dispatch({ type: "set-interactive", interactive: false });
	attachPetWindowListeners({
		windowController,
		preferencesService,
		runtime,
		controlSurface,
		maxPetScale,
		shouldDeferNativeResizeCorrection,
		getCurrentPetScale: () => currentPetScale,
		getCurrentMode: () => currentMode,
		setLastAppliedWindowLayout: windowLayoutSync.setLastAppliedWindowLayout,
		applyPetScale,
		refreshVisualBounds,
	});
}
