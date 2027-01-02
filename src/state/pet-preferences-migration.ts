import { isBuiltinPetSuiteId } from './pet-suite-policy';
import { sanitizeSuite } from '../suite/pet-suite-normalization';
import {
  clampDividerPercent,
  clampPetScale,
  clampReplyBubbleDurationSeconds,
  clampFreeActivityIntervalSeconds,
  sanitizeGlobalShortcuts,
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
  arePetRecommendationsDismissed,
  attachLegacyGalleryItemsToSuites,
  sanitizeSuiteLibrary,
  type PetPreferencesCandidate,
} from './pet-preferences-suite-library';
import {
  DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS,
  type PetPreferences,
} from './pet-preferences-types';
import { normalizeSuiteGalleryCatalog } from './pet-suite-asset-catalog';
import { sanitizeFreeActivityLineChancePercent, sanitizePetInteractions } from './pet-interaction-settings';
import { sanitizeBuiltinIdleMotionOverride } from './pet-builtin-idle-motion';
import { sanitizeStoredPetTouchBouncePreferences } from './pet-touch-bounce-preferences';

/** Whole-package replacement starts from the suite library, with no legacy input to migrate. */
export function sanitizeSuitePackageReplacementPreferences(
  preferences: PetPreferences,
  installedAssetRegistry?: PetPreferencesCandidate['installedAssetRegistry'],
): PetPreferences {
  return sanitizePetPreferences({
    suiteLibrary: preferences.suiteLibrary,
    suiteRecoverySlots: preferences.suiteRecoverySlots,
    suiteRecoveryCorruptSuiteIds: preferences.suiteRecoveryCorruptSuiteIds,
    localAppState: { ...preferences.localAppState, galleryItems: [] },
    galleryItems: [],
    performancePowerMode: preferences.performancePowerMode,
    rendererPreference: preferences.rendererPreference,
    themePreference: preferences.themePreference,
    replyBubbleDurationSeconds: preferences.replyBubbleDurationSeconds,
    freeActivityIntervalSeconds: preferences.freeActivityIntervalSeconds,
    touchBounceStrengthPercent: preferences.touchBounceStrengthPercent,
    touchBounceDurationMs: preferences.touchBounceDurationMs,
    actionLinesEnabled: preferences.actionLinesEnabled,
    freeActivityLineChancePercent: preferences.freeActivityLineChancePercent,
    petInteractions: preferences.petInteractions,
    builtinIdleMotionOverride: preferences.builtinIdleMotionOverride,
    petRecommendationsDismissed: preferences.petRecommendationsDismissed,
    globalShortcuts: preferences.globalShortcuts,
    installedAssetRegistry,
  });
}

/** Apply interval compatibility to a canonical snapshot without replacing its suite data. */
export function resolveFreeActivityIntervalSeconds(preferences: PetPreferences): number {
  const value = preferences.freeActivityIntervalSeconds;
  return typeof value === 'number' && Number.isFinite(value)
    ? clampFreeActivityIntervalSeconds(value)
    : sanitizePetPreferences(preferences).freeActivityIntervalSeconds;
}

export function sanitizePetPreferences(preferences: PetPreferencesCandidate): PetPreferences {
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
    sanitizeSuiteLibrary(preferences.suiteLibrary, preferences.installedAssetRegistry),
    legacyGalleryItems,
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
  const recoveryState = sanitizeSuiteRecoverySlots(
    preferences.suiteRecoverySlots,
    suiteLibrary.suites,
    preferences.installedAssetRegistry,
  );
  const suiteRecoveryCorruptSuiteIds = [
    ...new Set([
      ...recoveryState.corruptSuiteIds,
      ...(Array.isArray(preferences.suiteRecoveryCorruptSuiteIds)
        ? preferences.suiteRecoveryCorruptSuiteIds.filter((id): id is string => typeof id === 'string' && id.length <= 160)
        : []),
    ]),
  ].filter((id) => !isBuiltinPetSuiteId(id) && suiteLibrary.suites.some((suite) => suite.id === id)).slice(0, 500);

  const projected = projectPreferencesFromSuiteLibrary(suiteLibrary, localAppState);
  const migratedIntervalSeconds = projected.schedulerConfig
    ? Math.round(projected.schedulerConfig.freeActivityDelayMs / 1_000)
    : DEFAULT_FREE_ACTIVITY_INTERVAL_SECONDS;
  const builtinIdleMotionOverride = sanitizeBuiltinIdleMotionOverride(preferences.builtinIdleMotionOverride);

  return {
    ...projected,
    ...sanitizeStoredPetTouchBouncePreferences(preferences),
    suiteRecoverySlots: recoveryState.slots,
    suiteRecoveryCorruptSuiteIds,
    performancePowerMode: sanitizePerformancePowerMode(preferences.performancePowerMode),
    rendererPreference: sanitizeRendererPreference(preferences.rendererPreference),
    themePreference: sanitizeThemePreference(preferences.themePreference),
    replyBubbleDurationSeconds: clampReplyBubbleDurationSeconds(preferences.replyBubbleDurationSeconds),
    freeActivityIntervalSeconds: clampFreeActivityIntervalSeconds(
      preferences.freeActivityIntervalSeconds,
      migratedIntervalSeconds,
    ),
    actionLinesEnabled: preferences.actionLinesEnabled !== false,
    freeActivityLineChancePercent: sanitizeFreeActivityLineChancePercent(preferences.freeActivityLineChancePercent),
    petInteractions: sanitizePetInteractions(preferences.petInteractions, suiteLibrary.suites),
    ...(builtinIdleMotionOverride ? { builtinIdleMotionOverride } : {}),
    ...(arePetRecommendationsDismissed({ petRecommendationsDismissed: preferences.petRecommendationsDismissed, suiteLibrary })
      ? { petRecommendationsDismissed: true } : {}),
    ...(typeof preferences.firstMeetingPending === 'boolean'
      ? { firstMeetingPending: preferences.firstMeetingPending }
      : {}),
    globalShortcuts: sanitizeGlobalShortcuts(preferences.globalShortcuts),
  };
}

function sanitizeSuiteRecoverySlots(
  value: unknown,
  currentSuites: PetPreferences['suiteLibrary']['suites'],
  installedAssetRegistry?: PetPreferencesCandidate['installedAssetRegistry'],
): { slots: PetPreferences['suiteRecoverySlots']; corruptSuiteIds: string[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { slots: {}, corruptSuiteIds: [] };
  const source = value as Record<string, unknown>;
  const result: PetPreferences['suiteRecoverySlots'] = {};
  const corruptSuiteIds: string[] = [];
  for (const [suiteId, rawSlot] of Object.entries(source).slice(0, 500)) {
    if (!suiteId || suiteId.length > 160 || isBuiltinPetSuiteId(suiteId)) continue;
    const currentSuite = currentSuites.find((suite) => suite.id === suiteId);
    if (!currentSuite) continue;
    if (!rawSlot || typeof rawSlot !== 'object' || Array.isArray(rawSlot)) {
      corruptSuiteIds.push(suiteId);
      continue;
    }
    const slot = rawSlot as { suite?: unknown; savedAt?: unknown };
    if (typeof slot.savedAt !== 'string' || slot.savedAt.length > 64
      || !slot.suite || typeof slot.suite !== 'object' || (slot.suite as { id?: unknown }).id !== suiteId) {
      corruptSuiteIds.push(suiteId);
      continue;
    }
    // The two versions share an ID. A missing field in the saved snapshot
    // must stay empty even when the current version supplies it. Sanitize
    // the slot directly so a rejected snapshot cannot become the current pet.
    const normalized = sanitizeSuite(slot.suite, {
      ...currentSuite,
      aiPersona: undefined,
      knowledgeSkill: undefined,
      chatStage: undefined,
      avatar: undefined,
      galleryItems: [],
    }, installedAssetRegistry);
    if (!normalized || normalized.id !== suiteId) {
      corruptSuiteIds.push(suiteId);
      continue;
    }
    result[suiteId] = { suite: normalized, savedAt: slot.savedAt };
  }
  return { slots: result, corruptSuiteIds };
}
