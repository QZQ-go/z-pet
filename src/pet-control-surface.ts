import { clampPetScale, savePetPreferences } from './pet-preferences';
import type { PetRuntimeCommand } from './pet-runtime-contract';
import type { PetWindowController } from './pet-window';

const DRAG_THRESHOLD_PX = 8;
const CONTEXT_MENU_CLOSE_DELAY_MS = 2000;
const CONTEXT_MENU_GRACE_PX = 8;
const RESIZE_POINTER_POLL_INTERVAL_MS = 32;
const RESIZE_POINTER_POLL_FALLBACK_DELAY_MS = 48;

export type ResizeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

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
  windowController: Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'closeWindow' | 'getCursorPosition' | 'getWindowOuterPosition' | 'getScaleFactor'>;
  applyPetScale: (scale: number) => void;
  syncWindowLayout?: (layout: { petScale: number; isEditing: boolean; activeResizeCorner: ResizeCorner | null }) => void;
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

function resolveElementViewportRect(element: HTMLElement): {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
} {
  const rect = element.getBoundingClientRect();

  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

function resolveResizeScaleFromCorners(
  scaleFromX: number | null,
  scaleFromY: number | null,
  originScale: number,
): number | null {
  if (scaleFromX === null) {
    return scaleFromY;
  }

  if (scaleFromY === null) {
    return scaleFromX;
  }

  const deltaX = scaleFromX - originScale;
  const deltaY = scaleFromY - originScale;

  if (deltaX === 0) {
    return scaleFromY;
  }

  if (deltaY === 0) {
    return scaleFromX;
  }

  if (Math.sign(deltaX) === Math.sign(deltaY)) {
    return (scaleFromX + scaleFromY) / 2;
  }

  return Math.abs(deltaX) >= Math.abs(deltaY) ? scaleFromX : scaleFromY;
}

interface ResizeGeometryDragStart {
  corner: ResizeCorner;
  originScale: number;
  baseWidth: number;
  baseHeight: number;
  offsetX: number;
  offsetY: number;
  fixedLeft: number | null;
  fixedRight: number | null;
  fixedTop: number | null;
  fixedBottom: number | null;
}

function createResizeGeometryDragStart(
  corner: ResizeCorner,
  scale: number,
  overlay: HTMLElement,
  pointerPosition: { x: number; y: number },
): ResizeGeometryDragStart | null {
  if (!Number.isFinite(scale) || scale <= 0) {
    return null;
  }

  const overlayRect = resolveElementViewportRect(overlay);

  if (
    !Number.isFinite(overlayRect.width)
    || !Number.isFinite(overlayRect.height)
    || overlayRect.width <= 0
    || overlayRect.height <= 0
  ) {
    return null;
  }

  return {
    corner,
    originScale: scale,
    baseWidth: overlayRect.width / scale,
    baseHeight: overlayRect.height / scale,
    offsetX: corner.endsWith('left')
      ? pointerPosition.x - overlayRect.left
      : overlayRect.right - pointerPosition.x,
    offsetY: corner.startsWith('top')
      ? pointerPosition.y - overlayRect.top
      : overlayRect.bottom - pointerPosition.y,
    fixedLeft: corner.endsWith('right') ? overlayRect.left : null,
    fixedRight: corner.endsWith('left') ? overlayRect.right : null,
    fixedTop: corner.startsWith('bottom') ? overlayRect.top : null,
    fixedBottom: corner.startsWith('top') ? overlayRect.bottom : null,
  };
}

function resolveResizeScaleFromGeometry(
  dragStart: ResizeGeometryDragStart,
  pointerPosition: { x: number; y: number },
): number | null {
  const draggedLeft = dragStart.corner.endsWith('left')
    ? pointerPosition.x - dragStart.offsetX
    : null;
  const draggedRight = dragStart.corner.endsWith('right')
    ? pointerPosition.x + dragStart.offsetX
    : null;
  const draggedTop = dragStart.corner.startsWith('top')
    ? pointerPosition.y - dragStart.offsetY
    : null;
  const draggedBottom = dragStart.corner.startsWith('bottom')
    ? pointerPosition.y + dragStart.offsetY
    : null;
  const width = draggedLeft !== null && dragStart.fixedRight !== null
    ? dragStart.fixedRight - draggedLeft
    : draggedRight !== null && dragStart.fixedLeft !== null
      ? draggedRight - dragStart.fixedLeft
      : NaN;
  const height = draggedTop !== null && dragStart.fixedBottom !== null
    ? dragStart.fixedBottom - draggedTop
    : draggedBottom !== null && dragStart.fixedTop !== null
      ? draggedBottom - dragStart.fixedTop
      : NaN;
  const scaleFromX = Number.isFinite(width) && width > 0 && dragStart.baseWidth > 0
    ? width / dragStart.baseWidth
    : null;
  const scaleFromY = Number.isFinite(height) && height > 0 && dragStart.baseHeight > 0
    ? height / dragStart.baseHeight
    : null;

  return resolveResizeScaleFromCorners(scaleFromX, scaleFromY, dragStart.originScale);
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
  let resizePointerPollIntervalId: number | null = null;
  let resizePointerPollInFlight = false;
  let lastResizePointerPosition: { x: number; y: number } | null = null;
  let lastResizePointerEventTimestamp = 0;
  let resizeDragStart: {
    x: number;
    y: number;
    scale: number;
    xSign: number;
    ySign: number;
    corner: ResizeCorner;
    geometry: ResizeGeometryDragStart | null;
  } | null = null;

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
    syncWindowLayout?.({
      petScale: activeScale,
      isEditing: isResizeEditing,
      activeResizeCorner: resizeDragStart?.corner ?? null,
    });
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
    lastResizePointerPosition = null;
    lastResizePointerEventTimestamp = 0;
    resizePointerPollInFlight = false;
    if (resizePointerPollIntervalId !== null) {
      window.clearInterval(resizePointerPollIntervalId);
      resizePointerPollIntervalId = null;
    }
    window.removeEventListener('mousemove', handleWindowMouseMove);
    window.removeEventListener('mouseup', handleWindowMouseUp);
  }

  function updateResizeDraftFromPointer(pointerPosition: { x: number; y: number }): void {
    if (!resizeDragStart) {
      return;
    }

    if (
      lastResizePointerPosition
      && Math.abs(lastResizePointerPosition.x - pointerPosition.x) < 0.5
      && Math.abs(lastResizePointerPosition.y - pointerPosition.y) < 0.5
    ) {
      return;
    }

    lastResizePointerPosition = pointerPosition;

    const geometryScale = resizeDragStart.geometry
      ? resolveResizeScaleFromGeometry(resizeDragStart.geometry, pointerPosition)
      : null;

    if (geometryScale !== null) {
      draftPetScale = clampPetScale(geometryScale, { max: maxPetScale });
    } else {
      const deltaX = pointerPosition.x - resizeDragStart.x;
      const deltaY = pointerPosition.y - resizeDragStart.y;
      const inwardDelta = resolveResizeInwardDelta(deltaX * resizeDragStart.xSign, deltaY * resizeDragStart.ySign);
      draftPetScale = clampPetScale(resizeDragStart.scale - (inwardDelta / 200), { max: maxPetScale });
    }

    syncUi();
  }

  async function pollResizePointerPosition(): Promise<void> {
    if (!resizeDragStart || resizePointerPollInFlight) {
      return;
    }

    if ((Date.now() - lastResizePointerEventTimestamp) < RESIZE_POINTER_POLL_FALLBACK_DELAY_MS) {
      return;
    }

    resizePointerPollInFlight = true;

    try {
      const [cursorPosition, windowOuterPosition, scaleFactor] = await Promise.all([
        windowController.getCursorPosition(),
        windowController.getWindowOuterPosition(),
        windowController.getScaleFactor(),
      ]);

      if (!cursorPosition || !windowOuterPosition || !Number.isFinite(scaleFactor) || scaleFactor <= 0) {
        return;
      }

      updateResizeDraftFromPointer({
        x: (cursorPosition.x - windowOuterPosition.x) / scaleFactor,
        y: (cursorPosition.y - windowOuterPosition.y) / scaleFactor,
      });
    } finally {
      resizePointerPollInFlight = false;
    }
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
      lastResizePointerEventTimestamp = Date.now();
      updateResizeDraftFromPointer({
        x: event.clientX,
        y: event.clientY,
      });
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
    const pointerPosition = {
      x: event.clientX,
      y: event.clientY,
    };
    resizeDragStart = {
      x: pointerPosition.x,
      y: pointerPosition.y,
      scale: draftPetScale,
      xSign: resizeCornerSigns[corner].x,
      ySign: resizeCornerSigns[corner].y,
      corner,
      geometry: createResizeGeometryDragStart(corner, draftPetScale, resizeOverlay, pointerPosition),
    };
    lastResizePointerPosition = pointerPosition;
    lastResizePointerEventTimestamp = Date.now();
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    if (resizePointerPollIntervalId === null) {
      resizePointerPollIntervalId = window.setInterval(() => {
        void pollResizePointerPosition();
      }, RESIZE_POINTER_POLL_INTERVAL_MS);
    }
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
