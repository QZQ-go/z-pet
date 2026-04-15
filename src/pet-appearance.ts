import type { PetMode } from './pet-state';

export type PetVisualSlot = PetMode;
export type PetAssetKey = string;

export interface PetAssetEntry {
  key: PetAssetKey;
  src: string;
  hitTestSrc?: string;
}

export interface PetAppearanceConfig {
  assets: Record<PetAssetKey, PetAssetEntry>;
  slotBindings: Record<PetVisualSlot, PetAssetKey>;
}

export interface PetResolvedAsset {
  key: PetAssetKey;
  src: string;
  hitTestSrc: string;
}

export interface PetStageVisualSnapshot {
  mode: PetMode;
  frontAssetSrc: string;
  backAssetSrc: string;
}

export interface PetAssetSourceUpdate {
  src: string;
  hitTestSrc?: string;
}

export function createPetAppearanceConfig(config: PetAppearanceConfig): PetAppearanceConfig {
  return {
    assets: Object.fromEntries(
      Object.entries(config.assets).map(([assetKey, asset]) => [
        assetKey,
        { ...asset, key: asset.key || assetKey },
      ]),
    ),
    slotBindings: { ...config.slotBindings },
  };
}

export function createDefaultPetAppearanceConfig(assetSources: Record<PetVisualSlot, string>): PetAppearanceConfig {
  return createPetAppearanceConfig({
    assets: {
      idle: {
        key: 'idle',
        src: assetSources.idle,
      },
      working: {
        key: 'working',
        src: assetSources.working,
      },
      'rest-phone': {
        key: 'rest-phone',
        src: assetSources['rest-phone'],
      },
      'rest-tiptoe': {
        key: 'rest-tiptoe',
        src: assetSources['rest-tiptoe'],
      },
      'rest-popsicle': {
        key: 'rest-popsicle',
        src: assetSources['rest-popsicle'],
      },
      'rest-looking': {
        key: 'rest-looking',
        src: assetSources['rest-looking'],
      },
      'feedback-head-pat': {
        key: 'feedback-head-pat',
        src: assetSources['feedback-head-pat'],
      },
      'feedback-shy': {
        key: 'feedback-shy',
        src: assetSources['feedback-shy'],
      },
      'feedback-phone-call': {
        key: 'feedback-phone-call',
        src: assetSources['feedback-phone-call'],
      },
    },
    slotBindings: {
      idle: 'idle',
      working: 'working',
      'rest-phone': 'rest-phone',
      'rest-tiptoe': 'rest-tiptoe',
      'rest-popsicle': 'rest-popsicle',
      'rest-looking': 'rest-looking',
      'feedback-head-pat': 'feedback-head-pat',
      'feedback-shy': 'feedback-shy',
      'feedback-phone-call': 'feedback-phone-call',
    },
  });
}

export function listPetAssets(config: PetAppearanceConfig): PetAssetEntry[] {
  return Object.values(config.assets);
}

export function getPetSlotBindings(config: PetAppearanceConfig): Record<PetVisualSlot, PetAssetKey> {
  return { ...config.slotBindings };
}

export function replacePetSlotBinding(
  config: PetAppearanceConfig,
  slot: PetVisualSlot,
  assetKey: PetAssetKey,
): PetAppearanceConfig {
  if (!config.assets[assetKey]) {
    throw new Error(`Pet appearance is missing asset "${assetKey}"`);
  }

  return {
    assets: { ...config.assets },
    slotBindings: {
      ...config.slotBindings,
      [slot]: assetKey,
    },
  };
}

export function replacePetAssetSource(
  config: PetAppearanceConfig,
  assetKey: PetAssetKey,
  update: PetAssetSourceUpdate,
): PetAppearanceConfig {
  const existingAsset = config.assets[assetKey];

  if (!existingAsset) {
    throw new Error(`Pet appearance is missing asset "${assetKey}"`);
  }

  return {
    assets: {
      ...config.assets,
      [assetKey]: {
        ...existingAsset,
        src: update.src,
        ...(update.hitTestSrc !== undefined ? { hitTestSrc: update.hitTestSrc } : {}),
      },
    },
    slotBindings: { ...config.slotBindings },
  };
}

export function resolveAssetForSlot(config: PetAppearanceConfig, slot: PetVisualSlot): PetResolvedAsset {
  const assetKey = config.slotBindings[slot];

  if (!assetKey) {
    throw new Error(`Pet appearance is missing a slot binding for "${slot}"`);
  }

  const asset = config.assets[assetKey];

  if (!asset) {
    throw new Error(`Pet appearance slot "${slot}" references missing asset "${assetKey}"`);
  }

  return {
    key: asset.key,
    src: asset.src,
    hitTestSrc: asset.hitTestSrc ?? asset.src,
  };
}

export function createPetStageVisualSnapshot({
  mode,
  frontAssetSrc,
  backAssetSrc,
}: PetStageVisualSnapshot): PetStageVisualSnapshot {
  return {
    mode,
    frontAssetSrc,
    backAssetSrc,
  };
}
