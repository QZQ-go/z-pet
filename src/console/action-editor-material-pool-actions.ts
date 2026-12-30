import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import { cloneActionGroupMaterialPools } from "../suite/pet-suite-clone";
import { PetPreferencesMutationConflictError } from "../state/pet-preferences-repository-service";
import { updateSuiteById } from "../state/pet-preferences-service-state";
import type {
  PetActionGroupMaterialPool,
  PetPreferences,
  PetSuite,
  SuiteAssetRef,
} from "../state/pet-preferences";

export function areSuiteAssetRefsEqual(
  left: SuiteAssetRef | null | undefined,
  right: SuiteAssetRef | null | undefined,
): boolean {
  return Boolean(
    left &&
      right &&
      left.type === right.type &&
      left.assetId === right.assetId,
  );
}

export function formatSuiteAssetRefKey(assetRef: SuiteAssetRef): string {
  return `${assetRef.type}:${assetRef.assetId}`;
}

export function parseSuiteAssetRefKey(
  key: string | undefined,
): SuiteAssetRef | null {
  if (!key) {
    return null;
  }

  const separatorIndex = key.indexOf(":");
  if (separatorIndex <= 0) {
    return null;
  }

  const type = key.slice(0, separatorIndex);
  const assetId = key.slice(separatorIndex + 1);

  if ((type !== "system" && type !== "user") || assetId.trim().length === 0) {
    return null;
  }

  return { type, assetId };
}

export function cloneActionGroupMaterialPool(
  pool: PetActionGroupMaterialPool,
): PetActionGroupMaterialPool {
  return cloneActionGroupMaterialPools([pool])[0];
}

export interface MaterialTarget {
  actionGroupId: string;
  materialId?: string;
  assetRef: SuiteAssetRef;
}

export function resolveTextMaterialId(suite: PetSuite, target: MaterialTarget): string | undefined {
  const materials = suite.actionGroupsV2?.groups.find(({ id }) => id === target.actionGroupId)
    ?.visual.materialPool.materials ?? [];
  const matchedId = materials.find(({ id }) => id === target.materialId);
  if (matchedId) return areSuiteAssetRefsEqual(matchedId.assetRef, target.assetRef) ? matchedId.id : undefined;

  const pool = suite.actionGroupMaterialPools?.find(({ actionGroupId }) => actionGroupId === target.actionGroupId);
  const isLegacy = !target.materialId || (pool
    ? pool.materialRefs.some((item, index) => !item.materialId &&
        target.materialId === target.actionGroupId + ":material-" + (index + 1) &&
        areSuiteAssetRefsEqual(item.assetRef, target.assetRef))
    : target.materialId === target.actionGroupId + ":legacy-single");
  if (!isLegacy) return undefined;
  const matches = materials.filter(({ assetRef }) => areSuiteAssetRefsEqual(assetRef, target.assetRef));
  return matches.length === 1 ? matches[0].id : undefined;
}

export type MaterialPortrait = { assetRef: SuiteAssetRef; label: string; src: string };

/** Resolve against the latest suite on each submit attempt, including CAS retries. */
export function editActionGroupMaterial(
  pool: PetActionGroupMaterialPool,
  target: MaterialTarget,
  operation: "toggle" | "cover" | "remove" | MaterialPortrait,
): PetActionGroupMaterialPool {
  const matches = pool.materialRefs.filter(item =>
    (item.materialId ? item.materialId === target.materialId : true) &&
    areSuiteAssetRefsEqual(item.assetRef, target.assetRef),
  );
  if (matches.length !== 1 || pool.actionGroupId !== target.actionGroupId) {
    throw new PetPreferencesMutationConflictError("revision-conflict");
  }
  const [selected] = matches;
  const replaced = typeof operation !== "string"
    ? { ...selected, assetRef: { ...operation.assetRef }, label: operation.label }
    : null;
  const materialRefs = operation === "remove"
    ? pool.materialRefs.filter(item => item !== selected)
    : operation === "toggle"
      ? pool.materialRefs.map(item => item === selected ? { ...item, enabled: !item.enabled } : item)
      : replaced ? pool.materialRefs.map(item => item === selected ? replaced : item) : pool.materialRefs;
  const wasCover = pool.coverMaterialId
    ? pool.coverMaterialId === selected.materialId
    : areSuiteAssetRefsEqual(pool.coverAssetRef, selected.assetRef);
  if (typeof operation !== "string") {
    return withActionGroupMaterialPoolResolvedSource({
      ...pool, materialRefs, ...(wasCover ? { coverAssetRef: { ...operation.assetRef } } : {}),
    }, operation.assetRef, operation.src);
  }
  if (operation !== "cover" && !wasCover) return { ...pool, materialRefs };
  const cover = operation === "cover"
    ? selected
    : materialRefs.find(item => item.enabled) ?? materialRefs[0];
  return {
    ...pool,
    materialRefs,
    coverMaterialId: cover?.materialId,
    coverAssetRef: cover ? { ...cover.assetRef } : null,
  };
}

export interface ActionGroupInitialSlotMaterial {
  assetRef: SuiteAssetRef;
  src: string;
  label?: string;
}

type PoolWithResolvedSources = PetActionGroupMaterialPool & {
  resolvedMaterialSources?: Partial<Record<string, string>>;
};

export function createInitialActionGroupMaterialPool(
  actionGroupId: string,
  actionGroup: PetActionEditorActionGroup | undefined,
  slotMaterial?: ActionGroupInitialSlotMaterial | null,
): PetActionGroupMaterialPool {
  const legacyMaterial = actionGroup?.materialPool.usesLegacySingleMaterial
    ? actionGroup.materialPool.coverMaterial
    : null;

  if (legacyMaterial?.assetRef) {
    return {
      actionGroupId,
      coverAssetRef: { ...legacyMaterial.assetRef },
      materialRefs: [
        {
          assetRef: { ...legacyMaterial.assetRef },
          enabled: legacyMaterial.enabled,
          ...(legacyMaterial.label ? { label: legacyMaterial.label } : {}),
        },
      ],
    };
  }

  // Imported suites keep their per-slot visual as a slot appearanceRef with no
  // group-level ref. Seeding the pool with it keeps the suite's original
  // visual as the first material instead of replacing it when the user adds
  // more materials.
  if (slotMaterial) {
    const pool: PoolWithResolvedSources = {
      actionGroupId,
      coverAssetRef: { ...slotMaterial.assetRef },
      materialRefs: [
        {
          assetRef: { ...slotMaterial.assetRef },
          enabled: true,
          ...(slotMaterial.label ? { label: slotMaterial.label } : {}),
        },
      ],
      resolvedMaterialSources: {
        [slotMaterial.assetRef.assetId]: slotMaterial.src,
      },
    };
    return pool;
  }

  return {
    actionGroupId,
    coverAssetRef: null,
    materialRefs: [],
  };
}

export function withActionGroupMaterialPoolResolvedSource(
  pool: PetActionGroupMaterialPool,
  assetRef: SuiteAssetRef,
  src: string | undefined,
): PetActionGroupMaterialPool {
  if (!src) {
    return pool;
  }

  const resolvedPool = pool as PoolWithResolvedSources;
  return {
    ...pool,
    resolvedMaterialSources: {
      ...(resolvedPool.resolvedMaterialSources ?? {}),
      [assetRef.assetId]: src,
    },
  } as PetActionGroupMaterialPool;
}

/**
 * suite 归属：plan 侧必须传发起时捕获的套组 ID（ZP-2026-0151 R1）——
 * CAS 重算后 active 套组可能已被其他窗口切换。
 */
export function updateSuiteActionGroupMaterialPools({
  preferences,
  suiteId,
  actionGroupMaterialPools,
}: {
  preferences: PetPreferences;
  suiteId: string;
  actionGroupMaterialPools: PetActionGroupMaterialPool[];
}): PetPreferences {
  return updateSuiteById(preferences, suiteId, { actionGroupMaterialPools });
}
