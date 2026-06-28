import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
	attachNativePetSurfaceSpike,
	closeNativePetDcompSurfaceSpike,
	closeNativePetSurfaceSpike,
	shouldEnableNativePetSurfaceSpike,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
	type NativePetSurfaceSpikeSnapshot,
} from "../shell/native-pet-surface-spike";
import type { PetWindowController } from "../shell/pet-window";

export type PetRendererBackend =
	| "webview"
	| "windows-native-layered"
	| "auto-low-power-experimental";

export type PetRendererFallbackReason =
	| "disabled"
	| "attach-failed"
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
}

export interface NativeRendererAdapter {
	backend: PetRendererBackend;
	ownsHostVisibility: boolean;
	attach(options: {
		root: HTMLElement;
		windowController: PetWindowController;
		suppressHostWindow: boolean;
	}): Promise<NativePetSurfaceSpikeSnapshot | null>;
	close(): Promise<void>;
}

const NATIVE_HOST_VISIBILITY_GUARD_INTERVAL_MS = 250;

export function resolvePetRendererBackend(): PetRendererBackend {
	return shouldEnableNativePetSurfaceSpike()
		? "windows-native-layered"
		: "webview";
}

export function shouldSuppressInitialWindowRevealForPetRenderer(): boolean {
	return resolvePetRendererBackend() !== "webview" &&
		shouldOwnHostVisibilityForNativePetSurfaceSpike();
}

export function attachPetNativeRendererController({
	root,
	windowController,
	adapter = createInitialNativeRendererAdapter(),
}: AttachPetNativeRendererControllerOptions): void {
	if (!adapter) {
		return;
	}

	let nativeRendererOwnsVisibility = false;
	let userReleasedToWebView = false;
	let visibilityGuardInterval: number | null = null;

	const clearVisibilityGuard = (): void => {
		if (visibilityGuardInterval === null) {
			return;
		}

		window.clearInterval(visibilityGuardInterval);
		visibilityGuardInterval = null;
	};

	const closeNativeRenderer = (): void => {
		void adapter.close();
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
			return;
		}

		nativeRendererOwnsVisibility = false;
		clearVisibilityGuard();
		closeNativeRenderer();
	};

	const restoreWebViewFallback = (
		reason: Exclude<PetRendererFallbackReason, "disabled">,
		snapshot?: NativePetSurfaceSpikeSnapshot | null,
	): void => {
		nativeRendererOwnsVisibility = false;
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

	if (adapter.ownsHostVisibility) {
		visibilityGuardInterval = window.setInterval(() => {
			enforceHostHidden("visibility-guard");
		}, NATIVE_HOST_VISIBILITY_GUARD_INTERVAL_MS);
	}

	window.addEventListener("beforeunload", () => {
		clearVisibilityGuard();
		closeNativeRenderer();
	}, { once: true });

	void adapter.attach({
		root,
		windowController,
		suppressHostWindow: false,
	})
		.then((snapshot) => {
			if (userReleasedToWebView) {
				restoreWebViewFallback("user-show-intent", snapshot);
				return;
			}

			if (snapshot?.supported && snapshot.visible) {
				if (adapter.ownsHostVisibility) {
					nativeRendererOwnsVisibility = true;
					enforceHostHidden("attached");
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
}

function createInitialNativeRendererAdapter(): NativeRendererAdapter | null {
	const backend = resolvePetRendererBackend();
	if (backend === "webview") {
		return null;
	}

	return {
		backend,
		ownsHostVisibility: shouldOwnHostVisibilityForNativePetSurfaceSpike(),
		attach: attachNativePetSurfaceSpike,
		async close() {
			await Promise.allSettled([
				closeNativePetSurfaceSpike(),
				closeNativePetDcompSurfaceSpike(),
			]);
		},
	};
}

function createAttachDiagnostics(
	snapshot: NativePetSurfaceSpikeSnapshot | null | undefined,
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
