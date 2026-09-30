import {
  createDesktopPetActionEditorModel,
  type PetActionEditorActionGroup,
  type PetActionEditorStateGroupId,
  type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import { getFreeActivityActionTemplateCatalog } from "../runtime/pet-applied-actions";
import {
  type PetGalleryItem,
  type PetPreferences,
  type SuiteAssetRef,
} from "../state/pet-preferences";
import {
  renderActionEditorActionGroupPreviewMedia,
  type PetSystemGalleryItem,
} from "./panels";
import { renderConsolePetStageFrame } from "./pet-preview-stage";
import { escapeHtml, formatDuration } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import {
  createActionEditorPickerItems,
  renderActionEditorPickerItemsMarkup,
  resolveActionEditorPickerAppliedItemIdBySrc,
  resolveActionEditorPickerDefaultCurrentItemId,
} from "./action-editor-picker";
import { renderSelectMenu } from "./select-menu";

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
			<section class="pet-action-editor-picker" data-action-editor-picker data-action-editor-picker-applied-item="${escapeHtml(appliedItemId ?? "")}">
				<div class="pet-action-editor-picker__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">New Action Group</p>
						<h3>${escapeHtml(draft.name)}</h3>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-action-editor-picker-page__back" type="button" data-action-editor-picker-back>返回新增动作</button>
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

function createCustomActionGroupTemplateSelectOptions(): Array<{
  value: string;
  label: string;
}> {
  return getFreeActivityActionTemplateCatalog().map((action) => ({
    value: action.reviewActionId,
    label: action.label,
  }));
}

export function renderCustomActionGroupForm({
  actionGroups,
  actionGroupSettings,
  imageItems,
  draft,
  initialStateGroupId: requestedStateGroupId,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  imageItems: readonly (PetGalleryItem | PetSystemGalleryItem)[];
  draft: CustomActionGroupDraft | null;
  initialStateGroupId?: PetActionEditorStateGroupId;
}): string {
  const slotOptions = getCustomActionGroupSlotOptions(
    actionGroups,
    actionGroupSettings,
  );
  const stateGroupOptions =
    createCustomActionGroupStateGroupOptions(slotOptions);
  const initialStateGroupId =
    draft?.stateGroupId ??
    stateGroupOptions.find((option) => option.value === requestedStateGroupId)?.value ??
    stateGroupOptions[0]?.value ?? "free-activity";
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
  const initialImageSrc =
    draft?.imageSrc ??
    imageItems[0]?.src ??
    initialSlotActionGroup?.materialPool.coverMaterial?.src ??
    "";
  const initialSelectedAppliedActionId =
    draft?.selectedAppliedActionId ??
    initialSlotActionGroup?.editable.selectedAppliedActionId ??
    getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
    null;
  const templateSelectOptions = createCustomActionGroupTemplateSelectOptions();
  const initialPreviewAction =
    initialSelectedAppliedActionId === null
      ? null
      : (getFreeActivityActionTemplateCatalog().find(
          (action) => action.reviewActionId === initialSelectedAppliedActionId,
        ) ?? null);
  const initialDurationMs =
    draft?.durationMs ?? initialSlotActionGroup?.editable.durationMs ?? 5_000;
  const previewMediaMarkup = renderActionEditorActionGroupPreviewMedia({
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
    stageVariant: "authoring-main",
  });
  const previewActionMarkup = `
		<button
			class="${PET_CONSOLE_UI_CLASSES.button} ${PET_CONSOLE_UI_CLASSES.menuTrigger} pet-action-editor-create-group-page__menu-trigger"
			type="button"
			data-action-editor-create-group-menu-trigger
			aria-label="新增动作图片更多操作"
			aria-haspopup="menu"
			aria-expanded="false"
		>
			⋯
		</button>
		<div class="${PET_CONSOLE_UI_CLASSES.menu} pet-action-editor-create-group-page__menu" data-action-editor-create-group-menu role="menu" hidden>
			<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-action-editor-create-group-image-picker-open>替换图片素材</button>
		</div>
	`.trim();
  const previewStageMarkup = renderConsolePetStageFrame({
    content: previewMediaMarkup,
    className: "pet-action-editor-create-group-page__stage",
    variant: "authoring-main",
    actionMarkup: previewActionMarkup,
    tagName: "span",
    attributes: {
      "data-action-editor-create-group-stage": initialSlot,
    },
  });

	return `
		<form id="pet-action-editor-create-group-form" class="pet-action-editor-create-group-page" data-action-editor-create-group-form>
			<div class="pet-action-editor-create-group-page__body" data-action-editor-create-group-layout>
				<div class="pet-action-editor-create-group-page__preview-column" data-action-editor-create-group-preview-column>
					<div class="pet-action-editor-create-group-page__group-header pet-action-editor-create-group-page__preview-header">
						<p class="pet-action-editor-create-group-page__group-eyebrow">Preview</p>
						<h2>预览</h2>
					</div>
					${previewStageMarkup}
				</div>
					<div class="pet-action-editor-create-group-page__parameters" data-action-editor-create-group-parameters>
						<div class="pet-action-editor-create-group-page__inspector-header">
							<div>
								<p>Action Setup</p>
								<h3>${escapeHtml(initialName)}</h3>
							</div>
						</div>
						<div class="pet-action-editor-create-group-page__field-grid">
							<section class="pet-action-editor-create-group-page__group" data-action-editor-create-group-section="identity">
								<div class="pet-action-editor-create-group-page__group-header">
									<p class="pet-action-editor-create-group-page__group-eyebrow">Identity</p>
									<h2>基本资料</h2>
								</div>
								<div class="pet-action-editor-create-group-page__block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field pet-action-editor-create-group-page__field--row pet-action-editor-create-group-page__name-field" for="action-editor-create-group-name">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作组名称</span>
										</div>
										<input id="action-editor-create-group-name" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-action-editor-create-group-name type="text" value="${escapeHtml(initialName)}" />
									</label>
								</div>
							</section>
							<section class="pet-action-editor-create-group-page__group" data-action-editor-create-group-section="behavior">
								<div class="pet-action-editor-create-group-page__group-header">
									<p class="pet-action-editor-create-group-page__group-eyebrow">Behavior</p>
									<h2>行为身份</h2>
								</div>
								<div class="pet-action-editor-create-group-page__block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field pet-action-editor-create-group-page__field--row" for="action-editor-create-group-state-group">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">归属状态组</span>
										</div>
										<div class="pet-action-editor-create-group-page__control-stack">
											<select id="action-editor-create-group-state-group" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select pet-ui-native-select-proxy" data-action-editor-create-group-state-group aria-hidden="true" tabindex="-1">
												${stateGroupOptions
                    .map((option) =>
                      `
												<option value="${escapeHtml(option.value)}"${option.value === initialStateGroupId ? " selected" : ""}>${escapeHtml(option.label)}</option>
											`.trim(),
                    )
                    .join("")}
											</select>
											${renderSelectMenu({
                  options: stateGroupOptions,
                  currentValue: initialStateGroupId,
                  ariaLabel: "归属状态组",
                  menuAttribute: "data-action-editor-create-group-state-group-menu",
                  className: "pet-action-editor-create-group-page__select-menu",
                })}
										</div>
									</label>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field pet-action-editor-create-group-page__field--row" for="action-editor-create-group-slot">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">基准动作槽位</span>
										</div>
										<div class="pet-action-editor-create-group-page__control-stack">
											<select id="action-editor-create-group-slot" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select pet-ui-native-select-proxy" data-action-editor-create-group-slot aria-hidden="true" tabindex="-1">
												${visibleSlotOptions
                    .map((actionGroup) =>
                      `
												<option value="${escapeHtml(actionGroup.slot)}"${actionGroup.slot === initialSlot ? " selected" : ""}>${escapeHtml(actionGroup.definition.name)}</option>
											`.trim(),
                    )
                    .join("")}
											</select>
											${renderSelectMenu({
                  options: visibleSlotOptions.map((actionGroup) => ({
                    value: actionGroup.slot,
                    label: actionGroup.definition.name,
                  })),
                  currentValue: initialSlot,
                  ariaLabel: "基准动作槽位",
                  menuAttribute: "data-action-editor-create-group-slot-menu",
                  className: "pet-action-editor-create-group-page__select-menu",
                })}
										</div>
									</label>
								</div>
							</section>
							<section class="pet-action-editor-create-group-page__group" data-action-editor-create-group-section="motion">
								<div class="pet-action-editor-create-group-page__group-header">
									<p class="pet-action-editor-create-group-page__group-eyebrow">Motion</p>
									<h2>表演参数</h2>
								</div>
								<div class="pet-action-editor-create-group-page__block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field pet-action-editor-create-group-page__field--row" for="action-editor-create-group-template">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作模板</span>
										</div>
										<div class="pet-action-editor-create-group-page__control-stack">
											<select id="action-editor-create-group-template" class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select pet-ui-native-select-proxy" data-action-editor-create-group-template aria-hidden="true" tabindex="-1">
												${renderCustomActionGroupTemplateOptions(initialSelectedAppliedActionId)}
											</select>
											${renderSelectMenu({
                  options: templateSelectOptions,
                  currentValue:
                    initialSelectedAppliedActionId ??
                    templateSelectOptions[0]?.value ??
                    "",
                  ariaLabel: "动作模板",
                  menuAttribute: "data-action-editor-create-group-template-menu",
                  className: "pet-action-editor-create-group-page__select-menu",
                })}
										</div>
									</label>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field pet-action-editor-create-group-page__field--row" for="action-editor-create-group-duration">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">动作时长</span>
										</div>
										<div class="pet-action-editor-create-group-page__control-stack">
											<div class="pet-action-editor-create-group-page__duration-control">
												<input id="action-editor-create-group-duration" data-action-editor-create-group-duration type="range" min="2000" max="20000" step="500" value="${initialDurationMs}" />
												<output data-action-editor-create-group-duration-output>${formatDuration(initialDurationMs)}</output>
											</div>
										</div>
									</label>
								</div>
							</section>
						</div>
						<div class="pet-console-toolbar pet-action-editor-create-group-page__footer">
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-create-group-cancel>取消</button>
							<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="submit" data-action-editor-create-group-submit>创建动作组</button>
						</div>
					</div>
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
