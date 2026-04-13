import type { PetHitTester } from './pet-hit-test';
import type { PetRuntimeCommand } from './pet-runtime-contract';
import { getPetModeClass, isRestMode, type PetMode, type PetState, togglePetMode } from './pet-state';
import type { PetWindowController } from './pet-window';

const IDLE_REST_DELAY_MS = 10_000;
const IDLE_REST_JITTER_MS = 1_500;
const REST_DURATION_MS = 2_000;
const REST_DURATION_JITTER_MS = 400;

const PET_MODE_CLASSES = ['pet--idle', 'pet--working', 'pet--rest-phone', 'pet--rest-tiptoe'] as const;

interface PetRuntimeControlSurface {
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  isResizeEditing(): boolean;
  consumeSuppressedClick(): boolean;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
}

interface PetAssetUrls {
  idleAssetUrl: string;
  workingAssetUrl: string;
  restPhoneAssetUrl: string;
  restTiptoeAssetUrl: string;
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
  assetUrls?: PetAssetUrls;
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
  assetUrls,
  random = Math.random,
}: CreatePetRuntimeOptions): PetRuntime {
  let state = initialState;
  let isInteractive: boolean | null = null;
  let cursorPollInFlight = false;
  let idleRestTimeoutId: number | null = null;
  let restReturnTimeoutId: number | null = null;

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

  function syncFaceVisibility(): void {
    if (!frontFace || !backFace) {
      return;
    }

    const isWorking = state.mode === 'working';

    frontFace.classList.toggle('pet-card__face--hidden', isWorking);
    backFace.classList.toggle('pet-card__face--hidden', !isWorking);
  }

  function resolvePetAssetUrl(): string | null {
    if (!assetUrls) {
      return null;
    }

    switch (state.mode) {
      case 'working':
        return assetUrls.workingAssetUrl;
      case 'rest-phone':
        return assetUrls.restPhoneAssetUrl;
      case 'rest-tiptoe':
        return assetUrls.restTiptoeAssetUrl;
      default:
        return assetUrls.idleAssetUrl;
    }
  }

  function syncRenderedMode(): void {
    syncStageModeClass();

    const nextAssetUrl = resolvePetAssetUrl();

    if (image && nextAssetUrl) {
      image.src = nextAssetUrl;
    }

    syncFaceVisibility();
  }

  function setMode(nextMode: PetMode): void {
    state = { mode: nextMode };
    syncRenderedMode();
  }

  function scheduleRestCycleIfEligible(): void {
    clearRestCycleTimeouts();

    if (state.mode !== 'idle') {
      return;
    }

    if (controlSurface.hasActivePointerGesture() || controlSurface.isContextMenuOpen() || controlSurface.isResizeEditing()) {
      return;
    }

    idleRestTimeoutId = window.setTimeout(() => {
      idleRestTimeoutId = null;
      setMode(chooseRandomRestMode());
      restReturnTimeoutId = window.setTimeout(() => {
        restReturnTimeoutId = null;
        setMode('idle');
        scheduleRestCycleIfEligible();
      }, getJitteredDelay(REST_DURATION_MS, REST_DURATION_JITTER_MS));
    }, getJitteredDelay(IDLE_REST_DELAY_MS, IDLE_REST_JITTER_MS));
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
    if (controlSurface.isResizeEditing()) {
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

      return syncInteractivityFromCursor();
    },
    syncInteractivityFromCursor,
  };
}
