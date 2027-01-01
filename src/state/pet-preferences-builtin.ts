import { createBuiltinPetSuite } from './pet-system-suite-template';
import { isBuiltinPetSuite, isBuiltinPetSuiteId, sanitizePetSuiteProvenance } from './pet-suite-policy';
import {
  ALWAYS_MATERIALIZED_PROJECTION_KEYS,
  SUITE_OWNED_OPTIONAL_PROJECTION_KEYS,
  stripSuiteOwnedOptionalProjections,
} from './pet-suite-owned-projections';
import { projectActiveSuiteFields } from './pet-preferences-projection';
import { DEFAULT_PET_SUITE_ID, type PetPreferences, type PetSuite } from './pet-preferences-types';

/** Only the host can retire pending private memory after writing MEMORY.md. */
export function builtinWithLocalMemory(suites: unknown): PetSuite {
  const builtin = createBuiltinPetSuite();
  if (Array.isArray(suites)) {
    const cached = suites.find((entry) => entry?.id === DEFAULT_PET_SUITE_ID);
    const memory = cached?.aiPersona?.memorySummary;
    if (typeof memory === 'string' && builtin.aiPersona) builtin.aiPersona.memorySummary = memory;
  }
  return builtin;
}

// Compare stored JSON values without depending on the host's key order. In
// memory an omitted optional property may still be present as undefined.
function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length && left.every((value, i) => sameValue(value, right[i]));
  }
  if (Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  return Object.keys(a).every(key => sameValue(a[key], b[key]))
    && Object.keys(b).every(key => b[key] === undefined || Object.prototype.hasOwnProperty.call(a, key));
}

// Legacy restConfig is deliberately absent from stored snapshots.
const projectionKeys = [
  ...ALWAYS_MATERIALIZED_PROJECTION_KEYS,
  ...SUITE_OWNED_OPTIONAL_PROJECTION_KEYS,
  'appearanceSources', 'appearanceRefs', 'actionEditorActionGroupSettings',
  'createdActionGroups', 'triggerBindings', 'galleryItems',
] as const;

function matchesProjection(preferences: PetPreferences, projection: Partial<PetPreferences>): boolean {
  return projectionKeys.every(key => sameValue(preferences[key], projection[key]))
    && sameValue(preferences.localAppState.galleryItems, projection.galleryItems);
}

/** Check raw mutation candidates before normalization can hide a forbidden edit. */
export function changesBuiltinPet(current: PetPreferences, next: PetPreferences): boolean {
  const previous = current.suiteLibrary.suites.find(isBuiltinPetSuite);
  const candidates = next.suiteLibrary.suites.filter(isBuiltinPetSuite);
  if (candidates.length !== 1 || !previous) return true;
  if (next.suiteLibrary.suites.some(suite => suite.provenance?.type === 'builtin' && !isBuiltinPetSuite(suite))) return true;
  if (Object.keys(next.suiteRecoverySlots ?? {}).some(isBuiltinPetSuiteId)
    || next.suiteRecoveryCorruptSuiteIds?.some(isBuiltinPetSuiteId)) return true;
  // restConfig is a legacy projection removed from stored snapshots.
  const candidate = candidates[0];
  if (candidate !== previous && !sameValue({ ...previous, restConfig: undefined }, { ...candidate, restConfig: undefined })) return true;
  if (!isBuiltinPetSuiteId(next.suiteLibrary.activeSuiteId)) return false;
  const projection = current.suiteLibrary.activeSuiteId === DEFAULT_PET_SUITE_ID
    ? current
    : projectActiveSuiteFields(previous);
  return next.suiteLibrary.activeSuiteId !== DEFAULT_PET_SUITE_ID || !matchesProjection(next, projection);
}

/**
 * The native interaction host reads the cached PetSuite too. Refresh just that
 * record and its active projection on startup, preserving user suites verbatim.
 */
export function refreshBuiltinPet(preferences: PetPreferences): PetPreferences {
  const { suites, activeSuiteId } = preferences.suiteLibrary;
  const builtin = builtinWithLocalMemory(suites);
  const users = suites.filter(suite => !isBuiltinPetSuite(suite)).map(suite => {
    const source = sanitizePetSuiteProvenance(suite.provenance, suite.id);
    return suite.provenance && suite.provenance.type !== source.type ? { ...suite, provenance: source } : suite;
  });
  const active = users.some(suite => suite.id === activeSuiteId) ? activeSuiteId : builtin.id;
  const cache = suites[0];
  if (!cache?.restConfig) delete builtin.restConfig;
  const projection = active === builtin.id ? projectActiveSuiteFields(builtin) : undefined;
  const slots = { ...preferences.suiteRecoverySlots };
  for (const id of Object.keys(slots)) if (isBuiltinPetSuiteId(id)) delete slots[id];
  const corrupt = (preferences.suiteRecoveryCorruptSuiteIds ?? []).filter(id => !isBuiltinPetSuiteId(id));
  if (active === activeSuiteId && cache && sameValue(cache, builtin)
    && users.length + 1 === suites.length && users.every((suite, i) => suite === suites[i + 1])
    && (!projection || matchesProjection(preferences, projection))
    && Object.keys(slots).length === Object.keys(preferences.suiteRecoverySlots ?? {}).length
    && corrupt.length === (preferences.suiteRecoveryCorruptSuiteIds?.length ?? 0)) return preferences;

  const refreshed = {
    ...preferences,
    suiteLibrary: { activeSuiteId: active, suites: [builtin, ...users] },
    suiteRecoverySlots: slots,
    suiteRecoveryCorruptSuiteIds: corrupt,
  };
  if (!projection) return refreshed;
  const { restConfig, ...fields } = projection;
  return {
    ...stripSuiteOwnedOptionalProjections(refreshed),
    ...fields,
    ...(preferences.restConfig ? { restConfig } : {}),
    localAppState: { ...preferences.localAppState, galleryItems: projection.galleryItems },
  };
}
