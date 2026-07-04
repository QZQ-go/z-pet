import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import {
  applySavedAppearanceSources,
  createSuiteScopedAppearanceSources,
} from "../state/pet-appearance-preferences";
import type { PetGalleryItem, PetPreferences } from "../state/pet-preferences";
import {
  createSuiteScopedBundledGalleryItems,
  createSuiteScopedGalleryItems,
  createSystemGalleryItems,
  resolveActivePetSuite,
  shouldHideUserGalleryDuplicateSystemItem,
  type PetSystemGalleryItem,
} from "./panels";

export interface ActionEditorPickerCatalog {
  systemItems: PetSystemGalleryItem[];
  galleryItems: PetGalleryItem[];
  allItems: (PetGalleryItem | PetSystemGalleryItem)[];
}

export function createActionEditorPickerCatalog({
  appearance,
  bundledGalleryItems,
  preferencesSnapshot,
}: {
  appearance: PetAppearanceConfig;
  bundledGalleryItems: readonly BundledSystemGalleryItem[];
  preferencesSnapshot: PetPreferences;
}): ActionEditorPickerCatalog {
  const activeSuite = resolveActivePetSuite(preferencesSnapshot.suiteLibrary);
  const systemItems = createSystemGalleryItems(
    applySavedAppearanceSources(
      appearance,
      createSuiteScopedAppearanceSources({
        appearanceSources: preferencesSnapshot.appearanceSources,
        suiteLibrary: preferencesSnapshot.suiteLibrary,
      }),
    ),
    createSuiteScopedBundledGalleryItems(bundledGalleryItems, activeSuite),
  );
  const galleryItems = createSuiteScopedGalleryItems(activeSuite);
  const visibleSystemItems = systemItems.filter(
    (item) =>
      !shouldHideUserGalleryDuplicateSystemItem({
        item,
        galleryItems,
      }),
  );

  return {
    systemItems: visibleSystemItems,
    galleryItems,
    allItems: [...galleryItems, ...visibleSystemItems],
  };
}

export function createActionEditorGalleryCatalog(
  options: Parameters<typeof createActionEditorPickerCatalog>[0],
): ActionEditorPickerCatalog {
  const catalog = createActionEditorPickerCatalog(options);
  const userItemSources = new Set(
    catalog.galleryItems.map((item) => item.src.trim()),
  );
  const systemItems = catalog.systemItems.filter(
    (item) => !userItemSources.has(item.src.trim()),
  );

  return {
    systemItems,
    galleryItems: catalog.galleryItems,
    allItems: [...catalog.galleryItems, ...systemItems],
  };
}
