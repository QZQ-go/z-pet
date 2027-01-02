import {
  resolveActionEditorActionGroupSettingsValue,
} from './pet-preferences-sanitizers';
import {
  synchronizeLocalAppStateInput,
} from './pet-preferences-projection';
import {
  deriveSuiteOwnedOptionalProjections,
  stripSuiteOwnedOptionalProjections,
} from './pet-suite-owned-projections';
import {
  arePetRecommendationsDismissed,
  synchronizeSuiteLibraryInput,
  type PetPreferencesCandidate,
} from './pet-preferences-suite-library';
import { updatePetActionGroupState, type PetActionGroupUpdate } from '../suite/pet-action-group-updates';
import type {
  PetPreferences,
  PetPreferencesDiagnosticEvent,
  PetPreferencesInput,
  PetPreferencesLoadOptions,
} from './pet-preferences-types';

interface StoredPetPreferencesValue {
  petScale?: unknown;
  schedulerConfig?: unknown;
  restConfig?: unknown;
  idleRestDelayMs?: unknown;
  restDurationMs?: unknown;
  appearanceSources?: unknown;
  appearanceRefs?: unknown;
  actionEditorActionGroupSettings?: unknown;
  actionGroups?: unknown;
  actionGroupsV2?: unknown;
  actionRoutes?: unknown;
  actionTemplatePlaybackVersion?: unknown;
  actionTemplates?: unknown;
  actionGroupMaterialPools?: unknown;
  createdActionGroups?: unknown;
  removedActionEditorActionGroupIds?: unknown;
  triggerBindings?: unknown;
  galleryItems?: unknown;
  avatar?: unknown;
  aiPersona?: unknown;
  gallerySystemItemNames?: unknown;
  dividerPercent?: unknown;
  touchBounceStrengthPercent?: unknown;
  touchBounceDurationMs?: unknown;
  performancePowerMode?: unknown;
  rendererPreference?: unknown;
  themePreference?: unknown;
  replyBubbleDurationSeconds?: unknown;
  freeActivityIntervalSeconds?: unknown;
  actionLinesEnabled?: unknown;
  freeActivityLineChancePercent?: unknown;
  petInteractions?: unknown;
  builtinIdleMotionOverride?: unknown;
  petRecommendationsDismissed?: unknown;
  firstMeetingPending?: unknown;
  globalShortcuts?: unknown;
  suiteLibrary?: unknown;
  suiteRecoverySlots?: unknown;
  suiteRecoveryCorruptSuiteIds?: unknown;
  localAppState?: unknown;
}

export function parseStoredPetPreferencesCandidate(
  rawValue: string,
  options: PetPreferencesLoadOptions = {},
): PetPreferencesCandidate | null {
  try {
    const parsed = JSON.parse(rawValue) as StoredPetPreferencesValue;

    return {
      petScale: parsed.petScale,
      schedulerConfig: parsed.schedulerConfig,
      restConfig: parsed.restConfig ?? {
        idleRestDelayMs: parsed.idleRestDelayMs,
        restDurationMs: parsed.restDurationMs,
      },
      appearanceSources: parsed.appearanceSources,
      appearanceRefs: parsed.appearanceRefs,
      actionEditorActionGroupSettings: resolveActionEditorActionGroupSettingsValue(parsed),
      actionGroups: parsed.actionGroups,
      actionGroupsV2: parsed.actionGroupsV2,
      actionRoutes: parsed.actionRoutes,
      actionTemplatePlaybackVersion: parsed.actionTemplatePlaybackVersion,
      actionTemplates: parsed.actionTemplates,
      createdActionGroups: parsed.createdActionGroups,
      actionGroupMaterialPools: parsed.actionGroupMaterialPools,
      removedActionEditorActionGroupIds: parsed.removedActionEditorActionGroupIds,
      triggerBindings: parsed.triggerBindings,
      galleryItems: parsed.galleryItems,
      avatar: parsed.avatar,
      aiPersona: parsed.aiPersona,
      gallerySystemItemNames: parsed.gallerySystemItemNames,
      dividerPercent: parsed.dividerPercent,
      touchBounceStrengthPercent: parsed.touchBounceStrengthPercent,
      touchBounceDurationMs: parsed.touchBounceDurationMs,
      performancePowerMode: parsed.performancePowerMode,
      rendererPreference: parsed.rendererPreference,
      themePreference: parsed.themePreference,
      replyBubbleDurationSeconds: parsed.replyBubbleDurationSeconds,
      freeActivityIntervalSeconds: parsed.freeActivityIntervalSeconds,
      actionLinesEnabled: parsed.actionLinesEnabled,
      freeActivityLineChancePercent: parsed.freeActivityLineChancePercent,
      petInteractions: parsed.petInteractions,
      builtinIdleMotionOverride: parsed.builtinIdleMotionOverride,
      petRecommendationsDismissed: parsed.petRecommendationsDismissed,
      firstMeetingPending: parsed.firstMeetingPending,
      globalShortcuts: parsed.globalShortcuts,
      suiteLibrary: parsed.suiteLibrary,
      suiteRecoverySlots: parsed.suiteRecoverySlots,
      suiteRecoveryCorruptSuiteIds: parsed.suiteRecoveryCorruptSuiteIds,
      localAppState: parsed.localAppState,
      installedAssetRegistry: options.installedAssetRegistry,
    };
  } catch (error) {
    notifyPreferenceStorageDiagnostic(options, {
      category: 'preferences-storage-read',
      message: 'stored preferences could not be parsed',
      reason: summarizePreferenceStorageError(error),
      payload: {
        rawLength: rawValue.length,
      },
    });
    return null;
  }
}

/**
 * 构造进入持久化存储的 preferences 值：剥离 legacy `restConfig` 字段
 * （顶层与套组级），新保存 / 新导出的 schema 不再写入该字段。
 * 供 savePetPreferences 与 repository 提交路径共用，保证两处存储形状一致。
 */
export function createStoredPetPreferencesValue(
  sanitizedPreferences: PetPreferences,
): PetPreferences {
  const { restConfig: _legacyRestConfig, ...storedPreferences } = {
    ...sanitizedPreferences,
    suiteLibrary: {
      ...sanitizedPreferences.suiteLibrary,
      suites: sanitizedPreferences.suiteLibrary.suites.map((suite) => {
        const { restConfig: _suiteLegacyRestConfig, ...storedSuite } = suite;
        return storedSuite;
      }),
    },
  };
  return storedPreferences as PetPreferences;
}

export function summarizePreferenceStorageError(error: unknown): string {
  if (error instanceof Error) {
    return error.name || 'Error';
  }

  if (typeof error === 'string') {
    return error;
  }

  return 'unknown-error';
}

export function notifyPreferenceStorageDiagnostic(
  options: PetPreferencesLoadOptions | undefined,
  event: PetPreferencesDiagnosticEvent,
): void {
  try {
    options?.onDiagnostic?.(event);
  } catch {
    // Preference diagnostics must not interrupt state recovery.
  }
}

export function createPetPreferencesSaveCandidate(
  preferences: PetPreferencesInput,
  currentPreferences: PetPreferences,
): PetPreferencesCandidate {
  // Check the previous library before a deletion can shrink it or switch the active suite.
  const alreadyDismissed = arePetRecommendationsDismissed(currentPreferences);
  const targetSuite = preferences.suiteLibrary?.suites.find(
    (suite) => suite.id === preferences.suiteLibrary?.activeSuiteId,
  );
  if (targetSuite && targetSuite.id !== currentPreferences.suiteLibrary.activeSuiteId) {
    // The input switches the active suite (create / duplicate / delete-fallback
    // / restore). Optional suite-owned projections (avatar / persona / action
    // group v2 / templates / routes — see pet-suite-owned-projections) must be re-derived
    // from the input's own target suite on BOTH sides: a stale top-level value
    // from the previous active suite would otherwise be synchronized straight
    // into the newly active suite. Other top-level fields (gallery legacy
    // channel, scheduler, appearance) stay as the caller provided them.
    preferences = {
      ...stripSuiteOwnedOptionalProjections(preferences),
      ...deriveSuiteOwnedOptionalProjections(targetSuite),
    } as typeof preferences;
    currentPreferences = {
      ...stripSuiteOwnedOptionalProjections(currentPreferences),
      ...targetSuite,
      actionGroups: targetSuite.actionGroups,
      actionGroupsV2: targetSuite.actionGroupsV2,
      actionTemplates: targetSuite.actionTemplates,
      actionGroupMaterialPools: targetSuite.actionGroupMaterialPools,
      triggerBindings: targetSuite.triggerBindings ?? currentPreferences.triggerBindings,
      suiteLibrary: preferences.suiteLibrary!,
    };
  }
  const appearanceRefs = preferences.appearanceRefs ?? currentPreferences.appearanceRefs;
  const activeSuite = currentPreferences.suiteLibrary.suites.find(
    (suite) => suite.id === currentPreferences.suiteLibrary.activeSuiteId,
  );
  const patch: PetActionGroupUpdate = {};
  for (const key of [
    'actionGroupsV2', 'actionRoutes', 'actionGroups', 'createdActionGroups', 'actionGroupMaterialPools',
    'removedActionEditorActionGroupIds', 'actionEditorActionGroupSettings', 'triggerBindings',
  ] as const) {
    if (preferences[key] !== undefined &&
        JSON.stringify(preferences[key]) !== JSON.stringify(currentPreferences[key])) {
      Object.assign(patch, { [key]: preferences[key] });
    }
  }
  const actionState = updatePetActionGroupState({
    ...currentPreferences,
    provenance: activeSuite?.provenance,
    appearanceRefs,
  }, patch);
  const nextPreferences: PetPreferencesInput = {
    ...preferences,
    suiteLibrary: preferences.suiteLibrary ?? {
      ...currentPreferences.suiteLibrary,
      suites: currentPreferences.suiteLibrary.suites.map(suite =>
        suite === activeSuite && preferences.galleryItems ? { ...suite, galleryItems: preferences.galleryItems } : suite,
      ),
    },
    performancePowerMode: preferences.performancePowerMode ?? currentPreferences.performancePowerMode,
    rendererPreference: preferences.rendererPreference ?? currentPreferences.rendererPreference,
    themePreference: preferences.themePreference ?? currentPreferences.themePreference,
    replyBubbleDurationSeconds: preferences.replyBubbleDurationSeconds ?? currentPreferences.replyBubbleDurationSeconds,
    freeActivityIntervalSeconds: preferences.freeActivityIntervalSeconds ?? currentPreferences.freeActivityIntervalSeconds,
    touchBounceStrengthPercent: preferences.touchBounceStrengthPercent ?? currentPreferences.touchBounceStrengthPercent,
    touchBounceDurationMs: preferences.touchBounceDurationMs ?? currentPreferences.touchBounceDurationMs,
    actionLinesEnabled: preferences.actionLinesEnabled ?? currentPreferences.actionLinesEnabled,
    freeActivityLineChancePercent: preferences.freeActivityLineChancePercent ?? currentPreferences.freeActivityLineChancePercent,
    petInteractions: preferences.petInteractions ?? currentPreferences.petInteractions,
    builtinIdleMotionOverride: preferences.builtinIdleMotionOverride ?? currentPreferences.builtinIdleMotionOverride,
    globalShortcuts: preferences.globalShortcuts ?? currentPreferences.globalShortcuts,
    petRecommendationsDismissed: alreadyDismissed || preferences.petRecommendationsDismissed,
    firstMeetingPending: currentPreferences.firstMeetingPending,
    ...actionState,
  };

  return {
    ...nextPreferences,
    suiteLibrary: synchronizeSuiteLibraryInput(nextPreferences, actionState.createdActionGroups, actionState.removedActionEditorActionGroupIds ?? []),
    localAppState: synchronizeLocalAppStateInput(nextPreferences, currentPreferences.localAppState),
  };
}
