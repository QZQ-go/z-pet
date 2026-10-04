export type PetActionEffectPreset =
	| 'translate-y-bob'
	| 'scale-pulse'
	| 'micro-tilt'
	| 'overshoot-bounce'
	| 'freeze-then-release'
	| 'peek-hide-reveal'
	| 'soft-opacity-breath'
	| 'alert-pop';

export type PetMotionLayer = 'frame' | 'tilt' | 'scale' | 'mask' | 'image';

export type PetMotionHandoffPoseId = 'neutral';

export type PetMotionHandoffTarget = 'base-continuous-motion';

export type PetMotionHandoffProperty =
	| 'transform'
	| 'rotate'
	| 'clip-path'
	| 'filter'
	| 'opacity';

export interface PetMotionHandoffContract {
	readonly endPose: PetMotionHandoffPoseId;
	readonly handoffTarget: PetMotionHandoffTarget;
	readonly ownsProperties: readonly PetMotionHandoffProperty[];
}

export interface PetActionEffectPresetSemantic {
	readonly id: PetActionEffectPreset;
	readonly label: string;
	readonly englishName: string;
	readonly handoff?: PetMotionHandoffContract;
}

/** 定性幅度 token；具体中文文案由展示层解析，不进入 runtime 契约。 */
export type PetActionEffectIntensity = 'subtle' | 'noticeable' | 'strong';

export interface PetActionEffectPresetPresentation {
	/** 用户可读的动效摘要，沿用语义 label，不承载 CSS 数值。 */
	readonly summary: string;
	/** 用户可读的视觉属性（如「垂直位移」），不是 CSS token 或实现数值。 */
	readonly properties: readonly string[];
	/** 定性幅度，仅用于展示语义，不是可编辑参数。 */
	readonly intensity: PetActionEffectIntensity;
}

export const PET_ACTION_EFFECT_PRESET_SEMANTICS = {
	'translate-y-bob': {
		id: 'translate-y-bob',
		label: '上下轻晃',
		englishName: 'Gentle vertical bob',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform'],
		},
	},
	'scale-pulse': {
		id: 'scale-pulse',
		label: '轻微缩放',
		englishName: 'Subtle scale pulse',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform'],
		},
	},
	'micro-tilt': {
		id: 'micro-tilt',
		label: '细小歪头',
		englishName: 'Micro tilt',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform'],
		},
	},
	'overshoot-bounce': {
		id: 'overshoot-bounce',
		label: '回弹过冲',
		englishName: 'Overshoot bounce',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform', 'rotate'],
		},
	},
	'freeze-then-release': {
		id: 'freeze-then-release',
		label: '停顿后释放',
		englishName: 'Freeze then release',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform', 'filter'],
		},
	},
	'peek-hide-reveal': {
		id: 'peek-hide-reveal',
		label: '探头显隐',
		englishName: 'Peek-hide reveal',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['clip-path', 'transform'],
		},
	},
	'soft-opacity-breath': {
		id: 'soft-opacity-breath',
		label: '呼吸明暗',
		englishName: 'Soft opacity breath',
		handoff: undefined,
	},
	'alert-pop': {
		id: 'alert-pop',
		label: '警觉弹起',
		englishName: 'Alert pop',
		handoff: {
			endPose: 'neutral',
			handoffTarget: 'base-continuous-motion',
			ownsProperties: ['transform', 'rotate'],
		},
	},
} as const satisfies Record<PetActionEffectPreset, PetActionEffectPresetSemantic>;

export const PET_ACTION_EFFECT_PRESET_PRESENTATIONS = {
	'translate-y-bob': {
		summary: '上下轻晃',
		properties: ['垂直位移'],
		intensity: 'subtle',
	},
	'scale-pulse': {
		summary: '轻微缩放',
		properties: ['缩放'],
		intensity: 'subtle',
	},
	'micro-tilt': {
		summary: '细小歪头',
		properties: ['歪头'],
		intensity: 'subtle',
	},
	'overshoot-bounce': {
		summary: '回弹过冲',
		properties: ['垂直位移', '缩放', '回弹'],
		intensity: 'strong',
	},
	'freeze-then-release': {
		summary: '停顿后释放',
		properties: ['停顿', '垂直位移', '色彩饱和度'],
		intensity: 'noticeable',
	},
	'peek-hide-reveal': {
		summary: '探头显隐',
		properties: ['显隐', '水平位移'],
		intensity: 'strong',
	},
	'soft-opacity-breath': {
		summary: '呼吸明暗',
		properties: ['明暗', '透明度'],
		intensity: 'subtle',
	},
	'alert-pop': {
		summary: '警觉弹起',
		properties: ['垂直位移', '缩放', '弹起'],
		intensity: 'strong',
	},
} as const satisfies Record<PetActionEffectPreset, PetActionEffectPresetPresentation>;

export function getPetActionEffectPresetPresentation(
	preset: PetActionEffectPreset,
): PetActionEffectPresetPresentation {
	return PET_ACTION_EFFECT_PRESET_PRESENTATIONS[preset];
}

export const PET_MOTION_PRESET_LAYERS = {
	'translate-y-bob': 'frame',
	'scale-pulse': 'scale',
	'micro-tilt': 'tilt',
	'overshoot-bounce': 'frame',
	'freeze-then-release': 'frame',
	'peek-hide-reveal': 'mask',
	'soft-opacity-breath': 'image',
	'alert-pop': 'frame',
} as const satisfies Record<PetActionEffectPreset, PetMotionLayer>;

export const PET_MOTION_PRESET_ONCE_DURATIONS_MS = {
	'translate-y-bob': 780,
	'scale-pulse': 900,
	'micro-tilt': 900,
	'overshoot-bounce': 980,
	'freeze-then-release': 1200,
	'peek-hide-reveal': 1100,
	'soft-opacity-breath': 1000,
	'alert-pop': 780,
} as const satisfies Record<PetActionEffectPreset, number>;

export const PET_MOTION_PRESET_LOOP_DURATIONS_MS = {
	'translate-y-bob': 2800,
	'scale-pulse': 2200,
	'micro-tilt': 1800,
	'overshoot-bounce': 1800,
	'freeze-then-release': 2200,
	'peek-hide-reveal': 1800,
	'soft-opacity-breath': 2600,
	'alert-pop': 1300,
} as const satisfies Record<PetActionEffectPreset, number>;

export const UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS = ['soft-opacity-breath'] as const satisfies readonly PetActionEffectPreset[];

export function getPetActionEffectPresetLabel(preset: PetActionEffectPreset): string {
	return PET_ACTION_EFFECT_PRESET_SEMANTICS[preset].label;
}

export function getPetMotionPresetLayer(preset: PetActionEffectPreset): PetMotionLayer {
	return PET_MOTION_PRESET_LAYERS[preset];
}

export function isRuntimeOnceSafeEffectPreset(preset: PetActionEffectPreset): boolean {
	const unsafePresets: readonly PetActionEffectPreset[] = UNSAFE_RUNTIME_ONCE_EFFECT_PRESETS;

	return !unsafePresets.includes(preset);
}

export function filterPetActionEffectPresets(
	presets: readonly PetActionEffectPreset[],
	options: {
		playbackMode: 'once' | 'loop' | null;
		disabledLoopEffectPresets?: readonly PetActionEffectPreset[];
	},
): PetActionEffectPreset[] {
	if (options.playbackMode !== 'loop') {
		return [...presets];
	}

	const disabledPresets = options.disabledLoopEffectPresets ?? [];

	if (disabledPresets.length === 0) {
		return [...presets];
	}

	return presets.filter((preset) => !disabledPresets.includes(preset));
}

export function getRequiredMotionDurationMsForPresets(presets: readonly PetActionEffectPreset[]): number {
	return presets.reduce((durationMs, preset) => {
		return Math.max(durationMs, PET_MOTION_PRESET_ONCE_DURATIONS_MS[preset]);
	}, 0);
}

export interface RuntimeActionMotionContractInput {
	readonly actionId: string;
	readonly effectPresets: readonly PetActionEffectPreset[];
	readonly playbackType: 'once' | 'loop';
	readonly durationMs: number;
}

export type RuntimeActionMotionContractFailureReason =
	| 'runtime-once-unsafe-preset'
	| 'missing-handoff-metadata'
	| 'duration-too-short';

export type RuntimeActionMotionContractCheckResult =
	| { ok: true; requiredDurationMs: number }
	| {
			ok: false;
			reasonCode: RuntimeActionMotionContractFailureReason;
			message: string;
			requiredDurationMs: number;
	  };

export function checkRuntimeActionMotionContract(
	action: RuntimeActionMotionContractInput,
): RuntimeActionMotionContractCheckResult {
	const requiredDurationMs = getRequiredMotionDurationMsForPresets(action.effectPresets);

	if (action.playbackType !== 'once') {
		return { ok: true, requiredDurationMs };
	}

	for (const preset of action.effectPresets) {
		const semantic = PET_ACTION_EFFECT_PRESET_SEMANTICS[preset];

		if (!isRuntimeOnceSafeEffectPreset(preset)) {
			return {
				ok: false,
				reasonCode: 'runtime-once-unsafe-preset',
				message: `${action.actionId} uses runtime-once-unsafe motion preset ${preset}.`,
				requiredDurationMs,
			};
		}

		if (!semantic.handoff) {
			return {
				ok: false,
				reasonCode: 'missing-handoff-metadata',
				message: `${action.actionId} uses runtime once preset ${preset} without handoff metadata.`,
				requiredDurationMs,
			};
		}
	}

	if (action.durationMs < requiredDurationMs) {
		return {
			ok: false,
			reasonCode: 'duration-too-short',
			message: `${action.actionId} duration ${action.durationMs}ms is shorter than required motion duration ${requiredDurationMs}ms.`,
			requiredDurationMs,
		};
	}

	return { ok: true, requiredDurationMs };
}

export function validateRuntimeActionMotionContract(action: RuntimeActionMotionContractInput): void {
	const result = checkRuntimeActionMotionContract(action);

	if (!result.ok) {
		throw new Error(result.message);
	}
}
