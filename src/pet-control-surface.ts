import type { PetVisualSlot } from './pet-appearance';
import {
  clampDividerPercent,
  clampIdleRestDelayMs,
  clampPetScale,
  clampRestDurationMs,
  DEFAULT_DIVIDER_PERCENT,
  MAX_PET_SCALE,
  MIN_PET_SCALE,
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
const CONTEXT_MENU_SHADOW_SAFE_INSET_PX = 18;

export type ResizeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

function isMacOSRuntime(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  const tauriRuntimePresent = '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
  if (!tauriRuntimePresent) {
    return false;
  }

  const userAgent = navigator.userAgent || '';
  const platform = navigator.platform || '';
  return /mac/i.test(userAgent) || /mac/i.test(platform);
}

interface PetControlSurfaceElements {
  card: HTMLElement;
  contextMenu: HTMLElement;
  resizeAction: HTMLElement;
  settingsAction?: HTMLElement;
  closeWindowAction: HTMLElement;
  resizeOverlay: HTMLElement;
  resizeScaleLabel?: HTMLElement;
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
  dividerPercentInput?: HTMLInputElement;
  dividerHeadOutput?: HTMLOutputElement;
  dividerBodyOutput?: HTMLOutputElement;
  appearancePreviews?: Partial<Record<PetVisualSlot, HTMLImageElement>>;
  appearanceStatusTexts?: Partial<Record<PetVisualSlot, HTMLElement>>;
  appearanceInputs?: Partial<Record<PetVisualSlot, HTMLInputElement>>;
  appearanceResetActions?: Partial<Record<PetVisualSlot, HTMLElement>>;
}

interface CreatePetControlSurfaceOptions extends PetControlSurfaceElements {
  initialPetScale: number;
  initialRestConfig?: PetRuntimeRestConfig;
  initialDividerPercent?: number;
  initialAppearanceSources?: Partial<Record<PetVisualSlot, string>>;
  initialAppearancePreviewSources?: Partial<Record<PetVisualSlot, string>>;
  maxPetScale?: number;
  preferencesStorage: Pick<Storage, 'setItem'>;
  windowController: Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'startResizing' | 'getWindowOuterSize' | 'closeWindow'>;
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
  getActiveResizeCorner(): ResizeCorner | null;
  syncResizePreviewScale(scale: number): void;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
}

interface UiStateSnapshot {
  activeScale: number;
  isResizeEditing: boolean;
}

const supportedVisualSlots: PetVisualSlot[] = ['idle', 'working', 'rest-phone', 'rest-tiptoe'];


function formatDurationLabel(durationMs: number): string {
  const seconds = durationMs / 1000;
  return Number.isInteger(seconds) ? `${seconds} 秒` : `${seconds.toFixed(1)} 秒`;
}

function formatDividerPercentLabel(label: string, value: number): string {
  return `${label}：${value}%`;
}

function formatResizeScaleLabel(scale: number, maxScale: number): string {
  const effectiveMaxScale = Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxScale));
  const labelRange = effectiveMaxScale - MIN_PET_SCALE;

  if (labelRange <= 0) {
    return '100%';
  }

  const normalizedScale = (scale - MIN_PET_SCALE) / labelRange;
  const clampedPercentage = Math.max(0, Math.min(1, normalizedScale));
  const displayPercentage = 5 + (clampedPercentage * 95);

  return `${Math.round(displayPercentage)}%`;
}

function clampContextMenuAxis(position: number, size: number, viewportSize: number): number {
  const shadowSafeInset = Math.min(CONTEXT_MENU_SHADOW_SAFE_INSET_PX, Math.max(0, (viewportSize - size) / 2));
  const minPosition = shadowSafeInset;
  const maxPosition = viewportSize - size - shadowSafeInset;

  if (maxPosition < minPosition) {
    return Math.max(0, Math.min(position, viewportSize - size));
  }

  return Math.max(minPosition, Math.min(position, maxPosition));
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

function resolveDragOriginElement(card: HTMLElement): HTMLElement | null {
  if (card.matches('.pet-card')) {
    return card;
  }

  return card.querySelector<HTMLElement>('.pet-card');
}

export function createPetControlSurface({
  card,
  contextMenu,
  resizeAction,
  settingsAction,
  closeWindowAction,
  resizeOverlay,
  resizeScaleLabel,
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
  dividerPercentInput,
  dividerHeadOutput,
  dividerBodyOutput,
  appearancePreviews = {},
  appearanceStatusTexts = {},
  appearanceInputs = {},
  appearanceResetActions = {},
  initialPetScale,
  initialRestConfig = DEFAULT_PET_REST_CONFIG,
  initialDividerPercent = DEFAULT_DIVIDER_PERCENT,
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
  let activeResizeCorner: ResizeCorner | null = null;
  let manualResizeSession: {
    corner: ResizeCorner;
    startScreenX: number;
    startScreenY: number;
    startScale: number;
  } | null = null;
  let activeRestConfig: PetRuntimeRestConfig = { ...initialRestConfig };
  let activeDividerPercent = clampDividerPercent(initialDividerPercent);
  let activeAppearanceSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearanceSources };
  let currentAppearancePreviewSources: Partial<Record<PetVisualSlot, string>> = { ...initialAppearancePreviewSources };
  const effectiveMaxPetScale = typeof maxPetScale === 'number'
    ? Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxPetScale))
    : MAX_PET_SCALE;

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

    if (dividerPercentInput) {
      dividerPercentInput.value = String(activeDividerPercent);
    }

    if (dividerHeadOutput) {
      dividerHeadOutput.textContent = formatDividerPercentLabel('头部区域', activeDividerPercent);
    }

    if (dividerBodyOutput) {
      dividerBodyOutput.textContent = formatDividerPercentLabel('其他区域', 100 - activeDividerPercent);
    }

    supportedVisualSlots.forEach((slot) => {
      const previewSource = currentAppearancePreviewSources[slot] ?? initialAppearancePreviewSources[slot] ?? '';
      const isCustomized = Boolean(activeAppearanceSources[slot]);

      if (appearancePreviews[slot]) {
        appearancePreviews[slot]?.setAttribute('src', previewSource);
      }

      if (appearanceStatusTexts[slot]) {
        appearanceStatusTexts[slot].textContent = isCustomized ? '已自定义素材' : '当前使用默认素材';
      }

      if (appearanceResetActions[slot]) {
        (appearanceResetActions[slot] as HTMLButtonElement).disabled = !isCustomized;
      }
    });
  }

  function syncUi(
    previousState: UiStateSnapshot = captureUiState(),
    options: { syncWindow?: boolean } = {},
  ): void {
    const nextScale = getActiveScale();

    applyPetScale(nextScale);

    contextMenu.hidden = !isContextMenuOpen;
    contextMenu.style.left = `${contextMenuPosition.x}px`;
    contextMenu.style.top = `${contextMenuPosition.y}px`;
    resizeOverlay.hidden = !isResizeEditing;
    if (resizeScaleLabel) {
      resizeScaleLabel.hidden = !isResizeEditing;
      resizeScaleLabel.textContent = formatResizeScaleLabel(nextScale, effectiveMaxPetScale);
    }
    resizeHandles.forEach((handle) => {
      handle.hidden = !isResizeEditing;
    });
    saveResizeAction.hidden = !isResizeEditing;
    cancelResizeAction.hidden = !isResizeEditing;
    syncSettingsUi();

    if (options.syncWindow !== false) {
      syncWindowLayout?.({
        petScale: nextScale,
        previousPetScale: previousState.activeScale,
        isEditing: isResizeEditing,
        wasEditing: previousState.isResizeEditing,
        activeResizeCorner: activeResizeCorner,
      });
    }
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
      x: clampContextMenuAxis(contextMenuPosition.x, menuRect.width, window.innerWidth),
      y: clampContextMenuAxis(contextMenuPosition.y, menuRect.height, window.innerHeight),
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
    manualResizeSession = null;
    window.removeEventListener('mousemove', handleWindowMouseMove);
    window.removeEventListener('mouseup', handleWindowMouseUp);
  }

  function resolveManualResizeScaleFromScreenDelta(
    corner: ResizeCorner,
    dragStart: { startScreenX: number; startScreenY: number; startScale: number },
    pointerPosition: { x: number; y: number },
  ): number {
    const widthDelta = corner.endsWith('left')
      ? dragStart.startScreenX - pointerPosition.x
      : pointerPosition.x - dragStart.startScreenX;
    const heightDelta = corner.startsWith('top')
      ? dragStart.startScreenY - pointerPosition.y
      : pointerPosition.y - dragStart.startScreenY;
    const scaleDeltaFromWidth = widthDelta / 360;
    const scaleDeltaFromHeight = heightDelta / 480;
    const combinedScaleDelta = Math.abs(scaleDeltaFromWidth) >= Math.abs(scaleDeltaFromHeight)
      ? scaleDeltaFromWidth
      : scaleDeltaFromHeight;

    return clampPetScale(dragStart.startScale + combinedScaleDelta, { max: maxPetScale });
  }

  function startManualResizeSession(corner: ResizeCorner, event: MouseEvent): void {
    manualResizeSession = {
      corner,
      startScreenX: event.screenX,
      startScreenY: event.screenY,
      startScale: draftPetScale,
    };

    activeResizeCorner = corner;
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
  }

  function persistPreferences(): void {
    savePetPreferences(preferencesStorage, {
      petScale: savedPetScale,
      restConfig: activeRestConfig,
      appearanceSources: activeAppearanceSources,
      dividerPercent: activeDividerPercent,
    });
  }

  function enterResizeEditing(): void {
    const previousState = captureUiState();
    closeContextMenu({ refreshRestCycle: false });
    isSettingsOpen = false;
    isResizeEditing = true;
    activeResizeCorner = null;
    draftPetScale = savedPetScale;
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
  }

  function saveResizeEditing(): void {
    const previousState = captureUiState();
    savedPetScale = draftPetScale;
    isResizeEditing = false;
    activeResizeCorner = null;
    manualResizeSession = null;
    persistPreferences();
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
  }

  function cancelResizeEditing(): void {
    const previousState = captureUiState();
    draftPetScale = savedPetScale;
    isResizeEditing = false;
    activeResizeCorner = null;
    manualResizeSession = null;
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
    if (manualResizeSession) {
      const previousState = captureUiState();
      draftPetScale = resolveManualResizeScaleFromScreenDelta(
        manualResizeSession.corner,
        manualResizeSession,
        { x: event.screenX, y: event.screenY },
      );
      syncUi(previousState);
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

    const dragOriginElement = resolveDragOriginElement(card);
    const target = event.target;

    if (!dragOriginElement || !(target instanceof Node) || !dragOriginElement.contains(target)) {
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
    activeResizeCorner = corner;

    if (isMacOSRuntime()) {
      startManualResizeSession(corner, event);
      return;
    }

    void windowController.startResizing?.(corner).then((started) => {
      if (!started) {
        startManualResizeSession(corner, event);
      }
    });
  }

  function updateRestConfig(partialConfig: Partial<PetRuntimeRestConfig>): void {
    activeRestConfig = {
      ...activeRestConfig,
      ...partialConfig,
    };
    syncSettingsUi();
    applyRestConfig?.(activeRestConfig);
    persistPreferences();
  }

  function updateDividerPercent(value: number): void {
    activeDividerPercent = clampDividerPercent(value);
    syncSettingsUi();
    persistPreferences();
  }

  function resetLocalSettingsState(): void {
    activeRestConfig = { ...DEFAULT_PET_REST_CONFIG };
    activeDividerPercent = DEFAULT_DIVIDER_PERCENT;
    activeAppearanceSources = {};
    currentAppearancePreviewSources = { ...initialAppearancePreviewSources };
    syncSettingsUi();
    persistPreferences();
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
    persistPreferences();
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
    persistPreferences();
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
      dividerPercentInput?.addEventListener('input', () => {
        updateDividerPercent(Number(dividerPercentInput.value));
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
      return dragStartPosition !== null || dragTriggered || activeResizeCorner !== null || isResizeEditing || isSettingsOpen;
    },
    isContextMenuOpen(): boolean {
      return isContextMenuOpen;
    },
    isResizeEditing(): boolean {
      return isResizeEditing;
    },
    getActiveResizeCorner(): ResizeCorner | null {
      return activeResizeCorner;
    },
    syncResizePreviewScale(scale: number): void {
      if (!isResizeEditing) {
        return;
      }

      const previousState = captureUiState();
      draftPetScale = clampPetScale(scale, { max: maxPetScale });
      syncUi(previousState, { syncWindow: false });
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
