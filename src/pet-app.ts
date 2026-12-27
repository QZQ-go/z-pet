import type { PetAppearanceConfig } from "./asset-store/pet-appearance";
import { invoke } from "@tauri-apps/api/core";
import type { PetAssetGeometryResolver } from "./asset-store/pet-asset-geometry";
import type { PetVisualCalibration } from "./asset-store/pet-visual-scaling";
import type { InstalledAssetRegistry } from "./asset-store/pet-asset-registry";
import { garbageCollectAppDataAssetStore, refreshInstalledAssetRegistry, resolveInstalledAssetRegistryRefreshDriver } from "./asset-store/pet-app-data-asset-store";
import { createTauriAppDataAssetStoreDriver } from "./asset-store/pet-tauri-app-data-asset-store";
import { recordRendererDiagnostic } from "./diagnostics/local-diagnostic-producer";
import { attachPetChatActionRuntimeBridge, type PetChatActionRuntimeBridge } from "./pet-app/chat-action-bridge";
import type { PetQuickReplyExpressionLifecycle } from "./pet-app/quick-reply-expression-lifecycle";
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
import { getXiaozClips } from "./pet-app/xiaoz-clips";
import { attachPetWindowListeners } from "./pet-app/window-listeners";
import { createPetWindowLayoutSyncController } from "./pet-app/window-layout-sync";
import { getActiveSuite } from "./state/pet-preferences-service-state";
import { setPetSpeechAvatarSource } from "./pet-app/pet-speech-anchor";
import { createPetAppVisualGeometryController, resolveInstalledAssetGeometryMetadata } from "./pet-app/visual-geometry";
import { startOverlayIdleRendererExperiment } from "./pet-app/overlay-idle-animation-experiment";
import { startOverlayLeaseFreezeFixture } from "./pet-app/overlay-lease-freeze-fixture";
import { resolveMainPetIdleAnimationRenderer } from "./pet-app/idle-renderer-selection";
import { applyPetScaleStyle } from "./pet-app/scale-style";
import { resolvePlatformOs } from "./pet-app/runtime-environment";
import {
	isSingleDisplayPetOverlayMode,
	resolvePetOverlayViewportPoint,
} from "./pet-app/window-mode";
import {
	getPetOverlayWorkArea,
	readPetOverlayPlacement,
	renewPetOverlayInputLease,
	syncPetOverlayWorkArea,
	writePetOverlayPlacement,
	type PetOverlayWorkArea,
} from "./shell/pet-overlay-window";
import {
	type PetLayoutContract,
	type PetWindowLayoutMode,
	resolvePetLayoutContract,
	resolvePetResizeEditorSliderWindowLayout,
	resolvePetWindowLayout,
} from "./pet-app/layout";
import { resolveSubjectFrameAnchorPoint } from "./pet-app/window-layout";
import type { PetHitTester } from "./runtime/pet-hit-test";
import type { PetRuntime } from "./runtime/pet-runtime";
import type { PetSuite } from "./suite/pet-suite-model";
import {
	createPetPerformanceProfile,
	type PetIdleAnimationExperiment,
	type PetPerformancePowerMode,
} from "./runtime/pet-performance-profile";
import type { PetMode } from "./runtime/pet-state";
import type { PetControlSurface } from "./pet-app/control-surface";
import { clampPetScale } from "./state/pet-preferences";
import {
	createPetWindowController,
	type PetWindowController,
} from "./shell/pet-window";
import {
	attachNativePetSurfaceSpike,
	isDcompNativePetSurfaceSpikeMode,
} from "./shell/native-pet-surface-spike";
import { defaultPetChatHandoffController } from "./shell/pet-chat-handoff";
import {
	closePetResizeEditorWindow,
	emitPetResizeEditorInitPayload,
	isPetResizeEditorWindowOpen,
	openPetResizeEditorWindow,
	resolveResizeEditorOverlayMetrics,
} from "./shell/pet-resize-editor-window";
import {
	arePhysicalPointsEqual,
	DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX,
	resolveResizeEditorSafeMainWindowPosition,
} from "./shell/pet-resize-editor-geometry";
import { createPetResizeEditorSession } from "./pet-app/resize-editor-session";
import { createWindowHandoffId } from "./shell/window-handoff-id";
import {
	listenPetResizeEditorEvent as listen,
	PET_RESIZE_EDITOR_APPLY_EVENT,
	PET_RESIZE_EDITOR_CANCEL_EVENT,
	PET_RESIZE_EDITOR_CLOSED_EVENT,
	PET_RESIZE_EDITOR_READY_EVENT,
	type PetResizeEditorApplyPayload,
	type PetResizeEditorCancelPayload,
	type PetResizeEditorInitPayload,
	type PetResizeEditorReadyPayload,
	type PetResizeEditorVisualGeometryPayload,
} from "./resize-editor/events";

interface MountPetAppOptions {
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
	let overlayWorkArea: PetOverlayWorkArea | undefined;
	let overlayAnchor = { x: 0, y: 0 };
	let refreshBubblePlacement: (() => void) | undefined;
	const overlaySessionId = window.__zpetPetOverlaySessionId;
	let overlayPetPosition: {
		getAnchor(): { x: number; y: number };
		setAnchor(anchor: { x: number; y: number }): void;
		saveAnchor(): void;
	} | undefined;
	if (overlayWindow) {
		if (typeof overlaySessionId !== "number" || !Number.isSafeInteger(overlaySessionId)) {
			throw new Error("Pet overlay session was not injected by the host");
		}
		overlayWorkArea = await getPetOverlayWorkArea(overlaySessionId);
		const savedOverlayPlacement = await readPetOverlayPlacement(overlayWorkArea.sessionId);
		const initialOverlayLayout = resolvePetLayoutContract(
			initialEffectivePetScale,
			false,
			"idle",
			undefined,
		);
		const matchesMonitor = savedOverlayPlacement?.monitorName === overlayWorkArea.monitorName
			&& savedOverlayPlacement.monitorPosition.x === overlayWorkArea.monitorPosition.x
			&& savedOverlayPlacement.monitorPosition.y === overlayWorkArea.monitorPosition.y;
		overlayAnchor = matchesMonitor && savedOverlayPlacement
			? savedOverlayPlacement.anchor
			: {
				x: Math.max(0, (overlayWorkArea.size.width - initialOverlayLayout.subjectFrameSize.width) / 2),
				y: Math.max(0, overlayWorkArea.size.height - initialOverlayLayout.subjectFrameSize.height - 36),
			};
		const applyOverlayAnchor = (nextAnchor: { x: number; y: number }): void => {
			const maxX = Math.max(0, Math.min(overlayWorkArea!.size.width, window.innerWidth) - mountedElements.stage.offsetWidth);
			const maxY = Math.max(0, Math.min(overlayWorkArea!.size.height, window.innerHeight) - mountedElements.stage.offsetHeight);
			overlayAnchor = {
				x: Math.max(0, Math.min(maxX, nextAnchor.x)),
				y: Math.max(0, Math.min(maxY, nextAnchor.y)),
			};
			mountedElements.stage.style.setProperty("--pet-overlay-pet-x", `${overlayAnchor.x}px`);
			mountedElements.stage.style.setProperty("--pet-overlay-pet-y", `${overlayAnchor.y}px`);
			refreshBubblePlacement?.();
		};
		applyOverlayAnchor(overlayAnchor);
		window.addEventListener("resize", () => applyOverlayAnchor(overlayAnchor));
		overlayPetPosition = {
			getAnchor: () => ({ ...overlayAnchor }),
			setAnchor: applyOverlayAnchor,
			saveAnchor() {
				if (!overlayWorkArea) return;
				void writePetOverlayPlacement(
					overlayWorkArea.sessionId,
					overlayWorkArea.monitorName,
					overlayWorkArea.monitorPosition,
					overlayAnchor,
				).catch((error) => recordRendererDiagnostic({
					surface: "main",
					category: "pet-overlay-placement-save-failed",
					severity: "warn",
					message: "failed to save pet overlay placement",
					error,
				}));
			},
		};
	}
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

	function createResizeEditorHandoffId(): string {
		return createWindowHandoffId();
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
		if (overlayWindow) return;
		windowController.setWindowPlacementLayout?.(resolvePetLayoutContract(nextScale, false, undefined, visualCalibrationState.value));
		const nextLayout = resolvePetWindowLayout(nextScale, false, undefined, visualCalibrationState.value);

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
				visualCalibrationState.value,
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
					undefined,
				visualCalibrationState.value,
				),
				next: resolveSubjectFrameAnchorPoint(nextScale, false, "bottom-center", undefined, visualCalibrationState.value),
			});
			windowLayoutSync.setLastAppliedWindowLayout(nextLayout);
			return;
		}

		await windowController.syncWindowSizeKeepingBottomCenter(nextLayout);
		windowLayoutSync.setLastAppliedWindowLayout(nextLayout);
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

	async function openIsolatedResizeEditor(): Promise<void> {
		if (!resizeEditorSession.beginOpen()) {
			return;
		}

		try {
			const failOpeningSession = async (): Promise<void> => {
				await resumeDcompAfterResizeEditor();
				resizeEditorSession.finish();
			};
			const [outerPositionPhysicalPx, outerSizeLogicalPx, scaleFactor] =
			await Promise.all([
				windowController.getWindowOuterPosition(),
				windowController.getWindowOuterSize?.() ?? Promise.resolve(null),
				windowController.getScaleFactor(),
			]);

			if (!outerPositionPhysicalPx || !outerSizeLogicalPx) {
				await failOpeningSession();
				return;
			}


		const outerSizePhysicalPx = {
			width: Math.round(outerSizeLogicalPx.width * scaleFactor),
			height: Math.round(outerSizeLogicalPx.height * scaleFactor),
		};
		const handoffId = createResizeEditorHandoffId();
		const idleAsset = activeImageManager.resolveSnapshot("idle");
		const idleMetadataKey = resolveIdleGeometryMetadataKey(idleAsset.src);
		if (calibratedIdleAssetSrc !== idleAsset.src || calibratedIdleMetadataKey !== idleMetadataKey) {
			const refresh = refreshVisualCalibration();
			await Promise.race([
				refresh,
				new Promise<void>((resolve) => window.setTimeout(resolve, 80)),
			]);
		}
		const hasResolvedIdleGeometry = calibratedIdleAssetSrc === idleAsset.src
			&& calibratedIdleMetadataKey === idleMetadataKey;
		const editorVisualScale = hasResolvedIdleGeometry ? petVisualScale : 1;
		const editorCalibration = hasResolvedIdleGeometry ? visualCalibrationState.value : undefined;
		const idleGeometry = hasResolvedIdleGeometry
			? petResizeEditorVisualGeometry
			: { status: "pending" as const };
		const editorSizeLogicalPx = resolvePetResizeEditorSliderWindowLayout(
			Math.max(currentEffectivePetScale, maxPetScale),
			editorCalibration,
		);
		const resizeEditorMaxScale = Math.max(currentEffectivePetScale, maxPetScale);
		const resizeEditorMaxLayout = resolvePetLayoutContract(
			resizeEditorMaxScale,
			false,
			undefined,
			editorCalibration,
		);
		const subjectBottomCenterAnchor = resolveSubjectFrameAnchorPoint(
			currentEffectivePetScale,
			false,
			"bottom-center",
			undefined,
			editorCalibration,
		);
		let overlay = null as Awaited<ReturnType<typeof resolveResizeEditorOverlayMetrics>>;
		let visibleOuterPositionPhysicalPx = outerPositionPhysicalPx;

		for (let iteration = 0; iteration < 4; iteration += 1) {
			const candidateMainWindow = {
				outerPositionPhysicalPx: visibleOuterPositionPhysicalPx,
				outerSizePhysicalPx,
				outerSizeLogicalPx,
				scaleFactor,
			};
			overlay = await resolveResizeEditorOverlayMetrics(
				candidateMainWindow,
				"work-area",
				editorSizeLogicalPx,
			);

			if (!overlay) {
				await failOpeningSession();
				return;
			}

			const nextSafeOuterPositionPhysicalPx =
				resolveResizeEditorSafeMainWindowPosition({
					mainWindowPositionPhysicalPx: visibleOuterPositionPhysicalPx,
					overlay,
					subjectAnchorLogicalPx: subjectBottomCenterAnchor,
					subjectSizeLogicalPx: resizeEditorMaxLayout.subjectFrameSize,
				});

			if (
				arePhysicalPointsEqual(
					nextSafeOuterPositionPhysicalPx,
					visibleOuterPositionPhysicalPx,
				)
			) {
				break;
			}

			visibleOuterPositionPhysicalPx = nextSafeOuterPositionPhysicalPx;
		}

		if (!overlay) {
			return;
		}

		const shouldRestoreOriginalPosition =
			!arePhysicalPointsEqual(
				visibleOuterPositionPhysicalPx,
				outerPositionPhysicalPx,
			);
		const visibleMainWindow = {
			outerPositionPhysicalPx: visibleOuterPositionPhysicalPx,
			outerSizePhysicalPx,
			outerSizeLogicalPx,
			scaleFactor,
		};
		if (shouldRestoreOriginalPosition) {
			await windowController.setWindowOuterPosition?.(visibleOuterPositionPhysicalPx);
		}
		recordRendererDiagnostic({
			surface: "main",
			category: "resize-editor-handoff-geometry",
			severity: "info",
			message: "resolved isolated resize editor handoff geometry",
			payload: {
				petScale: currentEffectivePetScale,
				maxPetScale,
				originalWindowX: outerPositionPhysicalPx.x,
				originalWindowY: outerPositionPhysicalPx.y,
				visibleWindowX: visibleOuterPositionPhysicalPx.x,
				visibleWindowY: visibleOuterPositionPhysicalPx.y,
				windowWidth: outerSizeLogicalPx.width,
				windowHeight: outerSizeLogicalPx.height,
				overlayX: overlay.originPhysicalPx.x,
				overlayY: overlay.originPhysicalPx.y,
				overlayWidth: overlay.sizeLogicalPx.width,
				overlayHeight: overlay.sizeLogicalPx.height,
				overlayScaleFactor: overlay.scaleFactor,
				visibleViewportInsetX:
					DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX.x,
				visibleViewportInsetY:
					DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX.y,
				didMove: shouldRestoreOriginalPosition,
			},
		});

		const initPayload: PetResizeEditorInitPayload = {
			handoffId,
			petScale: currentEffectivePetScale,
			visualScale: editorVisualScale,
			visualCalibration: editorCalibration,
			maxPetScale,
			visualSnapshot: {
				mode: "idle",
				frontAssetSrc: idleAsset.src,
				backAssetSrc: idleAsset.src,
			},
			mainWindow: {
				...visibleMainWindow,
			},
			overlay,
			visualGeometry: idleGeometry,
		};
		let restored = false;
		const restoreMainWindow = async (): Promise<void> => {
			if (restored) {
				return;
			}

			restored = true;
			await windowController.showWindowTransient?.();
		};
		const restoreOriginalPosition = async (): Promise<void> => {
			if (!shouldRestoreOriginalPosition) {
				return;
			}

			await windowController.setWindowOuterPosition?.(outerPositionPhysicalPx);
		};
			const unlisteners: Array<() => void> = [];
			let editorPresenceWatchdog: number | null = null;
			const stopEditorPresenceWatchdog = (): void => {
				if (editorPresenceWatchdog === null) {
					return;
				}
				window.clearInterval(editorPresenceWatchdog);
				editorPresenceWatchdog = null;
			};
			const cleanup = (): void => {
				stopEditorPresenceWatchdog();
				while (unlisteners.length > 0) {
					unlisteners.pop()?.();
				}
			};
			const finishTerminalSession = async (): Promise<void> => {
				await resumeDcompAfterResizeEditor();
				resizeEditorSession.finish();
			};

			await suspendDcompForResizeEditor();


		unlisteners.push(
			await listen<PetResizeEditorApplyPayload>(
				PET_RESIZE_EDITOR_APPLY_EVENT,
				(event) => {
						if (event.payload.handoffId !== handoffId) {
							return;
						}
						if (!resizeEditorSession.beginTerminal("apply")) {
							return;
						}

						cleanup();

					const previousScale = currentEffectivePetScale;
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
							void persistPetHostPreferenceCommit(
								() => preferencesOperations.setConfiguredPetScale(nextScale),
								'resize-scale',
							);
						})
							.finally(async () => {
								await restoreMainWindow();
								await finishTerminalSession();
							});

				},
			),
		);
			const handleCancel = (payloadHandoffId?: string): void => {
				if (payloadHandoffId !== handoffId) {
					return;
				}
				if (!resizeEditorSession.beginTerminal("cancel")) {
					return;
				}

				cleanup();
				void restoreOriginalPosition().finally(async () => {
					await restoreMainWindow();
					await finishTerminalSession();
				});
			};

		unlisteners.push(
			await listen<PetResizeEditorCancelPayload>(
				PET_RESIZE_EDITOR_CANCEL_EVENT,
				(event) => {
					handleCancel(event.payload.handoffId);
				},
			),
		);
		unlisteners.push(
			await listen<PetResizeEditorCancelPayload>(
				PET_RESIZE_EDITOR_CLOSED_EVENT,
				(event) => {
					handleCancel(event.payload.handoffId);
				},
			),
		);

		const readyListener = await listenForResizeEditorPreviewReady(handoffId, () => {
			void emitPetResizeEditorInitPayload(initPayload);
		});
		const openedOverlay = await openPetResizeEditorWindow({
			mainWindow: visibleMainWindow,
			initPayload,
			editorSizeLogicalPx,
		});

			if (!openedOverlay) {
				cleanup();
				readyListener.unlisten();
				await restoreOriginalPosition();
				await failOpeningSession();
				return;
			}

			if (await readyListener.previewReady) {
				resizeEditorSession.markEditing();
				editorPresenceWatchdog = window.setInterval(() => {
					void isPetResizeEditorWindowOpen().then((isOpen) => {
						if (!isOpen) {
							handleCancel(handoffId);
						}
					});
				}, 250);
				await windowController.hideWindowTransient?.();
				return;
			}

			cleanup();
			void closePetResizeEditorWindow();
			await restoreOriginalPosition();
			void restoreMainWindow();
			await failOpeningSession();
		} catch (error) {
			await resumeDcompAfterResizeEditor();
			resizeEditorSession.finish();
			throw error;
		}
	}


	let runtime: PetRuntime;
	let controlSurface: PetControlSurface;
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
		getActivityClips: isDcompNativePetSurfaceSpikeMode() || idleExperiment || typeof createImageBitmap !== "function"
			? undefined
			: () => {
				if (!renderedPreferences.freeActivityClipsEnabled) return;
				return getXiaozClips(
					getActiveSuite(renderedPreferences),
					activeImageManager.resolveSnapshot("idle").src,
					preferencesSnapshotController.getActiveRuntimeProjection(),
				);
			},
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
	startMainInstallExecutor({
		preferencesService,
		preferencesOperations,
		installedAssetRegistry,
	});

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

	controlSurface = createMountedPetControlSurface({
		configureReplyBubbleLayout: onReplyBubblePlacementReady && ((host) => {
			const placement = createReplyBubblePlacement(root, windowController, {
				...host,
				blocked: () => host.blocked() || resizeEditorSession.isActive(),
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
		openResizeEditor: openIsolatedResizeEditor,
		dispatchRuntimeCommand(command) {
			void dispatchRuntimeCommand(command);
		},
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
	window.addEventListener("beforeunload", () => idleDiagnosticObserver?.disconnect(), { once: true });
	void idleVisualScalePromise.then(async (result) => {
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
	let hostWindowVisible = true;
	if (overlayWindow && overlayWorkArea) {
		const overlayVisible = () => hostWindowVisible && document.visibilityState !== "hidden";
		const renewalIntervalMs = 500;
		let requestedInteractive = false;
		let lastCursorSampleAt = -Infinity;
		let cursorPollRunning = false;
		let crossDisplaySyncAt = 0;
		let geometryRefreshRunning = false;
		let overlayGeometryQueue = Promise.resolve();
		const leaseRenewalAllowed = startOverlayLeaseFreezeFixture(() => {
			recordRendererDiagnostic({
				surface: "main",
				category: "pet-overlay-lease-frozen",
				severity: "warn",
				message: "pet overlay lease renewal frozen by the dev lease-freeze fixture",
				payload: { freezeAfterMs: Number(import.meta.env.VITE_ZPET_OVERLAY_LEASE_FREEZE_MS) },
			});
		});
		windowController.setInteractive = async (interactive) => {
			requestedInteractive = interactive;
			if (!overlayWorkArea || !leaseRenewalAllowed()) return;
			await renewPetOverlayInputLease(overlayWorkArea.sessionId, interactive);
		};
		const renewLease = (): void => {
			// A running timer alone is not proof that hit testing is still responsive.
			if (!requestedInteractive || !leaseRenewalAllowed() || !overlayVisible() || !overlayWorkArea) return;
			if (performance.now() - lastCursorSampleAt > renewalIntervalMs) return;
			void renewPetOverlayInputLease(overlayWorkArea.sessionId, true).catch((error) => {
				recordRendererDiagnostic({
					surface: "main",
					category: "pet-overlay-input-lease-failed",
					severity: "warn",
					message: "pet overlay input lease renewal failed",
					error,
				});
			});
		};
		const refreshOverlayWorkArea = (
			followCursor: boolean,
			cursor?: Awaited<ReturnType<PetWindowController["getCursorPosition"]>>,
		): Promise<{ point: { x: number; y: number } | null; changedDisplay: boolean }> => {
			const operation = overlayGeometryQueue.then(async () => {
				if (!overlayWorkArea) return { point: null, changedDisplay: false };
				const previousWorkArea = overlayWorkArea;
				const previousAnchor = overlayPetPosition?.getAnchor() ?? overlayAnchor;
				const nextWorkArea = await syncPetOverlayWorkArea(previousWorkArea.sessionId, followCursor);
				overlayWorkArea = nextWorkArea;
				const changedDisplay = nextWorkArea.monitorPosition.x !== previousWorkArea.monitorPosition.x
					|| nextWorkArea.monitorPosition.y !== previousWorkArea.monitorPosition.y;
				const geometryChanged = changedDisplay
					|| nextWorkArea.origin.x !== previousWorkArea.origin.x
					|| nextWorkArea.origin.y !== previousWorkArea.origin.y
					|| nextWorkArea.size.width !== previousWorkArea.size.width
					|| nextWorkArea.size.height !== previousWorkArea.size.height
					|| nextWorkArea.scaleFactor !== previousWorkArea.scaleFactor;
				let resolvedCursor = cursor;
				if (geometryChanged
					&& (controlSurface.hasActivePointerGesture() || (followCursor && changedDisplay))) {
					resolvedCursor = await windowController.getCursorPosition();
				}
				if (geometryChanged) {
					let dragRebased = false;
					if (controlSurface.hasActivePointerGesture() && resolvedCursor) {
						const pointer = resolvePetOverlayViewportPoint(resolvedCursor, nextWorkArea);
						if (pointer) dragRebased = controlSurface.rebaseOverlayDrag(pointer);
					}
					if (!dragRebased) {
						const screenAnchor = {
							x: previousWorkArea.origin.x + previousAnchor.x,
							y: previousWorkArea.origin.y + previousAnchor.y,
						};
						overlayPetPosition?.setAnchor({
							x: screenAnchor.x - nextWorkArea.origin.x,
							y: screenAnchor.y - nextWorkArea.origin.y,
						});
					}
				}
				return {
					point: resolvedCursor ? resolvePetOverlayViewportPoint(resolvedCursor, nextWorkArea) : null,
					changedDisplay,
				};
			});
			overlayGeometryQueue = operation.then(() => undefined, () => undefined);
			return operation;
		};
		const pollCursor = async (): Promise<void> => {
			if (cursorPollRunning || !overlayVisible() || !overlayWorkArea) return;
			cursorPollRunning = true;
			try {
				const cursor = await windowController.getCursorPosition();
				let point = resolvePetOverlayViewportPoint(cursor, overlayWorkArea);
				if (!point) {
					if (requestedInteractive) await dispatchRuntimeCommand({ type: "set-interactive", interactive: false });
					return;
				}
				const cursorOutsideOverlay = point.x < 0 || point.y < 0
					|| point.x >= window.innerWidth || point.y >= window.innerHeight;
				if (cursorOutsideOverlay && controlSurface.hasActivePointerGesture()
					&& Date.now() - crossDisplaySyncAt >= 100) {
					crossDisplaySyncAt = Date.now();
					const refreshed = await refreshOverlayWorkArea(true, cursor);
					point = refreshed.point;
				}
				if (point && overlayVisible()) {
					await runtime.syncInteractivityFromCursor(point);
					lastCursorSampleAt = performance.now();
				}
			} catch {
				// No valid cursor sample. Let the host expire the previous lease.
				lastCursorSampleAt = -Infinity;
			} finally {
				cursorPollRunning = false;
			}
		};
		const leaseTimer = window.setInterval(renewLease, renewalIntervalMs);
		const geometryTimer = window.setInterval(() => {
			if (geometryRefreshRunning || !overlayVisible()) return;
			geometryRefreshRunning = true;
			void refreshOverlayWorkArea(false)
				.catch((error) => recordRendererDiagnostic({
					surface: "main",
					category: "pet-overlay-geometry-refresh-failed",
					severity: "warn",
					message: "failed to refresh pet overlay work-area geometry",
					error,
				}))
				.finally(() => { geometryRefreshRunning = false; });
		}, 1_000);
		const cursorTimer = window.setInterval(() => { void pollCursor(); }, 25);
		const stopIdleRendererExperiment = startOverlayIdleRendererExperiment(
			(renderer) => runtime.setIdleAnimationRendererForExperiment(renderer),
			root,
			interactiveOverlays,
		);
		const handleVisibilityChange = (): void => {
			if (document.visibilityState === "hidden" && overlayWorkArea) {
				lastCursorSampleAt = -Infinity;
				controlSurface.cancelOverlayGesture();
				return;
			}
			void pollCursor();
		};
		document.addEventListener("visibilitychange", handleVisibilityChange);
		window.addEventListener("beforeunload", () => {
			window.clearInterval(leaseTimer);
			window.clearInterval(geometryTimer);
			window.clearInterval(cursorTimer);
			stopIdleRendererExperiment();
			document.removeEventListener("visibilitychange", handleVisibilityChange);
			if (overlayWorkArea) void renewPetOverlayInputLease(overlayWorkArea.sessionId, false);
		}, { once: true });
	}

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
			hostWindowVisible = visible;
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
