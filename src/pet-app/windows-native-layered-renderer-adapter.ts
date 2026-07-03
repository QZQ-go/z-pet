import {
	attachNativePetSurfaceSpike,
	closeNativePetDcompSurfaceSpike,
	closeNativePetSurfaceSpike,
	readNativePetSurfaceSpikeSnapshot,
	submitNativePetSurfaceFlipFrameProjection,
	shouldOwnHostVisibilityForNativePetSurfaceSpike,
	submitNativePetSurfaceFrameProjection,
	type NativePetSurfaceSpikeSnapshot,
} from "../shell/native-pet-surface-spike";
import type { PetWindowController } from "../shell/pet-window";
import {
	PET_FLIP_TRANSITION_MS,
	type PetRuntimeCommandResult,
} from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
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

interface NativeRendererFrameCacheRecord extends NativeRendererFrameCacheEntry {
	frameProjection: {
		visualSrc: string;
		fromVisualSrc?: string;
		sampleSize: number;
		frameCount: number;
		alphaHitTestThreshold: number;
	};
}

interface RuntimeActionTransitionResolution {
	result: NativeRendererActionTransitionResult;
	entry?: NativeRendererFrameCacheRecord;
}

export type NativeRendererActionTransitionResult =
	| {
			status: "accepted";
			cachePlanId: string;
			actionToken: string;
			actionGroupId: string;
			playbackKind: NativeRendererFrameProjectionManifest["playbackKind"];
	  }
	| {
			status: "ignored";
			reason:
				| "runtime-command-ignored"
				| "missing-action-token"
				| "missing-cache-plan";
			actionToken?: string;
			actionGroupId?: string;
	  };

export interface NativeRendererAdapter {
	backend: PetRendererBackend;
	ownsHostVisibility: boolean;
	attach(options: {
		root: HTMLElement;
		windowController: PetWindowController;
		suppressHostWindow: boolean;
		frameProjectionPlans?: readonly NativeRendererFrameProjectionPlan[];
	}): Promise<NativeRendererSnapshot | null>;
	submitRuntimeActionTransition?(
		result: PetRuntimeCommandResult,
	): Promise<NativeRendererActionTransitionResult>;
	getFrameCacheSnapshot?(): NativeRendererFrameCacheEntry[];
	readSnapshot?(): Promise<NativeRendererSnapshot>;
	close(): Promise<void>;
}

interface WindowsNativeLayeredRendererAdapterOptions {
	mode?: "idle";
	ownsHostVisibility?: boolean;
}

export function createWindowsNativeLayeredRendererAdapter({
	mode,
	ownsHostVisibility = mode ? true : shouldOwnHostVisibilityForNativePetSurfaceSpike(),
}: WindowsNativeLayeredRendererAdapterOptions = {}): NativeRendererAdapter {
	const frameCache = new Map<string, NativeRendererFrameCacheRecord>();
	let activeWindowController: PetWindowController | null = null;
	let activeNativeActionToken: PetMode = "idle";

	return {
		backend: "windows-native-layered",
		ownsHostVisibility,
		attach({
			root,
			windowController,
			suppressHostWindow,
			frameProjectionPlans,
		}) {
			activeWindowController = windowController;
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
				mode,
			});
		},
		getFrameCacheSnapshot() {
			return Array.from(frameCache.values()).map(
				({ frameProjection: _frameProjection, ...entry }) => entry,
			);
		},
		async submitRuntimeActionTransition(result) {
			const transition = resolveRuntimeActionTransition(
				frameCache,
				result,
				activeNativeActionToken,
			);
			if (transition.result.status === "accepted" && activeWindowController) {
				await submitAcceptedRuntimeActionTransition({
					windowController: activeWindowController,
					frameCache,
					entry: transition.entry,
					activeNativeActionToken,
				});
				activeNativeActionToken = transition.result.actionToken as PetMode;
			}
			return transition.result;
		},
		readSnapshot: readNativePetSurfaceSpikeSnapshot,
		async close() {
			activeWindowController = null;
			activeNativeActionToken = "idle";
			frameCache.clear();
			await Promise.allSettled([
				closeNativePetSurfaceSpike(),
				closeNativePetDcompSurfaceSpike(),
			]);
		},
	};
}

function cacheFrameProjectionPlans(
	frameCache: Map<string, NativeRendererFrameCacheRecord>,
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
			frameProjection: {
				visualSrc: plan.visualSource.src,
				fromVisualSrc: plan.transitionFromVisualSource?.src,
				sampleSize: plan.manifest.logicalSize.maxEdgePx,
				frameCount: plan.manifest.frameCount,
				alphaHitTestThreshold: plan.manifest.alphaHitTestThreshold,
			},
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

function resolveRuntimeActionTransition(
	frameCache: ReadonlyMap<string, NativeRendererFrameCacheRecord>,
	result: PetRuntimeCommandResult,
	activeNativeActionToken: PetMode,
): RuntimeActionTransitionResolution {
	if (result.status !== "accepted") {
		return {
			result: {
				status: "ignored",
				reason: "runtime-command-ignored",
				actionToken: result.actionToken,
				actionGroupId: result.actionGroupId,
			},
		};
	}

	if (result.mode === "idle" && result.snapshot.visualSlot === "idle") {
		const idleEntry = Array.from(frameCache.values()).find((entry) =>
			entry.submitOn === "action-switch" &&
			entry.manifest.playbackKind === "flip-handoff" &&
			entry.manifest.transitionFromActionToken === "working" &&
			entry.manifest.transitionToActionToken === "idle" &&
			activeNativeActionToken === "working"
		) ?? Array.from(frameCache.values()).find((entry) =>
			entry.submitOn === "open" &&
			entry.manifest.playbackKind === "idle-loop"
		);
		if (idleEntry) {
			return {
				result: createAcceptedActionTransition(idleEntry),
				entry: idleEntry,
			};
		}
	}

	const actionToken =
		result.actionToken ?? result.snapshot.actionToken ?? result.snapshot.visualSlot;
	if (!actionToken) {
		return {
			result: { status: "ignored", reason: "missing-action-token" },
		};
	}

	const entry = Array.from(frameCache.values()).find((candidate) =>
		candidate.submitOn === "action-switch" &&
		candidate.manifest.playbackKind === "flip-handoff" &&
		candidate.manifest.transitionToActionToken === actionToken &&
		candidate.manifest.transitionFromActionToken === activeNativeActionToken
	) ?? Array.from(frameCache.values()).find((candidate) =>
		candidate.submitOn === "action-switch" &&
		candidate.manifest.playbackKind !== "flip-handoff" &&
		candidate.manifest.actionToken === actionToken &&
		(
			!result.actionGroupId ||
			candidate.manifest.actionGroupId === result.actionGroupId
		)
	);

	if (!entry) {
		return {
			result: {
				status: "ignored",
				reason: "missing-cache-plan",
				actionToken,
				actionGroupId: result.actionGroupId,
			},
		};
	}

	return {
		result: createAcceptedActionTransition(entry),
		entry,
	};
}

function createAcceptedActionTransition(
	entry: NativeRendererFrameCacheEntry,
): NativeRendererActionTransitionResult {
	return {
		status: "accepted",
		cachePlanId: entry.id,
		actionToken: entry.manifest.actionToken,
		actionGroupId: entry.manifest.actionGroupId,
		playbackKind: entry.manifest.playbackKind,
	};
}

async function submitAcceptedRuntimeActionTransition({
	windowController,
	frameCache,
	entry,
	activeNativeActionToken,
}: {
	windowController: PetWindowController;
	frameCache: ReadonlyMap<string, NativeRendererFrameCacheRecord>;
	entry: NativeRendererFrameCacheRecord | undefined;
	activeNativeActionToken: PetMode;
}): Promise<void> {
	if (!entry) {
		return;
	}

	if (
		entry.manifest.playbackKind === "flip-handoff" &&
		entry.frameProjection.fromVisualSrc
	) {
		await submitNativePetSurfaceFlipFrameProjection({
			windowController,
			frameProjection: {
				...entry.frameProjection,
				fromVisualSrc: entry.frameProjection.fromVisualSrc,
			},
		});
		return;
	}

	const sourceEntry = resolveCurrentNativeVisualEntry(
		frameCache,
		activeNativeActionToken,
	);
	if (sourceEntry?.frameProjection.visualSrc) {
		await submitNativePetSurfaceFlipFrameProjection({
			windowController,
			frameProjection: {
				...entry.frameProjection,
				fromVisualSrc: sourceEntry.frameProjection.visualSrc,
			},
		});
		await delay(PET_FLIP_TRANSITION_MS);
	}

	await submitNativePetSurfaceFrameProjection({
		windowController,
		frameProjection: entry.frameProjection,
	});
}

function resolveCurrentNativeVisualEntry(
	frameCache: ReadonlyMap<string, NativeRendererFrameCacheRecord>,
	actionToken: PetMode,
): NativeRendererFrameCacheRecord | undefined {
	return Array.from(frameCache.values()).find((entry) =>
		entry.manifest.actionToken === actionToken &&
		(
			entry.submitOn === "open" ||
			entry.submitOn === "action-switch"
		)
	);
}

function delay(durationMs: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, durationMs));
}
