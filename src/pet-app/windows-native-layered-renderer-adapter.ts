import {
	attachNativePetSurfaceSpike,
	closeNativePetDcompSurfaceSpike,
	closeNativePetSurfaceSpike,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
	type NativePetSurfaceSpikeSnapshot,
} from "../shell/native-pet-surface-spike";
import type { PetWindowController } from "../shell/pet-window";
import type { PetRendererBackend } from "./pet-renderer-backend";

export type NativeRendererSnapshot = NativePetSurfaceSpikeSnapshot;

export interface NativeRendererAdapter {
	backend: PetRendererBackend;
	ownsHostVisibility: boolean;
	attach(options: {
		root: HTMLElement;
		windowController: PetWindowController;
		suppressHostWindow: boolean;
	}): Promise<NativeRendererSnapshot | null>;
	close(): Promise<void>;
}

export function createWindowsNativeLayeredRendererAdapter(): NativeRendererAdapter {
	return {
		backend: "windows-native-layered",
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
