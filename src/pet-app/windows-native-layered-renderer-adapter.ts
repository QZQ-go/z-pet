import {
	attachNativePetSurfaceSpike,
	closeNativePetDcompSurfaceSpike,
	closeNativePetSurfaceSpike,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
	type NativePetSurfaceSpikeSnapshot,
} from "../shell/native-pet-surface-spike";
import type { PetWindowController } from "../shell/pet-window";
import type {
	NativeRendererFrameProjectionManifest,
	NativeRendererFrameProjectionPlan,
} from "./native-renderer-frame-projection";
import type { PetRendererBackend } from "./pet-renderer-backend";

export type NativeRendererSnapshot = NativePetSurfaceSpikeSnapshot;

export interface NativeRendererFrameCacheEntry {
	id: string;
	submitOn: "open" | "action-switch";
	manifest: NativeRendererFrameProjectionManifest;
	hasVisualSource: boolean;
	hasHitTestSource: boolean;
}

export interface NativeRendererAdapter {
	backend: PetRendererBackend;
	ownsHostVisibility: boolean;
	attach(options: {
		root: HTMLElement;
		windowController: PetWindowController;
		suppressHostWindow: boolean;
		frameProjectionPlans?: readonly NativeRendererFrameProjectionPlan[];
	}): Promise<NativeRendererSnapshot | null>;
	getFrameCacheSnapshot?(): NativeRendererFrameCacheEntry[];
	close(): Promise<void>;
}

export function createWindowsNativeLayeredRendererAdapter(): NativeRendererAdapter {
	const frameCache = new Map<string, NativeRendererFrameCacheEntry>();

	return {
		backend: "windows-native-layered",
		ownsHostVisibility: shouldOwnHostVisibilityForNativePetSurfaceSpike(),
		attach({
			root,
			windowController,
			suppressHostWindow,
			frameProjectionPlans,
		}) {
			cacheFrameProjectionPlans(frameCache, frameProjectionPlans);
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
		getFrameCacheSnapshot() {
			return Array.from(frameCache.values());
		},
		async close() {
			frameCache.clear();
			await Promise.allSettled([
				closeNativePetSurfaceSpike(),
				closeNativePetDcompSurfaceSpike(),
			]);
		},
	};
}

function cacheFrameProjectionPlans(
	frameCache: Map<string, NativeRendererFrameCacheEntry>,
	plans: readonly NativeRendererFrameProjectionPlan[] | undefined,
): void {
	frameCache.clear();

	for (const plan of plans ?? []) {
		frameCache.set(plan.id, {
			id: plan.id,
			submitOn: plan.cacheCommit.submitOn,
			manifest: plan.manifest,
			hasVisualSource: plan.visualSource.src.trim().length > 0,
			hasHitTestSource: plan.visualSource.hitTestSrc.trim().length > 0,
		});
	}
}

function resolveOpenFrameProjectionPlan(
	plans: readonly NativeRendererFrameProjectionPlan[] | undefined,
): NativeRendererFrameProjectionPlan | null {
	return plans?.find((plan) =>
		plan.cacheCommit.submitOn === "open" &&
		plan.manifest.playbackKind === "idle-loop"
	) ?? null;
}
