import { BUILT_IN_ASSET_REGISTRY, type InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import {
  collectGalleryAssetUsage,
  resolveGalleryItemUsage,
} from './pet-gallery-usage';
import type { PetGalleryItem, PetPreferences, PetSuite } from '../state/pet-preferences-types';
import { DEFAULT_PET_SUITE_ID } from '../state/pet-preferences-types';

export interface PetGalleryBatchDeleteSummary {
  /** Number of distinct item IDs in the frozen request. */
  requestedCount: number;
  /** Distinct requested IDs that can be removed from the target suite. */
  removedCount: number;
  /** Distinct requested IDs present in the target suite but protected. */
  lockedCount: number;
  /** Distinct requested IDs absent from the target suite. */
  missingCount: number;
}

export interface PetGalleryBatchDeletePlan {
  targetSuite: PetSuite;
  nextGalleryItems: PetGalleryItem[];
  summary: PetGalleryBatchDeleteSummary;
}

export function dedupeGalleryItemIds(itemIds: readonly string[]): string[] {
  return [...new Set(itemIds)];
}

export function pruneBatchDeletedGalleryLegacyItems(
  preferences: PetPreferences,
  plan: PetGalleryBatchDeletePlan,
): PetPreferences {
  const retainedIds = new Set(plan.nextGalleryItems.map((item) => item.id));
  const removedIds = new Set(plan.targetSuite.galleryItems
    .filter((item) => !retainedIds.has(item.id)).map((item) => item.id));
  const keepItem = (item: PetGalleryItem): boolean => !removedIds.has(item.id) ||
    (item.suiteId !== plan.targetSuite.id &&
      !(item.suiteId === undefined && plan.targetSuite.id === DEFAULT_PET_SUITE_ID));

  // The migration channels must not reattach a removed non-active suite member.
  return {
    ...preferences,
    galleryItems: preferences.galleryItems.filter(keepItem),
    localAppState: {
      ...preferences.localAppState,
      galleryItems: preferences.localAppState.galleryItems.filter(keepItem),
    },
  };
}

function isSystemGalleryItem(
  item: PetGalleryItem,
  installedAssetRegistry: InstalledAssetRegistry | undefined,
): boolean {
  const assetId = item.assetId?.trim();
  if (!assetId) {
    return false;
  }

  if (
    assetId.startsWith('system:') ||
    BUILT_IN_ASSET_REGISTRY[assetId]?.type === 'system' ||
    installedAssetRegistry?.[assetId]?.type === 'system'
  ) {
    return true;
  }

  return false;
}

/**
 * Computes a batch removal against one suite and one full-library usage snapshot.
 * Callers own persistence and projection; this helper never removes asset files.
 */
export function planPetGalleryBatchDeletion(
  preferences: PetPreferences,
  suiteId: string,
  itemIds: readonly string[],
  options: { installedAssetRegistry?: InstalledAssetRegistry } = {},
): PetGalleryBatchDeletePlan | null {
  const targetSuite = preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId);
  if (!targetSuite) {
    return null;
  }

  const requestedIds = dedupeGalleryItemIds(itemIds);
  const usage = collectGalleryAssetUsage(preferences.suiteLibrary);
  const removableIds = new Set<string>();
  let removedCount = 0;
  let lockedCount = 0;
  let missingCount = 0;

  for (const itemId of requestedIds) {
    const item = targetSuite.galleryItems.find((galleryItem) => galleryItem.id === itemId);
    if (!item) {
      missingCount += 1;
      continue;
    }

    if (
      isSystemGalleryItem(item, options.installedAssetRegistry) ||
      resolveGalleryItemUsage(item, usage).locked
    ) {
      lockedCount += 1;
      continue;
    }

    removedCount += 1;
    removableIds.add(itemId);
  }

  const nextGalleryItems = removableIds.size === 0
    ? targetSuite.galleryItems
    : targetSuite.galleryItems.filter((item) => !removableIds.has(item.id));

  return {
    targetSuite,
    nextGalleryItems,
    summary: {
      requestedCount: requestedIds.length,
      removedCount,
      lockedCount,
      missingCount,
    },
  };
}

