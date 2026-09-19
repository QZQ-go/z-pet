import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { createPetImageManager } from "../asset-store/pet-image-manager";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import { createAppearancePreviewSources } from "../state/pet-appearance-preferences";
import {
	clampPetScale,
	type PetPreferences,
} from "../state/pet-preferences";
import {
	createPetState,
	type PetState,
} from "../runtime/pet-state";
import { createPetAppAppearanceSnapshotFromPreferences } from "./appearance-snapshot";
import type { PetAppAppearanceSnapshot } from "./appearance-snapshot";
import {
	resolveMaxPetScaleForScreenHeight,
	resolvePetWindowLayout,
} from "./layout";
import { resolvePetAppPreferencesStorage } from "./preferences-storage";
import { isTauriRuntime, isWindowsTauriRuntime } from "./runtime-environment";
import {
	createPetRuntimeProjectionFromPreferences,
	type PetRuntimeProjection,
} from "./runtime-projection";
import { isPetWindowPositionVisibleOnCurrentScreen } from "./window-layout";

type PetAppPreferencesStorage = ReturnType<
	typeof resolvePetAppPreferencesStorage
>;
type PetImageManager = ReturnType<typeof createPetImageManager>;

export interface CreatePetAppInitialMountStateOptions {
	appearance: PetAppearanceConfig;
	storage?: Storage;
	installedAssetRegistry?: InstalledAssetRegistry;
}

export interface PetAppInitialMountState {
	preferencesStorage: PetAppPreferencesStorage;
	preferencesService: PetPreferencesService;
	initialPreferences: PetPreferences;
	state: PetState;
	maxPetScale: number;
	shouldDeferNativeResizeCorrection: boolean;
	configuredPetScale: number;
	initialEffectivePetScale: number;
	initialPetScale: number;
	initialRuntimeProjection: PetRuntimeProjection;
	initialAppearance: PetAppAppearanceSnapshot["appearance"];
	initialAppearanceSources: PetAppAppearanceSnapshot["appearanceSources"];
	activeImageManager: PetImageManager;
	savedWindowPosition: PetPreferences["localAppState"]["petWindowPosition"];
	initialAsset: ReturnType<PetImageManager["resolveSnapshot"]>;
}

export function createPetAppInitialMountState({
	appearance,
	storage,
	installedAssetRegistry,
}: CreatePetAppInitialMountStateOptions): PetAppInitialMountState {
	const preferencesStorage = resolvePetAppPreferencesStorage(storage);
	const preferencesService = createPetPreferencesService({
		installedAssetRegistry,
		storage: preferencesStorage,
	});
	const initialPreferences = preferencesService.getSnapshot();
	const state = createPetState();
	const maxPetScale = resolveMaxPetScaleForScreenHeight(
		window.screen?.availHeight ?? 0,
	);
	const shouldDeferNativeResizeCorrection = isWindowsTauriRuntime();
	const configuredPetScale = initialPreferences.petScale;
	const initialEffectivePetScale = clampPetScale(configuredPetScale, {
		max: maxPetScale,
	});
	const {
		appearance: initialAppearance,
		appearanceSources: initialAppearanceSources,
	} = createPetAppAppearanceSnapshotFromPreferences({
		baseAppearance: appearance,
		preferences: initialPreferences,
	});
	const initialRuntimeProjection =
		createPetRuntimeProjectionFromPreferences(initialPreferences, {
			appearanceSources: createAppearancePreviewSources(initialAppearance),
		});
	const activeImageManager = createPetImageManager({
		appearance: initialAppearance,
	});
	const savedWindowPosition =
		initialPreferences.localAppState.petWindowPosition &&
		(isTauriRuntime() ||
			isPetWindowPositionVisibleOnCurrentScreen(
				initialPreferences.localAppState.petWindowPosition,
				resolvePetWindowLayout(initialEffectivePetScale, false),
			))
			? initialPreferences.localAppState.petWindowPosition
			: undefined;
	const initialAsset = activeImageManager.resolveSnapshot(state.mode);

	return {
		preferencesStorage,
		preferencesService,
		initialPreferences,
		state,
		maxPetScale,
		shouldDeferNativeResizeCorrection,
		configuredPetScale,
		initialEffectivePetScale,
		initialPetScale: initialEffectivePetScale,
		initialRuntimeProjection,
		initialAppearance,
		initialAppearanceSources,
		activeImageManager,
		savedWindowPosition,
		initialAsset,
	};
}
