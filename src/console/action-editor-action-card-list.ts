import type {
  PetActionEditorActionGroup,
  PetActionEditorStateGroupId,
} from "../suite/pet-action-editor-model";
import {
  type PetAppearanceConfig,
  resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import type { PetTriggerBindings } from "../state/pet-preferences";
import { renderActionEditorActionGroupPreviewMedia } from "./panels";
import { escapeHtml, formatDuration } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import {
  ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS,
  isActionEditorActionGroupMatchedByTrigger,
  renderActionEditorTriggerField,
} from "./action-editor-trigger-field";

export type PetActionEditorActionGroupFilter =
  | "all"
  | PetActionEditorStateGroupId;

export const ACTION_EDITOR_ACTION_GROUPS_PER_PAGE = 5;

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
          const cardSummaryMeta = `${groupDefinition.stateGroupName} · ${materialSummary}`;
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
