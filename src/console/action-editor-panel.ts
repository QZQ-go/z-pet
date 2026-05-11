import {
	createDefaultPetActionEditorSuiteActionGroups,
	createDesktopPetActionEditorModel,
	type PetActionEditorActionGroup,
	type PetActionEditorCreatedActionGroupInput,
} from "../pet-action-editor-model";
import {
	type PetAppearanceConfig,
	resolveAssetForSlot,
} from "../pet-appearance";
import { applySavedAppearanceSources, createSuiteScopedAppearanceSources } from "../pet-appearance-preferences";
import { getFreeActivityActionTemplateCatalog } from "../pet-applied-actions";
import type { BundledSystemGalleryItem } from "../pet-bundled-assets";
import type { PetConsoleToastController } from "../pet-console-toast";
import {
	clampRestDurationMs,
	type PetGalleryItem,
	type PetPreferences,
	savePetPreferences,
} from "../pet-preferences";
import type { PetPreferencesService } from "../pet-preferences-service";
import {
	createSuiteScopedBundledGalleryItems,
	createSuiteScopedGalleryItems,
	createSystemGalleryItems,
	resolveActivePetSuite,
	resolveGalleryItemLabel,
	shouldHideUserGalleryDuplicateSystemItem,
	type PetSystemGalleryItem,
} from "./panels";
import {
	createActionEditorCreatedActionGroupId,
	createActionEditorPickerItems,
	findActionEditorPickerItemById,
	formatActionEditorActionSummaryMeta,
	getCustomActionGroupSlotOptions,
	mountActionEditorActionGroupListInteractions,
	mountActionEditorPickerInteractions,
	resolveActionEditorActionGroupPanelState,
	resolveActionEditorPickerAppliedItemIdBySrc,
	resolveActionEditorPickerDefaultCurrentItemId,
	resolveActionEditorPickerGalleryMembership,
	resolveActionEditorPickerItemAssetRef,
	resolveActionEditorPickerViewModel,
	type ActionEditorOncePreviewLifecycleController,
	type CustomActionGroupDraft,
	type PetActionEditorActionGroupFilter,
} from "./action-editor";
import { formatDuration } from "./rendering";

export type PetActionEditorAssetsPage =
	| "list"
	| "picker"
	| "create-group"
	| "create-group-picker";

export interface ActionEditorPanelState {
	activeAssetsPage: PetActionEditorAssetsPage;
	activePickerActionGroupId: string | null;
	activeActionGroupFilter: PetActionEditorActionGroupFilter;
	activeActionGroupPage: number;
	pickerSearchQuery: string;
	pickerCurrentItemId: string | null;
	customActionGroupDraft: CustomActionGroupDraft | null;
	openActionGroupMenuId: string | null;
}

export interface ActionEditorPickerCatalog {
	systemItems: PetSystemGalleryItem[];
	galleryItems: PetGalleryItem[];
	allItems: (PetGalleryItem | PetSystemGalleryItem)[];
}

export function createDefaultActionEditorPanelState(): ActionEditorPanelState {
	return {
		activeAssetsPage: "list",
		activePickerActionGroupId: null,
		activeActionGroupFilter: "all",
		activeActionGroupPage: 1,
		pickerSearchQuery: "",
		pickerCurrentItemId: null,
		customActionGroupDraft: null,
		openActionGroupMenuId: null,
	};
}

export function resetActionEditorPickerState(
	state: ActionEditorPanelState,
): void {
	state.activePickerActionGroupId = null;
	state.pickerSearchQuery = "";
	state.pickerCurrentItemId = null;
}

export function createActionEditorPickerCatalog({
	appearance,
	bundledGalleryItems,
	preferencesSnapshot,
}: {
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	preferencesSnapshot: PetPreferences;
}): ActionEditorPickerCatalog {
	const activeSuite = resolveActivePetSuite(preferencesSnapshot.suiteLibrary);
	const systemItems = createSystemGalleryItems(
		applySavedAppearanceSources(
			appearance,
			createSuiteScopedAppearanceSources({
				appearanceSources: preferencesSnapshot.appearanceSources,
				suiteLibrary: preferencesSnapshot.suiteLibrary,
			}),
		),
		createSuiteScopedBundledGalleryItems(bundledGalleryItems, activeSuite),
	);
	const galleryItems = createSuiteScopedGalleryItems(activeSuite);
	const visibleSystemItems = systemItems.filter(
		(item) =>
			!shouldHideUserGalleryDuplicateSystemItem({
				item,
				galleryItems,
			}),
	);

	return {
		systemItems: visibleSystemItems,
		galleryItems,
		allItems: [...galleryItems, ...visibleSystemItems],
	};
}

export function createActionEditorGalleryCatalog(
	options: Parameters<typeof createActionEditorPickerCatalog>[0],
): ActionEditorPickerCatalog {
	const catalog = createActionEditorPickerCatalog(options);
	const userItemSources = new Set(
		catalog.galleryItems.map((item) => item.src.trim()),
	);
	const systemItems = catalog.systemItems.filter(
		(item) => !userItemSources.has(item.src.trim()),
	);

	return {
		systemItems,
		galleryItems: catalog.galleryItems,
		allItems: [...catalog.galleryItems, ...systemItems],
	};
}

export interface MountActionEditorPanelInteractionsOptions {
	root: HTMLElement;
	signal: AbortSignal;
	state: ActionEditorPanelState;
	appearance: PetAppearanceConfig;
	getAppearanceConfig: () => PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	preferencesService: PetPreferencesService;
	applyLocalPreferenceUpdate: (
		update: () => PetPreferences,
	) => PetPreferences;
	getPreferences: () => PetPreferences;
	refreshPreferences: () => PetPreferences;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
	actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
	preferencesStorage: Pick<Storage, "getItem" | "setItem">;
}

function createDefaultCustomActionGroupDraft({
	appearance,
	bundledGalleryItems,
	preferences,
}: {
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	preferences: PetPreferences;
}): CustomActionGroupDraft {
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources: preferences.appearanceSources,
		actionGroupSettings: preferences.actionEditorActionGroupSettings,
		actionGroups: preferences.actionGroups,
		createdActionGroups: preferences.createdActionGroups,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
	});
	const slotOptions = getCustomActionGroupSlotOptions(
		actionEditorModel.actionGroups,
		preferences.actionEditorActionGroupSettings,
	);
	const initialActionGroup = slotOptions[0];
	const visualSlot = initialActionGroup?.slot ?? "rest-phone";
	const pickerCatalog = createActionEditorPickerCatalog({
		appearance,
		bundledGalleryItems,
		preferencesSnapshot: preferences,
	});
	const initialImageItem = pickerCatalog.allItems[0] ?? null;
	const selectedAppliedActionId =
		initialActionGroup?.editable.selectedAppliedActionId ??
		getFreeActivityActionTemplateCatalog()[0]?.reviewActionId ??
		null;

	return {
		name: initialActionGroup
			? `${initialActionGroup.definition.name} 副本`
			: "新增动作组",
		visualSlot,
		imageItemId: initialImageItem?.id ?? null,
		imageSrc: initialImageItem?.src ?? "",
		durationMs: initialActionGroup?.editable.durationMs ?? 5_000,
		selectedAppliedActionId,
	};
}

function syncActionEditorActionGroupPanel({
	root,
	actionEditorOncePreviewLifecycle,
	appearanceConfig,
	preferences,
	actionGroupId,
}: {
	root: HTMLElement;
	actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
	appearanceConfig: PetAppearanceConfig;
	preferences: PetPreferences;
	actionGroupId: string;
}): void {
	const panelState = resolveActionEditorActionGroupPanelState({
		actionGroupId,
		appearance: appearanceConfig,
		appearanceSources: preferences.appearanceSources,
		actionGroupSettings: preferences.actionEditorActionGroupSettings,
		createdActionGroups: preferences.createdActionGroups,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
	});

	if (!panelState) {
		return;
	}

	const {
		durationMs,
		statusLabel,
		runtimeActionSummary,
		selectedAppliedActionId,
		selectedTemplatePlaybackLabel,
		previewMediaMarkup,
	} = panelState;
	const summaryMeta = root.querySelector<HTMLElement>(
		`[data-action-editor-summary-meta="${actionGroupId}"]`,
	);
	const statusOutput = root.querySelector<HTMLElement>(
		`[data-settings-status="${actionGroupId}"]`,
	);
	const durationOutput = root.querySelector<HTMLOutputElement>(
		`[data-action-editor-duration-output="${actionGroupId}"]`,
	);
	const durationInput = root.querySelector<HTMLInputElement>(
		`[data-action-editor-duration="${actionGroupId}"]`,
	);
	const actionTemplateSelect = root.querySelector<HTMLSelectElement>(
		`[data-action-editor-action-template="${actionGroupId}"]`,
	);
	const templatePlaybackOutput = root.querySelector<HTMLOutputElement>(
		`[data-action-editor-template-playback="${actionGroupId}"]`,
	);
	const previewWrap = root.querySelector<HTMLElement>(
		`[data-action-editor-preview-trigger="${actionGroupId}"] .pet-console-asset-card__preview-wrap`,
	);

	if (summaryMeta) {
		summaryMeta.setAttribute(
			"data-action-editor-runtime-action-summary",
			runtimeActionSummary,
		);
		summaryMeta.textContent = formatActionEditorActionSummaryMeta({
			durationMs,
			runtimeActionSummary,
			statusLabel,
		});
	}

	if (statusOutput) {
		statusOutput.textContent = statusLabel;
	}

	if (durationOutput) {
		durationOutput.textContent = formatDuration(durationMs);
	}

	if (durationInput) {
		durationInput.value = String(durationMs);
	}

	if (actionTemplateSelect) {
		actionTemplateSelect.value = selectedAppliedActionId ?? "";
	}

	if (templatePlaybackOutput) {
		templatePlaybackOutput.textContent = selectedTemplatePlaybackLabel ?? "";
	}

	if (previewWrap) {
		actionEditorOncePreviewLifecycle.clear();
		previewWrap.innerHTML = `
			<span class="pet-console-asset-card__preview-label">Preview</span>
			${previewMediaMarkup}
			<span
				class="pet-action-editor-action-card__preview-overlay"
				data-action-editor-preview-overlay="${actionGroupId}"
				aria-hidden="true"
			>更换图片</span>
		`.trim();
		actionEditorOncePreviewLifecycle.arm();
	}
}

export function mountActionEditorPanelInteractions({
	root,
	signal,
	state,
	appearance,
	getAppearanceConfig,
	bundledGalleryItems,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	refreshPreferences,
	syncMarkup,
	toastController,
	actionEditorOncePreviewLifecycle,
	preferencesStorage,
}: MountActionEditorPanelInteractionsOptions): void {
	const createPickerCatalog = (
		preferencesSnapshot: PetPreferences = getPreferences(),
	): ActionEditorPickerCatalog =>
		createActionEditorPickerCatalog({
			appearance,
			bundledGalleryItems,
			preferencesSnapshot,
		});
	const refreshPickerCatalog = (): ActionEditorPickerCatalog =>
		createPickerCatalog(refreshPreferences());
	const openActionEditorPickerForActionGroup = (actionGroupId: string): void => {
		state.activeAssetsPage = "picker";
		state.activePickerActionGroupId = actionGroupId;
		state.pickerSearchQuery = "";
		state.pickerCurrentItemId = null;
		syncMarkup();
	};
	const persistCreatedActionGroups = (
		nextCreatedActionGroups: PetActionEditorCreatedActionGroupInput[],
	): void => {
		applyLocalPreferenceUpdate(() => {
			const preferences = getPreferences();
			const nextActionGroups = createDefaultPetActionEditorSuiteActionGroups({
				actionGroupSettings: preferences.actionEditorActionGroupSettings,
				createdActionGroups: nextCreatedActionGroups,
				removedActionEditorActionGroupIds:
					preferences.removedActionEditorActionGroupIds ?? [],
			});
			const nextPreferences = {
				...preferences,
				actionGroups: nextActionGroups,
				createdActionGroups: nextCreatedActionGroups,
			};

			savePetPreferences(preferencesStorage, nextPreferences);
			return nextPreferences;
		});
	};
	const persistCreatedActionGroup = (
		actionGroupId: string,
		updateCreatedActionGroup: (
			createdActionGroup: PetActionEditorCreatedActionGroupInput,
		) => PetActionEditorCreatedActionGroupInput,
	): void => {
		const preferences = getPreferences();
		const nextCreatedActionGroups = preferences.createdActionGroups.map(
			(createdActionGroup) =>
				createdActionGroup.id === actionGroupId
					? updateCreatedActionGroup(createdActionGroup)
					: createdActionGroup,
		);

		if (nextCreatedActionGroups === preferences.createdActionGroups) {
			return;
		}

		persistCreatedActionGroups(nextCreatedActionGroups);
	};
	const createGroupOpenButton = root.querySelector<HTMLButtonElement>(
		"[data-action-editor-create-group-open]",
	);

	if (!createGroupOpenButton) {
		throw new Error("Console actionEditor create group entry failed to mount");
	}

	createGroupOpenButton.addEventListener("click", () => {
		state.customActionGroupDraft = createDefaultCustomActionGroupDraft({
			appearance,
			bundledGalleryItems,
			preferences: getPreferences(),
		});
		state.activeAssetsPage = "create-group";
		state.activePickerActionGroupId = null;
		state.pickerSearchQuery = "";
		state.pickerCurrentItemId = null;
		syncMarkup();
	});

	const preferences = getPreferences();
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources: preferences.appearanceSources,
		actionGroupSettings: preferences.actionEditorActionGroupSettings,
		actionGroups: preferences.actionGroups,
		createdActionGroups: preferences.createdActionGroups,
		removedActionEditorActionGroupIds:
			preferences.removedActionEditorActionGroupIds ?? [],
	});

	if (state.activeAssetsPage === "create-group") {
		const createGroupForm = root.querySelector<HTMLFormElement>(
			"[data-action-editor-create-group-form]",
		);
		const nameInput = root.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-name]",
		);
		const imagePreviewTrigger = root.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-image-preview-trigger]",
		);
		const stateGroupSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-state-group]",
		);
		const templateSelect = root.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const durationInput = root.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-duration]",
		);
		const durationOutput = root.querySelector<HTMLOutputElement>(
			"[data-action-editor-create-group-duration-output]",
		);
		const submitButton = root.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);
		const cancelButtons = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				"[data-action-editor-create-group-cancel]",
			),
		);
		const slotOptions = getCustomActionGroupSlotOptions(
			actionEditorModel.actionGroups,
			preferences.actionEditorActionGroupSettings,
		);

		if (
			!createGroupForm ||
			!nameInput ||
			!imagePreviewTrigger ||
			!stateGroupSelect ||
			!templateSelect ||
			!durationInput ||
			!durationOutput ||
			!submitButton ||
			cancelButtons.length === 0
		) {
			throw new Error("Console actionEditor create group form failed to mount");
		}

		const resolveSelectedActionGroup = (): PetActionEditorActionGroup | null => {
			const selectedSlot =
				state.customActionGroupDraft?.visualSlot ?? slotOptions[0]?.slot;

			return (
				slotOptions.find((actionGroup) => actionGroup.slot === selectedSlot) ??
				null
			);
		};

		const returnToActionEditorList = (): void => {
			state.customActionGroupDraft = null;
			state.activeAssetsPage = "list";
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
				const existingDraft =
					state.customActionGroupDraft ??
					createDefaultCustomActionGroupDraft({
						appearance,
						bundledGalleryItems,
						preferences: getPreferences(),
					});

				state.customActionGroupDraft = {
					...existingDraft,
					name:
						nameInput.value.trim() ||
						`${selectedActionGroup.definition.name} 副本`,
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
			syncMarkup();
		});
		imagePreviewTrigger.addEventListener("click", () => {
			if (!syncCustomActionGroupDraftFromControls()) {
				return;
			}

			state.activeAssetsPage = "create-group-picker";
			state.activePickerActionGroupId = null;
			state.pickerSearchQuery = "";
			state.pickerCurrentItemId = null;
			syncMarkup();
		});
		durationInput.addEventListener("input", () => {
			durationOutput.textContent = formatDuration(
				clampRestDurationMs(Number(durationInput.value)),
			);
			syncCustomActionGroupDraftFromControls();
		});
		cancelButtons.forEach((cancelButton) => {
			cancelButton.addEventListener("click", returnToActionEditorList);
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

			persistCreatedActionGroups([
				...getPreferences().createdActionGroups,
				{
					id: createActionEditorCreatedActionGroupId(),
					name: draft.name,
					stateGroupId: "free-activity",
					visualSlot: draft.visualSlot,
					...(draft.assetRef ? { assetRef: draft.assetRef } : {}),
					imageSrc: draft.imageSrc,
					durationMs: draft.durationMs,
					selectedAppliedActionId: draft.selectedAppliedActionId,
				},
			]);
			state.customActionGroupDraft = null;
			state.activeActionGroupFilter = "free-activity";
			state.activeActionGroupPage = 1;
			returnToActionEditorList();
		};

		createGroupForm.addEventListener("submit", (event) => {
			event.preventDefault();
			submitCustomActionGroup();
		});
		submitButton.addEventListener("click", (event) => {
			event.preventDefault();
			submitCustomActionGroup();
		});
	} else if (state.activeAssetsPage === "create-group-picker") {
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
			resetActionEditorPickerState(state);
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
				const pickerCatalog = refreshPickerCatalog();
				const resolvedItem = findActionEditorPickerItemById(
					pickerCatalog.allItems,
					itemId,
				);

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
				resetActionEditorPickerState(state);
				syncMarkup();
			},
		});
	} else if (state.activeAssetsPage === "list") {
		const actionCards = Array.from(
			root.querySelectorAll<HTMLElement>("[data-action-editor-action-card]"),
		);
		const filterActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				"[data-action-editor-state-filter]",
			),
		);
		const previousPageAction = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-pagination="previous"]',
		);
		const nextPageAction = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-pagination="next"]',
		);
		const resultSummary = root.querySelector<HTMLElement>(
			"[data-action-editor-list-summary]",
		);
		const paginationStatus = root.querySelector<HTMLElement>(
			"[data-action-editor-pagination-status]",
		);
		const actionGroupMenuTriggers = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				"[data-action-editor-action-group-menu-trigger]",
			),
		);
		const actionGroupMenus = Array.from(
			root.querySelectorAll<HTMLElement>(
				"[data-action-editor-action-group-menu]",
			),
		);
		const actionGroupMenuActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>(
				"[data-action-editor-action-group-menu-action]",
			),
		);

		mountActionEditorActionGroupListInteractions({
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
			getActiveFilter: () => state.activeActionGroupFilter,
			setActiveFilter: (filter) => {
				state.activeActionGroupFilter = filter;
			},
			getActivePage: () => state.activeActionGroupPage,
			setActivePage: (page) => {
				state.activeActionGroupPage = page;
			},
			getOpenMenuId: () => state.openActionGroupMenuId,
			setOpenMenuId: (menuId) => {
				state.openActionGroupMenuId = menuId;
			},
			onDeleteActionGroup: (actionGroupId) => {
				applyLocalPreferenceUpdate(() =>
					preferencesService.deleteActionEditorActionGroup(actionGroupId),
				);
				state.openActionGroupMenuId = null;
				syncMarkup();
			},
		});

		actionCards.forEach((actionCard) => {
			const actionGroupId = actionCard.dataset.actionEditorActionCardId;
			const actionGroup = actionEditorModel.actionGroups.find(
				(candidate) => candidate.id === actionGroupId,
			);

			if (!actionGroupId || !actionGroup) {
				return;
			}
			const slot = actionGroup.slot;

			const chooseLibraryAction = actionCard.querySelector<HTMLButtonElement>(
				`[data-action-editor-choose-library="${actionGroupId}"]`,
			);
			const previewTrigger = actionCard.querySelector<HTMLButtonElement>(
				`[data-action-editor-preview-trigger="${actionGroupId}"]`,
			);
			const resetAction = actionCard.querySelector<HTMLButtonElement>(
				`[data-action-editor-reset-action-group-image="${actionGroupId}"]`,
			);
			const durationInput = actionCard.querySelector<HTMLInputElement>(
				`[data-action-editor-duration="${actionGroupId}"]`,
			);
			const actionTemplateSelect = actionCard.querySelector<HTMLSelectElement>(
				`[data-action-editor-action-template="${actionGroupId}"]`,
			);

			if (
				!chooseLibraryAction ||
				!previewTrigger ||
				!resetAction ||
				!durationInput ||
				!actionTemplateSelect
			) {
				throw new Error(
					`Console actionEditor controls for ${slot} failed to mount`,
				);
			}

			const persistActionGroupSettings = (): void => {
				if (actionGroup.source === "user") {
					persistCreatedActionGroup(actionGroup.id, (createdActionGroup) => ({
						...createdActionGroup,
						durationMs: clampRestDurationMs(Number(durationInput.value)),
						selectedAppliedActionId: actionTemplateSelect.value || null,
					}));
					return;
				}

				applyLocalPreferenceUpdate(() =>
					preferencesService.setActionEditorActionGroupSetting(slot, {
						durationMs: clampRestDurationMs(Number(durationInput.value)),
						selectedAppliedActionId: actionTemplateSelect.value || null,
					}),
				);
			};

			const persistDurationSettings = (): void => {
				persistActionGroupSettings();
				syncActionEditorActionGroupPanel({
					root,
					actionEditorOncePreviewLifecycle,
					appearanceConfig: getAppearanceConfig(),
					preferences: getPreferences(),
					actionGroupId: actionGroup.id,
				});
			};

			const persistSelectedAction = (): void => {
				persistActionGroupSettings();
				syncActionEditorActionGroupPanel({
					root,
					actionEditorOncePreviewLifecycle,
					appearanceConfig: getAppearanceConfig(),
					preferences: getPreferences(),
					actionGroupId: actionGroup.id,
				});
			};
			const actionGroupTitle =
				actionCard.querySelector<HTMLElement>("h3")?.textContent?.trim() ??
				slot;
			let lastCommittedDurationToastMs = clampRestDurationMs(
				Number(durationInput.value),
			);

			chooseLibraryAction.addEventListener("click", () => {
				openActionEditorPickerForActionGroup(actionGroup.id);
			});

			previewTrigger.addEventListener("click", () => {
				openActionEditorPickerForActionGroup(actionGroup.id);
			});

			resetAction.addEventListener("click", () => {
				if (actionGroup.source === "user") {
					persistCreatedActionGroup(actionGroup.id, (createdActionGroup) => {
						const {
							assetRef: _removedAssetRef,
							imageSrc: _removedImageSrc,
							...nextCreatedActionGroup
						} = createdActionGroup;
						return nextCreatedActionGroup;
					});
				} else {
					applyLocalPreferenceUpdate(() =>
						preferencesService.resetAppearanceSource(slot),
					);
				}
				state.pickerCurrentItemId = null;
				syncMarkup();
				toastController.show({
					title: "已恢复默认图片",
					message: actionGroupTitle,
					tone: "success",
				});
			});

			durationInput.addEventListener("input", persistDurationSettings);
			durationInput.addEventListener("change", () => {
				const nextDurationMs = clampRestDurationMs(Number(durationInput.value));

				if (nextDurationMs === lastCommittedDurationToastMs) {
					return;
				}

				lastCommittedDurationToastMs = nextDurationMs;
				toastController.show({
					title: "停留时长已保存",
					message: `${actionGroupTitle} · ${formatDuration(nextDurationMs)}`,
					tone: "success",
				});
			});
			actionTemplateSelect.addEventListener("change", () => {
				persistSelectedAction();
				toastController.show({
					title: "动作模板已保存",
					message:
						actionTemplateSelect.selectedOptions[0]?.textContent?.trim() ??
						actionGroupTitle,
					tone: "success",
				});
			});
		});
	} else if (
		state.activeAssetsPage === "picker" &&
		state.activePickerActionGroupId
	) {
		const actionGroup = actionEditorModel.actionGroups.find(
			(candidate) => candidate.id === state.activePickerActionGroupId,
		);

		if (!actionGroup) {
			state.activeAssetsPage = "list";
			resetActionEditorPickerState(state);
			syncMarkup();
			return;
		}

		const slot = actionGroup.slot;
		const appliedImageSrc =
			actionGroup.source === "user"
				? (actionGroup.resolvedVisual?.src ??
					resolveAssetForSlot(getAppearanceConfig(), slot).src)
				: undefined;
		const backAction = root.querySelector<HTMLElement>(
			"[data-action-editor-picker-back]",
		);
		const pickerSearchInput = root.querySelector<HTMLInputElement>(
			"[data-action-editor-picker-search]",
		);
		const pickerRoot = root.querySelector<HTMLElement>(
			"[data-action-editor-picker]",
		);

		if (!backAction || !pickerSearchInput || !pickerRoot) {
			throw new Error(
				`Console actionEditor picker page for ${slot} failed to mount`,
			);
		}

		backAction.addEventListener("click", () => {
			state.activeAssetsPage = "list";
			resetActionEditorPickerState(state);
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

				return resolveActionEditorPickerViewModel({
					slot,
					appearance: getAppearanceConfig(),
					appliedImageSrc,
					systemItems: pickerCatalog.systemItems,
					galleryItems: pickerCatalog.galleryItems,
					searchQuery: state.pickerSearchQuery,
					preferencesSnapshot: getPreferences(),
					currentItemId: state.pickerCurrentItemId,
				});
			},
			getPreferencesSnapshot: getPreferences,
			onSelectItem: (itemId) => {
				const pickerCatalog = refreshPickerCatalog();
				const resolvedItem = findActionEditorPickerItemById(
					pickerCatalog.allItems,
					itemId,
				);

				if (!resolvedItem) {
					state.pickerCurrentItemId = null;
					syncMarkup();
					toastController.show({
						title: "应用失败",
						message: "所选图片已无法解析，请重新选择。",
					});
					return;
				}

				const resolvedItemTitle = resolveGalleryItemLabel(resolvedItem, {
					gallerySystemItemNames: getPreferences().gallerySystemItemNames,
				});

				if (actionGroup.source === "user") {
					applyLocalPreferenceUpdate(() =>
						preferencesService.setCreatedActionGroupAsset(actionGroup.id, {
							assetRef: resolveActionEditorPickerItemAssetRef(resolvedItem),
							imageSrc: resolvedItem.src,
							galleryItem: resolveActionEditorPickerGalleryMembership(resolvedItem),
						}),
					);
				} else {
					applyLocalPreferenceUpdate(() =>
						preferencesService.setAppearanceSource(slot, resolvedItem.src),
					);
				}
				state.activeAssetsPage = "list";
				resetActionEditorPickerState(state);
				syncMarkup();
				toastController.show({
					title: "图片已应用",
					message: resolvedItemTitle,
					tone: "success",
				});
			},
		});
	}
}
