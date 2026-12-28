import { clonePetActionTemplateDefinition, type PetActionTemplateDefinitionV1 } from '../runtime/pet-action-template-registry';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { PetActionEditorSuiteActionGroupInput, PetActionGroupSetting } from './pet-action-editor-model';
import {
  SUPPORTED_PET_VISUAL_SLOTS,
  type PetActionGroupMaterialPool,
  type PetGalleryItem,
  type SuiteAppearanceRefs,
} from './pet-suite-model';

export function cloneSuiteAssetRefs(refs: SuiteAppearanceRefs): SuiteAppearanceRefs {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<SuiteAppearanceRefs>((clonedRefs, slot) => {
    const ref = refs[slot];

    if (ref) {
      clonedRefs[slot] = { ...ref };
    }

    return clonedRefs;
  }, {});
}

export function cloneActionEditorActionGroupSettings(
  settings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetVisualSlot, PetActionGroupSetting>> {
  return SUPPORTED_PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, PetActionGroupSetting>>>((clonedSettings, slot) => {
    const setting = settings[slot];

    if (setting) {
      clonedSettings[slot] = { ...setting };
    }

    return clonedSettings;
  }, {});
}

export function cloneActionEditorSuiteActionGroups(
  actionGroups: PetActionEditorSuiteActionGroupInput[] | undefined,
): PetActionEditorSuiteActionGroupInput[] {
  return (actionGroups ?? []).map((group) => ({
    ...group,
    ...(group.assetRef ? { assetRef: { ...group.assetRef } } : {}),
  }));
}

export function cloneGalleryItems(galleryItems: PetGalleryItem[]): PetGalleryItem[] {
  return galleryItems.map((item) => ({
    ...item,
    ...(item.assetRef ? { assetRef: { ...item.assetRef } } : {}),
  }));
}

export function clonePetActionTemplates(
  templates: PetActionTemplateDefinitionV1[] | undefined,
): PetActionTemplateDefinitionV1[] {
  return (templates ?? []).map((template) => clonePetActionTemplateDefinition(template));
}

export function cloneActionGroupMaterialPools(
  pools: PetActionGroupMaterialPool[],
): PetActionGroupMaterialPool[] {
  return pools.map((pool) => {
    // Sanitize resolves user asset refs to srcs via the installed asset
    // registry; projections must carry that map along or imported suites
    // end up with unresolvable (src-less) materials in the editor/runtime.
    const { resolvedMaterialSources } = pool as PetActionGroupMaterialPool & {
      resolvedMaterialSources?: Partial<Record<string, string>>;
    };

    return {
      actionGroupId: pool.actionGroupId,
      ...(pool.coverMaterialId ? { coverMaterialId: pool.coverMaterialId } : {}),
      coverAssetRef: pool.coverAssetRef ? { ...pool.coverAssetRef } : null,
      materialRefs: pool.materialRefs.map((materialRef) => ({
        ...(materialRef.materialId ? { materialId: materialRef.materialId } : {}),
        ...(materialRef.clipRef ? { clipRef: { ...materialRef.clipRef } } : {}),
        assetRef: { ...materialRef.assetRef },
        enabled: materialRef.enabled,
        ...(materialRef.label ? { label: materialRef.label } : {}),
        ...(typeof materialRef.weight === 'number' ? { weight: materialRef.weight } : {}),
        ...(materialRef.tags ? { tags: [...materialRef.tags] } : {}),
      })),
      ...(resolvedMaterialSources
        ? { resolvedMaterialSources: { ...resolvedMaterialSources } }
        : {}),
    };
  });
}
