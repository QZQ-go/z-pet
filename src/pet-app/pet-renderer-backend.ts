import {
	shouldEnableNativePetSurfaceSpike,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
} from "../shell/native-pet-surface-spike";
import type { PetPerformancePowerMode } from "../runtime/pet-performance-profile";
import { isWindowsTauriRuntime } from "./runtime-environment";

export type PetRendererBackend =
	| "webview"
	| "windows-native-layered"
	| "auto-low-power-experimental";

export interface ResolvePetRendererBackendConfig {
	dev: boolean;
	isWindowsTauri: boolean;
	nativeLayeredRequested?: boolean;
	performancePowerMode?: PetPerformancePowerMode;
}

export function resolvePetRendererBackendFromConfig({
	dev,
	isWindowsTauri,
	nativeLayeredRequested = false,
	performancePowerMode: _performancePowerMode,
}: ResolvePetRendererBackendConfig): PetRendererBackend {
	if (!dev || !isWindowsTauri) {
		return "webview";
	}

	return nativeLayeredRequested ? "windows-native-layered" : "webview";
}

export function resolvePetRendererBackend(): PetRendererBackend {
	return resolvePetRendererBackendFromConfig({
		dev: import.meta.env.DEV,
		isWindowsTauri: isWindowsTauriRuntime(),
		nativeLayeredRequested: shouldEnableNativePetSurfaceSpike(),
	});
}

export function shouldSuppressInitialWindowRevealForPetRenderer(): boolean {
	return resolvePetRendererBackend() !== "webview" &&
		shouldOwnHostVisibilityForNativePetSurfaceSpike();
}
