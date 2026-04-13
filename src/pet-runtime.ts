import type { PetAppearanceConfig } from './pet-appearance';
import { resolveAssetForSlot } from './pet-appearance';
import type { PetHitTester } from './pet-hit-test';
import {
  DEFAULT_PET_REST_CONFIG,
  PET_FLIP_TO_IDLE_CLASS,
  PET_FLIP_TO_WORKING_CLASS,
  PET_FLIP_TRANSITION_CLASS,
  PET_FLIP_TRANSITION_MS,
  type PetRuntimeRestConfig,
  type PetRuntimeCommand,
} from './pet-runtime-contract';
import { getPetModeClass, isRestMode, type PetMode, type PetState, togglePetMode } from './pet-state';
import type { PetWindowController } from './pet-window';

const PET_MODE_CLASSES = ['pet--idle', 'pet--working', 'pet--rest-phone', 'pet--rest-tiptoe'] as const;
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
  restConfig?: PetRuntimeRestConfig;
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
  restConfig: initialRestConfig = DEFAULT_PET_REST_CONFIG,
  onModeChanged,
  random = Math.random,
}: CreatePetRuntimeOptions): PetRuntime {
  type PetFaceSide = 'front' | 'back';

  let state = initialState;
  let activeAppearance = appearance;
  let restConfig = { ...initialRestConfig };
  let isInteractive: boolean | null = null;
  let cursorPollInFlight = false;
  let idleRestTimeoutId: number | null = null;
  let restReturnTimeoutId: number | null = null;
  let flipTransitionTimeoutId: number | null = null;
  let visibleFaceSide: PetFaceSide = 'front';
  const frontImage = frontFace?.querySelector<HTMLImageElement>('.pet-image') ?? image ?? null;
  const backImage = backFace?.querySelector<HTMLImageElement>('.pet-image') ?? null;

  function clearIdleRestTimeout(): void {
    if (idleRestTimeoutId === null) {
      return;
    }

    window.clearTimeout(idleRestTimeoutId);
    idleRestTimeoutId = null;
  }

  function clearRestReturnTimeout(): void {
    if (restReturnTimeoutId === null) {
      return;
    }

    window.clearTimeout(restReturnTimeoutId);
    restReturnTimeoutId = null;
  }

  function clearRestCycleTimeouts(): void {
    clearIdleRestTimeout();
    clearRestReturnTimeout();
  }

  function clearFlipTransitionTimeout(): void {
    if (flipTransitionTimeoutId === null) {
      return;
    }

    window.clearTimeout(flipTransitionTimeoutId);
    flipTransitionTimeoutId = null;
  }

  function clampRandomUnit(value: number): number {
    if (!Number.isFinite(value)) {
      return 0.5;
    }

    return Math.min(1, Math.max(0, value));
  }

  function getJitteredDelay(baseMs: number, jitterMs: number): number {
    const randomUnit = clampRandomUnit(random());
    return Math.round(baseMs + ((randomUnit * 2 * jitterMs) - jitterMs));
  }

  function chooseRandomRestMode(): PetMode {
    return clampRandomUnit(random()) < 0.5 ? 'rest-phone' : 'rest-tiptoe';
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

  function resolvePetAssetUrl(mode: PetMode = state.mode): string | null {
    if (!activeAppearance) {
      return null;
    }

    return resolveAssetForSlot(activeAppearance, mode).src;
  }

  function syncRenderedMode(): void {
    syncStageModeClass();
    syncCardModeClass();
    syncVisibleFaceClass();

    const nextAssetUrl = resolvePetAssetUrl();

    if (!nextAssetUrl) {
      return;
    }

    const visibleImage = getFaceImage(visibleFaceSide);
    const hiddenImage = getFaceImage(getHiddenFaceSide());

    if (visibleImage) {
      visibleImage.src = nextAssetUrl;
    }

    if (hiddenImage && flipTransitionTimeoutId === null) {
      hiddenImage.src = nextAssetUrl;
    }
  }

  function clearFlipClasses(): void {
    card.classList.remove(...PET_FLIP_CLASSES);
  }

  function completeFlipTransition(): void {
    const nextAssetUrl = resolvePetAssetUrl();

    if (nextAssetUrl) {
      const visibleImage = getFaceImage(visibleFaceSide);
      const hiddenImage = getFaceImage(getHiddenFaceSide());

      if (visibleImage) {
        visibleImage.src = nextAssetUrl;
      }

      if (hiddenImage) {
        hiddenImage.src = nextAssetUrl;
      }
    }

    clearFlipClasses();
  }

  function startFlipTransition(nextMode: PetMode): void {
    const nextAssetUrl = resolvePetAssetUrl(nextMode);
    const nextVisibleFaceSide = getHiddenFaceSide();
    const nextFlipClass = nextVisibleFaceSide === 'back' ? PET_FLIP_TO_WORKING_CLASS : PET_FLIP_TO_IDLE_CLASS;

    const nextVisibleImage = getFaceImage(nextVisibleFaceSide);

    if (nextVisibleImage && nextAssetUrl) {
      nextVisibleImage.src = nextAssetUrl;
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

  function setMode(nextMode: PetMode): void {
    if (state.mode === nextMode) {
      return;
    }

    const shouldAnimateFlip = Boolean(frontImage && backImage);

    state = { mode: nextMode };
    onModeChanged?.(state.mode);

    if (shouldAnimateFlip) {
      syncStageModeClass();
      syncCardModeClass();
      startFlipTransition(nextMode);
      return;
    }

    syncRenderedMode();
  }

  function isRestCycleEligible(): boolean {
    if (state.mode !== 'idle') {
      return false;
    }

    return !(controlSurface.hasActivePointerGesture() || controlSurface.isContextMenuOpen() || controlSurface.isResizeEditing());
  }

  function scheduleRestCycleIfEligible(): void {
    clearRestCycleTimeouts();

    if (!isRestCycleEligible()) {
      return;
    }

    idleRestTimeoutId = window.setTimeout(() => {
      idleRestTimeoutId = null;

      if (!isRestCycleEligible()) {
        return;
      }

      setMode(chooseRandomRestMode());
      restReturnTimeoutId = window.setTimeout(() => {
        restReturnTimeoutId = null;
        setMode('idle');
        scheduleRestCycleIfEligible();
      }, getJitteredDelay(restConfig.restDurationMs, restConfig.restDurationJitterMs));
    }, getJitteredDelay(restConfig.idleRestDelayMs, restConfig.idleRestDelayJitterMs));
  }

  function rescheduleRestCycle(): void {
    clearRestCycleTimeouts();

    if (state.mode === 'idle') {
      scheduleRestCycleIfEligible();
      return;
    }

    if (!isRestMode(state.mode)) {
      return;
    }

    restReturnTimeoutId = window.setTimeout(() => {
      restReturnTimeoutId = null;
      setMode('idle');
      scheduleRestCycleIfEligible();
    }, getJitteredDelay(restConfig.restDurationMs, restConfig.restDurationJitterMs));
  }

  function interruptRestCycle({ refresh }: { refresh: boolean }): void {
    clearRestCycleTimeouts();

    if (isRestMode(state.mode)) {
      setMode('idle');
    }

    if (refresh && state.mode === 'idle') {
      scheduleRestCycleIfEligible();
    }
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

    interruptRestCycle({ refresh: false });
    setMode(togglePetMode(state).mode);

    if (state.mode === 'idle') {
      scheduleRestCycleIfEligible();
    }
  }

  syncRenderedMode();
  onModeChanged?.(state.mode);

  return {
    attach(): void {
      card.addEventListener('click', handleCardClick);
      scheduleRestCycleIfEligible();
    },
    dispatch(command: PetRuntimeCommand): Promise<void> {
      if (command.type === 'set-interactive') {
        return setInteractiveState(command.interactive);
      }

      if (command.type === 'interrupt-rest-cycle') {
        interruptRestCycle({ refresh: false });
        return Promise.resolve();
      }

      if (command.type === 'refresh-rest-cycle') {
        interruptRestCycle({ refresh: true });
        return Promise.resolve();
      }

      if (command.type === 'update-rest-config') {
        restConfig = { ...command.restConfig };
        rescheduleRestCycle();
        return Promise.resolve();
      }

      if (command.type === 'update-appearance') {
        activeAppearance = command.appearance;
        syncRenderedMode();
        return Promise.resolve();
      }

      return syncInteractivityFromCursor();
    },
    syncInteractivityFromCursor,
  };
}
