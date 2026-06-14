import {
  createDesktopPetActionEditorModel,
  type PetActionEditorActionGroup,
  type PetActionEditorCreatedActionGroupInput,
  type PetActionEditorResolvedActionGroupMaterialPool,
  type PetActionEditorStateGroupId,
  type PetActionEditorSuiteActionGroupInput,
  type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import {
  type PetAppearanceConfig,
  type PetVisualSlot,
  resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import { getFreeActivityActionTemplateCatalog } from "../runtime/pet-applied-actions";
import {
  getRequiredMotionDurationMsForPresets,
  PET_ACTION_EFFECT_PRESET_SEMANTICS,
  type PetActionEffectPreset,
} from "../runtime/pet-motion-contract";
import {
  type PetTriggerBindings,
  type PetTriggerToken,
  type PetGalleryItem,
  type PetActionGroupMaterialRef,
  type PetPreferences,
  type SuiteAssetRef,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
} from "../state/pet-preferences";
import {
  renderActionEditorActionGroupPreviewMedia,
  renderActionEditorEmptyPreview,
  resolveGalleryItemLabel,
  type PetSystemGalleryItem,
} from "./panels";
import { escapeHtml, formatDuration } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export interface CustomActionGroupDraft {
  name: string;
  stateGroupId: PetActionEditorStateGroupId;
  visualSlot: PetVisualSlot;
  imageItemId: string | null;
  assetRef?: SuiteAssetRef;
  imageSrc: string;
  durationMs: number;
  selectedAppliedActionId: string | null;
}

export interface ActionEditorPickerViewModel {
  pickerItems: (PetGalleryItem | PetSystemGalleryItem)[];
  appliedItemId: string | null;
  activeCurrentItemId: string | null;
}

export interface ActionEditorMaterialPoolCatalogItem {
  id: string;
  title: string;
  src: string;
  assetRef?: SuiteAssetRef;
}

export type PetActionEditorActionGroupFilter =
  | "all"
  | PetActionEditorStateGroupId;

type ActionEditorTriggerSource = "none" | "scheduler" | "user" | "ai";

export const ACTION_EDITOR_ACTION_GROUPS_PER_PAGE = 5;
const ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS = 4000;

export interface ActionEditorOncePreviewLifecycleController {
  arm(): void;
  clear(): void;
}

function setActionEditorPreviewActionState(preview: HTMLElement): void {
  const actionId = preview.dataset.actionEditorPreviewActionId;

  if (!actionId) {
    return;
  }

  preview.dataset.actionEditorRuntimePreview = "action";
  preview.dataset.petAppliedActionId = actionId;
  preview.dataset.petPlaybackMode = "once";

  const effectPresets = preview.dataset.actionEditorPreviewEffectPresets;
  if (effectPresets && effectPresets.trim().length > 0) {
    preview.dataset.petEffectPresets = effectPresets;
  } else {
    delete preview.dataset.petEffectPresets;
  }

  preview
    .closest<HTMLElement>("[data-action-editor-preview-stage]")
    ?.setAttribute("data-action-editor-preview-stage", "runtime-action");
}

function setActionEditorPreviewIdleState(preview: HTMLElement): void {
  preview.dataset.actionEditorRuntimePreview = "idle";
  delete preview.dataset.petAppliedActionId;
  delete preview.dataset.petPlaybackMode;
  delete preview.dataset.petEffectPresets;
  preview
    .closest<HTMLElement>("[data-action-editor-preview-stage]")
    ?.setAttribute("data-action-editor-preview-stage", "runtime-idle");
}

function parseActionEditorPreviewEffectPresets(
  effectPresets: string | undefined,
): PetActionEffectPreset[] {
  if (!effectPresets) {
    return [];
  }

  return effectPresets
    .split(/\s+/u)
    .filter(
      (preset): preset is PetActionEffectPreset =>
        preset in PET_ACTION_EFFECT_PRESET_SEMANTICS,
    );
}

function getActionEditorPreviewOnceDurationMs(preview: HTMLElement): number {
  return Math.max(
    1,
    getRequiredMotionDurationMsForPresets(
      parseActionEditorPreviewEffectPresets(
        preview.dataset.actionEditorPreviewEffectPresets,
      ),
    ),
  );
}

export function createActionEditorOncePreviewLifecycleController(
  root: HTMLElement,
): ActionEditorOncePreviewLifecycleController {
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const clear = (): void => {
    timers.forEach((timerId) => {
      clearTimeout(timerId);
    });
    timers.clear();
  };

  const scheduleCycle = (preview: HTMLElement): void => {
    if (!root.contains(preview)) {
      return;
    }

    const onceDurationMs = getActionEditorPreviewOnceDurationMs(preview);
    const actionTimerId = setTimeout(() => {
      timers.delete(actionTimerId);

      if (!root.contains(preview)) {
        return;
      }

      setActionEditorPreviewIdleState(preview);

      const idleHoldMs = Math.max(
        0,
        ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS - onceDurationMs,
      );
      const restartTimerId = setTimeout(() => {
        timers.delete(restartTimerId);

        if (!root.contains(preview)) {
          return;
        }

        setActionEditorPreviewActionState(preview);
        scheduleCycle(preview);
      }, idleHoldMs);

      timers.add(restartTimerId);
    }, onceDurationMs);

    timers.add(actionTimerId);
  };

  return {
    arm() {
      Array.from(
        root.querySelectorAll<HTMLElement>(
          '[data-action-editor-runtime-preview="action"][data-pet-playback-mode="once"][data-action-editor-preview-action-id]',
        ),
      ).forEach((preview) => {
        scheduleCycle(preview);
      });
    },
    clear,
  };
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
  if (!item.assetId) {
    return undefined;
  }

  if (item.assetId.startsWith("system:")) {
    return { type: "system", assetId: item.assetId.slice("system:".length) };
  }

  if (item.assetId.startsWith("user:")) {
    return { type: "user", assetId: item.assetId };
  }

  return undefined;
}

export function resolveActionEditorPickerGalleryMembership(
  item: PetGalleryItem | PetSystemGalleryItem,
): PetGalleryItem | undefined {
  return "originalImageName" in item && item.assetId?.startsWith("user:")
    ? item
    : undefined;
}

function resolveActionEditorPickerAppliedItemId({
  slot,
  appearance,
  systemItems,
  galleryItems,
}: {
  slot: PetVisualSlot;
  appearance: PetAppearanceConfig;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
}): string | null {
  const appliedSrc = resolveAssetForSlot(appearance, slot).src;
  const combinedItems = [...galleryItems, ...systemItems];

  return (
    combinedItems.find((item) => item.src === appliedSrc)?.id ??
    systemItems.find((item) => item.id === slot)?.id ??
    null
  );
}

export function resolveActionEditorPickerAppliedItemIdBySrc({
  imageSrc,
  systemItems,
  galleryItems,
}: {
  imageSrc: string;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
}): string | null {
  const normalizedImageSrc = imageSrc.trim();
  const combinedItems = [...galleryItems, ...systemItems];

  if (normalizedImageSrc.length === 0) {
    return combinedItems[0]?.id ?? null;
  }

  return (
    combinedItems.find((item) => item.src.trim() === normalizedImageSrc)?.id ??
    combinedItems[0]?.id ??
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
  systemItems,
  galleryItems,
  searchQuery,
  preferencesSnapshot,
  currentItemId,
}: {
  slot: PetVisualSlot;
  appearance: PetAppearanceConfig;
  appliedImageSrc?: string | null;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  searchQuery: string;
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
  currentItemId: string | null;
}): ActionEditorPickerViewModel {
  const pickerItems = createActionEditorPickerItems({
    systemItems,
    galleryItems,
    searchQuery,
    preferencesSnapshot,
  });
  const appliedItemId =
    appliedImageSrc === undefined
      ? resolveActionEditorPickerAppliedItemId({
          slot,
          appearance,
          systemItems,
          galleryItems,
        })
      : resolveActionEditorPickerAppliedItemIdBySrc({
          imageSrc: appliedImageSrc ?? "",
          systemItems,
          galleryItems,
        });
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
}: Pick<
  ActionEditorPickerViewModel,
  "pickerItems" | "activeCurrentItemId" | "appliedItemId"
> & {
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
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

export function mountActionEditorActionGroupListInteractions({
  root,
  signal,
  actionCards,
  filterActions,
  previousPageAction,
  nextPageAction,
  resultSummary,
  paginationStatus,
  actionGroupMenuTriggers,
  actionGroupMenus,
  actionGroupMenuActions,
  getActiveFilter,
  setActiveFilter,
  getActivePage,
  setActivePage,
  getOpenMenuId,
  setOpenMenuId,
  onDeleteActionGroup,
}: {
  root: HTMLElement;
  signal: AbortSignal;
  actionCards: readonly HTMLElement[];
  filterActions: readonly HTMLButtonElement[];
  previousPageAction: HTMLButtonElement | null;
  nextPageAction: HTMLButtonElement | null;
  resultSummary: HTMLElement | null;
  paginationStatus: HTMLElement | null;
  actionGroupMenuTriggers: readonly HTMLButtonElement[];
  actionGroupMenus: readonly HTMLElement[];
  actionGroupMenuActions: readonly HTMLButtonElement[];
  getActiveFilter: () => PetActionEditorActionGroupFilter;
  setActiveFilter: (filter: PetActionEditorActionGroupFilter) => void;
  getActivePage: () => number;
  setActivePage: (page: number) => void;
  getOpenMenuId: () => string | null;
  setOpenMenuId: (menuId: string | null) => void;
  onDeleteActionGroup: (actionGroupId: string) => void;
}): void {
  const syncActionGroupMenuState = (): void => {
    const openMenuId = getOpenMenuId();

    actionGroupMenuTriggers.forEach((trigger) => {
      const targetId = trigger.dataset.actionEditorActionGroupMenuTrigger;
      trigger.setAttribute(
        "aria-expanded",
        targetId && openMenuId === targetId ? "true" : "false",
      );
    });

    actionGroupMenus.forEach((menu) => {
      menu.hidden = menu.dataset.actionEditorActionGroupMenu !== openMenuId;
    });
  };

  const getActiveFilterLabel = (): string => {
    const activeFilter = getActiveFilter();
    const activeAction = filterActions.find(
      (action) => action.dataset.actionEditorStateFilter === activeFilter,
    );

    return activeAction?.textContent?.trim() ?? "全部";
  };

  const getVisibleCardCandidates = (): HTMLElement[] => {
    const activeFilter = getActiveFilter();

    return actionCards.filter(
      (card) =>
        activeFilter === "all" ||
        card.dataset.actionEditorStateGroup === activeFilter,
    );
  };

  const syncListView = (): void => {
    const candidates = getVisibleCardCandidates();
    const pageCount = getActionEditorActionGroupPageCount(candidates.length);
    const activePage = Math.min(Math.max(getActivePage(), 1), pageCount);
    setActivePage(activePage);

    const startIndex = (activePage - 1) * ACTION_EDITOR_ACTION_GROUPS_PER_PAGE;
    const visibleCards = new Set(
      candidates.slice(
        startIndex,
        startIndex + ACTION_EDITOR_ACTION_GROUPS_PER_PAGE,
      ),
    );

    actionCards.forEach((card) => {
      card.hidden = !visibleCards.has(card);
    });

    filterActions.forEach((action) => {
      action.setAttribute(
        "aria-pressed",
        action.dataset.actionEditorStateFilter === getActiveFilter()
          ? "true"
          : "false",
      );
    });

    if (resultSummary) {
      resultSummary.textContent = `${getActiveFilterLabel()} · ${candidates.length} 项`;
    }

    if (paginationStatus) {
      paginationStatus.textContent = `第 ${activePage}/${pageCount} 页`;
    }

    if (previousPageAction) {
      previousPageAction.disabled = activePage <= 1;
    }

    if (nextPageAction) {
      nextPageAction.disabled = activePage >= pageCount;
    }

    const openMenuId = getOpenMenuId();
    if (openMenuId !== null) {
      const openMenuCard = actionCards.find((card) =>
        card.querySelector(
          `[data-action-editor-action-group-menu="${openMenuId}"]`,
        ),
      );

      if (openMenuCard?.hidden !== false) {
        setOpenMenuId(null);
      }
    }

    syncActionGroupMenuState();
  };

  root.addEventListener(
    "click",
    (event) => {
      const target = event.target;

      if (!(target instanceof Element) || getOpenMenuId() === null) {
        return;
      }

      if (
        target.closest("[data-action-editor-action-group-menu]") ||
        target.closest("[data-action-editor-action-group-menu-trigger]")
      ) {
        return;
      }

      setOpenMenuId(null);
      syncActionGroupMenuState();
    },
    { signal },
  );

  root.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || getOpenMenuId() === null) {
        return;
      }

      setOpenMenuId(null);
      syncActionGroupMenuState();
    },
    { signal },
  );

  actionGroupMenuTriggers.forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const targetId = trigger.dataset.actionEditorActionGroupMenuTrigger;

      if (!targetId) {
        return;
      }

      setOpenMenuId(getOpenMenuId() === targetId ? null : targetId);
      syncActionGroupMenuState();
    });
  });

  actionGroupMenuActions.forEach((action) => {
    action.addEventListener("click", () => {
      if (action.dataset.actionEditorActionGroupMenuAction !== "delete") {
        setOpenMenuId(null);
        syncActionGroupMenuState();
        return;
      }

      const actionGroupId = action.dataset.actionEditorDeleteActionGroup;

      if (!actionGroupId) {
        return;
      }

      onDeleteActionGroup(actionGroupId);
    });
  });

  filterActions.forEach((action) => {
    action.addEventListener("click", () => {
      const nextFilter = action.dataset.actionEditorStateFilter;

      if (!nextFilter) {
        return;
      }

      setActiveFilter(nextFilter as PetActionEditorActionGroupFilter);
      setActivePage(1);
      syncListView();
    });
  });

  previousPageAction?.addEventListener("click", () => {
    setActivePage(getActivePage() - 1);
    syncListView();
  });

  nextPageAction?.addEventListener("click", () => {
    setActivePage(getActivePage() + 1);
    syncListView();
  });

  syncListView();
}

function renderActionEditorPicker({
  slot,
  actionSummary,
  appearance,
  appliedImageSrc,
  systemItems,
  galleryItems,
  searchQuery,
  currentItemId,
  preferencesSnapshot,
}: {
  slot: PetVisualSlot;
  actionSummary: string;
  appearance: PetAppearanceConfig;
  appliedImageSrc?: string | null;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  searchQuery: string;
  currentItemId: string | null;
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
  const viewModel = resolveActionEditorPickerViewModel({
    slot,
    appearance,
    appliedImageSrc,
    systemItems,
    galleryItems,
    searchQuery,
    preferencesSnapshot,
    currentItemId,
  });

  return `
		<section class="pet-action-editor-picker" data-action-editor-picker data-action-editor-picker-applied-item="${escapeHtml(viewModel.appliedItemId ?? "")}">
			<div class="pet-action-editor-picker__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Picker / ${slot}</p>
					<h3>轻量图片选择器</h3>
					<p class="pet-console-section__caption">${actionSummary}</p>
				</div>
				<button
					class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-picker-page__back"
					type="button"
					data-action-editor-picker-back
				>
					返回动作组列表
				</button>
			</div>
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
        })}
			</div>
		</section>
	`.trim();
}

function formatActionEditorAssetRefId(assetRef: SuiteAssetRef): string {
  return `${assetRef.type}:${assetRef.assetId}`;
}

function resolveActionEditorMaterialPoolCatalogItemLabel(
  item: PetGalleryItem | PetSystemGalleryItem,
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">,
): string {
  return resolveGalleryItemLabel(item, preferencesSnapshot);
}

function createActionEditorMaterialPoolCatalogItems({
  systemItems,
  galleryItems,
  preferencesSnapshot,
}: {
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): ActionEditorMaterialPoolCatalogItem[] {
  return [...galleryItems, ...systemItems].map((item) => ({
    id: item.id,
    title: resolveActionEditorMaterialPoolCatalogItemLabel(
      item,
      preferencesSnapshot,
    ),
    src: item.src,
    assetRef: resolveActionEditorPickerItemAssetRef(item),
  }));
}

function findActionEditorMaterialCatalogItemByRef({
  assetRef,
  catalogItems,
}: {
  assetRef: SuiteAssetRef | null;
  catalogItems: readonly ActionEditorMaterialPoolCatalogItem[];
}): ActionEditorMaterialPoolCatalogItem | null {
  if (!assetRef) {
    return null;
  }

  return (
    catalogItems.find(
      (item) =>
        item.assetRef?.type === assetRef.type &&
        item.assetRef?.assetId === assetRef.assetId,
    ) ?? null
  );
}

function renderActionEditorMaterialPoolItem({
  actionGroupId,
  material,
  isCover,
  catalogItem,
}: {
  actionGroupId: string;
  material: PetActionGroupMaterialRef;
  isCover: boolean;
  catalogItem: ActionEditorMaterialPoolCatalogItem | null;
}): string {
  const materialRefId = escapeHtml(formatActionEditorAssetRefId(material.assetRef));
  const label = escapeHtml(material.label ?? catalogItem?.title ?? material.assetRef.assetId);
  const previewSrc = catalogItem?.src ?? "";
  const coverActionAttributes = isCover ? " disabled aria-disabled=\"true\"" : "";

  return `
		<li class="pet-action-editor-material-pool__item" data-action-editor-material-item="${materialRefId}">
			<div class="pet-action-editor-material-pool__thumb">
				${
          previewSrc
            ? `<img src="${escapeHtml(previewSrc)}" alt="${label}" />`
            : renderActionEditorEmptyPreview({
                slot: actionGroupId as PetVisualSlot,
                label,
              })
        }
			</div>
			<div class="pet-action-editor-material-pool__item-copy">
				<strong>${label}</strong>
				<span>${isCover ? "封面素材" : material.enabled ? "运行时启用" : "已停用"}</span>
			</div>
			<div class="pet-action-editor-material-pool__item-actions">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-toggle="${escapeHtml(actionGroupId)}" data-action-editor-material-ref="${materialRefId}">${material.enabled ? "停用" : "启用"}</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-cover="${escapeHtml(actionGroupId)}" data-action-editor-material-ref="${materialRefId}"${coverActionAttributes}>设为封面</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostDanger}" type="button" data-action-editor-material-remove="${escapeHtml(actionGroupId)}" data-action-editor-material-ref="${materialRefId}">移除</button>
			</div>
		</li>
	`.trim();
}

export function renderActionEditorMaterialPoolPage({
  actionGroup,
  systemItems,
  galleryItems,
  preferencesSnapshot,
}: {
  actionGroup: PetActionEditorActionGroup;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
  const catalogItems = createActionEditorMaterialPoolCatalogItems({
    systemItems,
    galleryItems,
    preferencesSnapshot,
  });
  const persistentMaterials = actionGroup.materialPool.materials.filter(
    (material) => !material.isLegacySingleMaterial && material.assetRef,
  );
  const coverAssetRef =
    actionGroup.materialPool.coverMaterial?.isLegacySingleMaterial
      ? null
      : actionGroup.materialPool.coverMaterial?.assetRef ?? null;
  const materialListMarkup =
    persistentMaterials.length === 0
      ? `
				<div class="pet-action-editor-material-pool__empty" data-action-editor-material-empty="${escapeHtml(actionGroup.id)}">
					<strong>当前素材池为空</strong>
					<span>从下方素材中添加后，运行时会在启用素材里随机选择。</span>
				</div>
			`.trim()
      : `
				<ul class="pet-action-editor-material-pool__list" data-action-editor-material-list="${escapeHtml(actionGroup.id)}">
					${persistentMaterials
            .map((material) =>
              renderActionEditorMaterialPoolItem({
                actionGroupId: actionGroup.id,
                material: {
                  assetRef: material.assetRef as SuiteAssetRef,
                  enabled: material.enabled,
                  ...(material.label ? { label: material.label } : {}),
                },
                isCover:
                  coverAssetRef?.type === material.assetRef?.type &&
                  coverAssetRef?.assetId === material.assetRef?.assetId,
                catalogItem: findActionEditorMaterialCatalogItemByRef({
                  assetRef: material.assetRef as SuiteAssetRef,
                  catalogItems,
                }),
              }),
            )
            .join("")}
				</ul>
			`.trim();
  const existingRefIds = new Set(
    persistentMaterials
      .map((material) => material.assetRef)
      .filter((assetRef): assetRef is SuiteAssetRef => assetRef !== null)
      .map(formatActionEditorAssetRefId),
  );

  return `
		<div class="pet-action-editor-picker-page pet-action-editor-material-pool-page" data-action-editor-material-manager="${escapeHtml(actionGroup.id)}">
			<div class="pet-action-editor-picker-page__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Material Pool / ${escapeHtml(actionGroup.slot)}</p>
					<h2>${escapeHtml(actionGroup.definition.name)}</h2>
					<p class="pet-console-section__caption">管理这个动作组的多张素材；运行时会从启用素材中随机挑选，封面用于卡片预览。</p>
				</div>
				<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-picker-page__back" type="button" data-action-editor-material-back>返回动作组列表</button>
			</div>
			<section class="pet-action-editor-material-pool">
				<div class="pet-action-editor-material-pool__summary">
					<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-material-count="${escapeHtml(actionGroup.id)}">${persistentMaterials.length} 张素材</span>
					<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-material-enabled-count="${escapeHtml(actionGroup.id)}">${actionGroup.materialPool.enabledMaterials.filter((material) => !material.isLegacySingleMaterial).length} 张启用</span>
				</div>
				${materialListMarkup}
			</section>
			<section class="pet-action-editor-material-pool__catalog" aria-label="可加入素材">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Add Material</p>
					<h3>从当前套组图库加入</h3>
				</div>
				<div class="pet-action-editor-material-pool__catalog-grid">
					${catalogItems
            .filter((item) => item.assetRef)
            .map((item) => {
              const assetRef = item.assetRef as SuiteAssetRef;
              const refId = formatActionEditorAssetRefId(assetRef);
              const isAdded = existingRefIds.has(refId);
              return `
								<button class="pet-action-editor-material-pool__catalog-item" type="button" data-action-editor-material-add="${escapeHtml(actionGroup.id)}" data-action-editor-material-catalog-item="${escapeHtml(item.id)}"${isAdded ? " disabled" : ""}>
									<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.title)}" />
									<span>${escapeHtml(item.title)}</span>
									<strong>${isAdded ? "已加入" : "加入"}</strong>
								</button>
							`.trim();
            })
            .join("")}
				</div>
			</section>
		</div>
	`.trim();
}

export function renderActionEditorPickerPage({
  actionGroup,
  slot,
  appearance,
  systemItems,
  galleryItems,
  searchQuery,
  currentItemId,
  preferencesSnapshot,
}: {
  actionGroup: PetActionEditorActionGroup;
  slot: PetVisualSlot;
  appearance: PetAppearanceConfig;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  searchQuery: string;
  currentItemId: string | null;
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
  const actionSummary = actionGroup.summary.runtimeActionSummary;
  const groupDefinition = actionGroup.definition;
  const appliedImageSrc =
    actionGroup.source === "user"
      ? (actionGroup.resolvedVisual?.src ??
        resolveAssetForSlot(appearance, slot).src)
      : undefined;

  return `
		<div class="pet-action-editor-picker-page" data-action-editor-picker-page="${slot}">
			<div class="pet-action-editor-picker-page__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Action Editor / ${groupDefinition.behaviorState}</p>
					<h2>${groupDefinition.name}</h2>
					<p class="pet-console-section__caption">为 ${slot} 选择图片。${actionSummary}。搜索、当前项、已应用项与失败反馈继续在这个子页内完成；返回后回到动作组平铺列表。</p>
				</div>
			</div>
			${renderActionEditorPicker({
        slot,
        actionSummary,
        appearance,
        appliedImageSrc,
        systemItems,
        galleryItems,
        searchQuery,
        currentItemId,
        preferencesSnapshot,
      })}
		</div>
	`.trim();
}

export function renderCustomActionGroupImagePickerPage({
  draft,
  systemItems,
  galleryItems,
  searchQuery,
  currentItemId,
  preferencesSnapshot,
}: {
  draft: CustomActionGroupDraft;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  searchQuery: string;
  currentItemId: string | null;
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
}): string {
  const pickerItems = createActionEditorPickerItems({
    systemItems,
    galleryItems,
    searchQuery,
    preferencesSnapshot,
  });
  const appliedItemId = resolveActionEditorPickerAppliedItemIdBySrc({
    imageSrc: draft.imageSrc,
    systemItems,
    galleryItems,
  });
  const activeCurrentItemId =
    currentItemId ??
    resolveActionEditorPickerDefaultCurrentItemId({
      pickerItems,
      galleryItems,
      appliedItemId,
    });

  return `
		<div class="pet-action-editor-picker-page" data-action-editor-create-group-picker-page="${draft.visualSlot}">
			<div class="pet-action-editor-picker-page__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Add Action Group / Image</p>
					<h2>选择动作组图片</h2>
					<p class="pet-console-section__caption">点击图片素材即可选中并返回增加动作组表单；所选图片只保存到这个新动作组。</p>
				</div>
			</div>
			<section class="pet-action-editor-picker" data-action-editor-picker data-action-editor-picker-applied-item="${escapeHtml(appliedItemId ?? "")}">
				<div class="pet-action-editor-picker__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">Picker / ${draft.visualSlot}</p>
						<h3>轻量图片选择器</h3>
						<p class="pet-console-section__caption">当前增加动作组：${escapeHtml(draft.name)}</p>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-picker-page__back" type="button" data-action-editor-picker-back>返回增加动作组</button>
				</div>
				<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-create-group-picker-search-${draft.visualSlot}">
					<svg class="pet-action-editor-picker__search-icon" data-action-editor-picker-search-icon viewBox="0 0 18 18" fill="none" aria-hidden="true">
						<circle cx="8" cy="8" r="4.75" stroke="currentColor" stroke-width="1.5" />
						<path d="M11.5 11.5L14.25 14.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					</svg>
					<input id="action-editor-create-group-picker-search-${draft.visualSlot}" data-action-editor-picker-search type="search" placeholder="" aria-label="Search images" value="${escapeHtml(searchQuery)}" />
				</label>
				<div class="pet-action-editor-picker__grid">
					${renderActionEditorPickerItemsMarkup({
            pickerItems,
            appliedItemId,
            activeCurrentItemId,
            preferencesSnapshot,
          })}
				</div>
			</section>
		</div>
	`.trim();
}

export function createActionEditorCreatedActionGroupId(): string {
  return `created-free-activity-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function getCustomActionGroupSlotOptions(
  _actionGroups: readonly PetActionEditorActionGroup[],
  actionGroupSettings: Partial<
    Record<PetVisualSlot, PetActionGroupSetting>
  > = {},
  stateGroupId?: PetActionEditorStateGroupId,
): PetActionEditorActionGroup[] {
  return createDesktopPetActionEditorModel({
    appearanceSources: {},
    actionGroupSettings,
  }).actionGroups.filter(
    (actionGroup) =>
      actionGroup.definition.behaviorState !== "idle" &&
      (!stateGroupId ||
        actionGroup.definition.behaviorState === stateGroupId) &&
      actionGroup.source !== "user",
  );
}

function renderCustomActionGroupTemplateOptions(
  selectedAppliedActionId: string | null,
): string {
  return getFreeActivityActionTemplateCatalog()
    .map((action) => {
      const selected = action.reviewActionId === selectedAppliedActionId;

      return `
				<option value="${escapeHtml(action.reviewActionId)}"${selected ? " selected" : ""}>${escapeHtml(action.label)}</option>
			`.trim();
    })
    .join("");
}

export function renderCustomActionGroupForm({
  actionGroups,
  actionGroupSettings,
  imageItems,
  draft,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  imageItems: readonly (PetGalleryItem | PetSystemGalleryItem)[];
  draft: CustomActionGroupDraft | null;
}): string {
  const slotOptions = getCustomActionGroupSlotOptions(
    actionGroups,
    actionGroupSettings,
  );
  const stateGroupOptions =
    createCustomActionGroupStateGroupOptions(slotOptions);
  const initialStateGroupId =
    draft?.stateGroupId ?? stateGroupOptions[0]?.value ?? "free-activity";
  const visibleSlotOptions = getCustomActionGroupSlotOptions(
    actionGroups,
    actionGroupSettings,
    initialStateGroupId,
  );
  const initialActionGroup = slotOptions[0];
  const initialSlot =
    draft?.visualSlot ??
    visibleSlotOptions[0]?.slot ??
    initialActionGroup?.slot ??
    "rest-phone";
  const initialSlotActionGroup =
    visibleSlotOptions.find(
      (actionGroup) => actionGroup.slot === initialSlot,
    ) ??
    visibleSlotOptions[0] ??
    initialActionGroup;
  const initialName =
    draft?.name ??
    (initialSlotActionGroup
      ? `${initialSlotActionGroup.definition.name} 副本`
      : "新增动作组");
  const initialImageSrc = draft?.imageSrc ?? imageItems[0]?.src ?? "";
  const selectedImageItem = imageItems.find(
    (item) => item.src === initialImageSrc,
  );
  const selectedImageLabel = selectedImageItem
    ? "name" in selectedImageItem
      ? selectedImageItem.name
      : selectedImageItem.title
    : "默认图片";
  const initialSelectedAppliedActionId =
    draft?.selectedAppliedActionId ??
    initialSlotActionGroup?.editable.selectedAppliedActionId ??
    getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
    null;
  const initialPreviewAction =
    initialSelectedAppliedActionId === null
      ? null
      : (getFreeActivityActionTemplateCatalog().find(
          (action) => action.reviewActionId === initialSelectedAppliedActionId,
        ) ?? null);
  const initialDurationMs =
    draft?.durationMs ?? initialActionGroup?.editable.durationMs ?? 5_000;

  return `
		<form class="pet-action-editor-picker-page pet-action-editor-create-group-page" data-action-editor-create-group-form>
			<div class="pet-action-editor-picker-page__header">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-create-group-cancel>返回动作编辑</button>
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Add Action Group</p>
					<h3>增加动作组</h3>
					<p class="pet-console-section__caption">添加一个非静息动作组；素材、模板和时长会保存到这条用户动作组记录中。</p>
				</div>
			</div>
			<div class="pet-action-editor-create-group-page__body" data-action-editor-create-group-layout>
				<div class="pet-action-editor-create-group-page__preview-column" data-action-editor-create-group-preview-column>
					<button class="pet-console-asset-card__preview-button pet-action-editor-action-card__preview-trigger" type="button" data-action-editor-create-group-image-preview-trigger aria-label="选择新增动作组图片：${escapeHtml(selectedImageLabel)}">
						<span class="pet-console-asset-card__preview-wrap pet-action-editor-action-card__preview-wrap">
							<span class="pet-console-asset-card__preview-label">Preview</span>
							${renderActionEditorActionGroupPreviewMedia({
                slot: initialSlot,
                name: initialName,
                previewSrc: initialImageSrc,
                usesSystemDefault: false,
                previewAppliedActionId:
                  initialPreviewAction?.reviewActionId ?? null,
                previewRuntimePlaybackType:
                  initialPreviewAction?.playbackMode ?? null,
                previewAppliedActionEffectPresets:
                  initialPreviewAction?.effectPresets.join(" ") ?? "",
                imageMarkerAttribute:
                  "data-action-editor-create-group-image-preview",
              })}
						</span>
					</button>
					<p class="pet-action-editor-create-group-page__preview-note">点击左侧预览即可从当前套组图库更换图片；它不会覆盖同槽位的系统动作组。</p>
				</div>
				<div class="pet-action-editor-create-group-page__parameters" data-action-editor-create-group-parameters>
					<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__name-field" for="action-editor-create-group-name">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作组名称</span>
						</div>
						<input id="action-editor-create-group-name" data-action-editor-create-group-name type="text" value="${escapeHtml(initialName)}" />
						<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">这个名称只属于新建的动作组。</span>
					</label>
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-create-group-state-group">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">归属状态组</span>
						</div>
						<select id="action-editor-create-group-state-group" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select" data-action-editor-create-group-state-group>
							${stateGroupOptions
                .map((option) =>
                  `
										<option value="${escapeHtml(option.value)}"${option.value === initialStateGroupId ? " selected" : ""}>${escapeHtml(option.label)}</option>
									`.trim(),
                )
                .join("")}
						</select>
						<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">静息状态组作为系统兜底，不参与新增。</span>
					</label>
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-create-group-slot">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">基准动作槽位</span>
						</div>
						<select id="action-editor-create-group-slot" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select" data-action-editor-create-group-slot>
							${visibleSlotOptions
                .map((actionGroup) =>
                  `
										<option value="${escapeHtml(actionGroup.slot)}"${actionGroup.slot === initialSlot ? " selected" : ""}>${escapeHtml(actionGroup.definition.name)}</option>
									`.trim(),
                )
                .join("")}
						</select>
						<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">新动作组会复用这个槽位的运行时语义，但拥有自己的图片、模板和时长。</span>
					</label>
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-create-group-template">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作模板</span>
						</div>
						<select id="action-editor-create-group-template" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select" data-action-editor-create-group-template>
							${renderCustomActionGroupTemplateOptions(initialSelectedAppliedActionId)}
						</select>
						<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">可从所有运行时动作模板中选择，提交后会成为这组动作的默认模板。</span>
					</label>
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-create-group-duration">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作时长</span>
							<output data-action-editor-create-group-duration-output>${formatDuration(initialDurationMs)}</output>
						</div>
						<input id="action-editor-create-group-duration" data-action-editor-create-group-duration type="range" min="2000" max="20000" step="500" value="${initialDurationMs}" />
						<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">沿用动作编辑卡片的时长范围。</span>
					</label>
				</div>
			</div>
			<div class="pet-console-toolbar">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-create-group-cancel>取消</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="submit" data-action-editor-create-group-submit>提交动作组</button>
			</div>
		</form>
	`.trim();
}

function createCustomActionGroupStateGroupOptions(
  slotOptions: readonly PetActionEditorActionGroup[],
): Array<{ value: PetActionEditorStateGroupId; label: string }> {
  const options: Array<{ value: PetActionEditorStateGroupId; label: string }> =
    [];

  for (const actionGroup of slotOptions) {
    const value = actionGroup.definition.behaviorState;

    if (options.some((option) => option.value === value)) {
      continue;
    }

    options.push({
      value,
      label: actionGroup.definition.stateGroupTag,
    });
  }

  return options;
}

export function formatActionEditorActionSummaryMeta({
  durationMs,
  runtimeActionSummary,
  statusLabel,
  materialSummary,
}: {
  durationMs: number;
  runtimeActionSummary: string;
  statusLabel: string;
  materialSummary?: string;
}): string {
  return [
    formatDuration(durationMs),
    runtimeActionSummary,
    statusLabel,
    materialSummary,
  ].filter(Boolean).join(" · ");
}

export function resolveActionEditorActionGroupStatusLabel(
  actionGroup: PetActionEditorActionGroup,
): "Custom" | "Default" {
  return actionGroup.editable.isCustomized ? "Custom" : "Default";
}

export function resolveActionEditorActionGroupPanelState({
  actionGroupId,
  appearance,
  appearanceSources,
  actionGroupSettings,
  actionGroups,
  actionGroupMaterialPools,
  createdActionGroups = [],
  removedActionEditorActionGroupIds,
}: {
  actionGroupId: string;
  appearance: PetAppearanceConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  actionGroupMaterialPools?: PetActionEditorResolvedActionGroupMaterialPool[];
  createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
  removedActionEditorActionGroupIds: string[];
}): {
  durationMs: number;
  statusLabel: string;
  runtimeActionSummary: string;
  selectedAppliedActionId: string | null;
  selectedTemplatePlaybackLabel: string | null;
  previewMediaMarkup: string;
  materialSummary: string;
} | null {
  const actionEditorModel = createDesktopPetActionEditorModel({
    appearanceSources,
    actionGroupSettings,
    actionGroups,
    actionGroupMaterialPools,
    createdActionGroups,
    removedActionEditorActionGroupIds,
  });
  const actionGroup = actionEditorModel.actionGroups.find(
    (entry) => entry.id === actionGroupId,
  );

  if (!actionGroup) {
    return null;
  }
  const slot = actionGroup.slot;
  const previewSrc =
    actionGroup.materialPool?.coverMaterial?.src ??
    (actionGroup.source === "user" && actionGroup.resolvedVisual?.src
      ? actionGroup.resolvedVisual.src
      : resolveAssetForSlot(appearance, slot).src);

  return {
    durationMs: actionGroup.editable.durationMs,
    statusLabel: resolveActionEditorActionGroupStatusLabel(actionGroup),
    runtimeActionSummary: actionGroup.summary.runtimeActionSummary,
    selectedAppliedActionId: actionGroup.summary.selectedAppliedActionId,
    selectedTemplatePlaybackLabel:
      actionGroup.summary.selectedTemplatePlaybackLabel,
    materialSummary: formatActionEditorMaterialPoolSummary(actionGroup),
    previewMediaMarkup: renderActionEditorActionGroupPreviewMedia({
      slot,
      name: actionGroup.definition.name,
      previewSrc,
      usesSystemDefault: actionGroup.summary.usesSystemDefault,
      previewAppliedActionId: actionGroup.summary.previewAppliedActionId,
      previewRuntimePlaybackType:
        actionGroup.summary.previewRuntimePlaybackType ??
        actionGroup.summary.previewTemplatePlaybackType,
      previewAppliedActionEffectPresets:
        actionGroup.summary.previewAppliedActionEffectPresets,
    }),
  };
}

function formatActionEditorMaterialPoolSummary(
  actionGroup: PetActionEditorActionGroup,
): string {
  if (!actionGroup.materialPool) {
    return "单素材";
  }

  const materialCount = actionGroup.materialPool.materials.filter(
    (material) => !material.isLegacySingleMaterial,
  ).length;
  const enabledCount = actionGroup.materialPool.enabledMaterials.filter(
    (material) => !material.isLegacySingleMaterial,
  ).length;

  if (materialCount === 0) {
    return actionGroup.materialPool.usesLegacySingleMaterial
      ? "单素材"
      : "未配置素材池";
  }

  return `${enabledCount}/${materialCount} 张素材启用`;
}

function getActionEditorStateGroupFilterOptions(
  actionGroups: readonly PetActionEditorActionGroup[],
): Array<{
  id: PetActionEditorActionGroupFilter;
  label: string;
  count: number;
}> {
  const options: Array<{
    id: PetActionEditorActionGroupFilter;
    label: string;
    count: number;
  }> = [{ id: "all", label: "全部", count: actionGroups.length }];

  for (const actionGroup of actionGroups) {
    const existingOption = options.find(
      (option) => option.id === actionGroup.definition.behaviorState,
    );

    if (existingOption) {
      existingOption.count += 1;
      continue;
    }

    options.push({
      id: actionGroup.definition.behaviorState,
      label: actionGroup.definition.stateGroupTag,
      count: 1,
    });
  }

  return options;
}

function getActionEditorFilteredActionGroupCount({
  actionGroups,
  filter,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  filter: PetActionEditorActionGroupFilter;
}): number {
  if (filter === "all") {
    return actionGroups.length;
  }

  return actionGroups.filter(
    (actionGroup) => actionGroup.definition.behaviorState === filter,
  ).length;
}

export function getActionEditorActionGroupPageCount(itemCount: number): number {
  return Math.max(
    1,
    Math.ceil(itemCount / ACTION_EDITOR_ACTION_GROUPS_PER_PAGE),
  );
}

function renderActionEditorActionGroupListToolbar({
  actionGroups,
  activeFilter,
  activePage,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  activeFilter: PetActionEditorActionGroupFilter;
  activePage: number;
}): string {
  const filterOptions = getActionEditorStateGroupFilterOptions(actionGroups);
  const activeOption =
    filterOptions.find((option) => option.id === activeFilter) ??
    filterOptions[0];
  const filteredCount = getActionEditorFilteredActionGroupCount({
    actionGroups,
    filter: activeOption.id,
  });
  const pageCount = getActionEditorActionGroupPageCount(filteredCount);
  const clampedPage = Math.min(Math.max(activePage, 1), pageCount);

  return `
		<div class="pet-action-editor-list-controls" data-action-editor-list-toolbar>
			<div class="pet-action-editor-list-controls__filters" role="group" aria-label="按状态组筛选动作组">
				${filterOptions
          .map(
            (option) => `
							<button
								class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-list-controls__filter"
								type="button"
								data-action-editor-state-filter="${option.id}"
								aria-pressed="${option.id === activeOption.id ? "true" : "false"}"
							>
								${option.label}
							</button>
						`,
          )
          .join("")}
			</div>
			<div class="pet-action-editor-list-controls__meta">
				<span data-action-editor-list-summary>${activeOption.label} · ${filteredCount} 项</span>
				<div class="pet-action-editor-pagination" data-action-editor-pagination-controls>
					<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-pagination__action" type="button" data-action-editor-pagination="previous"${clampedPage <= 1 ? " disabled" : ""}>上一页</button>
					<span class="pet-action-editor-pagination__status" data-action-editor-pagination-status>第 ${clampedPage}/${pageCount} 页</span>
					<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-pagination__action" type="button" data-action-editor-pagination="next"${clampedPage >= pageCount ? " disabled" : ""}>下一页</button>
				</div>
			</div>
		</div>
	`.trim();
}

export function renderActionEditorActionCardList({
  actionGroups,
  appearance,
  triggerBindings,
  activeFilter,
  activePage,
  openMenuId,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  appearance: PetAppearanceConfig;
  triggerBindings: PetTriggerBindings;
  activeFilter: PetActionEditorActionGroupFilter;
  activePage: number;
  openMenuId: string | null;
}): string {
  const canDeleteActionGroup = (
    actionGroup: PetActionEditorActionGroup,
  ): boolean => actionGroup.authoringPolicy?.canDelete ?? true;
  const renderActionGroupMenu = ({
    actionGroupId,
    canDelete,
  }: {
    actionGroupId: string;
    canDelete: boolean;
  }): string => {
    const menuOpen = openMenuId === actionGroupId;
    const menuId = `action-editor-action-group-menu-${actionGroupId}`;
    const disabledDeleteAttributes = canDelete
      ? ""
      : ' disabled aria-disabled="true" title="默认待机动作组是系统兜底，始终保留。"';

    return `
			<div class="pet-action-editor-action-card__menu-wrap">
				<button class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-action-editor-action-card__menu-trigger" type="button" data-action-editor-action-group-menu-trigger="${actionGroupId}" aria-haspopup="menu" aria-controls="${menuId}" aria-expanded="${menuOpen ? "true" : "false"}" aria-label="更多操作">⋯</button>
				<div class="${PET_CONSOLE_UI_CLASSES.menu} pet-action-editor-action-card__menu" id="${menuId}" data-action-editor-action-group-menu="${actionGroupId}" role="menu"${menuOpen ? "" : " hidden"}>
					<button class="pet-context-menu__action" type="button" role="menuitem" data-destructive="true" data-action-editor-action-group-menu-action="delete" data-action-editor-delete-action-group="${actionGroupId}"${disabledDeleteAttributes}>删除动作组</button>
				</div>
			</div>
		`.trim();
  };

  return `
		${renderActionEditorActionGroupListToolbar({
      actionGroups,
      activeFilter,
      activePage,
    })}
		<div class="pet-action-editor-action-card-list" aria-label="Action Editor action groups">
			${actionGroups
        .map((actionGroup) => {
          const groupDefinition = actionGroup.definition;
          const editable = actionGroup.editable;
          const summary = actionGroup.summary;
          const actionGroupId = escapeHtml(actionGroup.id);
          const actionGroupSlot = escapeHtml(actionGroup.slot);
          const actionGroupSource = actionGroup.source ?? "system";
          const previewSrc = resolveAssetForSlot(
            appearance,
            actionGroup.slot,
          ).src;
          const previewMediaSrc =
            actionGroup.materialPool?.coverMaterial?.src ??
            actionGroup.resolvedVisual?.src ??
            previewSrc;
          const previewMedia = renderActionEditorActionGroupPreviewMedia({
            slot: actionGroup.slot,
            name: groupDefinition.name,
            previewSrc: previewMediaSrc,
            usesSystemDefault: summary.usesSystemDefault,
            previewAppliedActionId: summary.previewAppliedActionId,
            previewRuntimePlaybackType:
              summary.previewRuntimePlaybackType ??
              summary.previewTemplatePlaybackType,
            previewAppliedActionEffectPresets:
              summary.previewAppliedActionEffectPresets,
          });
          const statusLabel =
            resolveActionEditorActionGroupStatusLabel(actionGroup);
          const actionSummary = summary.runtimeActionSummary;
          const selectDisabled =
            !summary.canSwitchAction ||
            !(actionGroup.authoringPolicy?.canEditTemplate ?? true);
          const boundTriggerOptions =
            ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS.filter(({ token }) =>
              isActionEditorActionGroupMatchedByTrigger({
                actionGroup,
                token,
                triggerBindings,
              }),
            ).slice(0, 1);
          const triggerTagsMarkup =
            boundTriggerOptions.length === 0
              ? `<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-trigger-tag="unbound">未绑定触发</span>`
              : boundTriggerOptions
                  .map(
                    ({ token, label }) =>
                      `<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-trigger-tag="${token}">${label}</span>`,
                  )
                  .join("");
          const triggerFieldMarkup = renderActionEditorTriggerField({
            actionGroup,
            triggerBindings,
          });
          const actionFieldLabel = "动作模板";
          const actionFieldHint =
            summary.selectedTemplateFailureReason ??
            (summary.availableAppliedActions.length === 0
              ? "该动作组尚未注册模板。"
              : "修改后会在下次进入该动作组时生效。");
          const playbackFieldMarkup =
            summary.selectedTemplatePlaybackLabel === null
              ? ""
              : `
								<label class="${PET_CONSOLE_UI_CLASSES.field}">
									<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
										<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">播放类型</span>
									</div>
									<output data-action-editor-template-playback="${actionGroupId}">${summary.selectedTemplatePlaybackLabel}</output>
									<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">播放类型由当前动作模板决定，不在这里单独修改。</span>
								</label>
							`.trim();
          const idleDefaultOption = summary.usesSystemDefault
            ? '<option value="" selected>默认待机</option>'
            : "";
          const materialSummary =
            formatActionEditorMaterialPoolSummary(actionGroup);
          const cardSummaryMeta = `${groupDefinition.stateGroupName} · ${formatDuration(editable.durationMs)} · ${actionSummary} · ${materialSummary}`;
          const explanation = `${groupDefinition.description}${groupDefinition.stateGroupRuleSummary}`;
          const escapedExplanation = escapeHtml(explanation);
          const canDelete = canDeleteActionGroup(actionGroup);
          const resetImageAttributes =
            actionGroup.source === "user"
              ? `data-action-editor-reset-action-group-image="${actionGroupId}"${actionGroup.resolvedVisual ? "" : " disabled"}`
              : `data-action-editor-reset-action-group-image="${actionGroupId}" data-action="reset-action-editor-asset" data-slot="${actionGroupSlot}"${editable.isCustomized ? "" : " disabled"}`;

          return `
					<article class="${PET_CONSOLE_UI_CLASSES.surfaceCard} pet-action-editor-action-card" data-action-editor-action-card="${actionGroupSlot}" data-action-editor-action-card-id="${actionGroupId}" data-action-editor-action-card-source="${actionGroupSource}" data-action-editor-state-group="${groupDefinition.behaviorState}" data-action-editor-system-role="${groupDefinition.systemRole ?? ""}" data-action-editor-uses-system-default="${summary.usesSystemDefault ? "true" : "false"}">
								<div class="pet-action-editor-action-card__header">
									<div class="pet-action-editor-action-card__copy">
										<h3>${groupDefinition.name}</h3>
										<p class="pet-action-editor-action-card__description" title="${escapedExplanation}">${escapedExplanation}</p>
									</div>
									<div class="pet-action-editor-action-card__meta-stack">
										<div class="pet-action-editor-action-card__menu-row">
											<div class="pet-action-editor-action-card__tag-row" aria-label="动作组标签">
												<span class="${PET_CONSOLE_UI_CLASSES.tag}" data-action-editor-state-tag="${groupDefinition.behaviorState}">${groupDefinition.stateGroupTag}</span>
												${triggerTagsMarkup}
												<strong class="${PET_CONSOLE_UI_CLASSES.tag}" data-settings-status="${actionGroupId}">${statusLabel}</strong>
											</div>
											${renderActionGroupMenu({ actionGroupId: actionGroup.id, canDelete })}
										</div>
										<p class="pet-action-editor-action-card__summary-meta" data-action-editor-summary-meta="${actionGroupId}" data-action-editor-runtime-action-summary="${actionSummary}">${cardSummaryMeta}</p>
									</div>
								</div>
								<div class="pet-action-editor-action-card__body">
									<div class="pet-action-editor-action-card__preview-column">
										<div class="pet-action-editor-action-card__preview-shell">
											<button
												class="pet-console-asset-card__preview-button pet-action-editor-action-card__preview-trigger"
												type="button"
												data-action-editor-preview-trigger="${actionGroupId}"
												aria-label="预览 ${groupDefinition.name}"
											>
												<span class="pet-console-asset-card__preview-wrap pet-action-editor-action-card__preview-wrap">
													<span class="pet-console-asset-card__preview-label">Preview</span>
													${previewMedia}
												</span>
											</button>
											<div class="pet-action-editor-action-card__preview-actions" data-action-editor-preview-actions>
												<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-action-editor-choose-library="${actionGroupId}">更换图片</button>
												<button class="${PET_CONSOLE_UI_CLASSES.button}" type="button" data-action-editor-manage-materials="${actionGroupId}">管理素材池</button>
												<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" ${resetImageAttributes}>恢复默认</button>
											</div>
										</div>
										<p class="pet-action-editor-action-card__material-summary" data-action-editor-material-summary="${actionGroupId}">${materialSummary}</p>
									</div>
									<div class="pet-action-editor-action-card__controls">
										<details class="pet-action-editor-action-card__advanced" data-action-editor-advanced="${actionGroupId}">
											<summary class="pet-action-editor-action-card__advanced-summary">
												<span>高级参数</span>
												<small>${formatDuration(editable.durationMs)} · ${actionSummary}</small>
											</summary>
											<div class="pet-action-editor-action-card__field-grid">
												<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-duration-${actionGroupId}">
													<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
														<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">停留时长</span>
														<output data-action-editor-duration-output="${actionGroupId}">${formatDuration(editable.durationMs)}</output>
													</div>
													<input id="action-editor-duration-${actionGroupId}" data-action-editor-duration="${actionGroupId}" type="range" min="2000" max="20000" step="500" value="${editable.durationMs}" />
													<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">修改后会同步更新该动作组的停留时长；动作模板会在下次进入该动作组时生效。</span>
												</label>
												<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-action-template-${actionGroupId}">
													<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
														<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">${actionFieldLabel}</span>
													</div>
													<select id="action-editor-action-template-${actionGroupId}" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select" data-action-editor-action-template="${actionGroupId}"${selectDisabled ? " disabled" : ""}>
														${
                              summary.availableAppliedActions.length === 0
                                ? `<option value="" selected>该动作组尚未注册模板</option>`
                                : `${idleDefaultOption}${summary.availableAppliedActions
                                    .map(
                                      (action) =>
                                        `<option value="${action.id}"${action.id === summary.selectedAppliedActionId ? " selected" : ""}>${action.label}</option>`,
                                    )
                                    .join("")}`
                            }
													</select>
													<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">${actionFieldHint}</span>
												</label>
												${triggerFieldMarkup}
												${playbackFieldMarkup}
											</div>
										</details>
									</div>
								</div>
							</article>
						`;
        })
        .join("")}
		</div>
	`.trim();
}

const ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS = [
  {
    token: "pet-click.head",
    label: "点击头部",
    hint: "保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。",
  },
  {
    token: "pet-click.body",
    label: "点击身体",
    hint: "保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。",
  },
  {
    token: "context-menu.feedback",
    label: "右键菜单反馈",
    hint: "保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。",
  },
  {
    token: "scheduler.free-activity",
    label: "空闲自由活动",
    hint: "选择一个自由活动动作组作为空闲自动触发目标；无响应表示跳过自由活动。",
  },
  {
    token: "ai.action.expression",
    label: "星星眼时播放",
    hint: "AI 请求星星眼表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-singing",
    label: "唱歌时播放",
    hint: "AI 请求唱歌表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-crying",
    label: "大哭时播放",
    hint: "AI 请求大哭表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-angry",
    label: "生气时播放",
    hint: "AI 请求生气表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-happy",
    label: "开心表情时播放",
    hint: "AI 请求开心表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-sleepy",
    label: "困倦时播放",
    hint: "AI 请求困倦表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-smug",
    label: "得意时播放",
    hint: "AI 请求得意表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-confused",
    label: "疑惑时播放",
    hint: "AI 请求疑惑表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.expression.happy",
    label: "开心时播放",
    hint: "AI 触发开心情绪时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.expression.shy",
    label: "害羞时播放",
    hint: "AI 触发害羞情绪时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.presence.thinking",
    label: "思考时播放",
    hint: "聊天等待模型回复时优先播放这里绑定的动作组。",
  },
] as const satisfies ReadonlyArray<{
  token: PetTriggerToken;
  label: string;
  hint: string;
}>;

const ACTION_EDITOR_TRIGGER_SOURCE_OPTIONS = [
  { source: "none", label: "无触发" },
  { source: "scheduler", label: "空闲自动" },
  { source: "user", label: "用户操作" },
  { source: "ai", label: "AI 情绪入口" },
] as const satisfies ReadonlyArray<{
  source: ActionEditorTriggerSource;
  label: string;
}>;

const ACTION_EDITOR_TRIGGER_TOKEN_SOURCES: Record<
  PetTriggerToken,
  Exclude<ActionEditorTriggerSource, "none">
> = {
  "pet-click.head": "user",
  "pet-click.body": "user",
  "context-menu.feedback": "user",
  "scheduler.free-activity": "scheduler",
  "ai.action.expression": "ai",
  "ai.action.expression-singing": "ai",
  "ai.action.expression-crying": "ai",
  "ai.action.expression-angry": "ai",
  "ai.action.expression-happy": "ai",
  "ai.action.expression-sleepy": "ai",
  "ai.action.expression-smug": "ai",
  "ai.action.expression-confused": "ai",
  "ai.expression.happy": "ai",
  "ai.expression.shy": "ai",
  "ai.presence.thinking": "ai",
};

function resolveActionEditorTriggerOptionsForSource(
  source: ActionEditorTriggerSource,
): Array<(typeof ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS)[number]> {
  if (source === "none") {
    return [];
  }

  return ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS.filter(
    (option) => ACTION_EDITOR_TRIGGER_TOKEN_SOURCES[option.token] === source,
  );
}

function isActionEditorActionGroupMatchedByTrigger({
  actionGroup,
  token,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  token: PetTriggerToken;
  triggerBindings: PetTriggerBindings;
}): boolean {
  const binding = triggerBindings[token];

  if (
    token === "scheduler.free-activity" &&
    binding === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
  ) {
    return actionGroup.summary.stateGroupId === "free-activity";
  }

  return binding === actionGroup.id;
}

function resolveActionEditorTriggerSourceOptions({
  actionGroup,
}: {
  actionGroup: PetActionEditorActionGroup;
}): Array<(typeof ACTION_EDITOR_TRIGGER_SOURCE_OPTIONS)[number]> {
  if (!(actionGroup.authoringPolicy?.canBindToTriggers ?? true)) {
    return [];
  }

  return ACTION_EDITOR_TRIGGER_SOURCE_OPTIONS.filter(
    (option) =>
      option.source !== "scheduler" ||
      actionGroup.summary.stateGroupId === "free-activity",
  );
}

function renderActionEditorTriggerTargetControl({
  actionGroupId,
  source,
  token,
}: {
  actionGroupId: string;
  source: ActionEditorTriggerSource;
  token: PetTriggerToken | null;
}): string {
  if (source === "scheduler") {
    return `
			<div class="pet-action-editor-action-card__trigger-fixed-target" data-action-editor-trigger-fixed-target="${actionGroupId}">
				随机自由活动
			</div>
		`.trim();
  }

  const tokenOptions = resolveActionEditorTriggerOptionsForSource(source);

  if (tokenOptions.length === 0) {
    return "";
  }

  return `
		<select class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select pet-action-editor-action-card__trigger-target" data-action-editor-trigger-target="${actionGroupId}">
			${tokenOptions
        .map(
          (option) =>
            `<option value="${option.token}"${option.token === token ? " selected" : ""}>${option.label}</option>`,
        )
        .join("")}
		</select>
	`.trim();
}

function renderActionEditorTriggerRuleRow({
  actionGroup,
  token,
}: {
  actionGroup: PetActionEditorActionGroup;
  token: PetTriggerToken | null;
}): string {
  const actionGroupId = escapeHtml(actionGroup.id);
  const source: ActionEditorTriggerSource = token
    ? ACTION_EDITOR_TRIGGER_TOKEN_SOURCES[token]
    : "none";
  const sourceOptions = resolveActionEditorTriggerSourceOptions({
    actionGroup,
  });

  return `
		<div class="pet-action-editor-action-card__trigger-rule" data-action-editor-trigger-rule="${actionGroupId}" data-action-editor-trigger-current-token="${token ?? ""}">
			<select class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select pet-action-editor-action-card__trigger-source" data-action-editor-trigger-source="${actionGroupId}">
				${sourceOptions
          .map(
            (option) =>
              `<option value="${option.source}"${option.source === source ? " selected" : ""}>${option.label}</option>`,
          )
          .join("")}
			</select>
			${renderActionEditorTriggerTargetControl({
        actionGroupId,
        source,
        token,
      })}
		</div>
	`.trim();
}

function resolveActionEditorPrimaryTriggerToken({
  actionGroup,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  triggerBindings: PetTriggerBindings;
}): PetTriggerToken | null {
  return (
    ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS.find(({ token }) =>
      isActionEditorActionGroupMatchedByTrigger({
        actionGroup,
        token,
        triggerBindings,
      }),
    )?.token ?? null
  );
}

function renderActionEditorTriggerField({
  actionGroup,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  triggerBindings: PetTriggerBindings;
}): string {
  const sourceOptions = resolveActionEditorTriggerSourceOptions({
    actionGroup,
  });

  if (sourceOptions.length === 0) {
    return `
			<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-action-card__trigger-field">
				<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
					<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">触发方式</span>
				</div>
				<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">这个动作组暂不支持触发绑定。</span>
			</label>
		`.trim();
  }

  const primaryToken = resolveActionEditorPrimaryTriggerToken({
    actionGroup,
    triggerBindings,
  });

  return `
		<fieldset class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-action-card__trigger-field">
			<legend class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">触发方式</legend>
			<div class="pet-action-editor-action-card__trigger-rules" data-action-editor-trigger-rules="${escapeHtml(actionGroup.id)}">
				${renderActionEditorTriggerRuleRow({
          actionGroup,
          token: primaryToken,
        })}
			</div>
			<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">每个动作组当前只绑定一种触发；需要多入口时可复制动作组再分别绑定。</span>
		</fieldset>
	`.trim();
}
