import type { PetIdleAnimationPolicy } from "./pet-performance-profile";

export type PetIdleMotionStyle = "sway" | "vertical";

export function normalizePetIdleMotionStyle(value: unknown): PetIdleMotionStyle {
	return value === "vertical" ? "vertical" : "sway";
}

export function resolvePetIdleAnimationPolicy(
	policy: PetIdleAnimationPolicy,
	style: PetIdleMotionStyle | undefined,
	targetFps?: number | null,
): PetIdleAnimationPolicy {
	const selectedPolicy = targetFps ? { ...policy, targetFps } : policy;
	return style === "vertical" ? { ...selectedPolicy, rotateDeg: 0 } : selectedPolicy;
}
