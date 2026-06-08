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
import type { PetHitTester } from "./runtime/pet-hit-test";
import type { PetRuntime } from "./runtime/pet-runtime";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "./runtime/pet-runtime-contract";
import type { PetMode } from "./runtime/pet-state";
import type { PetControlSurface } from "./pet-app/control-surface";
import {
	createPetWindowController,
	type PetWindowController,
} from "./shell/pet-window";
import { defaultPetChatHandoffController } from "./shell/pet-chat-handoff";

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
		configuredPetScale,
		initialEffectivePetScale,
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
	let currentEffectivePetScale = initialEffectivePetScale;
	let currentMode: PetMode = state.mode;

	root.innerHTML = renderInitialPetAppStage({
		mode: state.mode,
		frontAssetSrc: initialAsset.src,
		backAssetSrc: initialAsset.src,
		petScale: initialEffectivePetScale,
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
		options: {
			resizeLayoutActive?: boolean;
			resizeCanvasScale?: number;
			resizePreviewAnchorScale?: number;
		} = {},
	): void {
		currentEffectivePetScale = scale;
		applyPetScaleStyle({
			root,
			stage: mountedElements.stage,
			scale,
			resizeLayoutActive: options.resizeLayoutActive ?? false,
			resizeCanvasScale: options.resizeCanvasScale,
			resizePreviewAnchorScale: options.resizePreviewAnchorScale,
		});
		visualGeometryController.applyMeasuredVisualFrame();
	}

	function refreshVisualBounds(mode: PetMode = currentMode): void {
		visualGeometryController.refreshVisualBounds(mode);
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
			getCurrentEffectivePetScale: () => currentEffectivePetScale,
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
		configuredPetScale,
		getActiveAppearance: preferencesSnapshotController.getActiveAppearance,
		maxPetScale,
		preferencesService,
		windowController,
		applyPetScale,
		syncWindowLayout: windowLayoutSync.syncWindowLayout,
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
		getCurrentEffectivePetScale: () => currentEffectivePetScale,
		getCurrentMode: () => currentMode,
		setLastAppliedWindowLayout: windowLayoutSync.setLastAppliedWindowLayout,
		applyPetScale,
		refreshVisualBounds,
	});
}
