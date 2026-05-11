import {
	createPetStageVisualSnapshot,
	type PetAppearanceConfig,
} from "./pet-appearance";
import {
	applySavedAppearanceSources,
	createAppearancePreviewSources,
	createCustomizedSlots,
	createSuiteScopedAppearanceSources,
} from "./state/pet-appearance-preferences";
import {
	createPetAssetGeometryResolver,
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from "./asset-store/pet-asset-geometry";
import type {
	ComputedPetAssetGeometryEvent,
	PetAssetGeometryMetadata,
} from "./asset-store/pet-asset-geometry";
import type { InstalledAssetRegistry } from "./asset-store/pet-asset-registry";
import { listenToPetChatActionSuggestions } from "./chat/pet-chat-action-events";
import { dispatchPetChatActionSuggestedToRuntime } from "./chat/pet-chat-action-runtime-adapter";
import { collectMountedPetAppElements } from "./pet-app/mounted-elements";
import { isWindowsTauriRuntime } from "./pet-app/runtime-environment";
import { attachPetWindowListeners } from "./pet-app/window-listeners";
import {
	areRestConfigsEqual,
	createPetRuntimeProjection,
	resolveClickFeedbackDurationOverrides,
	resolveRestDurationOverrides,
} from "./pet-app/runtime-projection";
import { resolvePetAppPreferencesStorage } from "./pet-app/preferences-storage";
import {
	isPetWindowPositionVisibleOnCurrentScreen,
	resolveCenteredSubjectFrameAnchorPoint,
	resolveFallbackWindowPosition,
	resolveResizeAnchorFromActiveCorner,
	resolveSubjectFrameAnchorPoint,
} from "./pet-app/window-layout";
import { openPetChatWindow } from "./shell/pet-chat-window";
import { openPetConsoleWindow } from "./shell/pet-console-window";
import {
	createPetControlSurface,
	type ResizeCorner,
} from "./pet-control-surface";
import {
	DEFAULT_PET_VISUAL_GEOMETRY,
	loadPetVisualGeometry,
} from "./asset-store/pet-geometry";
import { createAlphaHitTester, type PetHitTester } from "./runtime/pet-hit-test";
import { createPetImageManager } from "./asset-store/pet-image-manager";
import {
	areLogicalSizesEqual,
	PET_STAGE_BASE_HEIGHT_PX,
	PET_STAGE_BASE_WIDTH_PX,
	resolveMaxPetScaleForScreenHeight,
	resolvePetLayoutContract,
	resolvePetWindowLayout,
} from "./pet-layout";
import { clampPetScale, MIN_PET_SCALE } from "./state/pet-preferences";
import { createPetPreferencesService } from "./state/pet-preferences-service";
import { createPetRuntime } from "./runtime/pet-runtime";
import { renderPetStage } from "./runtime/pet-stage";
import { createPetState, type PetMode } from "./runtime/pet-state";
import { createPetVisualFrameController } from "./asset-store/pet-visual-frame";
import {
	createPetWindowController,
	type LogicalSizeValue,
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

export const PET_VISUAL_FRAME_ALPHA_THRESHOLD =
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD;

function resolveInstalledAssetGeometryMetadata(
	imageUrl: string,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
): PetAssetGeometryMetadata | undefined {
	if (!installedAssetRegistry) {
		return undefined;
	}

	return Object.values(installedAssetRegistry).find((entry) =>
		entry.src === imageUrl || entry.hitTestSrc === imageUrl
	)?.geometryMetadata;
}

function resolveInstalledAssetIdForImageUrl(
	imageUrl: string,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
): string | null {
	if (!installedAssetRegistry) {
		return null;
	}

	const entry = Object.values(installedAssetRegistry).find((candidate) =>
		candidate.src === imageUrl || candidate.hitTestSrc === imageUrl
	);

	return entry?.type === "user" ? entry.assetId : null;
}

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
	let activeRuntimeProjection = createPetRuntimeProjection({
		appearanceSources: initialPreferences.appearanceSources,
		actionEditorActionGroupSettings:
			initialPreferences.actionEditorActionGroupSettings,
		createdActionGroups: initialPreferences.createdActionGroups,
		actionGroups: initialPreferences.actionGroups,
		removedActionEditorActionGroupIds:
			initialPreferences.removedActionEditorActionGroupIds ?? [],
	});
	let activeRestConfig = { ...initialPreferences.restConfig };
	let activeAppearanceSources = createSuiteScopedAppearanceSources({
		appearanceSources: initialPreferences.appearanceSources,
		suiteLibrary: initialPreferences.suiteLibrary,
	});
	let activeAppearance = applySavedAppearanceSources(
		appearance,
		activeAppearanceSources,
	);
	const activeImageManager = createPetImageManager({
		appearance: activeAppearance,
	});
	let activeHitTester =
		hitTester ??
		createAlphaHitTester({
			resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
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

	root.innerHTML = renderPetStage({
		visualSnapshot: createPetStageVisualSnapshot({
			mode: state.mode,
			frontAssetSrc: initialAsset.src,
			backAssetSrc: initialAsset.src,
		}),
		petScale: initialPetScale,
		settingsUi: {
			isOpen: false,
			idleRestDelayMs: activeRestConfig.idleRestDelayMs,
			restDurationMs: activeRestConfig.restDurationMs,
			appearancePreviewSources:
				createAppearancePreviewSources(activeAppearance),
			customizedSlots: createCustomizedSlots(activeAppearanceSources),
		},
		resizeUi: {
			isMenuOpen: false,
			menuX: 0,
			menuY: 0,
			isEditing: false,
			scaleLabel: "100%",
		},
	});

	const {
		stage: mountedStage,
		card: mountedCard,
		subjectFrame: mountedSubjectFrame,
		frontFace,
		backFace,
		frontImage: mountedFrontImage,
		backImage: mountedBackImage,
		contextMenu: mountedContextMenu,
		chatAction: mountedChatAction,
		resizeAction: mountedResizeAction,
		settingsAction: mountedSettingsAction,
		closeWindowAction: mountedCloseWindowAction,
		resizeOverlay: mountedResizeOverlay,
		resizeScaleLabel,
		saveResizeAction: mountedSaveResizeAction,
		cancelResizeAction: mountedCancelResizeAction,
		resizeHandles: mountedResizeHandles,
		settingsPanel,
		closeSettingsAction,
		resetSettingsAction,
		idleRestDelayInput,
		idleRestDelayOutput,
		restDurationInput,
		restDurationOutput,
		appearancePreviews,
		appearanceStatusTexts,
		appearanceInputs,
		appearanceResetActions,
	} = collectMountedPetAppElements(root);
	let lastAppliedWindowLayout: LogicalSizeValue | null = null;
	let pendingInitialWindowPosition = savedWindowPosition
		? { ...savedWindowPosition }
		: null;
	let pendingInitialWindowPositionSource: "legacy" | "shell" | null =
		savedWindowPosition ? "legacy" : null;
	let initialShellWindowStateResolved = false;
	const initialShellWindowStatePromise = (windowController
		.loadSavedWindowOuterPosition?.() ?? Promise.resolve(null))
		.catch(() => null)
		.then((shellWindowPosition) => {
			initialShellWindowStateResolved = true;
			if (shellWindowPosition) {
				pendingInitialWindowPosition = shellWindowPosition;
				pendingInitialWindowPositionSource = "shell";
			}
			return shellWindowPosition;
		}) ?? Promise.resolve(null);
	let pendingInitialWindowReveal = true;
	const visualFrameController = createPetVisualFrameController({
		root,
		stage: mountedStage,
		resizeOverlay: mountedResizeOverlay,
		subjectFrame: mountedSubjectFrame,
		getVisibleImage: getVisiblePetImage,
	});
	const assetGeometryResolver = createPetAssetGeometryResolver({
		loadVisualGeometry: loadPetVisualGeometry,
		onComputedGeometry(event) {
			const assetId = resolveInstalledAssetIdForImageUrl(
				event.imageUrl,
				installedAssetRegistry,
			);

			if (!assetId) {
				return;
			}

			void persistComputedAssetGeometry?.({
				assetId,
				alphaThreshold: event.alphaThreshold,
				geometry: event.geometry,
			});
		},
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

	function getVisiblePetImage(): HTMLImageElement | null {
		if (mountedCard.classList.contains("pet-card--back-visible")) {
			return mountedBackImage ?? mountedFrontImage;
		}

		return mountedFrontImage ?? mountedBackImage;
	}

	function applyPetScale(scale: number): void {
		currentPetScale = scale;
		applySharedStyleProperty("--pet-scale", String(scale));
		applySubjectFrameSize(scale);
		visualFrameController.applyMeasuredVisualFrame();
	}

	function refreshVisualBounds(mode: PetMode = currentMode): void {
		visualFrameController.refreshVisualBounds({
			mode,
			resolveSnapshot: (nextMode) => {
				const snapshot = activeImageManager.resolveSnapshot(nextMode);
				return {
					...snapshot,
					geometryMetadata: resolveInstalledAssetGeometryMetadata(
						snapshot.hitTestSrc,
						installedAssetRegistry,
					),
				};
			},
			alphaThreshold: PET_VISUAL_FRAME_ALPHA_THRESHOLD,
			resolveGeometry: assetGeometryResolver.resolve,
			stageBaseSize: {
				width: PET_STAGE_BASE_WIDTH_PX,
				height: PET_STAGE_BASE_HEIGHT_PX,
			},
		});
	}

	function syncWindowLayout({
		petScale,
		isEditing,
		wasEditing,
		activeResizeCorner,
	}: {
		petScale: number;
		isEditing: boolean;
		wasEditing: boolean;
		activeResizeCorner: ResizeCorner | null;
	}): void {
		const nextLayout = resolvePetWindowLayout(petScale, isEditing);
		if (isEditing !== wasEditing) {
			void windowController.setMinWindowSize?.(
				isEditing ? resolvePetWindowLayout(MIN_PET_SCALE, true) : null,
			);
		}
		const shouldRevealInitialWindow = !isEditing && pendingInitialWindowReveal;
		if (shouldRevealInitialWindow) {
			pendingInitialWindowReveal = false;
		}

		const revealInitialWindow = async (): Promise<void> => {
			if (!initialShellWindowStateResolved) {
				await initialShellWindowStatePromise;
			}
			const initialWindowPosition = shouldRevealInitialWindow
				? pendingInitialWindowPosition
				: null;
			const shouldMigrateInitialWindowPosition =
				shouldRevealInitialWindow &&
				pendingInitialWindowPositionSource === "legacy";
			if (shouldRevealInitialWindow) {
				pendingInitialWindowPosition = null;
				pendingInitialWindowPositionSource = null;
			}
			lastAppliedWindowLayout = nextLayout;
			if (initialWindowPosition) {
				if (shouldMigrateInitialWindowPosition) {
					await windowController.saveWindowOuterPosition?.(
						initialWindowPosition,
					);
				}
				await windowController.setWindowOuterPosition?.(
					initialWindowPosition,
				);
			} else if (shouldRevealInitialWindow) {
				const fallbackWindowPosition = resolveFallbackWindowPosition(nextLayout);
				if (fallbackWindowPosition) {
					await windowController.setWindowOuterPosition?.(
						fallbackWindowPosition,
					);
					await windowController.saveWindowOuterPosition?.(
						fallbackWindowPosition,
					);
				} else {
					await windowController.centerWindow?.();
				}
			}
			if (shouldRevealInitialWindow) {
				await windowController.showWindow?.();
			}
		};

		if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
			if (shouldRevealInitialWindow) {
				void revealInitialWindow().catch(() => {});
			}
			return;
		}

		const previousLayout = lastAppliedWindowLayout;
		lastAppliedWindowLayout = nextLayout;

		const resizePromise =
			isEditing &&
			activeResizeCorner &&
			previousLayout &&
			windowController.syncWindowSizeKeepingPoint
				? windowController.syncWindowSizeKeepingPoint(
						nextLayout,
						{
							current: resolveCenteredSubjectFrameAnchorPoint(
								previousLayout,
								petScale,
								resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							),
							next: resolveSubjectFrameAnchorPoint(
								petScale,
								isEditing,
								resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							),
						},
					)
				: isEditing &&
						activeResizeCorner &&
						windowController.syncWindowSizeKeepingAnchor
					? windowController.syncWindowSizeKeepingAnchor(
							nextLayout,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
						)
				: (windowController.syncWindowSizeKeepingCenter?.(nextLayout) ??
					windowController.syncWindowSizeKeepingBottomCenter(nextLayout));

		void resizePromise
			.catch(() => {})
			.then(revealInitialWindow);
	}

	const runtime = createPetRuntime({
		stage: mountedStage,
		card: mountedCard,
		frontFace: frontFace ?? undefined,
		backFace: backFace ?? undefined,
		controlSurface: {
			hasActivePointerGesture: () => controlSurface.hasActivePointerGesture(),
			isContextMenuOpen: () => controlSurface.isContextMenuOpen(),
			isResizeEditing: () => controlSurface.isResizeEditing(),
			consumeSuppressedClick: () => controlSurface.consumeSuppressedClick(),
			syncPointerProtection: (pointer) =>
				controlSurface.syncPointerProtection(pointer),
		},
		hitTester: {
			isInteractiveAt(args) {
				return activeHitTester.isInteractiveAt(args);
			},
		},
		windowController,
		state,
		imageManager: activeImageManager,
		restConfig: activeRestConfig,
		restDurationOverrides: resolveRestDurationOverrides(
			initialPreferences.actionEditorActionGroupSettings,
		),
		feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
			initialPreferences.actionEditorActionGroupSettings,
		),
		selectedAppliedActionIds: activeRuntimeProjection.selectedAppliedActionIds,
		freeActivityActionGroups: activeRuntimeProjection.freeActivityActionGroups,
		availableActionGroupModes: activeRuntimeProjection.availableActionGroupModes,
		dividerPercent: initialPreferences.dividerPercent,
		onModeChanged(mode) {
			currentMode = mode;
			refreshVisualBounds(mode);
		},
	});

	function applyPreferencesSnapshot(
		nextPreferences: typeof initialPreferences,
	): void {
		const previousRestConfig = activeRestConfig;
		activeRestConfig = { ...nextPreferences.restConfig };
		activeAppearanceSources = createSuiteScopedAppearanceSources({
			appearanceSources: nextPreferences.appearanceSources,
			suiteLibrary: nextPreferences.suiteLibrary,
		});
		activeRuntimeProjection = createPetRuntimeProjection({
			appearanceSources: nextPreferences.appearanceSources,
			actionEditorActionGroupSettings:
				nextPreferences.actionEditorActionGroupSettings,
			createdActionGroups: nextPreferences.createdActionGroups,
			actionGroups: nextPreferences.actionGroups,
			removedActionEditorActionGroupIds:
				nextPreferences.removedActionEditorActionGroupIds ?? [],
		});
		const nextAppearance = applySavedAppearanceSources(
			appearance,
			activeAppearanceSources,
		);

		activeAppearance = nextAppearance;
		activeImageManager.updateAppearance(nextAppearance);

		if (!hitTester) {
			activeHitTester = createAlphaHitTester({
				resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
			});
		}

		if (!areRestConfigsEqual(previousRestConfig, nextPreferences.restConfig)) {
			void runtime.dispatch({
				type: "update-rest-config",
				restConfig: nextPreferences.restConfig,
			});
		}
		void runtime.dispatch({
			type: "update-rest-duration-overrides",
			restDurationOverrides: resolveRestDurationOverrides(
				nextPreferences.actionEditorActionGroupSettings,
			),
		});
		void runtime.dispatch({
			type: "update-feedback-duration-overrides",
			feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
				nextPreferences.actionEditorActionGroupSettings,
			),
		});
		void runtime.dispatch({
			type: "update-selected-applied-actions",
			selectedAppliedActionIds:
				activeRuntimeProjection.selectedAppliedActionIds,
		});
		void runtime.dispatch({
			type: "update-free-activity-action-groups",
			freeActivityActionGroups:
				activeRuntimeProjection.freeActivityActionGroups,
		});
		void runtime.dispatch({
			type: "update-available-action-group-modes",
			availableActionGroupModes:
				activeRuntimeProjection.availableActionGroupModes,
		});
		void runtime.dispatch({
			type: "update-divider-percent",
			dividerPercent: nextPreferences.dividerPercent,
		});
		void runtime.dispatch({
			type: "update-appearance",
			appearance: nextAppearance,
		});
		refreshVisualBounds(currentMode);

		const nextScale = clampPetScale(nextPreferences.petScale, {
			max: maxPetScale,
		});
		if (controlSurface.isResizeEditing()) {
			return;
		}

		if (Math.abs(nextScale - currentPetScale) > 0.0001) {
			applyPetScale(nextScale);
			syncWindowLayout({
				petScale: nextScale,
				isEditing: false,
				wasEditing: false,
				activeResizeCorner: null,
			});
		}
	}

	preferencesService.subscribe((nextPreferences) => {
		applyPreferencesSnapshot(nextPreferences);
	});

	void listenToPetChatActionSuggestions((event) => {
		void dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: activeRuntimeProjection.availableActionGroupModes,
			dispatchRuntimeCommand(command) {
				return runtime.dispatch(command);
			},
		}).catch(() => {});
	}).catch(() => {});

	const controlSurface = createPetControlSurface({
		card: mountedCard,
		contextMenu: mountedContextMenu,
		chatAction: mountedChatAction,
		resizeAction: mountedResizeAction,
		settingsAction: mountedSettingsAction,
		closeWindowAction: mountedCloseWindowAction,
		resizeOverlay: mountedResizeOverlay,
		resizeScaleLabel,
		saveResizeAction: mountedSaveResizeAction,
		cancelResizeAction: mountedCancelResizeAction,
		resizeHandles: mountedResizeHandles,
		settingsPanel: settingsPanel ?? undefined,
		closeSettingsAction: closeSettingsAction ?? undefined,
		resetSettingsAction: resetSettingsAction ?? undefined,
		idleRestDelayInput: idleRestDelayInput ?? undefined,
		idleRestDelayOutput: idleRestDelayOutput ?? undefined,
		restDurationInput: restDurationInput ?? undefined,
		restDurationOutput: restDurationOutput ?? undefined,
		appearancePreviews,
		appearanceStatusTexts,
		appearanceInputs,
		appearanceResetActions,
		initialPetScale,
		resolveAppearancePreviewSources() {
			return createAppearancePreviewSources(activeAppearance);
		},
		maxPetScale,
		preferencesService,
		windowController,
		applyPetScale,
		syncWindowLayout,
		openChatWindow() {
			return openPetChatWindow();
		},
		openSettingsWindow() {
			return openPetConsoleWindow();
		},
		dispatchRuntimeCommand(command) {
			void runtime.dispatch(command);
		},
	});

	runtime.attach();
	controlSurface.attach();
	visualFrameController.applyVisualGeometry(DEFAULT_PET_VISUAL_GEOMETRY, {
		width: PET_STAGE_BASE_WIDTH_PX,
		height: PET_STAGE_BASE_HEIGHT_PX,
	});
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
		setLastAppliedWindowLayout(layout) {
			lastAppliedWindowLayout = layout;
		},
		applyPetScale,
		refreshVisualBounds,
	});
}
