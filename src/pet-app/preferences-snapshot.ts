import type { PetAppearanceConfig } from "../pet-appearance";
import {
	applySavedAppearanceSources,
	createSuiteScopedAppearanceSources,
} from "../state/pet-appearance-preferences";
import { createAlphaHitTester, type PetHitTester } from "../runtime/pet-hit-test";
import type { PetRuntime } from "../runtime/pet-runtime";
import type { PetRuntimeRestConfig } from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import type { PetPreferences } from "../state/pet-preferences";
import { clampPetScale } from "../state/pet-preferences";
import type { createPetImageManager } from "../asset-store/pet-image-manager";
import {
	createPetRuntimeProjection,
	type PetRuntimeProjection,
} from "./runtime-projection";
import { syncPetRuntimePreferences } from "./runtime-preferences";
import type { SyncPetWindowLayoutOptions } from "./window-layout-sync";

type PetImageManager = ReturnType<typeof createPetImageManager>;

interface CreatePetAppPreferencesSnapshotControllerOptions {
	baseAppearance: PetAppearanceConfig;
	initialPreferences: PetPreferences;
	imageManager: PetImageManager;
	providedHitTester?: PetHitTester;
	runtime: PetRuntime;
	maxPetScale: number;
	getCurrentPetScale: () => number;
	getCurrentMode: () => PetMode;
	isResizeEditing: () => boolean;
	applyPetScale: (scale: number) => void;
	refreshVisualBounds: (mode?: PetMode) => void;
	syncWindowLayout: (options: SyncPetWindowLayoutOptions) => void;
}

export interface PetAppPreferencesSnapshotController {
	getActiveAppearance(): PetAppearanceConfig;
	getActiveRuntimeProjection(): PetRuntimeProjection;
	getActiveRestConfig(): PetRuntimeRestConfig;
	getActiveHitTester(): PetHitTester;
	applySnapshot(nextPreferences: PetPreferences): void;
}

function createRuntimeProjection(preferences: PetPreferences): PetRuntimeProjection {
	return createPetRuntimeProjection({
		appearanceSources: preferences.appearanceSources,
		actionEditorActionGroupSettings:
			preferences.actionEditorActionGroupSettings,
		createdActionGroups: preferences.createdActionGroups,
		actionGroups: preferences.actionGroups,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
	});
}

export function createPetAppPreferencesSnapshotController({
	baseAppearance,
	initialPreferences,
	imageManager,
	providedHitTester,
	runtime,
	maxPetScale,
	getCurrentPetScale,
	getCurrentMode,
	isResizeEditing,
	applyPetScale,
	refreshVisualBounds,
	syncWindowLayout,
}: CreatePetAppPreferencesSnapshotControllerOptions): PetAppPreferencesSnapshotController {
	let activeRuntimeProjection = createRuntimeProjection(initialPreferences);
	let activeRestConfig = { ...initialPreferences.restConfig };
	let activeAppearanceSources = createSuiteScopedAppearanceSources({
		appearanceSources: initialPreferences.appearanceSources,
		suiteLibrary: initialPreferences.suiteLibrary,
	});
	let activeAppearance = applySavedAppearanceSources(
		baseAppearance,
		activeAppearanceSources,
	);
	let activeHitTester =
		providedHitTester ??
		createAlphaHitTester({
			resolveSnapshot: (slot) => imageManager.resolveSnapshot(slot),
		});

	function refreshHitTester(): void {
		if (providedHitTester) {
			return;
		}

		activeHitTester = createAlphaHitTester({
			resolveSnapshot: (slot) => imageManager.resolveSnapshot(slot),
		});
	}

	function applySnapshot(nextPreferences: PetPreferences): void {
		const previousRestConfig = activeRestConfig;
		activeRestConfig = { ...nextPreferences.restConfig };
		activeAppearanceSources = createSuiteScopedAppearanceSources({
			appearanceSources: nextPreferences.appearanceSources,
			suiteLibrary: nextPreferences.suiteLibrary,
		});
		activeRuntimeProjection = createRuntimeProjection(nextPreferences);
		const nextAppearance = applySavedAppearanceSources(
			baseAppearance,
			activeAppearanceSources,
		);

		activeAppearance = nextAppearance;
		imageManager.updateAppearance(nextAppearance);
		refreshHitTester();

		syncPetRuntimePreferences({
			runtime,
			previousRestConfig,
			nextPreferences,
			nextAppearance,
			runtimeProjection: activeRuntimeProjection,
		});
		refreshVisualBounds(getCurrentMode());

		const nextScale = clampPetScale(nextPreferences.petScale, {
			max: maxPetScale,
		});
		if (isResizeEditing()) {
			return;
		}

		if (Math.abs(nextScale - getCurrentPetScale()) > 0.0001) {
			applyPetScale(nextScale);
			syncWindowLayout({
				petScale: nextScale,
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
		getActiveRestConfig() {
			return activeRestConfig;
		},
		getActiveHitTester() {
			return activeHitTester;
		},
		applySnapshot,
	};
}
