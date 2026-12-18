import type {
	PetIdleAnimationExperiment,
	PetPerformanceProfile,
} from "../runtime/pet-performance-profile";
import type { PetIdleAnimationRenderer } from "../runtime/pet-idle-animation-driver";

export function resolveMainPetIdleAnimationRenderer(
	profile: PetPerformanceProfile,
	idleExperiment: PetIdleAnimationExperiment | undefined,
	isOverlayWindow: boolean,
): PetIdleAnimationRenderer {
	return profile.platform === "mac"
		&& profile.powerMode === "default"
		&& !idleExperiment
		&& !isOverlayWindow
		? "waapi"
		: "raf";
}
