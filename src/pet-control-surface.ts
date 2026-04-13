import { clampPetScale, savePetPreferences } from './pet-preferences';
import type { PetRuntimeCommand } from './pet-runtime-contract';
import type { PetWindowController } from './pet-window';

const DRAG_THRESHOLD_PX = 8;
const CONTEXT_MENU_CLOSE_DELAY_MS = 2000;
const CONTEXT_MENU_GRACE_PX = 8;

type ResizeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

const resizeCornerSigns: Record<ResizeCorner, { x: number; y: number }> = {
  'top-left': { x: 1, y: 1 },
  'top-right': { x: -1, y: 1 },
  'bottom-left': { x: 1, y: -1 },
  'bottom-right': { x: -1, y: -1 },
};

interface PetControlSurfaceElements {
  card: HTMLElement;
  contextMenu: HTMLElement;
  resizeAction: HTMLElement;
  closeWindowAction: HTMLElement;
  resizeOverlay: HTMLElement;
  saveResizeAction: HTMLElement;
  cancelResizeAction: HTMLElement;
  resizeHandles: HTMLElement[];
}

interface CreatePetControlSurfaceOptions extends PetControlSurfaceElements {
  initialPetScale: number;
  maxPetScale?: number;
  preferencesStorage: Pick<Storage, 'setItem'>;
  windowController: Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'closeWindow'>;
  applyPetScale: (scale: number) => void;
  syncWindowLayout?: (layout: { petScale: number; isEditing: boolean }) => void;
  dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
}

export interface PetControlSurface {
  attach(): void;
  consumeSuppressedClick(): boolean;
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  isResizeEditing(): boolean;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
}

function resolveResizeInwardDelta(xDelta: number, yDelta: number): number {
  if (xDelta === 0) {
    return yDelta;
  }

  if (yDelta === 0) {
    return xDelta;
  }

  if (Math.sign(xDelta) === Math.sign(yDelta)) {
    return (xDelta + yDelta) / 2;
  }

  return Math.abs(xDelta) >= Math.abs(yDelta) ? xDelta : yDelta;
}

function resolveWindowScreenOffset(): { x: number; y: number } {
  const screenX = Number.isFinite(window.screenX) ? window.screenX : window.screenLeft;
  const screenY = Number.isFinite(window.screenY) ? window.screenY : window.screenTop;

  return {
    x: Number.isFinite(screenX) ? screenX : 0,
    y: Number.isFinite(screenY) ? screenY : 0,
  };
}

function resolveStableResizePointerPosition(event: MouseEvent): { x: number; y: number } {
  if (
    Number.isFinite(event.screenX)
    && Number.isFinite(event.screenY)
    && (event.screenX !== 0 || event.screenY !== 0 || (event.clientX === 0 && event.clientY === 0))
  ) {
    return {
      x: event.screenX,
      y: event.screenY,
    };
  }

  const windowScreenOffset = resolveWindowScreenOffset();

  return {
    x: windowScreenOffset.x + event.clientX,
    y: windowScreenOffset.y + event.clientY,
  };
}

export function createPetControlSurface({
  card,
  contextMenu,
  resizeAction,
  closeWindowAction,
  resizeOverlay,
  saveResizeAction,
  cancelResizeAction,
  resizeHandles,
  initialPetScale,
  maxPetScale,
  preferencesStorage,
  windowController,
  applyPetScale,
  syncWindowLayout,
  dispatchRuntimeCommand,
}: CreatePetControlSurfaceOptions): PetControlSurface {
  let dragStartPosition: { x: number; y: number } | null = null;
  let suppressNextClick = false;
  let dragTriggered = false;
  let savedPetScale = clampPetScale(initialPetScale, { max: maxPetScale });
  let draftPetScale = savedPetScale;
  let isContextMenuOpen = false;
  let isContextMenuHovered = false;
  let isResizeEditing = false;
  let contextMenuPosition = { x: 0, y: 0 };
  let contextMenuCloseTimeoutId: number | null = null;
  let resizeDragStart: { x: number; y: number; scale: number; xSign: number; ySign: number } | null = null;

  function syncUi(): void {
    const activeScale = isResizeEditing ? draftPetScale : savedPetScale;

    contextMenu.hidden = !isContextMenuOpen;
    contextMenu.style.left = `${contextMenuPosition.x}px`;
    contextMenu.style.top = `${contextMenuPosition.y}px`;
    resizeOverlay.hidden = !isResizeEditing;
    resizeHandles.forEach((handle) => {
      handle.hidden = !isResizeEditing;
    });
    saveResizeAction.hidden = !isResizeEditing;
    cancelResizeAction.hidden = !isResizeEditing;
    applyPetScale(activeScale);
    syncWindowLayout?.({ petScale: activeScale, isEditing: isResizeEditing });
  }

  function cancelScheduledContextMenuClose(): void {
    if (contextMenuCloseTimeoutId === null) {
      return;
    }

    window.clearTimeout(contextMenuCloseTimeoutId);
    contextMenuCloseTimeoutId = null;
  }

  function closeContextMenu(options: { refreshRestCycle: boolean } = { refreshRestCycle: true }): void {
    cancelScheduledContextMenuClose();

    if (!isContextMenuOpen && !isContextMenuHovered) {
      return;
    }

    isContextMenuOpen = false;
    isContextMenuHovered = false;
    syncUi();
    void dispatchRuntimeCommand({ type: 'refresh-interactivity' });

    if (options.refreshRestCycle && !isResizeEditing) {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    }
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

  function isPointInsideContextMenuGraceRect(x: number, y: number): boolean {
    const menuRect = contextMenu.getBoundingClientRect();

    return x >= menuRect.left - CONTEXT_MENU_GRACE_PX
      && x <= menuRect.right + CONTEXT_MENU_GRACE_PX
      && y >= menuRect.top - CONTEXT_MENU_GRACE_PX
      && y <= menuRect.bottom + CONTEXT_MENU_GRACE_PX;
  }

  function clampContextMenuPosition(): void {
    const menuRect = contextMenu.getBoundingClientRect();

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
    syncUi();
    clampContextMenuPosition();
    syncUi();
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
    void dispatchRuntimeCommand({ type: 'set-interactive', interactive: true });
  }

  function resetDragTracking(): void {
    dragStartPosition = null;
    dragTriggered = false;
    resizeDragStart = null;
    window.removeEventListener('mousemove', handleWindowMouseMove);
    window.removeEventListener('mouseup', handleWindowMouseUp);
  }

  function handleWindowMouseUp(): void {
    const shouldRefreshRestCycle = dragTriggered && !isContextMenuOpen && !isResizeEditing;
    resetDragTracking();

    if (shouldRefreshRestCycle) {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    }
  }

  function handleWindowMouseMove(event: MouseEvent): void {
    if (resizeDragStart) {
      const pointerPosition = resolveStableResizePointerPosition(event);
      const deltaX = pointerPosition.x - resizeDragStart.x;
      const deltaY = pointerPosition.y - resizeDragStart.y;
      const inwardDelta = resolveResizeInwardDelta(deltaX * resizeDragStart.xSign, deltaY * resizeDragStart.ySign);
      draftPetScale = clampPetScale(resizeDragStart.scale - (inwardDelta / 200), { max: maxPetScale });
      syncUi();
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
    suppressNextClick = !isResizeEditing;
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
    void windowController.startDragging();
  }

  function handleCardMouseDown(event: MouseEvent): void {
    if (event.button !== 0) {
      return;
    }

    dragStartPosition = {
      x: event.clientX,
      y: event.clientY,
    };
    dragTriggered = false;
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
  }

  function handleCardContextMenu(event: MouseEvent): void {
    event.preventDefault();

    if (isResizeEditing) {
      return;
    }

    openContextMenuAt({ x: event.clientX, y: event.clientY });
  }

  function enterResizeEditing(): void {
    closeContextMenu({ refreshRestCycle: false });
    isResizeEditing = true;
    draftPetScale = savedPetScale;
    syncUi();
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
  }

  function saveResizeEditing(): void {
    savedPetScale = draftPetScale;
    savePetPreferences(preferencesStorage, { petScale: savedPetScale });
    isResizeEditing = false;
    syncUi();
    void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
  }

  function cancelResizeEditing(): void {
    draftPetScale = savedPetScale;
    isResizeEditing = false;
    syncUi();
    void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
  }

  function handleCloseWindow(): void {
    closeContextMenu();
    void windowController.closeWindow();
  }

  function handleContextMenuMouseEnter(): void {
    isContextMenuHovered = true;
    cancelScheduledContextMenuClose();
    void dispatchRuntimeCommand({ type: 'set-interactive', interactive: true });
  }

  function handleContextMenuMouseLeave(): void {
    isContextMenuHovered = false;
    scheduleContextMenuClose();
  }

  function handleDocumentMouseDown(event: MouseEvent): void {
    const target = event.target;

    if (isContextMenuOpen && target instanceof Node && !contextMenu.contains(target)) {
      closeContextMenu();
    }
  }

  function handleDocumentMouseMove(event: MouseEvent): void {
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

  function handleResizeHandleMouseDown(event: MouseEvent, handle: HTMLElement): void {
    if (event.button !== 0) {
      return;
    }

    const corner = handle.dataset.resizeCorner as ResizeCorner | undefined;

    if (!corner) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const pointerPosition = resolveStableResizePointerPosition(event);
    resizeDragStart = {
      x: pointerPosition.x,
      y: pointerPosition.y,
      scale: draftPetScale,
      xSign: resizeCornerSigns[corner].x,
      ySign: resizeCornerSigns[corner].y,
    };
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
  }

  syncUi();

  return {
    attach(): void {
      card.addEventListener('mousedown', handleCardMouseDown);
      card.addEventListener('contextmenu', handleCardContextMenu);
      contextMenu.addEventListener('mouseenter', handleContextMenuMouseEnter);
      contextMenu.addEventListener('mouseleave', handleContextMenuMouseLeave);
      resizeAction.addEventListener('click', enterResizeEditing);
      closeWindowAction.addEventListener('click', handleCloseWindow);
      saveResizeAction.addEventListener('click', saveResizeEditing);
      cancelResizeAction.addEventListener('click', cancelResizeEditing);
      resizeHandles.forEach((handle) => {
        handle.addEventListener('mousedown', (event) => {
          handleResizeHandleMouseDown(event, handle);
        });
      });
      document.addEventListener('mousedown', handleDocumentMouseDown);
      document.addEventListener('mousemove', handleDocumentMouseMove);
    },
    consumeSuppressedClick(): boolean {
      if (!suppressNextClick) {
        return false;
      }

      suppressNextClick = false;
      return true;
    },
    hasActivePointerGesture(): boolean {
      return dragStartPosition !== null || dragTriggered || resizeDragStart !== null || isResizeEditing;
    },
    isContextMenuOpen(): boolean {
      return isContextMenuOpen;
    },
    isResizeEditing(): boolean {
      return isResizeEditing;
    },
    syncPointerProtection({ x, y, cursorInsidePet }): void {
      if (!isContextMenuOpen) {
        return;
      }

      const cursorInsideMenu = isPointInsideContextMenuGraceRect(x, y);
      const cursorInsideProtectedRegion = cursorInsidePet || cursorInsideMenu;

      isContextMenuHovered = cursorInsideMenu;

      if (cursorInsideProtectedRegion) {
        cancelScheduledContextMenuClose();
        return;
      }

      scheduleContextMenuClose();
    },
  };
}
