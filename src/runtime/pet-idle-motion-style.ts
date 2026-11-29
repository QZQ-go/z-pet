import type { PetIdleAnimationPolicy } from "./pet-performance-profile";

export type PetIdleMotionStyle = "sway" | "vertical";

export function normalizePetIdleMotionStyle(value: unknown): PetIdleMotionStyle {
	return value === "vertical" ? "vertical" : "sway";
}

export function resolvePetIdleAnimationPolicy(
	policy: PetIdleAnimationPolicy,
	style: PetIdleMotionStyle | undefined,
): PetIdleAnimationPolicy {
	return style === "vertical" ? { ...policy, rotateDeg: 0 } : policy;
}
