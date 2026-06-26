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
