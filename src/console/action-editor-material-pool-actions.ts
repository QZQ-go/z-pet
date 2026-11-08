import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import { updateSuiteById } from "../state/pet-preferences-service-state";
import type {
  PetActionGroupMaterialPool,
  PetPreferences,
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
  const { resolvedMaterialSources } = pool as PoolWithResolvedSources;
  return {
    ...(resolvedMaterialSources
      ? { resolvedMaterialSources: { ...resolvedMaterialSources } }
      : {}),
    actionGroupId: pool.actionGroupId,
    coverAssetRef: pool.coverAssetRef ? { ...pool.coverAssetRef } : null,
    materialRefs: pool.materialRefs.map((materialRef) => ({
      assetRef: { ...materialRef.assetRef },
      enabled: materialRef.enabled,
      ...(materialRef.label ? { label: materialRef.label } : {}),
    })),
  };
}

export function resolveActionGroupMaterialPoolCoverAssetRef(
  pool: PetActionGroupMaterialPool,
): SuiteAssetRef | null {
  const enabledMaterialRef = pool.materialRefs.find(
    (materialRef) => materialRef.enabled,
  );
  const fallbackMaterialRef = pool.materialRefs[0];
  const coverAssetRef =
    enabledMaterialRef?.assetRef ?? fallbackMaterialRef?.assetRef ?? null;

  return coverAssetRef ? { ...coverAssetRef } : null;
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
