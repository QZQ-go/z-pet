export type PetPerformancePlatform = "windows" | "mac" | "linux" | "browser";
export type PetPerformancePowerMode = "default" | "low-power";

export interface PetIdleAnimationPolicy {
	enabled: boolean;
	targetFps: number;
	translateYPx: number;
	rotateDeg: number;
	scaleAmplitude: number;
	breatheCycleMs: number;
	swayCycleMs: number;
}

export interface PetVisualEffectsPolicy {
	mode: "default" | "reduced";
}

export interface PetPerformanceProfile {
	platform: PetPerformancePlatform;
	powerMode: PetPerformancePowerMode;
	idleAnimation: PetIdleAnimationPolicy;
	visualEffects: PetVisualEffectsPolicy;
}

export interface PetPerformanceProfileOptions {
	powerMode?: PetPerformancePowerMode;
}

export const DEFAULT_PET_IDLE_ANIMATION_POLICY: PetIdleAnimationPolicy = {
	enabled: true,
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
	},
};

export function createPetPerformanceProfile(
	platform: PetPerformancePlatform,
	options: PetPerformanceProfileOptions = {},
): PetPerformanceProfile {
	const powerMode =
		platform === "windows" && options.powerMode === "low-power"
			? "low-power"
			: "default";

	if (powerMode === "low-power") {
		return {
			platform,
			powerMode,
			idleAnimation: {
				...DEFAULT_PET_IDLE_ANIMATION_POLICY,
				targetFps: 15,
				translateYPx: 2,
				rotateDeg: 0.8,
				scaleAmplitude: 0.01,
			},
			visualEffects: {
				mode: "reduced",
			},
		};
	}

	if (platform === "windows") {
		return {
			platform,
			powerMode,
			idleAnimation: {
				...DEFAULT_PET_IDLE_ANIMATION_POLICY,
				targetFps: 30,
			},
			visualEffects: {
				mode: "default",
			},
		};
	}

	return {
		platform,
		powerMode,
		idleAnimation: DEFAULT_PET_IDLE_ANIMATION_POLICY,
		visualEffects: {
			mode: "default",
		},
	};
}
