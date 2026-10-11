import {
	PET_ACTION_EFFECT_PRESET_PRESENTATIONS,
	PET_ACTION_EFFECT_PRESET_SEMANTICS,
	PET_MOTION_PRESET_LAYERS,
	PET_MOTION_PRESET_ONCE_DURATIONS_MS,
	getRequiredMotionDurationMsForPresets,
	isRuntimeOnceSafeEffectPreset,
	type PetActionEffectIntensity,
	type PetActionEffectPreset,
	type PetActionEffectPresetPresentation,
	type PetMotionHandoffContract,
	type PetMotionHandoffPoseId,
	type PetMotionHandoffProperty,
	type PetMotionHandoffTarget,
	type PetMotionLayer,
} from "../runtime/pet-motion-contract";

export type PetActionPlaybackType = "once" | "loop";

export interface PetActionPlaybackSemanticsView {
	readonly playbackType: PetActionPlaybackType;
	readonly label: string;
	readonly description: string;
}

const PET_ACTION_PLAYBACK_SEMANTICS: Record<PetActionPlaybackType, PetActionPlaybackSemanticsView> = {
	loop: {
		playbackType: "loop",
		label: "循环播放",
		description: "可持续播放，直到停止",
	},
	once: {
		playbackType: "once",
		label: "单次播放",
		description: "播放一次后回到基础状态",
	},
};

export function getPetActionPlaybackSemantics(
	playbackType: PetActionPlaybackType,
): PetActionPlaybackSemanticsView {
	return PET_ACTION_PLAYBACK_SEMANTICS[playbackType];
}

const PET_ACTION_EFFECT_INTENSITY_LABELS: Record<PetActionEffectIntensity, string> = {
	subtle: "轻微",
	noticeable: "明显",
	strong: "强烈",
};

const PET_ACTION_EFFECT_INTENSITY_RANK: Record<PetActionEffectIntensity, number> = {
	subtle: 0,
	noticeable: 1,
	strong: 2,
};

export function getPetActionEffectIntensityLabel(intensity: PetActionEffectIntensity): string {
	return PET_ACTION_EFFECT_INTENSITY_LABELS[intensity];
}

export interface PetActionEffectPresetPresentationView {
	readonly id: PetActionEffectPreset;
	readonly summary: string;
	readonly properties: readonly string[];
	readonly intensity: PetActionEffectIntensity;
	readonly intensityLabel: string;
	readonly layer: PetMotionLayer | null;
	readonly runtimeOnceSafe: boolean;
	readonly onceDurationMs: number | null;
	/** 展示元数据缺失时为 true，summary / properties 走显式 fallback，不出现空白标签。 */
	readonly isMetadataFallback: boolean;
}

const PRESENTATIONS_BY_PRESET_ID: Readonly<
	Record<string, PetActionEffectPresetPresentation | undefined>
> = PET_ACTION_EFFECT_PRESET_PRESENTATIONS;

const SEMANTIC_LABELS_BY_PRESET_ID: Readonly<Record<string, string | undefined>> =
	Object.fromEntries(
		Object.entries(PET_ACTION_EFFECT_PRESET_SEMANTICS).map(([preset, semantic]) => [
			preset,
			semantic.label,
		]),
	);

const LAYERS_BY_PRESET_ID: Readonly<Record<string, PetMotionLayer | undefined>> =
	PET_MOTION_PRESET_LAYERS;

const HANDOFFS_BY_PRESET_ID: Readonly<Record<string, PetMotionHandoffContract | undefined>> =
	Object.fromEntries(
		Object.entries(PET_ACTION_EFFECT_PRESET_SEMANTICS).map(([preset, semantic]) => [
			preset,
			semantic.handoff,
		]),
	);

const ONCE_DURATIONS_BY_PRESET_ID: Readonly<Record<string, number | undefined>> =
	PET_MOTION_PRESET_ONCE_DURATIONS_MS;

export function resolvePetActionEffectPresetPresentation(
	preset: PetActionEffectPreset,
): PetActionEffectPresetPresentationView {
	const presentation = PRESENTATIONS_BY_PRESET_ID[preset];
	const intensity = presentation?.intensity ?? "noticeable";

	return {
		id: preset,
		summary: presentation?.summary ?? SEMANTIC_LABELS_BY_PRESET_ID[preset] ?? `动效 ${preset}`,
		properties: presentation ? [...presentation.properties] : ["效果说明待补充"],
		intensity,
		intensityLabel: getPetActionEffectIntensityLabel(intensity),
		layer: LAYERS_BY_PRESET_ID[preset] ?? null,
		runtimeOnceSafe: isRuntimeOnceSafeEffectPreset(preset),
		onceDurationMs: ONCE_DURATIONS_BY_PRESET_ID[preset] ?? null,
		isMetadataFallback: !presentation,
	};
}

export interface PetActionEffectCompositionView {
	readonly presets: readonly PetActionEffectPresetPresentationView[];
	/** 动效组成的紧凑文案，例如「上下轻晃 · 细小歪头」。 */
	readonly summaryText: string;
	/** 去重后的视觉属性，保持首次出现顺序。 */
	readonly properties: readonly string[];
	/** 组成中最强的定性幅度。 */
	readonly dominantIntensity: PetActionEffectIntensity;
	readonly dominantIntensityLabel: string;
	readonly isEmpty: boolean;
}

export function createPetActionEffectComposition(
	effectPresets: readonly PetActionEffectPreset[],
): PetActionEffectCompositionView {
	const presets = effectPresets.map(resolvePetActionEffectPresetPresentation);
	const properties: string[] = [];

	for (const preset of presets) {
		for (const property of preset.properties) {
			if (!properties.includes(property)) {
				properties.push(property);
			}
		}
	}

	const dominantIntensity = presets.reduce<PetActionEffectIntensity>(
		(dominant, preset) =>
			PET_ACTION_EFFECT_INTENSITY_RANK[preset.intensity] > PET_ACTION_EFFECT_INTENSITY_RANK[dominant]
				? preset.intensity
				: dominant,
		"subtle",
	);

	return {
		presets,
		summaryText: presets.length > 0 ? presets.map((preset) => preset.summary).join(" · ") : "暂无动效组成",
		properties,
		dominantIntensity,
		dominantIntensityLabel: getPetActionEffectIntensityLabel(dominantIntensity),
		isEmpty: presets.length === 0,
	};
}

export function formatPetActionDurationText(durationMs: number): string {
	if (!Number.isFinite(durationMs) || durationMs <= 0) {
		return "0s";
	}

	const seconds = durationMs / 1000;

	return `${seconds.toFixed(1).replace(/\.0$/, "")}s`;
}

export interface PetActionDurationPresentationView {
	readonly templateMotionCycleMs: number;
	readonly templateMotionCycleLabel: string;
	readonly templateMotionCycleText: string;
	readonly actionGroupStayMs: number | null;
	readonly actionGroupStayLabel: string | null;
	readonly actionGroupStayText: string | null;
	readonly hasSeparatedStayDuration: boolean;
	readonly stayExceedsMotionCycle: boolean;
	readonly note: string | null;
}

export interface CreatePetActionDurationPresentationInput {
	readonly templateMotionCycleMs: number;
	/** 动作组停留时长；与模板运动周期是两个不同的数值，仅在存在动作组上下文时提供。 */
	readonly actionGroupStayMs?: number | null;
}

export function createPetActionDurationPresentation({
	templateMotionCycleMs,
	actionGroupStayMs = null,
}: CreatePetActionDurationPresentationInput): PetActionDurationPresentationView {
	const hasStayDuration =
		typeof actionGroupStayMs === "number" && Number.isFinite(actionGroupStayMs);
	const stayMs = hasStayDuration ? actionGroupStayMs : null;
	const stayExceedsMotionCycle =
		stayMs !== null && templateMotionCycleMs > 0 && stayMs > templateMotionCycleMs;

	return {
		templateMotionCycleMs,
		templateMotionCycleLabel: "模板运动周期",
		templateMotionCycleText: formatPetActionDurationText(templateMotionCycleMs),
		actionGroupStayMs: stayMs,
		actionGroupStayLabel: stayMs === null ? null : "动作组停留时长",
		actionGroupStayText: stayMs === null ? null : formatPetActionDurationText(stayMs),
		hasSeparatedStayDuration: stayMs !== null,
		stayExceedsMotionCycle,
		note: stayExceedsMotionCycle
			? "动作先完成模板运动周期，再按动作组停留时长保持。"
			: null,
	};
}

const PET_MOTION_HANDOFF_POSE_LABELS: Record<PetMotionHandoffPoseId, string> = {
	neutral: "中立姿态",
};

const PET_MOTION_HANDOFF_TARGET_LABELS: Record<PetMotionHandoffTarget, string> = {
	"base-continuous-motion": "基础连续动效",
};

export interface PetActionEffectHandoffDisclosure {
	readonly presetId: PetActionEffectPreset;
	readonly hasHandoff: boolean;
	readonly endPose: PetMotionHandoffPoseId | null;
	readonly handoffTarget: PetMotionHandoffTarget | null;
	readonly ownsProperties: readonly PetMotionHandoffProperty[];
	readonly summary: string;
}

export interface PetActionEffectTechnicalDisclosure {
	readonly actionId: string | null;
	readonly baseSlotId: string | null;
	readonly playbackType: PetActionPlaybackType | null;
	readonly motionTokens: readonly string[];
	readonly layerTokens: readonly string[];
	readonly requiredMotionDurationMs: number;
	readonly onceDurationMsByPreset: ReadonlyArray<{
		readonly id: PetActionEffectPreset;
		readonly onceDurationMs: number | null;
	}>;
	readonly handoffs: readonly PetActionEffectHandoffDisclosure[];
	readonly runtimeOnceUnsafeMotionTokens: readonly string[];
}

export interface CreatePetActionEffectTechnicalDisclosureInput {
	readonly actionId?: string | null;
	readonly baseSlotId?: string | null;
	readonly playbackType?: PetActionPlaybackType | null;
	readonly effectPresets: readonly PetActionEffectPreset[];
}

function formatHandoffSummary(
	preset: PetActionEffectPreset,
	handoff: PetMotionHandoffContract | undefined,
): string {
	if (!handoff) {
		return `${preset} 未声明 handoff 元数据，不允许用于运行时单次动作。`;
	}

	const endPoseLabel =
		PET_MOTION_HANDOFF_POSE_LABELS[handoff.endPose] ?? handoff.endPose;
	const handoffTargetLabel =
		PET_MOTION_HANDOFF_TARGET_LABELS[handoff.handoffTarget] ?? handoff.handoffTarget;

	return `结束后回到${endPoseLabel}，向${handoffTargetLabel}交还 ${handoff.ownsProperties.join(" / ")}`;
}

export function createPetActionEffectTechnicalDisclosure({
	actionId = null,
	baseSlotId = null,
	playbackType = null,
	effectPresets,
}: CreatePetActionEffectTechnicalDisclosureInput): PetActionEffectTechnicalDisclosure {
	const presetViews = effectPresets.map(resolvePetActionEffectPresetPresentation);
	const layerTokens: string[] = [];

	for (const presetView of presetViews) {
		if (presetView.layer !== null && !layerTokens.includes(presetView.layer)) {
			layerTokens.push(presetView.layer);
		}
	}

	return {
		actionId,
		baseSlotId,
		playbackType,
		motionTokens: [...effectPresets],
		layerTokens,
		requiredMotionDurationMs: getRequiredMotionDurationMsForPresets(effectPresets),
		onceDurationMsByPreset: presetViews.map((presetView) => ({
			id: presetView.id,
			onceDurationMs: presetView.onceDurationMs,
		})),
		handoffs: presetViews.map((presetView) => {
			const handoff = HANDOFFS_BY_PRESET_ID[presetView.id];

			return {
				presetId: presetView.id,
				hasHandoff: handoff !== undefined,
				endPose: handoff?.endPose ?? null,
				handoffTarget: handoff?.handoffTarget ?? null,
				ownsProperties: handoff ? [...handoff.ownsProperties] : [],
				summary: formatHandoffSummary(presetView.id, handoff),
			};
		}),
		runtimeOnceUnsafeMotionTokens: presetViews
			.filter((presetView) => !presetView.runtimeOnceSafe)
			.map((presetView) => presetView.id),
	};
}
