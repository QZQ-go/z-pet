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
import { resolveIdentitySource, resolveIdentitySources } from './pet-asset-identity';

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
  return resolveIdentitySources({
    refs: appearanceRefs,
    rawSources: appearanceSources,
    installedAssetRegistry,
  });
}

export function resolveActionGroupAssetSources<T extends PetActionEditorCreatedActionGroupInput | PetActionEditorSuiteActionGroupInput>(
  actionGroups: T[],
  installedAssetRegistry?: InstalledAssetRegistry,
): T[] {
  return actionGroups.map((actionGroup) => {
    const imageSrc = resolveIdentitySource({
      ref: actionGroup.assetRef,
      rawSource: actionGroup.imageSrc,
      installedAssetRegistry,
    });
    return imageSrc ? { ...actionGroup, imageSrc } : actionGroup;
  });
}

export function resolveActionGroupMaterialPoolSources(
  pools: PetActionEditorResolvedActionGroupMaterialPool[],
  installedAssetRegistry?: InstalledAssetRegistry,
): PetActionEditorResolvedActionGroupMaterialPool[] {
  return pools.map((pool) => {
    const resolvedMaterialSources = pool.materialRefs.reduce<Partial<Record<string, string>>>(
      (sources, materialRef) => {
        const rawSource = pool.resolvedMaterialSources?.[materialRef.assetRef.assetId];
        const source = resolveIdentitySource({
          ref: materialRef.assetRef,
          resolvedCache: rawSource,
          installedAssetRegistry,
        });
        if (source) sources[materialRef.assetRef.assetId] = source;
        return sources;
      },
      {},
    );

    return Object.keys(resolvedMaterialSources).length > 0
      ? { ...pool, resolvedMaterialSources }
      : pool;
  });
}
