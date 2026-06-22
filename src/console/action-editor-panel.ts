import {
  createDefaultPetActionEditorSuiteActionGroups,
  createDesktopPetActionEditorModel,
  type PetActionEditorCreatedActionGroupInput,
} from "../suite/pet-action-editor-model";
import {
  type PetAppearanceConfig,
  resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import {
  applySavedAppearanceSources,
  createSuiteScopedAppearanceSources,
} from "../state/pet-appearance-preferences";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
  clampRestDurationMs,
  MAX_REST_DURATION_MS,
  MIN_REST_DURATION_MS,
  type PetGalleryItem,
  type PetActionGroupMaterialPool,
  type PetPreferences,
  type PetTriggerToken,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
  savePetPreferences,
  type SuiteAssetRef,
} from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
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
  findActionEditorPickerItemById,
  formatActionEditorActionSummaryMeta,
  mountActionEditorActionGroupListInteractions,
  mountActionEditorPickerInteractions,
  resolveActionEditorActionGroupPanelState,
  resolveActionEditorPickerItemAssetRef,
  resolveActionEditorPickerViewModel,
  type ActionEditorOncePreviewLifecycleController,
  type CustomActionGroupDraft,
  type PetActionEditorActionGroupFilter,
} from "./action-editor";
import { mountActionEditorCreateGroupPanelInteractions } from "./action-editor-create-group-panel";
import { formatDuration } from "./rendering";

export type PetActionEditorAssetsPage =
  | "list"
  | "advanced-editor"
  | "picker"
  | "material-manager"
  | "create-group"
  | "create-group-picker";

export interface ActionEditorPanelState {
  activeAssetsPage: PetActionEditorAssetsPage;
  activePickerActionGroupId: string | null;
  activePickerReturnPage: "list" | "advanced-editor";
  activeMaterialManagerActionGroupId: string | null;
  activeMaterialManagerReturnPage: "list" | "advanced-editor";
  activeActionGroupFilter: PetActionEditorActionGroupFilter;
  activeActionGroupPage: number;
  pickerSearchQuery: string;
  pickerCurrentItemId: string | null;
  customActionGroupDraft: CustomActionGroupDraft | null;
  openActionGroupMenuId: string | null;
  openMaterialMenuId: string | null;
  activePreviewActionGroupId: string | null;
  activePreviewMaterialId: string | null;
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
    activePickerReturnPage: "list",
    activeMaterialManagerActionGroupId: null,
    activeMaterialManagerReturnPage: "list",
    activeActionGroupFilter: "all",
    activeActionGroupPage: 1,
    pickerSearchQuery: "",
    pickerCurrentItemId: null,
    customActionGroupDraft: null,
    openActionGroupMenuId: null,
    openMaterialMenuId: null,
    activePreviewActionGroupId: null,
    activePreviewMaterialId: null,
  };
}

export function resetActionEditorPickerState(
  state: ActionEditorPanelState,
): void {
  state.activePickerActionGroupId = null;
  state.activeMaterialManagerActionGroupId = null;
  state.pickerSearchQuery = "";
  state.pickerCurrentItemId = null;
  state.openMaterialMenuId = null;
}

function areSuiteAssetRefsEqual(
  left: SuiteAssetRef | null | undefined,
  right: SuiteAssetRef | null | undefined,
): boolean {
  return Boolean(
    left &&
      right &&
      left.type === right.type &&
      left.assetId === right.assetId,
  );
}

function formatSuiteAssetRefKey(assetRef: SuiteAssetRef): string {
  return `${assetRef.type}:${assetRef.assetId}`;
}

function parseSuiteAssetRefKey(key: string | undefined): SuiteAssetRef | null {
  if (!key) {
    return null;
  }

  const separatorIndex = key.indexOf(":");
  if (separatorIndex <= 0) {
    return null;
  }

  const type = key.slice(0, separatorIndex);
  const assetId = key.slice(separatorIndex + 1);

  if ((type !== "system" && type !== "user") || assetId.trim().length === 0) {
    return null;
  }

  return { type, assetId };
}

function cloneActionGroupMaterialPool(
  pool: PetActionGroupMaterialPool,
): PetActionGroupMaterialPool {
  return {
    actionGroupId: pool.actionGroupId,
    coverAssetRef: pool.coverAssetRef ? { ...pool.coverAssetRef } : null,
    materialRefs: pool.materialRefs.map((materialRef) => ({
      assetRef: { ...materialRef.assetRef },
      enabled: materialRef.enabled,
      ...(materialRef.label ? { label: materialRef.label } : {}),
    })),
  };
}

function resolveActionGroupMaterialPoolCoverAssetRef(
  pool: PetActionGroupMaterialPool,
): SuiteAssetRef | null {
  const enabledMaterialRef = pool.materialRefs.find(
    (materialRef) => materialRef.enabled,
  );
  const fallbackMaterialRef = pool.materialRefs[0];
  const coverAssetRef =
    enabledMaterialRef?.assetRef ?? fallbackMaterialRef?.assetRef ?? null;

  return coverAssetRef ? { ...coverAssetRef } : null;
}

function createInitialActionGroupMaterialPool(
  actionGroupId: string,
  actionGroup:
    | ReturnType<typeof createDesktopPetActionEditorModel>["actionGroups"][number]
    | undefined,
): PetActionGroupMaterialPool {
  const legacyMaterial = actionGroup?.materialPool.usesLegacySingleMaterial
    ? actionGroup.materialPool.coverMaterial
    : null;

  if (!legacyMaterial?.assetRef) {
    return {
      actionGroupId,
      coverAssetRef: null,
      materialRefs: [],
    };
  }

  return {
    actionGroupId,
    coverAssetRef: { ...legacyMaterial.assetRef },
    materialRefs: [
      {
        assetRef: { ...legacyMaterial.assetRef },
        enabled: legacyMaterial.enabled,
        ...(legacyMaterial.label ? { label: legacyMaterial.label } : {}),
      },
    ],
  };
}

function updateActiveSuiteActionGroupMaterialPools({
  preferences,
  actionGroupMaterialPools,
}: {
  preferences: PetPreferences;
  actionGroupMaterialPools: PetActionGroupMaterialPool[];
}): PetPreferences {
  return {
    ...preferences,
    actionGroupMaterialPools,
    suiteLibrary: {
      ...preferences.suiteLibrary,
      suites: preferences.suiteLibrary.suites.map((suite) =>
        suite.id === preferences.suiteLibrary.activeSuiteId
          ? {
              ...suite,
              actionGroupMaterialPools,
            }
          : suite,
      ),
    },
  };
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
  navigateToActionEditor?: () => void;
  appearance: PetAppearanceConfig;
  getAppearanceConfig: () => PetAppearanceConfig;
  bundledGalleryItems: readonly BundledSystemGalleryItem[];
  preferencesService: PetPreferencesService;
  applyLocalPreferenceUpdate: (update: () => PetPreferences) => PetPreferences;
  getPreferences: () => PetPreferences;
  refreshPreferences: () => PetPreferences;
  syncMarkup: () => void;
  toastController: PetConsoleToastController;
  actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
  preferencesStorage: Pick<Storage, "getItem" | "setItem">;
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
    actionGroups: preferences.actionGroups,
    actionGroupMaterialPools: preferences.actionGroupMaterialPools,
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
    stateGroupName,
    runtimeActionSummary,
    selectedAppliedActionId,
    selectedTemplatePlaybackLabel,
    previewMediaMarkup,
    materialSummary,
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
      stateGroupName,
      materialSummary,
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
  navigateToActionEditor,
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
  const openActionEditorPickerForActionGroup = (
    actionGroupId: string,
  ): void => {
    state.activePickerReturnPage =
      state.activeAssetsPage === "advanced-editor" ? "advanced-editor" : "list";
    state.activePickerActionGroupId = actionGroupId;
    state.activeMaterialManagerActionGroupId = null;
    state.openMaterialMenuId = null;
    state.pickerSearchQuery = "";
    state.pickerCurrentItemId = null;
    syncMarkup();
  };
  const closeActionEditorPicker = (): void => {
    state.activePickerActionGroupId = null;
    state.pickerSearchQuery = "";
    state.pickerCurrentItemId = null;
    state.openMaterialMenuId = null;
    syncMarkup();
  };
  const persistActionGroupMaterialPools = (
    updatePools: (
      pools: PetActionGroupMaterialPool[],
    ) => PetActionGroupMaterialPool[],
  ): void => {
    applyLocalPreferenceUpdate(() => {
      const preferences = getPreferences();
      const nextActionGroupMaterialPools = updatePools(
        (preferences.actionGroupMaterialPools ?? []).map(
          cloneActionGroupMaterialPool,
        ),
      );
      const nextPreferences = updateActiveSuiteActionGroupMaterialPools({
        preferences,
        actionGroupMaterialPools: nextActionGroupMaterialPools,
      });

      savePetPreferences(preferencesStorage, nextPreferences);
      return nextPreferences;
    });
  };
  const upsertActionGroupMaterialPool = (
    actionGroupId: string,
    updatePool: (
      pool: PetActionGroupMaterialPool,
    ) => PetActionGroupMaterialPool,
  ): void => {
    persistActionGroupMaterialPools((pools) => {
      const existingIndex = pools.findIndex(
        (pool) => pool.actionGroupId === actionGroupId,
      );
      const existingPool =
        existingIndex >= 0
          ? pools[existingIndex]
          : createInitialActionGroupMaterialPool(
              actionGroupId,
              actionEditorModel.actionGroups.find(
                (actionGroup) => actionGroup.id === actionGroupId,
              ),
            );
      const nextPool = updatePool(existingPool);

      if (existingIndex >= 0) {
        return pools.map((pool, index) =>
          index === existingIndex ? nextPool : pool,
        );
      }

      return [...pools, nextPool];
    });
  };
  const removeActionGroupMaterialPool = (actionGroupId: string): void => {
    persistActionGroupMaterialPools((pools) =>
      pools.filter((pool) => pool.actionGroupId !== actionGroupId),
    );
  };
  const addActionGroupMaterial = ({
    actionGroupId,
    item,
  }: {
    actionGroupId: string;
    item: PetGalleryItem | PetSystemGalleryItem;
  }): { added: boolean; materialKey: string | null } => {
    const assetRef = resolveActionEditorPickerItemAssetRef(item);

    if (!assetRef) {
      return { added: false, materialKey: null };
    }
    const materialKey = formatSuiteAssetRefKey(assetRef);

    const label = resolveGalleryItemLabel(item, {
      gallerySystemItemNames: getPreferences().gallerySystemItemNames,
    });

    upsertActionGroupMaterialPool(actionGroupId, (pool) => {
      if (
        pool.materialRefs.some((materialRef) =>
          areSuiteAssetRefsEqual(materialRef.assetRef, assetRef),
        )
      ) {
        return pool;
      }

      return {
        ...pool,
        coverAssetRef: pool.coverAssetRef ?? { ...assetRef },
        materialRefs: [
          ...pool.materialRefs,
          {
            assetRef: { ...assetRef },
            enabled: true,
            label,
          },
        ],
      };
    });

    return { added: true, materialKey };
  };
  const replaceActionGroupMaterial = ({
    actionGroupId,
    item,
  }: {
    actionGroupId: string;
    item: PetGalleryItem | PetSystemGalleryItem;
  }): { replaced: boolean; materialKey: string | null } => {
    const assetRef = resolveActionEditorPickerItemAssetRef(item);

    if (!assetRef) {
      return { replaced: false, materialKey: null };
    }
    const materialKey = formatSuiteAssetRefKey(assetRef);
    const label = resolveGalleryItemLabel(item, {
      gallerySystemItemNames: getPreferences().gallerySystemItemNames,
    });

    upsertActionGroupMaterialPool(actionGroupId, (pool) => ({
      ...pool,
      coverAssetRef: { ...assetRef },
      materialRefs: [
        {
          assetRef: { ...assetRef },
          enabled: true,
          label,
        },
      ],
    }));

    return { replaced: true, materialKey };
  };
  const toggleActionGroupMaterial = ({
    actionGroupId,
    assetRef,
  }: {
    actionGroupId: string;
    assetRef: SuiteAssetRef;
  }): void => {
    upsertActionGroupMaterialPool(actionGroupId, (pool) => {
      const materialRefs = pool.materialRefs.map((materialRef) =>
        areSuiteAssetRefsEqual(materialRef.assetRef, assetRef)
          ? {
              ...materialRef,
              enabled: !materialRef.enabled,
            }
          : materialRef,
      );
      const coverAssetRef = areSuiteAssetRefsEqual(pool.coverAssetRef, assetRef)
        ? resolveActionGroupMaterialPoolCoverAssetRef({
            ...pool,
            materialRefs,
          })
        : pool.coverAssetRef;

      return {
        ...pool,
        coverAssetRef: coverAssetRef ? { ...coverAssetRef } : null,
        materialRefs,
      };
    });
  };
  const setActionGroupMaterialCover = ({
    actionGroupId,
    assetRef,
  }: {
    actionGroupId: string;
    assetRef: SuiteAssetRef;
  }): void => {
    upsertActionGroupMaterialPool(actionGroupId, (pool) => ({
      ...pool,
      coverAssetRef: { ...assetRef },
    }));
  };
  const removeActionGroupMaterial = ({
    actionGroupId,
    assetRef,
  }: {
    actionGroupId: string;
    assetRef: SuiteAssetRef;
  }): void => {
    upsertActionGroupMaterialPool(actionGroupId, (pool) => {
      const materialRefs = pool.materialRefs.filter(
        (materialRef) =>
          !areSuiteAssetRefsEqual(materialRef.assetRef, assetRef),
      );
      const coverAssetRef = areSuiteAssetRefsEqual(
        pool.coverAssetRef,
        assetRef,
      )
        ? resolveActionGroupMaterialPoolCoverAssetRef({
            ...pool,
            materialRefs,
          })
        : pool.coverAssetRef;

      return {
        ...pool,
        coverAssetRef: coverAssetRef ? { ...coverAssetRef } : null,
        materialRefs,
      };
    });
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

  const mountActionGroupAdvancedControls = ({
    actionGroup,
    container,
    title,
  }: {
    actionGroup: ReturnType<typeof createDesktopPetActionEditorModel>["actionGroups"][number];
    container: ParentNode;
    title: string;
  }): void => {
    const durationInput = container.querySelector<HTMLInputElement>(
      `[data-action-editor-duration="${actionGroup.id}"]`,
    );
    const actionTemplateSelect = container.querySelector<HTMLSelectElement>(
      `[data-action-editor-action-template="${actionGroup.id}"]`,
    );

    if (!durationInput || !actionTemplateSelect) {
      return;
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
        preferencesService.setActionEditorActionGroupSetting(actionGroup.slot, {
          durationMs: clampRestDurationMs(Number(durationInput.value)),
          selectedAppliedActionId: actionTemplateSelect.value || null,
        }),
      );
    };

    let lastCommittedDurationToastMs = clampRestDurationMs(
      Number(durationInput.value),
    );
    let lastDurationWasCorrected = false;
    let pendingDurationCorrectionToast = false;

    const readDurationInputMs = (): number => {
      const rawDurationMs = Number(durationInput.value);
      const nextDurationMs = clampRestDurationMs(rawDurationMs);
      lastDurationWasCorrected =
        !Number.isFinite(rawDurationMs) ||
        rawDurationMs < MIN_REST_DURATION_MS ||
        rawDurationMs > MAX_REST_DURATION_MS ||
        Math.round(rawDurationMs) !== nextDurationMs;
      pendingDurationCorrectionToast ||= lastDurationWasCorrected;
      durationInput.value = String(nextDurationMs);
      return nextDurationMs;
    };

    const persistDurationSettings = (): void => {
      readDurationInputMs();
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

    durationInput.addEventListener("input", persistDurationSettings);
    durationInput.addEventListener("change", () => {
      const nextDurationMs = readDurationInputMs();
      const shouldReportCorrection = pendingDurationCorrectionToast;
      pendingDurationCorrectionToast = false;

      if (!shouldReportCorrection && nextDurationMs === lastCommittedDurationToastMs) {
        return;
      }

      lastCommittedDurationToastMs = nextDurationMs;
      toastController.show({
        title: shouldReportCorrection ? "停留时长已修正" : "停留时长已保存",
        message: `${title} · ${formatDuration(nextDurationMs)}`,
        tone: "success",
      });
    });

    actionTemplateSelect.addEventListener("change", () => {
      persistSelectedAction();
      toastController.show({
        title: "动作模板已保存",
        message:
          actionTemplateSelect.selectedOptions[0]?.textContent?.trim() ??
          title,
        tone: "success",
      });
    });
  };

  const preferences = getPreferences();
  const actionEditorModel = createDesktopPetActionEditorModel({
    appearanceSources: preferences.appearanceSources,
    actionGroupSettings: preferences.actionEditorActionGroupSettings,
    actionGroups: preferences.actionGroups,
    createdActionGroups: preferences.createdActionGroups,
    actionGroupMaterialPools: preferences.actionGroupMaterialPools,
    removedActionEditorActionGroupIds:
      preferences.removedActionEditorActionGroupIds ?? [],
  });
  const syncMarkupPreservingConsoleScroll = (): void => {
    const scrollHost = root.querySelector<HTMLElement>(
      "[data-console-main-scroll]",
    );
    const scrollTop = scrollHost?.scrollTop ?? null;

    syncMarkup();

    if (scrollTop === null) {
      return;
    }

    const nextScrollHost = root.querySelector<HTMLElement>(
      "[data-console-main-scroll]",
    );
    if (nextScrollHost) {
      nextScrollHost.scrollTop = scrollTop;
    }
  };
  mountActionEditorCreateGroupPanelInteractions({
    root,
    state,
    navigateToActionEditor,
    actionGroups: actionEditorModel.actionGroups,
    actionGroupSettings: preferences.actionEditorActionGroupSettings,
    createPickerCatalog,
    refreshPickerCatalog,
    applyLocalPreferenceUpdate,
    getPreferences,
    syncMarkup,
    toastController,
    preferencesStorage,
  });

  if (state.activeAssetsPage === "list" || state.activeAssetsPage === "advanced-editor") {
    const actionCards = Array.from(
      root.querySelectorAll<HTMLElement>("[data-action-editor-action-card]"),
    );
    const filterSelect = root.querySelector<HTMLSelectElement>(
      "[data-action-editor-state-filter]",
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
    const triggerRuleSourceSelects = Array.from(
      root.querySelectorAll<HTMLSelectElement>(
        "[data-action-editor-trigger-source]",
      ),
    );
    const triggerRuleTargetSelects = Array.from(
      root.querySelectorAll<HTMLSelectElement>(
        "[data-action-editor-trigger-target]",
      ),
    );
    const currentActionSelect = root.querySelector<HTMLSelectElement>(
      "[data-action-editor-current-action]",
    );
    mountActionEditorActionGroupListInteractions({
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
        if (menuId !== null) {
          state.openMaterialMenuId = null;
        }
      },
      onCurrentActionChange: (actionGroupId) => {
        state.activePreviewActionGroupId = actionGroupId;
        state.activePreviewMaterialId = null;
        syncMarkupPreservingConsoleScroll();
      },
      onDeleteActionGroup: (actionGroupId) => {
        applyLocalPreferenceUpdate(() =>
          preferencesService.deleteActionEditorActionGroup(actionGroupId),
        );
        state.openActionGroupMenuId = null;
        syncMarkup();
      },
    });
    actionEditorOncePreviewLifecycle.clear();
    actionEditorOncePreviewLifecycle.arm();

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
        `[data-action-editor-choose-library="${actionGroupId}"], [data-action-editor-switch-material="${actionGroupId}"]`,
      );
      const resetAction = actionCard.querySelector<HTMLButtonElement>(
        `[data-action-editor-reset-action-group-image="${actionGroupId}"]`,
      );

      if (
        (state.activeAssetsPage === "list" && !chooseLibraryAction) ||
        !resetAction
      ) {
        throw new Error(
          `Console actionEditor controls for ${slot} failed to mount`,
        );
      }

      const actionGroupTitle = actionGroup.definition.name;

      actionCard.addEventListener("click", (event) => {
        const target = event.target;

        if (!(target instanceof Element)) {
          return;
        }

        if (
          target.closest("button, a, input, select, textarea, [role='menu']")
        ) {
          return;
        }

        state.activePreviewActionGroupId = actionGroup.id;
        state.activePreviewMaterialId = null;
        syncMarkupPreservingConsoleScroll();
      });

      chooseLibraryAction?.addEventListener("click", () => {
        state.activePreviewActionGroupId = actionGroup.id;
        openActionEditorPickerForActionGroup(actionGroup.id);
      });

      resetAction.addEventListener("click", () => {
        removeActionGroupMaterialPool(actionGroup.id);
        if (state.activePreviewActionGroupId === actionGroup.id) {
          state.activePreviewMaterialId = null;
        }
        state.openMaterialMenuId = null;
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
          title: "已恢复当前动作组图片",
          message: actionGroupTitle,
          tone: "success",
        });
      });

      if (state.activeAssetsPage === "advanced-editor") {
        mountActionGroupAdvancedControls({
          actionGroup,
          container: actionCard,
          title: actionGroupTitle,
        });
      }
    });

    root
      .querySelectorAll<HTMLButtonElement>("[data-action-editor-preview-material]")
      .forEach((action) => {
        action.addEventListener("click", () => {
          const actionGroupId = action.dataset.actionEditorPreviewMaterial;
          const materialId = action.dataset.actionEditorPreviewMaterialId;

          if (!actionGroupId || !materialId) {
            return;
          }

          state.activePreviewActionGroupId = actionGroupId;
          state.activePreviewMaterialId = materialId;
          state.openMaterialMenuId = null;
          syncMarkupPreservingConsoleScroll();
        });
      });

    root
      .querySelectorAll<HTMLButtonElement>("[data-action-editor-material-menu-trigger]")
      .forEach((action) => {
        action.addEventListener("click", () => {
          const menuId = action.dataset.actionEditorMaterialMenuTrigger;

          if (!menuId) {
            return;
          }

          state.openActionGroupMenuId = null;
          state.openMaterialMenuId =
            state.openMaterialMenuId === menuId ? null : menuId;
          syncMarkupPreservingConsoleScroll();
        });
      });

    const closeOpenMaterialMenu = (): void => {
      if (state.openMaterialMenuId === null) {
        return;
      }

      state.openMaterialMenuId = null;
      syncMarkupPreservingConsoleScroll();
    };

    root.addEventListener(
      "click",
      (event) => {
        const target = event.target;

        if (!(target instanceof Element)) {
          return;
        }

        if (
          target.closest("[data-action-editor-material-menu]") ||
          target.closest("[data-action-editor-material-menu-trigger]")
        ) {
          return;
        }

        closeOpenMaterialMenu();
      },
      { signal },
    );

    root.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") {
          return;
        }

        closeOpenMaterialMenu();
      },
      { signal },
    );

    root
      .querySelectorAll<HTMLButtonElement>("[data-action-editor-material-toggle]")
      .forEach((action) => {
        action.addEventListener("click", () => {
          const actionGroupId = action.dataset.actionEditorMaterialToggle;
          const assetRef = parseSuiteAssetRefKey(
            action.dataset.actionEditorMaterialRef,
          );

          if (!actionGroupId || !assetRef) {
            return;
          }

          toggleActionGroupMaterial({ actionGroupId, assetRef });
          state.openMaterialMenuId = null;
          syncMarkupPreservingConsoleScroll();
          toastController.show({
            title: "素材状态已更新",
            message: formatSuiteAssetRefKey(assetRef),
            tone: "success",
          });
        });
      });

    root
      .querySelectorAll<HTMLButtonElement>("[data-action-editor-material-cover]")
      .forEach((action) => {
        action.addEventListener("click", () => {
          const actionGroupId = action.dataset.actionEditorMaterialCover;
          const assetRef = parseSuiteAssetRefKey(
            action.dataset.actionEditorMaterialRef,
          );

          if (!actionGroupId || !assetRef) {
            return;
          }

          setActionGroupMaterialCover({ actionGroupId, assetRef });
          state.openMaterialMenuId = null;
          syncMarkupPreservingConsoleScroll();
          toastController.show({
            title: "封面素材已更新",
            message: formatSuiteAssetRefKey(assetRef),
            tone: "success",
          });
        });
      });

    root
      .querySelectorAll<HTMLButtonElement>("[data-action-editor-material-remove]")
      .forEach((action) => {
        action.addEventListener("click", () => {
          const actionGroupId = action.dataset.actionEditorMaterialRemove;
          const assetRef = parseSuiteAssetRefKey(
            action.dataset.actionEditorMaterialRef,
          );

          if (!actionGroupId || !assetRef) {
            return;
          }

          removeActionGroupMaterial({ actionGroupId, assetRef });
          state.openMaterialMenuId = null;
          if (state.activePreviewActionGroupId === actionGroupId) {
            state.activePreviewMaterialId = null;
          }
          syncMarkupPreservingConsoleScroll();
          toastController.show({
            title: "素材已移除",
            message: formatSuiteAssetRefKey(assetRef),
            tone: "success",
          });
        });
      });

    root
      .querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-material-preview] [data-action-editor-choose-library]",
      )
      .forEach((action) => {
        action.addEventListener("click", () => {
          const actionGroupId = action.dataset.actionEditorChooseLibrary;

          if (!actionGroupId) {
            return;
          }

          state.activePreviewActionGroupId = actionGroupId;
          openActionEditorPickerForActionGroup(actionGroupId);
        });
      });

    const resolveDefaultTriggerToken = (
      source: string,
      actionGroupId: string,
    ): PetTriggerToken | null => {
      if (source === "scheduler") {
        return "scheduler.free-activity";
      }

      if (source === "user") {
        return "pet-click.head";
      }

      if (source === "ai") {
        if (actionGroupId === "expression") {
          return "ai.action.expression";
        }

        if (actionGroupId === "expression-singing") {
          return "ai.action.expression-singing";
        }

        if (actionGroupId === "expression-crying") {
          return "ai.action.expression-crying";
        }

        if (actionGroupId === "expression-angry") {
          return "ai.action.expression-angry";
        }

        if (actionGroupId === "expression-happy") {
          return "ai.action.expression-happy";
        }

        if (actionGroupId === "expression-sleepy") {
          return "ai.action.expression-sleepy";
        }

        if (actionGroupId === "expression-smug") {
          return "ai.action.expression-smug";
        }

        if (actionGroupId === "expression-confused") {
          return "ai.action.expression-confused";
        }

        if (actionGroupId === "feedback-shy") {
          return "ai.expression.shy";
        }

        if (actionGroupId === "feedback-thinking") {
          return "ai.presence.thinking";
        }

        return "ai.expression.happy";
      }

      return null;
    };

    const persistTriggerRule = ({
      actionGroupId,
      previousToken,
      nextToken,
      nextActionGroupId,
    }: {
      actionGroupId: string;
      previousToken: PetTriggerToken | null;
      nextToken: PetTriggerToken | null;
      nextActionGroupId: string | null;
    }): void => {
      applyLocalPreferenceUpdate(() => {
        const preferences = getPreferences();
        const nextTriggerBindings = {
          ...preferences.triggerBindings,
        };

        for (const token of Object.keys(
          nextTriggerBindings,
        ) as PetTriggerToken[]) {
          const binding = nextTriggerBindings[token];
          if (
            binding === actionGroupId ||
            (previousToken && token === previousToken)
          ) {
            nextTriggerBindings[token] = null;
          }
        }

        if (nextToken) {
          nextTriggerBindings[nextToken] = nextActionGroupId;
        }

        const nextPreferences = {
          ...preferences,
          triggerBindings: nextTriggerBindings,
        };

        savePetPreferences(preferencesStorage, nextPreferences);
        return nextPreferences;
      });
      syncMarkup();
      const actionGroupTitle =
        actionEditorModel.actionGroups.find(
          (candidate) => candidate.id === actionGroupId,
        )?.definition.name ?? actionGroupId;
      toastController.show({
        title: "触发映射已保存",
        message: nextActionGroupId ? actionGroupTitle : "无响应",
        tone: "success",
      });
    };

    triggerRuleSourceSelects.forEach((select) => {
      select.addEventListener("change", () => {
        const actionGroupId = select.dataset.actionEditorTriggerSource;
        const rule = select.closest<HTMLElement>(
          "[data-action-editor-trigger-rule]",
        );

        if (!actionGroupId || !rule) {
          return;
        }

        const previousToken = (rule.dataset.actionEditorTriggerCurrentToken ||
          null) as PetTriggerToken | null;
        const nextToken = resolveDefaultTriggerToken(
          select.value,
          actionGroupId,
        );
        const nextActionGroupId =
          nextToken === null
            ? null
            : nextToken === "scheduler.free-activity"
              ? SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
              : actionGroupId;

        persistTriggerRule({
          actionGroupId,
          previousToken,
          nextToken,
          nextActionGroupId,
        });
      });
    });

    triggerRuleTargetSelects.forEach((select) => {
      select.addEventListener("change", () => {
        const actionGroupId = select.dataset.actionEditorTriggerTarget;
        const rule = select.closest<HTMLElement>(
          "[data-action-editor-trigger-rule]",
        );
        const nextToken = select.value as PetTriggerToken;

        if (!actionGroupId || !rule) {
          return;
        }

        const previousToken = (rule.dataset.actionEditorTriggerCurrentToken ||
          null) as PetTriggerToken | null;

        persistTriggerRule({
          actionGroupId,
          previousToken,
          nextToken,
          nextActionGroupId: actionGroupId,
        });
      });
    });
  } else if (
    state.activeAssetsPage === "material-manager" &&
    state.activeMaterialManagerActionGroupId
  ) {
    const actionGroup = actionEditorModel.actionGroups.find(
      (candidate) => candidate.id === state.activeMaterialManagerActionGroupId,
    );

    if (!actionGroup) {
      state.activeAssetsPage = state.activeMaterialManagerReturnPage;
      resetActionEditorPickerState(state);
      syncMarkup();
      return;
    }

    const backAction = root.querySelector<HTMLElement>(
      "[data-action-editor-material-back]",
    );
    const addActions = Array.from(
      root.querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-material-add]",
      ),
    );
    const toggleActions = Array.from(
      root.querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-material-toggle]",
      ),
    );
    const coverActions = Array.from(
      root.querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-material-cover]",
      ),
    );
    const removeActions = Array.from(
      root.querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-material-remove]",
      ),
    );

    if (!backAction) {
      throw new Error(
        `Console actionEditor material manager for ${actionGroup.id} failed to mount`,
      );
    }

    if (
      root.querySelector(
        `[data-action-editor-detail-inspector="${actionGroup.id}"]`,
      )
    ) {
      mountActionGroupAdvancedControls({
        actionGroup,
        container: root,
        title: actionGroup.definition.name,
      });
    }

    backAction.addEventListener("click", () => {
      state.activeAssetsPage = state.activeMaterialManagerReturnPage;
      resetActionEditorPickerState(state);
      syncMarkup();
    });

    addActions.forEach((action) => {
      action.addEventListener("click", () => {
        const actionGroupId = action.dataset.actionEditorMaterialAdd;
        const itemId = action.dataset.actionEditorMaterialCatalogItem;
        const pickerCatalog = refreshPickerCatalog();
        const resolvedItem = findActionEditorPickerItemById(
          pickerCatalog.allItems,
          itemId ?? null,
        );

        if (!actionGroupId || !resolvedItem) {
          toastController.show({
            title: "加入失败",
            message: "所选素材已无法解析，请重新选择。",
          });
          return;
        }

        const result = addActionGroupMaterial({
          actionGroupId,
          item: resolvedItem,
        });

        if (!result.added) {
          toastController.show({
            title: "加入失败",
            message: "该素材没有可保存的套组引用。",
          });
          return;
        }

        state.activePreviewActionGroupId = actionGroupId;
        state.activePreviewMaterialId = null;

        syncMarkup();
        toastController.show({
          title: "素材已加入",
          message: resolveGalleryItemLabel(resolvedItem, {
            gallerySystemItemNames: getPreferences().gallerySystemItemNames,
          }),
          tone: "success",
        });
      });
    });

    toggleActions.forEach((action) => {
      action.addEventListener("click", () => {
        const actionGroupId = action.dataset.actionEditorMaterialToggle;
        const assetRef = parseSuiteAssetRefKey(
          action.dataset.actionEditorMaterialRef,
        );

        if (!actionGroupId || !assetRef) {
          return;
        }

        toggleActionGroupMaterial({ actionGroupId, assetRef });
        syncMarkup();
        toastController.show({
          title: "素材状态已更新",
          message: formatSuiteAssetRefKey(assetRef),
          tone: "success",
        });
      });
    });

    coverActions.forEach((action) => {
      action.addEventListener("click", () => {
        const actionGroupId = action.dataset.actionEditorMaterialCover;
        const assetRef = parseSuiteAssetRefKey(
          action.dataset.actionEditorMaterialRef,
        );

        if (!actionGroupId || !assetRef) {
          return;
        }

        setActionGroupMaterialCover({ actionGroupId, assetRef });
        syncMarkup();
        toastController.show({
          title: "封面素材已更新",
          message: formatSuiteAssetRefKey(assetRef),
          tone: "success",
        });
      });
    });

    removeActions.forEach((action) => {
      action.addEventListener("click", () => {
        const actionGroupId = action.dataset.actionEditorMaterialRemove;
        const assetRef = parseSuiteAssetRefKey(
          action.dataset.actionEditorMaterialRef,
        );

        if (!actionGroupId || !assetRef) {
          return;
        }

        removeActionGroupMaterial({ actionGroupId, assetRef });
        syncMarkup();
        toastController.show({
          title: "素材已移除",
          message: formatSuiteAssetRefKey(assetRef),
          tone: "success",
        });
      });
    });
  }

  if (state.activePickerActionGroupId) {
    const actionGroup = actionEditorModel.actionGroups.find(
      (candidate) => candidate.id === state.activePickerActionGroupId,
    );

    if (!actionGroup) {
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
    const closeActions = Array.from(
      root.querySelectorAll<HTMLElement>(
        "[data-action-editor-picker-close], [data-action-editor-picker-back]",
      ),
    );
    const pickerSearchInput = root.querySelector<HTMLInputElement>(
      "[data-action-editor-picker-search]",
    );
    const pickerRoot = root.querySelector<HTMLElement>(
      "[data-action-editor-picker]",
    );

    if (!pickerSearchInput || !pickerRoot || closeActions.length === 0) {
      throw new Error(
        `Console actionEditor picker for ${slot} failed to mount`,
      );
    }

    closeActions.forEach((action) => {
      action.addEventListener("click", closeActionEditorPicker);
    });

    root.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          closeActionEditorPicker();
        }
      },
      { signal },
    );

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

        const result =
          state.activePickerReturnPage === "advanced-editor"
            ? replaceActionGroupMaterial({
                actionGroupId: actionGroup.id,
                item: resolvedItem,
              })
            : addActionGroupMaterial({
                actionGroupId: actionGroup.id,
                item: resolvedItem,
              });

        if (
          ("added" in result && !result.added) ||
          ("replaced" in result && !result.replaced)
        ) {
          toastController.show({
            title:
              state.activePickerReturnPage === "advanced-editor"
                ? "切换失败"
                : "加入失败",
            message: "该素材没有可保存的套组引用。",
          });
          return;
        }
        state.activePreviewActionGroupId = actionGroup.id;
        state.activePreviewMaterialId = null;
        resetActionEditorPickerState(state);
        syncMarkup();
        toastController.show({
          title:
            state.activePickerReturnPage === "advanced-editor"
              ? "素材已切换"
              : "素材已加入",
          message: resolvedItemTitle,
          tone: "success",
        });
      },
    });
  }
}
