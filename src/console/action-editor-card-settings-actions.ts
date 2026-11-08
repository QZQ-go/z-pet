import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetPerformanceProfile } from "../runtime/pet-performance-profile";
import {
  type PetActionEditorActionGroup,
  type PetActionEditorCreatedActionGroupInput,
} from "../suite/pet-action-editor-model";
import {
  clampRestDurationMs,
  MAX_REST_DURATION_MS,
  MIN_REST_DURATION_MS,
  type PetPreferences,
} from "../state/pet-preferences";
import { PetPreferencesMutationConflictError, type PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import {
  formatActionEditorActionSummaryMeta,
  resolveActionEditorActionGroupPanelState,
  type ActionEditorOncePreviewLifecycleController,
} from "./action-editor";
import type { PetConsoleToastController } from "./pet-console-toast";
import { formatDuration } from "./rendering";
import { syncSelectMenuFromSelect } from "./select-menu";
import { updateSuiteById } from "../state/pet-preferences-service-state";

export function syncActionEditorActionGroupPanel({
  root,
  actionEditorOncePreviewLifecycle,
  appearanceConfig,
  performanceProfile,
  preferences,
  actionGroupId,
}: {
  root: HTMLElement;
  actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
  appearanceConfig: PetAppearanceConfig;
  performanceProfile?: PetPerformanceProfile;
  preferences: PetPreferences;
  actionGroupId: string;
}): void {
  const panelState = resolveActionEditorActionGroupPanelState({
    actionGroupId,
    appearance: appearanceConfig,
    performanceProfile,
    appearanceSources: preferences.appearanceSources,
    actionGroupSettings: preferences.actionEditorActionGroupSettings,
    actionGroups: preferences.actionGroups,
    actionTemplates: preferences.actionTemplates,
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
    // 代理值由提交结果回写，可见的共享菜单 trigger 需要同步同一状态。
    syncSelectMenuFromSelect({
      menu: root.querySelector<HTMLElement>(
        `[data-action-editor-action-template-menu="${actionGroupId}"]`,
      ),
      select: actionTemplateSelect,
    });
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

export function createPersistCreatedActionGroup({
  applyLocalPreferenceUpdate,
  getPreferences,
  preferencesService,
}: {
  preferencesService: PetPreferencesOperations;
  applyLocalPreferenceUpdate: (
    update: () => Promise<PetPreferencesSubmitOutcome>,
  ) => Promise<PetPreferencesSubmitOutcome>;
  getPreferences: () => PetPreferences;
}): (
  actionGroupId: string,
  updateCreatedActionGroup: (
    createdActionGroup: PetActionEditorCreatedActionGroupInput,
  ) => PetActionEditorCreatedActionGroupInput,
) => Promise<PetPreferencesSubmitOutcome> | null {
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

  return (actionGroupId, updateCreatedActionGroup) => {
    const preferences = getPreferences();
    const nextCreatedActionGroups = preferences.createdActionGroups.map(
      (createdActionGroup) =>
        createdActionGroup.id === actionGroupId
          ? updateCreatedActionGroup(createdActionGroup)
          : createdActionGroup,
    );

    if (nextCreatedActionGroups === preferences.createdActionGroups) {
      return null;
    }

    return persistCreatedActionGroups(nextCreatedActionGroups);
  };
}

export function mountActionGroupAdvancedControls({
  actionGroup,
  container,
  title,
  root,
  actionEditorOncePreviewLifecycle,
  getAppearanceConfig,
  getPerformanceProfile,
  getPreferences,
  applyLocalPreferenceUpdate,
  preferencesService,
  persistCreatedActionGroup,
  toastController,
}: {
  actionGroup: PetActionEditorActionGroup;
  container: ParentNode;
  title: string;
  root: HTMLElement;
  actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
  getAppearanceConfig: () => PetAppearanceConfig;
  getPerformanceProfile?: () => PetPerformanceProfile;
  getPreferences: () => PetPreferences;
  applyLocalPreferenceUpdate: (
    update: () => Promise<PetPreferencesSubmitOutcome>,
  ) => Promise<PetPreferencesSubmitOutcome>;
  preferencesService: PetPreferencesOperations;
  persistCreatedActionGroup: (
    actionGroupId: string,
    updateCreatedActionGroup: (
      createdActionGroup: PetActionEditorCreatedActionGroupInput,
    ) => PetActionEditorCreatedActionGroupInput,
  ) => Promise<PetPreferencesSubmitOutcome> | null;
  toastController: PetConsoleToastController;
}): void {
  const durationInput = container.querySelector<HTMLInputElement>(
    `[data-action-editor-duration="${actionGroup.id}"]`,
  );
  const actionTemplateSelect = container.querySelector<HTMLSelectElement>(
    `[data-action-editor-action-template="${actionGroup.id}"]`,
  );

  if (!durationInput || !actionTemplateSelect) {
    return;
  }

  const persistActionGroupSettings = (): Promise<PetPreferencesSubmitOutcome> | null => {
    if (actionGroup.source === "user") {
      return persistCreatedActionGroup(actionGroup.id, (createdActionGroup) => ({
        ...createdActionGroup,
        durationMs: clampRestDurationMs(Number(durationInput.value)),
        selectedAppliedActionId: actionTemplateSelect.value || null,
      }));
    }

    return applyLocalPreferenceUpdate(() =>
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

  const syncPanel = (): void => {
    syncActionEditorActionGroupPanel({
      root,
      actionEditorOncePreviewLifecycle,
      appearanceConfig: getAppearanceConfig(),
      performanceProfile: getPerformanceProfile?.(),
      preferences: getPreferences(),
      actionGroupId: actionGroup.id,
    });
  };

  const persistDurationSettings = (): void => {
    readDurationInputMs();
    // syncPanel 必须等提交落地后再执行：异步提交窗口内 getPreferences() 仍是旧快照，
    // 立即回写会用 stale 值覆盖用户输入。
    void persistActionGroupSettings()?.then(() => syncPanel());
  };

  const persistSelectedAction = (): void => {
    void persistActionGroupSettings()?.then(() => syncPanel());
  };

  durationInput.addEventListener("input", persistDurationSettings);
  durationInput.addEventListener("change", () => {
    const nextDurationMs = readDurationInputMs();
    const shouldReportCorrection = pendingDurationCorrectionToast;
    pendingDurationCorrectionToast = false;

    if (
      !shouldReportCorrection &&
      nextDurationMs === lastCommittedDurationToastMs
    ) {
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
        actionTemplateSelect.selectedOptions[0]?.textContent?.trim() ?? title,
      tone: "success",
    });
  });
}
