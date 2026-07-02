import { listen } from "@tauri-apps/api/event";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import type { PetRuntimeCommandResult } from "../runtime/pet-runtime-contract";
import {
	isPetPresenceCommandPayload,
	PET_PRESENCE_COMMAND_EVENT,
} from "../shell/pet-presence-command";
import { tauriPetVisibilityReasonController } from "../shell/pet-visibility-reason";
import type { PetWindowController } from "../shell/pet-window";
import {
	resolvePetRendererBackend,
	type PetRendererBackend,
} from "./pet-renderer-backend";
import type { PetRendererPreference } from "../state/pet-preferences";
import {
	createWindowsNativeLayeredRendererAdapter,
	type NativeRendererAdapter,
	type NativeRendererSnapshot,
} from "./windows-native-layered-renderer-adapter";
import type {
	NativeRendererFrameProjectionPlan,
	NativeRendererFrameProjectionResult,
} from "./native-renderer-frame-projection";
export type { PetRendererBackend } from "./pet-renderer-backend";
export type { NativeRendererAdapter } from "./windows-native-layered-renderer-adapter";

export type PetRendererFallbackReason =
	| "disabled"
	| "attach-failed"
	| "projection-failed"
	| "unsupported"
	| "not-visible"
	| "user-show-intent";

export interface PetRendererAttachResult {
	backend: PetRendererBackend;
	supported: boolean;
	visible: boolean;
	ownsHostVisibility: boolean;
	fallbackReason?: PetRendererFallbackReason;
	diagnostics?: {
		width?: number;
		height?: number;
		frameCount?: number;
		currentFrameIndex?: number;
		x?: number;
		y?: number;
	};
}

interface AttachPetNativeRendererControllerOptions {
	root: HTMLElement;
	windowController: PetWindowController;
	adapter?: NativeRendererAdapter | null;
	frameProjection?: NativeRendererFrameProjectionResult | null;
	rendererPreference?: PetRendererPreference;
	setWebViewRenderingActive?: (active: boolean) => void;
}

export interface PetNativeRendererController {
	submitRuntimeCommandResult(result: PetRuntimeCommandResult): Promise<void>;
	isNativeRendererVisible(): boolean;
}

const NATIVE_HOST_VISIBILITY_GUARD_INTERVAL_MS = 250;
const NATIVE_POSITION_SYNC_INTERVAL_MS = 1000;

export function attachPetNativeRendererController({
	root,
	windowController,
	rendererPreference = "webview",
	adapter = createInitialNativeRendererAdapter(rendererPreference),
	frameProjection = null,
	setWebViewRenderingActive,
}: AttachPetNativeRendererControllerOptions): PetNativeRendererController | null {
	if (!adapter) {
		return null;
	}

	let nativeRendererOwnsVisibility = false;
	let userReleasedToWebView = false;
	let visibilityGuardInterval: number | null = null;
	let positionSyncInterval: number | null = null;
	let positionSyncInFlight = false;
	let presenceCommandUnlisten: (() => void) | null = null;

	const clearVisibilityGuard = (): void => {
		if (visibilityGuardInterval === null) {
			return;
		}

		window.clearInterval(visibilityGuardInterval);
		visibilityGuardInterval = null;
	};

	const clearPositionSync = (): void => {
		if (positionSyncInterval === null) {
			return;
		}

		window.clearInterval(positionSyncInterval);
		positionSyncInterval = null;
	};

	const closeNativeRenderer = (): void => {
		void adapter.close();
	};

	const setNativeDesktopRendererPresence = (visible: boolean): void => {
		void tauriPetVisibilityReasonController
			.writeNativeDesktopRendererPresence(visible)
			.catch((error) => {
				recordRendererDiagnostic({
					surface: "main",
					category: "native-pet-renderer-presence",
					severity: "warn",
					message: "failed to sync native pet renderer presence",
					error,
					payload: { backend: adapter.backend, visible },
				});
			});
	};

	const syncNativeRendererPosition = async (reason: string): Promise<void> => {
		if (!nativeRendererOwnsVisibility || !adapter.readSnapshot) {
			return;
		}

		if (positionSyncInFlight) {
			return;
		}

		positionSyncInFlight = true;
		try {
			const snapshot = await adapter.readSnapshot();
			if (!snapshot.supported || !snapshot.visible) {
				return;
			}

			await windowController.saveWindowOuterPosition?.({
				x: snapshot.x,
				y: snapshot.y,
			});
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-renderer-position-sync",
				severity: "info",
				message: "synced native pet renderer position into WebView window state",
				payload: {
					backend: adapter.backend,
					reason,
					x: snapshot.x,
					y: snapshot.y,
				},
			});
		} catch (error) {
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-renderer-position-sync",
				severity: "warn",
				message: "failed to sync native pet renderer position",
				error,
				payload: { backend: adapter.backend, reason },
			});
		} finally {
			positionSyncInFlight = false;
		}
	};

	const startPositionSync = (): void => {
		if (!adapter.readSnapshot || positionSyncInterval !== null) {
			return;
		}

		positionSyncInterval = window.setInterval(() => {
			void syncNativeRendererPosition("interval");
		}, NATIVE_POSITION_SYNC_INTERVAL_MS);
	};

	const setHostRenderingActive = (active: boolean): void => {
		try {
			setWebViewRenderingActive?.(active);
		} catch (error) {
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-renderer-webview-rendering",
				severity: "warn",
				message: "failed to update WebView rendering activity for native pet renderer",
				error,
				payload: { backend: adapter.backend, active },
			});
		}
	};

	const hideHostWindow = (reason: string): void => {
		void windowController.hideWindowTransient?.().catch((error) => {
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-renderer-host-hide",
				severity: "warn",
				message: "failed to hide WebView pet while native pet renderer is active",
				error,
				payload: { reason, backend: adapter.backend },
			});
		});
	};

	const enforceHostHidden = (reason: string): void => {
		if (!nativeRendererOwnsVisibility) {
			return;
		}

		if (!windowController.isWindowVisible) {
			hideHostWindow(reason);
			return;
		}

		void windowController.isWindowVisible()
			.then((visible) => {
				if (visible && nativeRendererOwnsVisibility) {
					hideHostWindow(reason);
				}
			})
			.catch((error) => {
				recordRendererDiagnostic({
					surface: "main",
					category: "native-pet-renderer-host-visibility",
					severity: "warn",
					message: "failed to observe WebView pet visibility while native pet renderer is active",
					error,
					payload: { reason, backend: adapter.backend },
				});
			});
	};

	const releaseNativeRendererForWebView = (): void => {
		userReleasedToWebView = true;
		if (!nativeRendererOwnsVisibility) {
			setHostRenderingActive(true);
			return;
		}

		void syncNativeRendererPosition("user-show-intent")
			.finally(clearPositionSync);
		nativeRendererOwnsVisibility = false;
		setNativeDesktopRendererPresence(false);
		setHostRenderingActive(true);
		clearVisibilityGuard();
		closeNativeRenderer();
	};

	const hideNativeRendererFromSystemPresence = (): void => {
		if (!nativeRendererOwnsVisibility) {
			setNativeDesktopRendererPresence(false);
			return;
		}

		void syncNativeRendererPosition("system-presence-hide")
			.finally(clearPositionSync);
		nativeRendererOwnsVisibility = false;
		setNativeDesktopRendererPresence(false);
		setHostRenderingActive(false);
		clearVisibilityGuard();
		closeNativeRenderer();
	};

	const restoreWebViewFallback = (
		reason: Exclude<PetRendererFallbackReason, "disabled">,
		snapshot?: NativeRendererSnapshot | null,
	): void => {
		void syncNativeRendererPosition(`fallback:${reason}`)
			.finally(clearPositionSync);
		nativeRendererOwnsVisibility = false;
		setNativeDesktopRendererPresence(false);
		setHostRenderingActive(true);
		clearVisibilityGuard();
		closeNativeRenderer();
		void windowController.showWindow?.().catch((error) => {
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-renderer-fallback",
				severity: "warn",
				message: "failed to restore WebView pet after native pet renderer fallback",
				error,
				payload: { reason, backend: adapter.backend },
			});
		});
		recordAttachResult({
			backend: adapter.backend,
			supported: snapshot?.supported ?? false,
			visible: snapshot?.visible ?? false,
			ownsHostVisibility: false,
			fallbackReason: reason,
			diagnostics: createAttachDiagnostics(snapshot),
		});
	};

	void windowController.onVisibilityChanged?.((visible, payload) => {
		if (visible && payload?.reason === "visible") {
			releaseNativeRendererForWebView();
			return;
		}

		if (visible) {
			enforceHostHidden("visibility-changed");
		}
	}).catch((error) => {
		recordRendererDiagnostic({
			surface: "main",
			category: "native-pet-renderer-host-visibility-listener",
			severity: "warn",
			message: "failed to listen for WebView pet visibility while native pet renderer is active",
			error,
			payload: { backend: adapter.backend },
		});
	});

	void listen(PET_PRESENCE_COMMAND_EVENT, (event) => {
		if (!isPetPresenceCommandPayload(event.payload)) {
			return;
		}
		if (
			event.payload.targetPresence === "desktop"
			&& event.payload.command === "hide"
		) {
			hideNativeRendererFromSystemPresence();
		}
	})
		.then((unlisten) => {
			presenceCommandUnlisten = unlisten;
		})
		.catch((error) => {
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-renderer-presence-command-listener",
				severity: "warn",
				message: "failed to listen for native pet renderer presence commands",
				error,
				payload: { backend: adapter.backend },
			});
		});

	if (adapter.ownsHostVisibility) {
		visibilityGuardInterval = window.setInterval(() => {
			enforceHostHidden("visibility-guard");
		}, NATIVE_HOST_VISIBILITY_GUARD_INTERVAL_MS);
	}

	window.addEventListener("beforeunload", () => {
		clearVisibilityGuard();
		presenceCommandUnlisten?.();
		presenceCommandUnlisten = null;
		void syncNativeRendererPosition("beforeunload")
			.finally(clearPositionSync);
		setNativeDesktopRendererPresence(false);
		setHostRenderingActive(true);
		closeNativeRenderer();
	}, { once: true });

	const resolvedFrameProjectionPlans = resolveFrameProjectionPlans({
		adapter,
		frameProjection,
		restoreWebViewFallback,
	});
	if (resolvedFrameProjectionPlans === null) {
		return null;
	}

	void adapter.attach({
		root,
		windowController,
		suppressHostWindow: false,
		frameProjectionPlans: resolvedFrameProjectionPlans,
	})
		.then((snapshot) => {
			if (userReleasedToWebView) {
				restoreWebViewFallback("user-show-intent", snapshot);
				return;
			}

			if (snapshot?.supported && snapshot.visible) {
				if (adapter.ownsHostVisibility) {
					nativeRendererOwnsVisibility = true;
					setNativeDesktopRendererPresence(true);
					setHostRenderingActive(false);
					enforceHostHidden("attached");
					startPositionSync();
				}
				recordAttachResult({
					backend: adapter.backend,
					supported: true,
					visible: true,
					ownsHostVisibility: adapter.ownsHostVisibility,
					diagnostics: createAttachDiagnostics(snapshot),
				});
				return;
			}

			restoreWebViewFallback(
				snapshot?.supported ? "not-visible" : "unsupported",
				snapshot,
			);
		})
		.catch((error) => {
			restoreWebViewFallback("attach-failed");
			recordRendererDiagnostic({
				surface: "main",
				category: "native-pet-renderer",
				severity: "warn",
				message: "failed to attach native pet renderer",
				error,
				payload: { backend: adapter.backend },
			});
		});

	return {
		async submitRuntimeCommandResult(result) {
			if (!nativeRendererOwnsVisibility) {
				return;
			}

			const transitionResult =
				await adapter.submitRuntimeActionTransition?.(result);
			if (!transitionResult) {
				return;
			}

			recordRendererDiagnostic({
				surface: "main",
				category: transitionResult.status === "accepted"
					? "native-pet-renderer-action-transition"
					: "native-pet-renderer-action-transition-ignored",
				severity: transitionResult.status === "accepted" ? "info" : "warn",
				message: transitionResult.status === "accepted"
					? "submitted runtime action transition to native pet renderer"
					: "ignored native pet renderer runtime action transition",
				payload: {
					backend: adapter.backend,
					status: transitionResult.status,
					reason: transitionResult.status === "ignored"
						? transitionResult.reason
						: null,
					actionToken: transitionResult.actionToken ?? null,
					actionGroupId: transitionResult.actionGroupId ?? null,
					cachePlanId: transitionResult.status === "accepted"
						? transitionResult.cachePlanId
						: null,
					playbackKind: transitionResult.status === "accepted"
						? transitionResult.playbackKind
						: null,
				},
			});
		},
		isNativeRendererVisible() {
			return nativeRendererOwnsVisibility;
		},
	};
}

function resolveFrameProjectionPlans({
	adapter,
	frameProjection,
	restoreWebViewFallback,
}: {
	adapter: NativeRendererAdapter;
	frameProjection: NativeRendererFrameProjectionResult | null;
	restoreWebViewFallback: (
		reason: Exclude<PetRendererFallbackReason, "disabled">,
		snapshot?: NativeRendererSnapshot | null,
	) => void;
}): readonly NativeRendererFrameProjectionPlan[] | undefined | null {
	if (!frameProjection) {
		return undefined;
	}

	if (frameProjection.ok) {
		return frameProjection.plans;
	}

	restoreWebViewFallback("projection-failed");
	recordRendererDiagnostic({
		surface: "main",
		category: "native-pet-renderer-projection",
		severity: "warn",
		message: "native pet renderer frame projection failed",
		payload: {
			backend: adapter.backend,
			fallbackReason: frameProjection.fallbackReason,
			mode: frameProjection.diagnostics.mode,
			actionToken: frameProjection.diagnostics.actionToken,
			actionGroupId: frameProjection.diagnostics.actionGroupId,
		},
	});

	return null;
}

function createInitialNativeRendererAdapter(
	rendererPreference: PetRendererPreference,
): NativeRendererAdapter | null {
	const backend = resolvePetRendererBackend({
		rendererPreference,
	});
	if (backend === "webview") {
		return null;
	}

	return createWindowsNativeLayeredRendererAdapter(
		rendererPreference === "windows-native-layered-experimental"
			? { mode: "idle", ownsHostVisibility: true }
			: undefined,
	);
}

function createAttachDiagnostics(
	snapshot: NativeRendererSnapshot | null | undefined,
): PetRendererAttachResult["diagnostics"] | undefined {
	if (!snapshot) {
		return undefined;
	}

	return {
		width: snapshot.width,
		height: snapshot.height,
		frameCount: snapshot.frameCount,
		currentFrameIndex: snapshot.currentFrameIndex,
		x: snapshot.x,
		y: snapshot.y,
	};
}

function recordAttachResult(result: PetRendererAttachResult): void {
	recordRendererDiagnostic({
		surface: "main",
		category: result.fallbackReason
			? "native-pet-renderer-fallback"
			: "native-pet-renderer",
		severity: result.fallbackReason ? "warn" : "info",
		message: result.fallbackReason
			? "native pet renderer fell back to WebView pet"
			: "attached native pet renderer",
		payload: {
			backend: result.backend,
			supported: result.supported,
			visible: result.visible,
			ownsHostVisibility: result.ownsHostVisibility,
			fallbackReason: result.fallbackReason ?? null,
			width: result.diagnostics?.width ?? null,
			height: result.diagnostics?.height ?? null,
			frameCount: result.diagnostics?.frameCount ?? null,
			currentFrameIndex: result.diagnostics?.currentFrameIndex ?? null,
			x: result.diagnostics?.x ?? null,
			y: result.diagnostics?.y ?? null,
		},
	});
}
