import type { PetActionEffectPreset } from './pet-motion-contract';
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { PetVisualSlot } from "../asset-store/pet-visual-slots";
import type { PetTriggerToken } from "../suite/pet-trigger-semantics";
import type { PetMode } from "./pet-state";
import type { PetIdleMotionStyle } from "./pet-idle-motion-style";

export const PET_STAGE_BASE_WIDTH_PX = 320;
export const PET_STAGE_BASE_HEIGHT_PX = 440;

export const PET_IDLE_REST_DELAY_MS = 10_000;
export const PET_IDLE_REST_DELAY_JITTER_MS = 2_000;
export const PET_REST_DURATION_MS = 5_000;
export const PET_REST_DURATION_JITTER_MS = 800;
export const PET_FEEDBACK_DURATION_MS = 2_000;

export interface PetTouchBouncePreferences {
  strengthPercent: number;
  durationMs: number;
}

export const DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES: Readonly<PetTouchBouncePreferences> = {
  strengthPercent: 100,
  durationMs: 260,
};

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

export type PetRuntimeFreeActivityMode = Extract<PetMode, "free-activity">;

export type PetRuntimeClickFeedbackMode = Extract<
  PetMode,
  "feedback-head-pat" | "feedback-shy" | "feedback-phone-call"
>;

export type PetRuntimeAvailableActionGroupMode = PetMode;

/** Any executable runtime mode; idle is a fallback anchor, not an action. */
export type PetRuntimeActionGroupMode = Exclude<PetMode, "idle">;

export type PetRuntimeFreeActivityDurationOverrides = Partial<
  Record<PetRuntimeFreeActivityMode, number>
>;
/** @deprecated compatibility alias */
export type PetRuntimeRestDurationOverrides = PetRuntimeFreeActivityDurationOverrides;
export type PetRuntimeClickFeedbackDurationOverrides = Partial<
  Record<PetRuntimeClickFeedbackMode, number>
>;

/**
 * Runtime-owned action-group DTO.  The editor model is deliberately not part
 * of this contract: authoring code must compile its read model into this
 * shape before it crosses into the runtime.
 */
export interface PetRuntimeClipRef {
  id: string;
  enabled: boolean;
}

export interface PetRuntimeActionGroupMaterial {
  id: string;
  clipRef?: PetRuntimeClipRef;
  assetRef?:
    | { type: "system"; assetId: string }
    | { type: "user"; assetId: string }
    | null;
  src: string | null;
  enabled: boolean;
  label?: string;
  isLegacySingleMaterial: boolean;
}

export interface PetRuntimeActionGroupMaterialPool {
  actionGroupId: string;
  coverMaterial: PetRuntimeActionGroupMaterial | null;
  enabledMaterials: PetRuntimeActionGroupMaterial[];
  materials: PetRuntimeActionGroupMaterial[];
  usesLegacySingleMaterial: boolean;
}

export interface PetRuntimeActionGroupVisual {
  src: string;
  hitTestSrc: string;
  assetKey: string;
}

/** Runtime diagnostics retained for preview and command rejection messages. */
export interface PetRuntimeActionGroupDiagnostics {
  [key: string]: unknown;
  selectedTemplateFailureReason: string | null;
  hasRuntimeAction: boolean;
  previewRuntimePlaybackType: "once" | "loop" | null;
  selectedAppliedActionLabel?: string | null;
}

export interface PetRuntimeActionGroup {
  id: string;
  /** Local suite identity. Standalone previews may have no installed suite. */
  suiteId?: string;
  slot: PetVisualSlot;
  editable: {
    durationMs: number;
    selectedAppliedActionId: string | null;
    imageSrc?: string;
  };
  materialPool: PetRuntimeActionGroupMaterialPool;
  resolvedVisual?: PetRuntimeActionGroupVisual;
  /** Compiled diagnostics; kept open for preview-only metadata. */
  summary: any;
  /** Legacy-compatible preview metadata; this is a runtime diagnostic only. */
  source?: "user";
}

export type PetRuntimeActionGroups = PetRuntimeActionGroup[];
export type PetRuntimeFreeActivityActionGroups = PetRuntimeActionGroup[];
export type PetRuntimeTriggerToken = Extract<
  PetTriggerToken,
  | "pet-click.head"
  | "pet-click.body"
  | "context-menu.feedback"
  | "pet-hover"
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

export type PetRuntimeMaterialSource =
  | "automatic" | "immediate" | "command" | "preview" | "presence"
  | "pet-click.head" | "pet-click.body" | "context-menu.feedback" | "pet-hover";

/** One draw, shared by the still and its optional clip. Eligibility is not playback. */
export type PetRuntimeMaterialSelection = {
  suiteId?: string;
  actionGroupId: string;
  materialId: string;
  source: PetRuntimeMaterialSource;
  /** Only the card's trusted, pixel-tested pointer path can set this. */
  userTouch?: true;
} & (
  | { kind: "clip-candidate"; clipRef: PetRuntimeClipRef }
  | { kind: "static"; clipRef?: PetRuntimeClipRef; reason: "unbound" | "disabled" | "source-not-eligible" }
);

export interface DecodedPetClipPage {
  /** The player closes the bitmap. The shared masks contain only valid cells. */
  readonly image: ImageBitmap;
  readonly masks: Uint8Array;
}

/** A version-bound, local capability. Package paths and manifests never reach the player. */
export interface PetClipDescription {
  readonly kind: "idle" | "flip";
  readonly width: number;
  readonly height: number;
  readonly alignment: Readonly<{ centerX: number; baselineY: number; scale: number }>;
  readonly fps: number;
  readonly frameCount: number;
  readonly columns: number;
  readonly rows: number;
  readonly pageCount: number;
  readPage(index: number, signal: AbortSignal): Promise<Blob>;
  decodePage(index: number, signal: AbortSignal): Promise<DecodedPetClipPage>;
}

export type PetClipUnavailableReason = "missing" | "idle-mismatch" | "read-failed" | "stale";
export type PetClipCandidate = Extract<PetRuntimeMaterialSelection, {kind: "clip-candidate"}>;

/** Snapshots are structured-cloneable. I/O is attached only after selection. */
export type PetRuntimeCompiledClip = Omit<PetClipDescription, "readPage" | "decodePage" | "pageCount"> & {
  readonly id: string;
  readonly idleSha256?: string;
  readonly entryIdleSha256?: string;
  readonly pages: readonly import("../asset-store/pet-clip-assets").PetClipPageSnapshot[];
};

export interface PetRuntimeClipSource {
  readonly revision: string;
  readonly suiteId: string;
  readonly idleSrc: string;
  readonly bindings: readonly { actionGroupId: string; materialId: string; clipId: string; slot: PetVisualSlot }[];
  readonly clips: readonly PetRuntimeCompiledClip[];
}

export type PetRuntimeClipResolution =
  | { ok: true; description: PetClipDescription; entryIdleMatch?: boolean }
  | { ok: false; reason: PetClipUnavailableReason };

export type PetRuntimePlaybackEvent = {
  playbackId: number;
  selection: PetRuntimeMaterialSelection;
  revision: string;
} & (
  | { type: "started" }
  /** Another trusted touch on the same input during this presentation. */
  | { type: "touch-repeat" }
  | {
      type: "visible";
      presentation: "clip" | "static";
      /** A cue preview can open on a frame other than the beginning. */
      atMs?: number;
      /** Painted clip duration or remaining time on a timed still, excluding entry. */
      durationMs?: number;
      reason?: PetClipUnavailableReason | "restricted";
    }
  | { type: "progress"; atMs: number }
  | { type: "finished"; outcome: "completed" | "failed" | "cancelled" }
);

export interface PetRuntimeTriggerBindingTarget {
  actionGroupId: string;
  actionToken: PetRuntimeActionGroupMode;
  // Compiled action-route facts: where the triggered action returns and,
  // for pool routes, which action groups the scheduler may choose from.
  completion?: { type: "return"; target: "idle" | "previous" };
  poolActionGroupIds?: readonly string[];
}

export interface PetRuntimeCapabilityDiagnostic {
  token: string;
  routeId?: string;
  status: "available" | "degraded" | "unavailable";
  reason?: string;
  skippedActionGroupIds?: readonly string[];
}

type OptionalPetRuntimeTriggerToken = "ai.presence.working" | "pet-hover";

export type PetRuntimeTriggerBindings = Record<
  Exclude<PetRuntimeTriggerToken, OptionalPetRuntimeTriggerToken>,
  PetRuntimeTriggerBindingTarget | null
> & Partial<Record<OptionalPetRuntimeTriggerToken, PetRuntimeTriggerBindingTarget | null>>;

/** Atomically committed runtime preferences, produced by the projection adapter. */
export interface PetRuntimeSnapshot {
  generation: number;
  clipSource?: PetRuntimeClipSource;
  idleMotionStyle?: PetIdleMotionStyle;
  schedulerConfig: PetSchedulerConfig;
  restDurationOverrides: PetRuntimeFreeActivityDurationOverrides;
  feedbackDurationOverrides: PetRuntimeClickFeedbackDurationOverrides;
  selectedAppliedActionIds: Partial<Record<PetMode, string | null>>;
  templateDefinitions: readonly import("./pet-action-template-registry").PetActionTemplateDefinitionV1[];
  triggerBindings: PetRuntimeTriggerBindings;
  capabilityDiagnostics: readonly PetRuntimeCapabilityDiagnostic[];
  actionGroups: PetRuntimeActionGroups;
  freeActivityActionGroups: PetRuntimeFreeActivityActionGroups;
  availableActionGroupModes: readonly PetRuntimeAvailableActionGroupMode[];
  availableActionCapabilities: readonly string[];
  dividerPercent: number;
  appearance: PetAppearanceConfig;
  touchBounce?: PetTouchBouncePreferences;
}

export interface PetRuntimeAnimationProjection {
  generation: number;
  actionId: string | null;
  actionGroupId?: string;
  selection?: PetRuntimeMaterialSelection;
  visualSlot: PetVisualSlot;
  fromVisualSlot: PetVisualSlot;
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
  | { type: "commit-snapshot"; snapshot: PetRuntimeSnapshot; touchBounceOnly?: true }
  | {
      type: "update-rest-duration-overrides";
      restDurationOverrides: PetRuntimeFreeActivityDurationOverrides;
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
  | { type: "update-available-action-capabilities"; availableActionCapabilities: readonly string[] }
  | { type: "request-free-activity" }
  /**
   * ZP-2026-0229: a quick reply owns the pet from its first bubble until the
   * last one closes. Random free activities leave now and neither automatic
   * nor immediate ones may start in between bubbles. The id is the reply
   * identity, so a late end from an older reply cannot release a newer one.
   */
  | { type: "begin-speech-playback"; playbackId: string; allowQuickActions?: boolean; allowPetClicks?: boolean }
  | { type: "end-speech-playback"; playbackId: string }
  | {
      type: "play-action-group";
      actionToken: PetRuntimeActionGroupMode;
      actionGroupId?: string;
      /** Invalid pins are rejected. A non-preview presence lease can fall back to a draw. */
      materialId?: string;
      previewPlaybackMode?: "once" | "loop";
      previewPresentation?: "clip" | "static";
      previewStartAtMs?: number;
      clipId?: string;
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
  visualSlot: PetVisualSlot;
  capabilityDiagnostics?: readonly PetRuntimeCapabilityDiagnostic[];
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
      reason:
        | "unavailable-action"
        | "unavailable-material"
        | "unsupported-command"
        | "action-not-active"
        | "speech-playback-not-active"
        | "stale-snapshot";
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
