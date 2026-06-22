import {
  getRequiredMotionDurationMsForPresets,
  PET_ACTION_EFFECT_PRESET_SEMANTICS,
  type PetActionEffectPreset,
} from "../runtime/pet-motion-contract";

const ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS = 4000;

export interface ActionEditorOncePreviewLifecycleController {
  arm(): void;
  clear(): void;
}

function setActionEditorPreviewActionState(preview: HTMLElement): void {
  const actionId = preview.dataset.actionEditorPreviewActionId;

  if (!actionId) {
    return;
  }

  preview.dataset.actionEditorRuntimePreview = "action";
  preview.dataset.petAppliedActionId = actionId;
  preview.dataset.petPlaybackMode = "once";

  const effectPresets = preview.dataset.actionEditorPreviewEffectPresets;
  if (effectPresets && effectPresets.trim().length > 0) {
    preview.dataset.petEffectPresets = effectPresets;
  } else {
    delete preview.dataset.petEffectPresets;
  }

  preview
    .closest<HTMLElement>("[data-action-editor-preview-stage]")
    ?.setAttribute("data-action-editor-preview-stage", "runtime-action");
}

function setActionEditorPreviewIdleState(preview: HTMLElement): void {
  preview.dataset.actionEditorRuntimePreview = "idle";
  delete preview.dataset.petAppliedActionId;
  delete preview.dataset.petPlaybackMode;
  delete preview.dataset.petEffectPresets;
  preview
    .closest<HTMLElement>("[data-action-editor-preview-stage]")
    ?.setAttribute("data-action-editor-preview-stage", "runtime-idle");
}

function parseActionEditorPreviewEffectPresets(
  effectPresets: string | undefined,
): PetActionEffectPreset[] {
  if (!effectPresets) {
    return [];
  }

  return effectPresets
    .split(/\s+/u)
    .filter(
      (preset): preset is PetActionEffectPreset =>
        preset in PET_ACTION_EFFECT_PRESET_SEMANTICS,
    );
}

function getActionEditorPreviewOnceDurationMs(preview: HTMLElement): number {
  return Math.max(
    1,
    getRequiredMotionDurationMsForPresets(
      parseActionEditorPreviewEffectPresets(
        preview.dataset.actionEditorPreviewEffectPresets,
      ),
    ),
  );
}

export function createActionEditorOncePreviewLifecycleController(
  root: HTMLElement,
): ActionEditorOncePreviewLifecycleController {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const armedPreviews = new Set<HTMLElement>();

  const clear = (): void => {
    timers.forEach((timerId) => {
      clearTimeout(timerId);
    });
    timers.clear();
    armedPreviews.clear();
  };

  const scheduleCycle = (preview: HTMLElement): void => {
    if (armedPreviews.has(preview)) {
      return;
    }

    armedPreviews.add(preview);

    if (!root.contains(preview)) {
      armedPreviews.delete(preview);
      return;
    }

    const onceDurationMs = getActionEditorPreviewOnceDurationMs(preview);
    const actionTimerId = setTimeout(() => {
      timers.delete(actionTimerId);

      if (!root.contains(preview)) {
        armedPreviews.delete(preview);
        return;
      }

      setActionEditorPreviewIdleState(preview);

      const idleHoldMs = Math.max(
        0,
        ACTION_EDITOR_ONCE_PREVIEW_CYCLE_DURATION_MS - onceDurationMs,
      );
      const restartTimerId = setTimeout(() => {
        timers.delete(restartTimerId);

        if (!root.contains(preview)) {
          armedPreviews.delete(preview);
          return;
        }

        setActionEditorPreviewActionState(preview);
        armedPreviews.delete(preview);
        scheduleCycle(preview);
      }, idleHoldMs);

      timers.add(restartTimerId);
    }, onceDurationMs);

    timers.add(actionTimerId);
  };

  return {
    arm() {
      Array.from(
        root.querySelectorAll<HTMLElement>(
          '[data-action-editor-runtime-preview="action"][data-pet-playback-mode="once"][data-action-editor-preview-action-id]',
        ),
      ).forEach((preview) => {
        scheduleCycle(preview);
      });
    },
    clear,
  };
}
