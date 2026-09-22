import {
	type PetActionEditorActionGroup,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorStateGroupId,
	type PetActionGroupSetting,
} from "../suite/pet-action-editor-model";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import { getFreeActivityActionTemplateCatalog } from "../runtime/pet-applied-actions";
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
import { updateActiveSuite } from "../state/pet-preferences-service-state";
import {
	createSelectMenuController,
	syncSelectMenuFromSelect,
} from "./select-menu";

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
}: {
	actionGroups: readonly PetActionEditorActionGroup[];
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>;
	createPickerCatalog: () => ActionEditorPickerCatalog;
	initialStateGroupId?: PetActionEditorStateGroupId;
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
	const visualSlot = initialActionGroup?.slot ?? "rest-phone";
	const initialImageItem =
		createPickerCatalog().allItems.find((item) => item.src.trim().length > 0) ??
		null;
	const selectedAppliedActionId =
		initialActionGroup?.editable.selectedAppliedActionId ??
		getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
		null;

	return {
		name: initialActionGroup
			? `${initialActionGroup.definition.name} 副本`
			: "新增动作组",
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
					return updateActiveSuite(current, {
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
		const imageMenuTrigger = root.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-menu-trigger]",
		);
		const imageMenu = root.querySelector<HTMLElement>(
			"[data-action-editor-create-group-menu]",
		);
		const imagePickerOpenAction = root.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-image-picker-open]",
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
			!imageMenuTrigger ||
			!imageMenu ||
			!imagePickerOpenAction ||
			!stateGroupSelect ||
			!slotSelect ||
			!templateSelect ||
			!durationInput ||
			!durationOutput ||
			submitButtons.length === 0 ||
			cancelButtons.length === 0
		) {
			throw new Error("Console actionEditor create group form failed to mount");
		}
		const { mountSelectMenu } = createSelectMenuController({
			menus: [stateGroupMenu, slotMenu, templateMenu].filter(
				(menu): menu is HTMLElement => menu !== null,
			),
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
				const availableTemplates = getFreeActivityActionTemplateCatalog();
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
						`${selectedActionGroup.definition.name} 副本`,
					stateGroupId: selectedActionGroup.definition.behaviorState,
					visualSlot: selectedActionGroup.slot,
					durationMs: clampRestDurationMs(Number(durationInput.value)),
					selectedAppliedActionId,
				};

				return state.customActionGroupDraft;
			};

		nameInput.addEventListener("input", () => {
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
				name: `${selectedActionGroup.definition.name} 副本`,
				stateGroupId: selectedActionGroup.definition.behaviorState,
				visualSlot: selectedActionGroup.slot,
				durationMs: selectedActionGroup.editable.durationMs,
				selectedAppliedActionId:
					selectedActionGroup.editable.selectedAppliedActionId ??
					getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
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
		});
		mountSelectMenu({
			menu: slotMenu,
			select: slotSelect,
		});
		mountSelectMenu({
			menu: templateMenu,
			select: templateSelect,
		});
		imageMenuTrigger.addEventListener("click", () => {
			setImageMenuOpen(imageMenu.hidden);
		});
		imagePickerOpenAction.addEventListener("click", () => {
			if (!syncCustomActionGroupDraftFromControls()) {
				return;
			}

			setImageMenuOpen(false);
			state.activeAssetsPage = "create-group-picker";
			resetActionEditorCreateGroupPickerState(state);
			syncMarkup();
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
