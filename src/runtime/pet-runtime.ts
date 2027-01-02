import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { isPetClickSource, resolvePetFeedbackTarget } from "./pet-feedback-target";
import { getAppliedPetActionForMode } from "./pet-applied-actions";
import { createPetHover } from "./pet-hover";
import { createPetTouchBounce } from "./pet-touch-bounce";
import type { PetHitTestArgs, PetHitTester } from "./pet-hit-test";
import { createPetMaterialPlayback } from "./pet-material-playback";
import {
  createPetImageManager,
  type PetResolvedAppearanceSnapshot,
} from "../asset-store/pet-image-manager";
import { createPetMotionLifecycle, resolveAppliedActionMotionDurationMs } from "./pet-motion-lifecycle";
import { filterPetActionEffectPresets } from "./pet-motion-contract";
import { createPetIdleAnimationDriver, type PetIdleAnimationRenderer } from "./pet-idle-animation-driver";
import {
  emitIdleBreathingExperimentEvent,
  readIdleBreathingExperiment,
  sampleIdleBreathingExperiment,
} from "./pet-idle-breathing-experiment";
import {
  normalizePetIdleMotionStyle,
  resolvePetIdleAnimationPolicy,
  type PetIdleMotionStyle,
} from "./pet-idle-motion-style";
import {
  createPetOrchestrator,
  type PetTransitionPlan,
} from "./pet-orchestrator";
import {
  clampDividerPercent,
  DEFAULT_DIVIDER_PERCENT,
} from "../state/pet-preferences";
import {
  DEFAULT_PET_SCHEDULER_CONFIG,
  DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES,
  type PetTouchBouncePreferences,
  PET_FEEDBACK_DURATION_MS,
  PET_PRESENCE_LEASE_TIMEOUT_MS,
  type PetRuntimeAvailableActionGroupMode,
  type PetRuntimeActionGroups,
  type PetRuntimeClickFeedbackDurationOverrides,
  type PetRuntimeClickFeedbackMode,
  type PetRuntimeActionGroupMode,
  type PetRuntimeCapabilityDiagnostic,
  type PetRuntimeAnimationProjection,
  type PetRuntimeCommand,
  type PetRuntimeCommandResult,
  type PetRuntimeDiagnosticAssetSrcKind,
  type PetRuntimeDiagnosticSnapshot,
  type PetRuntimeFreeActivityActionGroups,
  type PetRuntimeRestConfig,
  type PetRuntimeFreeActivityDurationOverrides,
  type PetSchedulerConfig,
  type PetRuntimeTriggerBindingTarget,
  type PetRuntimeTriggerBindings,
  type PetRuntimeTriggerToken,
  type PetRuntimeActionGroup,
  type PetRuntimeSnapshot,
  type PetRuntimeClipSource,
  type PetRuntimeMaterialSource,
  type PetRuntimePlaybackEvent,
} from "./pet-runtime-contract";
import type { PetVisualSlot } from "../asset-store/pet-visual-slots";
import {
  DEFAULT_PET_PERFORMANCE_PROFILE,
  type PetPerformanceProfile,
} from "./pet-performance-profile";
import { createPetRuntimeRenderer, type PreparedPetPresentation } from "./pet-runtime-renderer";
import { createPetRuntimeMaterialSelector, type SelectedPetRuntimeActionGroup } from "./pet-runtime-material-selector";
import {
  createPetScheduler,
  type PetSchedulerFreeActivityCandidate,
} from "./pet-scheduler";
import {
  getPetModeClass,
  isFreeActivityMode,
  isTemporaryMode,
  type PetMode,
  type PetState,
} from "./pet-state";
import type { PetActionTemplateDefinitionV1 } from "./pet-action-template-registry";

interface PetRuntimeWindowController {
  setInteractive(interactive: boolean): Promise<void>;
  getCursorPosition(): Promise<{ x: number; y: number; space?: "logical" } | null>;
  getWindowOuterPosition(): Promise<{ x: number; y: number } | null>;
  getScaleFactor(options?: { requireNative?: boolean }): Promise<number>;
}

interface PetRuntimeControlSurface {
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  isResizeEditing(): boolean;
  consumeSuppressedClick(): boolean;
  isResizeInteractiveAt?(pointer: {
    x: number;
    y: number;
    cursorInsidePet: boolean;
  }): boolean;
  syncPointerProtection(pointer: {
    x: number;
    y: number;
    cursorInsidePet: boolean;
  }): void;
  isInteractiveOverlayAt?(point: { x: number; y: number }): boolean;
  sampleHoverQuickActions?(sample: { x: number; y: number; insidePet: boolean; eligible: boolean }): void;
  cancelHoverQuickActions?(blockUntilPointerExit?: boolean): void;
  disposeHoverQuickActions?(): void;
  canShowHoverQuickActions?(): boolean;
}

export interface CreatePetRuntimeOptions {
  stage: HTMLElement;
  card: HTMLElement;
  image?: HTMLImageElement;
  frontFace?: HTMLElement;
  backFace?: HTMLElement;
  controlSurface: PetRuntimeControlSurface;
  hitTester: PetHitTester;
  windowController: PetRuntimeWindowController;
  state: PetState;
  appearance?: PetAppearanceConfig;
  imageManager?: Pick<
    ReturnType<typeof createPetImageManager>,
    "updateAppearance" | "resolveSnapshot"
  >;
  restConfig?: PetRuntimeRestConfig;
  schedulerConfig?: PetSchedulerConfig;
  restDurationOverrides?: PetRuntimeFreeActivityDurationOverrides;
  feedbackDurationOverrides?: PetRuntimeClickFeedbackDurationOverrides;
  selectedAppliedActionIds?: Partial<Record<PetMode, string | null>>;
  templateDefinitions?: readonly PetActionTemplateDefinitionV1[];
  triggerBindings?: PetRuntimeTriggerBindings;
  actionGroups?: PetRuntimeActionGroup[];
  freeActivityActionGroups?: PetRuntimeActionGroup[];
  availableActionGroupModes?: readonly PetRuntimeAvailableActionGroupMode[];
  availableActionCapabilities?: readonly string[];
  dividerPercent?: number;
  touchBounce?: PetTouchBouncePreferences;
  enableCardClickFeedback?: boolean;
  /** Opt in on the main WebView only, never in the chat stage or editor preview. */
  enableHover?: boolean;
  clipSource?: PetRuntimeClipSource;
  enableClips?: boolean;
  onPlaybackEvent?: (event: PetRuntimePlaybackEvent) => void;
  performanceProfile?: PetPerformanceProfile;
  resolveIdleAnimationRenderer?: (profile: PetPerformanceProfile) => PetIdleAnimationRenderer;
  idleMotionStyle?: PetIdleMotionStyle;
  onModeChanged?: (mode: PetMode) => void;
  onAnimationProjectionChanged?: (projection: PetRuntimeAnimationProjection) => void;
  onVisualTransitionComplete?: (mode: PetMode) => void;
  random?: () => number;
}

function areSchedulerConfigsEqual(
  left: PetSchedulerConfig,
  right: PetSchedulerConfig,
): boolean {
  return left.freeActivityDelayMs === right.freeActivityDelayMs
    && left.freeActivityDelayJitterMs === right.freeActivityDelayJitterMs;
}

export interface PetRuntime {
  attach(): void;
  detach(): void;
  dispatch(command: PetRuntimeCommand): Promise<PetRuntimeCommandResult>;
  dispatchClickAtPoint(point: { x: number; y: number }): Promise<PetRuntimeCommandResult>;
  /** Only a visible, explicitly requested authoring preview has a scrubber. */
  getPreviewClip(): Pick<PreparedPetPresentation["player"], "seek" | "pause" | "resume"> | undefined;
  getAnimationProjection(): PetRuntimeAnimationProjection;
  getDiagnosticSnapshot(): PetRuntimeDiagnosticSnapshot;
  /** Read-only capability vocabulary for chat/AI adapters. */
  getAvailableActionCapabilities(): readonly string[];
  isActionCapabilityAvailable(capability: string): boolean;
  setPerformanceProfile(profile: PetPerformanceProfile): void;
  setIdleAnimationRendererForExperiment(renderer: PetIdleAnimationRenderer): void;
  setIdleMotionStyle(style: PetIdleMotionStyle | undefined): void;
  setRenderingActive(active: boolean): void;
  enableCursorWindowGeometryCache(): void;
  invalidateCursorWindowGeometry(): void;
	syncInteractivityFromCursor(point?: { x: number; y: number }): Promise<void>;
}

export function createPetRuntime({
  stage,
  card,
  image,
  frontFace,
  backFace,
  controlSurface,
  hitTester,
  windowController,
  state: initialState,
  appearance,
  imageManager: providedImageManager,
  restConfig: initialRestConfig,
  schedulerConfig: providedSchedulerConfig,
  restDurationOverrides: initialRestDurationOverrides = {},
  feedbackDurationOverrides: initialFeedbackDurationOverrides = {},
  selectedAppliedActionIds: initialSelectedAppliedActionIds = {},
  templateDefinitions: initialTemplateDefinitions = [],
  triggerBindings: initialTriggerBindings,
  actionGroups: initialActionGroups,
  freeActivityActionGroups: initialFreeActivityActionGroups,
  availableActionGroupModes: initialAvailableActionGroupModes,
  availableActionCapabilities: initialAvailableActionCapabilities = [],
  dividerPercent: initialDividerPercent = DEFAULT_DIVIDER_PERCENT,
  touchBounce: initialTouchBounce = DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES,
  enableCardClickFeedback = true,
  enableHover = false,
  clipSource,
  enableClips = true,
  onPlaybackEvent,
  performanceProfile = DEFAULT_PET_PERFORMANCE_PROFILE,
  resolveIdleAnimationRenderer,
  idleMotionStyle,
  onModeChanged,
  onAnimationProjectionChanged,
  onVisualTransitionComplete,
  random = Math.random,
}: CreatePetRuntimeOptions): PetRuntime {
  let state = initialState;
  const initialSchedulerConfig = providedSchedulerConfig ?? {
    freeActivityDelayMs:
      initialRestConfig?.idleRestDelayMs ??
      DEFAULT_PET_SCHEDULER_CONFIG.freeActivityDelayMs,
    freeActivityDelayJitterMs:
      initialRestConfig?.idleRestDelayJitterMs ??
      DEFAULT_PET_SCHEDULER_CONFIG.freeActivityDelayJitterMs,
  };
  let committedSchedulerConfig = { ...initialSchedulerConfig };
  let isInteractive: boolean | null = null;
  let overlayHovered = false;
  let interactivityRequest = 0;
  let cacheCursorWindowGeometry = false;
  let cursorWindowGeometry: { x: number; y: number; scaleFactor: number } | null = null;
  let attached = false;
  let renderingActive = true;
  let interactiveStateOperation: Promise<void> = Promise.resolve();
  let feedbackReturnTimeoutId: number | null = null;
  let activePreviewPlaybackMode: "once" | "loop" | null = null;
  const legacyGroupSelectionOverrides = new Map<string, string | null>();
  let contextMenuPoseReturnTimeoutId: number | null = null;
  let dividerPercent = clampDividerPercent(initialDividerPercent);
  let touchBounce = initialTouchBounce;
  const touchFeedback = createPetTouchBounce(card);
  let restDurationOverrides = { ...initialRestDurationOverrides };
  let feedbackDurationOverrides = { ...initialFeedbackDurationOverrides };
  let actionGroups: PetRuntimeActionGroups = [
    ...(initialActionGroups ?? initialFreeActivityActionGroups ?? []),
  ];
  let hasActionGroupCatalog = initialActionGroups !== undefined || initialFreeActivityActionGroups !== undefined;
  let freeActivityActionGroups = [...(initialFreeActivityActionGroups ?? [])];
  let selectedAppliedActionIds = { ...initialSelectedAppliedActionIds };
  let templateDefinitions = [...initialTemplateDefinitions];
  let triggerBindings = createRuntimeTriggerBindings(initialTriggerBindings);
  let capabilityDiagnostics: readonly PetRuntimeCapabilityDiagnostic[] = [];
  let availableActionGroupModes = initialAvailableActionGroupModes
    ? createAvailableActionGroupModeSet(initialAvailableActionGroupModes)
    : null;
  let availableActionCapabilities = new Set(initialAvailableActionCapabilities);
  let activeRuntimeActionGroup: SelectedPetRuntimeActionGroup | null = null;
  let activeRuntimeActionToken: PetRuntimeActionGroupMode | null = null;
  let activeRuntimeActionGroupId: string | undefined;
  // Several triggers may share a free-activity group. Its slot alone cannot
  // identify who owns the return clock, even for legacy groups without a draw.
  let activeActionSource: PetRuntimeMaterialSource | undefined;
  // A group can be cleared before the orchestrator emits its return plan.
  // Keep the exact rendered material for that one transition so the flip and
  // hit-test never fall back to a slot default.
  let pendingTransitionSourceSnapshot: PetResolvedAppearanceSnapshot | null = null;
  let activePresenceLeaseId: string | undefined;
  // ZP-2026-0229: the quick reply that currently owns the pet's pose and
  // pauses the free activity cycle; keyed by reply identity.
  let speech: Extract<PetRuntimeCommand, { type: "begin-speech-playback" }> | undefined;
  let browserPointer: { x: number; y: number } | undefined;
  let committedSnapshotGeneration = -1;
  let animationGeneration = 0;
  const selectMaterial = createPetRuntimeMaterialSelector(random);
  let lastVisualSlot: PetVisualSlot = initialState.mode as PetVisualSlot;
  let lastDiagnosticSnapshot: PetRuntimeDiagnosticSnapshot;
  let activeClickFeedbackTimer: {
    mode: PetRuntimeClickFeedbackMode;
    startedAtMs: number;
  } | null = null;
  const imageManager =
    providedImageManager ??
    (appearance ? createPetImageManager({ appearance }) : null);
  const orchestrator = createPetOrchestrator({
    initialMode: initialState.mode,
    selectedAppliedActionIds: initialSelectedAppliedActionIds,
    templateDefinitions,
  });
  let renderedAppliedAction = orchestrator.getCurrentAppliedAction();
  let renderer: ReturnType<typeof createPetRuntimeRenderer>;
  let activePerformanceProfile = performanceProfile;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let waitingForVisibility = false;
  let idleAnimationRendererOverride: PetIdleAnimationRenderer | undefined;
  let activeIdleMotionStyle = normalizePetIdleMotionStyle(idleMotionStyle);
  const idleBreathingExperiment = readIdleBreathingExperiment(stage);
  let stopIdleBreathingSample: (() => void) | undefined;
  const idleAnimationDriver = createPetIdleAnimationDriver({
    stage,
    policy: resolvePetIdleAnimationPolicy(
      performanceProfile.idleAnimation,
      activeIdleMotionStyle,
      idleBreathingExperiment?.targetFps,
    ),
    experiment: idleBreathingExperiment?.mode,
    preferredRenderer: resolveIdleAnimationRenderer?.(performanceProfile),
    onExperimentEvent: idleBreathingExperiment
      ? (event) => emitIdleBreathingExperimentEvent(stage, event)
      : undefined,
  });

  function setIdleMotionStyle(style: PetIdleMotionStyle | undefined): void {
    const nextStyle = normalizePetIdleMotionStyle(style);
    if (nextStyle === activeIdleMotionStyle) return;
    activeIdleMotionStyle = nextStyle;
    idleAnimationDriver.setPolicy(
      resolvePetIdleAnimationPolicy(
        activePerformanceProfile.idleAnimation,
        activeIdleMotionStyle,
        idleBreathingExperiment?.targetFps,
      ),
    );
  }

  function resolveCurrentVisualSlot(
    mode: PetMode = state.mode,
    fallback?: PetVisualSlot,
  ): PetVisualSlot {
    if (mode === "free-activity") {
      return activeRuntimeActionGroup?.slot ??
        (mode === state.mode ? lastVisualSlot : fallback ?? ("free-activity" as PetVisualSlot));
    }
    return fallback ?? (mode as PetVisualSlot);
  }

  function resolveSnapshot(
    slot: PetVisualSlot = resolveCurrentVisualSlot(),
  ): PetResolvedAppearanceSnapshot | null {
    if (playback.hasClip && slot === activeRuntimeActionGroup?.slot) {
      // The card stays on its idle art underneath the canvas. Never assign
      // the representative still to an incoming or outgoing clip face.
      return imageManager?.resolveSnapshot("idle") ?? null;
    }
    const activeActionGroup = activeRuntimeActionGroup;
    const activeVisual = activeActionGroup?.resolvedVisual;
    const matchesActiveAction = activeRuntimeActionToken === "free-activity"
      ? activeActionGroup?.slot === slot && state.mode === "free-activity"
      : activeActionGroup?.slot === slot && state.mode === slot;

    if (
      activeActionGroup &&
      activeVisual &&
      matchesActiveAction
    ) {
      return {
        slot,
        assetKey: activeVisual.assetKey,
        src: activeVisual.src,
        hitTestSrc: activeVisual.hitTestSrc,
      };
    }

    if (!imageManager) {
      return null;
    }

    return imageManager.resolveSnapshot(slot) ?? null;
  }

  function classifyDiagnosticAssetSrcKind(
    src: string | undefined,
  ): PetRuntimeDiagnosticAssetSrcKind {
    if (!src) {
      return "unknown";
    }

    if (
      src.startsWith("app-data:") ||
      src.startsWith("asset://") ||
      src.startsWith("tauri://")
    ) {
      return "app-data";
    }

    if (src.startsWith("data:") || src.startsWith("blob:")) {
      return "user";
    }

    if (src.startsWith("/") || src.startsWith("./") || src.startsWith("../")) {
      return "system";
    }

    return "unknown";
  }

  function createDiagnosticSnapshot(
    visualSlot: PetVisualSlot = lastVisualSlot,
  ): PetRuntimeDiagnosticSnapshot {
    const snapshot = resolveSnapshot(visualSlot);

    return {
      mode: state.mode,
      visualSlot,
      ...(capabilityDiagnostics.length > 0
        ? { capabilityDiagnostics: capabilityDiagnostics.map((diagnostic) => ({
            ...diagnostic,
            ...(diagnostic.skippedActionGroupIds
              ? { skippedActionGroupIds: [...diagnostic.skippedActionGroupIds] }
              : {}),
          })) }
        : {}),
      ...(activeRuntimeActionToken
        ? {
            actionToken: activeRuntimeActionToken,
            ...(activeRuntimeActionGroupId
              ? { actionGroupId: activeRuntimeActionGroupId }
              : {}),
          }
        : {}),
      ...(renderedAppliedAction?.reviewActionId
        ? { appliedActionId: renderedAppliedAction.reviewActionId }
        : {}),
      ...(snapshot
        ? {
            assetKey: snapshot.assetKey,
            assetSrcKind: classifyDiagnosticAssetSrcKind(snapshot.src),
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  function updateDiagnosticSnapshot(visualSlot: PetVisualSlot = lastVisualSlot): void {
    lastVisualSlot = visualSlot;
    lastDiagnosticSnapshot = createDiagnosticSnapshot(visualSlot);
  }

  function createAcceptedCommandResult(
    input: {
      actionToken?: PetRuntimeActionGroupMode;
      actionGroupId?: string;
    } = {},
  ): PetRuntimeCommandResult {
    return {
      status: "accepted",
      mode: state.mode,
      ...input,
      snapshot: lastDiagnosticSnapshot,
    };
  }

  function createIgnoredCommandResult(input: {
    reason: Extract<PetRuntimeCommandResult, { status: "ignored" }>["reason"];
    actionToken?: PetRuntimeActionGroupMode;
    actionGroupId?: string;
  }): PetRuntimeCommandResult {
    return {
      status: "ignored",
      mode: state.mode,
      ...input,
      snapshot: lastDiagnosticSnapshot,
    };
  }

  function clearActiveRuntimeActionGroup(): void {
    playback.finish();
    if (activeRuntimeActionGroup?.resolvedVisual) {
      pendingTransitionSourceSnapshot = {
        slot: activeRuntimeActionGroup.slot,
        ...activeRuntimeActionGroup.resolvedVisual,
      };
    }
    activeRuntimeActionGroup = null;
    activeRuntimeActionToken = null;
    activeRuntimeActionGroupId = undefined;
    activeActionSource = undefined;
    activePresenceLeaseId = undefined;
    activePreviewPlaybackMode = null;
  }

  function setActiveRuntimeActionGroup(
    actionToken: PetRuntimeActionGroupMode,
    actionGroup: SelectedPetRuntimeActionGroup | null,
    source: PetRuntimeMaterialSource,
    actionGroupId?: string,
  ): void {
    if (activeRuntimeActionGroup?.resolvedVisual) {
      pendingTransitionSourceSnapshot = {
        slot: activeRuntimeActionGroup.slot,
        ...activeRuntimeActionGroup.resolvedVisual,
      };
    }
    playback.finish();
    activePreviewPlaybackMode = null;
    activeRuntimeActionToken = actionToken;
    activeActionSource = source;
    activePresenceLeaseId = undefined;
    activeRuntimeActionGroup = actionGroup;
    activeRuntimeActionGroupId = activeRuntimeActionGroup?.id ?? actionGroupId;
  }

  function hasExternalReturnOwner(): boolean {
    return activeActionSource !== undefined && activeActionSource !== "automatic" && activeActionSource !== "immediate";
  }

  function resolveActiveAppliedActionId(): string | null | undefined {
    const group = activeRuntimeActionGroup;
    if (!group) return undefined;
    return legacyGroupSelectionOverrides.has(group.id)
      ? legacyGroupSelectionOverrides.get(group.id)
      : group.summary.runtimeSelectedAppliedActionId;
  }

  function isActiveRuntimeActionGroupMatch(input: {
    actionToken: PetRuntimeActionGroupMode;
    actionGroupId?: string;
    presenceLeaseId?: string;
  }): boolean {
    if (input.presenceLeaseId !== undefined && input.presenceLeaseId !== activePresenceLeaseId) {
      return false;
    }
    if (activeRuntimeActionToken !== input.actionToken) {
      return false;
    }

    if (input.actionGroupId === undefined) {
      return true;
    }

    return activeRuntimeActionGroupId === input.actionGroupId;
  }

  function returnActiveActionGroupToIdle(): void {
    clearFeedbackReturnTimeout();
    clearContextMenuPoseReturnTimeout();
    clearActiveRuntimeActionGroup();
    scheduler.interrupt();
    applyTransitionPlan(
      orchestrator.handleIntent({ type: "scheduler-return" }),
    );
    scheduler.refresh();
  }

  function releaseRemovedActionGroup(): void {
    const active = activeRuntimeActionGroup;
    if (!active || actionGroups.some(group => group.suiteId === active.suiteId
      && group.id === active.id && group.slot === active.slot)) return;
    // Dropping the group alone would orphan a click timer or leave a menu
    // waiting for a close that can no longer identify its owner.
    if (isTemporaryMode(state.mode) || isPetClickSource(activeActionSource)
      || activePresenceLeaseId !== undefined || activeActionSource === "context-menu.feedback") {
      returnActiveActionGroupToIdle();
    } else {
      clearActiveRuntimeActionGroup();
    }
  }

  const motionLifecycle = createPetMotionLifecycle({
    onAppliedActionComplete(appliedAction) {
      // Working keeps its pose and presence lease after the entry animation;
      // releasing the applied action lets the base motion continue underneath.
      if (
        (!isTemporaryMode(state.mode) && state.mode !== "working") ||
        appliedAction.mode !== state.mode
      ) {
        return;
      }

      if (
        appliedAction.mode === "feedback-phone-call" &&
        controlSurface.isContextMenuOpen()
      ) {
        renderedAppliedAction = null;
        motionLifecycle.syncAppliedAction(renderedAppliedAction);
        renderer.render({
          mode: state.mode,
          visualSlot: resolveCurrentVisualSlot(),
          animateFlip: false,
          from: state.mode,
          appliedAction: renderedAppliedAction,
        });
        updateDiagnosticSnapshot(resolveCurrentVisualSlot());
        animationGeneration += 1;
        onAnimationProjectionChanged?.(createCurrentAnimationProjection());
        return;
      }

      const currentAppliedAction = renderedAppliedAction;

      if (
        currentAppliedAction?.reviewActionId !== appliedAction.reviewActionId
      ) {
        return;
      }

      renderedAppliedAction = null;
      motionLifecycle.syncAppliedAction(renderedAppliedAction);
      renderer.render({
        mode: state.mode,
        visualSlot: resolveCurrentVisualSlot(),
        animateFlip: false,
        from: state.mode,
        appliedAction: renderedAppliedAction,
      });
      updateDiagnosticSnapshot(resolveCurrentVisualSlot());
      animationGeneration += 1;
      onAnimationProjectionChanged?.(createCurrentAnimationProjection());
    },
  });

  renderer = createPetRuntimeRenderer({
    stage,
    card,
    image,
    frontFace,
    backFace,
    getModeClass: (mode) => getPetModeClass({ mode }),
    resolveSnapshot,
    getCurrentMode: () => state.mode,
    getCurrentVisualSlot: () => resolveCurrentVisualSlot(),
    resolveLivePlaybackMode: (appliedAction) =>
      appliedAction?.livePlaybackModeOverride ?? motionLifecycle.resolveLivePlaybackMode(),
    resolveDisabledLoopEffectPresets: () =>
      activePerformanceProfile.visualEffects.disabledLoopEffectPresets,
    syncIdleAnimation: idleAnimationDriver.sync,
    onVisualTransitionComplete() {
      playback.visible();
      // Construction also renders synchronously, before the control surface exists.
      if (attached) void syncInteractivityFromCursor();
      onVisualTransitionComplete?.(state.mode);
    },
  });

  const playback = createPetMaterialPlayback({
    renderer,
    pauseBreathing: () => idleAnimationDriver.setRenderingActive(false),
    emit: onPlaybackEvent,
    onEnd(outcome, animateFlip) {
      playback.finish(outcome);
      applyTransitionPlan({ ...orchestrator.handleIntent({type: "scheduler-return"}), animateFlip });
      scheduler.refresh();
    },
  });

  function allowClips(): boolean {
    return enableClips && renderingActive && !document.hidden && !reducedMotion?.matches
      && activePerformanceProfile.powerMode !== "low-power";
  }

  function clipStillBound(groups: PetRuntimeActionGroups): boolean {
    const selection = playback.active?.selection;
    if (selection?.kind !== "clip-candidate") return false;
    if (selection.source === "automatic" && !createSchedulerFreeActivityCandidates(
      freeActivityActionGroups, triggerBindings["scheduler.free-activity"],
    ).some(candidate => candidate.actionGroupId === selection.actionGroupId)) return false;
    if (isPetClickSource(selection.source)
      && triggerBindings[selection.source]?.actionGroupId !== selection.actionGroupId) return false;
    return groups.some(group => group.id === selection.actionGroupId && group.suiteId === selection.suiteId
      && group.slot === activeRuntimeActionGroup?.slot && group.materialPool.enabledMaterials.some(material =>
        material.id === selection.materialId && material.enabled && material.src
          && material.clipRef?.enabled && material.clipRef.id === selection.clipRef.id));
  }

  function handleMotionPreferenceChange() {
    touchFeedback.reset();
    if (playback.hasClip && !allowClips()) returnActiveActionGroupToIdle();
  }

  function isRestCycleEligible(forQuickActions = false): boolean {
    if (state.mode !== "idle" || idleBreathingExperiment?.sampleMs) {
      return false;
    }
    // A speaking quick reply keeps the pet in idle as its legitimate pose
    // between bubbles; that idle must not be mistaken for a free slot.
    if (speech && !(forQuickActions && speech.allowQuickActions)) {
      return false;
    }

    return !(
      controlSurface.hasActivePointerGesture() ||
      controlSurface.isContextMenuOpen() ||
      controlSurface.isResizeEditing()
    );
  }

  function canHover(): boolean {
    return attached && renderingActive && !document.hidden && !overlayHovered
      && !playback.hasClip && !activePresenceLeaseId && !renderer.getHitTestVisual().transitioning
      && isRestCycleEligible();
  }

  function canShowHoverQuickActions(): boolean {
    return attached && renderingActive && !document.hidden
      && !playback.hasClip && !activePresenceLeaseId && !renderer.getHitTestVisual().transitioning
      && isRestCycleEligible(true) && (controlSurface.canShowHoverQuickActions?.() ?? true);
  }

  // Stay in idle: a hover does not own the action return timer, the speech
  // lease or the orchestrator's previous mode. Only the visible face changes.
  const hover = enableHover ? createPetHover({
    onEnter(point) {
      if (!canHover()) {
        hover?.cancel();
        return;
      }
      const target = resolveRuntimeTrigger("pet-hover");
      const group = target && resolveRuntimeActionGroup(target.actionGroupId, target.actionToken);
      const selected = group && !group.summary.selectedTemplateFailureReason
        && (group.materialPool.usesLegacySingleMaterial || group.materialPool.enabledMaterials.some(m => m.src))
        ? selectMaterial(group, undefined, "pet-hover") : null;
      const visual = selected?.resolvedVisual ?? (selected?.materialPool.usesLegacySingleMaterial
        ? resolveSnapshot(selected.slot) : undefined);
      const motion = selected && target ? getAppliedPetActionForMode(
        target.actionToken, selected.summary.runtimeSelectedAppliedActionId, templateDefinitions,
      ) : null;
      const rect = card.getBoundingClientRect();
      void renderer.showHover(
        point.x < rect.left + rect.width / 2 ? "left" : "right",
        visual ?? undefined,
        motion?.playbackMode === "loop" ? motion : null,
        hitTester,
      );
    },
    onLeave(immediate) {
      renderer.hideHover(immediate);
      if (!immediate) scheduler.refresh();
    },
  }) : undefined;

  function cancelHover(): void {
    hover?.cancel();
    controlSurface.cancelHoverQuickActions?.();
    // A fade-out can still be visible after the interaction has ended.
    if (hover) renderer.clearHover();
  }

  function applyTransitionPlan(plan: PetTransitionPlan, clip?: PreparedPetPresentation): void {
    cancelHover();
    const sourceVisualSlot = resolveCurrentVisualSlot(state.mode);
    const sourceSnapshot = pendingTransitionSourceSnapshot ?? resolveSnapshot(sourceVisualSlot);
    pendingTransitionSourceSnapshot = null;
    // A cancelled pending read has never turned the original idle face away.
    const visual = plan.to === "idle" ? renderer.getHitTestVisual() : undefined;
    if (visual?.snapshot?.slot === "idle" && !visual.clipFrame && !visual.transitioning) {
      plan = { ...plan, animateFlip: false };
    }
    idleAnimationDriver.setRenderingActive(renderingActive && !clip);
    state = { mode: plan.to };
    if (plan.to === "idle") {
      clearActiveRuntimeActionGroup();
    }
    renderedAppliedAction = plan.appliedAction && activePreviewPlaybackMode
      ? { ...plan.appliedAction, livePlaybackModeOverride: activePreviewPlaybackMode }
      : plan.appliedAction;
    motionLifecycle.syncAppliedAction(renderedAppliedAction);
    const visualSlot = resolveCurrentVisualSlot(plan.to, plan.visualSlot);
    renderer.render({
      mode: state.mode,
      visualSlot,
      clip,
      animateFlip: plan.animateFlip,
      from: plan.from,
      appliedAction: renderedAppliedAction,
    });
    updateDiagnosticSnapshot(visualSlot);
    animationGeneration += 1;
    onAnimationProjectionChanged?.(createAnimationProjection(plan, visualSlot, sourceVisualSlot, sourceSnapshot));
    onModeChanged?.(state.mode);
  }

  function createAnimationProjection(
    plan: PetTransitionPlan,
    visualSlot = resolveCurrentVisualSlot(plan.to, plan.visualSlot),
    fromVisualSlot = resolveCurrentVisualSlot(plan.from),
    sourceSnapshotOverride?: PetResolvedAppearanceSnapshot | null,
  ): PetRuntimeAnimationProjection {
    const targetSnapshot = resolveSnapshot(visualSlot);
    const sourceSnapshot = sourceSnapshotOverride ?? resolveSnapshot(fromVisualSlot);
    const playbackMode = renderedAppliedAction?.livePlaybackModeOverride
      ?? motionLifecycle.resolveLivePlaybackMode();
    const effectPresets = renderedAppliedAction
      ? filterPetActionEffectPresets(renderedAppliedAction.effectPresets, {
          playbackMode,
          disabledLoopEffectPresets:
            activePerformanceProfile.visualEffects.disabledLoopEffectPresets,
        })
      : [];

    return {
      generation: animationGeneration,
      actionId: renderedAppliedAction?.reviewActionId ?? null,
      ...(activeRuntimeActionGroupId
        ? { actionGroupId: activeRuntimeActionGroupId }
        : {}),
      ...(activeRuntimeActionGroup?.selection
        ? { selection: activeRuntimeActionGroup.selection }
        : {}),
      visualSlot,
      fromVisualSlot,
      frontSrc: sourceSnapshot?.src ?? targetSnapshot?.src ?? "",
      backSrc: targetSnapshot?.src ?? sourceSnapshot?.src ?? "",
      playbackMode,
      durationMs: renderedAppliedAction ? resolveAppliedActionMotionDurationMs(renderedAppliedAction) : null,
      effectPresets,
      transition: plan.animateFlip && plan.from !== plan.to ? "flip" : "static",
      returnTarget: plan.returnTo,
    };
  }

  function createCurrentAnimationProjection(): PetRuntimeAnimationProjection {
    return createAnimationProjection({
      from: state.mode,
      to: state.mode,
      visualSlot: resolveCurrentVisualSlot(state.mode),
      animateFlip: false,
      returnTo: null,
      appliedAction: renderedAppliedAction,
    });
  }

  function createSchedulerFreeActivityCandidates(
    groups: PetRuntimeFreeActivityActionGroups,
    scheduledTarget: PetRuntimeTriggerBindingTarget | null | undefined,
  ): PetSchedulerFreeActivityCandidate[] {
    if (scheduledTarget === null) {
      return [];
    }

    return groups
      .filter(
        (group) =>
          !group.summary.selectedTemplateFailureReason &&
          group.materialPool.enabledMaterials.length > 0 &&
          (scheduledTarget === undefined ||
            (scheduledTarget.poolActionGroupIds
              ? scheduledTarget.poolActionGroupIds.includes(group.id)
              : scheduledTarget.actionGroupId.length === 0 ||
                group.id === scheduledTarget.actionGroupId)),
      )
      .map((group) => ({ actionGroupId: group.id }));
  }

  function resolveFreeActivityActionGroup(
    actionGroupId: string | undefined,
  ): PetRuntimeActionGroup | null {
    if (!actionGroupId) {
      return null;
    }

    return (
      freeActivityActionGroups.find(
        (group) => group.id === actionGroupId &&
          !group.summary.selectedTemplateFailureReason &&
          group.materialPool.enabledMaterials.length > 0,
      ) ?? null
    );
  }

  function resolveRuntimeActionGroup(
    actionGroupId: string | undefined,
    actionToken: PetRuntimeAvailableActionGroupMode,
  ): PetRuntimeActionGroup | null {
    if (!actionGroupId) {
      return null;
    }

    if (actionToken === "free-activity") {
      return resolveFreeActivityActionGroup(actionGroupId);
    }
    return actionGroups.find((group) => group.id === actionGroupId && group.slot === actionToken) ?? null;
  }

  /** Enter the selected action once. Preparation occupies the action slot but
   * keeps the real idle face and breathing until the first frame is ready. */
  function enterSelectedAction(plan: PetTransitionPlan, previewStartAtMs?: number): void {
    const selection = activeRuntimeActionGroup?.selection;
    const clicked = isPetClickSource(activeActionSource);
    const canPlay = (plan.to === "free-activity" || plan.to === "feedback-head-pat") && allowClips();
    playback.begin(selection, clipSource, canPlay, clip => {
      // A free-activity material with an enabled clip is clip-only. If the
      // clip cannot be shown, do not substitute its still portrait; return to
      // idle and let the scheduler try again later.
      if (!clip && selection?.kind === "clip-candidate" && selection.source === "automatic"
          && selection.clipRef.enabled) {
        playback.finish("cancelled");
        applyTransitionPlan(orchestrator.handleIntent({ type: "scheduler-return" }));
        scheduler.refresh();
        return;
      }
      const entry = clip ? { ...plan, appliedAction: null, animateFlip: clip.flipOnEntry } : plan;
      applyTransitionPlan(entry, clip);
      if (clip || activeActionSource === "context-menu.feedback") return;
      if (clicked && isClickFeedbackMode(plan.to)) scheduleClickFeedbackReturn(plan.to);
      else if (!hasExternalReturnOwner()) scheduler.refresh();
      else if (activePresenceLeaseId !== undefined) scheduleActionGroupReturn(PET_PRESENCE_LEASE_TIMEOUT_MS);
      else if (clicked || isTemporaryMode(plan.to)) scheduleActionGroupReturn(activeRuntimeActionGroup?.editable.durationMs);
    }, previewStartAtMs);
    if (playback.preparing) {
      if (clicked) {
        hover?.cancel(false);
        controlSurface.cancelHoverQuickActions?.();
      } else cancelHover();
      state = { mode: plan.to };
      renderedAppliedAction = null;
      motionLifecycle.syncAppliedAction(null);
      updateDiagnosticSnapshot(plan.visualSlot);
      animationGeneration++;
      onAnimationProjectionChanged?.(createAnimationProjection({ ...plan, animateFlip: false }));
    }
  }

  const scheduler = createPetScheduler({
    getMode: () => orchestrator.getMode(),
    onReturnScheduled: playback.setStillDuration,
    getFreeActivityDurationOverrideMs: (mode) =>
      activeRuntimeActionToken === "free-activity"
        ? activeRuntimeActionGroup?.editable.durationMs
        : restDurationOverrides[mode],
    isEligibleForFreeActivity: () => !hover?.isActive() && isRestCycleEligible(),
    isFreeActivitySuppressed: () => speech !== undefined || waitingForVisibility
      || playback.hasClip || hasExternalReturnOwner(),
    onIntent(intent) {
      if (intent.type === "request-enter-free-activity") {
        const group = resolveFreeActivityActionGroup(intent.actionGroupId);
        setActiveRuntimeActionGroup(
          "free-activity", selectMaterial(group, undefined, intent.source), intent.source, intent.actionGroupId,
        );
      }

      const plan = orchestrator.handleIntent(
        intent.type === "request-enter-free-activity"
          ? {
              type: "scheduler-enter-free-activity",
              appliedActionId: resolveActiveAppliedActionId(),
              completion:
                triggerBindings["scheduler.free-activity"]?.completion?.target,
            }
          : { type: "scheduler-return" },
      );

      if (intent.type === "request-enter-free-activity") {
        enterSelectedAction(plan);
      } else {
        playback.finish("completed");
        applyTransitionPlan(plan);
        scheduler.refresh();
      }
    },
    random,
    schedulerConfig: initialSchedulerConfig,
    freeActivityCandidates:
      initialFreeActivityActionGroups === undefined
        ? undefined
        : createSchedulerFreeActivityCandidates(
            freeActivityActionGroups,
            triggerBindings["scheduler.free-activity"],
          ),
  });

  function clearFeedbackReturnTimeout(): void {
    if (feedbackReturnTimeoutId === null) {
      activeClickFeedbackTimer = null;
      return;
    }

    window.clearTimeout(feedbackReturnTimeoutId);
    feedbackReturnTimeoutId = null;
    activeClickFeedbackTimer = null;
  }

  function clearContextMenuPoseReturnTimeout(): void {
    if (contextMenuPoseReturnTimeoutId === null) {
      return;
    }

    window.clearTimeout(contextMenuPoseReturnTimeoutId);
    contextMenuPoseReturnTimeoutId = null;
  }

  async function setInteractiveState(nextInteractive: boolean, request = ++interactivityRequest): Promise<void> {
    const operation = interactiveStateOperation
      .catch(() => {})
      .then(async () => {
        // Check inside the native write queue as well as after decoding.
        if (request !== interactivityRequest || nextInteractive === isInteractive) return;
        await windowController.setInteractive(nextInteractive);
        isInteractive = nextInteractive;
      });
    interactiveStateOperation = operation.catch(() => {});
    await operation;
  }

  function createHitTestArgs(point: { x: number; y: number }): PetHitTestArgs {
    const visual = renderer.getHitTestVisual();
    return {
      mode: state.mode,
      cardRect: card.getBoundingClientRect(),
      point,
      snapshot: visual.snapshot,
      image: visual.image,
      hoverLayer: visual.hoverLayer,
      clipFrame: visual.clipFrame,
      transitioning: visual.transitioning,
    };
  }

  function invalidateCursorWindowGeometry(): void {
    cursorWindowGeometry = null;
    interactivityRequest += 1;
  }

  async function readCursorWindowGeometry(request: number) {
    const [position, scaleFactor] = await Promise.all([
      windowController.getWindowOuterPosition(),
      windowController.getScaleFactor({ requireNative: cacheCursorWindowGeometry }),
    ]);
    if (!position || !Number.isFinite(scaleFactor) || scaleFactor <= 0) return null;
    const geometry = { ...position, scaleFactor };
    if (cacheCursorWindowGeometry && request === interactivityRequest) cursorWindowGeometry = geometry;
    return geometry;
  }

  async function syncInteractivityFromCursor(point?: { x: number; y: number }): Promise<void> {
    const request = ++interactivityRequest;
    try {
      if (!renderingActive) return;
      if (controlSurface.hasActivePointerGesture()) {
        await setInteractiveState(true, request);
        return;
      }
      let viewportPoint = point;
      if (!viewportPoint) {
        const [cursorPosition, geometry] = await Promise.all([
          windowController.getCursorPosition(),
          cursorWindowGeometry ?? readCursorWindowGeometry(request),
        ]);
        if (request !== interactivityRequest) return;
        if (cursorPosition && geometry) {
          const cursorScale = cursorPosition.space === "logical" ? 1 : geometry.scaleFactor;
          viewportPoint = {
            x: cursorPosition.x / cursorScale - geometry.x / geometry.scaleFactor,
            y: cursorPosition.y / cursorScale - geometry.y / geometry.scaleFactor,
          };
        } else {
          // Only the browser preview lacks a global cursor to resample after a flip.
          if (!browserPointer) return;
          viewportPoint = browserPointer;
        }
        const { x, y } = viewportPoint;
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
          await applyCursorInteractivity(viewportPoint, false, request, false);
          return;
        }
      }

      const visualRevision = renderer.getHitTestVisual().revision;
      const args = createHitTestArgs(viewportPoint);
      if (args.clipFrame && hitTester.isInteractiveAtSettled) {
        await applyCursorInteractivity(viewportPoint, hitTester.isInteractiveAtSettled(args), request);
        return;
      }
      const pendingHit = hitTester.isInteractiveAt(args);
      const settledHit = hitTester.isInteractiveAtSettled?.(args);
      // Loading/failure must release a previously interactive transparent card
      // immediately, while independent controls retain their own hit regions.
      if (settledHit !== undefined) await applyCursorInteractivity(viewportPoint, settledHit, request);
      const cursorInsidePet = await pendingHit;
      if (request !== interactivityRequest) return;
      if (visualRevision !== renderer.getHitTestVisual().revision) {
        // Decode belonged to a replaced material. Refresh using the global cursor.
        void syncInteractivityFromCursor();
        return;
      }
      await applyCursorInteractivity(viewportPoint, cursorInsidePet, request);
    } catch {
      // Only a captured gesture may keep the window interactive without a hit.
      if (request === interactivityRequest) {
        cancelHover();
        await setInteractiveState(controlSurface.hasActivePointerGesture(), request).catch(() => {});
      }
    }
  }

  async function applyCursorInteractivity(
    viewportPoint: { x: number; y: number },
    cursorInsidePet: boolean,
    request: number,
    insideWindow = true,
  ): Promise<void> {
    if (request !== interactivityRequest) return;
    // A gesture can start while cursor retrieval or image decode is pending.
    if (controlSurface.hasActivePointerGesture()) {
      await setInteractiveState(true, request);
      return;
    }
    // Clear mirrored hover once on exit, then skip DOM probes while outside.
    if (insideWindow || overlayHovered || speech) {
      overlayHovered = Boolean(controlSurface.isInteractiveOverlayAt?.(viewportPoint)) && insideWindow;
    }
    const interactive = cursorInsidePet || overlayHovered;
    hover?.sample({ ...viewportPoint, inside: cursorInsidePet, eligible: canHover() });
    controlSurface.sampleHoverQuickActions?.({
      ...viewportPoint,
      insidePet: cursorInsidePet,
      eligible: canShowHoverQuickActions(),
    });
    if (controlSurface.isContextMenuOpen()) {
      controlSurface.syncPointerProtection({ ...viewportPoint, cursorInsidePet: interactive });
    }
    if (insideWindow && controlSurface.isResizeEditing()) {
      await setInteractiveState(
        controlSurface.isResizeInteractiveAt?.({ ...viewportPoint, cursorInsidePet: interactive })
          ?? interactive, request,
      );
      return;
    }
    await setInteractiveState(interactive, request);
  }

  function handlePointerMove(event: PointerEvent): void {
    const point = { x: event.clientX, y: event.clientY };
    if (activePerformanceProfile.platform === "browser") browserPointer = point;
    void syncInteractivityFromCursor(point);
  }

  function handlePointerLeave(): void {
    browserPointer = undefined;
    if (hover && !controlSurface.hasActivePointerGesture()) {
      void syncInteractivityFromCursor({ x: -1, y: -1 });
    }
  }

  function handleImageLoad(): void {
    playback.visible();
    hitTester.invalidate?.('image-load');
    void syncInteractivityFromCursor();
  }

  function handleImageError(event: Event): void {
    const visual = renderer.getHitTestVisual();
    if (!playback.active || playback.hasClip || event.target !== visual.image) return;
    playback.finish("failed");
    returnActiveActionGroupToIdle();
  }

  function syncClipVisibility(): void {
    // The host can hide a WebView while document.hidden remains false.
    if (!renderingActive || document.hidden) {
      touchFeedback.reset();
      cancelHover();
      waitingForVisibility = true;
      if (state.mode === "idle") scheduler.interrupt();
      if (playback.hasClip || (isFreeActivityMode(state.mode) && !activePresenceLeaseId)) {
        returnActiveActionGroupToIdle();
      }
    } else if (waitingForVisibility) {
      waitingForVisibility = false;
      if (state.mode === "idle") scheduler.refresh();
    }
  }

  function handleVisibilityChange(): void {
    invalidateCursorWindowGeometry();
    syncClipVisibility();
    if (document.visibilityState !== 'hidden') handleImageLoad();
  }

  function guardCardPointerEvent(event: MouseEvent): boolean {
    // Gesture completion and resize controls retain their existing route.
    if (controlSurface.hasActivePointerGesture() || controlSurface.isResizeEditing()) return true;
    if (hitTester.isInteractiveAtSettled?.(createHitTestArgs({ x: event.clientX, y: event.clientY })) === false) {
      event.preventDefault();
      event.stopImmediatePropagation();
      void syncInteractivityFromCursor({ x: event.clientX, y: event.clientY });
      return false;
    }
    // Don't let a pending pose replace the pixels the user pressed. Keep an
    // already visible pose hittable through release, until click or drag wins.
    if (event.type === "mousedown" && hover && (!hover.isActive() || renderer.isHoverPending())) {
      hover.cancel();
    }
    return true;
  }

  function isClickFeedbackMode(
    mode: PetMode,
  ): mode is PetRuntimeClickFeedbackMode {
    return (
      mode === "feedback-head-pat" ||
      mode === "feedback-shy" ||
      mode === "feedback-phone-call"
    );
  }

  function createAvailableActionGroupModeSet(
    modes: readonly PetRuntimeAvailableActionGroupMode[],
  ): Set<PetMode> {
    return new Set<PetMode>(["idle", ...modes]);
  }

  function isActionGroupModeAvailable(mode: PetMode): boolean {
    return (
      availableActionGroupModes === null || availableActionGroupModes.has(mode)
    );
  }

  function isActionCapabilityAvailable(capability: string): boolean {
    return getAvailableActionCapabilities().includes(capability);
  }

  function getAvailableActionCapabilities(): readonly string[] {
    // `free-activity` is a capability only while the route remains usable and
    // the scheduler has at least one runnable group. It must never leak into
    // action-group mode vocabulary or remain advertised after the pool is
    // removed at runtime.
    if (!availableActionCapabilities.has("free-activity")) {
      return [...availableActionCapabilities];
    }
    const schedulerTarget = triggerBindings["scheduler.free-activity"];
    const schedulerDiagnostic = capabilityDiagnostics.find(
      (diagnostic) => diagnostic.token === "free-activity",
    );
    const routeAvailable = schedulerTarget !== null &&
      schedulerDiagnostic !== undefined &&
      schedulerDiagnostic.status !== "unavailable";
    const runnableGroups = createSchedulerFreeActivityCandidates(
      freeActivityActionGroups,
      schedulerTarget,
    );
    return routeAvailable && runnableGroups.length > 0
      ? [...availableActionCapabilities]
      : [...availableActionCapabilities].filter((token) => token !== "free-activity");
  }

  function createRuntimeTriggerBindings(
    bindings: PetRuntimeTriggerBindings | undefined,
  ): PetRuntimeTriggerBindings {
    return {
      "pet-hover": bindings?.["pet-hover"] ?? null,
      "pet-click.head": bindings
        ? bindings["pet-click.head"]
        : {
            actionGroupId: "feedback-head-pat",
            actionToken: "feedback-head-pat",
          },
      "pet-click.body": bindings
        ? bindings["pet-click.body"]
        : { actionGroupId: "feedback-shy", actionToken: "feedback-shy" },
      "context-menu.feedback": bindings
        ? bindings["context-menu.feedback"]
        : {
            actionGroupId: "feedback-phone-call",
            actionToken: "feedback-phone-call",
          },
      "scheduler.free-activity": bindings
        ? bindings["scheduler.free-activity"]
        : { actionGroupId: "", actionToken: "free-activity" },
      "ai.action.expression": bindings
        ? bindings["ai.action.expression"]
        : { actionGroupId: "expression", actionToken: "expression" },
      "ai.action.expression-singing": bindings
        ? bindings["ai.action.expression-singing"]
        : {
            actionGroupId: "expression-singing",
            actionToken: "expression-singing",
          },
      "ai.action.expression-crying": bindings
        ? bindings["ai.action.expression-crying"]
        : {
            actionGroupId: "expression-crying",
            actionToken: "expression-crying",
          },
      "ai.action.expression-angry": bindings
        ? bindings["ai.action.expression-angry"]
        : {
            actionGroupId: "expression-angry",
            actionToken: "expression-angry",
          },
      "ai.action.expression-happy": bindings
        ? bindings["ai.action.expression-happy"]
        : {
            actionGroupId: "expression-happy",
            actionToken: "expression-happy",
          },
      "ai.action.expression-sleepy": bindings
        ? bindings["ai.action.expression-sleepy"]
        : {
            actionGroupId: "expression-sleepy",
            actionToken: "expression-sleepy",
          },
      "ai.action.expression-smug": bindings
        ? bindings["ai.action.expression-smug"]
        : {
            actionGroupId: "expression-smug",
            actionToken: "expression-smug",
          },
      "ai.action.expression-confused": bindings
        ? bindings["ai.action.expression-confused"]
        : {
            actionGroupId: "expression-confused",
            actionToken: "expression-confused",
          },
      "ai.expression.happy": bindings
        ? bindings["ai.expression.happy"]
        : {
            actionGroupId: "expression-happy",
            actionToken: "expression-happy",
          },
      "ai.expression.shy": bindings
        ? bindings["ai.expression.shy"]
        : { actionGroupId: "feedback-shy", actionToken: "feedback-shy" },
      "ai.presence.thinking": bindings
        ? bindings["ai.presence.thinking"]
        : {
            actionGroupId: "feedback-thinking",
            actionToken: "feedback-thinking",
          },
      "ai.presence.working": bindings?.["ai.presence.working"] === undefined
        ? {
            actionGroupId: "working",
            actionToken: "working",
          }
        : bindings["ai.presence.working"],
    };
  }

  function resolveRuntimeTrigger(
    triggerToken: PetRuntimeTriggerToken,
  ): PetRuntimeTriggerBindings[PetRuntimeTriggerToken] {
    const target = triggerBindings[triggerToken];

    if (!target || !isActionGroupModeAvailable(target.actionToken)) {
      return null;
    }

    return target;
  }

  function arePoolActionGroupIdsEqual(
    left: readonly string[] | undefined,
    right: readonly string[] | undefined,
  ): boolean {
    if (left === right) {
      return true;
    }

    if (!left || !right || left.length !== right.length) {
      return false;
    }

    return left.every((actionGroupId, index) => actionGroupId === right[index]);
  }

  function areRuntimeTriggerBindingTargetsEqual(
    left: PetRuntimeTriggerBindingTarget | null,
    right: PetRuntimeTriggerBindingTarget | null,
  ): boolean {
    return (
      left?.actionGroupId === right?.actionGroupId &&
      left?.actionToken === right?.actionToken &&
      left?.completion?.target === right?.completion?.target &&
      arePoolActionGroupIdsEqual(
        left?.poolActionGroupIds,
        right?.poolActionGroupIds,
      )
    );
  }

  function returnUnavailableCurrentModeToIdle(): void {
    if (state.mode === "idle" || isActionGroupModeAvailable(state.mode)) {
      return;
    }

    clearFeedbackReturnTimeout();
    clearContextMenuPoseReturnTimeout();
    clearActiveRuntimeActionGroup();
    scheduler.interrupt();
    applyTransitionPlan(
      orchestrator.handleIntent({ type: "scheduler-return" }),
    );
    scheduler.refresh();
  }

  function resolveClickFeedbackDurationMs(
    mode: PetRuntimeClickFeedbackMode,
  ): number {
    if (activeRuntimeActionGroup?.slot === mode) {
      return activeRuntimeActionGroup.editable.durationMs;
    }

    return feedbackDurationOverrides[mode] ?? PET_FEEDBACK_DURATION_MS;
  }

  function scheduleClickFeedbackReturn(
    mode: PetRuntimeClickFeedbackMode,
    timerState: { mode: PetRuntimeClickFeedbackMode; startedAtMs: number } = {
      mode,
      startedAtMs: Date.now(),
    },
  ): void {
    const elapsedMs = Math.max(0, Date.now() - timerState.startedAtMs);
    const remainingMs = Math.max(
      0,
      resolveClickFeedbackDurationMs(mode) - elapsedMs,
    );

    activeClickFeedbackTimer = timerState;
    playback.setStillDuration(remainingMs);
    feedbackReturnTimeoutId = window.setTimeout(() => {
      feedbackReturnTimeoutId = null;
      activeClickFeedbackTimer = null;
      playback.finish("completed");
      clearActiveRuntimeActionGroup();
      applyTransitionPlan(
        orchestrator.handleIntent({ type: "scheduler-return" }),
      );
      scheduler.refresh();
    }, remainingMs);
  }

  function scheduleActionGroupReturn(
    delayMs: number = PET_FEEDBACK_DURATION_MS,
  ): void {
    clearFeedbackReturnTimeout();
    if (!activePresenceLeaseId) playback.setStillDuration(delayMs);
    feedbackReturnTimeoutId = window.setTimeout(() => {
      feedbackReturnTimeoutId = null;
      activeClickFeedbackTimer = null;
      playback.finish("completed");
      clearActiveRuntimeActionGroup();
      applyTransitionPlan(
        orchestrator.handleIntent({ type: "scheduler-return" }),
      );
      scheduler.refresh();
    }, delayMs);
  }

  function rescheduleActiveClickFeedbackReturn(): void {
    if (activeClickFeedbackTimer === null || !isClickFeedbackMode(state.mode)) {
      return;
    }

    if (feedbackReturnTimeoutId !== null) {
      window.clearTimeout(feedbackReturnTimeoutId);
      feedbackReturnTimeoutId = null;
    }

    scheduleClickFeedbackReturn(
      activeClickFeedbackTimer.mode,
      activeClickFeedbackTimer,
    );
  }

  function applyTriggeredActionGroup(
    target: PetRuntimeTriggerBindings[PetRuntimeTriggerToken],
    source: "pet-click.head" | "pet-click.body" | "context-menu.feedback",
    userTouch = false,
  ): void {
    if (!target) {
      return;
    }

    setActiveRuntimeActionGroup(
      target.actionToken,
      selectMaterial(resolveRuntimeActionGroup(target.actionGroupId, target.actionToken), undefined, source),
      source,
      target.actionGroupId,
    );
    const selection = activeRuntimeActionGroup?.selection;
    if (selection && userTouch) selection.userTouch = true;
    enterSelectedAction(
      orchestrator.handleIntent(
        isClickFeedbackMode(target.actionToken)
          ? {
              type: "user-feedback",
              target: target.actionToken,
              appliedActionId: resolveActiveAppliedActionId(),
              completion: target.completion?.target,
            }
          : {
              type: "play-action-group",
              target: target.actionToken,
              appliedActionId: resolveActiveAppliedActionId(),
              completion: target.completion?.target,
            },
      ),
    );
  }

  function handleCardClick(event: MouseEvent): void {
    if (event.button !== 0) return;
    // Enter/Space button activation has no pointer coordinates to alpha-test.
    const isKeyboardActivation = event.detail === 0 && event.clientX === 0 && event.clientY === 0;
    if (!isKeyboardActivation && !guardCardPointerEvent(event)) {
      // This click already ended a drag's suppression window, even though its
      // transparent point must not dispatch feedback.
      controlSurface.consumeSuppressedClick();
      return;
    }
    event.preventDefault();
    // dispatchClickAtPoint is also used by render adapters and diagnostics.
    // Only a primary pointer click that passed the visible pixel guard may speak.
    if (isKeyboardActivation) {
      const rect = card.getBoundingClientRect();
      void runtime.dispatchClickAtPoint({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height * dividerPercent / 200,
      });
      return;
    }
    const userTouch = event.isTrusted
      && !!hitTester.isInteractiveAtSettled && !controlSurface.isContextMenuOpen()
      && renderingActive && !document.hidden;
    const point = { x: event.clientX, y: event.clientY };
    if (userTouch) void dispatchClickAtPoint(point, true);
    else void runtime.dispatchClickAtPoint(point);
  }

  async function dispatchClickAtPoint(point: {
    x: number;
    y: number;
  }, userTouch: boolean): Promise<PetRuntimeCommandResult> {
    if (
      controlSurface.isResizeEditing() ||
      controlSurface.hasActivePointerGesture()
    ) {
      return createIgnoredCommandResult({ reason: "action-not-active" });
    }

    if (controlSurface.consumeSuppressedClick() || controlSurface.isContextMenuOpen()
      || !renderingActive || document.hidden || controlSurface.isInteractiveOverlayAt?.(point)) {
      return createIgnoredCommandResult({ reason: "action-not-active" });
    }

    const visual = renderer.getHitTestVisual();
    if (visual.transitioning) return createIgnoredCommandResult({ reason: "action-not-active" });
    // An invitation may yield its own greeting pose to the very first pat.
    // A quick reply can also be idle between bubbles, but still owns the pet.
    const greeting = speech?.allowPetClicks && activePresenceLeaseId === speech.playbackId;
    const canRespond = greeting || (state.mode === "idle" && !playback.active && !activePresenceLeaseId
      && (!speech || speech.allowPetClicks));
    const clickSource = () => resolvePetFeedbackTarget({
      cardRect: card.getBoundingClientRect(), clientY: point.y, dividerPercent,
    });
    if (!canRespond) {
      touchFeedback.tap(point, touchBounce, !!reducedMotion?.matches, visual.clipFrame?.canvas);
      if (userTouch && playback.active?.selection.userTouch) playback.repeatTouch(clickSource());
      return createAcceptedCommandResult();
    }

    const triggerToken = clickSource();
    const target = resolveRuntimeTrigger(triggerToken);

    if (!target) {
      return createIgnoredCommandResult({
        reason: "unavailable-action",
      });
    }

    touchFeedback.confirm(point, !!reducedMotion?.matches);
    clearFeedbackReturnTimeout();
    clearContextMenuPoseReturnTimeout();
    scheduler.interrupt();

    applyTriggeredActionGroup(target, triggerToken, userTouch);
    return createAcceptedCommandResult({
      actionToken: target.actionToken,
      actionGroupId: target.actionGroupId,
    });
  }

  motionLifecycle.syncAppliedAction(renderedAppliedAction);
  renderer.render({
    mode: state.mode,
    visualSlot: resolveCurrentVisualSlot(),
    animateFlip: false,
    from: state.mode,
    appliedAction: renderedAppliedAction,
  });
  updateDiagnosticSnapshot(resolveCurrentVisualSlot());
  animationGeneration += 1;
  onAnimationProjectionChanged?.(createCurrentAnimationProjection());
  onModeChanged?.(state.mode);

  const runtime: PetRuntime = {
    attach(): void {
      attached = true;
      idleAnimationDriver.attach();
      const experimentSnapshot = idleAnimationDriver.getExperimentSnapshot();
      if (experimentSnapshot) {
        emitIdleBreathingExperimentEvent(stage, {
          ...experimentSnapshot,
          event: "snapshot",
          timestampMs: performance.now(),
          visible: renderingActive && document.visibilityState !== "hidden",
          activity: {
            mode: state.mode,
            actionId: renderedAppliedAction?.reviewActionId ?? null,
            triggerType: renderedAppliedAction?.triggerType ?? null,
            transitioning: false,
          },
        });
      }
      if (idleBreathingExperiment?.sampleMs) {
        stopIdleBreathingSample = sampleIdleBreathingExperiment(
          stage, idleAnimationDriver, idleBreathingExperiment.sampleMs,
        );
      }
      window.addEventListener("pointermove", handlePointerMove, { passive: true });
      if (hover) document.addEventListener("pointerleave", handlePointerLeave);
      card.addEventListener("load", handleImageLoad, true);
      card.addEventListener("error", handleImageError, true);
      reducedMotion?.addEventListener?.("change", handleMotionPreferenceChange);
      syncClipVisibility();
      card.addEventListener("mousedown", guardCardPointerEvent, true);
      card.addEventListener("contextmenu", guardCardPointerEvent, true);
      document.addEventListener("visibilitychange", handleVisibilityChange);
      if (enableCardClickFeedback) {
        card.addEventListener("click", handleCardClick);
      }
      scheduler.refresh();
    },
    detach(): void {
      touchFeedback.reset();
      attached = false;
      renderingActive = false;
      invalidateCursorWindowGeometry();
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
      cancelHover();
      card.removeEventListener("load", handleImageLoad, true);
      card.removeEventListener("error", handleImageError, true);
      reducedMotion?.removeEventListener?.("change", handleMotionPreferenceChange);
      card.removeEventListener("mousedown", guardCardPointerEvent, true);
      card.removeEventListener("contextmenu", guardCardPointerEvent, true);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (enableCardClickFeedback) {
        card.removeEventListener("click", handleCardClick);
      }
      scheduler.clear();
      speech = undefined;
      browserPointer = undefined;
      playback.finish();
      waitingForVisibility = false;
      motionLifecycle.clear();
      controlSurface.disposeHoverQuickActions?.();
      renderer.dispose();
      stopIdleBreathingSample?.();
      idleAnimationDriver.detach();
      clearFeedbackReturnTimeout();
      clearContextMenuPoseReturnTimeout();
      clearActiveRuntimeActionGroup();
    },
    async dispatch(command: PetRuntimeCommand): Promise<PetRuntimeCommandResult> {
      if (command.type === "commit-snapshot") {
        const snapshot: PetRuntimeSnapshot = command.snapshot;
        if (snapshot.generation <= committedSnapshotGeneration) {
          return createIgnoredCommandResult({ reason: "stale-snapshot" });
        }
        committedSnapshotGeneration = snapshot.generation;
        touchBounce = snapshot.touchBounce ?? DEFAULT_PET_TOUCH_BOUNCE_PREFERENCES;
        if (command.touchBounceOnly) return createAcceptedCommandResult();
        if (actionGroups[0]?.suiteId !== snapshot.actionGroups[0]?.suiteId) touchFeedback.reset();
        cancelHover();
        setIdleMotionStyle(snapshot.idleMotionStyle);
        if (!areSchedulerConfigsEqual(committedSchedulerConfig, snapshot.schedulerConfig)) {
          scheduler.updateSchedulerConfig(snapshot.schedulerConfig);
          committedSchedulerConfig = { ...snapshot.schedulerConfig };
        }
        restDurationOverrides = { ...snapshot.restDurationOverrides };
        feedbackDurationOverrides = { ...snapshot.feedbackDurationOverrides };
        selectedAppliedActionIds = { ...snapshot.selectedAppliedActionIds };
        orchestrator.updateSelectedAppliedActionIds(snapshot.selectedAppliedActionIds);
        triggerBindings = createRuntimeTriggerBindings(snapshot.triggerBindings);
        capabilityDiagnostics = snapshot.capabilityDiagnostics.map((diagnostic) => ({
          ...diagnostic,
          ...(diagnostic.skippedActionGroupIds
            ? { skippedActionGroupIds: [...diagnostic.skippedActionGroupIds] }
            : {}),
        }));
        actionGroups = [...snapshot.actionGroups];
        freeActivityActionGroups = [...snapshot.freeActivityActionGroups];
        templateDefinitions = [...snapshot.templateDefinitions];
        orchestrator.updateTemplateDefinitions(templateDefinitions);
        availableActionGroupModes = createAvailableActionGroupModeSet(snapshot.availableActionGroupModes);
        availableActionCapabilities = new Set(snapshot.availableActionCapabilities);
        dividerPercent = clampDividerPercent(snapshot.dividerPercent);
        scheduler.updateFreeActivityCandidates(
          createSchedulerFreeActivityCandidates(
            freeActivityActionGroups,
            triggerBindings["scheduler.free-activity"],
          ),
        );
        imageManager?.updateAppearance(snapshot.appearance);
        clipSource = snapshot.clipSource;
        if (playback.hasClip) {
          if (playback.active?.revision !== clipSource?.revision
            || !isActionGroupModeAvailable(state.mode) || !clipStillBound(actionGroups)) {
            returnActiveActionGroupToIdle();
          }
          return createAcceptedCommandResult();
        }
        // A live edit can remove the current speaking group (including the
        // implicit narrator). Retain the resolved pose until its owner stops
        // it at a paragraph boundary. New requests see the updated groups.
        if (speech && activePresenceLeaseId !== undefined) {
          return createAcceptedCommandResult();
        }
        releaseRemovedActionGroup();
        returnUnavailableCurrentModeToIdle();
        scheduler.rescheduleActiveFreeActivityReturn();
        rescheduleActiveClickFeedbackReturn();
        motionLifecycle.syncAppliedAction(renderedAppliedAction);
        renderer.render({
          mode: state.mode,
          visualSlot: resolveCurrentVisualSlot(),
          animateFlip: false,
          from: state.mode,
          appliedAction: renderedAppliedAction,
        });
        updateDiagnosticSnapshot(resolveCurrentVisualSlot());
        animationGeneration += 1;
        onAnimationProjectionChanged?.(createCurrentAnimationProjection());
        return createAcceptedCommandResult();
      }
      if (command.type === "set-interactive") {
        await setInteractiveState(command.interactive);
        return createAcceptedCommandResult();
      }

      if (command.type === "interrupt-rest-cycle") {
        touchFeedback.reset();
        cancelHover();
        const shouldReturn = isTemporaryMode(state.mode) || isPetClickSource(activeActionSource) || activePresenceLeaseId !== undefined;
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        clearActiveRuntimeActionGroup();
        scheduler.interrupt();

        if (shouldReturn) {
          clearActiveRuntimeActionGroup();
          applyTransitionPlan(
            orchestrator.handleIntent({ type: "scheduler-return" }),
          );
        }

        return createAcceptedCommandResult();
      }

      if (command.type === "refresh-rest-cycle") {
        // Refreshes from closing a menu or restoring its frame do not end a chat turn.
        if (activePresenceLeaseId !== undefined) return createAcceptedCommandResult();
        const shouldReturn = isTemporaryMode(state.mode) || isPetClickSource(activeActionSource);
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        clearActiveRuntimeActionGroup();
        scheduler.interrupt();

        if (shouldReturn) {
          clearActiveRuntimeActionGroup();
          applyTransitionPlan(
            orchestrator.handleIntent({ type: "scheduler-return" }),
          );
        }

        scheduler.refresh();
        void syncInteractivityFromCursor();

        return createAcceptedCommandResult();
      }

      if (command.type === "refresh-interactivity") {
        invalidateCursorWindowGeometry();
        await runtime.syncInteractivityFromCursor();
        return createAcceptedCommandResult();
      }

      if (command.type === "toggle-working") {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        clearActiveRuntimeActionGroup();
        scheduler.interrupt();
        applyTransitionPlan(orchestrator.handleIntent({ type: "toggle-working" }));
        scheduler.refresh();
        return createAcceptedCommandResult();
      }

      if (command.type === "open-context-menu-pose") {
        touchFeedback.reset();
        cancelHover();
        if (activePresenceLeaseId !== undefined) {
          return createIgnoredCommandResult({ reason: "action-not-active" });
        }
        const target = resolveRuntimeTrigger("context-menu.feedback");

        if (!target) {
          if (playback.hasClip) returnActiveActionGroupToIdle();
          return createIgnoredCommandResult({
            reason: "unavailable-action",
            actionToken: triggerBindings["context-menu.feedback"]?.actionToken,
            actionGroupId: triggerBindings["context-menu.feedback"]?.actionGroupId,
          });
        }

        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        scheduler.interrupt();
        applyTriggeredActionGroup(target, "context-menu.feedback");
        return createAcceptedCommandResult({
          actionToken: target.actionToken,
          actionGroupId: target.actionGroupId,
        });
      }

      if (command.type === "close-context-menu-pose") {
        // The menu can close after a click or a command has replaced its pose.
        if (activeActionSource !== "context-menu.feedback") return createAcceptedCommandResult();
        clearContextMenuPoseReturnTimeout();
        contextMenuPoseReturnTimeoutId = window.setTimeout(() => {
          contextMenuPoseReturnTimeoutId = null;
          clearActiveRuntimeActionGroup();
          applyTransitionPlan(
            orchestrator.handleIntent({ type: "scheduler-return" }),
          );
          scheduler.refresh();
          void syncInteractivityFromCursor();
        }, command.delayMs);
        return createAcceptedCommandResult();
      }

      if (command.type === "update-scheduler-config") {
        if (!areSchedulerConfigsEqual(committedSchedulerConfig, command.schedulerConfig)) {
          scheduler.updateSchedulerConfig(command.schedulerConfig);
          committedSchedulerConfig = { ...command.schedulerConfig };
        }
        return createAcceptedCommandResult();
      }

      if (command.type === "update-rest-duration-overrides") {
        restDurationOverrides = Object.fromEntries(
          Object.entries(command.restDurationOverrides).filter(
            ([, durationMs]) =>
              typeof durationMs === "number" && Number.isFinite(durationMs),
          ),
        ) as PetRuntimeFreeActivityDurationOverrides;
        scheduler.rescheduleActiveFreeActivityReturn();
        return createAcceptedCommandResult();
      }

      if (command.type === "begin-speech-playback") {
        cancelHover();
        const alreadyHeld = speech !== undefined;
        speech = command;
        // Only a random activity is cut short. Feedback, working and leased
        // poses keep their own return paths; none of them lets the idle cycle
        // run, so nothing else is needed to keep the pet quiet.
        if (isFreeActivityMode(state.mode) && (!hasExternalReturnOwner() || playback.hasClip)) {
          clearActiveRuntimeActionGroup();
          scheduler.interruptAndReturn();
        } else if (!alreadyHeld) {
          scheduler.interrupt();
        }
        return createAcceptedCommandResult();
      }

      if (command.type === "end-speech-playback") {
        if (speech?.playbackId !== command.playbackId) {
          return createIgnoredCommandResult({ reason: "speech-playback-not-active" });
        }
        speech = undefined;
        // Back to idle: wait a whole interval rather than replaying what the
        // reply postponed. A temporary pose still showing keeps its own return.
        if (activePresenceLeaseId === undefined) scheduler.refresh();
        return createAcceptedCommandResult();
      }

      if (command.type === "request-free-activity") {
        const requested = scheduler.requestFreeActivity();
        if (!requested) {
          return createIgnoredCommandResult({ reason: "unavailable-action" });
        }
        return createAcceptedCommandResult({
          actionToken: "free-activity",
          actionGroupId: activeRuntimeActionGroupId,
        });
      }

      if (command.type === "update-feedback-duration-overrides") {
        feedbackDurationOverrides = Object.fromEntries(
          Object.entries(command.feedbackDurationOverrides).filter(
            ([, durationMs]) =>
              typeof durationMs === "number" && Number.isFinite(durationMs),
          ),
        ) as PetRuntimeClickFeedbackDurationOverrides;
        rescheduleActiveClickFeedbackReturn();
        return createAcceptedCommandResult();
      }

      if (command.type === "update-selected-applied-actions") {
        selectedAppliedActionIds = {
          ...selectedAppliedActionIds,
          ...command.selectedAppliedActionIds,
        };
        orchestrator.updateSelectedAppliedActionIds(
          command.selectedAppliedActionIds,
        );
        // Legacy slot updates can address a unique group. Multiple groups
        // require their own catalog selections rather than a slot-wide value.
        for (const [slot, selection] of Object.entries(command.selectedAppliedActionIds)) {
          const groups = actionGroups.filter((group) => group.slot === slot);
          if (groups.length === 1 && selection !== undefined) {
            legacyGroupSelectionOverrides.set(groups[0]!.id, selection);
          }
        }
        return createAcceptedCommandResult();
      }

      if (command.type === "update-trigger-bindings") {
        cancelHover();
        const previousSchedulerTarget =
          triggerBindings["scheduler.free-activity"];
        triggerBindings = createRuntimeTriggerBindings(command.triggerBindings);
        const nextSchedulerTarget = triggerBindings["scheduler.free-activity"];
        scheduler.updateFreeActivityCandidates(
          createSchedulerFreeActivityCandidates(
            freeActivityActionGroups,
            nextSchedulerTarget,
          ),
        );
        if (playback.hasClip && !clipStillBound(actionGroups)) {
          returnActiveActionGroupToIdle();
          return createAcceptedCommandResult();
        }
        const schedulerResponsivenessChanged =
          (previousSchedulerTarget === null) !== (nextSchedulerTarget === null);
        if (
          schedulerResponsivenessChanged &&
          !areRuntimeTriggerBindingTargetsEqual(
            previousSchedulerTarget,
            nextSchedulerTarget,
          )
        ) {
          scheduler.refresh();
        }
        return createAcceptedCommandResult();
      }

      if (command.type === "update-action-groups") {
        cancelHover();
        actionGroups = [...command.actionGroups];
        if (playback.hasClip && !clipStillBound(actionGroups)) returnActiveActionGroupToIdle();
        legacyGroupSelectionOverrides.clear();
        hasActionGroupCatalog = true;
        if (command.templateDefinitions !== undefined) {
          templateDefinitions = [...command.templateDefinitions];
          orchestrator.updateTemplateDefinitions(templateDefinitions);
        }
        releaseRemovedActionGroup();
        return createAcceptedCommandResult();
      }

      if (command.type === "update-free-activity-action-groups") {
        freeActivityActionGroups = [...command.freeActivityActionGroups];
        const shouldReturnUnavailableFreeActivity =
          activePresenceLeaseId === undefined && isFreeActivityMode(state.mode)
          && (playback.hasClip
            ? !clipStillBound(freeActivityActionGroups)
            : !activeRuntimeActionGroup || !freeActivityActionGroups.some((group) =>
              group.id === activeRuntimeActionGroup?.id &&
              group.summary.stateGroupId === "free-activity"));
        scheduler.updateFreeActivityCandidates(
          createSchedulerFreeActivityCandidates(
            freeActivityActionGroups,
            triggerBindings["scheduler.free-activity"],
          ),
        );

        if (shouldReturnUnavailableFreeActivity) returnActiveActionGroupToIdle();

        return createAcceptedCommandResult();
      }

      if (command.type === "update-available-action-group-modes") {
        availableActionGroupModes = createAvailableActionGroupModeSet(
          command.availableActionGroupModes,
        );
        returnUnavailableCurrentModeToIdle();
        return createAcceptedCommandResult();
      }

      if (command.type === "update-available-action-capabilities") {
        availableActionCapabilities = new Set(command.availableActionCapabilities);
        return createAcceptedCommandResult();
      }

      if (command.type === "play-action-group") {
        const targetActionGroup = resolveRuntimeActionGroup(command.actionGroupId, command.actionToken);
        const targetActionToken = targetActionGroup?.summary.stateGroupId === "free-activity"
          ? "free-activity"
          : command.actionToken;
        if (
          !isActionGroupModeAvailable(targetActionToken)
          || (hasActionGroupCatalog && !targetActionGroup)
          || targetActionGroup?.summary.selectedTemplateFailureReason
        ) {
          return createIgnoredCommandResult({
            reason: "unavailable-action",
            actionToken: command.actionToken,
            actionGroupId: command.actionGroupId,
          });
        }

        // Validate the pin before canceling the current action or any timers.
        const source = command.previewPlaybackMode !== undefined ? "preview"
          : command.presenceLeaseId !== undefined ? "presence" : "command";
        const selected = selectMaterial(targetActionGroup, command.materialId, source);
        if ((command.materialId !== undefined && !selected)
          || (command.clipId !== undefined && selected?.selection?.clipRef?.id !== command.clipId)
          || (command.previewPresentation === "clip" && selected?.selection?.kind !== "clip-candidate")) {
          return createIgnoredCommandResult({
            reason: "unavailable-material", actionToken: command.actionToken, actionGroupId: command.actionGroupId,
          });
        }
        if (command.previewPresentation === "static" && selected?.selection?.kind === "clip-candidate") {
          selected.selection = { ...selected.selection, kind: "static", reason: "source-not-eligible" };
        }
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        scheduler.interrupt();
        setActiveRuntimeActionGroup(targetActionToken, selected, source, command.actionGroupId);
        activePreviewPlaybackMode = command.previewPlaybackMode ?? null;
        activePresenceLeaseId = command.presenceLeaseId;
        enterSelectedAction(orchestrator.handleIntent({
          type: "play-action-group",
          target: targetActionToken,
          appliedActionId: resolveActiveAppliedActionId(),
          completion: command.completion?.target,
        }), command.previewStartAtMs);
        return createAcceptedCommandResult({
          actionToken: command.actionToken,
          actionGroupId: command.actionGroupId,
        });
      }

      if (command.type === "stop-action-group" || command.type === "renew-action-group-presence") {
        if (!isActiveRuntimeActionGroupMatch(command)) {
          return createIgnoredCommandResult({
            reason: "action-not-active",
            actionToken: command.actionToken,
            actionGroupId: command.actionGroupId,
          });
        }

        if (command.type === "renew-action-group-presence") {
          // Renew only the timer: keep the selected material and animation intact.
          scheduleActionGroupReturn(PET_PRESENCE_LEASE_TIMEOUT_MS);
        } else {
          returnActiveActionGroupToIdle();
        }
        return createAcceptedCommandResult({
          actionToken: command.actionToken,
          actionGroupId: command.actionGroupId,
        });
      }

      if (command.type === "update-divider-percent") {
        dividerPercent = clampDividerPercent(command.dividerPercent);
        return createAcceptedCommandResult();
      }

      if (command.type === "update-appearance") {
        cancelHover();
        interactivityRequest += 1;
        hitTester.invalidate?.("appearance");
        imageManager?.updateAppearance(command.appearance);
        if (playback.hasClip) {
          if (imageManager?.resolveSnapshot("idle").src !== clipSource?.idleSrc) returnActiveActionGroupToIdle();
          return createAcceptedCommandResult();
        }
        motionLifecycle.syncAppliedAction(renderedAppliedAction);
        renderer.render({
          mode: state.mode,
          visualSlot: resolveCurrentVisualSlot(),
          animateFlip: false,
          from: state.mode,
          appliedAction: renderedAppliedAction,
        });
        updateDiagnosticSnapshot(resolveCurrentVisualSlot());
        animationGeneration += 1;
        onAnimationProjectionChanged?.(createCurrentAnimationProjection());
        return createAcceptedCommandResult();
      }

      return createIgnoredCommandResult({ reason: "unsupported-command" });
    },
    dispatchClickAtPoint: point => dispatchClickAtPoint(point, false),
    getPreviewClip() {
      const active = playback.active;
      if (active?.visible && active.selection.source === "preview") return active.presentation?.player;
    },
    getAnimationProjection(): PetRuntimeAnimationProjection {
      return createCurrentAnimationProjection();
    },
    getDiagnosticSnapshot(): PetRuntimeDiagnosticSnapshot {
      return { ...lastDiagnosticSnapshot };
    },
    getAvailableActionCapabilities,
    isActionCapabilityAvailable,
    setIdleMotionStyle,
    setPerformanceProfile(profile: PetPerformanceProfile): void {
      cancelHover();
      activePerformanceProfile = profile;
      if (playback.hasClip && profile.powerMode === "low-power") returnActiveActionGroupToIdle();
      idleAnimationDriver.setPolicy(
        resolvePetIdleAnimationPolicy(
          profile.idleAnimation,
          activeIdleMotionStyle,
          idleBreathingExperiment?.targetFps,
        ),
        idleAnimationRendererOverride ?? resolveIdleAnimationRenderer?.(profile),
      );
      if (playback.hasClip) return;
      renderer.render({
        mode: state.mode,
        visualSlot: resolveCurrentVisualSlot(),
        animateFlip: false,
        from: state.mode,
        appliedAction: renderedAppliedAction,
      });
    },
    setIdleAnimationRendererForExperiment(renderer: PetIdleAnimationRenderer): void {
      if (!import.meta.env.DEV) return;
      idleAnimationRendererOverride = renderer;
      idleAnimationDriver.setPolicy(
        resolvePetIdleAnimationPolicy(
          activePerformanceProfile.idleAnimation,
          activeIdleMotionStyle,
          idleBreathingExperiment?.targetFps,
        ),
        renderer,
      );
    },
    setRenderingActive(active: boolean): void {
      renderingActive = active;
      invalidateCursorWindowGeometry();
      syncClipVisibility();
      idleAnimationDriver.setRenderingActive(active && !playback.hasClip);
      if (active) {
        hitTester.invalidate?.("window-visible");
        if (attached) void syncInteractivityFromCursor();
      }
    },
    enableCursorWindowGeometryCache(): void {
      cacheCursorWindowGeometry = true;
    },
    invalidateCursorWindowGeometry,
    syncInteractivityFromCursor,
  };

  return runtime;
}
