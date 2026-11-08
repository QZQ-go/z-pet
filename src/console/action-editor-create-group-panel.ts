import {
	type PetActionEditorActionGroup,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorStateGroupId,
	type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import { mountActionEditorCreateGroupPreview } from "./action-editor-create-group-preview";
import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import { getFreeActivityActionTemplateCatalog } from "../runtime/pet-applied-actions";
import {
	PET_ACTION_TEMPLATE_SCHEMA_VERSION,
	PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS,
	PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS,
	getBuiltInPetActionTemplateDefinitions,
	validatePetActionTemplateDefinition,
	type PetActionTemplateDefinitionV1,
	type PetActionTemplateDraft,
	type PetActionTemplateTimingPolicy,
	type PetActionTemplateValidationIssue,
} from "../runtime/pet-action-template-registry";
import type { PetActionEffectPreset } from "../runtime/pet-motion-contract";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
	clampRestDurationMs,
	type PetGalleryItem,
	type PetPreferences,
} from "../state/pet-preferences";
import { PetPreferencesMutationConflictError, type PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import {
	createActionEditorCreatedActionGroupId,
	createActionEditorPickerItems,
	findActionEditorPickerItemById,
	getCustomActionGroupSlotOptions,
	mountActionEditorPickerInteractions,
	resolveActionEditorPickerAppliedItemIdBySrc,
	resolveActionEditorPickerDefaultCurrentItemId,
	resolveActionEditorPickerItemAssetRef,
	type CustomActionGroupDraft,
	type PetActionEditorActionGroupFilter,
} from "./action-editor";
import type { PetSystemGalleryItem } from "./panels";
import type { ActionEditorBlueprintSelection } from "./action-editor-assets-state";
import { formatDuration } from "./rendering";
import { updateSuiteById } from "../state/pet-preferences-service-state";
import {
	createSelectMenuController,
	syncSelectMenuFromSelect,
} from "./select-menu";
import { fitActionEditorSelectMenu } from "./action-editor-select-field";

function describeTemplateValidationIssue(issue: PetActionTemplateValidationIssue | undefined): string {
	switch (issue?.code) {
		case "invalid-id":
			return "模板 ID 需以字母或数字开头，只能包含字母、数字和 . _ : / -。";
		case "invalid-display":
			return "请填写模板名称。";
		case "missing-effect-presets":
			return "请至少选择一种动效预设。";
		case "invalid-timing-policy":
			return "请选择有效的动作节奏。";
		case "runtime-once-unsafe-preset":
		case "missing-handoff-metadata":
			return "选中的动效预设不能单次播放，请改为循环或调整预设。";
		case "duration-too-short":
			return `动作周期至少需要 ${issue.requiredDurationMs}ms 才能完整播放所选动效。`;
		case "incompatible-target-slot":
			return "当前动作组的基准动作槽位不可用。";
		default:
			return "模板参数无效，请检查名称、ID、动效预设与动作周期。";
	}
}

type ActionEditorCreateGroupAssetsPage =
	| "list"
	| "advanced-editor"
	| "picker"
	| "material-manager"
	| "create-group"
	| "create-group-picker";

interface ActionEditorPickerCatalog {
	systemItems: readonly PetSystemGalleryItem[];
	galleryItems: readonly PetGalleryItem[];
	allItems: readonly (PetGalleryItem | PetSystemGalleryItem)[];
}

interface ActionEditorCreateGroupPanelState {
	activeAssetsPage: ActionEditorCreateGroupAssetsPage;
	activePickerActionGroupId: string | null;
	activeMaterialManagerActionGroupId: string | null;
	activeActionGroupFilter: PetActionEditorActionGroupFilter;
	activeActionGroupPage: number;
	pickerSearchQuery: string;
	pickerCurrentItemId: string | null;
	customActionGroupDraft: CustomActionGroupDraft | null;
	activePreviewActionGroupId: string | null;
	activePreviewMaterialId: string | null;
	returnToBlueprint: boolean;
}

export interface MountActionEditorCreateGroupPanelInteractionsOptions {
	signal: AbortSignal;
	appearance: PetAppearanceConfig;
	getPerformanceProfile?: () => PetPerformanceProfile;
	root: HTMLElement;
	state: ActionEditorCreateGroupPanelState;
	navigateToActionEditor?: () => void;
	navigateToBlueprint?: (selection?: ActionEditorBlueprintSelection) => void;
	actionGroups: readonly PetActionEditorActionGroup[];
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	createPickerCatalog: () => ActionEditorPickerCatalog;
	refreshPickerCatalog: () => Promise<ActionEditorPickerCatalog>;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	preferencesService: PetPreferencesOperations;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
}

function resetActionEditorCreateGroupPickerState(
	state: ActionEditorCreateGroupPanelState,
): void {
	state.activePickerActionGroupId = null;
	state.pickerSearchQuery = "";
	state.pickerCurrentItemId = null;
}

function createDefaultCustomActionGroupDraft({
	actionGroups,
	actionGroupSettings,
	createPickerCatalog,
	initialStateGroupId,
	actionTemplates,
}: {
	actionGroups: readonly PetActionEditorActionGroup[];
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	createPickerCatalog: () => ActionEditorPickerCatalog;
	initialStateGroupId?: PetActionEditorStateGroupId;
	actionTemplates?: readonly PetActionTemplateDefinitionV1[];
}): CustomActionGroupDraft {
	const slotOptions = getCustomActionGroupSlotOptions(
		actionGroups,
		actionGroupSettings,
		initialStateGroupId,
	);
	const initialActionGroup = slotOptions.find(
		(actionGroup) => actionGroup.definition.behaviorState === initialStateGroupId,
	) ?? slotOptions[0];
	const stateGroupId = initialActionGroup?.definition.behaviorState ?? "free-activity";
	const visualSlot = initialActionGroup?.slot ?? "free-activity";
	const initialImageItem =
		createPickerCatalog().allItems.find((item) => item.src.trim().length > 0) ??
		null;
	const selectedAppliedActionId =
		initialActionGroup?.editable.selectedAppliedActionId ??
		getFreeActivityActionTemplateCatalog(actionTemplates).find((action) => action.definition.baseSlot === visualSlot)?.reviewActionId ??
		getFreeActivityActionTemplateCatalog(actionTemplates)[0]?.reviewActionId ??
		null;

	return {
		name: stateGroupId === "free-activity"
			? `随机动作组 ${actionGroups.filter((group) => group.summary.stateGroupId === "free-activity").length + 1}`
			: initialActionGroup
				? `${initialActionGroup.definition.name} 副本`
				: "新增动作组",
		description: stateGroupId === "free-activity"
			? "属于自由活动动作池，按当前套组配置播放。"
			: initialActionGroup?.definition.description ?? "",
		stateGroupId,
		visualSlot,
		imageItemId: initialImageItem?.id ?? null,
		assetRef: initialImageItem
			? resolveActionEditorPickerItemAssetRef(initialImageItem)
			: undefined,
		imageSrc: initialImageItem?.src ?? "",
		durationMs: initialActionGroup?.editable.durationMs ?? 5_000,
		selectedAppliedActionId,
	};
}

export function mountActionEditorCreateGroupPanelInteractions({
	root,
	signal,
	appearance,
	getPerformanceProfile,
	state,
	navigateToActionEditor,
	navigateToBlueprint,
	actionGroups,
	actionGroupSettings,
	createPickerCatalog,
	refreshPickerCatalog,
	applyLocalPreferenceUpdate,
	getPreferences,
	preferencesService,
	syncMarkup,
	toastController,
}: MountActionEditorCreateGroupPanelInteractionsOptions): void {
	const createDefaultDraft = (): CustomActionGroupDraft =>
		createDefaultCustomActionGroupDraft({
			actionGroups,
			actionGroupSettings,
			createPickerCatalog,
			initialStateGroupId: state.activeActionGroupFilter === "all"
				? undefined : state.activeActionGroupFilter,
			actionTemplates: getPreferences().actionTemplates ?? [],
		});
	const persistCreatedActionGroups = (
		nextCreatedActionGroups: PetActionEditorCreatedActionGroupInput[],
	): Promise<PetPreferencesSubmitOutcome> => {
		const targetSuiteId = getPreferences().suiteLibrary.activeSuiteId;
		return applyLocalPreferenceUpdate(() =>
			preferencesService.submitPlan({
				kind: "suite-field",
				targetSuiteId,
				fingerprintSource: {
					operation: "set-created-action-groups",
					actionGroupCount: nextCreatedActionGroups.length,
				},
				recompute(current) {
					if (!current.suiteLibrary.suites.some((suite) => suite.id === targetSuiteId)) {
						throw new PetPreferencesMutationConflictError("target-suite-missing");
					}
					return updateSuiteById(current, targetSuiteId, {
						createdActionGroups: nextCreatedActionGroups,
					});
				},
			}),
		);
	};
	if (state.activeAssetsPage === "create-group") {
		state.customActionGroupDraft ??= createDefaultDraft();
		const createGroupForm = root.querySelector<HTMLFormElement>(
			"[data-action-editor-create-group-form]",
		);
		const nameInput = root.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-name]",
		);
		const descriptionInput = root.querySelector<HTMLTextAreaElement>(
			"[data-action-editor-create-group-description]",
		);
		const imageMenuTrigger = root.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-menu-trigger]",
		);
		const imageMenu = root.querySelector<HTMLElement>(
			"[data-action-editor-create-group-menu]",
		);
		const imagePickerOpenActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				"[data-action-editor-create-group-image-picker-open]",
			),
		);
		const stateGroupSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-state-group]",
		);
		const stateGroupMenu = root.querySelector<HTMLElement>(
			"[data-action-editor-create-group-state-group-menu]",
		);
		const slotSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-slot]",
		);
		const slotMenu = root.querySelector<HTMLElement>(
			"[data-action-editor-create-group-slot-menu]",
		);
		const templateSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const templateMenu = root.querySelector<HTMLElement>(
			"[data-action-editor-create-group-template-menu]",
		);
		const templateAuthoringEditor = root.querySelector<HTMLElement>(
			"[data-action-template-authoring-editor]",
		);
		const templateAuthoringOpenButtons = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-action-template-authoring-open]"),
		);
		const templateAuthoringCancel = root.querySelector<HTMLButtonElement>(
			"[data-action-template-authoring-cancel]",
		);
		const templateAuthoringSave = root.querySelector<HTMLButtonElement>(
			"[data-action-template-authoring-save]",
		);
		const templateAuthoringId = root.querySelector<HTMLInputElement>(
			"[data-action-template-id]",
		);
		const templateAuthoringLabel = root.querySelector<HTMLInputElement>(
			"[data-action-template-label]",
		);
		const templateAuthoringEnglish = root.querySelector<HTMLInputElement>(
			"[data-action-template-english]",
		);
		const templateAuthoringDescription = root.querySelector<HTMLTextAreaElement>(
			"[data-action-template-description]",
		);
		const templateAuthoringBaseSlot = root.querySelector<HTMLSelectElement>(
			"[data-action-template-base-slot]",
		);
		const templateAuthoringPlayback = root.querySelector<HTMLSelectElement>(
			"[data-action-template-playback]",
		);
		const templateAuthoringTimingPolicy = root.querySelector<HTMLSelectElement>(
			"[data-action-template-timing-policy]",
		);
		const templateAuthoringBaseSlotMenu = root.querySelector<HTMLElement>(
			"[data-action-template-base-slot-menu]",
		);
		const templateAuthoringPlaybackMenu = root.querySelector<HTMLElement>(
			"[data-action-template-playback-menu]",
		);
		const templateAuthoringTimingPolicyMenu = root.querySelector<HTMLElement>(
			"[data-action-template-timing-policy-menu]",
		);
		const templateAuthoringCycleLabel = root.querySelector<HTMLElement>(
			"[data-action-template-cycle-label]",
		);
		const templateAuthoringCycleField = root.querySelector<HTMLElement>(
			"[data-action-template-cycle-field]",
		);
		const templateAuthoringCycle = root.querySelector<HTMLInputElement>(
			"[data-action-template-cycle]",
		);
		const templateAuthoringPresets = Array.from(
			root.querySelectorAll<HTMLInputElement>("[data-action-template-preset]"),
		);
		const templateAuthoringError = root.querySelector<HTMLElement>(
			"[data-action-template-error]",
		);
		const durationInput = root.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-duration]",
		);
		const durationOutput = root.querySelector<HTMLOutputElement>(
			"[data-action-editor-create-group-duration-output]",
		);
		const submitButtons = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				"[data-action-editor-create-group-submit]",
			),
		);
		const cancelButtons = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				"[data-action-editor-create-group-cancel]",
			),
		);
		const slotOptions = getCustomActionGroupSlotOptions(
			actionGroups,
			actionGroupSettings,
		);
		if (
			!createGroupForm ||
			!nameInput ||
			!descriptionInput ||
			!imageMenuTrigger ||
			!imageMenu ||
			imagePickerOpenActions.length === 0 ||
			!stateGroupSelect ||
			!stateGroupMenu ||
			!slotSelect ||
			!slotMenu ||
			!templateSelect ||
			!templateMenu ||
			!templateAuthoringEditor ||
			!templateAuthoringCancel ||
			!templateAuthoringSave ||
			!templateAuthoringId ||
			!templateAuthoringLabel ||
			!templateAuthoringEnglish ||
			!templateAuthoringDescription ||
			!templateAuthoringBaseSlot ||
			!templateAuthoringPlayback ||
			!templateAuthoringTimingPolicy ||
			!templateAuthoringBaseSlotMenu ||
			!templateAuthoringPlaybackMenu ||
			!templateAuthoringTimingPolicyMenu ||
			!templateAuthoringCycleLabel ||
			!templateAuthoringCycleField ||
			!templateAuthoringCycle ||
			!templateAuthoringError ||
			!durationInput ||
			!durationOutput ||
			submitButtons.length === 0 ||
			cancelButtons.length === 0
		) {
			throw new Error("Console actionEditor create group form failed to mount");
		}
		const { mountSelectMenu } = createSelectMenuController({
			menus: [
				stateGroupMenu,
				slotMenu,
				templateMenu,
				templateAuthoringBaseSlotMenu,
				templateAuthoringPlaybackMenu,
				templateAuthoringTimingPolicyMenu,
			].filter((menu): menu is HTMLElement => menu !== null),
		});
		const setImageMenuOpen = (isOpen: boolean): void => {
			imageMenu.hidden = !isOpen;
			imageMenuTrigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
		};
		const resolveSelectedActionGroup =
			(): PetActionEditorActionGroup | null => {
				const selectedStateGroupId =
					(state.customActionGroupDraft?.stateGroupId ??
						stateGroupSelect.value) as PetActionEditorStateGroupId;
				const selectedSlot =
					state.customActionGroupDraft?.visualSlot ?? slotOptions[0]?.slot;
				const selectedSlotOptions = getCustomActionGroupSlotOptions(
					actionGroups,
					actionGroupSettings,
					selectedStateGroupId,
				);

				return (
					selectedSlotOptions.find(
						(actionGroup) => actionGroup.slot === selectedSlot,
					) ??
					selectedSlotOptions[0] ??
					null
				);
			};

		const returnToActionWorkspace = (selection?: ActionEditorBlueprintSelection): void => {
			state.customActionGroupDraft = null;
			resetActionEditorCreateGroupPickerState(state);
			if (state.returnToBlueprint && navigateToBlueprint) {
				navigateToBlueprint(selection);
				return;
			}
			state.activeAssetsPage = "advanced-editor";
			if (navigateToActionEditor) {
				navigateToActionEditor();
				return;
			}
			syncMarkup();
		};
		const syncCustomActionGroupDraftFromControls =
			(): CustomActionGroupDraft | null => {
				const selectedActionGroup = resolveSelectedActionGroup();

				if (!selectedActionGroup) {
					return null;
				}

				const selectedTemplateId = templateSelect.value.trim();
				const availableTemplates = getFreeActivityActionTemplateCatalog(
					getPreferences().actionTemplates ?? [],
				);
				const selectedAppliedActionId = availableTemplates.some(
					(action) => action.reviewActionId === selectedTemplateId,
				)
					? selectedTemplateId
					: (availableTemplates[0]?.reviewActionId ?? null);
				const existingDraft = state.customActionGroupDraft ?? createDefaultDraft();

				state.customActionGroupDraft = {
					...existingDraft,
					name:
						nameInput.value.trim() ||
						(selectedActionGroup.definition.behaviorState === "free-activity"
							? `随机动作组 ${actionGroups.filter((group) => group.summary.stateGroupId === "free-activity").length + 1}`
							: `${selectedActionGroup.definition.name} 副本`),
					description:
						descriptionInput.value.trim() || "属于自由活动动作池，按当前套组配置播放。",
					stateGroupId: selectedActionGroup.definition.behaviorState,
					visualSlot: selectedActionGroup.slot,
					durationMs: clampRestDurationMs(Number(durationInput.value)),
					selectedAppliedActionId,
				};

				return state.customActionGroupDraft;
			};
		const preview = mountActionEditorCreateGroupPreview({
			form: createGroupForm,
			signal,
			appearance,
			performanceProfile: getPerformanceProfile?.(),
			getDraft: () => syncCustomActionGroupDraftFromControls() ?? createDefaultDraft(),
			getActionTemplates: () => getPreferences().actionTemplates ?? [],
		});
		const resolveActionTemplateDefinitions = (): PetActionTemplateDefinitionV1[] => {
			const seen = new Set<string>();
			return [
				...getBuiltInPetActionTemplateDefinitions(),
				...(getPreferences().actionTemplates ?? []),
			].filter((template) => {
				if (seen.has(template.id)) return false;
				seen.add(template.id);
				return true;
			});
		};
		const setTemplateAuthoringError = (message: string | null): void => {
			templateAuthoringError.textContent = message ?? "";
			templateAuthoringError.hidden = message === null;
		};
		const syncTemplateAuthoringTimingField = (): void => {
			const isPreset = templateAuthoringTimingPolicy.value === "preset";
			templateAuthoringCycleField.hidden = isPreset && templateAuthoringPlayback.value === "loop";
			templateAuthoringCycleLabel.textContent = isPreset
				? "完成预算（毫秒）"
				: "统一周期（毫秒）";
		};
		templateAuthoringTimingPolicy.addEventListener("change", syncTemplateAuthoringTimingField, { signal });
		templateAuthoringPlayback.addEventListener("change", syncTemplateAuthoringTimingField, { signal });
		const fillTemplateAuthoringEditor = (mode: "create" | "copy"): void => {
			const selected = resolveActionTemplateDefinitions().find(
				(template) => template.id === templateSelect.value,
			) ?? null;
			if (mode === "copy" && !selected) {
				setTemplateAuthoringError("请先选择一个可复制的动作模板。");
				return;
			}
			const source = mode === "copy" ? selected : null;
			templateAuthoringId.value = source?.id ? `${source.id}-copy` : "user/action-template";
			templateAuthoringLabel.value = source ? `${source.display.label} 副本` : "新动作模板";
			templateAuthoringEnglish.value = source?.display.englishName ?? "";
			templateAuthoringDescription.value = source?.display.description ?? "";
			templateAuthoringBaseSlot.value = source?.baseSlot ?? slotSelect.value;
			templateAuthoringPlayback.value = source?.motion.playbackType ?? "once";
			templateAuthoringTimingPolicy.value = source?.motion.timingPolicy ?? "uniform";
			// 模板值先由代码写入，可见的共享菜单 trigger 需同步同一状态后再展示编辑器。
			syncSelectMenuFromSelect({
				menu: templateAuthoringBaseSlotMenu,
				select: templateAuthoringBaseSlot,
			});
			syncSelectMenuFromSelect({
				menu: templateAuthoringPlaybackMenu,
				select: templateAuthoringPlayback,
			});
			syncSelectMenuFromSelect({
				menu: templateAuthoringTimingPolicyMenu,
				select: templateAuthoringTimingPolicy,
			});
			syncTemplateAuthoringTimingField();
			templateAuthoringCycle.value = String(source?.motion.motionCycleMs ?? 3_000);
			const selectedPresets = new Set<PetActionEffectPreset>(
				source?.motion.effectPresets ?? ["translate-y-bob"],
			);
			templateAuthoringPresets.forEach((input) => {
				input.checked = selectedPresets.has(input.value as PetActionEffectPreset);
			});
			setTemplateAuthoringError(null);
			templateAuthoringEditor.hidden = false;
			templateAuthoringId.focus();
		};
		templateAuthoringOpenButtons.forEach((button) => {
			button.addEventListener("click", () => {
				fillTemplateAuthoringEditor(button.dataset.actionTemplateAuthoringOpen === "copy" ? "copy" : "create");
			});
		});
		templateAuthoringCancel.addEventListener("click", () => {
			templateAuthoringEditor.hidden = true;
			setTemplateAuthoringError(null);
			templateAuthoringOpenButtons[0]?.focus();
		});
		let savingTemplate = false;
		templateAuthoringSave.addEventListener("click", () => {
			if (savingTemplate) return;
			const id = templateAuthoringId.value.trim();
			const label = templateAuthoringLabel.value.trim();
			const draft: PetActionTemplateDraft = {
				id,
				label,
				englishName: templateAuthoringEnglish.value.trim() || undefined,
				description: templateAuthoringDescription.value.trim() || undefined,
				baseSlot: templateAuthoringBaseSlot.value as PetVisualSlot,
				effectPresets: templateAuthoringPresets
					.filter((input) => input.checked)
					.map((input) => input.value as PetActionEffectPreset),
				playbackType: templateAuthoringPlayback.value as PetActionTemplateDraft["playbackType"],
				motionCycleMs: Number(templateAuthoringCycle.value),
				timingPolicy: templateAuthoringTimingPolicy.value as PetActionTemplateTimingPolicy,
			};
			if (
				!Number.isInteger(draft.motionCycleMs) ||
				draft.motionCycleMs < PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS ||
				draft.motionCycleMs > PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS
			) {
				setTemplateAuthoringError(
					`动作周期需为 ${PET_ACTION_TEMPLATE_MIN_MOTION_CYCLE_MS}–${PET_ACTION_TEMPLATE_MAX_MOTION_CYCLE_MS}ms 的整数。`,
				);
				return;
			}
			const validation = validatePetActionTemplateDefinition({
				schemaVersion: PET_ACTION_TEMPLATE_SCHEMA_VERSION,
				id: draft.id,
				display: {
					label: draft.label,
					...(draft.englishName ? { englishName: draft.englishName } : {}),
					...(draft.description ? { description: draft.description } : {}),
				},
				baseSlot: draft.baseSlot,
				motion: {
					effectPresets: draft.effectPresets,
					playbackType: draft.playbackType,
					motionCycleMs: draft.motionCycleMs,
					timingPolicy: draft.timingPolicy,
				},
			}, { targetSlot: slotSelect.value });
			if (!validation.valid || !validation.definition) {
				setTemplateAuthoringError(describeTemplateValidationIssue(validation.issues[0]));
				return;
			}
			const allDefinitions = resolveActionTemplateDefinitions();
			if (allDefinitions.some((template) => template.id === validation.definition?.id)) {
				setTemplateAuthoringError("模板 ID 已存在，请换一个稳定 ID。");
				return;
			}
			const definition = validation.definition;
			const targetSuiteId = getPreferences().suiteLibrary.activeSuiteId;
			savingTemplate = true;
			templateAuthoringSave.disabled = true;
			setTemplateAuthoringError(null);
			void applyLocalPreferenceUpdate(() =>
				preferencesService.submitPlan({
					kind: "suite-field",
					targetSuiteId,
					fingerprintSource: {
						operation: "set-action-templates",
						actionTemplateId: definition.id,
					},
					recompute(current) {
						const targetSuite = current.suiteLibrary.suites.find(
							(suite) => suite.id === targetSuiteId,
						);
						if (!targetSuite) {
							throw new PetPreferencesMutationConflictError("target-suite-missing");
						}
						if ([...getBuiltInPetActionTemplateDefinitions(), ...(targetSuite.actionTemplates ?? [])]
							.some((template) => template.id === definition.id)) {
							throw new PetPreferencesMutationConflictError("action-template-id-conflict");
						}
						const updatedTargetSuite = {
							...targetSuite,
							actionTemplates: [...(targetSuite.actionTemplates ?? []), definition],
						};
						const suiteLibrary = {
							...current.suiteLibrary,
							suites: current.suiteLibrary.suites.map((suite) =>
								suite.id === targetSuiteId ? updatedTargetSuite : suite,
							),
						};
						return current.suiteLibrary.activeSuiteId === targetSuiteId
							? { ...current, actionTemplates: updatedTargetSuite.actionTemplates, suiteLibrary }
							: { ...current, suiteLibrary };
					},
				}),
			)
				.then((outcome) => {
					if (outcome.status !== "committed" && outcome.status !== "unchanged") {
						setTemplateAuthoringError(outcome.status === "conflict" && outcome.reason === "action-template-id-conflict"
							? "模板 ID 已存在，请换一个稳定 ID。"
							: "模板未能保存，请重试。");
						return;
					}
					if (getPreferences().suiteLibrary.activeSuiteId !== targetSuiteId) return;
					const currentDraft = syncCustomActionGroupDraftFromControls() ?? createDefaultDraft();
					templateSelect.value = definition.id;
					syncSelectMenuFromSelect({ menu: templateMenu, select: templateSelect });
					state.customActionGroupDraft = {
						...currentDraft,
						selectedAppliedActionId: definition.id,
					};
					templateAuthoringEditor.hidden = true;
					setTemplateAuthoringError(null);
					syncMarkup();
				})
				.catch(() => setTemplateAuthoringError("模板未能保存，请重试。"))
				.finally(() => {
					savingTemplate = false;
					templateAuthoringSave.disabled = false;
				});
		});

		nameInput.addEventListener("input", () => {
			syncCustomActionGroupDraftFromControls();
		});
		descriptionInput.addEventListener("input", () => {
			syncCustomActionGroupDraftFromControls();
		});
		templateSelect.addEventListener("change", () => {
			syncCustomActionGroupDraftFromControls();
			syncSelectMenuFromSelect({
				menu: templateMenu,
				select: templateSelect,
			});
			syncMarkup();
		});
		stateGroupSelect.addEventListener("change", () => {
			const selectedStateGroupId =
				stateGroupSelect.value as PetActionEditorStateGroupId;
			const selectedSlotOptions = getCustomActionGroupSlotOptions(
				actionGroups,
				actionGroupSettings,
				selectedStateGroupId,
			);
			const selectedActionGroup = selectedSlotOptions[0];

			if (!selectedActionGroup) {
				return;
			}

			const existingDraft = state.customActionGroupDraft ?? createDefaultDraft();
			state.customActionGroupDraft = {
				...existingDraft,
					name: selectedStateGroupId === "free-activity"
						? `随机动作组 ${actionGroups.filter((group) => group.summary.stateGroupId === "free-activity").length + 1}`
						: `${selectedActionGroup.definition.name} 副本`,
					description: selectedStateGroupId === "free-activity"
						? "属于自由活动动作池，按当前套组配置播放。"
						: selectedActionGroup.definition.description,
				stateGroupId: selectedActionGroup.definition.behaviorState,
				visualSlot: selectedActionGroup.slot,
				durationMs: selectedActionGroup.editable.durationMs,
				selectedAppliedActionId:
					selectedActionGroup.editable.selectedAppliedActionId ??
					getFreeActivityActionTemplateCatalog(
						getPreferences().actionTemplates ?? [],
					)[0]?.reviewActionId ??
					null,
			};
			syncMarkup();
		});
		slotSelect.addEventListener("change", () => {
			const selectedSlot = slotSelect.value as PetVisualSlot;
			const selectedActionGroup =
				slotOptions.find((actionGroup) => actionGroup.slot === selectedSlot) ??
				null;

			if (!selectedActionGroup) {
				return;
			}

			const existingDraft = state.customActionGroupDraft ?? createDefaultDraft();
			state.customActionGroupDraft = {
				...existingDraft,
				name:
					nameInput.value.trim() ||
					`${selectedActionGroup.definition.name} 副本`,
				stateGroupId: selectedActionGroup.definition.behaviorState,
				visualSlot: selectedActionGroup.slot,
				durationMs: clampRestDurationMs(Number(durationInput.value)),
			};
			syncMarkup();
		});
		mountSelectMenu({
			menu: stateGroupMenu,
			select: stateGroupSelect,
			onBeforeOpen: () => fitActionEditorSelectMenu(stateGroupMenu),
		});
		mountSelectMenu({
			menu: slotMenu,
			select: slotSelect,
			onBeforeOpen: () => fitActionEditorSelectMenu(slotMenu),
		});
		mountSelectMenu({
			menu: templateMenu,
			select: templateSelect,
			onBeforeOpen: () => fitActionEditorSelectMenu(templateMenu),
		});
		mountSelectMenu({
			menu: templateAuthoringBaseSlotMenu,
			select: templateAuthoringBaseSlot,
			onBeforeOpen: () => fitActionEditorSelectMenu(templateAuthoringBaseSlotMenu),
		});
		mountSelectMenu({
			menu: templateAuthoringPlaybackMenu,
			select: templateAuthoringPlayback,
			onBeforeOpen: () => fitActionEditorSelectMenu(templateAuthoringPlaybackMenu),
		});
		mountSelectMenu({
			menu: templateAuthoringTimingPolicyMenu,
			select: templateAuthoringTimingPolicy,
			onBeforeOpen: () => fitActionEditorSelectMenu(templateAuthoringTimingPolicyMenu),
		});
		imageMenuTrigger.addEventListener("click", () => {
			setImageMenuOpen(imageMenu.hidden);
		});
		imagePickerOpenActions.forEach((imagePickerOpenAction) => {
			imagePickerOpenAction.addEventListener("click", () => {
				if (!syncCustomActionGroupDraftFromControls()) {
					return;
				}

				setImageMenuOpen(false);
				state.activeAssetsPage = "create-group-picker";
				resetActionEditorCreateGroupPickerState(state);
				syncMarkup();
			});
		});
		root.addEventListener("click", (event) => {
			if (
				imageMenu.hidden ||
				!(event.target instanceof Node) ||
				imageMenu.contains(event.target) ||
				imageMenuTrigger.contains(event.target)
			) {
				return;
			}

			setImageMenuOpen(false);
		});
		durationInput.addEventListener("input", () => {
			durationOutput.textContent = formatDuration(
				clampRestDurationMs(Number(durationInput.value)),
			);
			syncCustomActionGroupDraftFromControls();
		});
		durationInput.addEventListener("change", () => preview.restart(), { signal });
		cancelButtons.forEach((cancelButton) => {
			cancelButton.addEventListener("click", () => returnToActionWorkspace());
		});
		const submitCustomActionGroup = (): void => {
			const selectedActionGroup = resolveSelectedActionGroup();

			if (!selectedActionGroup) {
				return;
			}

			const draft = syncCustomActionGroupDraftFromControls();

			if (!draft) {
				return;
			}

			const createdActionGroupId = createActionEditorCreatedActionGroupId();
			void persistCreatedActionGroups([
				...getPreferences().createdActionGroups,
				{
					id: createdActionGroupId,
					name: draft.name,
					description: draft.description,
					stateGroupId: draft.stateGroupId,
					visualSlot: draft.visualSlot,
					...(draft.assetRef ? { assetRef: draft.assetRef } : {}),
					...(draft.imageSrc.trim().length > 0
						? { imageSrc: draft.imageSrc }
						: {}),
					durationMs: draft.durationMs,
					selectedAppliedActionId: draft.selectedAppliedActionId,
				},
			])
				.then((outcome) => {
					if (outcome.status !== "committed" && outcome.status !== "unchanged") {
						toastController.show({
							title: "创建失败",
							message: "动作未能保存，请重试。",
						});
						return;
					}
					state.customActionGroupDraft = null;
					state.activeActionGroupFilter = draft.stateGroupId;
					state.activeActionGroupPage = 1;
					state.activePreviewActionGroupId = createdActionGroupId;
					state.activePreviewMaterialId = null;
					returnToActionWorkspace({
						actionGroupId: createdActionGroupId,
						stateGroupId: draft.stateGroupId,
					});
				})
				.catch(() => {
					toastController.show({
						title: "创建失败",
						message: "动作未能保存，请重试。",
					});
				});
		};

		createGroupForm.addEventListener("submit", (event) => {
			event.preventDefault();
			submitCustomActionGroup();
		});
		submitButtons.forEach((submitButton) => {
			submitButton.addEventListener("click", (event) => {
				event.preventDefault();
				submitCustomActionGroup();
			});
		});

		return;
	}

	if (state.activeAssetsPage === "create-group-picker") {
		const pickerRoot = root.querySelector<HTMLElement>(
			"[data-action-editor-picker]",
		);
		const backAction = root.querySelector<HTMLElement>(
			"[data-action-editor-picker-back]",
		);
		const pickerSearchInput = root.querySelector<HTMLInputElement>(
			"[data-action-editor-picker-search]",
		);

		if (
			!pickerRoot ||
			!backAction ||
			!pickerSearchInput ||
			!state.customActionGroupDraft
		) {
			throw new Error("Console custom action-group image picker failed to mount");
		}

		backAction.addEventListener("click", () => {
			state.activeAssetsPage = "create-group";
			resetActionEditorCreateGroupPickerState(state);
			syncMarkup();
		});
		mountActionEditorPickerInteractions({
			pickerRoot,
			pickerSearchInput,
			getSearchQuery: () => state.pickerSearchQuery,
			setSearchQuery: (query) => {
				state.pickerSearchQuery = query;
			},
			getCurrentItemId: () => state.pickerCurrentItemId,
			setCurrentItemId: (itemId) => {
				state.pickerCurrentItemId = itemId;
			},
			resolvePickerState: () => {
				const pickerCatalog = createPickerCatalog();
				const pickerItems = createActionEditorPickerItems({
					systemItems: pickerCatalog.systemItems,
					galleryItems: pickerCatalog.galleryItems,
					searchQuery: state.pickerSearchQuery,
					preferencesSnapshot: getPreferences(),
				});
				const appliedItemId = resolveActionEditorPickerAppliedItemIdBySrc({
					imageSrc: state.customActionGroupDraft?.imageSrc ?? "",
					systemItems: pickerCatalog.systemItems,
					galleryItems: pickerCatalog.galleryItems,
				});

				return {
					pickerItems,
					appliedItemId,
					activeCurrentItemId:
						state.pickerCurrentItemId ??
						resolveActionEditorPickerDefaultCurrentItemId({
							pickerItems,
							galleryItems: pickerCatalog.galleryItems,
							appliedItemId,
						}),
				};
			},
			getPreferencesSnapshot: getPreferences,
			onSelectItem: (itemId) => {
				void refreshPickerCatalog()
					.then((pickerCatalog) =>
						findActionEditorPickerItemById(
							pickerCatalog.allItems,
							itemId,
						),
					)
					.then((resolvedItem) => {
						if (!resolvedItem || !state.customActionGroupDraft) {
							state.pickerCurrentItemId = null;
							syncMarkup();
							toastController.show({
								title: "选择失败",
								message: "所选图片已无法解析，请重新选择。",
							});
							return;
						}

						state.customActionGroupDraft = {
							...state.customActionGroupDraft,
							imageItemId: resolvedItem.id,
							assetRef: resolveActionEditorPickerItemAssetRef(resolvedItem),
							imageSrc: resolvedItem.src,
						};
						state.activeAssetsPage = "create-group";
						resetActionEditorCreateGroupPickerState(state);
						syncMarkup();
					});
			},
		});
	}
}
