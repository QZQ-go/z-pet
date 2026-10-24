import {
  clampDividerPercent,
  clampPetScale,
  sanitizeGalleryItems,
  sanitizeGallerySystemItemNames,
  sanitizePerformancePowerMode,
  sanitizeRendererPreference,
  sanitizeThemePreference,
} from './pet-preferences-sanitizers';
import {
  projectPreferencesFromSuiteLibrary,
  sanitizeLocalAppState,
} from './pet-preferences-projection';
import {
  attachLegacyGalleryItemsToSuites,
  createFallbackSuite,
  sanitizeSuiteLibrary,
  type PetPreferencesCandidate,
} from './pet-preferences-suite-library';
import type {
  PetPreferences,
} from './pet-preferences-types';
import { normalizeSuiteGalleryCatalog } from './pet-suite-asset-catalog';

/**
 * 候选是否已经拥有真正的套组库。空 `suiteLibrary`（`{}`、`{ suites: [] }` 或
 * 全部条目无效）仍属 pre-suite-library 形态：此时顶层 galleryItems 是唯一事实源，
 * 迁移进默认套组不会造成跨套组泄漏。
 */
function hasSuiteLibraryCandidate(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const suites = (value as { suites?: unknown }).suites;
  return Array.isArray(suites) && suites.some((entry) => (
    typeof entry === 'object'
    && entry !== null
    && typeof (entry as { id?: unknown }).id === 'string'
    && (entry as { id: string }).id.trim().length > 0
  ));
}

export function sanitizePetPreferences(preferences: PetPreferencesCandidate): PetPreferences {
  const fallbackSuite = createFallbackSuite(preferences);
  const localAppState = sanitizeLocalAppState(preferences.localAppState, {
    petScale: clampPetScale(preferences.petScale),
    galleryItems: sanitizeGalleryItems(preferences.galleryItems),
    gallerySystemItemNames: sanitizeGallerySystemItemNames(preferences.gallerySystemItemNames),
    dividerPercent: clampDividerPercent(preferences.dividerPercent),
  });
  const legacyGalleryItems = [
    ...sanitizeGalleryItems(preferences.galleryItems),
    ...localAppState.galleryItems,
  ];
  const suiteLibraryWithLegacyGallery = attachLegacyGalleryItemsToSuites(
    sanitizeSuiteLibrary(preferences.suiteLibrary, fallbackSuite, preferences.installedAssetRegistry),
    legacyGalleryItems,
    {
      // 只有真正的 pre-suite-library 旧数据（候选没有 suiteLibrary）才允许把无主
      // 条目归给默认套组；已有套组库时顶层 galleryItems 只是投影，不能反向注入。
      allowUnlabeledItemsForDefaultSuite: !hasSuiteLibraryCandidate(preferences.suiteLibrary),
    },
  );
  const suiteLibrary = {
    ...suiteLibraryWithLegacyGallery,
    suites: suiteLibraryWithLegacyGallery.suites.map((suite) => {
      const normalized = normalizeSuiteGalleryCatalog(suite, {
        installedAssetRegistry: preferences.installedAssetRegistry,
      });
      return normalized.changed ? { ...suite, galleryItems: normalized.galleryItems } : suite;
    }),
  };

  return {
    ...projectPreferencesFromSuiteLibrary(suiteLibrary, localAppState),
    performancePowerMode: sanitizePerformancePowerMode(preferences.performancePowerMode),
    rendererPreference: sanitizeRendererPreference(preferences.rendererPreference),
    themePreference: sanitizeThemePreference(preferences.themePreference),
  };
}
