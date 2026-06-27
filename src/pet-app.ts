import type { PetAppearanceConfig } from "./asset-store/pet-appearance";
import type { ComputedPetAssetGeometryEvent } from "./asset-store/pet-asset-geometry";
import type { InstalledAssetRegistry } from "./asset-store/pet-asset-registry";
import { recordRendererDiagnostic } from "./diagnostics/local-diagnostic-producer";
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
import { resolvePlatformOs } from "./pet-app/runtime-environment";
import {
	type PetWindowLayoutMode,
	resolvePetLayoutContract,
	resolvePetResizeEditorSliderWindowLayout,
	resolvePetWindowLayout,
} from "./pet-app/layout";
import { resolveSubjectFrameAnchorPoint } from "./pet-app/window-layout";
import type { PetHitTester } from "./runtime/pet-hit-test";
import type { PetRuntime } from "./runtime/pet-runtime";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "./runtime/pet-runtime-contract";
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
import { defaultPetChatHandoffController } from "./shell/pet-chat-handoff";
import {
	closePetResizeEditorWindow,
	emitPetResizeEditorInitPayload,
	openPetResizeEditorWindow,
	resolveResizeEditorOverlayMetrics,
} from "./shell/pet-resize-editor-window";
import {
	arePhysicalPointsEqual,
	DEFAULT_RESIZE_EDITOR_VISIBLE_VIEWPORT_INSET_LOGICAL_PX,
	resolveResizeEditorSafeMainWindowPosition,
} from "./shell/pet-resize-editor-geometry";
import {
	attachNativePetSurfaceSpike,
	closeNativePetDcompSurfaceSpike,
	closeNativePetSurfaceSpike,
	shouldEnableNativePetSurfaceSpike,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
} from "./shell/native-pet-surface-spike";
import { listen } from "@tauri-apps/api/event";
import {
	PET_RESIZE_EDITOR_APPLY_EVENT,
	PET_RESIZE_EDITOR_CANCEL_EVENT,
	PET_RESIZE_EDITOR_CLOSED_EVENT,
	PET_RESIZE_EDITOR_READY_EVENT,
	type PetResizeEditorApplyPayload,
	type PetResizeEditorCancelPayload,
	type PetResizeEditorInitPayload,
	type PetResizeEditorReadyPayload,
} from "./resize-editor/events";

interface MountPetAppOptions {
	appearance: PetAppearanceConfig;
	hitTester?: PetHitTester;
	windowController?: PetWindowController;
	storage?: Storage;
	installedAssetRegistry?: InstalledAssetRegistry;
	performancePowerModeOverride?: PetPerformancePowerMode;
	persistComputedAssetGeometry?: (event: {
		assetId: string;
		alphaThreshold: number;
		geometry: ComputedPetAssetGeometryEvent["geometry"];
	}) => Promise<void> | void;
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

export function mountPetApp(
	root: HTMLElement,
	{
		appearance,
		hitTester,
		installedAssetRegistry,
		performancePowerModeOverride: providedPerformancePowerModeOverride,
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
		schedulerConfig: initialPreferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG,
		performancePowerMode: initialPreferences.performancePowerMode,
		appearance: initialAppearance,
		appearanceSources: initialAppearanceSources,
	});

	const mountedElements = collectMountedPetAppElements(root);
	mountedElements.stage.dataset.os = performanceProfile.platform;
	mountedElements.stage.dataset.petPerformancePowerMode =
		performanceProfile.powerMode;
	mountedElements.stage.dataset.petVisualEffects =
		performanceProfile.visualEffects.mode;
	const nativePetSurfaceSpikeEnabled = shouldEnableNativePetSurfaceSpike();
	const nativePetSurfaceShouldOwnHostVisibility =
		shouldOwnHostVisibilityForNativePetSurfaceSpike();
	const windowLayoutSync = createPetWindowLayoutSyncController({
		windowController,
		initialWindowPosition: savedWindowPosition,
		suppressInitialWindowReveal: nativePetSurfaceShouldOwnHostVisibility,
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
			layoutMode?: PetWindowLayoutMode;
		} = {},
	): void {
		currentEffectivePetScale = scale;
		applyPetScaleStyle({
			root,
			stage: mountedElements.stage,
			scale,
			resizeLayoutActive: options.resizeLayoutActive ?? false,
			layoutMode: options.layoutMode,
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

	async function openIsolatedResizeEditor(): Promise<void> {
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
		const handoffId = createResizeEditorHandoffId();
		const idleAsset = activeImageManager.resolveSnapshot("idle");
		const workingAsset = activeImageManager.resolveSnapshot("working");
		const editorSizeLogicalPx = resolvePetResizeEditorSliderWindowLayout(
			Math.max(currentEffectivePetScale, maxPetScale),
		);
		const resizeEditorMaxScale = Math.max(currentEffectivePetScale, maxPetScale);
		const resizeEditorMaxLayout = resolvePetLayoutContract(
			resizeEditorMaxScale,
			false,
		);
		const subjectBottomCenterAnchor = resolveSubjectFrameAnchorPoint(
			currentEffectivePetScale,
			false,
			"bottom-center",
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
			preferencesService.setPetWindowPosition(visibleOuterPositionPhysicalPx);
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
			maxPetScale,
			visualSnapshot: {
				mode: "idle",
				frontAssetSrc: idleAsset.src,
				backAssetSrc: workingAsset.src,
			},
			mainWindow: {
				...visibleMainWindow,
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
		const restoreOriginalPosition = async (): Promise<void> => {
			if (!shouldRestoreOriginalPosition) {
				return;
			}

			await windowController.setWindowOuterPosition?.(outerPositionPhysicalPx);
			preferencesService.setPetWindowPosition(outerPositionPhysicalPx);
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
							preferencesService.setConfiguredPetScale(nextScale);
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
			void restoreOriginalPosition().finally(restoreMainWindow);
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
			return;
		}

		if (await readyListener.previewReady) {
			await windowController.hideWindowTransient?.();
			return;
		}

		cleanup();
		void closePetResizeEditorWindow();
		await restoreOriginalPosition();
		void restoreMainWindow();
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
		performanceProfile,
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
		openResizeEditor: openIsolatedResizeEditor,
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

	if (nativePetSurfaceSpikeEnabled) {
		let nativePetSurfaceOwnsVisibility = false;
		let visibilityGuardInterval: number | null = null;

		const hideNativeSurfaceHostWindow = (reason: string): void => {
			void windowController.hideWindowTransient?.().catch((error) => {
				recordRendererDiagnostic({
					surface: "main",
					category: "native-pet-surface-spike-host-hide",
					severity: "warn",
					message: "failed to hide WebView pet while native pet surface is active",
					error,
					payload: { reason },
				});
			});
		};

		const enforceNativeSurfaceHostHidden = (reason: string): void => {
			if (!nativePetSurfaceOwnsVisibility) {
				return;
			}

			if (!windowController.isWindowVisible) {
				hideNativeSurfaceHostWindow(reason);
				return;
			}

			void windowController.isWindowVisible()
				.then((visible) => {
					if (visible && nativePetSurfaceOwnsVisibility) {
						hideNativeSurfaceHostWindow(reason);
					}
				})
				.catch((error) => {
					recordRendererDiagnostic({
						surface: "main",
						category: "native-pet-surface-spike-host-visibility",
						severity: "warn",
						message: "failed to observe WebView pet visibility while native pet surface is active",
						error,
						payload: { reason },
					});
				});
		};

		const releaseNativeSurfaceForWebView = (): void => {
			if (!nativePetSurfaceOwnsVisibility) {
				return;
			}
			nativePetSurfaceOwnsVisibility = false;
			if (visibilityGuardInterval !== null) {
				window.clearInterval(visibilityGuardInterval);
				visibilityGuardInterval = null;
			}
			void Promise.allSettled([
				closeNativePetSurfaceSpike(),
				closeNativePetDcompSurfaceSpike(),
			]);
		};

		void windowController.onVisibilityChanged?.((visible, payload) => {
			if (visible && payload?.reason === "visible") {
				releaseNativeSurfaceForWebView();
				return;
			}
			if (visible) {
				enforceNativeSurfaceHostHidden("visibility-changed");
			}
		}).catch((error) => {
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-surface-spike-host-visibility-listener",
				severity: "warn",
				message: "failed to listen for WebView pet visibility while native pet surface is active",
				error,
			});
		});

		visibilityGuardInterval = window.setInterval(() => {
			enforceNativeSurfaceHostHidden("visibility-guard");
		}, 250);
		window.addEventListener("beforeunload", () => {
			if (visibilityGuardInterval !== null) {
				window.clearInterval(visibilityGuardInterval);
			}
		}, { once: true });

		const restoreNativeSurfaceFallbackWindow = (): void => {
			nativePetSurfaceOwnsVisibility = false;
			void windowController.showWindow?.().catch((error) => {
				recordRendererDiagnostic({
					surface: "main",
					category: "native-pet-surface-spike-fallback",
					severity: "warn",
					message: "failed to restore WebView pet after native pet surface fallback",
					error,
				});
			});
		};

		void attachNativePetSurfaceSpike({
			root,
			windowController,
			suppressHostWindow: nativePetSurfaceShouldOwnHostVisibility,
		})
			.then((snapshot) => {
				if (snapshot?.supported && snapshot.visible) {
					if (nativePetSurfaceShouldOwnHostVisibility) {
						nativePetSurfaceOwnsVisibility = true;
						enforceNativeSurfaceHostHidden("attached");
					}
					recordRendererDiagnostic({
						surface: "main",
						category: "native-pet-surface-spike",
						severity: "info",
						message: "attached native pet surface spike",
						payload: {
							width: snapshot.width,
							height: snapshot.height,
							frameCount: snapshot.frameCount,
							currentFrameIndex: snapshot.currentFrameIndex,
							x: snapshot.x,
							y: snapshot.y,
						},
					});
					return;
				}

				restoreNativeSurfaceFallbackWindow();
				recordRendererDiagnostic({
					surface: "main",
					category: "native-pet-surface-spike-fallback",
					severity: "warn",
					message: "native pet surface spike was not visible; restored WebView pet",
					payload: {
						supported: snapshot?.supported ?? false,
						visible: snapshot?.visible ?? false,
						width: snapshot?.width ?? null,
						height: snapshot?.height ?? null,
						frameCount: snapshot?.frameCount ?? null,
					},
				});
			})
			.catch((error) => {
				restoreNativeSurfaceFallbackWindow();
				recordRendererDiagnostic({
					surface: "main",
					category: "native-pet-surface-spike",
					severity: "warn",
					message: "failed to attach native pet surface spike; restored WebView pet",
					error,
				});
			});
	}
}
