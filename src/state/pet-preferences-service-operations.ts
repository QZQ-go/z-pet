import { type PetAiPersona } from '../ai/pet-ai-persona';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import {
  collectGalleryAssetUsage,
  resolveGalleryItemUsage,
} from '../gallery/pet-gallery-usage';
import {
  planPetGalleryBatchDeletion,
  pruneBatchDeletedGalleryLegacyItems,
  type PetGalleryBatchDeleteSummary,
} from '../gallery/pet-gallery-batch-deletion';
import { type PetActionGroupSetting, createDefaultPetActionEditorSuiteActionGroups } from '../suite/pet-action-editor-model';
import { updatePetActionGroupState } from '../suite/pet-action-group-updates';
import {
  DEFAULT_PET_REST_CONFIG,
  DEFAULT_PET_SCHEDULER_CONFIG,
  type PetRuntimeRestConfig,
  type PetSchedulerConfig,
} from '../runtime/pet-runtime-contract';
import type { PetPerformancePowerMode } from '../runtime/pet-performance-profile';
import { sanitizePetPreferences } from './pet-preferences-migration';
import { createPetPreferencesSaveCandidate, createStoredPetPreferencesValue } from './pet-preferences-storage';
import { createNextImportedSuiteId } from './pet-preferences-suite-library';
import {
  PetPreferencesMutationConflictError,
  type PetPreferencesMutationPlan,
  type PetPreferencesRepositoryService,
  type PetPreferencesSubmitOutcome,
} from './pet-preferences-repository-service';
import type { PreferencesMutationKind } from './pet-preferences-repository';
import {
  addDefaultSuiteFromTemplateToPreferences,
  canDeleteSuite,
  cloneSuite,
  createBlankSuite,
  createNextSuiteId,
  deleteActionEditorActionGroupFromPreferences,
  deleteCreatedActionGroupFromPreferences,
  getActiveSuite,
  normalizeSuiteName,
  resetSuiteFromTemplateInPreferences,
  setActiveSuiteInPreferences,
  setCreatedActionGroupAssetInPreferences,
  type PetCreatedActionGroupAssetSelection,
  updateActiveSuite,
  updateActiveSuiteGalleryItems,
} from './pet-preferences-service-state';
import type {
  PetGalleryItem,
  PetPreferences,
  PetRendererPreference,
  PetSuite,
  PetSuiteAvatar,
  PetThemePreference,
} from './pet-preferences-types';
import type { PetChatStageProfile } from './pet-chat-stage-profile';

/**
 * 旧 `PetPreferencesService` 方法到 repository 提交路径的操作层（ZP-2026-0067 Wave 2）。
 *
 * - mutation 全部可等待；成功（committed）结果携带新 snapshot；
 * - suite 相关编辑在发起时捕获 `targetSuiteId`，重试不跟随新的 active suite，
 *   目标套组被删除时显式冲突；
 * - 存储形状与 legacy `savePetPreferences` 一致：save candidate → sanitize → 剥离
 *   legacy `restConfig`；
 * - `replacePreferences`（整库恢复）绑定发起 revision，冲突不自动 rebase；
 * - 窗口位置不属于本层：主桌宠窗口位置由 Host Shell `pet-window-state.json` 拥有。
 */

interface RawMutationPlan {
  kind: PreferencesMutationKind;
  targetSuiteId?: string;
  fingerprintSource: unknown;
  recompute(current: PetPreferences): PetPreferences;
}

export interface PetPreferencesOperations {
  submitPlan(plan: PetPreferencesMutationPlan): Promise<PetPreferencesSubmitOutcome>;
  replacePreferences(preferences: PetPreferences, options?: { operationId?: string }): Promise<PetPreferencesSubmitOutcome>;
  appendImportedSuite(suite: PetSuite, options?: { operationId?: string }): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuiteId(suiteId: string): Promise<PetPreferencesSubmitOutcome>;
  createSuite(name: string): Promise<PetPreferencesSubmitOutcome>;
  addDefaultSuiteFromTemplate(): Promise<PetPreferencesSubmitOutcome>;
  duplicateActiveSuite(name: string): Promise<PetPreferencesSubmitOutcome>;
  renameActiveSuite(name: string): Promise<PetPreferencesSubmitOutcome>;
  deleteSuite(suiteId: string): Promise<PetPreferencesSubmitOutcome>;
  setConfiguredPetScale(petScale: number): Promise<PetPreferencesSubmitOutcome>;
  setPerformancePowerMode(powerMode: PetPerformancePowerMode): Promise<PetPreferencesSubmitOutcome>;
  setRendererPreference(rendererPreference: PetRendererPreference): Promise<PetPreferencesSubmitOutcome>;
  setThemePreference(themePreference: PetThemePreference): Promise<PetPreferencesSubmitOutcome>;
  setSchedulerConfig(schedulerConfig: PetSchedulerConfig): Promise<PetPreferencesSubmitOutcome>;
  setRestConfig(restConfig: PetRuntimeRestConfig): Promise<PetPreferencesSubmitOutcome>;
  setAppearanceSource(slot: PetVisualSlot, source: string): Promise<PetPreferencesSubmitOutcome>;
  resetAppearanceSource(slot: PetVisualSlot): Promise<PetPreferencesSubmitOutcome>;
  setDividerPercent(dividerPercent: number): Promise<PetPreferencesSubmitOutcome>;
  setActionEditorActionGroupSetting(slot: PetVisualSlot, setting: PetActionGroupSetting): Promise<PetPreferencesSubmitOutcome>;
  resetActionEditorActionGroupSetting(slot: PetVisualSlot): Promise<PetPreferencesSubmitOutcome>;
  resetActiveSuiteFromTemplate(): Promise<PetPreferencesSubmitOutcome>;
  setCreatedActionGroupAsset(actionGroupId: string, selection: PetCreatedActionGroupAssetSelection): Promise<PetPreferencesSubmitOutcome>;
  deleteActionEditorActionGroup(actionGroupId: string): Promise<PetPreferencesSubmitOutcome>;
  deleteCreatedActionGroup(actionGroupId: string): Promise<PetPreferencesSubmitOutcome>;
  setGalleryItems(galleryItems: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  appendSuiteGalleryItems(suiteId: string, galleryItems: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  prependSuiteGalleryItems(suiteId: string, galleryItems: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  deleteSuiteGalleryItems(
    suiteId: string,
    itemIds: readonly string[],
  ): Promise<PetGalleryBatchDeleteSubmitOutcome>;
  setGalleryItemUserImageName(itemId: string, userImageName: string): Promise<PetPreferencesSubmitOutcome>;
  deleteGalleryItem(itemId: string): Promise<PetPreferencesSubmitOutcome>;
  setGallerySystemItemName(itemId: string, name: string): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuitePersona(aiPersona: PetAiPersona): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuiteAvatar(avatar: PetSuiteAvatar | undefined, galleryItems?: PetGalleryItem[]): Promise<PetPreferencesSubmitOutcome>;
  setActiveSuiteChatStage(chatStage: PetChatStageProfile | undefined, suiteId?: string): Promise<PetPreferencesSubmitOutcome>;
  resetSurfaceEditablePreferences(): Promise<PetPreferencesSubmitOutcome>;
}

export type PetGalleryBatchDeleteSubmitOutcome =
  | { status: 'committed'; snapshot: PetPreferences; summary: PetGalleryBatchDeleteSummary }
  | { status: 'unchanged'; snapshot: PetPreferences; summary: PetGalleryBatchDeleteSummary }
  | Exclude<PetPreferencesSubmitOutcome, { status: 'committed' | 'unchanged' }>;

export type { PetGalleryBatchDeleteSummary } from '../gallery/pet-gallery-batch-deletion';

export function createPetPreferencesOperations(
  service: PetPreferencesRepositoryService,
  options: { installedAssetRegistry?: InstalledAssetRegistry } = {},
): PetPreferencesOperations {
  const installedAssetRegistry = options.installedAssetRegistry;

  function requireSnapshot(): PetPreferences {
    const snapshot = service.getSnapshot();
    if (!snapshot) {
      throw new Error('preferences service is not mounted yet');
    }
    return snapshot;
  }

  function requireActiveSuiteId(): string {
    return requireSnapshot().suiteLibrary.activeSuiteId;
  }

  /**
   * 按 ID 编辑指定套组；目标套组被删除时抛出显式冲突。
   * 编辑 active suite 时同步顶层投影（与旧 updateActiveSuite 行为一致），
   * 编辑非 active 套组时只更新套组自身。
   */
  function updateSuiteById(
    preferences: PetPreferences,
    suiteId: string,
    suitePatch: Partial<Omit<PetSuite, 'id' | 'name'>>,
  ): PetPreferences {
    const suite = preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId);

    if (!suite) {
      throw new PetPreferencesMutationConflictError('target-suite-missing');
    }

    const actionState = updatePetActionGroupState(suite, suitePatch);
    const mergedPatch = { ...suitePatch, ...actionState };
    const isActive = preferences.suiteLibrary.activeSuiteId === suiteId;

    return {
      ...preferences,
      ...(isActive ? mergedPatch : {}),
      suiteLibrary: {
        ...preferences.suiteLibrary,
        suites: preferences.suiteLibrary.suites.map((candidate) =>
          candidate.id === suiteId ? { ...candidate, ...mergedPatch } : candidate,
        ),
      },
    };
  }

  function updateSuiteGalleryItemsById(
    preferences: PetPreferences,
    suiteId: string,
    galleryItems: PetGalleryItem[],
  ): PetPreferences {
    const next = updateSuiteById(preferences, suiteId, {
      galleryItems: galleryItems.map((item) => ({ ...item, suiteId })),
    });

    if (suiteId !== preferences.suiteLibrary.activeSuiteId) {
      return next;
    }

    // active suite：同步顶层 gallery 投影与 localAppState（旧 updateActiveSuiteGalleryItems 行为）。
    const projectedGalleryItems = galleryItems.map((item) => ({ ...item, suiteId }));

    return {
      ...next,
      galleryItems: projectedGalleryItems,
      localAppState: {
        ...next.localAppState,
        galleryItems: projectedGalleryItems,
      },
    };
  }

  function submit(rawPlan: RawMutationPlan): Promise<PetPreferencesSubmitOutcome> {
    return service.submit({
      kind: rawPlan.kind,
      ...(rawPlan.targetSuiteId !== undefined ? { targetSuiteId: rawPlan.targetSuiteId } : {}),
      fingerprintSource: rawPlan.fingerprintSource,
      recompute(current) {
        const next = rawPlan.recompute(current);

        if (next === current) {
          return current;
        }

        const candidate = createPetPreferencesSaveCandidate(next, current);
        const sanitized = sanitizePetPreferences({ ...candidate, installedAssetRegistry });

        return createStoredPetPreferencesValue(sanitized);
      },
    });
  }

  function activeSuitePlan(
    operation: string,
    fingerprintPayload: Record<string, unknown>,
    update: (current: PetPreferences) => PetPreferences,
  ): Promise<PetPreferencesSubmitOutcome> {
    const targetSuiteId = requireActiveSuiteId();

    return submit({
      kind: 'suite-field',
      targetSuiteId,
      fingerprintSource: { operation, targetSuiteId, ...fingerprintPayload },
      recompute: (current) => {
        if (!current.suiteLibrary.suites.some((suite) => suite.id === targetSuiteId)) {
          throw new PetPreferencesMutationConflictError('target-suite-missing');
        }

        return update(current);
      },
    });
  }

  return {
    /**
     * 旁路 plan 与具名方法共用同一提交管线：recompute 输出必须经过
     * candidate → sanitize → stored 规范化，保证 envelope 内顶层投影与
     * 套组字段一致（imageSrc 等 registry 派生缓存字段统一重算）。
     */
    submitPlan: (plan) => submit(plan),

    replacePreferences(preferences, options) {
      // 整库恢复：提交候选绑定发起时的 revision，冲突不自动 rebase。
      let boundToFirstCompute = false;

      return submit({
        kind: 'library-restore',
        ...(options?.operationId ? { operationId: options.operationId } : {}),
        fingerprintSource: {
          operation: 'replace-preferences',
          activeSuiteId: preferences.suiteLibrary.activeSuiteId,
          suiteCount: preferences.suiteLibrary.suites.length,
          galleryItemCount: preferences.galleryItems.length,
        },
        recompute(current) {
          if (boundToFirstCompute) {
            throw new PetPreferencesMutationConflictError('revision-conflict');
          }

          boundToFirstCompute = true;
          void current;

          return preferences.suiteLibrary.activeSuiteId === current.suiteLibrary.activeSuiteId
            ? preferences
            : sanitizePetPreferences(
                createPetPreferencesSaveCandidate(preferences, current),
              );
        },
      });
    },

    appendImportedSuite(suite, options) {
      return submit({
        kind: 'suite-import',
        ...(options?.operationId ? { operationId: options.operationId } : {}),
        fingerprintSource: {
          operation: 'append-imported-suite',
          suiteId: suite.id,
          suiteName: suite.name,
          galleryItemCount: suite.galleryItems.length,
        },
        recompute: (current) => {
          const id = current.suiteLibrary.suites.some((existing) => existing.id === suite.id)
            ? createNextImportedSuiteId(current.suiteLibrary.suites)
            : suite.id;

          return {
            ...current,
            suiteLibrary: {
              ...current.suiteLibrary,
              suites: [
                ...current.suiteLibrary.suites,
                {
                  ...suite,
                  id,
                  galleryItems: suite.galleryItems.map((item) => ({ ...item, suiteId: id })),
                },
              ],
            },
          };
        },
      });
    },

    setActiveSuiteId(suiteId) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-active-suite', suiteId },
        recompute: (current) => setActiveSuiteInPreferences(current, suiteId),
      });
    },

    createSuite(name) {
      return submit({
        kind: 'suite-create',
        fingerprintSource: { operation: 'create-suite', name },
        recompute: (current) => {
          const suite = createBlankSuite(current, name);
          // 先构造“未切换”的中间态再显式切换，让顶层投影（scheduler、
          // appearance、动作组与四个可选套组投影）完全按新空白套组重派生；
          // 否则旧 active 的顶层值会在保存时经 synchronize 写进新套组。
          return setActiveSuiteInPreferences(
            {
              ...current,
              suiteLibrary: {
                ...current.suiteLibrary,
                suites: [...current.suiteLibrary.suites, suite],
              },
            },
            suite.id,
          );
        },
      });
    },

    addDefaultSuiteFromTemplate() {
      return submit({
        kind: 'suite-create',
        fingerprintSource: { operation: 'add-default-suite-from-template' },
        recompute: (current) => addDefaultSuiteFromTemplateToPreferences(current),
      });
    },

    duplicateActiveSuite(name) {
      const sourceSuiteId = requireActiveSuiteId();

      return submit({
        kind: 'suite-create',
        fingerprintSource: { operation: 'duplicate-suite', sourceSuiteId, name },
        recompute: (current) => {
          const sourceSuite = current.suiteLibrary.suites.find(
            (suite) => suite.id === sourceSuiteId,
          );

          if (!sourceSuite) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          const suite = cloneSuite(sourceSuite, {
            id: createNextSuiteId(current),
            name: normalizeSuiteName(name),
          });

          return {
            ...current,
            suiteLibrary: {
              activeSuiteId: suite.id,
              suites: [...current.suiteLibrary.suites, suite],
            },
          };
        },
      });
    },

    renameActiveSuite(name) {
      return activeSuitePlan('rename-suite', { name }, (current) => ({
        ...current,
        suiteLibrary: {
          ...current.suiteLibrary,
          suites: current.suiteLibrary.suites.map((suite) =>
            suite.id === current.suiteLibrary.activeSuiteId
              ? { ...suite, name: normalizeSuiteName(name) }
              : suite,
          ),
        },
      }));
    },

    deleteSuite(suiteId) {
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: { operation: 'delete-suite', suiteId },
        recompute: (current) => {
          if (!canDeleteSuite(current, suiteId)) {
            return current;
          }

          const suites = current.suiteLibrary.suites.filter((suite) => suite.id !== suiteId);

          if (suites.length === current.suiteLibrary.suites.length || suites.length === 0) {
            return current;
          }

          // 删除激活套组时回落到剩余第一个套组；中间态保持旧 active 指向
          // 已删除套组，再经 setActiveSuiteInPreferences 显式切换，保证顶层
          // 投影完全按回落套组重派生，被删套组的人设/配置不会迁移过去。
          return setActiveSuiteInPreferences(
            {
              ...current,
              suiteLibrary: {
                ...current.suiteLibrary,
                suites,
              },
            },
            current.suiteLibrary.activeSuiteId === suiteId
              ? suites[0].id
              : current.suiteLibrary.activeSuiteId,
          );
        },
      });
    },

    setConfiguredPetScale(petScale) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-configured-pet-scale', petScale },
        recompute: (current) => ({
          ...current,
          petScale,
          localAppState: { ...current.localAppState, petScale },
        }),
      });
    },

    setPerformancePowerMode(powerMode) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-performance-power-mode', powerMode },
        recompute: (current) => ({
          ...current,
          performancePowerMode: powerMode,
        }),
      });
    },

    setRendererPreference(rendererPreference) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-renderer-preference', rendererPreference },
        recompute: (current) => ({
          ...current,
          rendererPreference,
        }),
      });
    },

    setThemePreference(themePreference) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-theme-preference', themePreference },
        recompute: (current) => current.themePreference === themePreference
          ? current
          : {
              ...current,
              themePreference,
            },
      });
    },

    setSchedulerConfig(schedulerConfig) {
      return activeSuitePlan(
        'set-scheduler-config',
        { schedulerConfig },
        (current) => updateSuiteById(current, current.suiteLibrary.activeSuiteId, {
          schedulerConfig: { ...schedulerConfig },
        }),
      );
    },

    setRestConfig(restConfig) {
      return activeSuitePlan('set-rest-config', { restConfig }, (current) =>
        updateSuiteById(current, current.suiteLibrary.activeSuiteId, {
          schedulerConfig: {
            freeActivityDelayMs: restConfig.idleRestDelayMs,
            freeActivityDelayJitterMs: restConfig.idleRestDelayJitterMs,
          },
          restConfig: { ...restConfig },
        }),
      );
    },

    setAppearanceSource(slot, source) {
      return activeSuitePlan('set-appearance-source', { slot, source }, (current) => {
        const { [slot]: _removed, ...appearanceRefs } = current.appearanceRefs;

        return updateSuiteById(current, current.suiteLibrary.activeSuiteId, {
          appearanceSources: { ...current.appearanceSources, [slot]: source },
          appearanceRefs,
        });
      });
    },

    resetAppearanceSource(slot) {
      return activeSuitePlan('reset-appearance-source', { slot }, (current) => {
        const { [slot]: _removed, ...appearanceSources } = current.appearanceSources;

        return updateSuiteById(current, current.suiteLibrary.activeSuiteId, {
          appearanceSources,
        });
      });
    },

    setDividerPercent(dividerPercent) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-divider-percent', dividerPercent },
        recompute: (current) => ({
          ...current,
          dividerPercent,
          localAppState: { ...current.localAppState, dividerPercent },
        }),
      });
    },

    setActionEditorActionGroupSetting(slot, setting) {
      return activeSuitePlan('set-action-group-setting', { slot, setting }, (current) => {
        const activeSuite = getActiveSuite(current);

        return updateSuiteById(current, current.suiteLibrary.activeSuiteId, {
          actionEditorActionGroupSettings: {
            ...current.actionEditorActionGroupSettings,
            [slot]: setting,
          },
          actionGroups: (activeSuite.actionGroups ?? []).map((actionGroup) =>
            actionGroup.visualSlot === slot && actionGroup.source !== 'user'
              ? {
                  ...actionGroup,
                  durationMs: setting.durationMs,
                  selectedAppliedActionId: setting.selectedAppliedActionId,
                }
              : actionGroup,
          ),
        });
      });
    },

    resetActionEditorActionGroupSetting(slot) {
      return activeSuitePlan('reset-action-group-setting', { slot }, (current) => {
        const { [slot]: _removed, ...actionEditorActionGroupSettings } =
          current.actionEditorActionGroupSettings;
        const defaultActionGroups = createDefaultPetActionEditorSuiteActionGroups({
          actionGroupSettings: {},
        });
        const defaultActionGroup = defaultActionGroups.find(
          (actionGroup) => actionGroup.visualSlot === slot && actionGroup.source !== 'user',
        );
        const activeSuite = getActiveSuite(current);

        return updateSuiteById(current, current.suiteLibrary.activeSuiteId, {
          actionEditorActionGroupSettings,
          actionGroups: defaultActionGroup
            ? (activeSuite.actionGroups ?? []).map((actionGroup) =>
                actionGroup.visualSlot === slot && actionGroup.source !== 'user'
                  ? { ...defaultActionGroup }
                  : actionGroup,
              )
            : (activeSuite.actionGroups ?? []),
        });
      });
    },

    resetActiveSuiteFromTemplate() {
      const targetSuiteId = requireActiveSuiteId();

      return submit({
        kind: 'suite-field',
        targetSuiteId,
        fingerprintSource: { operation: 'reset-active-suite-from-template', targetSuiteId },
        recompute: (current) => {
          if (!current.suiteLibrary.suites.some((suite) => suite.id === targetSuiteId)) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          return resetSuiteFromTemplateInPreferences(current, targetSuiteId);
        },
      });
    },

    setCreatedActionGroupAsset(actionGroupId, selection) {
      return activeSuitePlan(
        'set-created-action-group-asset',
        { actionGroupId, assetRef: selection.assetRef ?? null },
        (current) => setCreatedActionGroupAssetInPreferences(current, actionGroupId, selection),
      );
    },

    deleteActionEditorActionGroup(actionGroupId) {
      return activeSuitePlan(
        'delete-action-editor-action-group',
        { actionGroupId },
        (current) => deleteActionEditorActionGroupFromPreferences(current, actionGroupId),
      );
    },

    deleteCreatedActionGroup(actionGroupId) {
      return activeSuitePlan(
        'delete-created-action-group',
        { actionGroupId },
        (current) => deleteCreatedActionGroupFromPreferences(current, actionGroupId),
      );
    },

    setGalleryItems(galleryItems) {
      return activeSuitePlan('set-gallery-items', { count: galleryItems.length }, (current) =>
        updateActiveSuiteGalleryItems(current, galleryItems),
      );
    },

    appendSuiteGalleryItems(suiteId, galleryItems) {
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: {
          operation: 'append-suite-gallery-items',
          suiteId,
          itemIds: galleryItems.map((item) => item.id),
        },
        recompute: (current) => {
          const targetSuite = current.suiteLibrary.suites.find((suite) => suite.id === suiteId);
          if (!targetSuite) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          const existingIds = new Set(targetSuite.galleryItems.map((item) => item.id));
          const additions = galleryItems.filter((item) => {
            if (existingIds.has(item.id)) return false;
            existingIds.add(item.id);
            return true;
          }).map((item) => ({ ...item, suiteId }));

          if (additions.length === 0) {
            return current;
          }

          return updateSuiteGalleryItemsById(
            current,
            suiteId,
            [...targetSuite.galleryItems, ...additions],
          );
        },
      });
    },

    prependSuiteGalleryItems(suiteId, galleryItems) {
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: {
          operation: 'prepend-suite-gallery-items',
          suiteId,
          itemIds: galleryItems.map((item) => item.id),
        },
        recompute: (current) => {
          const targetSuite = current.suiteLibrary.suites.find((suite) => suite.id === suiteId);
          if (!targetSuite) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          const existingIds = new Set(targetSuite.galleryItems.map((item) => item.id));
          const additions = galleryItems.filter((item) => {
            if (existingIds.has(item.id)) return false;
            existingIds.add(item.id);
            return true;
          }).map((item) => ({ ...item, suiteId }));

          if (additions.length === 0) {
            return current;
          }

          return updateSuiteGalleryItemsById(
            current,
            suiteId,
            [...additions, ...targetSuite.galleryItems],
          );
        },
      });
    },

    deleteSuiteGalleryItems(suiteId, itemIds) {
      const requestedItemIds = [...new Set(itemIds)];
      let lastSummary: PetGalleryBatchDeleteSummary | null = null;

      const outcomePromise = submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: {
          operation: 'delete-suite-gallery-items',
          suiteId,
          itemIds: requestedItemIds,
        },
        recompute: (current) => {
          const plan = planPetGalleryBatchDeletion(
            current,
            suiteId,
            requestedItemIds,
            { installedAssetRegistry },
          );
          if (!plan) {
            throw new PetPreferencesMutationConflictError('target-suite-missing');
          }

          lastSummary = plan.summary;
          if (plan.summary.removedCount === 0) {
            return current;
          }

          return pruneBatchDeletedGalleryLegacyItems(
            updateSuiteGalleryItemsById(current, suiteId, plan.nextGalleryItems),
            plan,
          );
        },
      });

      return outcomePromise.then((outcome): PetGalleryBatchDeleteSubmitOutcome => {
        if (outcome.status !== 'committed' && outcome.status !== 'unchanged') {
          return outcome;
        }

        // The last classification belongs to the successfully submitted or
        // unchanged recompute, after any revision-conflict retry.
        const summary = lastSummary ?? planPetGalleryBatchDeletion(
          outcome.snapshot,
          suiteId,
          requestedItemIds,
          { installedAssetRegistry },
        )?.summary;

        return {
          ...outcome,
          summary: summary ?? {
            requestedCount: requestedItemIds.length,
            removedCount: 0,
            lockedCount: 0,
            missingCount: requestedItemIds.length,
          },
        };
      });
    },

    setGalleryItemUserImageName(itemId, userImageName) {
      return activeSuitePlan('set-gallery-item-name', { itemId, userImageName }, (current) => {
        const activeSuite = getActiveSuite(current);

        return updateActiveSuiteGalleryItems(
          current,
          activeSuite.galleryItems.map((item) =>
            item.id === itemId ? { ...item, userImageName } : item,
          ),
        );
      });
    },

    deleteGalleryItem(itemId) {
      return activeSuitePlan('delete-gallery-item', { itemId }, (current) => {
        const activeSuite = getActiveSuite(current);
        const item = activeSuite.galleryItems.find((galleryItem) => galleryItem.id === itemId);

        if (!item) {
          return current;
        }

        const usage = collectGalleryAssetUsage(current.suiteLibrary);

        if (resolveGalleryItemUsage(item, usage).locked) {
          return current;
        }

        return updateActiveSuiteGalleryItems(
          current,
          activeSuite.galleryItems.filter((galleryItem) => galleryItem.id !== itemId),
        );
      });
    },

    setGallerySystemItemName(itemId, name) {
      return submit({
        kind: 'app-field',
        fingerprintSource: { operation: 'set-gallery-system-item-name', itemId, name },
        recompute: (current) => {
          const nextGallerySystemItemNames = { ...current.gallerySystemItemNames };
          const normalizedName = name.trim();

          if (normalizedName.length === 0) {
            delete nextGallerySystemItemNames[itemId];
          } else {
            nextGallerySystemItemNames[itemId] = normalizedName;
          }

          return {
            ...current,
            gallerySystemItemNames: nextGallerySystemItemNames,
            localAppState: {
              ...current.localAppState,
              gallerySystemItemNames: nextGallerySystemItemNames,
            },
          };
        },
      });
    },

    setActiveSuitePersona(aiPersona) {
      return activeSuitePlan('set-active-suite-persona', { aiPersona }, (current) =>
        updateActiveSuite(current, { aiPersona }),
      );
    },
    setActiveSuiteAvatar(avatar, galleryItems = []) {
      return activeSuitePlan('set-active-suite-avatar', { avatar: avatar ?? null }, (current) => {
        const existing = getActiveSuite(current).galleryItems;
        const seen = new Set(existing.map((item) => item.assetRef
          ? `${item.assetRef.type}:${item.assetRef.assetId}`
          : item.assetId ?? item.id));
        const memberships = galleryItems.filter((item) => {
          const ref = item.assetRef;
          if (!ref || ref.type !== 'user') return false;
          const key = `${ref.type}:${ref.assetId}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const withAvatar = updateActiveSuite(current, { avatar });

        // 成员必须经 updateActiveSuiteGalleryItems 写入：它给条目打上目标 suiteId，
        // 并同步顶层 / localAppState 投影。裸 updateActiveSuite 写出无归属成员，
        // 会被旧数据通道判给默认套组（ZP-2026-0144）。
        return memberships.length > 0
          ? updateActiveSuiteGalleryItems(withAvatar, [...existing, ...memberships])
          : withAvatar;
      });
    },

    setActiveSuiteChatStage(chatStage, suiteId = requireActiveSuiteId()) {
      const profile = chatStage ? { ...chatStage } : undefined;
      return submit({
        kind: 'suite-field',
        targetSuiteId: suiteId,
        fingerprintSource: { operation: 'set-active-suite-chat-stage', suiteId, chatStage: profile ?? null },
        recompute(current) {
          return updateSuiteById(current, suiteId, { chatStage: profile });
        },
      });
    },

    resetSurfaceEditablePreferences() {
      return activeSuitePlan('reset-surface-editable-preferences', {}, (current) =>
        updateActiveSuite(current, {
          schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
          restConfig: { ...DEFAULT_PET_REST_CONFIG },
          appearanceSources: {},
          appearanceRefs: {},
        }),
      );
    },
  };
}
