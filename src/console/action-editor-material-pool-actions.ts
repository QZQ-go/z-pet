import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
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
  return {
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

export function createInitialActionGroupMaterialPool(
  actionGroupId: string,
  actionGroup: PetActionEditorActionGroup | undefined,
): PetActionGroupMaterialPool {
  const legacyMaterial = actionGroup?.materialPool.usesLegacySingleMaterial
    ? actionGroup.materialPool.coverMaterial
    : null;

  if (!legacyMaterial?.assetRef) {
    return {
      actionGroupId,
      coverAssetRef: null,
      materialRefs: [],
    };
  }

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

export function updateActiveSuiteActionGroupMaterialPools({
  preferences,
  actionGroupMaterialPools,
}: {
  preferences: PetPreferences;
  actionGroupMaterialPools: PetActionGroupMaterialPool[];
}): PetPreferences {
  return {
    ...preferences,
    actionGroupMaterialPools,
    suiteLibrary: {
      ...preferences.suiteLibrary,
      suites: preferences.suiteLibrary.suites.map((suite) =>
        suite.id === preferences.suiteLibrary.activeSuiteId
          ? {
              ...suite,
              actionGroupMaterialPools,
            }
          : suite,
      ),
    },
  };
}
