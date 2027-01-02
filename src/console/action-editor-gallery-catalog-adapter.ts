import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { BUILT_IN_ASSET_REGISTRY, type InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { resolveSuiteAssetRef } from "../suite/pet-suite-asset-resolver";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { collectGalleryClips, type GalleryClip } from "./clip-catalog";
import { resolveActionEditorPickerItemAssetRef } from "./action-editor-picker";
import { formatSuiteAssetRefKey } from "./action-editor-material-pool-actions";
import { isBuiltinPetSuite, type PetGalleryItem, type PetPreferences, type PetSuite } from "../state/pet-preferences";
import {
  createSuiteScopedBundledGalleryItems,
  createSuiteScopedGalleryItems,
  createSystemGalleryItems,
  resolveActivePetSuite,
  resolveGalleryItemLabel,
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

export interface GalleryPortrait {
  itemId?: string;
  src: string;
  title: string;
  clips: GalleryClip[];
}

/** Appearance-only portraits can be inspected from a binding without becoming image members. */
export function createGalleryPanelCatalog(
  suite: PetSuite,
  pickerSystemItems: PetSystemGalleryItem[],
  registry: InstalledAssetRegistry = {},
  preferences: Pick<PetPreferences, "gallerySystemItemNames"> = { gallerySystemItemNames: {} },
) {
  const systemItems = isBuiltinPetSuite(suite) ? pickerSystemItems : declaredSystemItems(suite);
  const galleryItems = createSuiteScopedGalleryItems(suite);
  const clips = collectGalleryClips(suite);
  const portraits = new Map<string, GalleryPortrait>();
  const imagePortraits = new Map<string, GalleryPortrait>();
  for (const item of [...galleryItems, ...systemItems]) {
    const ref = resolveActionEditorPickerItemAssetRef(item);
    if (!ref) continue;
    const portrait = { itemId: item.id, title: resolveGalleryItemLabel(item, preferences), src: item.src, clips: [] };
    portraits.set(formatSuiteAssetRefKey(ref), portrait);
    imagePortraits.set(item.id, portrait);
  }
  for (const clip of clips) {
    const seen = new Set<string>();
    for (const { material: { assetRef } } of clip.bindings) {
      const key = formatSuiteAssetRefKey(assetRef);
      if (seen.has(key)) continue;
      seen.add(key);
      let portrait = portraits.get(key);
      if (!portrait) {
        const src = resolveSuiteAssetRef(assetRef, registry)?.src;
        if (!src) continue;
        const title = pickerSystemItems.find(item => item.assetId === key)?.title ?? "动作代表图";
        portrait = { src, title, clips: [] };
        portraits.set(key, portrait);
      }
      portrait.clips.push(clip);
    }
  }
  return { systemItems, galleryItems, clips, portraits, imagePortraits };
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
