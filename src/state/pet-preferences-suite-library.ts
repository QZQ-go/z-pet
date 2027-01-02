import { isBuiltinPetSuite } from './pet-suite-policy';
import { builtinWithLocalMemory } from './pet-preferences-builtin';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { sanitizePetActionTemplateDefinitions } from '../runtime/pet-action-template-registry';
import { DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  createDefaultPetActionEditorSuiteActionGroups,
  type PetActionEditorCreatedActionGroupInput,
} from '../suite/pet-action-editor-model';
import { clonePetSuiteActionGroupsV2, sanitizePetSuiteActionGroupsV2 } from '../suite/pet-action-group-v2';
import { sanitizePetActionRoutesV1 } from '../suite/pet-action-routes';
import { sanitizePetSuiteAvatar } from '../suite/pet-suite-avatar';
import { cloneGalleryItems, clonePetActionTemplates } from '../suite/pet-suite-clone';
import { createPetSuiteLocalId } from './pet-suite-local-id';
import { DEFAULT_PET_SUITE_ID, type PetGalleryItem, type PetSuite } from '../suite/pet-suite-model';
import {
  createOptionalAiPersonaPatch,
  normalizeSuiteGalleryItems,
  sanitizeSuite,
  type LegacySuiteInput,
} from '../suite/pet-suite-normalization';
import { sanitizeActionEditorSuiteActionGroups, sanitizeActionGroupMaterialPools } from '../suite/pet-suite-sanitizers';
import { DEFAULT_PET_TRIGGER_BINDINGS, sanitizePetTriggerBindings } from '../suite/pet-trigger-bindings';
import type { PetPreferencesInput, PetSuiteLibrary } from './pet-preferences-types';

export interface PetPreferencesCandidate extends LegacySuiteInput {
  petScale?: unknown;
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

/** Existing profiles with at least three pets are already past discovery. */
export function arePetRecommendationsDismissed(preferences: {
  petRecommendationsDismissed?: unknown;
  suiteLibrary: PetSuiteLibrary;
}): boolean {
  return preferences.petRecommendationsDismissed === true || preferences.suiteLibrary.suites.length >= 3;
}

/** Only explicitly owned legacy items may be attached to a user suite. */
export function attachLegacyGalleryItemsToSuites(
  suiteLibrary: PetSuiteLibrary,
  legacyGalleryItems: PetGalleryItem[],
): PetSuiteLibrary {
  return {
    ...suiteLibrary,
    suites: suiteLibrary.suites.map((suite) => {
      if (isBuiltinPetSuite(suite)) return suite;
      const suiteGalleryItems = suite.galleryItems;
      const existingIds = new Set(suiteGalleryItems.map((item) => item.id));
      const migratedItems = legacyGalleryItems.reduce<PetGalleryItem[]>((items, item) => {
        if (existingIds.has(item.id)) {
          return items;
        }

        if (item.suiteId === suite.id) {
          // 迁移进套组的成员同样按「归属即所在套组」打标，规范形态不允许无主成员。
          items.push({ ...item, suiteId: suite.id });
          existingIds.add(item.id);
        }

        return items;
      }, []);

      return {
        ...suite,
        galleryItems: [
          ...cloneGalleryItems(suiteGalleryItems),
          ...migratedItems,
        ],
      };
    }),
  };
}

export function sanitizeSuiteLibrary(
  value: unknown,
  installedAssetRegistry?: InstalledAssetRegistry,
): PetSuiteLibrary {
  const candidate = (value ?? {}) as { activeSuiteId?: unknown; suites?: unknown };
  const builtin = builtinWithLocalMemory(candidate.suites);
  const suites = [builtin];
  const seenSuiteIds = new Set([builtin.id]);
  if (Array.isArray(candidate.suites)) {
    for (const entry of candidate.suites) {
      const suite = sanitizeSuite(entry, builtin, installedAssetRegistry);
      if (suite && !seenSuiteIds.has(suite.id)) {
        suites.push(suite);
        seenSuiteIds.add(suite.id);
      }
    }
  }
  const requestedId = typeof candidate.activeSuiteId === 'string' ? candidate.activeSuiteId.trim() : '';
  return {
    activeSuiteId: seenSuiteIds.has(requestedId) ? requestedId : DEFAULT_PET_SUITE_ID,
    suites,
  };
}

export function createNextImportedSuiteId(suites: PetSuite[]): string {
  return createPetSuiteLocalId(suites.map((suite) => suite.id));
}

export function synchronizeSuiteLibraryInput(
  preferences: PetPreferencesInput,
  createdActionGroups: PetActionEditorCreatedActionGroupInput[],
  removedActionEditorActionGroupIds: string[],
): PetSuiteLibrary | undefined {
  if (!preferences.suiteLibrary) {
    return undefined;
  }

  return {
    ...preferences.suiteLibrary,
    suites: preferences.suiteLibrary.suites.map((suite) =>
      suite.id === preferences.suiteLibrary?.activeSuiteId && !isBuiltinPetSuite(suite)
        ? (() => {
            const actionEditorActionGroupSettings = preferences.actionEditorActionGroupSettings ?? {};
            const fallbackActionGroups = createDefaultPetActionEditorSuiteActionGroups({
              actionGroupSettings: actionEditorActionGroupSettings,
              createdActionGroups,
              removedActionEditorActionGroupIds,
            });

            const aiPersonaPatch = createOptionalAiPersonaPatch(preferences.aiPersona ?? suite.aiPersona);
            const avatarPatch = preferences.avatar === undefined
              ? {}
              : (sanitizePetSuiteAvatar(preferences.avatar)
                ? { avatar: sanitizePetSuiteAvatar(preferences.avatar) }
                : { avatar: undefined });

            return {
              ...suite,
              schedulerConfig: preferences.schedulerConfig ?? suite.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG,
              appearanceSources: preferences.appearanceSources,
              appearanceRefs: preferences.appearanceRefs ?? suite.appearanceRefs,
              actionEditorActionGroupSettings,
              actionTemplatePlaybackVersion: preferences.actionTemplatePlaybackVersion ?? suite.actionTemplatePlaybackVersion,
              actionGroups: sanitizeActionEditorSuiteActionGroups(preferences.actionGroups, fallbackActionGroups),
              ...(preferences.actionGroupsV2
                ? { actionGroupsV2: sanitizePetSuiteActionGroupsV2(preferences.actionGroupsV2) }
                : suite.actionGroupsV2
                  ? { actionGroupsV2: clonePetSuiteActionGroupsV2(suite.actionGroupsV2) }
                  : {}),
              ...(preferences.actionTemplates
                ? { actionTemplates: sanitizePetActionTemplateDefinitions(preferences.actionTemplates) }
                : suite.actionTemplates
                  ? { actionTemplates: clonePetActionTemplates(suite.actionTemplates) }
                  : {}),
              ...(preferences.actionRoutes
                ? { actionRoutes: sanitizePetActionRoutesV1(preferences.actionRoutes) ?? suite.actionRoutes }
                : {}),
              createdActionGroups,
              actionGroupMaterialPools: sanitizeActionGroupMaterialPools(preferences.actionGroupMaterialPools ?? suite.actionGroupMaterialPools ?? []),
              removedActionEditorActionGroupIds,
              triggerBindings: sanitizePetTriggerBindings(preferences.triggerBindings, suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
              galleryItems: normalizeSuiteGalleryItems(suite.galleryItems, suite.id),
              ...avatarPatch,
              ...aiPersonaPatch,
            };
          })()
        : suite,
    ),
  };
}
