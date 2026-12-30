import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import {
  createDesktopPetActionEditorModel,
  type PetActionEditorActionGroup,
} from "../suite/pet-action-editor-model";
import {
  type PetAppearanceConfig,
  resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { mountMaterialClipManager } from "./action-editor-clip-manager";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
  type PetActionGroupMaterialPool,
  type PetGalleryItem,
  type PetPreferences,
  type PetTriggerToken,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
} from "../state/pet-preferences";
import { PetPreferencesMutationConflictError, type PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import { updateSuiteById } from "../state/pet-preferences-service-state";
import { DEFAULT_PET_TRIGGER_BINDINGS } from "../state/pet-trigger-bindings";
import {
  resolveGalleryItemLabel,
  type PetSystemGalleryItem,
} from "./panels";
import {
  findActionEditorPickerItemById,
  mountActionEditorActionGroupListInteractions,
  mountActionEditorPickerInteractions,
  resolveActionEditorPickerItemAssetRef,
  resolveActionEditorPickerViewModel,
  type ActionEditorOncePreviewLifecycleController,
} from "./action-editor";
import { mountActionEditorCreateGroupPanelInteractions } from "./action-editor-create-group-panel";
import {
  type ActionEditorPanelState,
  type ActionEditorBlueprintSelection,
  createDefaultActionEditorPanelState,
  resetActionEditorPickerState,
  type PetActionEditorAssetsPage,
} from "./action-editor-assets-state";
import {
  type ActionEditorPickerCatalog,
  createActionEditorGalleryCatalog,
  createActionEditorPickerCatalog,
} from "./action-editor-gallery-catalog-adapter";
import {
  areSuiteAssetRefsEqual,
  cloneActionGroupMaterialPool,
  createInitialActionGroupMaterialPool,
  formatSuiteAssetRefKey,
  parseSuiteAssetRefKey,
  editActionGroupMaterial,
  resolveTextMaterialId,
  type MaterialTarget,
  updateSuiteActionGroupMaterialPools,
  withActionGroupMaterialPoolResolvedSource,
  type ActionGroupInitialSlotMaterial,
  type MaterialPortrait,
} from "./action-editor-material-pool-actions";
import { showMaterialChangeDialog } from "./action-editor-material-pool";
import { clipTextReferences } from "./action-editor-clip-draft";
import {
  createPersistCreatedActionGroup,
  mountActionGroupAdvancedControls,
} from "./action-editor-card-settings-actions";
import {
  createSelectMenuController,
  type SelectMenuController,
} from "./select-menu";
import { fitActionEditorSelectMenu } from "./action-editor-select-field";

export {
  createDefaultActionEditorPanelState,
  resetActionEditorPickerState,
  createActionEditorGalleryCatalog,
  createActionEditorPickerCatalog,
};
export type {
  ActionEditorPanelState,
  ActionEditorPickerCatalog,
  PetActionEditorAssetsPage,
};

export interface MountActionEditorPanelInteractionsOptions {
  root: HTMLElement;
  signal: AbortSignal;
  state: ActionEditorPanelState;
  navigateToActionEditor?: () => void;
  navigateToBlueprint?: (selection?: ActionEditorBlueprintSelection) => void;
  appearance: PetAppearanceConfig;
  getAppearanceConfig: () => PetAppearanceConfig;
  getPerformanceProfile?: () => PetPerformanceProfile;
  installedAssetRegistry?: InstalledAssetRegistry;
  installedAssetStoreIndex?: InstalledAssetStoreIndex;
  appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
  bundledGalleryItems: readonly BundledSystemGalleryItem[];
  preferencesService: PetPreferencesOperations;
  applyLocalPreferenceUpdate: (
    update: () => Promise<PetPreferencesSubmitOutcome>,
  ) => Promise<PetPreferencesSubmitOutcome>;
  getPreferences: () => PetPreferences;
  refreshPreferences: () => Promise<PetPreferences>;
  syncMarkup: () => void;
  toastController: PetConsoleToastController;
  actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
  preferencesStorage: Pick<Storage, "getItem" | "setItem">;
}

export function mountActionEditorPanelInteractions({
  root,
  signal,
  state,
  navigateToActionEditor,
  navigateToBlueprint,
  appearance,
  getAppearanceConfig,
  getPerformanceProfile,
  installedAssetRegistry,
  installedAssetStoreIndex,
  appDataAssetStoreDriver,
  bundledGalleryItems,
  preferencesService,
  applyLocalPreferenceUpdate,
  getPreferences,
  refreshPreferences,
  syncMarkup,
  toastController,
  actionEditorOncePreviewLifecycle,
}: MountActionEditorPanelInteractionsOptions): void {
  const createPickerCatalog = (
    preferencesSnapshot: PetPreferences = getPreferences(),
  ): ActionEditorPickerCatalog =>
    createActionEditorPickerCatalog({
      appearance,
      bundledGalleryItems,
      preferencesSnapshot,
    });
  const refreshPickerCatalog = async (): Promise<ActionEditorPickerCatalog> =>
    createPickerCatalog(await refreshPreferences());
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
  const openActionEditorMaterialManagerForActionGroup = (
    actionGroupId: string,
  ): void => {
    resetActionEditorPickerState(state);
    state.activeMaterialManagerReturnPage =
      state.activeAssetsPage === "advanced-editor" ? "advanced-editor" : "list";
    state.activeAssetsPage = "material-manager";
    state.activeMaterialManagerActionGroupId = actionGroupId;
    state.activePickerActionGroupId = null;
    state.openActionGroupMenuId = null;
    state.openMaterialMenuId = null;
    syncMarkup();
  };
  const persistActionGroupMaterialPools = (
    updatePools: (
      pools: PetActionGroupMaterialPool[],
    ) => PetActionGroupMaterialPool[],
    targetSuiteId = getPreferences().suiteLibrary.activeSuiteId,
  ): Promise<PetPreferencesSubmitOutcome> => {
    return applyLocalPreferenceUpdate(() =>
      preferencesService.submitPlan({
        kind: "suite-field",
        targetSuiteId,
        fingerprintSource: { operation: "set-action-group-material-pools" },
        recompute(current) {
          const suite = current.suiteLibrary.suites.find(
            (candidate) => candidate.id === targetSuiteId,
          );
          if (!suite) {
            throw new PetPreferencesMutationConflictError("target-suite-missing");
          }
          const nextActionGroupMaterialPools = updatePools(
            (suite.actionGroupMaterialPools ?? []).map(
              cloneActionGroupMaterialPool,
            ),
          );
          return updateSuiteActionGroupMaterialPools({
            preferences: current,
            suiteId: targetSuiteId,
            actionGroupMaterialPools: nextActionGroupMaterialPools,
          });
        },
      }),
    );
  };
  // Imported suites carry their per-slot visual as a slot appearanceRef with
  // a resolved src; use it to seed a new pool so the suite's original visual
  // survives the first material add.
  const resolveInitialSlotMaterial = (
    actionGroup: PetActionEditorActionGroup | undefined,
  ): ActionGroupInitialSlotMaterial | null => {
    if (!actionGroup) {
      return null;
    }
    const preferences = getPreferences();
    const slotAssetRef = preferences.appearanceRefs?.[actionGroup.slot];
    const slotSrc = preferences.appearanceSources?.[actionGroup.slot];

    if (!slotAssetRef || !slotSrc) {
      return null;
    }

    return {
      assetRef: slotAssetRef,
      src: slotSrc,
      label: actionGroup.definition.name,
    };
  };
  const upsertActionGroupMaterialPool = (
    actionGroupId: string,
    updatePool: (
      pool: PetActionGroupMaterialPool,
    ) => PetActionGroupMaterialPool,
    targetSuiteId?: string,
  ): Promise<PetPreferencesSubmitOutcome> => {
    return persistActionGroupMaterialPools((pools) => {
      const existingIndex = pools.findIndex(
        (pool) => pool.actionGroupId === actionGroupId,
      );
      const actionGroup = actionEditorModel.actionGroups.find(
        (entry) => entry.id === actionGroupId,
      );
      const existingPool =
        existingIndex >= 0
          ? pools[existingIndex]
          : createInitialActionGroupMaterialPool(
              actionGroupId,
              actionGroup,
              resolveInitialSlotMaterial(actionGroup),
            );
      const nextPool = updatePool(existingPool);

      if (existingIndex >= 0) {
        return pools.map((pool, index) =>
          index === existingIndex ? nextPool : pool,
        );
      }

      return [...pools, nextPool];
    }, targetSuiteId);
  };
  const addActionGroupMaterial = ({
    actionGroupId,
    item,
  }: {
    actionGroupId: string;
    item: PetGalleryItem | PetSystemGalleryItem;
  }): Promise<{
    added: boolean;
    materialKey: string | null;
    outcome: PetPreferencesSubmitOutcome | null;
  }> => {
    const assetRef = resolveActionEditorPickerItemAssetRef(item);

    if (!assetRef) {
      return Promise.resolve({ added: false, materialKey: null, outcome: null });
    }
    const materialKey = formatSuiteAssetRefKey(assetRef);

    const label = resolveGalleryItemLabel(item, {
      gallerySystemItemNames: getPreferences().gallerySystemItemNames,
    });

    const outcome = upsertActionGroupMaterialPool(actionGroupId, (pool) => {
      if (
        pool.materialRefs.some((materialRef) =>
          areSuiteAssetRefsEqual(materialRef.assetRef, assetRef),
        )
      ) {
        return pool;
      }

      // The picker item already carries a displayable src for this ref;
      // recording it keeps the pool material resolvable in the immediate
      // re-render (the persisted pool re-resolves on the next registry pass).
      return withActionGroupMaterialPoolResolvedSource(
        {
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
        },
        assetRef,
        item.src,
      );
    });

    return outcome.then((resolvedOutcome) => ({
      added: true,
      materialKey,
      outcome: resolvedOutcome,
    }));
  };
  const editMaterial = (
    operation: "toggle" | "cover" | "remove" | MaterialPortrait,
    target: MaterialTarget,
    targetSuiteId?: string,
  ) => upsertActionGroupMaterialPool(target.actionGroupId, pool =>
    editActionGroupMaterial(pool, target, operation),
    targetSuiteId,
  );
  const confirmMaterialRemoval = async (action: HTMLButtonElement, references: string[]): Promise<boolean> => {
    if (!references.length) return true;
    return showMaterialChangeDialog({
      root, signal, opener: action,
      title: "移除素材并清理文字引用？",
      description: "移除这份素材时，会同时清理以下台词和描述。",
      references, confirmLabel: "移除并清理",
    });
  };
  const confirmMaterialReplacement = async (action: HTMLButtonElement, target: MaterialTarget, references: string[]): Promise<MaterialPortrait | null> => {
    const catalog = createPickerCatalog();
    const select = document.createElement("select");
    select.className = "pet-ui-select";
    select.style.maxWidth = "100%";
    select.setAttribute("aria-label", "选择新的代表图");
    for (const item of catalog.allItems) {
      const ref = resolveActionEditorPickerItemAssetRef(item);
      if (!ref) continue;
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = resolveGalleryItemLabel(item, { gallerySystemItemNames: getPreferences().gallerySystemItemNames });
      select.append(option);
      if (areSuiteAssetRefsEqual(ref, target.assetRef)) option.selected = true;
    }
    const accepted = await showMaterialChangeDialog({
      root, signal, opener: action,
      title: "更换代表图",
      description: references.length ? "短片和文字会保留。请核对以下台词和素材描述是否仍适合新图。" : "选择一张新图。已有短片绑定会保留。",
      references, choice: select, confirmLabel: "更换代表图",
    });
    if (!accepted || !select.value) return null;
    const item = findActionEditorPickerItemById((await refreshPickerCatalog()).allItems, select.value);
    const assetRef = item ? resolveActionEditorPickerItemAssetRef(item) : undefined;
    return !signal.aborted && item && assetRef && !areSuiteAssetRefsEqual(assetRef, target.assetRef)
      ? { assetRef, label: resolveGalleryItemLabel(item, { gallerySystemItemNames: getPreferences().gallerySystemItemNames }), src: item.src }
      : null;
  };
  const removeMaterialAndText = (targetSuiteId: string, target: MaterialTarget, expectedId: string | undefined, approved: string[]): Promise<PetPreferencesSubmitOutcome> => {
    const { actionGroupId } = target;
    return applyLocalPreferenceUpdate(() => preferencesService.submitPlan({
      kind: "suite-field", targetSuiteId,
      fingerprintSource: { operation: "remove-action-group-material", target },
      recompute(current) {
        const suite = current.suiteLibrary.suites.find(candidate => candidate.id === targetSuiteId);
        if (!suite) throw new PetPreferencesMutationConflictError("target-suite-missing");
        const materialId = resolveTextMaterialId(suite, target);
        const references = materialId ? clipTextReferences(suite, { actionGroupId, materialId }) : [];
        if (materialId !== expectedId || JSON.stringify(references) !== JSON.stringify(approved)) {
          throw new PetPreferencesMutationConflictError("revision-conflict");
        }
        const nextPools = (suite.actionGroupMaterialPools ?? []).map(cloneActionGroupMaterialPool).map(pool =>
          pool.actionGroupId === actionGroupId ? editActionGroupMaterial(pool, target, "remove") : pool);
        const next = updateSuiteActionGroupMaterialPools({ preferences: current, suiteId: targetSuiteId, actionGroupMaterialPools: nextPools });
        const groups = next.suiteLibrary.suites.find(({ id }) => id === targetSuiteId)?.actionGroupsV2;
        if (!materialId || !groups) return next;
        return updateSuiteById(next, targetSuiteId, { actionGroupsV2: { ...groups, groups: groups.groups.map(group =>
          group.id === actionGroupId ? {
            ...group,
            lines: group.lines?.filter(entry => entry.materialId !== materialId),
            descriptions: group.descriptions?.filter(entry => entry.materialId !== materialId),
          } : group) } });
      },
    }));
  };
  const persistCreatedActionGroup = createPersistCreatedActionGroup({
    applyLocalPreferenceUpdate,
    getPreferences,
    preferencesService,
  });
  const actionGroupAdvancedControlsDependencies = {
    root,
    actionEditorOncePreviewLifecycle,
    getAppearanceConfig,
    getPerformanceProfile,
    getPreferences,
    applyLocalPreferenceUpdate,
    preferencesService,
    persistCreatedActionGroup,
    toastController,
  };

  const preferences = getPreferences();
  const actionEditorModel = createDesktopPetActionEditorModel({
    appearanceSources: preferences.appearanceSources,
    actionGroupSettings: preferences.actionEditorActionGroupSettings,
    actionGroups: preferences.actionGroups,
    actionTemplates: preferences.actionTemplates,
    createdActionGroups: preferences.createdActionGroups,
    actionGroupMaterialPools: preferences.actionGroupMaterialPools,
    removedActionEditorActionGroupIds:
      preferences.removedActionEditorActionGroupIds ?? [],
  });
  const restoreActionGroupMaterials = (actionGroup: PetActionEditorActionGroup): void => {
    const targetSuiteId = getPreferences().suiteLibrary.activeSuiteId;
    void applyLocalPreferenceUpdate(() =>
      preferencesService.submitPlan({
        kind: "suite-field",
        targetSuiteId,
        fingerprintSource: {
          operation: "restore-action-group-materials",
          actionGroupId: actionGroup.id,
        },
        recompute(current) {
          const suite = current.suiteLibrary.suites.find(
            (candidate) => candidate.id === targetSuiteId,
          );
          if (!suite) {
            throw new PetPreferencesMutationConflictError("target-suite-missing");
          }
          const { [actionGroup.slot]: _removedSource, ...appearanceSources } =
            suite.appearanceSources;
          return updateSuiteById(current, targetSuiteId, {
            actionGroupMaterialPools: (suite.actionGroupMaterialPools ?? []).filter(
              (pool) => pool.actionGroupId !== actionGroup.id,
            ),
            ...(actionGroup.source === "user"
              ? {
                  createdActionGroups: suite.createdActionGroups.map((created) => {
                    if (created.id !== actionGroup.id) return created;
                    const { assetRef: _removedRef, imageSrc: _removedImage, ...restored } = created;
                    return restored;
                  }),
                }
              : { appearanceSources }),
          });
        },
      }),
    )
      .then((outcome) => {
        if (outcome.status !== "committed" && outcome.status !== "unchanged") {
          toastController.show({
            title: "恢复失败",
            message: "素材未能保存，请重试。",
          });
          return;
        }
        if (state.activePreviewActionGroupId === actionGroup.id) {
          state.activePreviewMaterialId = null;
        }
        state.openMaterialMenuId = null;
        state.pickerCurrentItemId = null;
        syncMarkup();
        toastController.show({
          title: "已恢复默认素材",
          message: actionGroup.definition.name,
          tone: "success",
        });
      })
      .catch(() => {
        toastController.show({
          title: "恢复失败",
          message: "素材未能保存，请重试。",
        });
      });
  };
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
  const isMaterialPersistenceSuccessful = (
    outcome: PetPreferencesSubmitOutcome,
  ): boolean => outcome.status === "committed" || outcome.status === "unchanged";
  const showMaterialPersistenceFailure = (): void => {
    toastController.show({
      title: "保存失败",
      message: "素材未能保存，请重试。",
    });
  };
  const runMaterialMutation = (
    mutation: () => Promise<PetPreferencesSubmitOutcome>,
    onSuccess: () => void,
  ): void => {
    void mutation()
      .then((outcome) => {
        if (!isMaterialPersistenceSuccessful(outcome)) {
          showMaterialPersistenceFailure();
          return;
        }

        onSuccess();
      })
      .catch(showMaterialPersistenceFailure);
  };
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

      if (actionGroupId === "working") {
        return "ai.presence.working";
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
    const targetSuiteId = getPreferences().suiteLibrary.activeSuiteId;
    void applyLocalPreferenceUpdate(() =>
      preferencesService.submitPlan({
        kind: "suite-field",
        targetSuiteId,
        fingerprintSource: {
          operation: "set-trigger-rule",
          actionGroupId,
          previousToken,
          nextToken,
          nextActionGroupId,
        },
        recompute(current) {
          const suite = current.suiteLibrary.suites.find(
            (candidate) => candidate.id === targetSuiteId,
          );
          if (!suite) {
            throw new PetPreferencesMutationConflictError("target-suite-missing");
          }
          const nextTriggerBindings = {
            ...(suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS),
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

          return updateSuiteById(current, targetSuiteId, {
            triggerBindings: nextTriggerBindings,
          });
        },
      }),
    )
      .then((outcome) => {
        if (outcome.status !== "committed" && outcome.status !== "unchanged") {
          return;
        }

        syncMarkup();
        const actionGroupTitle =
          actionEditorModel.actionGroups.find(
            (candidate) => candidate.id === actionGroupId,
          )?.definition.name ?? actionGroupId;
        toastController.show({
          title: "触发映射已保存",
          message: nextToken === null ? "触发映射已解除" : actionGroupTitle,
          tone: "success",
        });
      });
  };

  /**
   * 高级动作编辑卡与素材池 Inspector 的详情选择器（ZP-2026-0108 Wave D）：
   * 原生 select 是隐藏代理，共享紧凑菜单承接交互；两者的展开方向与触发规则持久化
   * 共用同一套实现，避免两个 renderer 各自接线。
   */
  const ACTION_EDITOR_SELECT_MENU_SELECTORS = [
    "[data-action-editor-action-template-menu]",
    "[data-action-editor-trigger-source-menu]",
    "[data-action-editor-trigger-target-menu]",
  ] as const;

  const collectActionEditorSelectMenus = (
    container: ParentNode,
  ): HTMLElement[] =>
    ACTION_EDITOR_SELECT_MENU_SELECTORS.flatMap((selector) =>
      Array.from(container.querySelectorAll<HTMLElement>(selector)),
    );

  const mountActionEditorSelectMenus = (
    controller: SelectMenuController,
    menus: readonly HTMLElement[],
  ): void => {
    menus.forEach((menu) => {
      controller.mountSelectMenu({
        menu,
        select:
          menu
            .closest(".pet-action-editor-select-field")
            ?.querySelector<HTMLSelectElement>("select") ?? null,
        onBeforeOpen: () => fitActionEditorSelectMenu(menu),
      });
    });
  };

  /** 触发方式（来源 / 目标）的实际字段仍是原生代理 select，change 链路保持不变。 */
  const mountActionEditorTriggerRuleInteractions = (
    container: ParentNode,
  ): void => {
    container
      .querySelectorAll<HTMLSelectElement>("[data-action-editor-trigger-source]")
      .forEach((select) => {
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

    container
      .querySelectorAll<HTMLSelectElement>("[data-action-editor-trigger-target]")
      .forEach((select) => {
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
  };

  mountActionEditorCreateGroupPanelInteractions({
    root,
    signal,
    appearance: getAppearanceConfig(),
    getPerformanceProfile,
    state,
    navigateToActionEditor,
    navigateToBlueprint,
    actionGroups: actionEditorModel.actionGroups,
    actionGroupSettings: preferences.actionEditorActionGroupSettings,
    createPickerCatalog,
    refreshPickerCatalog,
    applyLocalPreferenceUpdate,
    getPreferences,
    preferencesService,
    syncMarkup,
    toastController,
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
    const detailSelectMenus = collectActionEditorSelectMenus(root);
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
        state.openActionGroupMenuId = null;
        // 提交确认后再刷新：异步提交窗口内 getPreferences() 仍是旧快照。
        void applyLocalPreferenceUpdate(() =>
          preferencesService.deleteActionEditorActionGroup(actionGroupId),
        ).then((outcome) => {
          if (outcome.status === "committed" || outcome.status === "unchanged") {
            syncMarkup();
          }
        });
      },
    });
    actionEditorOncePreviewLifecycle.clear();
    actionEditorOncePreviewLifecycle.arm();

    if (detailSelectMenus.length > 0) {
      mountActionEditorSelectMenus(
        createSelectMenuController({
          menus: detailSelectMenus,
          signal,
          dismissOnOutsidePointerDown: true,
          dismissOnScroll: true,
        }),
        detailSelectMenus,
      );
    }
    mountActionEditorTriggerRuleInteractions(root);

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
      const resetAction = actionCard.querySelector<HTMLButtonElement>(
        `[data-action-editor-reset-action-group-image="${actionGroupId}"]`,
      );
      const manageMaterialsAction = actionCard.querySelector<HTMLButtonElement>(
        `[data-action-editor-manage-materials="${actionGroupId}"]`,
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

      manageMaterialsAction?.addEventListener("click", () => {
        state.activePreviewActionGroupId = actionGroup.id;
        openActionEditorMaterialManagerForActionGroup(actionGroup.id);
      });

      resetAction.addEventListener("click", () => {
        restoreActionGroupMaterials(actionGroup);
      });

      if (state.activeAssetsPage === "advanced-editor") {
        mountActionGroupAdvancedControls({
          ...actionGroupAdvancedControlsDependencies,
          actionGroup,
          container: actionCard,
          title: actionGroupTitle,
        });
      }
    });

    if (state.activeAssetsPage === "advanced-editor" && state.activeTriggerToken) {
      const triggerCard = actionCards.find(
        (actionCard) =>
          actionCard.dataset.actionEditorFocusTrigger === state.activeTriggerToken,
      );
      if (triggerCard) {
        const triggerRules = Array.from(
          triggerCard.querySelectorAll<HTMLElement>(
            "[data-action-editor-trigger-rule]",
          ),
        );
        const triggerRule = triggerRules.find(
          (rule) =>
            rule.dataset.actionEditorTriggerCurrentToken ===
            state.activeTriggerToken,
        ) ?? triggerRules[0];
        const triggerControl =
          triggerRule?.querySelector<HTMLSelectElement>(
            "[data-action-editor-trigger-target]",
          ) ??
          triggerRule?.querySelector<HTMLSelectElement>(
            "[data-action-editor-trigger-source]",
          ) ??
          Array.from(
            triggerCard.querySelectorAll<HTMLSelectElement>(
              "[data-action-editor-trigger-target]",
            ),
          ).find((control) => control.value === state.activeTriggerToken);
        if (triggerControl) {
          triggerControl.setAttribute("data-action-editor-trigger-focused", "true");
          // 可见控件是共享菜单 trigger，焦点回到它而不是隐藏的原生代理。
          const visibleTrigger =
            triggerControl
              .closest(".pet-action-editor-select-field")
              ?.querySelector<HTMLButtonElement>("[data-select-menu-trigger]") ??
            triggerControl;
          visibleTrigger.focus();
          triggerCard.scrollIntoView?.({ block: "nearest" });
        }
      }
    }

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

          runMaterialMutation(
            () => editMaterial("toggle", { actionGroupId, assetRef, materialId: action.dataset.actionEditorMaterialId }),
            () => {
              state.openMaterialMenuId = null;
              syncMarkupPreservingConsoleScroll();
              toastController.show({
                title: "素材状态已更新",
                message: formatSuiteAssetRefKey(assetRef),
                tone: "success",
              });
            },
          );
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

          runMaterialMutation(
            () => editMaterial("cover", { actionGroupId, assetRef, materialId: action.dataset.actionEditorMaterialId }),
            () => {
              state.openMaterialMenuId = null;
              syncMarkupPreservingConsoleScroll();
              toastController.show({
                title: "封面素材已更新",
                message: formatSuiteAssetRefKey(assetRef),
                tone: "success",
              });
            },
          );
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
      if (state.returnToBlueprint && navigateToBlueprint) {
        navigateToBlueprint();
        return;
      }
      syncMarkup();
      return;
    }

    const backAction = root.querySelector<HTMLElement>(
      "[data-action-editor-material-back]",
    );
    const menuTrigger = root.querySelector<HTMLButtonElement>(
      "[data-action-editor-material-pool-menu-trigger]",
    );
    const menu = root.querySelector<HTMLElement>("[data-action-editor-material-pool-menu]");
		const resetAction = root.querySelector<HTMLButtonElement>(
			"[data-action-editor-reset-action-group-image]",
		);
		const closeActions = Array.from(
			root.querySelectorAll<HTMLElement>(
				"[data-action-editor-material-manager-close]",
			),
		);
		const isMaterialManagerModal = Boolean(
			root.querySelector("[data-action-editor-material-manager-modal]"),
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
    const materialPreview = root.querySelector<HTMLElement>(
      "[data-action-editor-material-preview]",
    );
    const materialPreviewImage =
      materialPreview?.querySelector<HTMLImageElement>(
        "[data-action-editor-material-preview-image]",
      ) ?? null;
    const materialPreviewLabel =
      materialPreview?.querySelector<HTMLElement>(
        "[data-action-editor-material-preview-label]",
      ) ?? null;
    let materialPreviewTrigger: HTMLButtonElement | null = null;
    const closeMaterialPreview = (): void => {
      if (!materialPreview || materialPreview.hidden) {
        return;
      }
      materialPreview.hidden = true;
      materialPreviewTrigger?.focus();
      materialPreviewTrigger = null;
    };

		if ((!backAction && !isMaterialManagerModal && !state.returnToBlueprint) || (isMaterialManagerModal && closeActions.length === 0) || !menuTrigger || !menu || !resetAction || !materialPreview || !materialPreviewImage) {
      throw new Error(
        `Console actionEditor material manager for ${actionGroup.id} failed to mount`,
      );
		}

		const closeMaterialManager = (): void => {
			state.activeAssetsPage = state.activeMaterialManagerReturnPage;
			resetActionEditorPickerState(state);
			if (state.returnToBlueprint && navigateToBlueprint) {
				const returnActionSelector = `[data-action-workflow-edit-assets="${actionGroup.id}"]`;
				navigateToBlueprint();
				root.querySelector<HTMLElement>(returnActionSelector)?.focus();
				return;
			}
			syncMarkup();
		};

		closeActions.forEach((action) => {
			action.addEventListener("click", closeMaterialManager);
		});

    mountMaterialClipManager({
      root, signal, actionGroupId: actionGroup.id, preferences,
      installedAssetRegistry, installedAssetStoreIndex, appDataAssetStoreDriver, performanceProfile: getPerformanceProfile?.(),
      catalog: createPickerCatalog(), preferencesService, applyLocalPreferenceUpdate,
      syncMarkup, toastController,
    });

    root
      .querySelectorAll<HTMLButtonElement>(
        "[data-action-editor-material-preview-open]",
      )
      .forEach((opener) => {
        opener.addEventListener("click", () => {
          const previewSrc = opener.dataset.actionEditorMaterialPreviewSrc;

          if (!materialPreview || !materialPreviewImage || !previewSrc) {
            return;
          }

          const previewLabel =
            opener.dataset.actionEditorMaterialPreviewLabel ?? "";
          materialPreviewImage.src = previewSrc;
          materialPreviewImage.alt = previewLabel;
          if (materialPreviewLabel) {
            materialPreviewLabel.textContent = previewLabel;
          }
          materialPreviewTrigger = opener;
          materialPreview.hidden = false;
          materialPreview
            .querySelector<HTMLElement>(
              "[data-action-editor-material-preview-dismiss]",
            )
            ?.focus();
        });
      });
    root
      .querySelectorAll<HTMLElement>(
        "[data-action-editor-material-preview-close]",
      )
      .forEach((action) => {
        action.addEventListener("click", closeMaterialPreview);
      });
    root.addEventListener(
      "keydown",
      (event) => {
        if (
          event.key !== "Escape" ||
          !materialPreview ||
          materialPreview.hidden
        ) {
          return;
        }
        closeMaterialPreview();
        event.stopPropagation();
      },
      { signal, capture: true },
    );

		if (isMaterialManagerModal) {
			root.addEventListener(
				"keydown",
				(event) => {
					if (event.key === "Escape") {
						const target = event.target;
						if (
							target instanceof Element &&
							(target.closest("[data-action-editor-material-pool-menu]") ||
								target.closest("[data-action-editor-material-pool-menu-trigger]"))
						) {
							return;
						}
						closeMaterialManager();
					}
				},
				{ signal },
			);
		}

    if (
      root.querySelector(
        `[data-action-editor-detail-inspector="${actionGroup.id}"]`,
      )
    ) {
      mountActionGroupAdvancedControls({
        ...actionGroupAdvancedControlsDependencies,
        actionGroup,
        container: root,
        title: actionGroup.definition.name,
      });
      // 素材池 Inspector 的模板 / 触发方式选择器与高级编辑卡共用同一套挂载与持久化。
      const detailSelectMenus = collectActionEditorSelectMenus(root);
      if (detailSelectMenus.length > 0) {
        mountActionEditorSelectMenus(
          createSelectMenuController({
            menus: detailSelectMenus,
            signal,
            dismissOnOutsidePointerDown: true,
            dismissOnScroll: true,
          }),
          detailSelectMenus,
        );
      }
      mountActionEditorTriggerRuleInteractions(root);
    }

		backAction?.addEventListener("click", closeMaterialManager);
    const setMenuOpen = (isOpen: boolean): void => {
      menu.hidden = !isOpen;
      menuTrigger.setAttribute("aria-expanded", String(isOpen));
    };
    menuTrigger.addEventListener("click", () => setMenuOpen(menu.hidden));
    resetAction.addEventListener("click", () => restoreActionGroupMaterials(actionGroup));
    root.addEventListener("click", (event) => {
      if (event.target instanceof Node && !menu.contains(event.target) && !menuTrigger.contains(event.target)) {
        setMenuOpen(false);
      }
    }, { signal });
    root.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) {
        setMenuOpen(false);
        menuTrigger.focus();
      }
    }, { signal });

    addActions.forEach((action) => {
      action.addEventListener("click", () => {
        const actionGroupId = action.dataset.actionEditorMaterialAdd;
        const itemId = action.dataset.actionEditorMaterialCatalogItem;
        void refreshPickerCatalog()
          .then((pickerCatalog) =>
            findActionEditorPickerItemById(
              pickerCatalog.allItems,
              itemId ?? null,
            ),
          )
          .then((resolvedItem) => {
            if (!actionGroupId || !resolvedItem) {
              toastController.show({
                title: "加入失败",
                message: "所选素材已无法解析，请重新选择。",
              });
              return;
            }

            return applyResolvedMaterial(actionGroupId, resolvedItem);
          })
          .catch(showMaterialPersistenceFailure);
      });
    });

    const applyResolvedMaterial = async (
      actionGroupId: string,
      resolvedItem: NonNullable<ReturnType<typeof findActionEditorPickerItemById>>,
    ): Promise<void> => {
      const result = await addActionGroupMaterial({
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
      if (!result.outcome || !isMaterialPersistenceSuccessful(result.outcome)) {
        showMaterialPersistenceFailure();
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
    };

    toggleActions.forEach((action) => {
      action.addEventListener("click", () => {
        const actionGroupId = action.dataset.actionEditorMaterialToggle;
        const assetRef = parseSuiteAssetRefKey(
          action.dataset.actionEditorMaterialRef,
        );

        if (!actionGroupId || !assetRef) {
          return;
        }

        runMaterialMutation(
          () => editMaterial("toggle", { actionGroupId, assetRef, materialId: action.dataset.actionEditorMaterialId }),
          () => {
            syncMarkup();
            toastController.show({
              title: "素材状态已更新",
              message: formatSuiteAssetRefKey(assetRef),
              tone: "success",
            });
          },
        );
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

        runMaterialMutation(
          () => editMaterial("cover", { actionGroupId, assetRef, materialId: action.dataset.actionEditorMaterialId }),
          () => {
            syncMarkup();
            toastController.show({
              title: "封面素材已更新",
              message: formatSuiteAssetRefKey(assetRef),
              tone: "success",
            });
          },
        );
      });
    });

  }

  for (const action of root.querySelectorAll<HTMLButtonElement>(
    "[data-action-editor-material-remove], [data-action-editor-material-replace]",
  )) {
    action.addEventListener("click", () => {
      const remove = action.dataset.actionEditorMaterialRemove;
      const actionGroupId = remove ?? action.dataset.actionEditorMaterialReplace;
      const assetRef = parseSuiteAssetRefKey(action.dataset.actionEditorMaterialRef);
      if (!actionGroupId || !assetRef) return;
      const target = { actionGroupId, assetRef, materialId: action.dataset.actionEditorMaterialId || undefined };
      const { suiteLibrary } = getPreferences();
      const suite = suiteLibrary.suites.find(candidate => candidate.id === suiteLibrary.activeSuiteId);
      if (!suite) return;
      const materialId = resolveTextMaterialId(suite, target);
      const references = materialId ? clipTextReferences(suite, { actionGroupId, materialId }) : [];

      if (remove) {
        void confirmMaterialRemoval(action, references).then((confirmed) => {
          if (!confirmed || signal.aborted) return;
          runMaterialMutation(
            () => removeMaterialAndText(suite.id, target, materialId, references),
            () => {
              state.openMaterialMenuId = null;
              if (state.activePreviewActionGroupId === actionGroupId) state.activePreviewMaterialId = null;
              syncMarkupPreservingConsoleScroll();
              root.querySelector<HTMLElement>("[data-action-editor-material-pool-menu-trigger]")?.focus();
              toastController.show({ title: "素材已移除", message: formatSuiteAssetRefKey(assetRef), tone: "success" });
            },
          );
        });
        return;
      }

      const group = suite.actionGroupsV2?.groups.find(candidate => candidate.id === actionGroupId);
      const stillReferences = materialId ? clipTextReferences(suite, { actionGroupId, materialId }, undefined, {
        lines: group?.lines?.filter(entry => !("cues" in entry)),
        descriptions: group?.descriptions?.filter(entry => !("cues" in entry)),
      }) : [];
      void confirmMaterialReplacement(action, target, stillReferences).then((portrait) => {
        if (!portrait || signal.aborted) return;
        runMaterialMutation(
          () => editMaterial(portrait, target, suite.id),
          () => {
            syncMarkupPreservingConsoleScroll();
            [...root.querySelectorAll<HTMLButtonElement>("[data-action-editor-material-replace]")].find((button) =>
              button.dataset.actionEditorMaterialReplace === actionGroupId && button.dataset.actionEditorMaterialId === materialId,
            )?.focus();
            toastController.show({ title: "代表图已更换", message: "已有短片与文字会保留，请检查静图表现。", tone: "success" });
          },
        );
      }).catch(showMaterialPersistenceFailure);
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
        void refreshPickerCatalog()
          .then((pickerCatalog) =>
            findActionEditorPickerItemById(
              pickerCatalog.allItems,
              itemId,
            ),
          )
          .then(async (resolvedItem) => {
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

            const result = await addActionGroupMaterial({
              actionGroupId: actionGroup.id,
              item: resolvedItem,
            });

            if (!result.added) {
              toastController.show({
                title: "加入失败",
                message: "该素材没有可保存的套组引用。",
              });
              return;
            }
            if (!result.outcome || !isMaterialPersistenceSuccessful(result.outcome)) {
              showMaterialPersistenceFailure();
              return;
            }
            state.activePreviewActionGroupId = actionGroup.id;
            state.activePreviewMaterialId = null;
            resetActionEditorPickerState(state);
            syncMarkup();
            toastController.show({
              title: "素材已加入",
              message: resolvedItemTitle,
              tone: "success",
            });
          })
          .catch(() => {
            showMaterialPersistenceFailure();
          });
      },
    });
  }
}
