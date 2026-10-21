import {
  createDesktopPetActionEditorModel,
  type PetActionEditorActionGroup,
  type PetActionEditorStateGroupId,
  type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import { PET_VISUAL_SLOTS, type PetVisualSlot } from "../asset-store/pet-visual-slots";
import { getFreeActivityActionTemplateCatalog } from "../runtime/pet-applied-actions";
import { PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS, PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS, type PetActionTemplateDefinitionV1 } from "../runtime/pet-action-template-registry";
import { PET_ACTION_EFFECT_PRESET_SEMANTICS } from "../runtime/pet-motion-contract";
import {
  type PetGalleryItem,
  type PetPreferences,
  type SuiteAssetRef,
} from "../state/pet-preferences";
import {
  type PetSystemGalleryItem,
} from "./panels";
import { renderConsolePetStageFrame } from "./pet-preview-stage";
import { escapeHtml, formatDuration } from "./rendering";
import { renderPetUiSearchFieldIcon } from "./search-field";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import {
  createActionEditorPickerItems,
  renderActionEditorPickerItemsMarkup,
  resolveActionEditorPickerAppliedItemIdBySrc,
  resolveActionEditorPickerDefaultCurrentItemId,
} from "./action-editor-picker";
import { renderSelectMenu } from "./select-menu";
import { renderActionEditorSelectField } from "./action-editor-select-field";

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

function renderActionTemplateAuthoringBlock(baseSlot: PetVisualSlot): string {
	const baseSlotOptions = Object.values(PET_VISUAL_SLOTS).map((slot) => `
				<option value="${escapeHtml(slot.id)}"${slot.id === baseSlot ? " selected" : ""}>${escapeHtml(slot.label)}</option>
			`.trim()).join("");
	const presetOptions = Object.entries(PET_ACTION_EFFECT_PRESET_SEMANTICS).map(([id, semantic]) => `
					<label class="pet-action-editor-create-group-page__template-preset">
						<input type="checkbox" value="${escapeHtml(id)}" data-action-template-preset${id === "translate-y-bob" ? " checked" : ""} />
						<span>${escapeHtml(semantic.label)}</span>
					</label>
				`.trim()).join("");
	// 低频 authoring 选择器与页内其它字段共用「隐藏原生 select 代理 + 共享紧凑菜单」形态。
	const baseSlotField = renderActionEditorSelectField({
		selectAttributes: 'id="action-template-authoring-base-slot" data-action-template-base-slot',
		nativeOptions: baseSlotOptions,
		menuOptions: Object.values(PET_VISUAL_SLOTS).map((slot) => ({
			value: slot.id,
			label: slot.label,
		})),
		currentValue: baseSlot,
		ariaLabel: "基准槽位",
		menuAttribute: "data-action-template-base-slot-menu",
		menuClassName: "pet-action-editor-create-group-page__select-menu",
		fieldClassName: "pet-action-editor-create-group-page__control-stack",
		triggerId: "action-template-authoring-base-slot-trigger",
	});
	const playbackField = renderActionEditorSelectField({
		selectAttributes: 'id="action-template-authoring-playback" data-action-template-playback',
		nativeOptions: '<option value="once" selected>单次</option><option value="loop">循环</option>',
		menuOptions: [
			{ value: "once", label: "单次" },
			{ value: "loop", label: "循环" },
		],
		currentValue: "once",
		ariaLabel: "播放方式",
		menuAttribute: "data-action-template-playback-menu",
		menuClassName: "pet-action-editor-create-group-page__select-menu",
		fieldClassName: "pet-action-editor-create-group-page__control-stack",
		triggerId: "action-template-authoring-playback-trigger",
	});
	const timingField = renderActionEditorSelectField({
		selectAttributes: 'id="action-template-authoring-timing" data-action-template-timing-policy',
		nativeOptions: '<option value="uniform" selected>统一周期</option><option value="preset">预设节奏</option>',
		menuOptions: [
			{ value: "uniform", label: "统一周期" },
			{ value: "preset", label: "预设节奏" },
		],
		currentValue: "uniform",
		ariaLabel: "节奏",
		menuAttribute: "data-action-template-timing-policy-menu",
		menuClassName: "pet-action-editor-create-group-page__select-menu",
		fieldClassName: "pet-action-editor-create-group-page__control-stack",
		triggerId: "action-template-authoring-timing-trigger",
	});
	return `
				<section class="pet-action-editor-create-group-page__template-authoring" data-action-editor-create-template-section>
					<div class="pet-action-editor-create-group-page__template-authoring-header">
						<div>
							<p class="pet-action-editor-create-group-page__group-eyebrow">Template</p>
							<h3>创建 / 复制动作模板</h3>
							<p class="pet-action-editor-create-group-page__template-help">组合现有动效预设，保存到当前套组后即可在本动作组中引用。</p>
						</div>
						<div class="pet-action-editor-create-group-page__template-authoring-actions">
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-template-authoring-open="create">新建模板</button>
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-template-authoring-open="copy">复制选中模板</button>
						</div>
					</div>
					<div class="pet-action-editor-create-group-page__template-editor" data-action-template-authoring-editor hidden>
						<div class="pet-action-editor-create-group-page__template-editor-grid">
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field" for="action-template-authoring-id">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">模板 ID</span>
								<input id="action-template-authoring-id" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-action-template-id type="text" value="user/action-template" />
							</label>
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field" for="action-template-authoring-label">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">名称</span>
								<input id="action-template-authoring-label" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-action-template-label type="text" value="新动作模板" />
							</label>
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field" for="action-template-authoring-english">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">英文名</span>
								<input id="action-template-authoring-english" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-action-template-english type="text" value="" />
							</label>
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field" for="action-template-authoring-base-slot-trigger">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">基准槽位</span>
								${baseSlotField}
							</label>
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field pet-action-editor-create-group-page__template-description" for="action-template-authoring-description">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">描述</span>
								<textarea id="action-template-authoring-description" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-action-template-description rows="2"></textarea>
							</label>
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field" for="action-template-authoring-playback-trigger">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">播放方式</span>
								${playbackField}
							</label>
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field" for="action-template-authoring-timing-trigger">
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">节奏</span>
								${timingField}
							</label>
							<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-create-group-page__field" for="action-template-authoring-cycle" data-action-template-cycle-field>
								<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}" data-action-template-cycle-label>统一周期（毫秒）</span>
								<input id="action-template-authoring-cycle" class="${PET_CONSOLE_UI_CLASSES.textInput}" data-action-template-cycle type="number" min="${PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS}" max="${PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS}" step="1" value="3000" />
							</label>
						</div>
						<fieldset class="pet-action-editor-create-group-page__template-presets">
							<legend>动效预设</legend>
							<div class="pet-action-editor-create-group-page__template-preset-grid">${presetOptions}</div>
						</fieldset>
						<p class="pet-action-editor-create-group-page__template-error" data-action-template-error role="alert" hidden></p>
						<div class="pet-action-editor-create-group-page__template-editor-footer">
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-template-authoring-cancel>取消</button>
							<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-action-template-authoring-save>保存模板并引用</button>
						</div>
					</div>
				</section>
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
			<section class="pet-action-editor-picker" data-action-editor-picker data-action-editor-picker-applied-item="${escapeHtml(appliedItemId ?? "")}">
				<div class="pet-action-editor-picker__header">
					<div class="pet-console-section__heading">
						<p class="pet-console-section__eyebrow">New Action Group</p>
						<h3>${escapeHtml(draft.name)}</h3>
					</div>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost} pet-action-editor-picker-page__back" type="button" data-action-editor-picker-back>返回新增动作</button>
				</div>
				<label class="${PET_CONSOLE_UI_CLASSES.searchField}" for="action-editor-create-group-picker-search-${draft.visualSlot}">
					${renderPetUiSearchFieldIcon({ attributes: "data-action-editor-picker-search-icon" })}
					<input id="action-editor-create-group-picker-search-${draft.visualSlot}" class="${PET_CONSOLE_UI_CLASSES.searchInput}" data-action-editor-picker-search type="search" placeholder="" aria-label="Search images" value="${escapeHtml(searchQuery)}" />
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
  actionTemplates: readonly PetActionTemplateDefinitionV1[] = [],
): string {
  return getFreeActivityActionTemplateCatalog(actionTemplates)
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
  draft,
  actionTemplates = [],
  initialStateGroupId: requestedStateGroupId,
}: {
  actionGroups: readonly PetActionEditorActionGroup[];
  actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
  imageItems: readonly (PetGalleryItem | PetSystemGalleryItem)[];
  draft: CustomActionGroupDraft | null;
  actionTemplates?: readonly PetActionTemplateDefinitionV1[];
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
  const initialSelectedAppliedActionId =
    draft?.selectedAppliedActionId ??
    initialSlotActionGroup?.editable.selectedAppliedActionId ??
    getFreeActivityActionTemplateCatalog(actionTemplates)[0]?.reviewActionId ??
    null;
  const templateSelectOptions = getFreeActivityActionTemplateCatalog(actionTemplates).map((action) => ({
    value: action.reviewActionId,
    label: action.label,
  }));
  const initialDurationMs =
    draft?.durationMs ?? initialSlotActionGroup?.editable.durationMs ?? 5_000;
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
			<button class="${PET_CONSOLE_UI_CLASSES.menuItem}" type="button" role="menuitem" data-action-editor-create-group-image-picker-open>替换素材</button>
		</div>
	`.trim();
  const previewStageMarkup = renderConsolePetStageFrame({
    content: `<span class="pet-action-editor-create-group-page__preview-host" data-action-editor-create-group-preview-host></span>`,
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
					<div class="pet-action-editor-create-group-page__preview-controls">
						<span data-action-editor-create-group-preview-status role="status">待命</span>
						<div class="pet-action-editor-create-group-page__preview-actions" role="group" aria-label="预览操作">
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-create-group-image-picker-open aria-label="替换当前预览素材">替换素材</button>
							<span class="pet-action-editor-create-group-page__preview-actions-divider" aria-hidden="true"></span>
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-create-group-preview-play>重播</button>
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-action-editor-create-group-preview-stop disabled>停止</button>
						</div>
					</div>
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
												${renderCustomActionGroupTemplateOptions(initialSelectedAppliedActionId, actionTemplates)}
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
									${renderActionTemplateAuthoringBlock(initialSlot)}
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
