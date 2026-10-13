import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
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
  // User appearance refs are normalized into suite gallery membership at the
  // canonical preference boundary. Do not synthesize picker candidates here;
  // missing membership is a migration diagnostic, not a selectable asset.
  // Keep legacy source-only appearances visible for repair context, but their
  // missing identity makes the picker renderer disable selection.
  for (const [slot, src] of Object.entries(preferencesSnapshot.appearanceSources)) {
    if (!src || activeSuite.appearanceRefs[slot as keyof typeof activeSuite.appearanceRefs]
      || galleryItems.some((item) => item.src === src)) continue;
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
