// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type { PetGalleryItem } from "../state/pet-preferences";
import {
  mountActionEditorPickerInteractions,
  resolveActionEditorPickerItemAssetRef,
  resolveActionEditorPickerGalleryMembership,
  renderActionEditorPicker,
  resolveActionEditorPickerAppliedItemIdBySrc,
  resolveActionEditorPickerViewModel,
} from "./action-editor-picker";
import { createTestAppearance } from "./test-helpers";

const sourceOnlyImage: PetGalleryItem = {
  id: "gallery-preview",
  name: "Preview image",
  originalImageName: "preview.png",
  userImageName: "",
  src: "data:image/png;base64,preview",
};
const installedImage: PetGalleryItem = {
  ...sourceOnlyImage,
  id: "gallery-installed",
  assetId: "user:upload/installed",
  name: "Installed image",
  src: "/installed.webp",
};
const preferencesSnapshot = { gallerySystemItemNames: {} };

function mountPicker({
  galleryItems = [sourceOnlyImage, installedImage],
  canSelectItem,
  initialQuery = "",
}: {
  galleryItems?: PetGalleryItem[];
  canSelectItem?: Parameters<typeof mountActionEditorPickerInteractions>[0]["canSelectItem"];
  initialQuery?: string;
} = {}) {
  let searchQuery = initialQuery;
  let currentItemId: string | null = null;
  const options = {
    slot: "idle" as const,
    actionSummary: "",
    appearance: createTestAppearance(),
    systemItems: [],
    galleryItems,
    appliedImageSrc: "/template-default.webp",
    preferencesSnapshot,
    fallbackToFirstItem: false,
  };
  const root = document.createElement("div");
  root.innerHTML = renderActionEditorPicker({
    ...options,
    searchQuery,
    currentItemId,
    canSelectItem,
    showHeader: false,
  });
  document.body.append(root);
  const pickerRoot = root.querySelector<HTMLElement>("[data-action-editor-picker]")!;
  const pickerSearchInput = root.querySelector<HTMLInputElement>("[data-action-editor-picker-search]")!;
  const onSelectItem = vi.fn();
  mountActionEditorPickerInteractions({
    pickerRoot,
    pickerSearchInput,
    getSearchQuery: () => searchQuery,
    setSearchQuery: (query) => { searchQuery = query; },
    getCurrentItemId: () => currentItemId,
    setCurrentItemId: (itemId) => { currentItemId = itemId; },
    resolvePickerState: () => resolveActionEditorPickerViewModel({
      ...options, searchQuery, currentItemId,
    }),
    getPreferencesSnapshot: () => preferencesSnapshot,
    onSelectItem,
    canSelectItem,
  });
  return { root, pickerSearchInput, onSelectItem };
}

describe("action-editor-picker", () => {
  it("prefers canonical asset refs for ref-only gallery memberships", () => {
    const userItem = { ...installedImage, assetId: undefined, assetRef: { type: "user" as const, assetId: "user:ref-only" } };
    const systemItem = { ...installedImage, id: "system-ref-only", assetId: undefined, assetRef: { type: "system" as const, assetId: "default-pet/idle" } };
    expect(resolveActionEditorPickerItemAssetRef(userItem)).toEqual({ type: "user", assetId: "user:ref-only" });
    expect(resolveActionEditorPickerGalleryMembership(userItem)).toBe(userItem);
    expect(resolveActionEditorPickerItemAssetRef(systemItem)).toEqual({ type: "system", assetId: "default-pet/idle" });
    expect(resolveActionEditorPickerGalleryMembership(systemItem)).toBeUndefined();
  });

  afterEach(() => { document.body.innerHTML = ""; });

  it("keeps default material selection restricted to stable asset refs", () => {
    const { root, onSelectItem } = mountPicker();
    const sourceOnlyButton = root.querySelector<HTMLButtonElement>('[data-action-editor-picker-item="gallery-preview"]')!;
    expect(sourceOnlyButton.disabled).toBe(true);
    sourceOnlyButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onSelectItem).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('[data-action-editor-picker-item="gallery-installed"]')!.click();
    expect(onSelectItem).toHaveBeenCalledWith("gallery-installed");
  });

  it("allows source-only previews and preserves that rule after search redraws", () => {
    const { root, pickerSearchInput, onSelectItem } = mountPicker({
      canSelectItem: (item) => item.src.trim().length > 0,
    });
    expect(root.querySelector<HTMLButtonElement>('[data-action-editor-picker-item="gallery-preview"]')!.disabled).toBe(false);
    pickerSearchInput.focus();
    pickerSearchInput.value = "preview";
    pickerSearchInput.dispatchEvent(new Event("input"));
    expect(document.activeElement).toBe(pickerSearchInput);
    const button = root.querySelector<HTMLButtonElement>('[data-action-editor-picker-item="gallery-preview"]')!;
    expect(button.disabled).toBe(false);
    button.click();
    expect(onSelectItem).toHaveBeenCalledWith("gallery-preview");
    expect(root.querySelector('[data-action-editor-picker-item="gallery-installed"]')).toBeNull();
  });

  it("rechecks the selection rule when a previously enabled item is clicked", () => {
    let selectable = true;
    const { root, onSelectItem } = mountPicker({ canSelectItem: () => selectable });
    selectable = false;
    root.querySelector<HTMLButtonElement>('[data-action-editor-picker-item="gallery-preview"]')!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it.each(["", "/outside-gallery.webp"])("can leave an unmatched preview unselected: %s", (imageSrc) => {
    const input = { imageSrc, systemItems: [], galleryItems: [installedImage] };
    expect(resolveActionEditorPickerAppliedItemIdBySrc(input)).toBe(installedImage.id);
    expect(resolveActionEditorPickerAppliedItemIdBySrc({ ...input, fallbackToFirstItem: false })).toBeNull();
    const { root } = mountPicker();
    expect(root.querySelector('[data-action-editor-picker-item-applied="true"]')).toBeNull();
  });

  it("keeps a matching preview selected without fallback", () => {
    expect(resolveActionEditorPickerAppliedItemIdBySrc({
      imageSrc: ` ${installedImage.src} `,
      systemItems: [],
      galleryItems: [installedImage],
      fallbackToFirstItem: false,
    })).toBe(installedImage.id);
  });

  it("preserves explicit selection identity for entries sharing one image source", () => {
    const duplicateImage = { ...sourceOnlyImage, id: "gallery-duplicate" };
    const options = {
      slot: "idle" as const,
      actionSummary: "",
      appearance: createTestAppearance(),
      systemItems: [],
      galleryItems: [sourceOnlyImage, duplicateImage],
      appliedImageSrc: sourceOnlyImage.src,
      preferencesSnapshot,
      searchQuery: "",
      currentItemId: null,
    };
    expect(resolveActionEditorPickerViewModel(options).appliedItemId).toBe(sourceOnlyImage.id);
    expect(resolveActionEditorPickerViewModel({ ...options, appliedItemId: duplicateImage.id }).appliedItemId).toBe(duplicateImage.id);
    expect(resolveActionEditorPickerViewModel({ ...options, appliedItemId: null }).appliedItemId).toBeNull();
    expect(resolveActionEditorPickerViewModel({ ...options, appliedItemId: "missing" }).appliedItemId).toBeNull();
    const root = document.createElement("div");
    root.innerHTML = renderActionEditorPicker({ ...options, appliedItemId: duplicateImage.id });
    const selected = root.querySelector<HTMLElement>('[data-action-editor-picker-item-applied="true"]');
    expect(selected?.dataset.actionEditorPickerItem).toBe(duplicateImage.id);
  });

  it("shows an empty gallery and updates empty search results without losing the search field", () => {
    const emptyPicker = mountPicker({ galleryItems: [] });
    expect(emptyPicker.root.querySelector("[data-action-editor-picker-empty]")?.textContent).toBe("图库暂无图片");
    const { root, pickerSearchInput } = mountPicker();
    pickerSearchInput.value = "missing image";
    pickerSearchInput.dispatchEvent(new Event("input"));
    expect(root.querySelector("[data-action-editor-picker-empty]")?.textContent).toBe("没有匹配的图片");
    expect(root.querySelector("[data-action-editor-picker-search]")).toBe(pickerSearchInput);
    pickerSearchInput.value = "";
    pickerSearchInput.dispatchEvent(new Event("input"));
    expect(root.querySelector("[data-action-editor-picker-empty]")).toBeNull();
    expect(root.querySelectorAll("[data-action-editor-picker-item]")).toHaveLength(2);
  });
});
