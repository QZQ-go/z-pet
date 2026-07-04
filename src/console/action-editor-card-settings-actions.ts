import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import {
  createDefaultPetActionEditorSuiteActionGroups,
  type PetActionEditorActionGroup,
  type PetActionEditorCreatedActionGroupInput,
} from "../suite/pet-action-editor-model";
import {
  clampRestDurationMs,
  MAX_REST_DURATION_MS,
  MIN_REST_DURATION_MS,
  type PetPreferences,
  savePetPreferences,
} from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import {
  formatActionEditorActionSummaryMeta,
  resolveActionEditorActionGroupPanelState,
  type ActionEditorOncePreviewLifecycleController,
} from "./action-editor";
import type { PetConsoleToastController } from "./pet-console-toast";
import { formatDuration } from "./rendering";

export function syncActionEditorActionGroupPanel({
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

export function createPersistCreatedActionGroup({
  applyLocalPreferenceUpdate,
  getPreferences,
  preferencesStorage,
}: {
  applyLocalPreferenceUpdate: (
    update: () => PetPreferences,
  ) => PetPreferences;
  getPreferences: () => PetPreferences;
  preferencesStorage: Pick<Storage, "getItem" | "setItem">;
}): (
  actionGroupId: string,
  updateCreatedActionGroup: (
    createdActionGroup: PetActionEditorCreatedActionGroupInput,
  ) => PetActionEditorCreatedActionGroupInput,
) => void {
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

  return (actionGroupId, updateCreatedActionGroup): void => {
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
}

export function mountActionGroupAdvancedControls({
  actionGroup,
  container,
  title,
  root,
  actionEditorOncePreviewLifecycle,
  getAppearanceConfig,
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
  getPreferences: () => PetPreferences;
  applyLocalPreferenceUpdate: (
    update: () => PetPreferences,
  ) => PetPreferences;
  preferencesService: PetPreferencesService;
  persistCreatedActionGroup: (
    actionGroupId: string,
    updateCreatedActionGroup: (
      createdActionGroup: PetActionEditorCreatedActionGroupInput,
    ) => PetActionEditorCreatedActionGroupInput,
  ) => void;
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

  const syncPanel = (): void => {
    syncActionEditorActionGroupPanel({
      root,
      actionEditorOncePreviewLifecycle,
      appearanceConfig: getAppearanceConfig(),
      preferences: getPreferences(),
      actionGroupId: actionGroup.id,
    });
  };

  const persistDurationSettings = (): void => {
    readDurationInputMs();
    persistActionGroupSettings();
    syncPanel();
  };

  const persistSelectedAction = (): void => {
    persistActionGroupSettings();
    syncPanel();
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
