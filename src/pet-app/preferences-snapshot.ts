import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { createAlphaHitTester, type PetHitTester } from "../runtime/pet-hit-test";
import type { PetRuntime } from "../runtime/pet-runtime";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import { DEFAULT_PET_SCHEDULER_CONFIG, type PetSchedulerConfig } from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import type { PetPreferences } from "../state/pet-preferences";
import { clampPetScale } from "../state/pet-preferences";
import type { createPetImageManager } from "../asset-store/pet-image-manager";
import {
	createPetRuntimeProjectionFromPreferences,
	type PetRuntimeProjection,
} from "./runtime-projection";
import { syncPetRuntimePreferences } from "./runtime-preferences";
import type { SyncPetWindowLayoutOptions } from "./window-layout-sync";
import { createPetAppAppearanceSnapshotFromPreferences } from "./appearance-snapshot";

type PetImageManager = ReturnType<typeof createPetImageManager>;

interface CreatePetAppPreferencesSnapshotControllerOptions {
	baseAppearance: PetAppearanceConfig;
	initialPreferences: PetPreferences;
	imageManager: PetImageManager;
	providedHitTester?: PetHitTester;
	runtime: PetRuntime;
	resolvePerformanceProfile: (preferences: PetPreferences) => PetPerformanceProfile;
	syncPerformanceProfile: (profile: PetPerformanceProfile) => void;
	maxPetScale: number;
	getCurrentEffectivePetScale: () => number;
	getCurrentMode: () => PetMode;
	isResizeEditing: () => boolean;
	applyPetScale: (scale: number, options?: { resizeLayoutActive?: boolean }) => void;
	refreshVisualBounds: (mode?: PetMode) => void;
	syncWindowLayout: (options: SyncPetWindowLayoutOptions) => void;
}

export interface PetAppPreferencesSnapshotController {
	getActiveAppearance(): PetAppearanceConfig;
	getActiveRuntimeProjection(): PetRuntimeProjection;
	getActiveSchedulerConfig(): PetSchedulerConfig;
	getActiveHitTester(): PetHitTester;
	applySnapshot(nextPreferences: PetPreferences): void;
}

export function createPetAppPreferencesSnapshotController({
	baseAppearance,
	initialPreferences,
	imageManager,
	providedHitTester,
	runtime,
	resolvePerformanceProfile,
	syncPerformanceProfile,
	maxPetScale,
	getCurrentEffectivePetScale,
	getCurrentMode,
	isResizeEditing,
	applyPetScale,
	refreshVisualBounds,
	syncWindowLayout,
}: CreatePetAppPreferencesSnapshotControllerOptions): PetAppPreferencesSnapshotController {
	let activeRuntimeProjection =
		createPetRuntimeProjectionFromPreferences(initialPreferences);
	let activeSchedulerConfig = { ...(initialPreferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) };
	let activeAppearance = createPetAppAppearanceSnapshotFromPreferences({
		baseAppearance,
		preferences: initialPreferences,
	}).appearance;
	let activeHitTester =
		providedHitTester ??
		createAlphaHitTester({
			resolveSnapshot: (slot) => imageManager.resolveSnapshot(slot),
		});
	let activePerformanceProfile = resolvePerformanceProfile(initialPreferences);

	function refreshHitTester(): void {
		if (providedHitTester) {
			return;
		}

		activeHitTester = createAlphaHitTester({
			resolveSnapshot: (slot) => imageManager.resolveSnapshot(slot),
		});
	}

	function applySnapshot(nextPreferences: PetPreferences): void {
		const previousSchedulerConfig = activeSchedulerConfig;
		activeSchedulerConfig = { ...(nextPreferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG) };
		activeRuntimeProjection =
			createPetRuntimeProjectionFromPreferences(nextPreferences);
		const nextPerformanceProfile = resolvePerformanceProfile(nextPreferences);
		const nextAppearance = createPetAppAppearanceSnapshotFromPreferences({
			baseAppearance,
			preferences: nextPreferences,
		}).appearance;

		activeAppearance = nextAppearance;
		imageManager.updateAppearance(nextAppearance);
		refreshHitTester();

		if (nextPerformanceProfile.powerMode !== activePerformanceProfile.powerMode) {
			activePerformanceProfile = nextPerformanceProfile;
			syncPerformanceProfile(nextPerformanceProfile);
			runtime.setPerformanceProfile(nextPerformanceProfile);
		}

		syncPetRuntimePreferences({
			runtime,
			previousSchedulerConfig,
			nextPreferences,
			nextAppearance,
			runtimeProjection: activeRuntimeProjection,
		});
		refreshVisualBounds(getCurrentMode());

		const nextEffectivePetScale = clampPetScale(nextPreferences.petScale, {
			max: maxPetScale,
		});
		if (isResizeEditing()) {
			return;
		}

		if (Math.abs(nextEffectivePetScale - getCurrentEffectivePetScale()) > 0.0001) {
			applyPetScale(nextEffectivePetScale);
			syncWindowLayout({
				petScale: nextEffectivePetScale,
				isEditing: false,
				wasEditing: false,
				activeResizeCorner: null,
			});
		}
	}

	return {
		getActiveAppearance() {
			return activeAppearance;
		},
		getActiveRuntimeProjection() {
			return activeRuntimeProjection;
		},
		getActiveSchedulerConfig() {
			return activeSchedulerConfig;
		},
		getActiveHitTester() {
			return activeHitTester;
		},
		applySnapshot,
	};
}
