export type PetPerformancePlatform = "windows" | "mac" | "linux" | "browser";

export interface PetIdleAnimationPolicy {
	enabled: boolean;
	targetFps: number;
	translateYPx: number;
	rotateDeg: number;
	scaleAmplitude: number;
	breatheCycleMs: number;
	swayCycleMs: number;
}

export interface PetPerformanceProfile {
	platform: PetPerformancePlatform;
	idleAnimation: PetIdleAnimationPolicy;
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
	idleAnimation: DEFAULT_PET_IDLE_ANIMATION_POLICY,
};

export function createPetPerformanceProfile(
	platform: PetPerformancePlatform,
): PetPerformanceProfile {
	if (platform === "windows") {
		return {
			platform,
			idleAnimation: {
				...DEFAULT_PET_IDLE_ANIMATION_POLICY,
				targetFps: 30,
			},
		};
	}

	return {
		platform,
		idleAnimation: DEFAULT_PET_IDLE_ANIMATION_POLICY,
	};
}
