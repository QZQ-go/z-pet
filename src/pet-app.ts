import type { PetAppearanceConfig } from "./asset-store/pet-appearance";
import type { PetAssetGeometryResolver } from "./asset-store/pet-asset-geometry";
import type { PetVisualCalibration } from "./asset-store/pet-visual-scaling";
import type { InstalledAssetRegistry } from "./asset-store/pet-asset-registry";
import { garbageCollectAppDataAssetStore, refreshInstalledAssetRegistry, resolveInstalledAssetRegistryRefreshDriver } from "./asset-store/pet-app-data-asset-store";
import { createTauriAppDataAssetStoreDriver } from "./asset-store/pet-tauri-app-data-asset-store";
import { recordRendererDiagnostic } from "./diagnostics/local-diagnostic-producer";
import { attachPetChatActionRuntimeBridge, type PetChatActionRuntimeBridge } from "./pet-app/chat-action-bridge";
import type { PetQuickReplyExpressionLifecycle } from "./pet-app/quick-reply-expression-lifecycle";
import type { FirstMeetingStage, PetFirstMeeting } from "./pet-app/first-meeting";
import { mountPetTheme } from "./pet-theme";
import { createReplyBubblePlacement, type SetReplyBubble } from "./pet-app/reply-bubble-placement";
import { createMountedPetControlSurface } from "./pet-app/control-surface";
import { createPetAppInitialMountState, PetAppPreferencesBootstrapError, type PetAppInitialMountState } from "./pet-app/initial-mount-state";
import { startMainInstallExecutor } from "./pet-app/install-executor";
import { startDefaultPetManagementExecutor } from "./pet-app/management-executor";
import { createPetSuiteManagementFacade } from "./state/pet-suite-management";
import { createTauriPetManagementClient } from "./suite/pet-management-client";
import { petManagementWorkspaceBinding } from "./suite/pet-management-contract";
import { renderInitialPetAppStage } from "./pet-app/initial-rendering";
import { collectMountedPetAppElements } from "./pet-app/mounted-elements";
import { createPetAppPreferencesSnapshotController } from "./pet-app/preferences-snapshot";
import { persistPetHostPreferenceCommit } from './pet-app/preferences-persistence';
import { createMountedPetRuntime } from "./pet-app/runtime";
import { attachPetWindowListeners } from "./pet-app/window-listeners";
import { createPetWindowLayoutSyncController } from "./pet-app/window-layout-sync";
import { getActiveSuite } from "./state/pet-preferences-service-state";
import { setPetSpeechAvatarSource } from "./pet-app/pet-speech-anchor";
import { createPetAppVisualGeometryController, resolveInstalledAssetGeometryMetadata } from "./pet-app/visual-geometry";
import { createPetOverlayController } from "./pet-app/overlay-controller";
import { resolveMainPetIdleAnimationRenderer } from "./pet-app/idle-renderer-selection";
import { applyPetScaleStyle } from "./pet-app/scale-style";
import { resolvePlatformOs } from "./pet-app/runtime-environment";
import { isSingleDisplayPetOverlayMode } from "./pet-app/window-mode";
import {
	type PetLayoutContract,
	type PetWindowLayoutMode,
	resolvePetLayoutContract,
} from "./pet-app/layout";
import type { PetHitTester } from "./runtime/pet-hit-test";
import type { PetRuntime } from "./runtime/pet-runtime";
import { PET_FLIP_TRANSITION_CLASS, type PetRuntimePlaybackEvent } from "./runtime/pet-runtime-contract";
import type { PetSuite } from "./suite/pet-suite-model";
import {
	createPetPerformanceProfile,
	type PetIdleAnimationExperiment,
	type PetPerformancePowerMode,
} from "./runtime/pet-performance-profile";
import type { PetMode } from "./runtime/pet-state";
import type { PetControlSurface } from "./pet-app/control-surface";
import {
	createPetWindowController,
	type PetWindowController,
} from "./shell/pet-window";
import {
	attachNativePetSurfaceSpike,
	isDcompNativePetSurfaceSpikeMode,
} from "./shell/native-pet-surface-spike";
import { defaultPetChatHandoffController } from "./shell/pet-chat-handoff";
import { createPetResizeEditorHandoff } from "./pet-app/resize-editor-handoff";
import type { PetResizeEditorVisualGeometryPayload } from "./resize-editor/events";

interface MountPetAppOptions {
	createFirstMeeting?: (stage: FirstMeetingStage) => PetFirstMeeting;
	onInstallIntent?: () => void;
	onPlaybackEvent?: (event: PetRuntimePlaybackEvent) => void;
	onInteractionInterrupt?: () => void;
	onReplyBubblePlacementReady?: (setBubble: SetReplyBubble) => void;
	onPreferencesReady?: (service: PetAppInitialMountState["preferencesService"]) => void;
	onChatActionRuntimeReady?: (bridge: PetChatActionRuntimeBridge) => void;
	appearance: PetAppearanceConfig;
	hitTester?: PetHitTester;
	windowController?: PetWindowController;
	storage?: Storage;
	installedAssetRegistry?: InstalledAssetRegistry;
	ensureInstalledAssetsForSuite?: (
		suite: PetSuite,
		onLateResolution?: () => void | Promise<void>,
	) => Promise<boolean>;
	refreshInstalledAssetsOnLoad?: boolean;
	convergeSuiteGalleryOnLoad?: boolean;
	assetGeometryResolver?: PetAssetGeometryResolver;
	performancePowerModeOverride?: PetPerformancePowerMode;
	interactiveOverlays?: Set<HTMLElement>;
	quickReplyExpressionLifecycle?: PetQuickReplyExpressionLifecycle;
	/** Reports main window visibility to surfaces mounted outside the pet app. */
	onPetVisibilityChanged?: (visible: boolean) => void;
}

export { resolvePetLayoutContract } from "./pet-app/layout";
export { createPetRuntimeProjection } from "./pet-app/runtime-projection";
export { PET_VISUAL_FRAME_ALPHA_THRESHOLD } from "./pet-app/visual-geometry";

const PET_IDLE_ANIMATION_EXPERIMENTS = new Set<PetIdleAnimationExperiment>([
	"continuous-24fps",
	"continuous-15fps",
	"static",
]);

function resolveDevIdleAnimationExperiment(): PetIdleAnimationExperiment | undefined {
	if (!import.meta.env.DEV) {
		return undefined;
	}

	const value = import.meta.env.VITE_ZPET_IDLE_EXPERIMENT;
	return PET_IDLE_ANIMATION_EXPERIMENTS.has(value as PetIdleAnimationExperiment)
		? value as PetIdleAnimationExperiment
		: undefined;
}

export async function mountPetApp(
	root: HTMLElement,
	{
		appearance,
		hitTester,
		installedAssetRegistry,
		ensureInstalledAssetsForSuite,
		refreshInstalledAssetsOnLoad,
		convergeSuiteGalleryOnLoad,
		assetGeometryResolver,
		performancePowerModeOverride: providedPerformancePowerModeOverride,
		interactiveOverlays: providedInteractiveOverlays,
		quickReplyExpressionLifecycle,
		onReplyBubblePlacementReady,
		onPlaybackEvent,
		createFirstMeeting,
		onInstallIntent,
		onInteractionInterrupt,
		onPreferencesReady,
		onChatActionRuntimeReady,
		onPetVisibilityChanged,
		windowController = createPetWindowController(),
		storage,
	}: MountPetAppOptions,
): Promise<void> {
	let initialMountState: PetAppInitialMountState;

	try {
		initialMountState = await createPetAppInitialMountState({
			appearance,
			storage,
			installedAssetRegistry,
			ensureInstalledAssetsForSuite,
			refreshInstalledAssetsOnLoad,
			convergeSuiteGalleryOnLoad,
		});
	} catch (error) {
		const status = error instanceof PetAppPreferencesBootstrapError
			? error.status
			: 'storage-failure';
		recordRendererDiagnostic({
			surface: "main",
			category: "pet-preferences-bootstrap-failed",
			severity: "warn",
			message: "pet preferences bootstrap failed; pet stays in read-only fallback",
			payload: { status },
		});
		root.innerHTML = `
			<div class="pet-stage" data-pet-stage>
				<p>偏好设置暂不可用（${status}）。桌宠保持会话内默认状态，请从控制台重试或恢复。</p>
			</div>
		`.trim();
		return;
	}

	const {
		preferencesService,
		preferencesOperations,
		initialPreferences,
		initialPreferencesRevision,
		lateAssetResolution,
		state,
		maxPetScale,
		shouldDeferNativeResizeCorrection,
		configuredPetScale,
		initialEffectivePetScale,
		initialRuntimeProjection,
		activeImageManager,
		savedWindowPosition,
		initialAsset,
	} = initialMountState;
	onPreferencesReady?.(preferencesService);

	// ZP-2026-0097.4：主题只写 data-pet-theme，透明宿主背景不由 helper 负责。
	const unmountPetTheme = mountPetTheme(preferencesService);
	window.addEventListener("beforeunload", unmountPetTheme, { once: true });

	let currentEffectivePetScale = initialEffectivePetScale;
	let currentMode: PetMode = state.mode;
	const performancePlatform = resolvePlatformOs();
	const idleExperiment = resolveDevIdleAnimationExperiment();
	const performancePowerModeOverride =
		providedPerformancePowerModeOverride;
	const resolveEffectivePerformancePowerMode = (
		powerMode: typeof initialPreferences.performancePowerMode,
	): typeof initialPreferences.performancePowerMode =>
		performancePowerModeOverride ?? powerMode;
	const performanceProfile = createPetPerformanceProfile(performancePlatform, {
		powerMode: resolveEffectivePerformancePowerMode(
			initialPreferences.performancePowerMode,
		),
		idleExperiment,
	});

	root.innerHTML = renderInitialPetAppStage({
		mode: state.mode,
		frontAssetSrc: initialAsset.src,
		backAssetSrc: initialAsset.src,
		petScale: initialEffectivePetScale,
	});

	const mountedElements = collectMountedPetAppElements(root);
	const overlayWindow = isSingleDisplayPetOverlayMode();
	if (overlayWindow) {
		root.dataset.petWindowMode = "single-display-overlay";
		mountedElements.stage.removeAttribute("data-tauri-drag-region");
	}
	let renderedPreferences = initialPreferences;
	setPetSpeechAvatarSource(root, getActiveSuite(renderedPreferences)?.avatar, installedAssetRegistry);
	mountedElements.stage.dataset.os = performanceProfile.platform;
	mountedElements.stage.dataset.petPerformancePowerMode =
		performanceProfile.powerMode;
	mountedElements.stage.dataset.petVisualEffects =
		performanceProfile.visualEffects.mode;
	let refreshBubblePlacement: (() => void) | undefined;
	const overlay = overlayWindow ? await createPetOverlayController({
		stage: mountedElements.stage,
		initialPetScale: initialEffectivePetScale,
		onAnchorChanged: () => refreshBubblePlacement?.(),
	}) : undefined;
	const overlayPetPosition = overlay?.position;
	const visualCalibrationState: { value?: PetVisualCalibration } = {};
	const windowLayoutSync = createPetWindowLayoutSyncController({
		windowController,
		initialWindowPosition: savedWindowPosition,
		suppressInitialWindowReveal: overlayWindow,
		suppressWindowGeometryWrites: overlayWindow,
		getVisualCalibration: () => visualCalibrationState.value,
	});
	const visualGeometryController = createPetAppVisualGeometryController({
		root,
		elements: mountedElements,
		imageManager: activeImageManager,
		installedAssetRegistry,
		assetGeometryResolver,
	});
	visualGeometryController.setVisualCalibrationPending(true);
	let petVisualScale = 1;
	let calibratedIdleAssetSrc: string | undefined;
	let calibratedIdleMetadataKey: string | undefined;
	let petResizeEditorVisualGeometry: PetResizeEditorVisualGeometryPayload = { status: "pending" };
	let hasAttachedRuntime = false;
	let visualCalibrationRequest = 0;
	const idleAssetForVisualScale = activeImageManager.resolveSnapshot("idle");
	const idleVisualScalePromise = visualGeometryController
		.resolvePreviewScale(idleAssetForVisualScale.src)
		.catch(() => ({ scale: 1, calibration: undefined, snapshot: undefined }))
		.then((result) => {
			if (visualCalibrationRequest === 0 && activeImageManager.resolveSnapshot("idle").src === idleAssetForVisualScale.src) {
				petVisualScale = result.scale;
				visualCalibrationState.value = result.calibration;
				calibratedIdleAssetSrc = idleAssetForVisualScale.src;
				calibratedIdleMetadataKey = resolveIdleGeometryMetadataKey(idleAssetForVisualScale.src);
				petResizeEditorVisualGeometry = toResizeEditorVisualGeometry(result.snapshot);
			}
			return result;
		});

	function toResizeEditorVisualGeometry(
		snapshot: Awaited<ReturnType<typeof visualGeometryController.resolvePreviewGeometry>> | undefined,
	): PetResizeEditorVisualGeometryPayload {
		if (!snapshot) return { status: "failed" };
		if (snapshot.status === "ready" || snapshot.status === "fallback") {
			return { status: snapshot.status, geometry: snapshot.geometry };
		}
		return { status: snapshot.status };
	}

	function resolveIdleGeometryMetadataKey(imageUrl: string): string {
		return JSON.stringify(resolveInstalledAssetGeometryMetadata(imageUrl, installedAssetRegistry) ?? null);
	}

	async function syncCalibratedWindowLayout(
		previousCalibration: PetVisualCalibration | undefined,
		nextCalibration: PetVisualCalibration | undefined,
	): Promise<void> {
		if (overlayWindow || !hasAttachedRuntime) return;
		const previousLayout = resolvePetLayoutContract(currentEffectivePetScale, false, undefined, previousCalibration);
		const nextLayout = resolvePetLayoutContract(currentEffectivePetScale, false, undefined, nextCalibration);
		if (previousLayout.windowSize.width === nextLayout.windowSize.width && previousLayout.windowSize.height === nextLayout.windowSize.height) return;
		windowController.setWindowPlacementLayout?.(nextLayout);
		if (windowController.syncWindowSizeKeepingPoint) {
			await windowController.syncWindowSizeKeepingPoint(nextLayout.windowSize, {
				current: previousLayout.subjectFrameOffset,
				next: nextLayout.subjectFrameOffset,
			});
		} else {
			await windowController.syncWindowSizeKeepingBottomCenter(nextLayout.windowSize);
		}
		windowLayoutSync.setLastAppliedWindowLayout(nextLayout.windowSize);
	}

	function useUncalibratedVisualScale(): void {
		visualCalibrationState.value = undefined;
		petVisualScale = 1;
		visualGeometryController.setVisualScale(1);
		visualGeometryController.setVisualCalibrationPending(false);
		visualGeometryController.applyMeasuredVisualFrame();
	}

	function recordVisualCalibrationLayoutFailure(error: unknown): void {
		recordRendererDiagnostic({
			surface: "main",
			category: "pet-visual-calibration-layout-sync-failed",
			severity: "warn",
			message: "pet visual calibration kept at the legacy scale after window resize failed",
			error,
		});
	}

	async function refreshVisualCalibration(): Promise<void> {
		const request = ++visualCalibrationRequest;
		const previousCalibration = visualCalibrationState.value;
		visualGeometryController.setVisualCalibrationPending(true);
		const idleAsset = activeImageManager.resolveSnapshot("idle");
		calibratedIdleAssetSrc = undefined;
		calibratedIdleMetadataKey = undefined;
		visualCalibrationState.value = undefined;
		petResizeEditorVisualGeometry = { status: "pending" };
		let result: Awaited<ReturnType<typeof visualGeometryController.resolvePreviewScale>>;
		try {
			result = await visualGeometryController.resolvePreviewScale(idleAsset.src);
		} catch {
			if (request === visualCalibrationRequest) {
				visualGeometryController.setVisualCalibrationPending(false);
			}
			return;
		}
		if (request !== visualCalibrationRequest) return;
		petVisualScale = result.scale;
		visualCalibrationState.value = result.calibration;
		calibratedIdleAssetSrc = idleAsset.src;
		calibratedIdleMetadataKey = resolveIdleGeometryMetadataKey(idleAsset.src);
		petResizeEditorVisualGeometry = toResizeEditorVisualGeometry(result.snapshot);
		if (!hasAttachedRuntime) return;
		try {
			await syncCalibratedWindowLayout(previousCalibration, result.calibration);
		} catch (error) {
			useUncalibratedVisualScale();
			recordVisualCalibrationLayoutFailure(error);
			return;
		}
		visualGeometryController.setVisualScale(result.scale);
		visualGeometryController.setVisualCalibrationPending(false);
		visualGeometryController.applyMeasuredVisualFrame();
	}

	function applyPetScale(
		scale: number,
		options: {
			resizeLayoutActive?: boolean;
			layoutMode?: PetWindowLayoutMode;
			layoutContract?: PetLayoutContract;
			layoutTransitionFrom?: PetLayoutContract;
		} = {},
	): void {
		const previousOverlayAnchor = overlayWindow ? overlayPetPosition?.getAnchor() : undefined;
		const previousOverlayWidth = mountedElements.stage.offsetWidth;
		const previousOverlayHeight = mountedElements.stage.offsetHeight;
		const fixedOverlayFoot = previousOverlayAnchor
			? {
				x: previousOverlayAnchor.x + previousOverlayWidth / 2,
				y: previousOverlayAnchor.y + previousOverlayHeight,
			}
			: undefined;
		if (currentEffectivePetScale !== scale) refreshBubblePlacement?.();
		currentEffectivePetScale = scale;
		applyPetScaleStyle({
			root,
			stage: mountedElements.stage,
			scale,
			resizeLayoutActive: options.resizeLayoutActive ?? false,
			layoutMode: options.layoutMode,
			layoutContract: options.layoutContract,
			layoutTransitionFrom: options.layoutTransitionFrom,
		});
		visualGeometryController.applyMeasuredVisualFrame();
		if (fixedOverlayFoot && overlayPetPosition) {
			const layout = resolvePetLayoutContract(scale, Boolean(options.resizeLayoutActive), options.layoutMode, visualCalibrationState.value);
			const nextWidth = mountedElements.stage.offsetWidth || layout.subjectFrameSize.width;
			const nextHeight = mountedElements.stage.offsetHeight || layout.subjectFrameSize.height;
			overlayPetPosition.setAnchor({
				x: fixedOverlayFoot.x - nextWidth / 2,
				y: fixedOverlayFoot.y - nextHeight,
			});
		}
	}

	function refreshVisualBounds(mode: PetMode = currentMode): void {
		visualGeometryController.refreshVisualBounds(mode);
	}

	async function resolveResizeEditorPreview() {
		const idleAsset = activeImageManager.resolveSnapshot("idle");
		const idleMetadataKey = resolveIdleGeometryMetadataKey(idleAsset.src);
		if (calibratedIdleAssetSrc !== idleAsset.src || calibratedIdleMetadataKey !== idleMetadataKey) {
			await Promise.race([
				refreshVisualCalibration(),
				new Promise<void>((resolve) => window.setTimeout(resolve, 80)),
			]);
		}
		const ready = calibratedIdleAssetSrc === idleAsset.src
			&& calibratedIdleMetadataKey === idleMetadataKey;
		return {
			src: idleAsset.src,
			visualScale: ready ? petVisualScale : 1,
			calibration: ready ? visualCalibrationState.value : undefined,
			geometry: ready ? petResizeEditorVisualGeometry : { status: "pending" as const },
		};
	}

	const resizeEditor = createPetResizeEditorHandoff({
		onActiveChange: active => mountedElements.stage.toggleAttribute("data-pet-resize-handoff", active),
		windowController,
		overlayWindow,
		maxPetScale,
		getCurrentScale: () => currentEffectivePetScale,
		getVisualCalibration: () => visualCalibrationState.value,
		resolvePreview: resolveResizeEditorPreview,
		applyScale: applyPetScale,
		persistScale: (scale) => persistPetHostPreferenceCommit(
			() => preferencesOperations.setConfiguredPetScale(scale),
			"resize-scale",
		),
		setLastAppliedWindowLayout: windowLayoutSync.setLastAppliedWindowLayout,
	});

	let runtime: PetRuntime;
	let controlSurface: PetControlSurface;
	let meeting: PetFirstMeeting | undefined;
	const interactiveOverlays = providedInteractiveOverlays ?? new Set<HTMLElement>();
	const getRuntime = (): PetRuntime => runtime;
	const getControlSurface = (): PetControlSurface => controlSurface;
	const dispatchRuntimeCommand = async (
		command: Parameters<PetRuntime["dispatch"]>[0],
	) => {
		return runtime.dispatch(command);
	};

	runtime = createMountedPetRuntime({
		elements: mountedElements,
		windowController,
		state,
		imageManager: activeImageManager,
		initialPreferences,
		initialRuntimeProjection,
		performanceProfile,
		onVisualTransitionComplete(mode) {
			if (mode === "idle" && meeting?.active) queueMicrotask(meeting.onIdle);
		},
		onPlaybackEvent: !isDcompNativePetSurfaceSpikeMode() && !idleExperiment && onPlaybackEvent ? event => {
			if (meeting?.active) {
				meeting.handle(event);
				return;
			}
			// An accepted action hides hover controls during the transition. Sample
			// first-use guidance before that happens and discard this whole run.
			if (event.type === "started" && (!mountedElements.quickInputHint.hidden || controlSurface.isContextMenuOpen())) {
				onInteractionInterrupt?.();
				return;
			}
			onPlaybackEvent(event);
		} : undefined,
		enableHover: !isDcompNativePetSurfaceSpikeMode() && !idleExperiment,
		enableClips: !isDcompNativePetSurfaceSpikeMode() && !idleExperiment && typeof createImageBitmap === "function",
		resolveIdleAnimationRenderer: (profile) =>
			resolveMainPetIdleAnimationRenderer(profile, idleExperiment, overlayWindow),
		getControlSurface,
		getActiveHitTester: () =>
			preferencesSnapshotController.getActiveHitTester(),
		getInteractiveOverlays: () => Array.from(interactiveOverlays),
		onModeChanged(mode) {
			currentMode = mode;
			refreshVisualBounds(mode);
		},

		onAnimationProjectionChanged(projection) {
			if (overlayWindow || !isDcompNativePetSurfaceSpikeMode()) {
				return;
			}
			window.dispatchEvent(
				new CustomEvent("dcomp-animation-projection-changed", {
					detail: projection,
				}),
			);
		},
	});

	let reflowReplyScale: (() => boolean) | undefined;
	const preferencesSnapshotController =
		createPetAppPreferencesSnapshotController({
			installedAssetRegistry,
			baseAppearance: appearance,
			initialPreferences,
			imageManager: activeImageManager,
			providedHitTester: hitTester,
			runtime: getRuntime(),
			resolvePerformanceProfile: (preferences) =>
				createPetPerformanceProfile(performancePlatform, {
					powerMode: resolveEffectivePerformancePowerMode(
						preferences.performancePowerMode,
					),
					idleExperiment,
				}),
			syncPerformanceProfile(profile) {
				mountedElements.stage.dataset.petPerformancePowerMode = profile.powerMode;
				mountedElements.stage.dataset.petVisualEffects = profile.visualEffects.mode;
			},
			maxPetScale,
			getCurrentEffectivePetScale: () => currentEffectivePetScale,
			getCurrentMode: () => currentMode,
			isResizeEditing: () => controlSurface.isResizeEditing(),
			onPetScaleChange(scale) {
				if (controlSurface.hasReplyBubbleLayout?.() && reflowReplyScale?.()) return;
				applyPetScale(scale);
				if (!overlayWindow) void windowLayoutSync.syncWindowLayout({
					petScale: scale, isEditing: false, wasEditing: false, activeResizeCorner: null,
				});
			},
			refreshVisualBounds,
			refreshVisualCalibration: () => { void refreshVisualCalibration(); },
			getVisualCalibrationKey(snapshot) {
				return JSON.stringify([
					snapshot.src,
					resolveInstalledAssetGeometryMetadata(snapshot.src, installedAssetRegistry)
						?.assetIdentity ?? null,
				]);
			},
		});

	let assetResolutionGeneration = 0;
	const applyLatestPreferencesSnapshot = (nextPreferences: typeof initialPreferences): void => {
		const generation = ++assetResolutionGeneration;
		void (async () => {
			let resolvedPreferences = nextPreferences;
			const activeSuite = getActiveSuite(nextPreferences);
			if (activeSuite && ensureInstalledAssetsForSuite) {
				const assetsChanged = await ensureInstalledAssetsForSuite(
					activeSuite,
					async () => {
						await preferencesService.reload();
						if (generation !== assetResolutionGeneration) return;
						const latestPreferences = preferencesService.getSnapshot();
						if (latestPreferences) applyLatestPreferencesSnapshot(latestPreferences);
					},
				);
				if (generation !== assetResolutionGeneration) return;
				if (assetsChanged) {
					await preferencesService.reload();
					resolvedPreferences = preferencesService.getSnapshot() ?? nextPreferences;
				}
			}
			if (generation !== assetResolutionGeneration) return;
			renderedPreferences = resolvedPreferences;
			setPetSpeechAvatarSource(root, getActiveSuite(renderedPreferences)?.avatar, installedAssetRegistry);
			preferencesSnapshotController.applySnapshot(resolvedPreferences);
		})();
	};
	preferencesService.subscribe(applyLatestPreferencesSnapshot);
	void lateAssetResolution.then(() => {
		const latestPreferences = preferencesService.getSnapshot();
		if (latestPreferences) applyLatestPreferencesSnapshot(latestPreferences);
	});
	if (preferencesService.getRevision() !== initialPreferencesRevision) {
		const latestPreferences = preferencesService.getSnapshot();
		if (latestPreferences) applyLatestPreferencesSnapshot(latestPreferences);
	}

	// ZP-2026-0153：main WebView 是唯一在线安装执行器。注册时机在偏好与资产
	// registry 就绪之后，安装提交只写 app-scoped job，不依赖聊天窗口存活。
	const installs = startMainInstallExecutor({
		preferencesService,
		preferencesOperations,
		installedAssetRegistry,
	});
	if (onInstallIntent) installs?.subscribe(onInstallIntent);

	// ZP-2026-0155：main WebView 同时是外部管理通道执行器。查询经套组管理
	// façade 读取完整快照；写操作复用同一 canonical 提交边界。启动失败只记
	// 诊断，不影响桌宠主流程。空间探测走原生只读 probe（AppData 根，不建目录）。
	const managementClient = createTauriPetManagementClient();
	startDefaultPetManagementExecutor(
		createPetSuiteManagementFacade({
			service: preferencesService,
			operations: preferencesOperations,
			afterSuiteRestoreCommitted: async (preferences) => {
				const driver = createTauriAppDataAssetStoreDriver();
				await garbageCollectAppDataAssetStore(
					driver,
					preferences.suiteLibrary,
					Object.values(preferences.suiteRecoverySlots).map((slot) => slot.suite),
				);
				if (installedAssetRegistry) {
					const refreshDriver = resolveInstalledAssetRegistryRefreshDriver(driver);
					if (refreshDriver) await refreshInstalledAssetRegistry(installedAssetRegistry, refreshDriver);
				}
			},
			probeAssistantSpace: async (suiteId: string) => {
				try {
					const probe = await managementClient.spaceProbe(suiteId);
					if (probe.status === 'exists' || probe.status === 'absent') {
						const binding = petManagementWorkspaceBinding(probe);
						return { status: probe.status, ...(binding ? { binding } : {}) };
					}
				} catch {
					// 探测失败按 unknown 报告，不猜测。
				}
				return { status: 'unknown' as const };
			},
		}),
		managementClient,
	);

	const chatActionRuntime = attachPetChatActionRuntimeBridge({
		getAvailableActionTokens: () =>
			preferencesSnapshotController.getActiveRuntimeProjection()
				.availableActionGroupModes,
		getActiveSuiteId: () => preferencesService.getSnapshot()?.suiteLibrary.activeSuiteId,
		getTriggerBindings: () =>
			preferencesSnapshotController.getActiveRuntimeProjection()
				.triggerBindings,
		getSpeechPoseSource: () =>
			preferencesSnapshotController.getActiveRuntimeProjection().quickReplySpeechPose,
		dispatchRuntimeCommand(command) {
			return dispatchRuntimeCommand(command);
		},
		isChatStageActive: () =>
			defaultPetChatHandoffController.getState() === "chatDocked",
		quickReplyExpressionLifecycle,
	});
	onChatActionRuntimeReady?.(chatActionRuntime);

	if (createFirstMeeting && !isDcompNativePetSurfaceSpikeMode() && !idleExperiment) {
		meeting = createFirstMeeting({
			async prepare() {
				await initialCalibration;
				const snapshot = activeImageManager.resolveSnapshot("idle");
				const tester = preferencesSnapshotController.getActiveHitTester();
				const image = mountedElements.card.querySelector<HTMLImageElement>('[data-pet-face-visibility="visible"] .pet-image');
				if (!image || !tester.prepare || !tester.isInteractiveAtSettled) return false;
				const [ready] = await Promise.all([tester.prepare(snapshot), image.decode()]);
				return ready && hasAttachedRuntime && !controlSurface.isContextMenuOpen()
					&& !controlSurface.isResizeEditing() && !resizeEditor.isActive();
			},
			idle: () => currentMode === "idle" && !mountedElements.card.classList.contains(PET_FLIP_TRANSITION_CLASS),
			setMode: mode => controlSurface.setFirstMeetingMode(mode),
			dispatch: dispatchRuntimeCommand,
			expression(name) {
				const bindings = preferencesSnapshotController.getActiveRuntimeProjection().triggerBindings;
				// The bundled shy pose is bound to the body click on current suites.
				return name === "shy" ? bindings["ai.expression.shy"] ?? bindings["pet-click.body"]
					: bindings["ai.expression.happy"] ?? bindings["ai.action.expression-happy"];
			},
		});
	}
	controlSurface = createMountedPetControlSurface({
		firstMeeting: meeting,
		configureReplyBubbleLayout: onReplyBubblePlacementReady && ((host) => {
			const placement = createReplyBubblePlacement(root, windowController, {
				...host,
				blocked: () => host.blocked() || resizeEditor.isActive(),
			});
			refreshBubblePlacement = placement.schedule;
			reflowReplyScale = placement.reflowScale;
			onReplyBubblePlacementReady(placement.setBubble);
		}),
		elements: mountedElements,
		configuredPetScale,
		maxPetScale,
		getVisualCalibration: () => visualCalibrationState.value,
		preferencesService,
		preferencesOperations,
		windowController,
		applyPetScale,
		syncWindowLayout: windowLayoutSync.syncWindowLayout,
		overlayPetPosition,
		interactiveOverlays,
		openResizeEditor: resizeEditor.open,
		dispatchRuntimeCommand(command) {
			if (command.type === "interrupt-rest-cycle") onInteractionInterrupt?.();
			void dispatchRuntimeCommand(command);
		},
	});
	// The small window can spend several frames positioning the menu before
	// it issues the pose command. Stop speech at the original right-click.
	controlSurface.onContextMenuVisibilityChange(open => {
		if (open) onInteractionInterrupt?.();
	});

	runtime.attach();
	hasAttachedRuntime = true;
	const { stage } = mountedElements;
	let idleDiagnosticObserver: MutationObserver | undefined;
	let previousIdleDiagnosticVisibility: boolean | undefined;
	function recordIdleAnimationVisibility(visible: boolean): void {
		if (previousIdleDiagnosticVisibility === visible) return;
		previousIdleDiagnosticVisibility = visible;
		idleDiagnosticObserver?.disconnect();
		if (performancePlatform !== "mac" || stage.dataset.petPerformancePowerMode !== "default") return;

		function record(): void {
			const renderer = stage.dataset.petIdleDriver ?? null;
			if (visible && renderer === null) return;
			idleDiagnosticObserver?.disconnect();
			const animationCount = typeof stage.getAnimations === "function"
				? Array.from(stage.querySelectorAll(".pet-motion-frame"))
					.flatMap((frame) => frame.getAnimations())
					.filter((animation) => animation.playState === "running" || animation.pending).length
				: null;
			recordRendererDiagnostic({
				surface: "main",
				category: "pet-idle-animation-visibility",
				severity: "info",
				message: "Main pet idle animation at a visibility change",
				payload: { visible, renderer, animationCount },
			});
		}

		if (visible && !stage.hasAttribute("data-pet-idle-driver")) {
			idleDiagnosticObserver = new MutationObserver(record);
			idleDiagnosticObserver.observe(stage, { attributeFilter: ["data-pet-idle-driver"] });
		} else {
			record();
		}
	}
	recordIdleAnimationVisibility(true);
	window.addEventListener("beforeunload", () => {
		idleDiagnosticObserver?.disconnect();
		hasAttachedRuntime = false;
		runtime.detach();
	}, { once: true });
	const initialCalibration = idleVisualScalePromise.then(async (result) => {
		if (visualCalibrationRequest !== 0 || activeImageManager.resolveSnapshot("idle").src !== idleAssetForVisualScale.src) {
			void refreshVisualCalibration();
			return;
		}
		try {
			await syncCalibratedWindowLayout(undefined, result.calibration);
		} catch (error) {
			useUncalibratedVisualScale();
			recordVisualCalibrationLayoutFailure(error);
			return;
		}
		visualGeometryController.setVisualScale(result.scale);
		visualGeometryController.setVisualCalibrationPending(false);
		visualGeometryController.applyMeasuredVisualFrame();
	});
	controlSurface.attach();
	visualGeometryController.applyDefaultVisualGeometry();
	refreshVisualBounds(currentMode);
	const overlayInput = overlay?.startInput({
		root,
		windowController,
		runtime,
		controlSurface,
		interactiveOverlays,
		releaseInteraction: () => dispatchRuntimeCommand({ type: "set-interactive", interactive: false }),
	});

	void dispatchRuntimeCommand({ type: "set-interactive", interactive: false });
	attachPetWindowListeners({
		onWindowGeometryChange: refreshBubblePlacement,
		windowController,
		runtime,
		controlSurface,
		maxPetScale,
		getVisualCalibration: () => visualCalibrationState.value,
		shouldDeferNativeResizeCorrection,
		getCurrentEffectivePetScale: () => currentEffectivePetScale,
		getCurrentMode: () => currentMode,
		setLastAppliedWindowLayout: windowLayoutSync.setLastAppliedWindowLayout,
		overlayWindow,
		shouldPersistWindowPosition: () => windowLayoutSync.isWindowPositionReady(),
		applyPetScale,
		refreshVisualBounds,
		onVisibilityChanged(visible) {
			overlayInput?.setHostVisible(visible);
			recordIdleAnimationVisibility(visible);
			onPetVisibilityChanged?.(visible);
		},
	});

	if (!overlayWindow && isDcompNativePetSurfaceSpikeMode()) {
		// DComp 直连挂载：不再经由 layered adapter/controller（该链路已随
		// layered 路线搁置而移除），spike 自带定位、开窗、交互接线与清理。
			void attachNativePetSurfaceSpike({
				root,
				windowController,
				runtime,
				controlSurface,
			});
	}
	return windowLayoutSync.waitForPendingLayout();
}
