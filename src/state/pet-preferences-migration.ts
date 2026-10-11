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
  const suiteLibrary = attachLegacyGalleryItemsToSuites(
    sanitizeSuiteLibrary(preferences.suiteLibrary, fallbackSuite, preferences.installedAssetRegistry),
    legacyGalleryItems,
  );

  return {
    ...projectPreferencesFromSuiteLibrary(suiteLibrary, localAppState),
    performancePowerMode: sanitizePerformancePowerMode(preferences.performancePowerMode),
    rendererPreference: sanitizeRendererPreference(preferences.rendererPreference),
    themePreference: sanitizeThemePreference(preferences.themePreference),
  };
}
