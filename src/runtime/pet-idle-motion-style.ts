import type { PetIdleAnimationPolicy } from "./pet-performance-profile";

export type PetIdleMotionStyle = "sway" | "vertical";

export function normalizePetIdleMotionStyle(value: unknown): PetIdleMotionStyle {
	return value === "vertical" ? "vertical" : "sway";
}

/**
 * Only an explicit known style reads as a stored choice. A missing field and an
 * unknown value both mean "never chosen" and still play sway at runtime.
 */
export function sanitizePetIdleMotionStyle(value: unknown): PetIdleMotionStyle | undefined {
	return value === "sway" || value === "vertical" ? value : undefined;
}

export function resolvePetIdleAnimationPolicy(
	policy: PetIdleAnimationPolicy,
	style: PetIdleMotionStyle | undefined,
	targetFps?: number | null,
): PetIdleAnimationPolicy {
	const selectedPolicy = targetFps ? { ...policy, targetFps } : policy;
	return style === "vertical" ? { ...selectedPolicy, rotateDeg: 0 } : selectedPolicy;
}
