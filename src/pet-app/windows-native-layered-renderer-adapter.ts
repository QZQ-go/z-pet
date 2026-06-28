import {
	attachNativePetSurfaceSpike,
	closeNativePetDcompSurfaceSpike,
	closeNativePetSurfaceSpike,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
	type NativePetSurfaceSpikeSnapshot,
} from "../shell/native-pet-surface-spike";
import type { PetWindowController } from "../shell/pet-window";
import type { NativeRendererFrameProjectionPlan } from "./native-renderer-frame-projection";
import type { PetRendererBackend } from "./pet-renderer-backend";

export type NativeRendererSnapshot = NativePetSurfaceSpikeSnapshot;

export interface NativeRendererAdapter {
	backend: PetRendererBackend;
	ownsHostVisibility: boolean;
	attach(options: {
		root: HTMLElement;
		windowController: PetWindowController;
		suppressHostWindow: boolean;
		frameProjectionPlans?: readonly NativeRendererFrameProjectionPlan[];
	}): Promise<NativeRendererSnapshot | null>;
	close(): Promise<void>;
}

export function createWindowsNativeLayeredRendererAdapter(): NativeRendererAdapter {
	return {
		backend: "windows-native-layered",
		ownsHostVisibility: shouldOwnHostVisibilityForNativePetSurfaceSpike(),
		attach({
			root,
			windowController,
			suppressHostWindow,
			frameProjectionPlans,
		}) {
			const openPlan = resolveOpenFrameProjectionPlan(frameProjectionPlans);

			return attachNativePetSurfaceSpike({
				root,
				windowController,
				suppressHostWindow,
				frameProjection: openPlan
					? {
							visualSrc: openPlan.visualSource.src,
							sampleSize: openPlan.manifest.logicalSize.maxEdgePx,
							frameCount: openPlan.manifest.frameCount,
							alphaHitTestThreshold: openPlan.manifest.alphaHitTestThreshold,
						}
					: null,
			});
		},
		async close() {
			await Promise.allSettled([
				closeNativePetSurfaceSpike(),
				closeNativePetDcompSurfaceSpike(),
			]);
		},
	};
}

function resolveOpenFrameProjectionPlan(
	plans: readonly NativeRendererFrameProjectionPlan[] | undefined,
): NativeRendererFrameProjectionPlan | null {
	return plans?.find((plan) =>
		plan.cacheCommit.submitOn === "open" &&
		plan.manifest.playbackKind === "idle-loop"
	) ?? null;
}
