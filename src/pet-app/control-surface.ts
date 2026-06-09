import type { PetAppearanceConfig, PetVisualSlot } from '../asset-store/pet-appearance';
import { createAppearancePreviewSources } from '../state/pet-appearance-preferences';
import { createPetControlSurfaceSettings } from '../state/pet-control-surface-settings';
import {
	clampIdleRestDelayMs,
	clampPetScale,
	clampRestDurationMs,
	MIN_PET_SCALE,
} from '../state/pet-preferences';
import type { PetPreferencesService } from '../state/pet-preferences-service';
import {
  PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS,
  type PetRuntimeCommand,
  type PetRuntimeRestConfig,
} from '../runtime/pet-runtime-contract';
import { openPetChatWindow } from '../shell/pet-chat-window';
import { closePetConsoleWindow, isPetConsoleWindowOpen, openPetConsoleWindow } from '../shell/pet-console-window';
import { openPetLabWindow } from '../shell/pet-lab-window';
import type { PetWindowController } from '../shell/pet-window';
import { MAX_RESIZE_CONFIGURABLE_PET_SCALE } from './layout';
import type { MountedPetAppElements } from "./mounted-elements";

const DRAG_THRESHOLD_PX = 8;
const CONTEXT_MENU_CLOSE_DELAY_MS = 2000;
const CONTEXT_MENU_GRACE_PX = 8;
const CONTEXT_MENU_SHADOW_SAFE_INSET_PX = 18;
const RESIZE_EXIT_CLOSING_ANIMATION_MS = 200;
const RESIZE_INTERACTIVE_REGION_GRACE_PX = 10;
const RESIZE_CONTROL_COLUMN_HORIZONTAL_GRACE_PX = 18;
const RESIZE_CONTROL_COLUMN_VERTICAL_GRACE_PX = 44;
const RESIZE_POINTER_RELEASE_GRACE_MS = 120;
const RESIZE_HIT_TEST_DEBUG_STORAGE_KEY = 'z-pet:debug-resize-hit-test';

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

function shouldUseManualResize(): boolean {
  return isMacOSRuntime();
}

interface PetControlSurfaceElements {
  card: HTMLElement;
  contextMenu: HTMLElement;
  chatAction?: HTMLElement;
  labAction?: HTMLElement;
  resizeAction: HTMLElement;
  settingsAction?: HTMLElement;
  hidePetAction?: HTMLElement;
  closeWindowAction: HTMLElement;
  resizeOverlay: HTMLElement;
  resizeSlider?: HTMLInputElement;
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
  appearancePreviews?: Partial<Record<PetVisualSlot, HTMLImageElement>>;
  appearanceStatusTexts?: Partial<Record<PetVisualSlot, HTMLElement>>;
  appearanceInputs?: Partial<Record<PetVisualSlot, HTMLInputElement>>;
  appearanceResetActions?: Partial<Record<PetVisualSlot, HTMLElement>>;
}

interface CreatePetControlSurfaceOptions extends PetControlSurfaceElements {
  configuredPetScale: number;
  resolveAppearancePreviewSources?: () => Partial<Record<PetVisualSlot, string>>;
  maxPetScale?: number;
  preferencesService: PetPreferencesService;
  windowController: Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'startResizing' | 'getWindowOuterSize' | 'hideWindow' | 'closeWindow'>;
  applyPetScale: (
    scale: number,
    options?: {
      resizeLayoutActive?: boolean;
      resizeCanvasScale?: number;
      resizePreviewAnchorScale?: number;
    },
  ) => void;
  syncWindowLayout?: (layout: {
    petScale: number;
    previousPetScale: number;
    resizeCanvasScale?: number;
    isEditing: boolean;
    wasEditing: boolean;
    activeResizeCorner: ResizeCorner | null;
  }) => Promise<void> | void;
  openChatWindow?: () => void | Promise<void>;
  openLabWindow?: () => void | Promise<void>;
  openSettingsWindow?: () => void | Promise<void>;
  closeSettingsWindow?: () => void | Promise<void>;
  isSettingsWindowOpen?: () => boolean | Promise<boolean>;
  dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
}

export interface PetControlSurface {
  attach(): void;
  consumeSuppressedClick(): boolean;
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  isResizeEditing(): boolean;
  hasActiveManualResizeSession(): boolean;
  getActiveResizeCorner(): ResizeCorner | null;
  isResizeInteractiveAt(pointer: { x: number; y: number; cursorInsidePet: boolean }): boolean;
  syncResizePreviewScale(scale: number): void;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
}

interface UiStateSnapshot {
  activeScale: number;
  isResizeEditing: boolean;
}

const supportedVisualSlots: PetVisualSlot[] = ['idle', 'working', 'rest-phone', 'rest-tiptoe', 'rest-popsicle', 'rest-looking', 'feedback-head-pat', 'feedback-shy', 'feedback-phone-call', 'feedback-thinking', 'expression', 'expression-singing', 'expression-crying', 'expression-angry', 'expression-happy', 'expression-sleepy', 'expression-smug', 'expression-confused'];


function formatDurationLabel(durationMs: number): string {
  const seconds = durationMs / 1000;
  return Number.isInteger(seconds) ? `${seconds} 秒` : `${seconds.toFixed(1)} 秒`;
}

function formatResizeScaleLabel(scale: number, maxScale: number): string {
  return `${resolvePercentageFromResizeScale(scale, maxScale)}%`;
}

function parseResizeScalePercentage(value: string): number | null {
  const normalizedValue = value.trim().replace(/%$/, '').trim();

  if (!/^\d+(?:\.\d+)?$/.test(normalizedValue)) {
    return null;
  }

  const percentage = Number(normalizedValue);
  return Number.isFinite(percentage) ? percentage : null;
}

function resolveResizeEditableMaxScale(maxScale?: number): number {
  const requestedMaxScale = typeof maxScale === 'number'
    ? maxScale
    : MAX_RESIZE_CONFIGURABLE_PET_SCALE;

  return Math.min(
    MAX_RESIZE_CONFIGURABLE_PET_SCALE,
    Math.max(MIN_PET_SCALE, requestedMaxScale),
  );
}

function resolveScaleFromResizePercentage(percentage: number, maxScale: number): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedPercentage = Math.max(
    MIN_PET_SCALE * 100,
    Math.min(effectiveMaxScale * 100, percentage),
  );

  return clampPetScale(clampedPercentage / 100, { max: effectiveMaxScale });
}

function resolvePercentageFromResizeScale(scale: number, maxScale: number): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  return Math.round(clampPetScale(scale, { max: effectiveMaxScale }) * 100);
}

function clampConfiguredScaleForResizeEditing(scale: number, maxScale?: number): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedScale = clampPetScale(scale, { max: effectiveMaxScale });

  return Math.abs(clampedScale - effectiveMaxScale) < 0.0001
    ? effectiveMaxScale
    : clampedScale;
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

function clearDocumentSelection(): void {
  document.getSelection()?.removeAllRanges();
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
  chatAction,
  labAction,
  resizeAction,
  settingsAction,
  hidePetAction,
  closeWindowAction,
  resizeOverlay,
  resizeSlider,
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
  appearancePreviews = {},
  appearanceStatusTexts = {},
  appearanceInputs = {},
  appearanceResetActions = {},
  configuredPetScale,
  resolveAppearancePreviewSources = () => ({}),
  maxPetScale,
  preferencesService,
  windowController,
  applyPetScale,
  syncWindowLayout,
  openChatWindow,
  openLabWindow,
  openSettingsWindow,
  closeSettingsWindow,
  isSettingsWindowOpen,
  dispatchRuntimeCommand,
}: CreatePetControlSurfaceOptions): PetControlSurface {
  let dragStartPosition: { x: number; y: number } | null = null;
  let suppressNextClick = false;
  let dragTriggered = false;
  let savedPetScale = clampConfiguredScaleForResizeEditing(configuredPetScale, maxPetScale);
  let draftPetScale = savedPetScale;
  let isContextMenuOpen = false;
  let isContextMenuHovered = false;
  let isResizeEditing = false;
  let isResizeExitSettling = false;
  let isResizeExitClosing = false;
	let isSettingsOpen = false;
	let contextMenuPosition = { x: 0, y: 0 };
	let contextMenuCloseTimeoutId: number | null = null;
	let activeResizeCorner: ResizeCorner | null = null;
	let lastResizeCorner: ResizeCorner | null = null;
	let pendingResizeExitCorner: ResizeCorner | null = null;
	let manualResizeSession: {
    corner: ResizeCorner;
    startScreenX: number;
		startScreenY: number;
		startScale: number;
  } | null = null;
  let isResizePointerSessionActive = false;
  let resizePointerReleaseTimeoutId: number | null = null;
  let isResizeScaleInputEditing = false;
  let resizePreviewAnchorScale = savedPetScale;
  let resizeScaleLabelValue: HTMLElement | null = null;
  let resizeHitTestDebugOverlay: HTMLElement | null = null;
  let isSettingsWindowOpenCached = false;
	let isAttached = false;
	const initialPreferenceSnapshotScale = clampPetScale(
		preferencesService.getSnapshot().petScale,
	);
	let shouldIgnorePreAttachPreferenceScale =
		Math.abs(initialPreferenceSnapshotScale - savedPetScale) > 0.0001;
	const effectiveMaxPetScale = resolveResizeEditableMaxScale(maxPetScale);
	const settings = createPetControlSurfaceSettings({
		preferencesService,
		resolveAppearancePreviewSources,
	});
	preferencesService.subscribe((snapshot) => {
		const nextSavedPetScale = clampConfiguredScaleForResizeEditing(
			snapshot.petScale,
			maxPetScale,
		);

		if (
			!isAttached
			&& shouldIgnorePreAttachPreferenceScale
			&& Math.abs(nextSavedPetScale - initialPreferenceSnapshotScale) <= 0.0001
		) {
			shouldIgnorePreAttachPreferenceScale = false;
			syncSettingsUi();
			return;
		}

		shouldIgnorePreAttachPreferenceScale = false;
		savedPetScale = nextSavedPetScale;
		if (!isResizeEditing) {
			draftPetScale = savedPetScale;
		}

		syncSettingsUi();
	});

  function getActiveScale(): number {
    return isResizeEditing ? draftPetScale : savedPetScale;
  }

  function captureUiState(): UiStateSnapshot {
    return {
      activeScale: getActiveScale(),
      isResizeEditing,
    };
  }

  function ensureResizeScaleEditor(): void {
    if (!resizeScaleLabel || resizeScaleLabelValue) {
      return;
    }

    const document = resizeScaleLabel.ownerDocument;
    const currentLabel = resizeScaleLabel.textContent?.trim() || formatResizeScaleLabel(getActiveScale(), effectiveMaxPetScale);
    const value = document.createElement('span');

    value.className = 'pet-resize-scale-label__value';
    value.dataset.resizeScaleLabelValue = '';
    value.textContent = currentLabel;
    value.contentEditable = 'false';
    value.setAttribute('role', 'textbox');
    value.setAttribute('aria-label', '目标大小百分比');

    resizeScaleLabel.textContent = '';
    resizeScaleLabel.append(value);
    resizeScaleLabel.title = '双击输入目标大小';

    resizeScaleLabelValue = value;
  }

  function setResizeScaleInputEditing(isEditing: boolean): void {
    if (!resizeScaleLabel || !resizeScaleLabelValue) {
      return;
    }

    isResizeScaleInputEditing = isEditing;
    resizeScaleLabel.toggleAttribute('data-editing', isEditing);
    resizeScaleLabelValue.contentEditable = isEditing ? 'plaintext-only' : 'false';
  }

  function syncResizeScaleLabel(nextScale: number): void {
    if (!resizeScaleLabel) {
      return;
    }

    ensureResizeScaleEditor();
    resizeScaleLabel.hidden = !areResizeControlsVisible();

    if (!resizeScaleLabelValue || isResizeScaleInputEditing) {
      return;
    }

    resizeScaleLabelValue.textContent = formatResizeScaleLabel(nextScale, effectiveMaxPetScale);
  }

  function syncResizeSlider(nextScale: number): void {
    if (!resizeSlider) {
      return;
    }

    resizeSlider.hidden = !areResizeControlsVisible();
    resizeSlider.min = String(Math.round(MIN_PET_SCALE * 100));
    resizeSlider.max = String(Math.round(effectiveMaxPetScale * 100));
    resizeSlider.value = String(
      resolvePercentageFromResizeScale(nextScale, effectiveMaxPetScale),
    );
  }

  function isResizeHitTestDebugEnabled(): boolean {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.has('debugResizeHitTest')
        || window.localStorage?.getItem(RESIZE_HIT_TEST_DEBUG_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function getResizeControlsPanel(): HTMLElement | null {
    return resizeSlider?.closest<HTMLElement>('.pet-resize-controls')
      ?? saveResizeAction.closest<HTMLElement>('.pet-resize-controls');
  }

  function formatDebugRect(label: string, element: HTMLElement | null | undefined): string {
    if (!element) {
      return `${label}: <missing>`;
    }

    const rect = element.getBoundingClientRect();
    return `${label}: x=${Math.round(rect.left)} y=${Math.round(rect.top)} w=${Math.round(rect.width)} h=${Math.round(rect.height)}`;
  }

  function formatDebugRawRect(
    label: string,
    rect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'> | null,
  ): string {
    if (!rect) {
      return `${label}: <missing>`;
    }

    return `${label}: x=${Math.round(rect.left)} y=${Math.round(rect.top)} w=${Math.round(rect.right - rect.left)} h=${Math.round(rect.bottom - rect.top)}`;
  }

  function syncResizeHitTestDebugVisibility(): void {
    if (!resizeHitTestDebugOverlay) {
      return;
    }

    resizeHitTestDebugOverlay.hidden = !isResizeEditing || !isResizeHitTestDebugEnabled();
  }

  function syncResizeHitTestDebugOverlay({
    pointer,
    cursorInsidePet,
    interactive,
  }: {
    pointer: { x: number; y: number };
    cursorInsidePet: boolean;
    interactive: boolean;
  }): void {
    if (!isResizeHitTestDebugEnabled()) {
      syncResizeHitTestDebugVisibility();
      return;
    }

    if (!resizeHitTestDebugOverlay) {
      resizeHitTestDebugOverlay = resizeOverlay.ownerDocument.createElement('output');
      resizeHitTestDebugOverlay.className = 'pet-resize-hit-test-debug';
      resizeHitTestDebugOverlay.dataset.resizeHitTestDebug = '';
      resizeHitTestDebugOverlay.setAttribute('aria-live', 'polite');
      resizeOverlay.append(resizeHitTestDebugOverlay);
    }

    resizeHitTestDebugOverlay.hidden = !isResizeEditing;
    resizeHitTestDebugOverlay.textContent = [
      `interactive=${interactive} cursorInsidePet=${cursorInsidePet}`,
      `pointer: x=${Math.round(pointer.x)} y=${Math.round(pointer.y)}`,
      formatDebugRect('panel', getResizeControlsPanel()),
      formatDebugRect('slider', resizeSlider),
      formatDebugRect('actions', saveResizeAction.closest<HTMLElement>('.pet-resize-actions')),
      formatDebugRect('save', saveResizeAction),
      formatDebugRect('cancel', cancelResizeAction),
      formatDebugRawRect('control-column', getResizeControlColumnRect()),
    ].join('\n');
  }

	function syncSettingsUi(): void {
		const activeRestConfig = settings.getRestConfig();
		const activeAppearanceSources = settings.getAppearanceSources();
		const currentAppearancePreviewSources =
			settings.getAppearancePreviewSources();

		settingsPanel?.toggleAttribute('hidden', !isSettingsOpen);

    if (settingsAction && openSettingsWindow) {
      settingsAction.textContent = isSettingsWindowOpenCached ? '关闭控制台' : '打开控制台';
    }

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
      const previewSource = currentAppearancePreviewSources[slot] ?? '';
      const hasPreviewSource = previewSource.trim().length > 0;
      const isCustomized = Boolean(activeAppearanceSources[slot]);

      if (appearancePreviews[slot]) {
        const preview = appearancePreviews[slot];
        const emptyPreview = preview?.parentElement?.querySelector<HTMLElement>(`[data-settings-empty-preview="${slot}"]`);

        if (hasPreviewSource) {
          preview?.setAttribute('src', previewSource);
          if (preview) {
            preview.hidden = false;
          }
        } else {
          preview?.removeAttribute('src');
          if (preview) {
            preview.hidden = true;
          }
        }

        emptyPreview?.toggleAttribute('hidden', hasPreviewSource);
      }

      if (appearanceStatusTexts[slot]) {
        appearanceStatusTexts[slot].textContent = isCustomized ? '已自定义素材' : '当前使用默认素材';
      }

      if (appearanceResetActions[slot]) {
        (appearanceResetActions[slot] as HTMLButtonElement).disabled = !isCustomized;
      }
    });
  }

  function isResizeChromeVisible(): boolean {
    return isResizeEditing || isResizeExitSettling || isResizeExitClosing;
  }

  function isResizeLayoutActive(): boolean {
    return isResizeEditing || isResizeExitSettling;
  }

  function areResizeControlsVisible(): boolean {
    return isResizeEditing || isResizeExitSettling;
  }

  function waitForResizeExitClosingAnimation(): Promise<void> {
    return new Promise((resolve) => {
      window.setTimeout(resolve, RESIZE_EXIT_CLOSING_ANIMATION_MS);
    });
  }

  async function syncUi(
    previousState: UiStateSnapshot = captureUiState(),
    options: { syncWindow?: boolean } = {},
  ): Promise<void> {
    const nextScale = getActiveScale();
    const resizeChromeVisible = isResizeChromeVisible();
    const resizeControlsVisible = areResizeControlsVisible();

    const resizeLayoutActive = isResizeLayoutActive();
    const resizeCanvasScale = resizeLayoutActive || previousState.isResizeEditing
      ? effectiveMaxPetScale
      : undefined;
    applyPetScale(nextScale, {
      resizeLayoutActive,
      resizeCanvasScale,
      resizePreviewAnchorScale: resizeLayoutActive
        ? resizePreviewAnchorScale
        : undefined,
    });

    contextMenu.hidden = !isContextMenuOpen;
    contextMenu.style.left = `${contextMenuPosition.x}px`;
    contextMenu.style.top = `${contextMenuPosition.y}px`;
    resizeOverlay.hidden = !resizeChromeVisible;
    if (isResizeExitClosing) {
      resizeOverlay.dataset.resizeExitClosing = 'true';
    } else {
      delete resizeOverlay.dataset.resizeExitClosing;
    }
    syncResizeScaleLabel(nextScale);
    syncResizeSlider(nextScale);
    resizeHandles.forEach((handle) => {
      handle.hidden = true;
    });
    saveResizeAction.hidden = !resizeControlsVisible;
    cancelResizeAction.hidden = !resizeControlsVisible;
    syncResizeHitTestDebugVisibility();
    syncSettingsUi();

	    if (options.syncWindow !== false) {
			const windowSyncResizeCorner =
				!isResizeEditing && previousState.isResizeEditing
					? pendingResizeExitCorner
					: activeResizeCorner;

	      await syncWindowLayout?.({
	        petScale: nextScale,
	        previousPetScale: previousState.activeScale,
          resizeCanvasScale,
	        isEditing: isResizeEditing,
	        wasEditing: previousState.isResizeEditing,
	        activeResizeCorner: windowSyncResizeCorner,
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
    void dispatchRuntimeCommand({ type: 'close-context-menu-pose', delayMs: PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS });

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
    void dispatchRuntimeCommand({ type: 'open-context-menu-pose' });
    void dispatchRuntimeCommand({ type: 'set-interactive', interactive: true });
  }

  function resetDragTracking(): void {
    clearDocumentSelection();
    dragStartPosition = null;
    dragTriggered = false;
    manualResizeSession = null;
    window.removeEventListener('mousemove', handleWindowMouseMove);
    window.removeEventListener('mouseup', handleWindowMouseUp);
  }

  function cancelResizePointerRelease(): void {
    if (resizePointerReleaseTimeoutId === null) {
      return;
    }

    window.clearTimeout(resizePointerReleaseTimeoutId);
    resizePointerReleaseTimeoutId = null;
  }

  function releaseResizePointerSessionSoon(): void {
    cancelResizePointerRelease();
    resizePointerReleaseTimeoutId = window.setTimeout(() => {
      resizePointerReleaseTimeoutId = null;
      isResizePointerSessionActive = false;
      void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
    }, RESIZE_POINTER_RELEASE_GRACE_MS);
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

    return clampConfiguredScaleForResizeEditing(
      dragStart.startScale + combinedScaleDelta,
      maxPetScale,
    );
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

	function enterResizeEditing(): void {
    const previousState = captureUiState();
    clearDocumentSelection();
    closeContextMenu({ refreshRestCycle: false });
    isSettingsOpen = false;
    isResizeEditing = true;
    activeResizeCorner = null;
    lastResizeCorner = null;
    pendingResizeExitCorner = null;
    draftPetScale = savedPetScale;
    resizePreviewAnchorScale = effectiveMaxPetScale;
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
  }

	function handleResizeAction(): void {
		enterResizeEditing();
	}

  function handleResizeSliderInput(): void {
    if (!isResizeEditing || !resizeSlider) {
      return;
    }

    const previousState = captureUiState();
    draftPetScale = resolveScaleFromResizePercentage(
      Number(resizeSlider.value),
      effectiveMaxPetScale,
    );
    void syncUi(previousState, { syncWindow: false });
  }

  function startResizeScaleInputEditing(event: MouseEvent): void {
    if (!isResizeEditing) {
      return;
    }

    ensureResizeScaleEditor();

    if (!resizeScaleLabelValue) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    cancelResizePointerRelease();
    isResizePointerSessionActive = true;

    resizeScaleLabelValue.textContent = formatResizeScaleLabel(draftPetScale, effectiveMaxPetScale);
    setResizeScaleInputEditing(true);
    resizeScaleLabelValue.focus();

    const selection = resizeScaleLabelValue.ownerDocument.getSelection();
    const range = resizeScaleLabelValue.ownerDocument.createRange();
    range.selectNodeContents(resizeScaleLabelValue);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function finishResizeScaleInputEditing(options: { commit: boolean }): void {
    if (!isResizeScaleInputEditing) {
      return;
    }

    if (options.commit && resizeScaleLabelValue) {
      const percentage = parseResizeScalePercentage(resizeScaleLabelValue.textContent ?? '');

      if (percentage !== null) {
        const previousState = captureUiState();
        draftPetScale = resolveScaleFromResizePercentage(percentage, effectiveMaxPetScale);
        setResizeScaleInputEditing(false);
        syncUi(previousState, { syncWindow: false });
        return;
      }
    }

    setResizeScaleInputEditing(false);
    syncResizeScaleLabel(getActiveScale());
    releaseResizePointerSessionSoon();
  }

  function handleResizeScaleInputKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      finishResizeScaleInputEditing({ commit: true });
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      finishResizeScaleInputEditing({ commit: false });
    }
  }

  async function finishResizeExit(previousState: UiStateSnapshot): Promise<void> {
    try {
      await syncUi(previousState);
    } finally {
      pendingResizeExitCorner = null;
      isResizeExitSettling = false;
      isResizeExitClosing = true;
      await syncUi(captureUiState(), { syncWindow: false });
      await waitForResizeExitClosingAnimation();
      isResizeExitClosing = false;
      await syncUi(captureUiState(), { syncWindow: false });
    }
  }

  function saveResizeEditing(): void {
    if (isResizeExitSettling) {
      return;
    }

    const previousState = captureUiState();
    finishResizeScaleInputEditing({ commit: true });
    isResizeExitClosing = false;
    savedPetScale = draftPetScale;
		pendingResizeExitCorner = activeResizeCorner ?? lastResizeCorner;
		isResizeEditing = false;
    isResizeExitSettling = true;
		activeResizeCorner = null;
		manualResizeSession = null;
    isResizePointerSessionActive = false;
		settings.saveConfiguredScale(savedPetScale);
		void finishResizeExit(previousState).then(() => {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    });
	}

  function cancelResizeEditing(): void {
    if (isResizeExitSettling) {
      return;
    }

    const previousState = captureUiState();
    finishResizeScaleInputEditing({ commit: false });
    isResizeExitClosing = false;
    draftPetScale = savedPetScale;
    pendingResizeExitCorner = activeResizeCorner ?? lastResizeCorner;
    isResizeEditing = false;
    isResizeExitSettling = true;
    activeResizeCorner = null;
    manualResizeSession = null;
    isResizePointerSessionActive = false;
    void finishResizeExit(previousState).then(() => {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    });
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

  async function handleSettingsAction(): Promise<void> {
    if (openSettingsWindow) {
      closeContextMenu();
      isSettingsWindowOpenCached = await (isSettingsWindowOpen?.() ?? isSettingsWindowOpenCached);
      if (isSettingsWindowOpenCached) {
        await closeSettingsWindow?.();
        isSettingsWindowOpenCached = false;
        void syncUi(captureUiState(), { syncWindow: false });
        return;
      }

      await openSettingsWindow();
      isSettingsWindowOpenCached = true;
      void syncUi(captureUiState(), { syncWindow: false });
      return;
    }

    if (settingsPanel) {
      openLocalSettingsPanel();
    }
  }

  function handleChatAction(): void {
    closeContextMenu();
    void openChatWindow?.();
  }

  function handleLabAction(): void {
    closeContextMenu();
    void openLabWindow?.();
  }

  function handleHidePet(): void {
    closeContextMenu();
    closeLocalSettingsPanel();
    void windowController.hideWindow?.();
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
    const completedManualResizeSession = manualResizeSession;

    if (completedManualResizeSession) {
      resetDragTracking();
      activeResizeCorner = null;
      releaseResizePointerSessionSoon();
      return;
    }

    const shouldRefreshRestCycle = dragTriggered && !isContextMenuOpen && !isResizeEditing && !isSettingsOpen;
    resetDragTracking();
    releaseResizePointerSessionSoon();

    if (shouldRefreshRestCycle) {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    }
  }

  function isPointInsideRect(
    point: { x: number; y: number },
    rect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>,
    paddingX = 0,
    paddingY = paddingX,
  ): boolean {
    return point.x >= rect.left - paddingX
      && point.x <= rect.right + paddingX
      && point.y >= rect.top - paddingY
      && point.y <= rect.bottom + paddingY;
  }

  function isVisibleElement(element: HTMLElement | undefined | null): element is HTMLElement {
    return Boolean(element && !element.hidden);
  }

  function getVisibleElementRect(element: HTMLElement | undefined | null): DOMRect | null {
    return isVisibleElement(element)
      ? element.getBoundingClientRect()
      : null;
  }

  function mergeRects(
    rects: Array<Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'> | null>,
  ): Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'> | null {
    const visibleRects = rects.filter((rect): rect is Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'> => {
      return Boolean(rect && rect.right > rect.left && rect.bottom > rect.top);
    });

    if (visibleRects.length === 0) {
      return null;
    }

    return {
      left: Math.min(...visibleRects.map((rect) => rect.left)),
      top: Math.min(...visibleRects.map((rect) => rect.top)),
      right: Math.max(...visibleRects.map((rect) => rect.right)),
      bottom: Math.max(...visibleRects.map((rect) => rect.bottom)),
    };
  }

  function getResizeControlColumnRect(): Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'> | null {
    const resizeControls = getResizeControlsPanel();
    const resizeActions = saveResizeAction.closest<HTMLElement>('.pet-resize-actions');
    return mergeRects([
      getVisibleElementRect(resizeControls),
      getVisibleElementRect(resizeSlider),
      getVisibleElementRect(resizeScaleLabel),
      getVisibleElementRect(resizeActions),
      getVisibleElementRect(saveResizeAction),
      getVisibleElementRect(cancelResizeAction),
    ]);
  }

  function isPointInsideElement(
    element: HTMLElement | undefined | null,
    point: { x: number; y: number },
    padding = RESIZE_INTERACTIVE_REGION_GRACE_PX,
  ): boolean {
    return isVisibleElement(element)
      && isPointInsideRect(point, element.getBoundingClientRect(), padding);
  }

  function isPointInsideResizeControls(point: { x: number; y: number }): boolean {
    const resizeControls = getResizeControlsPanel();
    const resizeActions = saveResizeAction.closest<HTMLElement>('.pet-resize-actions');
    const resizeControlColumn = getResizeControlColumnRect();

    if (
      resizeControlColumn
      && isPointInsideRect(
        point,
        resizeControlColumn,
        RESIZE_CONTROL_COLUMN_HORIZONTAL_GRACE_PX,
        RESIZE_CONTROL_COLUMN_VERTICAL_GRACE_PX,
      )
    ) {
      return true;
    }

    if (isPointInsideElement(resizeControls, point)) {
      return true;
    }

    if (isPointInsideElement(resizeSlider, point)) {
      return true;
    }

    if (isPointInsideElement(resizeScaleLabel, point)) {
      return true;
    }

    if (isPointInsideElement(saveResizeAction, point)) {
      return true;
    }

    if (isPointInsideElement(cancelResizeAction, point)) {
      return true;
    }

    if (isPointInsideElement(resizeActions, point)) {
      return true;
    }

    return resizeHandles.some((handle) => isPointInsideElement(handle, point));
  }

  function isResizeInteractiveTarget(target: EventTarget | null): boolean {
    if (!isResizeEditing || !(target instanceof Node)) {
      return false;
    }

    const resizeControls = resizeSlider?.closest<HTMLElement>('.pet-resize-controls')
      ?? saveResizeAction.closest<HTMLElement>('.pet-resize-controls');
    const resizeActions = saveResizeAction.closest<HTMLElement>('.pet-resize-actions');
    return card.contains(target)
      || Boolean(resizeControls?.contains(target))
      || Boolean(resizeSlider?.contains(target))
      || Boolean(resizeScaleLabel?.contains(target))
      || saveResizeAction.contains(target)
      || cancelResizeAction.contains(target)
      || Boolean(resizeActions?.contains(target))
      || resizeHandles.some((handle) => !handle.hidden && handle.contains(target));
  }

  function handleWindowMouseDownCapture(event: MouseEvent): void {
    if (!isResizeInteractiveTarget(event.target)) {
      return;
    }

    cancelResizePointerRelease();
    isResizePointerSessionActive = true;
    void dispatchRuntimeCommand({ type: 'set-interactive', interactive: true });
  }

  function handleWindowMouseUpCapture(): void {
    if (!isResizePointerSessionActive && activeResizeCorner === null) {
      return;
    }

    if (!manualResizeSession) {
      activeResizeCorner = null;
    }
    releaseResizePointerSessionSoon();
  }

  function handleWindowMouseMove(event: MouseEvent): void {
    if (manualResizeSession) {
      const previousState = captureUiState();
      draftPetScale = resolveManualResizeScaleFromScreenDelta(
        manualResizeSession.corner,
        manualResizeSession,
        { x: event.screenX, y: event.screenY },
      );
      void syncUi(previousState);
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

    void refreshSettingsWindowState();
    openContextMenuAt({ x: event.clientX, y: event.clientY });
  }

  async function refreshSettingsWindowState(): Promise<void> {
    if (!isSettingsWindowOpen || !openSettingsWindow) {
      return;
    }

    isSettingsWindowOpenCached = await isSettingsWindowOpen();
    await syncUi(captureUiState(), { syncWindow: false });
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
    clearDocumentSelection();
    cancelResizePointerRelease();
    isResizePointerSessionActive = true;
    activeResizeCorner = corner;
    lastResizeCorner = corner;

    if (shouldUseManualResize()) {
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
		const nextRestConfig = {
			...settings.getRestConfig(),
			...partialConfig,
		};
		settings.updateRestConfig(nextRestConfig);
	}

	function resetLocalSettingsState(): void {
		settings.reset();
	}

  async function handleAppearanceInputChange(slot: PetVisualSlot): Promise<void> {
    const input = appearanceInputs[slot];
    const file = input?.files?.[0];

    if (!file) {
      return;
    }

		const dataUrl = await readFileAsDataUrl(file);
		settings.setAppearanceSource(slot, dataUrl);
	}

	function handleAppearanceReset(slot: PetVisualSlot): void {
		settings.resetAppearanceSource(slot);
	}

  syncUi();

  return {
    attach(): void {
			isAttached = true;
      card.addEventListener('mousedown', handleCardMouseDown);
      card.addEventListener('contextmenu', handleCardContextMenu);
      contextMenu.addEventListener('mouseenter', handleContextMenuMouseEnter);
      contextMenu.addEventListener('mouseleave', handleContextMenuMouseLeave);
      chatAction?.addEventListener('click', handleChatAction);
      labAction?.addEventListener('click', handleLabAction);
      resizeAction.addEventListener('click', handleResizeAction);
      settingsAction?.addEventListener('click', () => {
        void handleSettingsAction();
      });
      hidePetAction?.addEventListener('click', handleHidePet);
      closeWindowAction.addEventListener('click', handleCloseWindow);
      saveResizeAction.addEventListener('click', saveResizeEditing);
      cancelResizeAction.addEventListener('click', cancelResizeEditing);
      resizeSlider?.addEventListener('input', handleResizeSliderInput);
      resizeScaleLabel?.addEventListener('dblclick', startResizeScaleInputEditing);
      ensureResizeScaleEditor();
      resizeScaleLabelValue?.addEventListener('keydown', handleResizeScaleInputKeyDown);
      resizeScaleLabelValue?.addEventListener('blur', () => {
        finishResizeScaleInputEditing({ commit: true });
      });
      window.addEventListener('mousedown', handleWindowMouseDownCapture, true);
      window.addEventListener('mouseup', handleWindowMouseUpCapture, true);
      closeSettingsAction?.addEventListener('click', closeLocalSettingsPanel);
      resetSettingsAction?.addEventListener('click', () => {
        resetLocalSettingsState();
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
      return dragStartPosition !== null
        || dragTriggered
        || activeResizeCorner !== null
        || manualResizeSession !== null
        || isResizePointerSessionActive
        || isResizeScaleInputEditing
        || isResizeExitSettling
        || isResizeExitClosing
        || isSettingsOpen;
    },
    isContextMenuOpen(): boolean {
      return isContextMenuOpen;
    },
    isResizeEditing(): boolean {
      return isResizeEditing;
    },
    hasActiveManualResizeSession(): boolean {
      return manualResizeSession !== null;
    },
    getActiveResizeCorner(): ResizeCorner | null {
      return activeResizeCorner;
    },
    isResizeInteractiveAt({ x, y, cursorInsidePet }): boolean {
      if (!isResizeEditing && !isResizeExitSettling && !isResizeExitClosing) {
        syncResizeHitTestDebugVisibility();
        return false;
      }

      const interactive = cursorInsidePet || isPointInsideResizeControls({ x, y });
      syncResizeHitTestDebugOverlay({
        pointer: { x, y },
        cursorInsidePet,
        interactive,
      });
      return interactive;
    },
    syncResizePreviewScale(scale: number): void {
      if (!isResizeEditing) {
        return;
      }

      const previousState = captureUiState();
      draftPetScale = clampConfiguredScaleForResizeEditing(scale, maxPetScale);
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

interface CreateMountedPetControlSurfaceOptions {
	elements: MountedPetAppElements;
	getActiveAppearance: () => PetAppearanceConfig;
	configuredPetScale: number;
	maxPetScale: number;
	preferencesService: PetPreferencesService;
	windowController: PetWindowController;
	applyPetScale: (
		scale: number,
		options?: {
			resizeLayoutActive?: boolean;
			resizeCanvasScale?: number;
			resizePreviewAnchorScale?: number;
		},
	) => void;
	syncWindowLayout: (layout: {
		petScale: number;
		previousPetScale: number;
		resizeCanvasScale?: number;
		isEditing: boolean;
		wasEditing: boolean;
		activeResizeCorner: ResizeCorner | null;
	}) => void;
	dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
}

export function createMountedPetControlSurface({
	elements,
	getActiveAppearance,
	configuredPetScale,
	maxPetScale,
	preferencesService,
	windowController,
	applyPetScale,
	syncWindowLayout,
	dispatchRuntimeCommand,
}: CreateMountedPetControlSurfaceOptions): PetControlSurface {
	return createPetControlSurface({
		card: elements.card,
		contextMenu: elements.contextMenu,
		chatAction: elements.chatAction,
		labAction: elements.labAction,
		resizeAction: elements.resizeAction,
		settingsAction: elements.settingsAction,
		hidePetAction: elements.hidePetAction,
		closeWindowAction: elements.closeWindowAction,
		resizeOverlay: elements.resizeOverlay,
		resizeSlider: elements.resizeSlider,
		resizeScaleLabel: elements.resizeScaleLabel,
		saveResizeAction: elements.saveResizeAction,
		cancelResizeAction: elements.cancelResizeAction,
		resizeHandles: elements.resizeHandles,
		settingsPanel: elements.settingsPanel ?? undefined,
		closeSettingsAction: elements.closeSettingsAction ?? undefined,
		resetSettingsAction: elements.resetSettingsAction ?? undefined,
		idleRestDelayInput: elements.idleRestDelayInput ?? undefined,
		idleRestDelayOutput: elements.idleRestDelayOutput ?? undefined,
		restDurationInput: elements.restDurationInput ?? undefined,
		restDurationOutput: elements.restDurationOutput ?? undefined,
		appearancePreviews: elements.appearancePreviews,
		appearanceStatusTexts: elements.appearanceStatusTexts,
		appearanceInputs: elements.appearanceInputs,
		appearanceResetActions: elements.appearanceResetActions,
		configuredPetScale,
		resolveAppearancePreviewSources() {
			return createAppearancePreviewSources(getActiveAppearance());
		},
		maxPetScale,
		preferencesService,
		windowController,
		applyPetScale,
		syncWindowLayout,
		openChatWindow() {
			return openPetChatWindow();
		},
		openLabWindow() {
			return openPetLabWindow();
		},
		openSettingsWindow() {
			return openPetConsoleWindow();
		},
		closeSettingsWindow() {
			return closePetConsoleWindow();
		},
		isSettingsWindowOpen() {
			return isPetConsoleWindowOpen();
		},
		dispatchRuntimeCommand,
	});
}
