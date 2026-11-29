import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { createPetImageManager } from "../asset-store/pet-image-manager";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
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
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";

type PetImageManager = ReturnType<typeof createPetImageManager>;

/** 主窗口偏好初始化失败：不静默退回 localStorage，由挂载层显示失败表面。 */
export class PetAppPreferencesBootstrapError extends Error {
	constructor(readonly status: string) {
		super(`preferences bootstrap failed: ${status}`);
		this.name = "PetAppPreferencesBootstrapError";
	}
}

export interface CreatePetAppInitialMountStateOptions {
	appearance: PetAppearanceConfig;
	storage?: Storage;
	installedAssetRegistry?: InstalledAssetRegistry;
}

export interface PetAppInitialMountState {
	preferencesService: PetPreferencesRepositoryService;
	preferencesOperations: PetPreferencesOperations;
	initialPreferences: PetPreferences;
	state: PetState;
	maxPetScale: number;
	shouldDeferNativeResizeCorrection: boolean;
	configuredPetScale: number;
	initialEffectivePetScale: number;
	initialPetScale: number;
	initialRuntimeProjection: PetRuntimeProjection;
	activeImageManager: PetImageManager;
	savedWindowPosition: PetPreferences["localAppState"]["petWindowPosition"];
	initialAsset: ReturnType<PetImageManager["resolveSnapshot"]>;
}

export async function createPetAppInitialMountState({
	appearance,
	storage,
	installedAssetRegistry,
}: CreatePetAppInitialMountStateOptions): Promise<PetAppInitialMountState> {
	const preferencesStorage = resolvePetAppPreferencesStorage(storage);

	// Tauri 桌面使用用户 profile 的 canonical 数据；测试注入 storage 或纯浏览器开发
	// 使用显式 browser-sandbox（不是桌面数据事实源）。
	const bootstrap = await bootstrapPetPreferences({
		installedAssetRegistry,
		...(storage || !isTauriRuntime()
			? {
					repository: createBrowserSandboxPreferencesRepository({
						storage: preferencesStorage as Pick<
							Storage,
							"getItem" | "setItem" | "removeItem"
						>,
					}),
				}
			: {}),
	});

	if (bootstrap.status !== "ready") {
		throw new PetAppPreferencesBootstrapError(bootstrap.status);
	}

	const { service: preferencesService, operations: preferencesOperations } = bootstrap;
	const initialPreferences = preferencesService.getSnapshot()!;
	const state = createPetState();
	const maxPetScale = resolveMaxPetScaleForScreenHeight(
		window.screen?.availHeight ?? 0,
		undefined,
		window.screen?.availWidth,
	);
	const shouldDeferNativeResizeCorrection = isWindowsTauriRuntime();
	const configuredPetScale = initialPreferences.petScale;
	const initialEffectivePetScale = clampPetScale(configuredPetScale, {
		max: maxPetScale,
	});
	const { appearance: initialAppearance } = createPetAppAppearanceSnapshotFromPreferences({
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
		preferencesService,
		preferencesOperations,
		initialPreferences,
		state,
		maxPetScale,
		shouldDeferNativeResizeCorrection,
		configuredPetScale,
		initialEffectivePetScale,
		initialPetScale: initialEffectivePetScale,
		initialRuntimeProjection,
		activeImageManager,
		savedWindowPosition,
		initialAsset,
	};
}
