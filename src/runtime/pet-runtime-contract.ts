import type { PetActionEffectPreset } from './pet-motion-contract';
import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetTriggerToken } from "../state/pet-trigger-bindings";
import type { PetMode } from "./pet-state";

export const PET_IDLE_REST_DELAY_MS = 20_000;
export const PET_IDLE_REST_DELAY_JITTER_MS = 2_000;
export const PET_REST_DURATION_MS = 5_000;
export const PET_REST_DURATION_JITTER_MS = 800;
export const PET_FEEDBACK_DURATION_MS = 2_000;
// Presence follows its owner; only a missing heartbeat should expire it.
export const PET_PRESENCE_LEASE_TIMEOUT_MS = 120_000;
export const PET_PRESENCE_HEARTBEAT_INTERVAL_MS = 15_000;
export const PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS = 1_000;

export const PET_FLIP_TRANSITION_MS = 680;
export const PET_FLIP_TRANSITION_CLASS = "pet-card--flipping";
export const PET_FLIP_TO_WORKING_CLASS = "pet-card--flipping-to-working";
export const PET_FLIP_TO_IDLE_CLASS = "pet-card--flipping-to-idle";

export interface PetRuntimeRestConfig {
  idleRestDelayMs: number;
  idleRestDelayJitterMs: number;
  restDurationMs: number;
  restDurationJitterMs: number;
}

export interface PetSchedulerConfig {
  freeActivityDelayMs: number;
  freeActivityDelayJitterMs: number;
}

export const DEFAULT_PET_REST_CONFIG: PetRuntimeRestConfig = {
  idleRestDelayMs: PET_IDLE_REST_DELAY_MS,
  idleRestDelayJitterMs: PET_IDLE_REST_DELAY_JITTER_MS,
  restDurationMs: PET_REST_DURATION_MS,
  restDurationJitterMs: PET_REST_DURATION_JITTER_MS,
};

export const DEFAULT_PET_SCHEDULER_CONFIG: PetSchedulerConfig = {
  freeActivityDelayMs: PET_IDLE_REST_DELAY_MS,
  freeActivityDelayJitterMs: PET_IDLE_REST_DELAY_JITTER_MS,
};

export type PetRuntimeRestMode = Extract<
  PetMode,
  "rest-phone" | "rest-tiptoe" | "rest-popsicle" | "rest-looking"
>;

export type PetRuntimeClickFeedbackMode = Extract<
  PetMode,
  "feedback-head-pat" | "feedback-shy" | "feedback-phone-call"
>;

export type PetRuntimeAvailableActionGroupMode = PetMode;

export type PetRuntimeActionGroupMode = Extract<
  PetMode,
  | "working"
  | "feedback-head-pat"
  | "feedback-shy"
  | "feedback-phone-call"
  | "feedback-thinking"
  | "rest-phone"
  | "rest-tiptoe"
  | "rest-popsicle"
  | "rest-looking"
  | "expression"
  | "expression-singing"
  | "expression-crying"
  | "expression-angry"
  | "expression-happy"
  | "expression-sleepy"
  | "expression-smug"
  | "expression-confused"
>;

export type PetRuntimeRestDurationOverrides = Partial<
  Record<PetRuntimeRestMode, number>
>;
export type PetRuntimeClickFeedbackDurationOverrides = Partial<
  Record<PetRuntimeClickFeedbackMode, number>
>;
export type PetRuntimeActionGroups = PetActionEditorActionGroup[];
export type PetRuntimeFreeActivityActionGroups = PetActionEditorActionGroup[];
export type PetRuntimeTriggerToken = Extract<
  PetTriggerToken,
  | "pet-click.head"
  | "pet-click.body"
  | "context-menu.feedback"
  | "scheduler.free-activity"
  | "ai.action.expression"
  | "ai.action.expression-singing"
  | "ai.action.expression-crying"
  | "ai.action.expression-angry"
  | "ai.action.expression-happy"
  | "ai.action.expression-sleepy"
  | "ai.action.expression-smug"
  | "ai.action.expression-confused"
  | "ai.expression.happy"
  | "ai.expression.shy"
  | "ai.presence.thinking"
  | "ai.presence.working"
>;
export interface PetRuntimeTriggerBindingTarget {
  actionGroupId: string;
  actionToken: PetRuntimeActionGroupMode;
  // Compiled action-route facts: where the triggered action returns and,
  // for pool routes, which action groups the scheduler may choose from.
  completion?: { type: "return"; target: "idle" | "previous" };
  poolActionGroupIds?: string[];
}

export type PetRuntimeTriggerBindings = Record<
  Exclude<PetRuntimeTriggerToken, "ai.presence.working">,
  PetRuntimeTriggerBindingTarget | null
> & Partial<Record<"ai.presence.working", PetRuntimeTriggerBindingTarget | null>>;

export interface PetRuntimeAnimationProjection {
  generation: number;
  actionId: string | null;
  actionGroupId?: string;
  visualSlot: PetMode;
  fromVisualSlot: PetMode;
  frontSrc: string;
  backSrc: string;
  playbackMode: "once" | "loop" | null;
  durationMs: number | null;
  effectPresets: readonly PetActionEffectPreset[];
  transition: "static" | "flip";
  returnTarget: PetMode | null;
}

export type PetRuntimeCommand =
  | { type: "set-interactive"; interactive: boolean }
  | { type: "refresh-interactivity" }
  | { type: "interrupt-rest-cycle" }
  | { type: "refresh-rest-cycle" }
  | { type: "toggle-working" }
  | { type: "open-context-menu-pose" }
  | { type: "close-context-menu-pose"; delayMs: number }
  | { type: "update-scheduler-config"; schedulerConfig: PetSchedulerConfig }
  | {
      type: "update-rest-duration-overrides";
      restDurationOverrides: PetRuntimeRestDurationOverrides;
    }
  | {
      type: "update-feedback-duration-overrides";
      feedbackDurationOverrides: PetRuntimeClickFeedbackDurationOverrides;
    }
  | {
      type: "update-selected-applied-actions";
      selectedAppliedActionIds: Partial<Record<PetMode, string | null>>;
    }
  | {
      type: "update-trigger-bindings";
      triggerBindings: PetRuntimeTriggerBindings;
    }
  | {
      type: "update-action-groups";
      actionGroups: PetRuntimeActionGroups;
      templateDefinitions?: readonly import("./pet-action-template-registry").PetActionTemplateDefinitionV1[];
    }
  | {
      type: "update-free-activity-action-groups";
      freeActivityActionGroups: PetRuntimeFreeActivityActionGroups;
    }
  | {
      type: "update-available-action-group-modes";
      availableActionGroupModes: readonly PetRuntimeAvailableActionGroupMode[];
    }
  | {
      type: "play-action-group";
      actionToken: PetRuntimeActionGroupMode;
      actionGroupId?: string;
      previewPlaybackMode?: "once" | "loop";
      presenceLeaseId?: string;
      completion?: PetRuntimeTriggerBindingTarget["completion"];
    }
  | {
      type: "stop-action-group";
      actionToken: PetRuntimeActionGroupMode;
      actionGroupId?: string;
      presenceLeaseId?: string;
    }
  | {
      type: "renew-action-group-presence";
      actionToken: PetRuntimeActionGroupMode;
      actionGroupId?: string;
      presenceLeaseId: string;
    }
  | { type: "update-divider-percent"; dividerPercent: number }
  | { type: "update-appearance"; appearance: PetAppearanceConfig };

export type PetRuntimeDiagnosticAssetSrcKind =
  | "system"
  | "user"
  | "app-data"
  | "unknown";

export interface PetRuntimeDiagnosticSnapshot {
  mode: PetMode;
  visualSlot: PetMode;
  actionToken?: PetRuntimeActionGroupMode;
  actionGroupId?: string;
  appliedActionId?: string;
  assetKey?: string;
  assetSrcKind?: PetRuntimeDiagnosticAssetSrcKind;
  updatedAt: string;
}

export type PetRuntimeCommandResult =
  | {
      status: "accepted";
      mode: PetMode;
      actionToken?: PetRuntimeActionGroupMode;
      actionGroupId?: string;
      snapshot: PetRuntimeDiagnosticSnapshot;
    }
  | {
      status: "ignored";
      reason: "unavailable-action" | "unsupported-command" | "action-not-active";
      mode: PetMode;
      actionToken?: PetRuntimeActionGroupMode;
      actionGroupId?: string;
      snapshot: PetRuntimeDiagnosticSnapshot;
    }
  | {
      status: "failed";
      reason: string;
      mode: PetMode;
      actionToken?: PetRuntimeActionGroupMode;
      actionGroupId?: string;
      snapshot?: PetRuntimeDiagnosticSnapshot;
    };
