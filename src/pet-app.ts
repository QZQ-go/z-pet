import type { PetAppearanceConfig } from "./pet-appearance";
import {
	applySavedAppearanceSources,
	createSuiteScopedAppearanceSources,
} from "./state/pet-appearance-preferences";
import type { ComputedPetAssetGeometryEvent } from "./asset-store/pet-asset-geometry";
import type { InstalledAssetRegistry } from "./asset-store/pet-asset-registry";
import { attachPetChatActionRuntimeBridge } from "./pet-app/chat-action-bridge";
import { createMountedPetControlSurface } from "./pet-app/control-surface";
import { renderInitialPetAppStage } from "./pet-app/initial-rendering";
import { collectMountedPetAppElements } from "./pet-app/mounted-elements";
import { createPetAppPreferencesSnapshotController } from "./pet-app/preferences-snapshot";
import { createMountedPetRuntime } from "./pet-app/runtime";
import { isWindowsTauriRuntime } from "./pet-app/runtime-environment";
import { attachPetWindowListeners } from "./pet-app/window-listeners";
import { createPetWindowLayoutSyncController } from "./pet-app/window-layout-sync";
import { createPetRuntimeProjection } from "./pet-app/runtime-projection";
import { resolvePetAppPreferencesStorage } from "./pet-app/preferences-storage";
import {
	isPetWindowPositionVisibleOnCurrentScreen,
} from "./pet-app/window-layout";
import { createPetAppVisualGeometryController } from "./pet-app/visual-geometry";
import type { PetHitTester } from "./runtime/pet-hit-test";
import { createPetImageManager } from "./asset-store/pet-image-manager";
import {
	resolveMaxPetScaleForScreenHeight,
	resolvePetLayoutContract,
	resolvePetWindowLayout,
} from "./pet-layout";
import { clampPetScale } from "./state/pet-preferences";
import { createPetPreferencesService } from "./state/pet-preferences-service";
import type { PetRuntime } from "./runtime/pet-runtime";
import { createPetState, type PetMode } from "./runtime/pet-state";
import type { PetControlSurface } from "./pet-control-surface";
import {
	createPetWindowController,
	type PetWindowController,
} from "./shell/pet-window";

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

export { resolvePetLayoutContract } from "./pet-layout";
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
	const preferencesStorage = resolvePetAppPreferencesStorage(storage);
	const preferencesService = createPetPreferencesService({
		installedAssetRegistry,
		storage: preferencesStorage,
	});
	const initialPreferences = preferencesService.getSnapshot();
	const state = createPetState();
	const maxPetScale = resolveMaxPetScaleForScreenHeight(
		window.screen?.availHeight ?? 0,
	);
	const shouldDeferNativeResizeCorrection = isWindowsTauriRuntime();
	const initialPetScale = clampPetScale(initialPreferences.petScale, {
		max: maxPetScale,
	});
	const initialRuntimeProjection = createPetRuntimeProjection({
		appearanceSources: initialPreferences.appearanceSources,
		actionEditorActionGroupSettings:
			initialPreferences.actionEditorActionGroupSettings,
		createdActionGroups: initialPreferences.createdActionGroups,
		actionGroups: initialPreferences.actionGroups,
		removedActionEditorActionGroupIds:
			initialPreferences.removedActionEditorActionGroupIds ?? [],
	});
	const initialAppearanceSources = createSuiteScopedAppearanceSources({
		appearanceSources: initialPreferences.appearanceSources,
		suiteLibrary: initialPreferences.suiteLibrary,
	});
	const initialAppearance = applySavedAppearanceSources(
		appearance,
		initialAppearanceSources,
	);
	const activeImageManager = createPetImageManager({
		appearance: initialAppearance,
	});
	let currentPetScale = initialPetScale;
	let currentMode: PetMode = state.mode;
	const savedWindowPosition =
		initialPreferences.localAppState.petWindowPosition &&
		isPetWindowPositionVisibleOnCurrentScreen(
			initialPreferences.localAppState.petWindowPosition,
			resolvePetWindowLayout(initialPetScale, false),
		)
			? initialPreferences.localAppState.petWindowPosition
			: undefined;
	const initialAsset = activeImageManager.resolveSnapshot(state.mode);

	root.innerHTML = renderInitialPetAppStage({
		mode: state.mode,
		frontAssetSrc: initialAsset.src,
		backAssetSrc: initialAsset.src,
		petScale: initialPetScale,
		restConfig: initialPreferences.restConfig,
		appearance: initialAppearance,
		appearanceSources: initialAppearanceSources,
	});

	const mountedElements = collectMountedPetAppElements(root);
	const { stage: mountedStage } = mountedElements;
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

	function applySubjectFrameSize(scale: number): void {
		const { subjectFrameSize } = resolvePetLayoutContract(scale, false);
		const frameProperties: Array<[string, string]> = [
			["--pet-subject-frame-width", `${subjectFrameSize.width}px`],
			["--pet-subject-frame-height", `${subjectFrameSize.height}px`],
		];

		frameProperties.forEach(([property, value]) => {
			root.style.setProperty(property, value);
			mountedStage.style.setProperty(property, value);
		});
	}

	function applySharedStyleProperty(property: string, value: string): void {
		root.style.setProperty(property, value);
		mountedStage.style.setProperty(property, value);
	}

	function applyPetScale(scale: number): void {
		currentPetScale = scale;
		applySharedStyleProperty("--pet-scale", String(scale));
		applySubjectFrameSize(scale);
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
		dispatchRuntimeCommand(command) {
			return runtime.dispatch(command);
		},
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
