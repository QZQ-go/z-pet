import { getPetModeClass, togglePetMode, type PetState } from './pet-state';
import type { PetRuntimeCommand } from './pet-runtime-contract';
import type { PetHitTester } from './pet-hit-test';
import type { PetWindowController } from './pet-window';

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
  frontFace: HTMLElement;
  backFace: HTMLElement;
  controlSurface: PetRuntimeControlSurface;
  hitTester: PetHitTester;
  windowController: Pick<PetWindowController, 'setInteractive' | 'getCursorPosition' | 'getWindowOuterPosition' | 'getScaleFactor'>;
  state: PetState;
}

export interface PetRuntime {
  attach(): void;
  dispatch(command: PetRuntimeCommand): Promise<void>;
  syncInteractivityFromCursor(): Promise<void>;
}

export function createPetRuntime({
  stage,
  card,
  frontFace,
  backFace,
  controlSurface,
  hitTester,
  windowController,
  state: initialState,
}: CreatePetRuntimeOptions): PetRuntime {
  let state = initialState;
  let isInteractive: boolean | null = null;
  let cursorPollInFlight = false;

  function syncFaceVisibility(): void {
    const isWorking = state.mode === 'working';

    frontFace.classList.toggle('pet-card__face--hidden', isWorking);
    backFace.classList.toggle('pet-card__face--hidden', !isWorking);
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

    stage.classList.remove(getPetModeClass(state));
    state = togglePetMode(state);
    stage.classList.add(getPetModeClass(state));
    syncFaceVisibility();
  }

  syncFaceVisibility();

  return {
    attach(): void {
      card.addEventListener('click', handleCardClick);
    },
    dispatch(command: PetRuntimeCommand): Promise<void> {
      if (command.type === 'set-interactive') {
        return setInteractiveState(command.interactive);
      }

      return syncInteractivityFromCursor();
    },
    syncInteractivityFromCursor,
  };
}
