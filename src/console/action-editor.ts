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
    }),
  };
}
