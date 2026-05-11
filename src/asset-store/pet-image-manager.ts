import {
  createPetAppearanceConfig,
  type PetAppearanceConfig,
  type PetAssetKey,
  type PetVisualSlot,
  resolveAssetForSlot,
} from '../pet-appearance';

export interface PetResolvedAppearanceSnapshot {
  slot: PetVisualSlot;
  assetKey: PetAssetKey;
  src: string;
  hitTestSrc: string;
}

export function createPetImageManager({ appearance }: { appearance: PetAppearanceConfig }) {
  let currentAppearance = createPetAppearanceConfig(appearance);

  return {
    updateAppearance(nextAppearance: PetAppearanceConfig): void {
      currentAppearance = createPetAppearanceConfig(nextAppearance);
    },
    getAppearance(): PetAppearanceConfig {
      return createPetAppearanceConfig(currentAppearance);
    },
    resolveSnapshot(slot: PetVisualSlot): PetResolvedAppearanceSnapshot {
      const asset = resolveAssetForSlot(currentAppearance, slot);

      return {
        slot,
        assetKey: asset.key,
        src: asset.src,
        hitTestSrc: asset.hitTestSrc,
      };
    },
  };
}
