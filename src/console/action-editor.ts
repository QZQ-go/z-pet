import {
  createDesktopPetActionEditorModel,
  type PetActionEditorActionGroup,
  type PetActionEditorCreatedActionGroupInput,
  type PetActionEditorResolvedActionGroupMaterialPool,
  type PetActionEditorSuiteActionGroupInput,
  type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import {
  type PetAppearanceConfig,
  type PetVisualSlot,
  resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import {
  type PetGalleryItem,
  type PetPreferences,
} from "../state/pet-preferences";
import type { PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import {
  renderActionEditorActionGroupPreviewMedia,
  type PetSystemGalleryItem,
} from "./panels";
import {
  renderActionEditorPicker,
} from "./action-editor-picker";
import {
  formatActionEditorMaterialPoolSummary,
  resolveActionEditorActionGroupStatusLabel,
} from "./action-editor-action-card-list";
import {
  renderActionEditorMaterialPoolPage,
} from "./action-editor-material-pool";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
export {
  createActionEditorOncePreviewLifecycleController,
  type ActionEditorOncePreviewLifecycleController,
} from "./action-editor-preview-lifecycle";
export {
  createActionEditorPickerItems,
  findActionEditorPickerItemById,
  mountActionEditorPickerInteractions,
  renderActionEditorPickerItemsMarkup,
  resolveActionEditorPickerAppliedItemIdBySrc,
  resolveActionEditorPickerDefaultCurrentItemId,
  resolveActionEditorPickerGalleryMembership,
  resolveActionEditorPickerItemAssetRef,
  resolveActionEditorPickerViewModel,
  type ActionEditorPickerViewModel,
} from "./action-editor-picker";
export {
  renderActionEditorMaterialPoolPage,
  type ActionEditorMaterialPoolCatalogItem,
} from "./action-editor-material-pool";
export {
  createActionEditorCreatedActionGroupId,
  getCustomActionGroupSlotOptions,
  renderCustomActionGroupForm,
  renderCustomActionGroupImagePickerPage,
  type CustomActionGroupDraft,
} from "./action-editor-custom-group-form";
export {
  ACTION_EDITOR_ACTION_GROUPS_PER_PAGE,
  getActionEditorActionGroupPageCount,
  mountActionEditorActionGroupListInteractions,
  renderActionEditorAdvancedWorkspace,
  renderActionEditorActionCardList,
  resolveActionEditorActionGroupStatusLabel,
  type PetActionEditorActionGroupFilter,
} from "./action-editor-action-card-list";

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
					<p class="pet-console-section__caption">为 ${slot} 添加素材。${actionSummary}。点击素材会加入当前动作组素材池，不会移除已有素材；返回后回到动作组素材画廊。</p>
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

export function renderActionEditorPickerSecondaryWindow({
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
		<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-action-editor-picker-modal" data-action-editor-picker-modal="${escapeHtml(actionGroup.id)}">
			<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim} pet-action-editor-picker-modal__scrim" type="button" aria-label="关闭添加素材" data-action-editor-picker-close></button>
			<section class="${PET_CONSOLE_UI_CLASSES.secondaryWindow} pet-action-editor-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="action-editor-picker-dialog-title-${escapeHtml(actionGroup.id)}">
				<header class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader}">
					<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCopy}">
						<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowEyebrow}">Action Material</p>
						<h3 class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}" id="action-editor-picker-dialog-title-${escapeHtml(actionGroup.id)}">${escapeHtml(groupDefinition.name)}</h3>
						<p class="pet-action-editor-picker-dialog__summary">${escapeHtml(actionSummary)}</p>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowClose}" type="button" aria-label="关闭添加素材" data-action-editor-picker-close>×</button>
				</header>
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody} pet-action-editor-picker-dialog__body">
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
            variant: "secondary-window",
            showHeader: false,
          })}
				</div>
				<footer class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooter} pet-action-editor-picker-dialog__footer">
					<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooterNote}">点击素材会直接加入当前动作组素材池。</p>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-picker-close>取消</button>
				</footer>
			</section>
		</div>
	`.trim();
}

export function renderActionEditorMaterialPoolSecondaryWindow({
  actionGroup,
  systemItems,
  galleryItems,
  preferencesSnapshot,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
  preferencesSnapshot: Pick<PetPreferences, "gallerySystemItemNames">;
  triggerBindings: import("../state/pet-preferences").PetTriggerBindings;
}): string {
  const dialogId = `action-editor-material-manager-dialog-${escapeHtml(actionGroup.id)}`;

  return `
    <div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-action-editor-material-pool-modal" data-action-editor-material-manager-modal="${escapeHtml(actionGroup.id)}">
      <button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim}" type="button" aria-label="关闭素材管理" data-action-editor-material-manager-close></button>
      <section class="${PET_CONSOLE_UI_CLASSES.secondaryWindow} pet-action-editor-material-pool-dialog" role="dialog" aria-modal="true" aria-labelledby="${dialogId}">
        <header class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader}">
          <div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCopy}">
            <p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowEyebrow}">素材管理</p>
            <h3 class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}" id="${dialogId}">${escapeHtml(actionGroup.definition.name)}</h3>
          </div>
          <button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowClose}" type="button" aria-label="关闭素材管理" data-action-editor-material-manager-close>×</button>
        </header>
        <div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody} pet-action-editor-material-pool-dialog__body">
          ${renderActionEditorMaterialPoolPage({
            actionGroup,
            systemItems,
            galleryItems,
            preferencesSnapshot,
            triggerBindings,
            showAdvancedInspector: false,
            showBackAction: false,
          })}
        </div>
        <footer class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooter} pet-action-editor-material-pool-dialog__footer">
          <button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-material-manager-close>完成</button>
        </footer>
      </section>
    </div>
  `.trim();
}

export function formatActionEditorActionSummaryMeta({
  stateGroupName,
  materialSummary,
}: {
  stateGroupName: string;
  materialSummary?: string;
}): string {
  return [stateGroupName, materialSummary].filter(Boolean).join(" · ");
}

export function resolveActionEditorActionGroupPanelState({
  actionGroupId,
  appearance,
  appearanceSources,
  actionGroupSettings,
  actionGroups,
  actionTemplates,
  actionGroupMaterialPools,
  createdActionGroups = [],
  removedActionEditorActionGroupIds,
  performanceProfile,
}: {
  actionGroupId: string;
  appearance: PetAppearanceConfig;
  appearanceSources: Partial<Record<PetVisualSlot, string>>;
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  actionGroups?: PetActionEditorSuiteActionGroupInput[];
  actionTemplates?: readonly PetActionTemplateDefinitionV1[];
  actionGroupMaterialPools?: PetActionEditorResolvedActionGroupMaterialPool[];
  createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
  removedActionEditorActionGroupIds: string[];
  performanceProfile?: PetPerformanceProfile;
}): {
  durationMs: number;
  statusLabel: string;
  stateGroupName: string;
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
    actionTemplates,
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
    stateGroupName: actionGroup.definition.stateGroupName,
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
      previewAppliedActionMotionCycleMs:
        actionGroup.summary.previewAppliedActionMotionCycleMs,
      previewAppliedActionMotionDurationMs:
        actionGroup.summary.previewAppliedActionMotionDurationMs,
      performanceProfile,
    }),
  };
}
