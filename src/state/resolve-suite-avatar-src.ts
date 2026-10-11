import {
  BUILT_IN_ASSET_REGISTRY,
  type InstalledAssetRegistry,
} from '../asset-store/pet-asset-registry';
import type { PetSuite } from './pet-preferences-types';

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
  const ref = suite?.avatar?.assetRef;
  if (!ref) return '';
  const entry = ref.type === 'system'
    ? BUILT_IN_ASSET_REGISTRY[ref.assetId]
    : installedAssetRegistry[ref.assetId];
  return entry?.type === ref.type ? entry.src : '';
}
