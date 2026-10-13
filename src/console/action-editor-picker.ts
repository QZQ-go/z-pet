import {
  type PetAppearanceConfig,
  type PetVisualSlot,
  resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import {
  type PetGalleryItem,
  type PetPreferences,
  type SuiteAssetRef,
} from "../state/pet-preferences";
import {
  renderActionEditorEmptyPreview,
  resolveGalleryItemLabel,
  type PetSystemGalleryItem,
} from "./panels";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export interface ActionEditorPickerViewModel {
  pickerItems: (PetGalleryItem | PetSystemGalleryItem)[];
  appliedItemId: string | null;
  activeCurrentItemId: string | null;
}

export function createActionEditorPickerItems({
  systemItems,
  galleryItems,
  searchQuery,
  preferencesSnapshot,
}: {
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  searchQuery: string;
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): (PetGalleryItem | PetSystemGalleryItem)[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const combinedItems = [...galleryItems, ...systemItems];

  if (normalizedQuery.length === 0) {
    return combinedItems;
  }

  return combinedItems.filter((item) =>
    resolveGalleryItemLabel(item, preferencesSnapshot)
      .toLowerCase()
      .includes(normalizedQuery),
  );
}

export function findActionEditorPickerItemById(
  items: readonly (PetGalleryItem | PetSystemGalleryItem)[],
  itemId: string | null,
): PetGalleryItem | PetSystemGalleryItem | null {
  if (!itemId) {
    return null;
  }

  return items.find((item) => item.id === itemId) ?? null;
}

export function resolveActionEditorPickerItemAssetRef(
  item: PetGalleryItem | PetSystemGalleryItem,
): SuiteAssetRef | undefined {
  const canonicalRef = "assetRef" in item ? item.assetRef : undefined;
  if (
    canonicalRef &&
    (canonicalRef.type === "system" || canonicalRef.type === "user") &&
    typeof canonicalRef.assetId === "string" &&
    canonicalRef.assetId.trim().length > 0
  ) {
    return { type: canonicalRef.type, assetId: canonicalRef.assetId.trim() };
  }

  if (!item.assetId) {
    return undefined;
  }

  if (item.assetId.startsWith("system:")) {
    const assetId = item.assetId.slice("system:".length).trim();
    return assetId ? { type: "system", assetId } : undefined;
  }

  if (item.assetId.startsWith("user:")) {
    return { type: "user", assetId: item.assetId };
  }

  return undefined;
}

export function resolveActionEditorPickerGalleryMembership(
  item: PetGalleryItem | PetSystemGalleryItem,
): PetGalleryItem | undefined {
  const ref = resolveActionEditorPickerItemAssetRef(item);
  return "originalImageName" in item && ref?.type === "user"
    ? item
    : undefined;
}

function resolveActionEditorPickerAppliedItemId({
  slot,
  appearance,
  systemItems,
  galleryItems,
  fallbackToFirstItem,
}: {
  slot: PetVisualSlot;
  appearance: PetAppearanceConfig;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  fallbackToFirstItem: boolean;
}): string | null {
  const appliedSrc = resolveAssetForSlot(appearance, slot).src;
  const combinedItems = [...galleryItems, ...systemItems];

  return (
    combinedItems.find((item) => item.src === appliedSrc)?.id ??
    (fallbackToFirstItem ? systemItems.find((item) => item.id === slot)?.id : null) ??
    null
  );
}

export function resolveActionEditorPickerAppliedItemIdBySrc({
  imageSrc,
  systemItems,
  galleryItems,
  fallbackToFirstItem = true,
}: {
  imageSrc: string;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  fallbackToFirstItem?: boolean;
}): string | null {
  const normalizedImageSrc = imageSrc.trim();
  const combinedItems = [...galleryItems, ...systemItems];

  if (normalizedImageSrc.length === 0) {
    return fallbackToFirstItem ? combinedItems[0]?.id ?? null : null;
  }

  return (
    combinedItems.find((item) => item.src.trim() === normalizedImageSrc)?.id ??
    (fallbackToFirstItem ? combinedItems[0]?.id : null) ??
    null
  );
}

export function resolveActionEditorPickerDefaultCurrentItemId({
  pickerItems,
  galleryItems,
  appliedItemId,
}: {
  pickerItems: readonly (PetGalleryItem | PetSystemGalleryItem)[];
  galleryItems: readonly PetGalleryItem[];
  appliedItemId: string | null;
}): string | null {
  if (
    appliedItemId &&
    pickerItems.some((item) => item.id === appliedItemId) &&
    galleryItems.some((item) => item.id === appliedItemId)
  ) {
    return appliedItemId;
  }

  return pickerItems[0]?.id ?? null;
}

export function resolveActionEditorPickerViewModel({
  slot,
  appearance,
  appliedImageSrc,
  appliedItemId: requestedAppliedItemId,
  systemItems,
  galleryItems,
  searchQuery,
  preferencesSnapshot,
  currentItemId,
  fallbackToFirstItem = true,
}: {
  slot: PetVisualSlot;
  appearance: PetAppearanceConfig;
  appliedImageSrc?: string | null;
  appliedItemId?: string | null;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  searchQuery: string;
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
  currentItemId: string | null;
  fallbackToFirstItem?: boolean;
}): ActionEditorPickerViewModel {
  const pickerItems = createActionEditorPickerItems({
    systemItems,
    galleryItems,
    searchQuery,
    preferencesSnapshot,
  });
  const appliedItemId = requestedAppliedItemId === undefined
    ? (appliedImageSrc === undefined
        ? resolveActionEditorPickerAppliedItemId({
            slot,
            appearance,
            systemItems,
            galleryItems,
            fallbackToFirstItem,
          })
        : resolveActionEditorPickerAppliedItemIdBySrc({
            imageSrc: appliedImageSrc ?? "",
            systemItems,
            galleryItems,
            fallbackToFirstItem,
          }))
    : findActionEditorPickerItemById([...galleryItems, ...systemItems], requestedAppliedItemId)?.id ?? null;
  const activeCurrentItemId =
    currentItemId ??
    resolveActionEditorPickerDefaultCurrentItemId({
      pickerItems,
      galleryItems,
      appliedItemId,
    });

  return {
    pickerItems,
    appliedItemId,
    activeCurrentItemId,
  };
}

export function renderActionEditorPickerItemsMarkup({
  pickerItems,
  activeCurrentItemId,
  appliedItemId,
  preferencesSnapshot,
  canSelectItem = (item) => Boolean(resolveActionEditorPickerItemAssetRef(item)),
  searchQuery = "",
}: Pick<
  ActionEditorPickerViewModel,
  "pickerItems" | "activeCurrentItemId" | "appliedItemId"
> & {
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
  canSelectItem?: (item: PetGalleryItem | PetSystemGalleryItem) => boolean;
  searchQuery?: string;
}): string {
  if (pickerItems.length === 0) {
    return `<p class="pet-ui-compact-empty pet-action-editor-picker__empty" role="status" data-action-editor-picker-empty>${searchQuery.trim() ? "没有匹配的图片" : "图库暂无图片"}</p>`;
  }

  return pickerItems
    .map((item) => {
      const itemId = escapeHtml(item.id);
      const title = escapeHtml(
        resolveGalleryItemLabel(item, preferencesSnapshot),
      );

      return `
				<button
					class="pet-action-editor-picker__item"
					type="button"
					${canSelectItem(item) ? "" : 'disabled aria-disabled="true"'}
					data-action-editor-picker-item="${itemId}"
					data-action-editor-picker-item-src="${escapeHtml(item.src)}"
					data-action-editor-picker-item-title="${title}"
					data-action-editor-picker-item-current="${item.id === activeCurrentItemId ? "true" : "false"}"
					data-action-editor-picker-item-applied="${item.id === appliedItemId ? "true" : "false"}"
				>
					${
            item.src.trim().length > 0
              ? `<img class="pet-gallery-card__image pet-action-editor-picker__item-image" src="${escapeHtml(item.src)}" alt="${title}" />`
              : renderActionEditorEmptyPreview({ slot: item.id, label: title })
          }
					<span>${title}</span>
				</button>
			`.trim();
    })
    .join("");
}

export function mountActionEditorPickerInteractions({
  pickerRoot,
  pickerSearchInput,
  getSearchQuery,
  setSearchQuery,
  getCurrentItemId,
  setCurrentItemId,
  resolvePickerState,
  getPreferencesSnapshot,
  onSelectItem,
  canSelectItem = (item) => Boolean(resolveActionEditorPickerItemAssetRef(item)),
}: {
  pickerRoot: HTMLElement;
  pickerSearchInput: HTMLInputElement;
  getSearchQuery: () => string;
  setSearchQuery: (query: string) => void;
  getCurrentItemId: () => string | null;
  setCurrentItemId: (itemId: string | null) => void;
  resolvePickerState: () => ActionEditorPickerViewModel;
  getPreferencesSnapshot: () => Pick<PetPreferences, "gallerySystemItemNames">;
  onSelectItem: (itemId: string) => void;
  canSelectItem?: (item: PetGalleryItem | PetSystemGalleryItem) => boolean;
}): void {
  const syncPickerSubtree = ({
    replaceGrid,
  }: {
    replaceGrid: boolean;
  }): void => {
    const pickerGrid = pickerRoot.querySelector<HTMLElement>(
      ".pet-action-editor-picker__grid",
    );
    const pickerState = resolvePickerState();
    const searchQuery = getSearchQuery();

    pickerRoot.dataset.actionEditorPickerAppliedItem =
      pickerState.appliedItemId ?? "";

    if (pickerSearchInput.value !== searchQuery) {
      pickerSearchInput.value = searchQuery;
    }

    if (!pickerGrid) {
      return;
    }

    if (replaceGrid) {
      pickerGrid.innerHTML = renderActionEditorPickerItemsMarkup({
        ...pickerState,
        preferencesSnapshot: getPreferencesSnapshot(),
        canSelectItem,
        searchQuery,
      });
      attachPickerItemListeners();
      return;
    }

    Array.from(
      pickerGrid.querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-picker-item]",
      ),
    ).forEach((item) => {
      const itemId = item.dataset.actionEditorPickerItem;

      item.dataset.actionEditorPickerItemCurrent =
        itemId === pickerState.activeCurrentItemId ? "true" : "false";
      item.dataset.actionEditorPickerItemApplied =
        itemId === pickerState.appliedItemId ? "true" : "false";
    });
  };

  const setPickerCurrentItem = (itemId: string | null): void => {
    if (getCurrentItemId() === itemId) {
      return;
    }

    setCurrentItemId(itemId);
    syncPickerSubtree({ replaceGrid: false });
  };

  function attachPickerItemListeners(): void {
    Array.from(
      pickerRoot.querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-picker-item]",
      ),
    ).forEach((item) => {
      const itemId = item.dataset.actionEditorPickerItem;

      if (!itemId) {
        return;
      }

      item.addEventListener("mouseenter", () => {
        setPickerCurrentItem(itemId);
      });
      item.addEventListener("mouseleave", () => {
        setPickerCurrentItem(null);
      });
      item.addEventListener("focus", () => {
        setPickerCurrentItem(itemId);
      });
      item.addEventListener("blur", () => {
        setPickerCurrentItem(null);
      });
      item.addEventListener("click", () => {
        const selectedItem = findActionEditorPickerItemById(
          resolvePickerState().pickerItems,
          itemId,
        );
        if (item.disabled || !selectedItem || !canSelectItem(selectedItem)) {
          return;
        }
        onSelectItem(itemId);
      });
    });
  }

  pickerSearchInput.addEventListener("input", () => {
    setSearchQuery(pickerSearchInput.value);
    setCurrentItemId(null);
    syncPickerSubtree({ replaceGrid: true });
  });

  attachPickerItemListeners();
}

export function renderActionEditorPicker({
  slot,
  actionSummary,
  appearance,
  appliedImageSrc,
  appliedItemId,
  systemItems,
  galleryItems,
  searchQuery,
  currentItemId,
  preferencesSnapshot,
  variant = "page",
  showHeader = true,
  canSelectItem,
  fallbackToFirstItem = true,
}: {
  slot: PetVisualSlot;
  actionSummary: string;
  appearance: PetAppearanceConfig;
  appliedImageSrc?: string | null;
  appliedItemId?: string | null;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  searchQuery: string;
  currentItemId: string | null;
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
  variant?: "page" | "secondary-window";
  showHeader?: boolean;
  canSelectItem?: (item: PetGalleryItem | PetSystemGalleryItem) => boolean;
  fallbackToFirstItem?: boolean;
}): string {
  const viewModel = resolveActionEditorPickerViewModel({
    slot,
    appearance,
    appliedImageSrc,
    appliedItemId,
    systemItems,
    galleryItems,
    searchQuery,
    preferencesSnapshot,
    currentItemId,
    fallbackToFirstItem,
  });

  return `
		<section class="pet-action-editor-picker pet-action-editor-picker--${variant}" data-action-editor-picker data-action-editor-picker-applied-item="${escapeHtml(viewModel.appliedItemId ?? "")}">
			${showHeader ? `<div class="pet-action-editor-picker__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Picker / ${slot}</p>
					<h3>添加动作素材</h3>
					<p class="pet-console-section__caption">${actionSummary}</p>
				</div>
				<button
					class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-picker-page__back"
					type="button"
					data-action-editor-picker-back
				>
					返回素材画廊
				</button>
			</div>` : ""}
			<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-picker-search-${slot}">
				<svg
					class="pet-action-editor-picker__search-icon"
					data-action-editor-picker-search-icon
					viewBox="0 0 18 18"
					fill="none"
					aria-hidden="true"
				>
					<circle cx="8" cy="8" r="4.75" stroke="currentColor" stroke-width="1.5" />
					<path d="M11.5 11.5L14.25 14.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
				<input
					id="action-editor-picker-search-${slot}"
					data-action-editor-picker-search
					type="search"
					placeholder=""
					aria-label="Search images"
					value="${escapeHtml(searchQuery)}"
				/>
			</label>
			<div class="pet-action-editor-picker__grid">
				${renderActionEditorPickerItemsMarkup({
          ...viewModel,
          preferencesSnapshot,
          canSelectItem,
          searchQuery,
        })}
			</div>
		</section>
	`.trim();
}
