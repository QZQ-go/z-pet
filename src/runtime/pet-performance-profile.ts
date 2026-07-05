import type { PetActionEffectPreset } from "./pet-motion-contract";

export type PetPerformancePlatform = "windows" | "mac" | "linux" | "browser";
export type PetPerformancePowerMode = "default" | "low-power";
export type PetIdleAnimationCadence = "continuous" | "static";

export interface PetIdleAnimationPolicy {
	enabled: boolean;
	cadence: PetIdleAnimationCadence;
	targetFps: number;
	translateYPx: number;
	rotateDeg: number;
	scaleAmplitude: number;
	breatheCycleMs: number;
	swayCycleMs: number;
}

export interface PetVisualEffectsPolicy {
	mode: "default" | "reduced";
	disabledLoopEffectPresets: readonly PetActionEffectPreset[];
}

export interface PetPerformanceProfile {
	platform: PetPerformancePlatform;
	powerMode: PetPerformancePowerMode;
	idleAnimation: PetIdleAnimationPolicy;
	visualEffects: PetVisualEffectsPolicy;
}

export interface PetPerformanceProfileOptions {
	powerMode?: PetPerformancePowerMode;
	idleExperiment?: PetIdleAnimationExperiment;
}

export type PetIdleAnimationExperiment =
	| "continuous-24fps"
	| "continuous-15fps"
	| "static";

const LOW_POWER_DISABLED_LOOP_EFFECT_PRESETS: readonly PetActionEffectPreset[] = [
	"overshoot-bounce",
	"freeze-then-release",
	"peek-hide-reveal",
	"alert-pop",
	"soft-opacity-breath",
];

export const DEFAULT_PET_IDLE_ANIMATION_POLICY: PetIdleAnimationPolicy = {
	enabled: true,
	cadence: "continuous",
	targetFps: 60,
	translateYPx: 4,
	rotateDeg: 1.6,
	scaleAmplitude: 0.018,
	breatheCycleMs: 4800,
	swayCycleMs: 5600,
};

export const DEFAULT_PET_PERFORMANCE_PROFILE: PetPerformanceProfile = {
	platform: "browser",
	powerMode: "default",
	idleAnimation: DEFAULT_PET_IDLE_ANIMATION_POLICY,
	visualEffects: {
		mode: "default",
		disabledLoopEffectPresets: [],
	},
};

export function createPetPerformanceProfile(
	platform: PetPerformancePlatform,
	options: PetPerformanceProfileOptions = {},
): PetPerformanceProfile {
	const powerMode =
		(platform === "windows" || platform === "mac")
			&& options.powerMode === "low-power"
			? "low-power"
			: "default";

	const applyIdleExperiment = (
		policy: PetIdleAnimationPolicy,
	): PetIdleAnimationPolicy => {
		if (platform !== "windows" && platform !== "mac") {
			return policy;
		}

		switch (options.idleExperiment) {
			case "continuous-24fps":
				return {
					...policy,
					cadence: "continuous",
					targetFps: 24,
				};
			case "continuous-15fps":
				if (platform !== "windows") {
					return policy;
				}

				return {
					...policy,
					cadence: "continuous",
					targetFps: 15,
				};
			case "static":
				if (platform !== "windows") {
					return policy;
				}

				return {
					...policy,
					cadence: "static",
					targetFps: 1,
				};
			default:
				return policy;
		}
	};

	if (platform === "windows" && powerMode === "low-power") {
		return {
			platform,
			powerMode,
			idleAnimation: applyIdleExperiment({
				...DEFAULT_PET_IDLE_ANIMATION_POLICY,
				targetFps: 15,
				translateYPx: 2,
				rotateDeg: 0.8,
				scaleAmplitude: 0.01,
			}),
			visualEffects: {
				mode: "reduced",
				disabledLoopEffectPresets: LOW_POWER_DISABLED_LOOP_EFFECT_PRESETS,
			},
		};
	}

	if (platform === "mac" && powerMode === "low-power") {
		return {
			platform,
			powerMode,
			idleAnimation: applyIdleExperiment({
				...DEFAULT_PET_IDLE_ANIMATION_POLICY,
				targetFps: 30,
				translateYPx: 3,
				rotateDeg: 1.2,
				scaleAmplitude: 0.014,
			}),
			visualEffects: {
				mode: "reduced",
				disabledLoopEffectPresets: LOW_POWER_DISABLED_LOOP_EFFECT_PRESETS,
			},
		};
	}

	if (platform === "windows") {
		return {
			platform,
			powerMode,
			idleAnimation: applyIdleExperiment({
				...DEFAULT_PET_IDLE_ANIMATION_POLICY,
				targetFps: 30,
			}),
			visualEffects: {
				mode: "default",
				disabledLoopEffectPresets: [],
			},
		};
	}

	return {
		platform,
		powerMode,
		idleAnimation: applyIdleExperiment(DEFAULT_PET_IDLE_ANIMATION_POLICY),
		visualEffects: {
			mode: "default",
			disabledLoopEffectPresets: [],
		},
	};
}
