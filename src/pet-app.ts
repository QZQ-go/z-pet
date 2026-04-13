import { renderPetStage } from './pet-stage';
import { createAlphaHitTester, type PetHitTester } from './pet-hit-test';
import { createPetState, getPetModeClass, togglePetMode, type PetState } from './pet-state';
import { clampPetScale, loadPetPreferences, savePetPreferences } from './pet-preferences';
import { createPetWindowController, type PetWindowController } from './pet-window';

interface MountPetAppOptions {
  idleAssetUrl: string;
  workingAssetUrl: string;
  hitTester?: PetHitTester;
  windowController?: PetWindowController;
  storage?: Storage;
}

const DRAG_THRESHOLD_PX = 8;
const CURSOR_POLL_INTERVAL_MS = 100;
const CONTEXT_MENU_CLOSE_DELAY_MS = 2000;
const CONTEXT_MENU_GRACE_PX = 8;

function createFallbackStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();

  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
  };
}

function resolveStorage(candidate: Storage | undefined): Pick<Storage, 'getItem' | 'setItem'> {
  if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
    return candidate;
  }

  const globalStorage = window.localStorage;

  if (globalStorage && typeof globalStorage.getItem === 'function' && typeof globalStorage.setItem === 'function') {
    return globalStorage;
  }

  return createFallbackStorage();
}

export function mountPetApp(
  root: HTMLElement,
  {
    idleAssetUrl,
    workingAssetUrl,
    hitTester = createAlphaHitTester({ idleAssetUrl, workingAssetUrl }),
    windowController = createPetWindowController(),
    storage,
  }: MountPetAppOptions,
): void {
  const preferencesStorage = resolveStorage(storage);
  let state: PetState = createPetState();
  let dragStartPosition: { x: number; y: number } | null = null;
  let suppressNextClick = false;
  let dragTriggered = false;
  let isInteractive: boolean | null = null;
  let cursorPollInFlight = false;
  let savedPetScale = loadPetPreferences(preferencesStorage).petScale;
  let draftPetScale = savedPetScale;
  let isContextMenuOpen = false;
  let isContextMenuHovered = false;
  let isResizeEditing = false;
  let contextMenuPosition = { x: 0, y: 0 };
  let contextMenuCloseTimeoutId: number | null = null;
  let resizeDragStart: { x: number; y: number; scale: number } | null = null;

  root.innerHTML = renderPetStage({
    state,
    idleAssetUrl,
    workingAssetUrl,
    petScale: savedPetScale,
    resizeUi: {
      isMenuOpen: false,
      menuX: 0,
      menuY: 0,
      isEditing: false,
    },
  });

  const stage = root.querySelector<HTMLElement>('.pet-stage');
  const card = root.querySelector<HTMLElement>('.pet-card');
  const frontFace = root.querySelector<HTMLElement>('.pet-card__face--front');
  const backFace = root.querySelector<HTMLElement>('.pet-card__face--back');
  const contextMenu = root.querySelector<HTMLElement>('.pet-context-menu');
  const resizeAction = root.querySelector<HTMLElement>('[data-action="resize"]');
  const closeWindowAction = root.querySelector<HTMLElement>('[data-action="close-window"]');
  const resizeOverlay = root.querySelector<HTMLElement>('.pet-resize-overlay');
  const saveResizeAction = root.querySelector<HTMLElement>('[data-action="save-resize"]');
  const cancelResizeAction = root.querySelector<HTMLElement>('[data-action="cancel-resize"]');
  const resizeHandle = root.querySelector<HTMLElement>('.pet-resize-handle');

  if (!stage || !card || !frontFace || !backFace || !contextMenu || !resizeAction || !closeWindowAction || !resizeOverlay || !saveResizeAction || !cancelResizeAction || !resizeHandle) {
    throw new Error('Pet stage failed to mount');
  }

  const mountedFrontFace = frontFace;
  const mountedBackFace = backFace;
  const mountedStage = stage;
  const mountedCard = card;
  const mountedContextMenu = contextMenu;
  const mountedResizeOverlay = resizeOverlay;
  const mountedResizeAction = resizeAction;
  const mountedCloseWindowAction = closeWindowAction;
  const mountedSaveResizeAction = saveResizeAction;
  const mountedCancelResizeAction = cancelResizeAction;
  const mountedResizeHandle = resizeHandle;

  function applyPetScale(scale: number): void {
    root.style.setProperty('--pet-scale', String(scale));
    mountedStage.style.setProperty('--pet-scale', String(scale));
  }

  function syncFaceVisibility(): void {
    const isWorking = state.mode === 'working';

    mountedFrontFace.classList.toggle('pet-card__face--hidden', isWorking);
    mountedBackFace.classList.toggle('pet-card__face--hidden', !isWorking);
  }

  function syncResizeUi(): void {
    mountedContextMenu.hidden = !isContextMenuOpen;
    mountedContextMenu.style.left = `${contextMenuPosition.x}px`;
    mountedContextMenu.style.top = `${contextMenuPosition.y}px`;
    mountedResizeOverlay.hidden = !isResizeEditing;
    mountedResizeHandle.hidden = !isResizeEditing;
    mountedSaveResizeAction.hidden = !isResizeEditing;
    mountedCancelResizeAction.hidden = !isResizeEditing;
    applyPetScale(isResizeEditing ? draftPetScale : savedPetScale);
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
      if (isResizeEditing || resizeDragStart || dragStartPosition || dragTriggered) {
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
        cardRect: mountedCard.getBoundingClientRect(),
        point: viewportPoint,
      });

      if (isContextMenuOpen) {
        const cursorInsideMenu = isPointInsideContextMenuGraceRect(viewportPoint.x, viewportPoint.y);
        const cursorInsideProtectedRegion = cursorInsidePet || cursorInsideMenu;

        isContextMenuHovered = cursorInsideMenu;

        if (cursorInsideProtectedRegion) {
          cancelScheduledContextMenuClose();
        } else {
          scheduleContextMenuClose();
        }

        await setInteractiveState(true);
        return;
      }

      await setInteractiveState(cursorInsidePet);
    } finally {
      cursorPollInFlight = false;
    }
  }

  function resetDragTracking(): void {
    dragStartPosition = null;
    dragTriggered = false;
    resizeDragStart = null;
    window.removeEventListener('mousemove', handleDragMove);
    window.removeEventListener('mouseup', handleDragEnd);
  }

  function handleDragEnd(): void {
    resetDragTracking();
  }

  function handleDragMove(event: MouseEvent): void {
    if (resizeDragStart) {
      const deltaX = event.clientX - resizeDragStart.x;
      const deltaY = event.clientY - resizeDragStart.y;
      draftPetScale = clampPetScale(resizeDragStart.scale - (((deltaX + deltaY) / 2) / 200));
      syncResizeUi();
      return;
    }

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

  function closeContextMenu(): void {
    if (contextMenuCloseTimeoutId !== null) {
      window.clearTimeout(contextMenuCloseTimeoutId);
      contextMenuCloseTimeoutId = null;
    }

    if (!isContextMenuOpen && !isContextMenuHovered) {
      return;
    }

    isContextMenuOpen = false;
    isContextMenuHovered = false;
    syncResizeUi();
    void syncInteractivityFromCursor();
  }

  function scheduleContextMenuClose(): void {
    if (contextMenuCloseTimeoutId !== null || !isContextMenuOpen) {
      return;
    }

    contextMenuCloseTimeoutId = window.setTimeout(() => {
      contextMenuCloseTimeoutId = null;
      closeContextMenu();
    }, CONTEXT_MENU_CLOSE_DELAY_MS);
  }

  function cancelScheduledContextMenuClose(): void {
    if (contextMenuCloseTimeoutId === null) {
      return;
    }

    window.clearTimeout(contextMenuCloseTimeoutId);
    contextMenuCloseTimeoutId = null;
  }

  function isPointInsideContextMenuGraceRect(x: number, y: number): boolean {
    const menuRect = mountedContextMenu.getBoundingClientRect();

    return x >= menuRect.left - CONTEXT_MENU_GRACE_PX
      && x <= menuRect.right + CONTEXT_MENU_GRACE_PX
      && y >= menuRect.top - CONTEXT_MENU_GRACE_PX
      && y <= menuRect.bottom + CONTEXT_MENU_GRACE_PX;
  }

  function clampContextMenuPosition(): void {
    const menuRect = mountedContextMenu.getBoundingClientRect();

    contextMenuPosition = {
      x: Math.max(0, Math.min(contextMenuPosition.x, window.innerWidth - menuRect.width)),
      y: Math.max(0, Math.min(contextMenuPosition.y, window.innerHeight - menuRect.height)),
    };
  }

  function openContextMenuAt(position: { x: number; y: number }): void {
    cancelScheduledContextMenuClose();
    void windowController.focusWindow();
    contextMenuPosition = position;
    isContextMenuOpen = true;
    isContextMenuHovered = true;
    syncResizeUi();
    clampContextMenuPosition();
    syncResizeUi();
    void setInteractiveState(true);
  }

  function openContextMenu(event: MouseEvent): void {
    event.preventDefault();

    if (isResizeEditing) {
      return;
    }

    openContextMenuAt({
      x: event.clientX,
      y: event.clientY,
    });
  }

  function handleContextMenuPointerMove(event: MouseEvent): void {
    if (!isContextMenuOpen || isResizeEditing) {
      return;
    }

    const pointerInsideMenu = isPointInsideContextMenuGraceRect(event.clientX, event.clientY);

    if (pointerInsideMenu) {
      if (!isContextMenuHovered) {
        isContextMenuHovered = true;
      }

      cancelScheduledContextMenuClose();

      return;
    }

    isContextMenuHovered = false;
    scheduleContextMenuClose();
  }

  function enterResizeEditing(): void {
    closeContextMenu();
    isResizeEditing = true;
    draftPetScale = savedPetScale;
    syncResizeUi();
  }

  function saveResizeEditing(): void {
    savedPetScale = draftPetScale;
    savePetPreferences(preferencesStorage, { petScale: savedPetScale });
    isResizeEditing = false;
    syncResizeUi();
  }

  async function closePetWindow(): Promise<void> {
    closeContextMenu();
    await windowController.closeWindow();
  }

  function cancelResizeEditing(): void {
    draftPetScale = savedPetScale;
    isResizeEditing = false;
    syncResizeUi();
  }

  syncFaceVisibility();
  syncResizeUi();

  void setInteractiveState(false);
  void windowController.onFocusChanged(() => {});

  window.setInterval(() => {
    void syncInteractivityFromCursor();
  }, CURSOR_POLL_INTERVAL_MS);

  mountedCard.addEventListener('mousedown', (event) => {
    if (isResizeEditing || event.button !== 0) {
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
    if (isResizeEditing) {
      event.preventDefault();
      return;
    }

    if (suppressNextClick) {
      suppressNextClick = false;
      event.preventDefault();
      return;
    }

    mountedStage.classList.remove(getPetModeClass(state));
    state = togglePetMode(state);
    mountedStage.classList.add(getPetModeClass(state));
    syncFaceVisibility();
  });

  mountedCard.addEventListener('contextmenu', openContextMenu);
  mountedContextMenu.addEventListener('mouseenter', () => {
    isContextMenuHovered = true;
    cancelScheduledContextMenuClose();
    void setInteractiveState(true);
  });
  mountedContextMenu.addEventListener('mouseleave', () => {
    isContextMenuHovered = false;
    scheduleContextMenuClose();
  });

  mountedResizeAction.addEventListener('click', enterResizeEditing);
  mountedCloseWindowAction.addEventListener('click', () => {
    void closePetWindow();
  });
  mountedSaveResizeAction.addEventListener('click', saveResizeEditing);
  mountedCancelResizeAction.addEventListener('click', cancelResizeEditing);

  mountedResizeHandle.addEventListener('mousedown', (event) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    resizeDragStart = {
      x: event.clientX,
      y: event.clientY,
      scale: draftPetScale,
    };
    window.addEventListener('mousemove', handleDragMove);
    window.addEventListener('mouseup', handleDragEnd);
  });

  document.addEventListener('mousedown', (event) => {
    const target = event.target;

    if (isContextMenuOpen && target instanceof Node && !mountedContextMenu.contains(target)) {
      closeContextMenu();
    }
  });
  document.addEventListener('mousemove', handleContextMenuPointerMove);
}
