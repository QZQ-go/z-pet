import {
	shouldEnableNativePetSurfaceSpike,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
} from "../shell/native-pet-surface-spike";
import type { PetPerformancePowerMode } from "../runtime/pet-performance-profile";
import type { PetRendererPreference } from "../state/pet-preferences";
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
	rendererPreference?: PetRendererPreference;
}

export interface ShouldSuppressInitialWindowRevealConfig
	extends ResolvePetRendererBackendConfig {
	ownsHostVisibilityForNativeLayered?: boolean;
}

export function resolvePetRendererBackendFromConfig({
	dev,
	isWindowsTauri,
	nativeLayeredRequested = false,
	performancePowerMode: _performancePowerMode,
	rendererPreference = "webview",
}: ResolvePetRendererBackendConfig): PetRendererBackend {
	if (!isWindowsTauri) {
		return "webview";
	}

	if (rendererPreference === "windows-native-layered-experimental") {
		return "windows-native-layered";
	}

	return dev && nativeLayeredRequested ? "windows-native-layered" : "webview";
}

export function resolvePetRendererBackend({
	rendererPreference,
}: {
	rendererPreference?: PetRendererPreference;
} = {}): PetRendererBackend {
	return resolvePetRendererBackendFromConfig({
		dev: import.meta.env.DEV,
		isWindowsTauri: isWindowsTauriRuntime(),
		nativeLayeredRequested: shouldEnableNativePetSurfaceSpike(),
		rendererPreference,
	});
}

export function shouldSuppressInitialWindowRevealForPetRenderer({
	rendererPreference,
}: {
	rendererPreference?: PetRendererPreference;
} = {}): boolean {
	return shouldSuppressInitialWindowRevealForPetRendererFromConfig({
		dev: import.meta.env.DEV,
		isWindowsTauri: isWindowsTauriRuntime(),
		nativeLayeredRequested: shouldEnableNativePetSurfaceSpike(),
		rendererPreference,
		ownsHostVisibilityForNativeLayered:
			shouldOwnHostVisibilityForNativePetSurfaceSpike(),
	});
}

export function shouldSuppressInitialWindowRevealForPetRendererFromConfig({
	ownsHostVisibilityForNativeLayered = false,
	rendererPreference = "webview",
	...config
}: ShouldSuppressInitialWindowRevealConfig): boolean {
	const backend = resolvePetRendererBackendFromConfig({
		...config,
		rendererPreference,
	});
	if (backend === "webview") {
		return false;
	}

	return rendererPreference === "windows-native-layered-experimental" ||
		ownsHostVisibilityForNativeLayered;
}
