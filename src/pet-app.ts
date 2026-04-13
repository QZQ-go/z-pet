import { renderPetStage } from './pet-stage';
import { createPetState, getPetModeClass, togglePetMode, type PetState } from './pet-state';
import { createPetWindowController, type PetWindowController } from './pet-window';

interface MountPetAppOptions {
  idleAssetUrl: string;
  workingAssetUrl: string;
  windowController?: PetWindowController;
}

const DRAG_THRESHOLD_PX = 8;
const CURSOR_POLL_INTERVAL_MS = 100;
const INTERACTION_HYSTERESIS_PX = 12;

export function mountPetApp(root: HTMLElement, { idleAssetUrl, workingAssetUrl, windowController = createPetWindowController() }: MountPetAppOptions): void {
  let state: PetState = createPetState();
  let dragStartPosition: { x: number; y: number } | null = null;
  let suppressNextClick = false;
  let dragTriggered = false;
  let isInteractive: boolean | null = null;
  let cursorPollInFlight = false;

  root.innerHTML = renderPetStage({
    state,
    idleAssetUrl,
    workingAssetUrl,
  });

  const stage = root.querySelector<HTMLElement>('.pet-stage');
  const card = root.querySelector<HTMLElement>('.pet-card');
  const frontFace = root.querySelector<HTMLElement>('.pet-card__face--front');
  const backFace = root.querySelector<HTMLElement>('.pet-card__face--back');

  if (!stage || !card || !frontFace || !backFace) {
    throw new Error('Pet stage failed to mount');
  }

  const mountedFrontFace = frontFace;
  const mountedBackFace = backFace;
  const mountedCard = card;

  function syncFaceVisibility(): void {
    const isWorking = state.mode === 'working';

    mountedFrontFace.classList.toggle('pet-card__face--hidden', isWorking);
    mountedBackFace.classList.toggle('pet-card__face--hidden', !isWorking);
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
      if (dragStartPosition || dragTriggered) {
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

      const bounds = mountedCard.getBoundingClientRect();
      const hysteresis = (isInteractive ? INTERACTION_HYSTERESIS_PX : 0) * scaleFactor;
      const left = windowOuterPosition.x + (bounds.left * scaleFactor) - hysteresis;
      const top = windowOuterPosition.y + (bounds.top * scaleFactor) - hysteresis;
      const right = windowOuterPosition.x + (bounds.right * scaleFactor) + hysteresis;
      const bottom = windowOuterPosition.y + (bounds.bottom * scaleFactor) + hysteresis;
      const cursorInsidePet = cursorPosition.x >= left
        && cursorPosition.x <= right
        && cursorPosition.y >= top
        && cursorPosition.y <= bottom;

      await setInteractiveState(cursorInsidePet);
    } finally {
      cursorPollInFlight = false;
    }
  }

  function resetDragTracking(): void {
    dragStartPosition = null;
    dragTriggered = false;
    window.removeEventListener('mousemove', handleDragMove);
    window.removeEventListener('mouseup', handleDragEnd);
  }

  function handleDragEnd(): void {
    resetDragTracking();
  }

  function handleDragMove(event: MouseEvent): void {
    if (!dragStartPosition || dragTriggered) {
      return;
    }

    const deltaX = event.clientX - dragStartPosition.x;
    const deltaY = event.clientY - dragStartPosition.y;

    if ((deltaX * deltaX) + (deltaY * deltaY) < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
      return;
    }

    dragTriggered = true;
    suppressNextClick = true;
    void windowController.startDragging();
  }

  syncFaceVisibility();

  void setInteractiveState(false);
  window.setInterval(() => {
    void syncInteractivityFromCursor();
  }, CURSOR_POLL_INTERVAL_MS);

  mountedCard.addEventListener('mousedown', (event) => {
    if (event.button !== 0) {
      return;
    }

    dragStartPosition = {
      x: event.clientX,
      y: event.clientY,
    };
    dragTriggered = false;
    window.addEventListener('mousemove', handleDragMove);
    window.addEventListener('mouseup', handleDragEnd);
  });

  mountedCard.addEventListener('click', (event) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      event.preventDefault();
      return;
    }

    stage.classList.remove(getPetModeClass(state));
    state = togglePetMode(state);
    stage.classList.add(getPetModeClass(state));
    syncFaceVisibility();
  });
}
