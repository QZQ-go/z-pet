import type { PetResolvedAppearanceSnapshot } from "../asset-store/pet-image-manager";
import { PET_FLIP_TRANSITION_MS } from "../runtime/pet-runtime-contract";
import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import type { PetRuntimeDiagnosticAssetSrcKind } from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import type { PetRuntimeProjection } from "./runtime-projection";

export type NativeRendererFramePlaybackKind =
	| "idle-loop"
	| "once-then-idle"
	| "loop"
	| "flip-handoff";

export type NativeRendererFrameDiagnosticSourceKind =
	| "image-manager"
	| "action-group-resolved-visual"
	| "action-group-material-pool";

export interface NativeRendererFrameLogicalSize {
	maxEdgePx: number;
}

export interface NativeRendererFrameProjectionManifest {
	mode: "idle" | "action";
	actionToken: PetMode;
	actionGroupId: string;
	playbackKind: NativeRendererFramePlaybackKind;
	frameCount: number;
	durationMs: number;
	logicalSize: NativeRendererFrameLogicalSize;
	alphaHitTestThreshold: number;
	diagnosticSourceKind: NativeRendererFrameDiagnosticSourceKind;
	assetSrcKind: PetRuntimeDiagnosticAssetSrcKind;
	selectedAppliedActionId: string | null;
	effectPresets: readonly string[];
	returnToActionToken: PetMode | null;
	transitionFromActionToken: PetMode | null;
	transitionToActionToken: PetMode | null;
}

export interface NativeRendererFrameVisualSource {
	src: string;
	hitTestSrc: string;
	diagnosticSourceKind: NativeRendererFrameDiagnosticSourceKind;
}

export interface NativeRendererFrameProjectionPlan {
	id: string;
	visualSource: NativeRendererFrameVisualSource;
	transitionFromVisualSource?: NativeRendererFrameVisualSource;
	manifest: NativeRendererFrameProjectionManifest;
	cacheCommit: {
		submitOn: "open" | "action-switch";
		hotPathFrameTransfer: false;
	};
}

export interface NativeRendererFrameProjectionDiagnosticManifest
	extends NativeRendererFrameProjectionManifest {
	hasVisualSource: boolean;
	hasHitTestSource: boolean;
}

export type NativeRendererFrameProjectionFailureReason =
	| "missing-idle-action-group"
	| "missing-idle-visual"
	| "missing-once-action-group"
	| "missing-once-action-visual"
	| "missing-loop-action-group"
	| "missing-loop-action-visual";

export interface NativeRendererFrameProjectionFailureDiagnostics {
	mode: "idle" | "action";
	actionToken: PetMode;
	actionGroupId: string | null;
}

export type NativeRendererFrameProjectionResult =
	| {
			ok: true;
			plans: NativeRendererFrameProjectionPlan[];
			diagnostics: NativeRendererFrameProjectionDiagnosticManifest[];
	  }
	| {
			ok: false;
			fallbackReason: NativeRendererFrameProjectionFailureReason;
			diagnostics: NativeRendererFrameProjectionFailureDiagnostics;
	  };

export interface CreateNativeRendererFrameProjectionOptions {
	runtimeProjection: PetRuntimeProjection;
	resolveSnapshot: (slot: PetMode) => PetResolvedAppearanceSnapshot | null;
	sampleSize?: number;
	alphaHitTestThreshold?: number;
	idleFrameCount?: number;
	actionFrameCount?: number;
	onceActionGroupId?: string;
}

const DEFAULT_NATIVE_RENDERER_SAMPLE_SIZE = 320;
const DEFAULT_NATIVE_RENDERER_ALPHA_HIT_TEST_THRESHOLD = 24;
const DEFAULT_NATIVE_RENDERER_IDLE_FRAME_COUNT = 36;
const DEFAULT_NATIVE_RENDERER_ACTION_FRAME_COUNT = 36;
const DEFAULT_ONCE_ACTION_GROUP_ID = "feedback-head-pat";
const DEFAULT_WORKING_ACTION_GROUP_ID = "working";

export function createNativeRendererFrameProjection({
	runtimeProjection,
	resolveSnapshot,
	sampleSize = DEFAULT_NATIVE_RENDERER_SAMPLE_SIZE,
	alphaHitTestThreshold = DEFAULT_NATIVE_RENDERER_ALPHA_HIT_TEST_THRESHOLD,
	idleFrameCount = DEFAULT_NATIVE_RENDERER_IDLE_FRAME_COUNT,
	actionFrameCount = DEFAULT_NATIVE_RENDERER_ACTION_FRAME_COUNT,
	onceActionGroupId = DEFAULT_ONCE_ACTION_GROUP_ID,
}: CreateNativeRendererFrameProjectionOptions): NativeRendererFrameProjectionResult {
	const idleGroup = runtimeProjection.actionGroups.find(
		(group) => group.id === "idle" || group.slot === "idle",
	);
	if (!idleGroup) {
		return createProjectionFailure("missing-idle-action-group", {
			mode: "idle",
			actionToken: "idle",
			actionGroupId: null,
		});
	}

	const idlePlan = createProjectionPlan({
		actionGroup: idleGroup,
		mode: "idle",
		playbackKind: "idle-loop",
		frameCount: idleFrameCount,
		durationMs: 0,
		returnToActionToken: null,
		transitionFromActionToken: null,
		transitionToActionToken: null,
		submitOn: "open",
		resolveSnapshot,
		sampleSize,
		alphaHitTestThreshold,
	});
	if (!idlePlan) {
		return createProjectionFailure("missing-idle-visual", {
			mode: "idle",
			actionToken: "idle",
			actionGroupId: idleGroup.id,
		});
	}

	const onceGroup = runtimeProjection.actionGroups.find(
		(group) => group.id === onceActionGroupId,
	);
	if (!onceGroup) {
		return createProjectionFailure("missing-once-action-group", {
			mode: "action",
			actionToken: "feedback-head-pat",
			actionGroupId: onceActionGroupId,
		});
	}

	const oncePlan = createProjectionPlan({
		actionGroup: onceGroup,
		mode: "action",
		playbackKind: "once-then-idle",
		frameCount: actionFrameCount,
		durationMs: onceGroup.editable.durationMs,
		returnToActionToken: "idle",
		transitionFromActionToken: "idle",
		transitionToActionToken: "feedback-head-pat",
		submitOn: "action-switch",
		resolveSnapshot,
		sampleSize,
		alphaHitTestThreshold,
	});
	if (!oncePlan) {
		return createProjectionFailure("missing-once-action-visual", {
			mode: "action",
			actionToken: onceGroup.slot,
			actionGroupId: onceGroup.id,
		});
	}

	const loopGroup = findLoopActionGroup(runtimeProjection.actionGroups, onceGroup.id);
	if (!loopGroup) {
		return createProjectionFailure("missing-loop-action-group", {
			mode: "action",
			actionToken: "idle",
			actionGroupId: null,
		});
	}

	const loopPlan = createProjectionPlan({
		actionGroup: loopGroup,
		mode: "action",
		playbackKind: "loop",
		frameCount: actionFrameCount,
		durationMs: loopGroup.editable.durationMs,
		returnToActionToken: "idle",
		transitionFromActionToken: "idle",
		transitionToActionToken: loopGroup.slot,
		submitOn: "action-switch",
		resolveSnapshot,
		sampleSize,
		alphaHitTestThreshold,
	});
	if (!loopPlan) {
		return createProjectionFailure("missing-loop-action-visual", {
			mode: "action",
			actionToken: loopGroup.slot,
			actionGroupId: loopGroup.id,
		});
	}

	const flipPlans = createNativeRendererFlipHandoffPlans({
		actionGroups: runtimeProjection.actionGroups,
		resolveSnapshot,
		sampleSize,
		alphaHitTestThreshold,
	});
	const plans = [idlePlan, ...flipPlans, oncePlan, loopPlan];

	return {
		ok: true,
		plans,
		diagnostics: plans.map(createNativeRendererFrameProjectionDiagnostic),
	};
}

export function createNativeRendererFrameProjectionDiagnostic(
	plan: NativeRendererFrameProjectionPlan,
): NativeRendererFrameProjectionDiagnosticManifest {
	return {
		...plan.manifest,
		hasVisualSource: plan.visualSource.src.trim().length > 0,
		hasHitTestSource: plan.visualSource.hitTestSrc.trim().length > 0,
	};
}

function createProjectionPlan({
	actionGroup,
	mode,
	playbackKind,
	frameCount,
	durationMs,
	returnToActionToken,
	transitionFromActionToken,
	transitionToActionToken,
	submitOn,
	resolveSnapshot,
	sampleSize,
	alphaHitTestThreshold,
}: {
	actionGroup: PetActionEditorActionGroup;
	mode: "idle" | "action";
	playbackKind: NativeRendererFramePlaybackKind;
	frameCount: number;
	durationMs: number;
	returnToActionToken: PetMode | null;
	transitionFromActionToken: PetMode | null;
	transitionToActionToken: PetMode | null;
	submitOn: "open" | "action-switch";
	resolveSnapshot: (slot: PetMode) => PetResolvedAppearanceSnapshot | null;
	sampleSize: number;
	alphaHitTestThreshold: number;
}): NativeRendererFrameProjectionPlan | null {
	const visualSource = resolveNativeRendererVisualSource(actionGroup, resolveSnapshot);
	if (!visualSource) {
		return null;
	}

	return {
		id: `${actionGroup.id}:${playbackKind}`,
		visualSource,
		manifest: {
			mode,
			actionToken: actionGroup.slot,
			actionGroupId: actionGroup.id,
			playbackKind,
			frameCount: clampFrameCount(frameCount),
			durationMs: Math.max(0, Math.round(durationMs)),
			logicalSize: { maxEdgePx: Math.max(1, Math.round(sampleSize)) },
			alphaHitTestThreshold: Math.max(0, Math.min(255, Math.round(alphaHitTestThreshold))),
			diagnosticSourceKind: visualSource.diagnosticSourceKind,
			assetSrcKind: classifyNativeRendererFrameAssetSrcKind(visualSource.src),
			selectedAppliedActionId:
				actionGroup.summary.runtimeSelectedAppliedActionId,
			effectPresets: splitEffectPresetSummary(
				actionGroup.summary.selectedAppliedActionEffectPresets ||
					actionGroup.summary.previewAppliedActionEffectPresets,
			),
			returnToActionToken,
			transitionFromActionToken,
			transitionToActionToken,
		},
		cacheCommit: {
			submitOn,
			hotPathFrameTransfer: false,
		},
	};
}

function createNativeRendererFlipHandoffPlans({
	actionGroups,
	resolveSnapshot,
	sampleSize,
	alphaHitTestThreshold,
}: {
	actionGroups: readonly PetActionEditorActionGroup[];
	resolveSnapshot: (slot: PetMode) => PetResolvedAppearanceSnapshot | null;
	sampleSize: number;
	alphaHitTestThreshold: number;
}): NativeRendererFrameProjectionPlan[] {
	const idleGroup = actionGroups.find(
		(group) => group.id === "idle" || group.slot === "idle",
	);
	const workingGroup = actionGroups.find(
		(group) =>
			group.id === DEFAULT_WORKING_ACTION_GROUP_ID || group.slot === "working",
	);
	if (!idleGroup || !workingGroup) {
		return [];
	}

	const idleVisualSource = resolveNativeRendererVisualSource(
		idleGroup,
		resolveSnapshot,
	);
	const workingVisualSource = resolveNativeRendererVisualSource(
		workingGroup,
		resolveSnapshot,
	);
	if (!idleVisualSource || !workingVisualSource) {
		return [];
	}

	const idleToWorkingPlan = createProjectionPlan({
		actionGroup: workingGroup,
		mode: "action",
		playbackKind: "flip-handoff",
		frameCount: DEFAULT_NATIVE_RENDERER_ACTION_FRAME_COUNT,
		durationMs: PET_FLIP_TRANSITION_MS,
		returnToActionToken: null,
		transitionFromActionToken: "idle",
		transitionToActionToken: "working",
		submitOn: "action-switch",
		resolveSnapshot,
		sampleSize,
		alphaHitTestThreshold,
	});
	const workingToIdlePlan = createProjectionPlan({
		actionGroup: idleGroup,
		mode: "idle",
		playbackKind: "flip-handoff",
		frameCount: DEFAULT_NATIVE_RENDERER_ACTION_FRAME_COUNT,
		durationMs: PET_FLIP_TRANSITION_MS,
		returnToActionToken: null,
		transitionFromActionToken: "working",
		transitionToActionToken: "idle",
		submitOn: "action-switch",
		resolveSnapshot,
		sampleSize,
		alphaHitTestThreshold,
	});

	return [idleToWorkingPlan, workingToIdlePlan].filter(
		(plan): plan is NativeRendererFrameProjectionPlan => plan !== null,
	).map((plan) => ({
		...plan,
		transitionFromVisualSource:
			plan.manifest.transitionFromActionToken === "idle"
				? idleVisualSource
				: workingVisualSource,
	}));
}

function resolveNativeRendererVisualSource(
	actionGroup: PetActionEditorActionGroup,
	resolveSnapshot: (slot: PetMode) => PetResolvedAppearanceSnapshot | null,
): NativeRendererFrameVisualSource | null {
	if (actionGroup.resolvedVisual?.src.trim()) {
		return {
			src: actionGroup.resolvedVisual.src,
			hitTestSrc: actionGroup.resolvedVisual.hitTestSrc || actionGroup.resolvedVisual.src,
			diagnosticSourceKind: "action-group-resolved-visual",
		};
	}

	const material =
		actionGroup.materialPool.coverMaterial ??
		actionGroup.materialPool.enabledMaterials[0] ??
		null;
	if (material?.src?.trim()) {
		return {
			src: material.src,
			hitTestSrc: material.src,
			diagnosticSourceKind: "action-group-material-pool",
		};
	}

	const snapshot = resolveSnapshot(actionGroup.slot);
	if (!snapshot?.src.trim()) {
		return null;
	}

	return {
		src: snapshot.src,
		hitTestSrc: snapshot.hitTestSrc || snapshot.src,
		diagnosticSourceKind: "image-manager",
	};
}

function findLoopActionGroup(
	actionGroups: readonly PetActionEditorActionGroup[],
	excludedActionGroupId: string,
): PetActionEditorActionGroup | null {
	return actionGroups.find((group) =>
		group.id !== "idle" &&
		group.id !== excludedActionGroupId &&
		group.summary.selectedTemplatePlaybackType === "loop"
	) ?? null;
}

function splitEffectPresetSummary(summary: string): string[] {
	return summary.split(/\s+/).filter(Boolean);
}

function clampFrameCount(frameCount: number): number {
	if (!Number.isFinite(frameCount)) {
		return DEFAULT_NATIVE_RENDERER_ACTION_FRAME_COUNT;
	}

	return Math.max(1, Math.min(120, Math.round(frameCount)));
}

export function classifyNativeRendererFrameAssetSrcKind(
	src: string | undefined,
): PetRuntimeDiagnosticAssetSrcKind {
	if (!src) {
		return "unknown";
	}

	if (
		src.startsWith("app-data:") ||
		src.startsWith("asset://") ||
		src.startsWith("tauri://")
	) {
		return "app-data";
	}

	if (src.startsWith("data:") || src.startsWith("blob:")) {
		return "user";
	}

	if (src.startsWith("/") || src.startsWith("./") || src.startsWith("../")) {
		return "system";
	}

	return "unknown";
}

function createProjectionFailure(
	fallbackReason: NativeRendererFrameProjectionFailureReason,
	diagnostics: NativeRendererFrameProjectionFailureDiagnostics,
): NativeRendererFrameProjectionResult {
	return {
		ok: false,
		fallbackReason,
		diagnostics,
	};
}
