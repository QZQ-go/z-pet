import type { PetVisualSlot } from './pet-appearance';
import {
  clampIdleRestDelayMs,
  clampPetScale,
  clampRestDurationMs,
  savePetPreferences,
} from './pet-preferences';
import {
  DEFAULT_PET_REST_CONFIG,
  type PetRuntimeCommand,
  type PetRuntimeRestConfig,
} from './pet-runtime-contract';
import type { PetWindowController } from './pet-window';

const DRAG_THRESHOLD_PX = 8;
const CONTEXT_MENU_CLOSE_DELAY_MS = 2000;
const CONTEXT_MENU_GRACE_PX = 8;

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
  settingsAction?: HTMLElement;
  closeWindowAction: HTMLElement;
  resizeOverlay: HTMLElement;
  saveResizeAction: HTMLElement;
  cancelResizeAction: HTMLElement;
  resizeHandles: HTMLElement[];
  settingsPanel?: HTMLElement;
  closeSettingsAction?: HTMLElement;
  resetSettingsAction?: HTMLElement;
  idleRestDelayInput?: HTMLInputElement;
  idleRestDelayOutput?: HTMLOutputElement;
  restDurationInput?: HTMLInputElement;
  restDurationOutput?: HTMLOutputElement;
  appearancePreviews?: Partial<Record<PetVisualSlot, HTMLImageElement>>;
  appearanceStatusTexts?: Partial<Record<PetVisualSlot, HTMLElement>>;
  appearanceInputs?: Partial<Record<PetVisualSlot, HTMLInputElement>>;
  appearanceResetActions?: Partial<Record<PetVisualSlot, HTMLElement>>;
}

interface CreatePetControlSurfaceOptions extends PetControlSurfaceElements {
  initialPetScale: number;
  initialRestConfig?: PetRuntimeRestConfig;
  initialAppearanceSources?: Partial<Record<PetVisualSlot, string>>;
  initialAppearancePreviewSources?: Partial<Record<PetVisualSlot, string>>;
  maxPetScale?: number;
  preferencesStorage: Pick<Storage, 'setItem'>;
  windowController: Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'closeWindow'>;
  applyPetScale: (scale: number) => void;
  syncWindowLayout?: (layout: {
    petScale: number;
    previousPetScale: number;
    isEditing: boolean;
    wasEditing: boolean;
    activeResizeCorner: ResizeCorner | null;
  }) => void;
  applyRestConfig?: (restConfig: PetRuntimeRestConfig) => void;
  applyAppearanceSource?: (slot: PetVisualSlot, source: string | null) => void;
  resetSettings?: () => void;
  openSettingsWindow?: () => void | Promise<void>;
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

interface UiStateSnapshot {
  activeScale: number;
  isResizeEditing: boolean;
}

const supportedVisualSlots: PetVisualSlot[] = ['idle', 'working', 'rest-phone', 'rest-tiptoe'];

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

function resolveElementViewportRect(element: HTMLElement) {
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

function resolveResizeReferenceElement(handle: HTMLElement, overlay: HTMLElement): HTMLElement {
  const visualFrame = handle.closest<HTMLElement>('.pet-visual-frame');
  return visualFrame ?? overlay;
}

function createResizeGeometryDragStart(
  corner: ResizeCorner,
  scale: number,
  referenceElement: HTMLElement,
  pointerPosition: { x: number; y: number },
): ResizeGeometryDragStart | null {
  if (!Number.isFinite(scale) || scale <= 0) {
    return null;
  }

  const referenceRect = resolveElementViewportRect(referenceElement);

  if (
    !Number.isFinite(referenceRect.width)
    || !Number.isFinite(referenceRect.height)
    || referenceRect.width <= 0
    || referenceRect.height <= 0
  ) {
    return null;
  }

  return {
    corner,
    originScale: scale,
    baseWidth: referenceRect.width / scale,
    baseHeight: referenceRect.height / scale,
    offsetX: corner.endsWith('left')
      ? pointerPosition.x - referenceRect.left
      : referenceRect.right - pointerPosition.x,
    offsetY: corner.startsWith('top')
      ? pointerPosition.y - referenceRect.top
      : referenceRect.bottom - pointerPosition.y,
    fixedLeft: corner.endsWith('right') ? referenceRect.left : null,
    fixedRight: corner.endsWith('left') ? referenceRect.right : null,
    fixedTop: corner.startsWith('bottom') ? referenceRect.top : null,
    fixedBottom: corner.startsWith('top') ? referenceRect.bottom : null,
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

function formatDurationLabel(durationMs: number): string {
  const seconds = durationMs / 1000;
  return Number.isInteger(seconds) ? `${seconds} 秒` : `${seconds.toFixed(1)} 秒`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
        return;
      }

      reject(new Error('Unsupported file reader result'));
    }, { once: true });
    reader.addEventListener('error', () => reject(new Error(`Failed to read file: ${file.name}`)), { once: true });
    reader.readAsDataURL(file);
  });
}

export function createPetControlSurface({
  card,
  contextMenu,
  resizeAction,
  settingsAction,
  closeWindowAction,
  resizeOverlay,
  saveResizeAction,
  cancelResizeAction,
  resizeHandles,
  settingsPanel,
  closeSettingsAction,
  resetSettingsAction,
  idleRestDelayInput,
  idleRestDelayOutput,
  restDurationInput,
  restDurationOutput,
  appearancePreviews = {},
  appearanceStatusTexts = {},
  appearanceInputs = {},
  appearanceResetActions = {},
  initialPetScale,
  initialRestConfig = DEFAULT_PET_REST_CONFIG,
  initialAppearanceSources = {},
  initialAppearancePreviewSources = {},
  maxPetScale,
  preferencesStorage,
  windowController,
  applyPetScale,
  syncWindowLayout,
  applyRestConfig,
  applyAppearanceSource,
  resetSettings,
  openSettingsWindow,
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
  let isSettingsOpen = false;
  let contextMenuPosition = { x: 0, y: 0 };
  let contextMenuCloseTimeoutId: number | null = null;
  let lastResizePointerPosition: { x: number; y: number } | null = null;
  let resizeDragStart: {
    x: number;
    y: number;
    scale: number;
    xSign: number;
    ySign: number;
    corner: ResizeCorner;
    geometry: ResizeGeometryDragStart | null;
  } | null = null;
  let activeRestConfig: PetRuntimeRestConfig = { ...initialRestConfig };
  let activeAppearanceSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearanceSources };
  let currentAppearancePreviewSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearancePreviewSources };

  function getActiveScale(): number {
    return isResizeEditing ? draftPetScale : savedPetScale;
  }

  function captureUiState(): UiStateSnapshot {
    return {
      activeScale: getActiveScale(),
      isResizeEditing,
    };
  }

  function syncSettingsUi(): void {
    settingsPanel?.toggleAttribute('hidden', !isSettingsOpen);

    if (idleRestDelayInput) {
      idleRestDelayInput.value = String(activeRestConfig.idleRestDelayMs);
    }

    if (idleRestDelayOutput) {
      idleRestDelayOutput.textContent = formatDurationLabel(activeRestConfig.idleRestDelayMs);
    }

    if (restDurationInput) {
      restDurationInput.value = String(activeRestConfig.restDurationMs);
    }

    if (restDurationOutput) {
      restDurationOutput.textContent = formatDurationLabel(activeRestConfig.restDurationMs);
    }

    supportedVisualSlots.forEach((slot) => {
      const previewSource = currentAppearancePreviewSources[slot] ?? initialAppearancePreviewSources[slot] ?? '';
      const isCustomized = Boolean(activeAppearanceSources[slot]);

      if (appearancePreviews[slot]) {
        appearancePreviews[slot]?.setAttribute('src', previewSource);
      }

      if (appearanceStatusTexts[slot]) {
        appearanceStatusTexts[slot]!.textContent = isCustomized ? '已自定义素材' : '当前使用默认素材';
      }

      if (appearanceResetActions[slot]) {
        (appearanceResetActions[slot] as HTMLButtonElement).disabled = !isCustomized;
      }
    });
  }

  function syncUi(previousState: UiStateSnapshot = captureUiState()): void {
    const nextScale = getActiveScale();

    contextMenu.hidden = !isContextMenuOpen;
    contextMenu.style.left = `${contextMenuPosition.x}px`;
    contextMenu.style.top = `${contextMenuPosition.y}px`;
    resizeOverlay.hidden = !isResizeEditing;
    resizeHandles.forEach((handle) => {
      handle.hidden = !isResizeEditing;
    });
    saveResizeAction.hidden = !isResizeEditing;
    cancelResizeAction.hidden = !isResizeEditing;
    syncSettingsUi();
    applyPetScale(nextScale);
    syncWindowLayout?.({
      petScale: nextScale,
      previousPetScale: previousState.activeScale,
      isEditing: isResizeEditing,
      wasEditing: previousState.isResizeEditing,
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

    if (options.refreshRestCycle && !isResizeEditing && !isSettingsOpen) {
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
    const previousState = captureUiState();
    const geometryScale = resizeDragStart.geometry
      ? resolveResizeScaleFromGeometry(resizeDragStart.geometry, pointerPosition)
      : null;

    if (geometryScale !== null) {
      draftPetScale = clampPetScale(geometryScale, { max: maxPetScale });
    } else {
      const deltaX = pointerPosition.x - resizeDragStart.x;
      const deltaY = pointerPosition.y - resizeDragStart.y;
      const inwardDelta = resolveResizeInwardDelta(
        deltaX * resizeDragStart.xSign,
        deltaY * resizeDragStart.ySign,
      );
      draftPetScale = clampPetScale(resizeDragStart.scale - (inwardDelta / 200), { max: maxPetScale });
    }

    syncUi(previousState);
  }

  function persistPreferences(): void {
    savePetPreferences(preferencesStorage, {
      petScale: savedPetScale,
      restConfig: activeRestConfig,
      appearanceSources: activeAppearanceSources,
    });
  }

  function enterResizeEditing(): void {
    const previousState = captureUiState();
    closeContextMenu({ refreshRestCycle: false });
    isSettingsOpen = false;
    isResizeEditing = true;
    draftPetScale = savedPetScale;
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
  }

  function saveResizeEditing(): void {
    const previousState = captureUiState();
    savedPetScale = draftPetScale;
    isResizeEditing = false;
    persistPreferences();
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
  }

  function cancelResizeEditing(): void {
    const previousState = captureUiState();
    draftPetScale = savedPetScale;
    isResizeEditing = false;
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
  }

  function openLocalSettingsPanel(): void {
    const previousState = captureUiState();
    closeContextMenu({ refreshRestCycle: false });
    isResizeEditing = false;
    isSettingsOpen = true;
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
  }

  function closeLocalSettingsPanel(): void {
    if (!isSettingsOpen) {
      return;
    }

    const previousState = captureUiState();
    isSettingsOpen = false;
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
  }

  function handleSettingsAction(): void {
    if (settingsPanel) {
      openLocalSettingsPanel();
      return;
    }

    closeContextMenu();
    void openSettingsWindow?.();
  }

  function handleCloseWindow(): void {
    closeContextMenu();
    closeLocalSettingsPanel();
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
    if (!isContextMenuOpen || isResizeEditing || isSettingsOpen) {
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

  function handleWindowMouseUp(): void {
    const shouldRefreshRestCycle = dragTriggered && !isContextMenuOpen && !isResizeEditing && !isSettingsOpen;
    resetDragTracking();

    if (shouldRefreshRestCycle) {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    }
  }

  function handleWindowMouseMove(event: MouseEvent): void {
    if (resizeDragStart) {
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

    if (isResizeEditing || isSettingsOpen) {
      return;
    }

    openContextMenuAt({ x: event.clientX, y: event.clientY });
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
      geometry: createResizeGeometryDragStart(
        corner,
        draftPetScale,
        resolveResizeReferenceElement(handle, resizeOverlay),
        pointerPosition,
      ),
    };
    lastResizePointerPosition = pointerPosition;
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
  }

  function updateRestConfig(partialConfig: Partial<PetRuntimeRestConfig>): void {
    activeRestConfig = {
      ...activeRestConfig,
      ...partialConfig,
    };
    syncSettingsUi();
    applyRestConfig?.(activeRestConfig);
  }

  function resetLocalSettingsState(): void {
    activeRestConfig = { ...DEFAULT_PET_REST_CONFIG };
    activeAppearanceSources = {};
    currentAppearancePreviewSources = { ...initialAppearancePreviewSources };
    syncSettingsUi();
  }

  async function handleAppearanceInputChange(slot: PetVisualSlot): Promise<void> {
    const input = appearanceInputs[slot];
    const file = input?.files?.[0];

    if (!file) {
      return;
    }

    const dataUrl = await readFileAsDataUrl(file);
    activeAppearanceSources = {
      ...activeAppearanceSources,
      [slot]: dataUrl,
    };
    currentAppearancePreviewSources = {
      ...currentAppearancePreviewSources,
      [slot]: dataUrl,
    };
    syncSettingsUi();
    applyAppearanceSource?.(slot, dataUrl);
  }

  function handleAppearanceReset(slot: PetVisualSlot): void {
    activeAppearanceSources = Object.fromEntries(
      Object.entries(activeAppearanceSources).filter(([currentSlot]) => currentSlot !== slot),
    ) as Partial<Record<PetVisualSlot, string>>;
    currentAppearancePreviewSources = {
      ...currentAppearancePreviewSources,
      [slot]: initialAppearancePreviewSources[slot] ?? '',
    };
    syncSettingsUi();
    applyAppearanceSource?.(slot, null);
  }

  syncUi();

  return {
    attach(): void {
      card.addEventListener('mousedown', handleCardMouseDown);
      card.addEventListener('contextmenu', handleCardContextMenu);
      contextMenu.addEventListener('mouseenter', handleContextMenuMouseEnter);
      contextMenu.addEventListener('mouseleave', handleContextMenuMouseLeave);
      resizeAction.addEventListener('click', enterResizeEditing);
      settingsAction?.addEventListener('click', handleSettingsAction);
      closeWindowAction.addEventListener('click', handleCloseWindow);
      saveResizeAction.addEventListener('click', saveResizeEditing);
      cancelResizeAction.addEventListener('click', cancelResizeEditing);
      closeSettingsAction?.addEventListener('click', closeLocalSettingsPanel);
      resetSettingsAction?.addEventListener('click', () => {
        resetLocalSettingsState();
        resetSettings?.();
      });
      idleRestDelayInput?.addEventListener('input', () => {
        updateRestConfig({ idleRestDelayMs: clampIdleRestDelayMs(Number(idleRestDelayInput.value)) });
      });
      restDurationInput?.addEventListener('input', () => {
        updateRestConfig({ restDurationMs: clampRestDurationMs(Number(restDurationInput.value)) });
      });
      supportedVisualSlots.forEach((slot) => {
        appearanceInputs[slot]?.addEventListener('change', () => {
          void handleAppearanceInputChange(slot);
        });
        appearanceResetActions[slot]?.addEventListener('click', () => {
          handleAppearanceReset(slot);
        });
      });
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
      return dragStartPosition !== null || dragTriggered || resizeDragStart !== null || isResizeEditing || isSettingsOpen;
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
