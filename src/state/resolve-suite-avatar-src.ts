import { BUILT_IN_ASSET_REGISTRY, type InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import { resolveSuiteAssetRef } from '../suite/pet-suite-asset-resolver';
import type { PetSuite, SuiteAssetRef } from './pet-preferences-types';

/**
 * Resolve the current suite's finished avatar image for display surfaces.
 *
 * The avatar ref is the only display authority. Legacy persona.avatarSrc is
 * intentionally ignored here so a missing avatar stays an empty state and
 * cannot borrow the default pet image.
 */
export function resolveSuiteAvatarSrc(
  suite: Pick<PetSuite, 'avatar'> | undefined,
  installedAssetRegistry: InstalledAssetRegistry = {},
): string {
  return resolveSuiteAssetRef(suite?.avatar?.assetRef, installedAssetRegistry)?.src ?? '';
}

/** Select a crop source owned by this suite, including packages that only specify V2 materials. */
export function resolveSuiteAvatarIdleSource(
  suite: Pick<PetSuite, 'appearanceRefs' | 'appearanceSources' | 'actionGroupsV2'>,
  installedAssetRegistry: InstalledAssetRegistry = {},
): { src: string; assetRef?: SuiteAssetRef } | undefined {
  const idleRef = suite.appearanceRefs.idle;
  const idleSrc = resolveSuiteAssetRef(idleRef, installedAssetRegistry)?.src ?? suite.appearanceSources.idle;
  if (idleSrc?.trim()) {
    if (idleRef) return { src: idleSrc, assetRef: idleRef };
    // Older suites can specify only a URL. Recover its stable ref for future edits and exports.
    const entry = Object.values(BUILT_IN_ASSET_REGISTRY).find((asset) => asset.src === idleSrc)
      ?? Object.values(installedAssetRegistry).find((asset) => asset.src === idleSrc);
    return { src: idleSrc, assetRef: entry && { type: entry.type, assetId: entry.assetId } };
  }

  for (const group of suite.actionGroupsV2?.groups ?? []) {
    if (group.lifecycle.state !== 'active' || group.behavior.stateGroupId !== 'idle') continue;
    const { coverMaterialId, materials } = group.visual.materialPool;
    const enabled = materials.filter((material) => material.enabled);
    const cover = enabled.find((material) => material.id === coverMaterialId);
    for (const material of cover ? [cover, ...enabled] : enabled) {
      const entry = resolveSuiteAssetRef(material.assetRef, installedAssetRegistry);
      if (entry?.src) return { src: entry.src, assetRef: material.assetRef };
    }
  }
  return undefined;
}
