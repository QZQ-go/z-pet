import type {
  PetActionEditorCreatedActionGroupInput,
  PetActionEditorResolvedActionGroupMaterialPool,
  PetActionEditorSuiteActionGroupInput,
} from './pet-action-editor-model';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import {
  BUILT_IN_ASSET_REGISTRY,
  type AssetRegistryEntry,
  type InstalledAssetRegistry,
} from '../asset-store/pet-asset-registry';
import type { SuiteAppearanceRefs, SuiteAssetRef } from '../state/pet-preferences';

export function resolveSuiteAssetRef(
  ref: SuiteAssetRef | undefined,
  installedAssetRegistry: InstalledAssetRegistry = {},
): AssetRegistryEntry | undefined {
  if (!ref) {
    return undefined;
  }

  const entry = ref.type === 'system'
    ? BUILT_IN_ASSET_REGISTRY[ref.assetId]
    : installedAssetRegistry[ref.assetId];

  return entry?.type === ref.type ? entry : undefined;
}

export function resolveSuiteAppearanceSources({
  appearanceRefs,
  appearanceSources,
  installedAssetRegistry = {},
}: {
  appearanceRefs: SuiteAppearanceRefs;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  installedAssetRegistry?: InstalledAssetRegistry;
}): Partial<Record<PetVisualSlot, string>> {
  return Object.entries(appearanceRefs).reduce<Partial<Record<PetVisualSlot, string>>>(
    (resolvedSources, [slot, ref]) => {
      const entry = resolveSuiteAssetRef(ref, installedAssetRegistry);

      if (entry) {
        resolvedSources[slot as PetVisualSlot] = entry.src;
      }

      return resolvedSources;
    },
    { ...appearanceSources },
  );
}

export function resolveActionGroupAssetSources<T extends PetActionEditorCreatedActionGroupInput | PetActionEditorSuiteActionGroupInput>(
  actionGroups: T[],
  installedAssetRegistry?: InstalledAssetRegistry,
): T[] {
  return actionGroups.map((actionGroup) => {
    if (actionGroup.assetRef?.type !== 'user') {
      return actionGroup;
    }

    const entry = resolveSuiteAssetRef(actionGroup.assetRef, installedAssetRegistry);

    return entry ? { ...actionGroup, imageSrc: entry.src } : actionGroup;
  });
}

export function resolveActionGroupMaterialPoolSources(
  pools: PetActionEditorResolvedActionGroupMaterialPool[],
  installedAssetRegistry?: InstalledAssetRegistry,
): PetActionEditorResolvedActionGroupMaterialPool[] {
  return pools.map((pool) => {
    const resolvedMaterialSources = pool.materialRefs.reduce<Partial<Record<string, string>>>(
      (sources, materialRef) => {
        const entry = resolveSuiteAssetRef(materialRef.assetRef, installedAssetRegistry);
        if (entry) {
          sources[materialRef.assetRef.assetId] = entry.src;
        }
        return sources;
      },
      { ...pool.resolvedMaterialSources },
    );

    return Object.keys(resolvedMaterialSources).length > 0
      ? { ...pool, resolvedMaterialSources }
      : pool;
  });
}
