import type { PetAppearanceConfig } from './pet-appearance';
import type { PetHitTester } from './pet-hit-test';
import { createPetImageManager, type PetResolvedAppearanceSnapshot } from './pet-image-manager';
import { createPetOrchestrator, type PetTransitionPlan } from './pet-orchestrator';
import { clampDividerPercent, DEFAULT_DIVIDER_PERCENT } from './pet-preferences';
import {
  DEFAULT_PET_REST_CONFIG,
  PET_FEEDBACK_DURATION_MS,
  PET_FLIP_TO_IDLE_CLASS,
  PET_FLIP_TO_WORKING_CLASS,
  PET_FLIP_TRANSITION_CLASS,
  PET_FLIP_TRANSITION_MS,
  type PetRuntimeCommand,
  type PetRuntimeRestConfig,
} from './pet-runtime-contract';
import { createPetScheduler } from './pet-scheduler';
import { getPetModeClass, isTemporaryMode, type PetMode, type PetState } from './pet-state';
import type { PetWindowController } from './pet-window';

const PET_MODE_CLASSES = [
  'pet--idle',
  'pet--working',
  'pet--rest-phone',
  'pet--rest-tiptoe',
  'pet--rest-popsicle',
  'pet--rest-looking',
  'pet--feedback-head-pat',
  'pet--feedback-shy',
  'pet--feedback-phone-call',
] as const;
const PET_FLIP_CLASSES = [PET_FLIP_TRANSITION_CLASS, PET_FLIP_TO_WORKING_CLASS, PET_FLIP_TO_IDLE_CLASS] as const;
interface PetRuntimeControlSurface {
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  isResizeEditing(): boolean;
  consumeSuppressedClick(): boolean;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
}

interface CreatePetRuntimeOptions {
  stage: HTMLElement;
  card: HTMLElement;
  image?: HTMLImageElement;
  frontFace?: HTMLElement;
  backFace?: HTMLElement;
  controlSurface: PetRuntimeControlSurface;
  hitTester: PetHitTester;
  windowController: Pick<PetWindowController, 'setInteractive' | 'getCursorPosition' | 'getWindowOuterPosition' | 'getScaleFactor'>;
  state: PetState;
  appearance?: PetAppearanceConfig;
  imageManager?: Pick<ReturnType<typeof createPetImageManager>, 'updateAppearance' | 'resolveSnapshot'>;
  restConfig?: PetRuntimeRestConfig;
  dividerPercent?: number;
  onModeChanged?: (mode: PetMode) => void;
  random?: () => number;
}

export interface PetRuntime {
  attach(): void;
  dispatch(command: PetRuntimeCommand): Promise<void>;
  syncInteractivityFromCursor(): Promise<void>;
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
  restConfig: initialRestConfig = DEFAULT_PET_REST_CONFIG,
  dividerPercent: initialDividerPercent = DEFAULT_DIVIDER_PERCENT,
  onModeChanged,
  random = Math.random,
}: CreatePetRuntimeOptions): PetRuntime {
  type PetFaceSide = 'front' | 'back';

  let state = initialState;
  let isInteractive: boolean | null = null;
  let cursorPollInFlight = false;
  let flipTransitionTimeoutId: number | null = null;
  let feedbackReturnTimeoutId: number | null = null;
  let contextMenuPoseReturnTimeoutId: number | null = null;
  let visibleFaceSide: PetFaceSide = 'front';
  let dividerPercent = clampDividerPercent(initialDividerPercent);
  const frontImage = frontFace?.querySelector<HTMLImageElement>('.pet-image') ?? image ?? null;
  const backImage = backFace?.querySelector<HTMLImageElement>('.pet-image') ?? null;
  const shouldAnimateFlip = Boolean(frontImage && backImage);
  const imageManager = providedImageManager ?? (appearance ? createPetImageManager({ appearance }) : null);
  const orchestrator = createPetOrchestrator({ initialMode: initialState.mode });

  function isRestCycleEligible(): boolean {
    if (state.mode !== 'idle') {
      return false;
    }

    return !(controlSurface.hasActivePointerGesture() || controlSurface.isContextMenuOpen() || controlSurface.isResizeEditing());
  }

  function applyTransitionPlan(plan: PetTransitionPlan): void {
    state = { mode: plan.to };
    onModeChanged?.(state.mode);

    const snapshot = resolveSnapshot(plan.visualSlot);

    if (plan.animateFlip && shouldAnimateFlip && plan.from !== plan.to) {
      syncStageModeClass();
      syncCardModeClass();
      startFlipTransition(snapshot);
      return;
    }

    syncRenderedMode(plan.visualSlot);
  }

  const scheduler = createPetScheduler({
    getMode: () => orchestrator.getMode(),
    isEligibleForRest: () => isRestCycleEligible(),
    onIntent(intent) {
      const plan = orchestrator.handleIntent(
        intent.type === 'request-enter-rest'
          ? { type: 'scheduler-enter-rest', target: intent.target }
          : { type: 'scheduler-return' },
      );

      applyTransitionPlan(plan);
      scheduler.refresh();
    },
    random,
    restConfig: initialRestConfig,
  });

  function clearFlipTransitionTimeout(): void {
    if (flipTransitionTimeoutId === null) {
      return;
    }

    window.clearTimeout(flipTransitionTimeoutId);
    flipTransitionTimeoutId = null;
  }

  function clearFeedbackReturnTimeout(): void {
    if (feedbackReturnTimeoutId === null) {
      return;
    }

    window.clearTimeout(feedbackReturnTimeoutId);
    feedbackReturnTimeoutId = null;
  }

  function clearContextMenuPoseReturnTimeout(): void {
    if (contextMenuPoseReturnTimeoutId === null) {
      return;
    }

    window.clearTimeout(contextMenuPoseReturnTimeoutId);
    contextMenuPoseReturnTimeoutId = null;
  }

  function syncStageModeClass(): void {
    stage.classList.remove(...PET_MODE_CLASSES);
    stage.classList.add(getPetModeClass(state));
  }

  function syncVisibleFaceClass(): void {
    card.classList.toggle('pet-card--front-visible', visibleFaceSide === 'front');
    card.classList.toggle('pet-card--back-visible', visibleFaceSide === 'back');
  }

  function getFaceImage(side: PetFaceSide): HTMLImageElement | null {
    return side === 'front' ? frontImage : backImage;
  }

  function getHiddenFaceSide(): PetFaceSide {
    return visibleFaceSide === 'front' ? 'back' : 'front';
  }

  function syncCardModeClass(): void {
    card.classList.remove('pet-card--idle', 'pet-card--working');
    card.classList.add(state.mode === 'working' ? 'pet-card--working' : 'pet-card--idle');
  }

  function resolveSnapshot(slot: PetMode = state.mode): PetResolvedAppearanceSnapshot | null {
    if (!imageManager) {
      return null;
    }

    return imageManager?.resolveSnapshot(slot) ?? null;
  }

  function syncRenderedMode(slot: PetMode = state.mode): void {
    syncStageModeClass();
    syncCardModeClass();
    syncVisibleFaceClass();

    const snapshot = resolveSnapshot(slot);

    if (!snapshot) {
      return;
    }

    const visibleImage = getFaceImage(visibleFaceSide);
    const hiddenImage = getFaceImage(getHiddenFaceSide());

    if (visibleImage) {
      visibleImage.src = snapshot.src;
    }

    if (hiddenImage && flipTransitionTimeoutId === null) {
      hiddenImage.src = snapshot.src;
    }
  }

  function clearFlipClasses(): void {
    card.classList.remove(...PET_FLIP_CLASSES);
  }

  function completeFlipTransition(): void {
    const snapshot = resolveSnapshot();

    if (snapshot) {
      const visibleImage = getFaceImage(visibleFaceSide);
      const hiddenImage = getFaceImage(getHiddenFaceSide());

      if (visibleImage) {
        visibleImage.src = snapshot.src;
      }

      if (hiddenImage) {
        hiddenImage.src = snapshot.src;
      }
    }

    clearFlipClasses();
  }

  function startFlipTransition(snapshot: PetResolvedAppearanceSnapshot | null): void {
    const nextVisibleFaceSide = getHiddenFaceSide();
    const nextFlipClass = nextVisibleFaceSide === 'back' ? PET_FLIP_TO_WORKING_CLASS : PET_FLIP_TO_IDLE_CLASS;
    const nextVisibleImage = getFaceImage(nextVisibleFaceSide);

    if (nextVisibleImage && snapshot) {
      nextVisibleImage.src = snapshot.src;
    }

    clearFlipTransitionTimeout();
    clearFlipClasses();
    visibleFaceSide = nextVisibleFaceSide;
    syncVisibleFaceClass();
    card.classList.add(PET_FLIP_TRANSITION_CLASS, nextFlipClass);
    flipTransitionTimeoutId = window.setTimeout(() => {
      flipTransitionTimeoutId = null;
      completeFlipTransition();
    }, PET_FLIP_TRANSITION_MS);
  }

  async function setInteractiveState(nextInteractive: boolean): Promise<void> {
    if (nextInteractive === isInteractive) {
      return;
    }

    isInteractive = nextInteractive;
    await windowController.setInteractive(nextInteractive);
  }

  async function syncInteractivityFromCursor(): Promise<void> {
    if (cursorPollInFlight) {
      return;
    }

    cursorPollInFlight = true;

    try {
      if (controlSurface.hasActivePointerGesture()) {
        await setInteractiveState(true);
        return;
      }

      const [cursorPosition, windowOuterPosition, scaleFactor] = await Promise.all([
        windowController.getCursorPosition(),
        windowController.getWindowOuterPosition(),
        windowController.getScaleFactor(),
      ]);

      if (!cursorPosition || !windowOuterPosition) {
        return;
      }

      const viewportPoint = {
        x: (cursorPosition.x - windowOuterPosition.x) / scaleFactor,
        y: (cursorPosition.y - windowOuterPosition.y) / scaleFactor,
      };

      const cursorInsidePet = await hitTester.isInteractiveAt({
        mode: state.mode,
        cardRect: card.getBoundingClientRect(),
        point: viewportPoint,
      });

      if (controlSurface.isContextMenuOpen()) {
        controlSurface.syncPointerProtection({
          x: viewportPoint.x,
          y: viewportPoint.y,
          cursorInsidePet,
        });
        await setInteractiveState(true);
        return;
      }

      await setInteractiveState(cursorInsidePet);
    } finally {
      cursorPollInFlight = false;
    }
  }

  function handleCardClick(event: MouseEvent): void {
    if (controlSurface.isResizeEditing() || controlSurface.hasActivePointerGesture()) {
      event.preventDefault();
      return;
    }

    if (controlSurface.consumeSuppressedClick()) {
      event.preventDefault();
      return;
    }

    clearFeedbackReturnTimeout();
    clearContextMenuPoseReturnTimeout();
    scheduler.interrupt();

    const cardRect = card.getBoundingClientRect();
    const clickOffsetY = event.clientY - cardRect.top;
    const headRegionRatio = dividerPercent / 100;
    const target = clickOffsetY <= cardRect.height * headRegionRatio
      ? 'feedback-head-pat'
      : 'feedback-shy';

    applyTransitionPlan(orchestrator.handleIntent({ type: 'user-feedback', target }));
    feedbackReturnTimeoutId = window.setTimeout(() => {
      feedbackReturnTimeoutId = null;
      applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
      scheduler.refresh();
    }, PET_FEEDBACK_DURATION_MS);
    scheduler.refresh();
  }

  syncRenderedMode();
  onModeChanged?.(state.mode);

  return {
    attach(): void {
      card.addEventListener('click', handleCardClick);
      scheduler.refresh();
    },
    dispatch(command: PetRuntimeCommand): Promise<void> {
      if (command.type === 'set-interactive') {
        return setInteractiveState(command.interactive);
      }

      if (command.type === 'interrupt-rest-cycle') {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        const shouldReturn = isTemporaryMode(state.mode);
        scheduler.interrupt();

        if (shouldReturn) {
          applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
        }

        return Promise.resolve();
      }

      if (command.type === 'refresh-rest-cycle') {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        const wasTemporaryMode = isTemporaryMode(state.mode);
        scheduler.interrupt();

        if (wasTemporaryMode) {
          applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
        }

        scheduler.refresh();
        void syncInteractivityFromCursor();

        return Promise.resolve();
      }

      if (command.type === 'open-context-menu-pose') {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        scheduler.interrupt();
        applyTransitionPlan(orchestrator.handleIntent({ type: 'user-feedback', target: 'feedback-phone-call' }));
        return Promise.resolve();
      }

      if (command.type === 'close-context-menu-pose') {
        clearContextMenuPoseReturnTimeout();
        contextMenuPoseReturnTimeoutId = window.setTimeout(() => {
          contextMenuPoseReturnTimeoutId = null;
          applyTransitionPlan(orchestrator.handleIntent({ type: 'scheduler-return' }));
          scheduler.refresh();
          void syncInteractivityFromCursor();
        }, command.delayMs);
        return Promise.resolve();
      }

      if (command.type === 'update-rest-config') {
        clearFeedbackReturnTimeout();
        clearContextMenuPoseReturnTimeout();
        scheduler.updateConfig(command.restConfig);
        return Promise.resolve();
      }

      if (command.type === 'update-divider-percent') {
        dividerPercent = clampDividerPercent(command.dividerPercent);
        return Promise.resolve();
      }

      if (command.type === 'update-appearance') {
        imageManager?.updateAppearance(command.appearance);
        syncRenderedMode();
        return Promise.resolve();
      }

      return syncInteractivityFromCursor();
    },
    syncInteractivityFromCursor,
  };
}
