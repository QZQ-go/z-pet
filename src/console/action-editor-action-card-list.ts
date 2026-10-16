import type {
  PetActionEditorActionGroup,
  PetActionEditorActionGroupSummary,
  PetActionEditorStateGroupId,
  PetActionGroupMaterialProjection,
} from "../suite/pet-action-editor-model";
import type { PetTriggerBindings } from "../state/pet-preferences";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import {
  renderActionEditorActionGroupPreviewMedia,
  renderActionEditorEmptyPreview,
} from "./panels";
import {
  renderConsolePetStageFrame,
  type ConsolePetStageVariant,
} from "./pet-preview-stage";
import { escapeHtml, formatDuration } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import {
  ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS,
  isActionEditorActionGroupMatchedByTrigger,
  renderActionEditorTriggerField,
} from "./action-editor-trigger-field";
import {
  formatPaginatedListRangeLabel,
  getPaginatedListPageCount,
  paginateListItems,
} from "./paginated-list";
import {
  createSelectMenuController,
  renderSelectMenu,
  syncSelectMenuFromSelect,
} from "./select-menu";

export type PetActionEditorActionGroupFilter =
  | "all"
  | PetActionEditorStateGroupId;

export type PetActionEditorActionCardListMode = "materials" | "advanced";

export const ACTION_EDITOR_ACTION_GROUPS_PER_PAGE = 24;

export function mountActionEditorActionGroupListInteractions({
  root,
  signal,
  actionCards,
  filterSelect,
  currentActionSelect,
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
  onCurrentActionChange,
  onDeleteActionGroup,
}: {
  root: HTMLElement;
  signal: AbortSignal;
  actionCards: readonly HTMLElement[];
  filterSelect: HTMLSelectElement | null;
  currentActionSelect: HTMLSelectElement | null;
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
  onCurrentActionChange: (actionGroupId: string | null) => void;
  onDeleteActionGroup: (actionGroupId: string) => void;
}): void {
  const filterMenu = root.querySelector<HTMLElement>(
    "[data-action-editor-state-filter-menu]",
  );
  const currentActionMenu = root.querySelector<HTMLElement>(
    "[data-action-editor-current-action-menu]",
  );
  const { closeSelectMenus, mountSelectMenu } = createSelectMenuController({
    menus: [filterMenu, currentActionMenu].filter(
      (menu): menu is HTMLElement => menu !== null,
    ),
  });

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
    const activeOption = Array.from(filterSelect?.options ?? []).find(
      (option) => option.value === getActiveFilter(),
    );

    return activeOption?.textContent?.trim() ?? "全部";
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
    const pagination = paginateListItems({
      items: candidates,
      page: getActivePage(),
      itemsPerPage: ACTION_EDITOR_ACTION_GROUPS_PER_PAGE,
    });
    setActivePage(pagination.page);

    const visibleCards = new Set(pagination.pageItems);

    actionCards.forEach((card) => {
      card.hidden = !visibleCards.has(card);
    });

    if (filterSelect) {
      filterSelect.value = getActiveFilter();
    }
    syncSelectMenuFromSelect({ menu: filterMenu, select: filterSelect });

    if (resultSummary) {
      resultSummary.textContent = `${getActiveFilterLabel()} · ${formatPaginatedListRangeLabel(pagination)}`;
    }

    if (paginationStatus) {
      paginationStatus.textContent = `第 ${pagination.page}/${pagination.pageCount} 页`;
    }

    if (previousPageAction) {
      previousPageAction.disabled = pagination.page <= 1;
    }

    if (nextPageAction) {
      nextPageAction.disabled = pagination.page >= pagination.pageCount;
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

      if (!(target instanceof Element)) {
        return;
      }

      if (
        target.closest("[data-action-editor-action-group-menu]") ||
        target.closest("[data-action-editor-action-group-menu-trigger]") ||
        target.closest("[data-action-editor-state-filter-menu]") ||
        target.closest("[data-action-editor-current-action-menu]")
      ) {
        return;
      }

      closeSelectMenus();

      if (getOpenMenuId() !== null) {
        setOpenMenuId(null);
        syncActionGroupMenuState();
      }
    },
    { signal },
  );

  root.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") {
        return;
      }

      closeSelectMenus();

      if (getOpenMenuId() !== null) {
        setOpenMenuId(null);
        syncActionGroupMenuState();
      }
    },
    { signal },
  );

  actionGroupMenuTriggers.forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const targetId = trigger.dataset.actionEditorActionGroupMenuTrigger;

      if (!targetId) {
        return;
      }

      closeSelectMenus();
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

  filterSelect?.addEventListener("change", () => {
    setActiveFilter(filterSelect.value as PetActionEditorActionGroupFilter);
    setActivePage(1);
    syncListView();
  });
  mountSelectMenu({
    menu: filterMenu,
    select: filterSelect,
    onBeforeOpen: () => {
      setOpenMenuId(null);
      syncActionGroupMenuState();
    },
  });
  currentActionSelect?.addEventListener("change", () => {
    onCurrentActionChange(currentActionSelect.value || null);
  });
  mountSelectMenu({
    menu: currentActionMenu,
    select: currentActionSelect,
    onBeforeOpen: () => {
      setOpenMenuId(null);
      syncActionGroupMenuState();
    },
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

export function resolveActionEditorActionGroupStatusLabel(
  actionGroup: PetActionEditorActionGroup,
): "Custom" | "Default" {
  return actionGroup.editable.isCustomized ? "Custom" : "Default";
}

export function formatActionEditorMaterialPoolSummary(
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

function formatActionEditorMaterialStatus(material: {
  enabled: boolean;
  isLegacySingleMaterial: boolean;
}): string {
  if (material.isLegacySingleMaterial) {
    return "单素材";
  }

  return material.enabled ? "启用" : "停用";
}

function resolveActionEditorMaterialLabel(
  material: {
    assetRef: PetActionGroupMaterialProjection["assetRef"];
    label?: string;
  },
  fallbackLabel: string,
): string {
  const assetIdParts = material.assetRef?.assetId.split("/") ?? [];

  return (
    material.label ??
    assetIdParts[assetIdParts.length - 1] ??
    fallbackLabel
  );
}

function formatActionEditorMaterialRefKey(
  material: PetActionGroupMaterialProjection,
): string | null {
  if (!material.assetRef || material.isLegacySingleMaterial) {
    return null;
  }

  return `${material.assetRef.type}:${material.assetRef.assetId}`;
}

function renderActionEditorGalleryMaterialTile({
  actionGroup,
  material,
  isCover,
  isSelected,
  openMaterialMenuId,
  showMaterialMenu = true,
  showMaterialCaption = true,
}: {
  actionGroup: PetActionEditorActionGroup;
  material: PetActionGroupMaterialProjection;
  isCover: boolean;
  isSelected: boolean;
  openMaterialMenuId: string | null;
  showMaterialMenu?: boolean;
  showMaterialCaption?: boolean;
}): string {
  const label = escapeHtml(
    resolveActionEditorMaterialLabel(material, actionGroup.definition.name),
  );
  const stateAttribute = material.enabled ? "enabled" : "disabled";
  const status = formatActionEditorMaterialStatus(material);
  const tileLabel = isCover ? `${label}，封面` : `${label}，${status}`;
  const materialRefKey = formatActionEditorMaterialRefKey(material);
  const materialMenuId = materialRefKey
    ? `${actionGroup.id}:${materialRefKey}`
    : null;
  const materialMenuOpen =
    materialMenuId !== null && openMaterialMenuId === materialMenuId;
  const escapedMaterialRefKey = materialRefKey
    ? escapeHtml(materialRefKey)
    : "";
  const escapedMaterialMenuId = materialMenuId
    ? escapeHtml(materialMenuId)
    : "";
  const coverActionAttributes = isCover
    ? ' disabled aria-disabled="true"'
    : "";
  const materialMenuMarkup =
    !showMaterialMenu || materialRefKey === null || materialMenuId === null
      ? ""
      : `
				<div class="pet-action-editor-gallery-row__material-menu-wrap">
					<button class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-action-editor-gallery-row__material-menu-trigger" type="button" data-action-editor-material-menu-trigger="${escapedMaterialMenuId}" aria-haspopup="menu" aria-controls="action-editor-material-menu-${escapedMaterialMenuId}" aria-expanded="${materialMenuOpen ? "true" : "false"}" aria-label="${label}更多操作">⋯</button>
					<div class="${PET_CONSOLE_UI_CLASSES.menu} pet-action-editor-gallery-row__material-menu" id="action-editor-material-menu-${escapedMaterialMenuId}" data-action-editor-material-menu="${escapedMaterialMenuId}" role="menu"${materialMenuOpen ? "" : " hidden"}>
						<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-action-editor-material-toggle="${escapeHtml(actionGroup.id)}" data-action-editor-material-ref="${escapedMaterialRefKey}">${material.enabled ? "停用" : "启用"}</button>
						<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-action-editor-material-cover="${escapeHtml(actionGroup.id)}" data-action-editor-material-ref="${escapedMaterialRefKey}"${coverActionAttributes}>设为封面</button>
						<button class="${PET_CONSOLE_UI_CLASSES.menuItemDanger}" type="button" role="menuitem" data-destructive="true" data-action-editor-material-remove="${escapeHtml(actionGroup.id)}" data-action-editor-material-ref="${escapedMaterialRefKey}">移除</button>
					</div>
				</div>
			`.trim();

  const imageOnlyClass = showMaterialCaption
    ? ""
    : " pet-action-editor-gallery-row__material-tile--image-only";

  return `
		<div
			class="pet-action-editor-gallery-row__material-tile${imageOnlyClass}"
			data-action-editor-material-tile="${escapeHtml(actionGroup.id)}"
			data-action-editor-material-state="${stateAttribute}"
			data-action-editor-material-cover="${isCover ? "true" : "false"}"
			data-action-editor-material-selected="${isSelected ? "true" : "false"}"
		>
			<button
				class="pet-action-editor-gallery-row__material-preview-button"
				type="button"
				data-action-editor-preview-material="${escapeHtml(actionGroup.id)}"
				data-action-editor-preview-material-id="${escapeHtml(material.id)}"
				aria-pressed="${isSelected ? "true" : "false"}"
				aria-label="预览${tileLabel}"
			>
				<div class="pet-action-editor-gallery-row__material-thumb">
					${
          material.src
            ? `<img src="${escapeHtml(material.src)}" alt="${label}" />`
            : showMaterialCaption
              ? renderActionEditorEmptyPreview({
                slot: actionGroup.slot,
                label: "未配置素材",
              })
              : `<span class="pet-action-editor-gallery-row__image-only-empty" role="img" aria-label="${escapeHtml(label)} 未配置素材"></span>`
        }
				</div>
				${showMaterialCaption ? `<div class="pet-action-editor-gallery-row__material-caption">
					<span>${label}</span>
					<small>${escapeHtml(isCover ? "封面" : status)}</small>
				</div>` : ""}
			</button>
			${materialMenuMarkup}
		</div>
	`.trim();
}

function getActionEditorPreviewableMaterials(
  actionGroup: PetActionEditorActionGroup,
): PetActionGroupMaterialProjection[] {
  const materials = (actionGroup.materialPool?.materials ?? []).filter(
    (material) =>
      !material.isLegacySingleMaterial ||
      material.enabled ||
      material.src ||
      material.assetRef,
  );

  if (materials.length > 0 || !actionGroup.resolvedVisual?.src) {
    return materials;
  }

  return [
    {
      id: `${actionGroup.id}:applied-visual`,
      assetRef: null,
      src: actionGroup.resolvedVisual.src,
      enabled: true,
      label: actionGroup.definition.name,
      isLegacySingleMaterial: true,
    },
  ];
}

function resolveActionEditorSelectedMaterial({
  actionGroup,
  activeMaterialId,
}: {
  actionGroup: PetActionEditorActionGroup;
  activeMaterialId: string | null | undefined;
}): PetActionGroupMaterialProjection | null {
  const materials = getActionEditorPreviewableMaterials(actionGroup);

  return (
    materials.find((material) => material.id === activeMaterialId) ??
    actionGroup.materialPool?.coverMaterial ??
    materials.find((material) => material.enabled) ??
    materials[0] ??
    null
  );
}

function renderActionEditorMaterialPreviewPanel({
  actionGroup,
  activeMaterialId,
  showHeading = true,
  showRailHeader = true,
  showRailSelectedLabel = true,
  showAddAction = true,
  showMaterialMenus = true,
  showMaterialCaptions = true,
  addActionLabel = "添加素材",
  stageVariant,
  openMaterialMenuId = null,
  performanceProfile,
}: {
  actionGroup: PetActionEditorActionGroup;
  activeMaterialId: string | null;
  showHeading?: boolean;
  showRailHeader?: boolean;
  showRailSelectedLabel?: boolean;
  showAddAction?: boolean;
  showMaterialMenus?: boolean;
  showMaterialCaptions?: boolean;
  addActionLabel?: string;
  stageVariant?: ConsolePetStageVariant;
  openMaterialMenuId?: string | null;
  performanceProfile?: PetPerformanceProfile;
}): string {
  const resolvedStageVariant = stageVariant ?? "authoring-compact";
  const selectedMaterial = resolveActionEditorSelectedMaterial({
    actionGroup,
    activeMaterialId,
  });
  const selectedMaterialId = selectedMaterial?.id ?? null;
  const visibleMaterials = getActionEditorPreviewableMaterials(actionGroup);
  const materialTilesMarkup =
    visibleMaterials.length === 0
      ? `<div class="pet-action-editor-material-preview__empty">未配置素材</div>`
      : visibleMaterials
          .map((material) =>
            renderActionEditorGalleryMaterialTile({
              actionGroup,
              material,
              isCover: material.id === actionGroup.materialPool?.coverMaterial?.id,
              isSelected: material.id === selectedMaterialId,
              openMaterialMenuId,
              showMaterialMenu: showMaterialMenus,
              showMaterialCaption: showMaterialCaptions,
            }),
          )
          .join("");
  const previewMarkup = renderActionEditorActionGroupPreviewMedia({
    slot: actionGroup.slot,
    name: actionGroup.definition.name,
    previewSrc: selectedMaterial?.src ?? actionGroup.resolvedVisual?.src ?? "",
    usesSystemDefault: actionGroup.summary.usesSystemDefault,
    previewAppliedActionId: actionGroup.summary.selectedAppliedActionId,
    previewRuntimePlaybackType: actionGroup.summary.previewRuntimePlaybackType,
    previewAppliedActionEffectPresets:
      actionGroup.summary.previewAppliedActionEffectPresets,
    previewAppliedActionMotionCycleMs:
      actionGroup.summary.previewAppliedActionMotionCycleMs,
    previewAppliedActionMotionDurationMs:
      actionGroup.summary.previewAppliedActionMotionDurationMs,
    performanceProfile,
    stageVariant: resolvedStageVariant,
  });
  const previewStageMarkup = renderConsolePetStageFrame({
    content: previewMarkup,
    className: "pet-action-editor-material-preview__stage-shell",
    variant: resolvedStageVariant,
    attributes: {
      "data-action-editor-material-preview-stage": true,
    },
  });
  const selectedLabel = selectedMaterial
    ? resolveActionEditorMaterialLabel(
        selectedMaterial,
        actionGroup.definition.name,
      )
    : "未配置素材";

  return `
			<section class="pet-action-editor-material-preview" data-action-editor-material-preview data-action-editor-material-preview-group="${escapeHtml(actionGroup.id)}">
				${previewStageMarkup}
				<div class="pet-action-editor-material-preview__gallery">
					${showHeading ? `<div class="pet-action-editor-material-preview__heading">
						<div class="pet-action-editor-material-preview__title-row">
							<span>${escapeHtml(actionGroup.definition.stateGroupTag)}</span>
							<strong>${escapeHtml(actionGroup.definition.name)}</strong>
						</div>
						<p>${escapeHtml(`${formatActionEditorMaterialPoolSummary(actionGroup)} · ${actionGroup.summary.runtimeActionSummary}`)}</p>
					</div>` : ""}
					${showRailHeader ? `<div class="pet-action-editor-material-preview__rail-head">
						<span>素材</span>
						${showRailSelectedLabel ? `<strong>${escapeHtml(selectedLabel)}</strong>` : ""}
					</div>` : ""}
					<div class="pet-action-editor-material-preview__rail" aria-label="${escapeHtml(actionGroup.definition.name)}预览素材">
						${materialTilesMarkup}
						${showAddAction ? `<button class="pet-action-editor-gallery-row__add-tile pet-action-editor-material-preview__add" type="button" data-action-editor-choose-library="${escapeHtml(actionGroup.id)}" data-action-editor-add-material="${escapeHtml(actionGroup.id)}" aria-label="${escapeHtml(addActionLabel)}：${escapeHtml(actionGroup.definition.name)}">
							<span aria-hidden="true">+</span>
							<strong>${escapeHtml(addActionLabel)}</strong>
						</button>` : ""}
					</div>
				</div>
			</section>
		`.trim();
}

function formatActionEditorMaterialCountSummary(
  actionGroup: PetActionEditorActionGroup,
): string {
  if (!actionGroup.materialPool) {
    return "未配置素材";
  }

  const persistentMaterialCount = actionGroup.materialPool.materials.filter(
    (material) => !material.isLegacySingleMaterial,
  ).length;
  const persistentEnabledCount = actionGroup.materialPool.enabledMaterials.filter(
    (material) => !material.isLegacySingleMaterial,
  ).length;

  if (persistentMaterialCount > 0) {
    return `${persistentMaterialCount} 张素材 · ${persistentEnabledCount} 张启用`;
  }

  if (actionGroup.materialPool.usesLegacySingleMaterial) {
    const legacyMaterial = actionGroup.materialPool.materials.find(
      (material) => material.isLegacySingleMaterial && material.enabled,
    );

    return legacyMaterial ? "1 张旧单素材 · 1 张启用" : "未配置素材";
  }

  return "未配置素材";
}

function formatActionEditorMaterialPoolLead(
  actionGroup: PetActionEditorActionGroup,
): string {
  if (!actionGroup.materialPool) {
    return "素材池未配置";
  }

  const persistentMaterialCount = actionGroup.materialPool.materials.filter(
    (material) => !material.isLegacySingleMaterial,
  ).length;
  const persistentEnabledCount = actionGroup.materialPool.enabledMaterials.filter(
    (material) => !material.isLegacySingleMaterial,
  ).length;

  if (persistentMaterialCount > 0) {
    return `${persistentEnabledCount} 张启用`;
  }

  if (actionGroup.materialPool.usesLegacySingleMaterial) {
    return "旧单素材";
  }

  return "等待添加";
}

function formatActionEditorMaterialCoverSummary(
  actionGroup: PetActionEditorActionGroup,
): string {
  const coverMaterial = actionGroup.materialPool?.coverMaterial;

  if (!coverMaterial) {
    return "封面未设置";
  }

  if (coverMaterial.isLegacySingleMaterial) {
    return "封面：单素材";
  }

  return `封面：${resolveActionEditorMaterialLabel(
    coverMaterial,
    actionGroup.definition.name,
  )}`;
}

function renderActionEditorActionGroupMenu({
  actionGroupId,
  openMenuId,
  canDelete,
  resetImageAttributes,
  showManageMaterials,
}: {
  actionGroupId: string;
  openMenuId: string | null;
  canDelete: boolean;
  resetImageAttributes: string;
  showManageMaterials: boolean;
}): string {
  const menuOpen = openMenuId === actionGroupId;
  const menuId = `action-editor-action-group-menu-${actionGroupId}`;
  const disabledDeleteAttributes = canDelete
    ? ""
    : ' disabled aria-disabled="true" title="默认待机动作组是系统兜底，始终保留。"';

  return `
			<div class="pet-action-editor-action-card__menu-wrap">
				<button class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-action-editor-action-card__menu-trigger" type="button" data-action-editor-action-group-menu-trigger="${actionGroupId}" aria-haspopup="menu" aria-controls="${menuId}" aria-expanded="${menuOpen ? "true" : "false"}" aria-label="更多操作">⋯</button>
				<div class="${PET_CONSOLE_UI_CLASSES.menu} pet-action-editor-action-card__menu" id="${menuId}" data-action-editor-action-group-menu="${actionGroupId}" role="menu"${menuOpen ? "" : " hidden"}>
					${showManageMaterials ? `<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-action-editor-manage-materials="${actionGroupId}">管理素材</button>` : ""}
					<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" ${resetImageAttributes}>恢复默认</button>
					<button class="${PET_CONSOLE_UI_CLASSES.menuItemDanger}" type="button" role="menuitem" data-destructive="true" data-action-editor-action-group-menu-action="delete" data-action-editor-delete-action-group="${actionGroupId}"${disabledDeleteAttributes}>删除动作组</button>
				</div>
			</div>
		`.trim();
}

function renderActionEditorActionGroupActions({
  actionGroup,
  actionGroupId,
  openMenuId,
  canDelete,
  resetImageAttributes,
  isAdvancedMode,
}: {
  actionGroup: PetActionEditorActionGroup;
  actionGroupId: string;
  openMenuId: string | null;
  canDelete: boolean;
  resetImageAttributes: string;
  isAdvancedMode: boolean;
}): string {
  if (isAdvancedMode) {
    return `
			<div class="pet-action-editor-gallery-row__actions">
				${renderActionEditorActionGroupMenu({
        actionGroupId: actionGroup.id,
        openMenuId,
        canDelete,
        resetImageAttributes,
        showManageMaterials: false,
      })}
		</div>
	`.trim();
  }

	return `
			<div class="pet-action-editor-gallery-row__actions">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-choose-library="${actionGroupId}" data-action-editor-add-material="${actionGroupId}">添加素材</button>
				${renderActionEditorActionGroupMenu({
        actionGroupId: actionGroup.id,
        openMenuId,
        canDelete,
        resetImageAttributes,
        showManageMaterials: true,
      })}
		</div>
	`.trim();
}

function renderActionTemplateOptions(
  summary: PetActionEditorActionGroupSummary,
): string {
  const renderOption = (action: { id: string; label: string }): string =>
    `<option value="${escapeHtml(action.id)}"${action.id === summary.selectedAppliedActionId ? " selected" : ""}>${escapeHtml(action.label)}</option>`;

  // Keep a stale explicit reference round-trippable while making the repair
  // path visible. Duration/material edits must not silently clear it.
  const selectedId = summary.selectedAppliedActionId;
  const hasSelectedOption = selectedId !== null
    && selectedId.length > 0
    && !summary.availableAppliedActions.some((action) => action.id === selectedId);
  const unavailableOption = hasSelectedOption
    ? `<option value="${escapeHtml(selectedId)}" selected disabled data-action-editor-unavailable-template="true">不可用：${escapeHtml(selectedId)}</option>`
    : "";

  if (summary.availableAppliedActions.length === 0) {
    return unavailableOption || '<option value="" selected>该动作组尚未注册模板</option>';
  }

  const groups = summary.templateCandidateGroups ?? [];
  if (groups.length === 0) {
    return unavailableOption + summary.availableAppliedActions.map(renderOption).join("");
  }

  return unavailableOption + groups
    .map(
      (group) =>
        `<optgroup label="${escapeHtml(group.label)}">${group.options.map(renderOption).join("")}</optgroup>`,
    )
    .join("");
}

function renderActionEditorAdvancedControls({
  actionGroup,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  triggerBindings: PetTriggerBindings;
}): string {
  const summary = actionGroup.summary;
  const editable = actionGroup.editable;
  const actionGroupId = escapeHtml(actionGroup.id);
  const selectDisabled =
    !summary.canSwitchAction ||
    !(actionGroup.authoringPolicy?.canEditTemplate ?? true);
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

  return `
			<div class="pet-action-editor-action-card__controls" data-action-editor-detail-controls="${actionGroupId}">
				<div class="pet-action-editor-action-card__primary-controls">
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-duration-${actionGroupId}">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">停留时长</span>
							<output data-action-editor-duration-output="${actionGroupId}">${formatDuration(editable.durationMs)}</output>
						</div>
						<input id="action-editor-duration-${actionGroupId}" data-action-editor-duration="${actionGroupId}" type="range" min="2000" max="20000" step="500" value="${editable.durationMs}" />
					</label>
					<label class="${PET_CONSOLE_UI_CLASSES.field}" for="action-editor-action-template-${actionGroupId}">
						<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
							<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作模板</span>
						</div>
						<select id="action-editor-action-template-${actionGroupId}" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select" data-action-editor-action-template="${actionGroupId}"${selectDisabled ? " disabled" : ""}>
							${idleDefaultOption}${renderActionTemplateOptions(summary)}
						</select>
					</label>
					<span class="${PET_CONSOLE_UI_CLASSES.fieldHint} pet-action-editor-action-card__primary-hint">${escapeHtml(`时长会同步保存；${actionFieldHint}`)}</span>
				</div>
				${renderActionEditorTriggerField({
        actionGroup,
        triggerBindings,
      })}
			${playbackFieldMarkup}
		</div>
	`.trim();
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
  return getPaginatedListPageCount(
    itemCount,
    ACTION_EDITOR_ACTION_GROUPS_PER_PAGE,
  );
}

export function renderActionEditorAdvancedWorkspace({
  actionGroups,
  triggerBindings,
  openMenuId,
  openMaterialMenuId,
  activeActionGroupId,
  activeMaterialId,
  activeTriggerToken,
  performanceProfile,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  triggerBindings: PetTriggerBindings;
  openMenuId: string | null;
  openMaterialMenuId?: string | null;
  activeActionGroupId: string | null;
  activeMaterialId?: string | null;
  activeTriggerToken?: string | null;
  performanceProfile?: PetPerformanceProfile;
}): string {
  const selectedActionGroup =
    actionGroups.find((actionGroup) => actionGroup.id === activeActionGroupId) ??
    actionGroups.find((actionGroup) => !actionGroup.definition.isFallbackAnchor) ??
    actionGroups[0] ??
    null;

  if (!selectedActionGroup) {
    return `
			<div class="pet-action-editor-advanced-workspace" data-action-editor-workspace data-action-editor-advanced-workspace>
				<div class="pet-action-editor-advanced-empty">暂无可编辑动作</div>
			</div>
		`.trim();
  }

  const actionGroupId = escapeHtml(selectedActionGroup.id);
  const actionGroupSlot = escapeHtml(selectedActionGroup.slot);
  const actionGroupSource = selectedActionGroup.source ?? "system";
  const groupDefinition = selectedActionGroup.definition;
  const summary = selectedActionGroup.summary;
  const statusLabel = resolveActionEditorActionGroupStatusLabel(selectedActionGroup);
  const gallerySummary = formatActionEditorMaterialCountSummary(selectedActionGroup);
  const canDelete = selectedActionGroup.authoringPolicy?.canDelete ?? true;
  const resetImageAttributes =
    selectedActionGroup.source === "user"
      ? `data-action-editor-reset-action-group-image="${actionGroupId}"${selectedActionGroup.resolvedVisual ? "" : " disabled"}`
      : `data-action-editor-reset-action-group-image="${actionGroupId}" data-action="reset-action-editor-asset" data-slot="${actionGroupSlot}"${selectedActionGroup.editable.isCustomized ? "" : " disabled"}`;
  const actionOptions = actionGroups.map((actionGroup) => ({
    value: actionGroup.id,
    label: actionGroup.definition.name,
  }));
  const nativeActionOptionsMarkup = actionOptions
    .map(
      (option) =>
        `<option value="${escapeHtml(option.value)}"${option.value === selectedActionGroup.id ? " selected" : ""}>${escapeHtml(option.label)}</option>`,
    )
    .join("");
  const actionsMarkup = renderActionEditorActionGroupActions({
    actionGroup: selectedActionGroup,
    actionGroupId,
    openMenuId,
    canDelete,
    resetImageAttributes,
    isAdvancedMode: true,
  });

  return `
		<div class="pet-action-editor-advanced-workspace" data-action-editor-workspace data-action-editor-advanced-workspace>
			<div class="pet-action-editor-advanced-toolbar" data-action-editor-advanced-toolbar>
				<label class="pet-action-editor-advanced-toolbar__picker" for="action-editor-current-action">
					<span>当前动作</span>
					<select id="action-editor-current-action" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-advanced-toolbar__select pet-ui-native-select-proxy" data-action-editor-current-action aria-label="当前动作" aria-hidden="true" tabindex="-1">
						${nativeActionOptionsMarkup}
					</select>
					${renderSelectMenu({
            options: actionOptions,
            currentValue: selectedActionGroup.id,
            ariaLabel: "当前动作",
            menuAttribute: "data-action-editor-current-action-menu",
            className: "pet-action-editor-advanced-toolbar__select-menu",
          })}
				</label>
				<div class="pet-action-editor-advanced-toolbar__summary" data-action-editor-summary-meta="${actionGroupId}" data-action-editor-runtime-action-summary="${escapeHtml(summary.runtimeActionSummary)}">
					<span class="${PET_CONSOLE_UI_CLASSES.tagActionEditorState}" data-action-editor-state-tag="${escapeHtml(groupDefinition.behaviorState)}">${escapeHtml(groupDefinition.stateGroupTag)}</span>
					<strong data-settings-status="${actionGroupId}">${statusLabel}</strong>
					<small>${escapeHtml(`${gallerySummary} · ${summary.runtimeActionSummary}`)}</small>
				</div>
			</div>
			<article class="pet-action-editor-action-card pet-action-editor-advanced-layout" data-action-editor-action-card="${actionGroupSlot}" data-action-editor-action-card-id="${actionGroupId}" data-action-editor-action-card-source="${actionGroupSource}" data-action-editor-state-group="${escapeHtml(groupDefinition.behaviorState)}" data-action-editor-system-role="${escapeHtml(groupDefinition.systemRole ?? "")}" data-action-editor-uses-system-default="${summary.usesSystemDefault ? "true" : "false"}" data-action-editor-preview-selected="true" data-action-editor-focus-trigger="${escapeHtml(activeTriggerToken ?? "")}">
				<section class="pet-action-editor-advanced-stage" aria-label="${escapeHtml(groupDefinition.name)}预览舞台">
					${renderActionEditorMaterialPreviewPanel({
            actionGroup: selectedActionGroup,
            activeMaterialId: activeMaterialId ?? null,
            showHeading: false,
	            showRailHeader: false,
	            showRailSelectedLabel: false,
	            showAddAction: false,
	            showMaterialMenus: false,
	            showMaterialCaptions: false,
	            stageVariant: "authoring-main",
	            openMaterialMenuId: openMaterialMenuId ?? null,
            performanceProfile,
	          })}
				</section>
				<aside class="pet-action-editor-advanced-inspector" data-action-editor-inspector>
					<div class="pet-action-editor-advanced-inspector__header">
						<div>
							<h3>${escapeHtml(groupDefinition.name)}</h3>
							<p>${escapeHtml(`${groupDefinition.description}${groupDefinition.stateGroupRuleSummary}`)}</p>
						</div>
						${actionsMarkup}
					</div>
					${renderActionEditorAdvancedControls({
            actionGroup: selectedActionGroup,
            triggerBindings,
          })}
				</aside>
			</article>
		</div>
	`.trim();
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
  const pagination = paginateListItems({
    items: Array.from({ length: filteredCount }),
    page: activePage,
    itemsPerPage: ACTION_EDITOR_ACTION_GROUPS_PER_PAGE,
  });

  return `
		<div class="pet-action-editor-list-controls" data-action-editor-list-toolbar>
			<label class="pet-action-editor-list-controls__filter" for="action-editor-state-filter">
				<span>筛选</span>
				<select id="action-editor-state-filter" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-list-controls__filter-select pet-ui-native-select-proxy" data-action-editor-state-filter aria-label="动作组筛选" aria-hidden="true" tabindex="-1">
					${filterOptions
            .map(
              (option) =>
        `<option value="${option.id}"${option.id === activeOption.id ? " selected" : ""}>${escapeHtml(option.label)}</option>`,
            )
            .join("")}
				</select>
				${renderSelectMenu({
          options: filterOptions.map((option) => ({
            value: option.id,
            label: option.label,
          })),
          currentValue: activeOption.id,
          ariaLabel: "动作组筛选",
          menuAttribute: "data-action-editor-state-filter-menu",
          className: "pet-action-editor-list-controls__filter-menu",
        })}
			</label>
			<div class="pet-action-editor-list-controls__meta">
				<span data-action-editor-list-summary>${activeOption.label} · ${formatPaginatedListRangeLabel(pagination)}</span>
				<div class="pet-action-editor-pagination" data-action-editor-pagination-controls>
					<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-pagination__action" type="button" data-action-editor-pagination="previous"${pagination.page <= 1 ? " disabled" : ""}>上一页</button>
					<span class="pet-action-editor-pagination__status" data-action-editor-pagination-status>第 ${pagination.page}/${pagination.pageCount} 页</span>
					<button class="${PET_CONSOLE_UI_CLASSES.button} pet-action-editor-pagination__action" type="button" data-action-editor-pagination="next"${pagination.page >= pagination.pageCount ? " disabled" : ""}>下一页</button>
				</div>
			</div>
		</div>
	`.trim();
}

export function renderActionEditorActionCardList({
  actionGroups,
  triggerBindings,
  activeFilter,
  activePage,
  openMenuId,
  openMaterialMenuId,
  activePreviewActionGroupId,
  activePreviewMaterialId,
  mode = "materials",
  performanceProfile,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  triggerBindings: PetTriggerBindings;
  activeFilter: PetActionEditorActionGroupFilter;
  activePage: number;
  openMenuId: string | null;
  openMaterialMenuId?: string | null;
  activePreviewActionGroupId?: string | null;
  activePreviewMaterialId?: string | null;
  mode?: PetActionEditorActionCardListMode;
  performanceProfile?: PetPerformanceProfile;
}): string {
  const isAdvancedMode = mode === "advanced";
  const resolvedPreviewActionGroup =
    actionGroups.find(
      (actionGroup) => actionGroup.id === activePreviewActionGroupId,
    ) ??
    actionGroups[0] ??
    null;
  const canDeleteActionGroup = (
    actionGroup: PetActionEditorActionGroup,
  ): boolean => actionGroup.authoringPolicy?.canDelete ?? true;

  return `
		${renderActionEditorActionGroupListToolbar({
      actionGroups,
      activeFilter,
      activePage,
    })}
		<div class="pet-action-editor-action-card-list pet-action-editor-gallery" aria-label="Action Editor action groups">
			${actionGroups
        .map((actionGroup) => {
          const groupDefinition = actionGroup.definition;
          const summary = actionGroup.summary;
          const actionGroupId = escapeHtml(actionGroup.id);
          const actionGroupSlot = escapeHtml(actionGroup.slot);
          const actionGroupSource = actionGroup.source ?? "system";
          const statusLabel =
            resolveActionEditorActionGroupStatusLabel(actionGroup);
          const actionSummary = summary.runtimeActionSummary;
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
              ? `<span class="${PET_CONSOLE_UI_CLASSES.tagActionEditorTrigger}" data-action-editor-trigger-tag="unbound">未绑定触发</span>`
              : boundTriggerOptions
                  .map(
                    ({ token, label }) =>
                      `<span class="${PET_CONSOLE_UI_CLASSES.tagActionEditorTrigger}" data-action-editor-trigger-tag="${token}">${label}</span>`,
                  )
                  .join("");
          const gallerySummary = formatActionEditorMaterialCountSummary(actionGroup);
          const explanation = `${groupDefinition.description}${groupDefinition.stateGroupRuleSummary}`;
          const escapedExplanation = escapeHtml(explanation);
          const canDelete = canDeleteActionGroup(actionGroup);
          const resetImageAttributes =
            actionGroup.source === "user"
              ? `data-action-editor-reset-action-group-image="${actionGroupId}"${actionGroup.resolvedVisual ? "" : " disabled"}`
              : `data-action-editor-reset-action-group-image="${actionGroupId}" data-action="reset-action-editor-asset" data-slot="${actionGroupSlot}"${actionGroup.editable.isCustomized ? "" : " disabled"}`;

          const rowModeClass = isAdvancedMode
            ? "pet-action-editor-gallery-row--advanced"
            : "pet-action-editor-gallery-row--materials";
          const isPreviewSelected =
            !isAdvancedMode && actionGroup.id === resolvedPreviewActionGroup?.id;
          const materialPoolLead = formatActionEditorMaterialPoolLead(actionGroup);
          const materialCoverSummary =
            formatActionEditorMaterialCoverSummary(actionGroup);
          const compactMaterialLeadMarkup =
            gallerySummary === "未配置素材"
              ? `<strong data-action-editor-gallery-empty="${actionGroupId}">未配置素材</strong>`
              : `<strong>${escapeHtml(materialPoolLead)}</strong>`;
          const infoMarkup = `
						<div class="pet-action-editor-gallery-row__info">
							<div class="pet-action-editor-action-card__copy">
								<h3>${groupDefinition.name}</h3>
								<p class="pet-action-editor-action-card__description" title="${escapedExplanation}">${escapedExplanation}</p>
							</div>
							<div class="pet-action-editor-action-card__tag-row" aria-label="动作组标签">
								<span class="${PET_CONSOLE_UI_CLASSES.tagActionEditorState}" data-action-editor-state-tag="${groupDefinition.behaviorState}">${groupDefinition.stateGroupTag}</span>
								${triggerTagsMarkup}
								<strong class="${PET_CONSOLE_UI_CLASSES.tag}" data-settings-status="${actionGroupId}">${statusLabel}</strong>
							</div>
							<p class="pet-action-editor-action-card__summary-meta" data-action-editor-summary-meta="${actionGroupId}" data-action-editor-runtime-action-summary="${actionSummary}">${escapeHtml(`${gallerySummary} · ${actionSummary}`)}</p>
						</div>
					`.trim();
          const actionsMarkup = renderActionEditorActionGroupActions({
            actionGroup,
            actionGroupId,
            openMenuId,
            canDelete,
            resetImageAttributes,
            isAdvancedMode,
          });

          return `
							<article class="pet-action-editor-action-card pet-action-editor-gallery-row ${rowModeClass}" data-action-editor-action-card="${actionGroupSlot}" data-action-editor-action-card-id="${actionGroupId}" data-action-editor-action-card-source="${actionGroupSource}" data-action-editor-state-group="${groupDefinition.behaviorState}" data-action-editor-system-role="${groupDefinition.systemRole ?? ""}" data-action-editor-uses-system-default="${summary.usesSystemDefault ? "true" : "false"}" data-action-editor-preview-selected="${isPreviewSelected ? "true" : "false"}">
								${isPreviewSelected ? `
								<div class="pet-action-editor-gallery-row__active-header">
									${infoMarkup}
									${actionsMarkup}
								</div>
								<div class="pet-action-editor-gallery-row__inline-preview">
									${renderActionEditorMaterialPreviewPanel({
                    actionGroup,
                    activeMaterialId: activePreviewMaterialId ?? null,
                    showHeading: false,
                    showRailHeader: true,
                    showAddAction: true,
                    showMaterialMenus: false,
                    showMaterialCaptions: true,
                    showRailSelectedLabel: true,
                    openMaterialMenuId: openMaterialMenuId ?? null,
                    performanceProfile,
                  })}
								</div>` : `
								${infoMarkup}
								<div class="pet-action-editor-gallery-row__pool">
								<span>素材</span>
								${compactMaterialLeadMarkup}
								<small>${escapeHtml(materialCoverSummary)}</small>
								</div>
								${actionsMarkup}
								`}
								${isAdvancedMode ? renderActionEditorAdvancedControls({ actionGroup, triggerBindings }) : ""}
						</article>
							`;
        })
        .join("")}
		</div>
	`.trim();
}
