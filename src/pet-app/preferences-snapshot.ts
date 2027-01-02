import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { clipPageVersions } from "./runtime-clip-source";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetResolvedAppearanceSnapshot } from "../asset-store/pet-image-manager";
import { createAlphaHitTester, type PetHitTester } from "../runtime/pet-hit-test";
import type { PetRuntime } from "../runtime/pet-runtime";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetSchedulerConfig } from "../runtime/pet-runtime-contract";
import type { PetMode } from "../runtime/pet-state";
import type { PetPreferences } from "../state/pet-preferences";
import { clampPetScale } from "../state/pet-preferences";
import { stableStringifyForPreferencesFingerprint } from "../state/pet-preferences-repository";
import { createSuiteScopedAppearanceSources } from "../state/pet-appearance-preferences";
import type { createPetImageManager } from "../asset-store/pet-image-manager";
import {
	createPetRuntimeProjectionFromPreferences,
	type PetRuntimeProjection,
} from "./runtime-projection";
import { syncPetRuntimePreferences } from "./runtime-preferences";
import { resolvePetRuntimeSchedulerConfig } from "../state/pet-preferences-projection";
import { createPetAppAppearanceSnapshotFromPreferences } from "./appearance-snapshot";
import { resolvePetTouchBouncePreferences } from "../state/pet-touch-bounce-preferences";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import { resolveSuiteIdleMotionStyle } from "../state/pet-builtin-idle-motion";

type PetImageManager = ReturnType<typeof createPetImageManager>;

interface CreatePetAppPreferencesSnapshotControllerOptions {
	baseAppearance: PetAppearanceConfig;
	initialPreferences: PetPreferences;
	installedAssetRegistry?: InstalledAssetRegistry;
	imageManager: PetImageManager;
	providedHitTester?: PetHitTester;
	runtime: PetRuntime;
	resolvePerformanceProfile: (preferences: PetPreferences) => PetPerformanceProfile;
	syncPerformanceProfile: (profile: PetPerformanceProfile) => void;
	maxPetScale: number;
	getCurrentEffectivePetScale: () => number;
	getCurrentMode: () => PetMode;
	isResizeEditing: () => boolean;
	onPetScaleChange: (scale: number) => void;
	refreshVisualBounds: (mode?: PetMode) => void;
	refreshVisualCalibration?: () => void;
	getVisualCalibrationKey?: (snapshot: PetResolvedAppearanceSnapshot) => string;
}

export interface PetAppPreferencesSnapshotController {
	getActiveRuntimeProjection(): PetRuntimeProjection;
	getActiveSchedulerConfig(): PetSchedulerConfig;
	getActiveHitTester(): PetHitTester;
	applySnapshot(nextPreferences: PetPreferences): void;
}

export function createPetAppPreferencesSnapshotController({
	baseAppearance,
	initialPreferences,
	installedAssetRegistry,
	imageManager,
	providedHitTester,
	runtime,
	resolvePerformanceProfile,
	syncPerformanceProfile,
	maxPetScale,
	getCurrentEffectivePetScale,
	getCurrentMode,
	isResizeEditing,
	onPetScaleChange,
	refreshVisualBounds,
	refreshVisualCalibration,
	getVisualCalibrationKey = (snapshot) =>
		stableStringifyForPreferencesFingerprint(snapshot.src),
}: CreatePetAppPreferencesSnapshotControllerOptions): PetAppPreferencesSnapshotController {
	let activeRuntimeProjection =
		createPetRuntimeProjectionFromPreferences(initialPreferences, {installedAssetRegistry});
	let activeSchedulerConfig = resolvePetRuntimeSchedulerConfig(initialPreferences);
	let activeHitTester =
		providedHitTester ??
		createAlphaHitTester({
			resolveSnapshot: (slot) => imageManager.resolveSnapshot(slot),
		});
	let activePerformanceProfile = resolvePerformanceProfile(initialPreferences);
	let runtimeSnapshotGeneration = 0;
	let activeRuntimeProjectionKey = createRuntimeProjectionKey(initialPreferences);
	let activeAppearanceSourcesKey = createAppearanceSourcesKey(initialPreferences);
	let activeAppearance = imageManager.getAppearance();
	let activeAppearanceKey = stableStringifyForPreferencesFingerprint(activeAppearance);
	let activeVisualCalibrationKey = getVisualCalibrationKey(
		imageManager.resolveSnapshot("idle"),
	);
	let activePerformancePowerMode = initialPreferences.performancePowerMode;
	let activeTouchBounce = resolvePetTouchBouncePreferences(initialPreferences);
	let activeDividerPercent = initialPreferences.dividerPercent;
	let activePetScale = initialPreferences.petScale;
	let activeIdleMotionStyle = resolveSuiteIdleMotionStyle(getActiveSuite(initialPreferences), initialPreferences);

	function createRuntimeProjectionKey(preferences: PetPreferences): string {
		const activeSuite = preferences.suiteLibrary.suites.find(
			(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
		) ?? preferences.suiteLibrary.suites[0];

		return stableStringifyForPreferencesFingerprint({
			appearanceSources: preferences.appearanceSources,
			actionEditorActionGroupSettings: preferences.actionEditorActionGroupSettings,
			actionGroups: preferences.actionGroups,
			actionGroupsV2: preferences.actionGroupsV2,
			actionTemplates: preferences.actionTemplates,
			actionRoutes: preferences.actionRoutes,
			createdActionGroups: preferences.createdActionGroups,
			actionGroupMaterialPools: preferences.actionGroupMaterialPools,
			removedActionEditorActionGroupIds:
				preferences.removedActionEditorActionGroupIds,
			triggerBindings: preferences.triggerBindings,
			activeSuite: activeSuite
				? {
						id: activeSuite.id,
						clips: activeSuite.clips,
						pages: clipPageVersions(activeSuite.clips, installedAssetRegistry),
						provenance: activeSuite.provenance,
						appearanceRefs: activeSuite.appearanceRefs,
						actionRoutes: activeSuite.actionRoutes,
						speechPose: activeSuite.speechPose,
						actionTemplates: activeSuite.actionTemplates,
					}
				: undefined,
		});
	}

	function createAppearanceSourcesKey(preferences: PetPreferences): string {
		return stableStringifyForPreferencesFingerprint(
			createSuiteScopedAppearanceSources({
				appearanceSources: preferences.appearanceSources,
				suiteLibrary: preferences.suiteLibrary,
			}),
		);
	}

	function applySnapshot(nextPreferences: PetPreferences): void {
		const nextTouchBounce = resolvePetTouchBouncePreferences(nextPreferences);
		const touchBounceChanged = nextTouchBounce.strengthPercent !== activeTouchBounce.strengthPercent
			|| nextTouchBounce.durationMs !== activeTouchBounce.durationMs;
		activeTouchBounce = nextTouchBounce;
		const nextSchedulerConfig = resolvePetRuntimeSchedulerConfig(nextPreferences);
		const schedulerChanged = activeSchedulerConfig.freeActivityDelayMs !== nextSchedulerConfig.freeActivityDelayMs
			|| activeSchedulerConfig.freeActivityDelayJitterMs !== nextSchedulerConfig.freeActivityDelayJitterMs;
		if (schedulerChanged) {
			activeSchedulerConfig = { ...nextSchedulerConfig };
		}

		const nextRuntimeProjectionKey = createRuntimeProjectionKey(nextPreferences);
		const runtimeProjectionChanged = nextRuntimeProjectionKey !== activeRuntimeProjectionKey;
		if (runtimeProjectionChanged) {
			activeRuntimeProjection =
				createPetRuntimeProjectionFromPreferences(nextPreferences, {installedAssetRegistry});
			activeRuntimeProjectionKey = nextRuntimeProjectionKey;
		}

		const nextAppearanceSourcesKey = createAppearanceSourcesKey(nextPreferences);
		const appearanceSourcesChanged = nextAppearanceSourcesKey !== activeAppearanceSourcesKey;
		if (appearanceSourcesChanged) {
			const nextAppearance = createPetAppAppearanceSnapshotFromPreferences({
				baseAppearance,
				preferences: nextPreferences,
			}).appearance;
			const nextAppearanceKey = stableStringifyForPreferencesFingerprint(nextAppearance);
			activeAppearanceSourcesKey = nextAppearanceSourcesKey;
			if (nextAppearanceKey !== activeAppearanceKey) {
				imageManager.updateAppearance(nextAppearance);
				activeAppearance = nextAppearance;
				activeAppearanceKey = nextAppearanceKey;
			}
		}
		const nextVisualCalibrationKey = getVisualCalibrationKey(
			imageManager.resolveSnapshot("idle"),
		);
		const visualCalibrationChanged = nextVisualCalibrationKey !== activeVisualCalibrationKey;
		if (visualCalibrationChanged) {
			activeVisualCalibrationKey = nextVisualCalibrationKey;
			refreshVisualCalibration?.();
		}

		const powerModeChanged = nextPreferences.performancePowerMode !== activePerformancePowerMode;
		if (powerModeChanged) {
			activePerformancePowerMode = nextPreferences.performancePowerMode;
			const nextPerformanceProfile = resolvePerformanceProfile(nextPreferences);
			if (nextPerformanceProfile.powerMode !== activePerformanceProfile.powerMode) {
				activePerformanceProfile = nextPerformanceProfile;
				syncPerformanceProfile(nextPerformanceProfile);
				runtime.setPerformanceProfile(nextPerformanceProfile);
			}
		}
		const nextIdleMotionStyle = resolveSuiteIdleMotionStyle(getActiveSuite(nextPreferences), nextPreferences);
		// The projection key covers the action and clip data, including both
		// duration overrides. Compare the remaining runtime settings separately.
		const touchBounceOnly = touchBounceChanged
			&& !runtimeProjectionChanged
			&& !appearanceSourcesChanged
			&& !visualCalibrationChanged
			&& !schedulerChanged
			&& !powerModeChanged
			&& nextIdleMotionStyle === activeIdleMotionStyle
			&& nextPreferences.dividerPercent === activeDividerPercent
			&& nextPreferences.petScale === activePetScale;
		activeIdleMotionStyle = nextIdleMotionStyle;
		activeDividerPercent = nextPreferences.dividerPercent;
		activePetScale = nextPreferences.petScale;

		syncPetRuntimePreferences({
			runtime,
			nextPreferences,
			nextAppearance: activeAppearance,
			runtimeProjection: activeRuntimeProjection,
			generation: ++runtimeSnapshotGeneration,
			schedulerConfig: activeSchedulerConfig,
			idleMotionStyle: activeIdleMotionStyle,
			touchBounce: activeTouchBounce,
			touchBounceOnly,
		});
		if (runtimeProjectionChanged || appearanceSourcesChanged || visualCalibrationChanged) {
			refreshVisualBounds(getCurrentMode());
		}

		const nextEffectivePetScale = clampPetScale(nextPreferences.petScale, {
			max: maxPetScale,
		});
		if (isResizeEditing()) {
			return;
		}

		if (Math.abs(nextEffectivePetScale - getCurrentEffectivePetScale()) > 0.0001) {
			onPetScaleChange(nextEffectivePetScale);
		}
	}

	return {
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
