import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { PetGalleryItem, PetPreferences } from "../state/pet-preferences";
import {
  createSuiteScopedBundledGalleryItems,
  createSuiteScopedGalleryItems,
  createSystemGalleryItems,
  resolveActivePetSuite,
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
  preferencesSnapshot: Pick<PetPreferences, "suiteLibrary" | "appearanceSources">;
}): ActionEditorPickerCatalog {
  const activeSuite = resolveActivePetSuite(preferencesSnapshot.suiteLibrary);
  const systemItems = createSystemGalleryItems(
    appearance,
    createSuiteScopedBundledGalleryItems(bundledGalleryItems, activeSuite),
    activeSuite.appearanceRefs,
  );
  const galleryItems = createSuiteScopedGalleryItems(activeSuite);
  const seenAssetIds = new Set(galleryItems.map((item) => item.assetId));

  // Gallery membership and appearance refs carry identity independently of URL
  // spelling. Reuse membership when present; expose ref-only user appearances
  // as user items so selecting them never manufactures a default system ref.
  for (const [slot, ref] of Object.entries(activeSuite.appearanceRefs)) {
    if (!ref || ref.type !== "user" || seenAssetIds.has(ref.assetId)) continue;
    const src = preferencesSnapshot.appearanceSources[slot as PetVisualSlot]
      ?? activeSuite.appearanceSources[slot as PetVisualSlot];
    if (!src) continue;
    seenAssetIds.add(ref.assetId);
    galleryItems.push({
      id: `appearance:${ref.assetId}`,
      assetId: ref.assetId,
      suiteId: activeSuite.id,
      name: slot,
      originalImageName: "",
      userImageName: "",
      src,
    });
  }

  for (const [slot, src] of Object.entries(preferencesSnapshot.appearanceSources)) {
    if (!src || activeSuite.appearanceRefs[slot as PetVisualSlot]
      || galleryItems.some((item) => item.src === src)) continue;
    // Legacy source-only appearances remain visible, but have no selectable
    // asset identity until they are imported into the library.
    galleryItems.push({
      id: `appearance-source:${slot}`, suiteId: activeSuite.id,
      name: slot, originalImageName: "", userImageName: "", src,
    });
  }

  const systemAssetIds = new Set(systemItems.map((item) => item.assetId));
  for (const item of activeSuite.galleryItems) {
    const entry = item.assetId ? BUILT_IN_ASSET_REGISTRY[item.assetId] : undefined;
    if (!entry || entry.type !== "system") continue;
    const assetId = `system:${entry.assetId}`;
    if (systemAssetIds.has(assetId)) continue;
    systemAssetIds.add(assetId);
    systemItems.push({
      id: item.id,
      assetId,
      title: item.userImageName || item.name || item.originalImageName,
      description: "",
      src: entry.src,
    });
  }

  return {
    systemItems,
    galleryItems,
    allItems: [...galleryItems, ...systemItems],
  };
}

export function createActionEditorGalleryCatalog(
  options: Parameters<typeof createActionEditorPickerCatalog>[0],
): ActionEditorPickerCatalog {
  return createActionEditorPickerCatalog(options);
}
