import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { isBuiltinPetSuite, type PetGalleryItem, type PetPreferences, type PetSuite } from "../state/pet-preferences";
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

function declaredSystemItems(suite: PetSuite): PetSystemGalleryItem[] {
  const items = new Map<string, PetSystemGalleryItem>();
  for (const item of suite.galleryItems) {
    const id = item.assetRef?.type === "system"
      ? item.assetRef.assetId
      : item.assetId?.replace(/^system:/u, "");
    const entry = id ? BUILT_IN_ASSET_REGISTRY[id] : undefined;
    if (entry?.type !== "system" || items.has(entry.assetId)) continue;
    items.set(entry.assetId, {
      id: item.id,
      assetId: `system:${entry.assetId}`,
      title: item.userImageName || item.name || item.originalImageName,
      description: "",
      src: entry.src,
    });
  }
  return [...items.values()];
}

/** The gallery shows explicit membership. Picker-only appearance fallbacks stay out of the grid and preview. */
export function createGalleryPanelCatalog(suite: PetSuite, pickerSystemItems: PetSystemGalleryItem[]) {
  return {
    systemItems: isBuiltinPetSuite(suite) ? pickerSystemItems : declaredSystemItems(suite),
    galleryItems: createSuiteScopedGalleryItems(suite),
  };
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
  for (const item of declaredSystemItems(activeSuite)) {
    if (!systemAssetIds.has(item.assetId)) systemItems.push(item);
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
