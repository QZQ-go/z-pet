import type { PetVisualSlot } from './pet-appearance';
import type { PetAssetGeometryMetadata } from './pet-asset-geometry';
import {
  BUNDLED_SYSTEM_GALLERY_ITEMS,
  DEFAULT_BUNDLED_PET_ASSET_SOURCES,
  resolveBundledSystemGalleryItemAssetId,
} from './pet-bundled-assets';
import type { SuiteAppearanceRefs } from '../state/pet-preferences';
import petXiaozAvatarUrl from '../assets/pet-xiaoz-avatar.webp';

export interface AssetRegistryEntry {
  type: 'system' | 'user';
  assetId: string;
  src: string;
  hitTestSrc: string;
  geometryMetadata?: PetAssetGeometryMetadata;
}

export type InstalledAssetRegistry = Record<string, AssetRegistryEntry>;

export const DEFAULT_SYSTEM_ASSET_IDS = {
  idle: 'default-pet/idle',
  working: 'default-pet/working',
  'free-activity': 'default-pet/free-activity',
  'feedback-head-pat': 'default-pet/feedback-head-pat',
  'feedback-shy': 'default-pet/feedback-shy',
  'feedback-phone-call': 'default-pet/feedback-phone-call',
  'feedback-thinking': 'default-pet/feedback-thinking',
  expression: 'default-pet/expression',
  'expression-singing': 'default-pet/expression-singing',
  'expression-crying': 'default-pet/expression-crying',
  'expression-angry': 'default-pet/expression-angry',
  'expression-happy': 'default-pet/expression-happy',
  'expression-sleepy': 'default-pet/expression-sleepy',
  'expression-smug': 'default-pet/expression-smug',
  'expression-confused': 'default-pet/expression-confused',
} as const satisfies Record<PetVisualSlot, string>;

/** Stable built-in asset id used by the default suite's explicit avatar. */
export const DEFAULT_SYSTEM_AVATAR_ASSET_ID = 'default-pet/avatar';

export const DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS: Record<string, readonly string[]> = {
  'rest-phone': [
    'default-pet/rest-phone',
    'bundled/xiaoz-rest-phone-2',
    'bundled/xiaoz-rest-phone-3',
  ],
  'rest-tiptoe': ['default-pet/rest-tiptoe'],
  'rest-looking': ['default-pet/rest-looking'],
  'rest-popsicle': [
    'default-pet/rest-popsicle',
    'bundled/xiaoz-rest-popsicle-2',
  ],
  'feedback-shy': [
    'default-pet/feedback-shy',
    'bundled/xiaoz-feedback-shy-2',
    'bundled/xiaoz-feedback-shy-3',
  ],
};

export const BUILT_IN_ASSET_REGISTRY: Record<string, AssetRegistryEntry> = {
  [DEFAULT_SYSTEM_AVATAR_ASSET_ID]: {
    type: 'system',
    assetId: DEFAULT_SYSTEM_AVATAR_ASSET_ID,
    src: petXiaozAvatarUrl,
    hitTestSrc: petXiaozAvatarUrl,
  },
  ...Object.fromEntries(
    Object.entries(DEFAULT_SYSTEM_ASSET_IDS).map(([slot, assetId]) => {
      const src = DEFAULT_BUNDLED_PET_ASSET_SOURCES[slot as PetVisualSlot];

      return [
        assetId,
        {
          type: 'system',
          assetId,
          src,
          hitTestSrc: src,
        },
      ];
    }),
  ),
  ...Object.entries(DEFAULT_SYSTEM_ACTION_GROUP_MATERIAL_ASSET_IDS).flatMap(([actionGroupId, assetIds]) => {
    const sourceItemIds = actionGroupId === 'rest-phone'
      ? ['bundled-xiaoz-rest-phone', 'bundled-xiaoz-rest-phone-2', 'bundled-xiaoz-rest-phone-3']
      : actionGroupId === 'rest-tiptoe'
        ? ['bundled-xiaoz-rest-tiptoe']
        : actionGroupId === 'rest-looking'
          ? ['bundled-xiaoz-rest-looking']
          : actionGroupId === 'rest-popsicle'
            ? ['bundled-xiaoz-rest-popsicle', 'bundled-xiaoz-rest-popsicle-2']
            : actionGroupId === 'feedback-shy'
              ? ['bundled-xiaoz-feedback-shy', 'bundled-xiaoz-feedback-shy-2', 'bundled-xiaoz-feedback-shy-3']
              : [];
    return assetIds.flatMap((assetId, index) => {
      const sourceItem = BUNDLED_SYSTEM_GALLERY_ITEMS.find((item) => item.id === sourceItemIds[index]);
      return sourceItem ? [[assetId, {
        type: 'system' as const,
        assetId,
        src: sourceItem.src,
        hitTestSrc: sourceItem.src,
      }] as const] : [];
    });
  }).reduce<Record<string, AssetRegistryEntry>>((entries, [assetId, entry]) => {
    entries[assetId] = entry;
    return entries;
  }, {}),
  ...Object.fromEntries(
    BUNDLED_SYSTEM_GALLERY_ITEMS.map((item) => {
      const assetId = resolveBundledSystemGalleryItemAssetId(item).slice('system:'.length);

      return [
        assetId,
        {
          type: 'system',
          assetId,
          src: item.src,
          hitTestSrc: item.src,
        },
      ];
    }),
  ),
};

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
      if (!ref) {
        return resolvedSources;
      }

      const entry = ref.type === 'system'
        ? BUILT_IN_ASSET_REGISTRY[ref.assetId]
        : installedAssetRegistry[ref.assetId];

      if (!entry || entry.type !== ref.type) {
        return resolvedSources;
      }

      resolvedSources[slot as PetVisualSlot] = entry.src;
      return resolvedSources;
    },
    { ...appearanceSources },
  );
}
