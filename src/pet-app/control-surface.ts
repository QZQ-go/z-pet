import type { PetAppearanceConfig, PetVisualSlot } from '../asset-store/pet-appearance';
import { createAppearancePreviewSources } from '../state/pet-appearance-preferences';
import { createPetControlSurfaceSettings } from '../state/pet-control-surface-settings';
import {
	clampIdleRestDelayMs,
	clampPetScale,
	clampRestDurationMs,
	sanitizePerformancePowerMode,
} from '../state/pet-preferences';
import type { PetPreferencesService } from '../state/pet-preferences-service';
import {
  PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS,
  type PetRuntimeCommand,
  type PetRuntimeRestConfig,
} from '../runtime/pet-runtime-contract';
import type { PetWindowController } from '../shell/pet-window';
import type { MountedPetAppElements } from "./mounted-elements";
import { resolvePetResizeStrategy } from "./resize-strategy";
import { isMacOSTauriRuntime } from "./runtime-environment";
import {
  resolvePetLayoutContract,
  type PetLayoutContract,
  type PetWindowLayoutMode,
} from "./layout";
import { clampContextMenuAxis, resolveContextMenuWindowLayout } from "./control-surface-menu";
import {
  clampConfiguredScaleForResizeEditing,
  formatResizeScaleLabel,
  parseResizeScalePercentage,
  resolveManualResizeScaleFromScreenDelta,
  resolveResizeEditableMaxScale,
  resolveScaleFromResizePercentage,
  type ResizeCorner,
} from "./control-surface-resize-actions";
import { createDefaultControlSurfaceWindowActions } from "./control-surface-window-actions";
import { persistPetHostPreference } from './preferences-persistence';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';

const DRAG_THRESHOLD_PX = 8;
const CONTEXT_MENU_CLOSE_DELAY_MS = 2000;
const CONTEXT_MENU_GRACE_PX = 8;
const RESIZE_EXIT_CLOSING_ANIMATION_MS = 200;
const RESIZE_INTERACTIVE_REGION_GRACE_PX = 10;
const RESIZE_CONTROL_COLUMN_HORIZONTAL_GRACE_PX = 18;
const RESIZE_CONTROL_COLUMN_VERTICAL_GRACE_PX = 44;
const RESIZE_POINTER_RELEASE_GRACE_MS = 120;
const RESIZE_HIT_TEST_DEBUG_STORAGE_KEY = 'z-pet:debug-resize-hit-test';

export type { ResizeCorner };

function shouldUseManualResize(): boolean {
  return isMacOSTauriRuntime();
}

interface PetControlSurfaceElements {
  card: HTMLElement;
  contextMenu: HTMLElement;
  chatAction?: HTMLElement;
  labAction?: HTMLElement;
  resizeAction: HTMLElement;
  settingsAction?: HTMLElement;
  performancePowerModeAction?: HTMLElement;
  toggleWorkingAction?: HTMLElement;
  hidePetAction?: HTMLElement;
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
  performancePowerModeInputs?: HTMLInputElement[];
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
  windowController: Pick<PetWindowController, 'focusWindow' | 'startDragging' | 'startResizing' | 'getWindowOuterSize' | 'hideWindow' | 'closeWindow'> & Partial<Pick<PetWindowController, 'getWindowOuterPosition' | 'getScaleFactor' | 'getWorkAreaAt'>>;
  applyPetScale: (
    scale: number,
    options?: {
      resizeLayoutActive?: boolean;
      layoutMode?: PetWindowLayoutMode;
      layoutContract?: PetLayoutContract;
      layoutTransitionFrom?: PetLayoutContract;
    },
  ) => void;
  syncWindowLayout?: (layout: {
    petScale: number;
    previousPetScale: number;
    isEditing: boolean;
    wasEditing: boolean;
    layoutMode?: PetWindowLayoutMode;
    previousLayoutMode?: PetWindowLayoutMode;
    activeResizeCorner: ResizeCorner | null;
    layoutContract?: PetLayoutContract;
  }) => Promise<void> | void;
  openChatWindow?: () => void | Promise<void>;
  openStoryWindow?: () => void | Promise<void>;
  openLabWindow?: () => void | Promise<void>;
  openSettingsWindow?: () => void | Promise<void>;
  openResizeEditor?: () => void | Promise<void>;
  isSettingsWindowOpen?: () => boolean | Promise<boolean>;
  dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
}

export interface PetControlSurface {
  attach(): void;
  syncWorkingState(isWorking: boolean): void;
  consumeSuppressedClick(): boolean;
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  isContextMenuLayoutActive(): boolean;
  closeContextMenu(): void;
  openContextMenuAt(position: { x: number; y: number }): void;
  onContextMenuVisibilityChange(listener: (isOpen: boolean) => void): () => void;
  isResizeEditing(): boolean;
  getWindowLayoutMode(): PetWindowLayoutMode;
  hasActiveManualResizeSession(): boolean;
  getActiveResizeCorner(): ResizeCorner | null;
  isResizeInteractiveAt(pointer: { x: number; y: number; cursorInsidePet: boolean }): boolean;
  syncResizePreviewScale(scale: number): void;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
}

interface UiStateSnapshot {
  activeScale: number;
  isResizeEditing: boolean;
  layoutMode: PetWindowLayoutMode;
}

const supportedVisualSlots: PetVisualSlot[] = ['idle', 'working', 'rest-phone', 'rest-tiptoe', 'rest-popsicle', 'rest-looking', 'feedback-head-pat', 'feedback-shy', 'feedback-phone-call', 'feedback-thinking', 'expression', 'expression-singing', 'expression-crying', 'expression-angry', 'expression-happy', 'expression-sleepy', 'expression-smug', 'expression-confused'];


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
  performancePowerModeAction,
  toggleWorkingAction,
  hidePetAction,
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
  performancePowerModeInputs = [],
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
  openStoryWindow,
  openLabWindow,
  openSettingsWindow,
  openResizeEditor,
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
  let contextMenuLayout: PetLayoutContract | undefined;
  let contextMenuRequestId = 0;
  let isContextMenuPositioning = false;
  let menuWindowTransition: Promise<void> | null = null;
  let appliedLayout: PetLayoutContract | undefined;
  let uiSyncVersion = 0;
  const canExpandMenuWindow = Boolean(windowController.getWorkAreaAt && windowController.getWindowOuterPosition && windowController.getScaleFactor && syncWindowLayout);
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
  let resizeScaleLabelValue: HTMLElement | null = null;
  let resizeHitTestDebugOverlay: HTMLElement | null = null;
		let isAttached = false;
		const contextMenuVisibilityListeners = new Set<(isOpen: boolean) => void>();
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

  function getWindowLayoutMode(): PetWindowLayoutMode {
    if (isResizeLayoutActive()) {
      return 'resize-editing';
    }

    return (isContextMenuOpen && (!canExpandMenuWindow || contextMenuLayout)) || isSettingsOpen
      ? 'interactive-overlay'
      : 'idle';
  }

  function captureUiState(): UiStateSnapshot {
    return {
      activeScale: getActiveScale(),
      isResizeEditing,
      layoutMode: getWindowLayoutMode(),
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
    return saveResizeAction.closest<HTMLElement>('.pet-resize-actions');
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

    const performancePowerMode = preferencesService.getSnapshot().performancePowerMode;
    performancePowerModeInputs.forEach((input) => {
      input.checked = input.value === performancePowerMode;
    });
    if (performancePowerModeAction) {
      const isLowPower = performancePowerMode === 'low-power';
      performancePowerModeAction.setAttribute('aria-checked', isLowPower ? 'true' : 'false');
      performancePowerModeAction.dataset.checked = isLowPower ? 'true' : 'false';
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

  function syncWorkingState(isWorking: boolean): void {
    if (!toggleWorkingAction) {
      return;
    }

    toggleWorkingAction.textContent = isWorking ? '闲置模式' : '工作模式';
    toggleWorkingAction.setAttribute('aria-checked', isWorking ? 'true' : 'false');
    toggleWorkingAction.dataset.checked = isWorking ? 'true' : 'false';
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
    const layoutMode = getWindowLayoutMode();
    const syncVersion = ++uiSyncVersion;
    const targetMenuLayout = contextMenuLayout;
    const transitionFrom = canExpandMenuWindow && (targetMenuLayout || menuWindowTransition)
      ? appliedLayout : undefined;
    appliedLayout = targetMenuLayout ?? resolvePetLayoutContract(nextScale, resizeLayoutActive, layoutMode);
    applyPetScale(nextScale, {
      resizeLayoutActive,
      layoutMode,
      layoutContract: targetMenuLayout,
      layoutTransitionFrom: transitionFrom,
    });

    contextMenu.hidden = !isContextMenuOpen;
    contextMenu.style.visibility = isContextMenuPositioning ? 'hidden' : '';
    contextMenu.style.left = `${contextMenuPosition.x}px`;
    contextMenu.style.top = `${contextMenuPosition.y}px`;
    resizeOverlay.hidden = !resizeChromeVisible;
    if (isResizeExitClosing) {
      resizeOverlay.dataset.resizeExitClosing = 'true';
    } else {
      delete resizeOverlay.dataset.resizeExitClosing;
    }
    syncResizeScaleLabel(nextScale);
    resizeHandles.forEach((handle) => {
      handle.hidden = !resizeChromeVisible;
    });
    saveResizeAction.hidden = !resizeControlsVisible;
    cancelResizeAction.hidden = !resizeControlsVisible;
    syncResizeHitTestDebugVisibility();
    syncSettingsUi();

    if (options.syncWindow !== false) {
      const windowSyncResizeCorner = !isResizeEditing && previousState.isResizeEditing
        ? pendingResizeExitCorner : activeResizeCorner;
      await syncWindowLayout?.({
        petScale: nextScale,
        previousPetScale: previousState.activeScale,
        isEditing: isResizeEditing,
        wasEditing: previousState.isResizeEditing,
        layoutMode,
        previousLayoutMode: previousState.layoutMode,
        activeResizeCorner: windowSyncResizeCorner,
        layoutContract: targetMenuLayout,
      });
      // Native command completion does not acknowledge a WebView resize.
      // Keep the stage pinned until the actual viewport reaches the target.
      if ((transitionFrom || targetMenuLayout) && syncVersion === uiSyncVersion) {
        const target = targetMenuLayout ?? resolvePetLayoutContract(nextScale, resizeLayoutActive, layoutMode);
        const deadline = Date.now() + 250;
        while (syncVersion === uiSyncVersion &&
          (Math.abs(window.innerWidth - target.windowSize.width) > 1 ||
           Math.abs(window.innerHeight - target.windowSize.height) > 1)) {
          if (Date.now() >= deadline) throw new Error('Menu viewport did not reach the requested size');
          await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
        }
      }
      if (transitionFrom && syncVersion === uiSyncVersion) {
        applyPetScale(nextScale, { resizeLayoutActive, layoutMode, layoutContract: targetMenuLayout });
      }
    }
  }

  function cancelScheduledContextMenuClose(): void {
    if (contextMenuCloseTimeoutId === null) {
      return;
    }

    window.clearTimeout(contextMenuCloseTimeoutId);
    contextMenuCloseTimeoutId = null;
  }

  function notifyContextMenuVisibility(isOpen: boolean): void {
    contextMenuVisibilityListeners.forEach((listener) => listener(isOpen));
  }

  function onContextMenuVisibilityChange(listener: (isOpen: boolean) => void): () => void {
    contextMenuVisibilityListeners.add(listener);
    return () => contextMenuVisibilityListeners.delete(listener);
  }

  function closeContextMenu(options: { refreshRestCycle: boolean } = { refreshRestCycle: true }): void {
    cancelScheduledContextMenuClose();

    if (!isContextMenuOpen && !isContextMenuHovered) {
      return;
    }

    const previousState = captureUiState();
    ++contextMenuRequestId;
    isContextMenuPositioning = false;
    contextMenuLayout = undefined;
    const wasContextMenuOpen = isContextMenuOpen;
    isContextMenuOpen = false;
    isContextMenuHovered = false;
    // Mark restoration before syncUi applies styles or native move events fire.
    menuWindowTransition = Promise.resolve();
    const closing = syncUi(previousState);
    menuWindowTransition = closing;
    void closing.finally(() => {
      if (menuWindowTransition === closing) menuWindowTransition = null;
    }).catch(reportContextMenuFailure);
    if (wasContextMenuOpen) {
      notifyContextMenuVisibility(false);
    }
    void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
    void dispatchRuntimeCommand({ type: 'close-context-menu-pose', delayMs: PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS });

    if (options.refreshRestCycle && !isResizeEditing && !isSettingsOpen) {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    }
  }

  function afterMenuWindowRestored(action: () => void | Promise<void>): void {
    if (canExpandMenuWindow && menuWindowTransition) {
      void menuWindowTransition.then(action).catch(reportContextMenuFailure);
    } else {
      void action();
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

  function reportContextMenuFailure(error: unknown): void {
    recordRendererDiagnostic({
      surface: 'main', category: 'context-menu-placement-failed', severity: 'warn',
      message: 'failed to place the pet context menu', error,
    });
  }

  async function placeContextMenuInWindow(
    position: { x: number; y: number },
    previousState: UiStateSnapshot,
    currentLayout: PetLayoutContract,
    requestId: number,
  ): Promise<void> {
    const [origin, scale] = await Promise.all([
      windowController.getWindowOuterPosition!(),
      windowController.getScaleFactor!(),
    ]);
    if (!origin || !Number.isFinite(scale) || scale <= 0) throw new Error('Menu window geometry unavailable');
    const pointerPhysical = { x: origin.x + position.x * scale, y: origin.y + position.y * scale };
    const workArea = await windowController.getWorkAreaAt!(pointerPhysical);
    if (requestId !== contextMenuRequestId || !isContextMenuOpen) return;
    if (!workArea) throw new Error('Menu monitor work area unavailable');

    const menuRect = contextMenu.getBoundingClientRect();
    const plan = resolveContextMenuWindowLayout({
      pointer: position,
      menuSize: { width: menuRect.width, height: menuRect.height },
      currentLayout,
      petScale: getActiveScale(),
      workArea: {
        x: (workArea.position.x - origin.x) / scale,
        y: (workArea.position.y - origin.y) / scale,
        width: workArea.size.width / scale,
        height: workArea.size.height / scale,
      },
    });
    // Store the chosen menu point in physical screen coordinates. Window
    // managers may round/move the frame; never reuse an already-clamped point.
    const originDelta = {
      x: currentLayout.subjectFrameOffset.x - plan.layout.subjectFrameOffset.x,
      y: currentLayout.subjectFrameOffset.y - plan.layout.subjectFrameOffset.y,
    };
    const menuScreenPoint = {
      x: origin.x + (originDelta.x + plan.position.x) * scale,
      y: origin.y + (originDelta.y + plan.position.y) * scale,
    };
    contextMenuLayout = plan.layout;
    contextMenuPosition = plan.position;
    await syncUi(previousState);

    if (requestId !== contextMenuRequestId || !isContextMenuOpen) return;
    const [actualOrigin, actualScale] = await Promise.all([
      windowController.getWindowOuterPosition!(), windowController.getScaleFactor!(),
    ]);
    if (requestId !== contextMenuRequestId || !isContextMenuOpen) return;
    if (!actualOrigin || actualScale <= 0) throw new Error('Menu window geometry unavailable after resize');
    contextMenuPosition = {
      x: (menuScreenPoint.x - actualOrigin.x) / actualScale,
      y: (menuScreenPoint.y - actualOrigin.y) / actualScale,
    };
    isContextMenuPositioning = false;
    await syncUi(captureUiState(), { syncWindow: false });
    void dispatchRuntimeCommand({ type: 'open-context-menu-pose' });
  }

  function openContextMenuAt(position: { x: number; y: number }): void {
    // Ignore re-entry during the short native frame handoff. Closing still
    // cancels the request immediately and queues restoration after that write.
    if (isContextMenuPositioning || (canExpandMenuWindow && menuWindowTransition)) return;
    const previousState = captureUiState();
    const currentLayout = contextMenuLayout ?? resolvePetLayoutContract(getActiveScale(), false, previousState.layoutMode);
    const requestId = ++contextMenuRequestId;
    cancelScheduledContextMenuClose();
    contextMenuPosition = { ...position };
    isContextMenuOpen = true;
    isContextMenuHovered = true;
    isContextMenuPositioning = canExpandMenuWindow;
    contextMenu.hidden = false;
    contextMenu.style.visibility = isContextMenuPositioning ? 'hidden' : '';
    notifyContextMenuVisibility(true);
    void dispatchRuntimeCommand({ type: 'set-interactive', interactive: true });

    if (canExpandMenuWindow) {
      const opening = placeContextMenuInWindow(position, previousState, currentLayout, requestId);
      menuWindowTransition = opening;
      void opening.catch((error) => {
        reportContextMenuFailure(error);
        if (requestId === contextMenuRequestId) closeContextMenu();
      }).finally(() => {
        if (menuWindowTransition === opening) menuWindowTransition = null;
      });
      return;
    }

    // Browser preview has no native canvas to expand, so only this fallback
    // constrains the menu to its existing viewport.
    void syncUi(previousState);
    clampContextMenuPosition();
    contextMenu.style.left = `${contextMenuPosition.x}px`;
    contextMenu.style.top = `${contextMenuPosition.y}px`;
    void dispatchRuntimeCommand({ type: 'open-context-menu-pose' });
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
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
  }

	function handleResizeAction(): void {
    if (openResizeEditor && resolvePetResizeStrategy() === "isolated-resize-editor") {
      clearDocumentSelection();
      closeContextMenu({ refreshRestCycle: false });
      isSettingsOpen = false;
      void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
      afterMenuWindowRestored(openResizeEditor);
      return;
    }

    if (canExpandMenuWindow) {
      closeContextMenu({ refreshRestCycle: false });
      afterMenuWindowRestored(enterResizeEditing);
    } else {
      enterResizeEditing();
    }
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
      await syncUi(captureUiState());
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
		persistPetHostPreference(() => settings.saveConfiguredScale(savedPetScale), 'resize-scale');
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
			if (canExpandMenuWindow && menuWindowTransition) await menuWindowTransition;
			await openSettingsWindow();
			void syncUi(captureUiState(), { syncWindow: false });
			return;
		}

    if (settingsPanel) {
      if (canExpandMenuWindow) {
        closeContextMenu({ refreshRestCycle: false });
        afterMenuWindowRestored(openLocalSettingsPanel);
      } else {
        openLocalSettingsPanel();
      }
    }
  }

  function handleToggleWorking(): void {
    closeContextMenu({ refreshRestCycle: false });
    void dispatchRuntimeCommand({ type: 'toggle-working' });
  }

  function handleChatAction(): void {
    closeContextMenu();
    afterMenuWindowRestored(() => openChatWindow?.());
  }

  function handleStoryAction(): void {
    closeContextMenu();
    afterMenuWindowRestored(() => openStoryWindow?.());
  }

  function handleLabAction(): void {
    closeContextMenu();
    afterMenuWindowRestored(() => openLabWindow?.());
  }

  function handleHidePet(): void {
    closeContextMenu();
    closeLocalSettingsPanel();
    afterMenuWindowRestored(() => windowController.hideWindow?.());
  }

  function handleCloseWindow(): void {
    closeContextMenu();
    closeLocalSettingsPanel();
    afterMenuWindowRestored(() => windowController.closeWindow());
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

    if (event.button !== 2 && isContextMenuOpen && target instanceof Node && !contextMenu.contains(target)) {
      closeContextMenu();
    }
  }

  function handleDocumentMouseMove(event: MouseEvent): void {
    if (!isContextMenuOpen || isContextMenuPositioning || isResizeEditing || isSettingsOpen) {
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

    const resizeControls = saveResizeAction.closest<HTMLElement>('.pet-resize-actions');
    const resizeActions = saveResizeAction.closest<HTMLElement>('.pet-resize-actions');
    return card.contains(target)
      || Boolean(resizeControls?.contains(target))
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
      draftPetScale = resolveManualResizeScaleFromScreenDelta({
        corner: manualResizeSession.corner,
        dragStart: manualResizeSession,
        pointerPosition: { x: event.screenX, y: event.screenY },
        maxPetScale,
      });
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
    afterMenuWindowRestored(() => {
      if (dragTriggered && dragStartPosition) return windowController.startDragging();
    });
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

		await isSettingsWindowOpen();
		syncSettingsUi();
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
		preferencesService.setPerformancePowerMode('default');
	}

	function handlePerformancePowerModeChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;

		if (!input.checked) {
			return;
		}

		preferencesService.setPerformancePowerMode(
			sanitizePerformancePowerMode(input.value),
		);
	}

	function handlePerformancePowerModeAction(): void {
		const currentPowerMode = preferencesService.getSnapshot().performancePowerMode;
		preferencesService.setPerformancePowerMode(
			currentPowerMode === 'low-power' ? 'default' : 'low-power',
		);
		void syncUi(captureUiState(), { syncWindow: false });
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
      contextMenu.querySelector('[data-action="open-story"]')?.addEventListener('click', handleStoryAction);
      labAction?.addEventListener('click', handleLabAction);
      resizeAction.addEventListener('click', handleResizeAction);
      settingsAction?.addEventListener('click', () => {
        void handleSettingsAction();
      });
      performancePowerModeAction?.addEventListener('click', handlePerformancePowerModeAction);
      toggleWorkingAction?.addEventListener('click', handleToggleWorking);
      hidePetAction?.addEventListener('click', handleHidePet);
      closeWindowAction.addEventListener('click', handleCloseWindow);
      saveResizeAction.addEventListener('click', saveResizeEditing);
      cancelResizeAction.addEventListener('click', cancelResizeEditing);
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
      performancePowerModeInputs.forEach((input) => {
        input.addEventListener('change', handlePerformancePowerModeChange);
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
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && isContextMenuOpen) {
          event.preventDefault();
          closeContextMenu();
        }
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
        || isSettingsOpen
        || Boolean(canExpandMenuWindow && menuWindowTransition);
    },
    syncWorkingState,
    isContextMenuOpen(): boolean {
      return isContextMenuOpen;
    },
    isContextMenuLayoutActive: () => Boolean(contextMenuLayout || (canExpandMenuWindow && menuWindowTransition)),
    closeContextMenu,
    openContextMenuAt,
    onContextMenuVisibilityChange,
    isResizeEditing(): boolean {
      return isResizeEditing;
    },
    getWindowLayoutMode,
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
      if (!isContextMenuOpen || isContextMenuPositioning) {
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
		},
	) => void;
	syncWindowLayout: (layout: {
		petScale: number;
		previousPetScale: number;
		isEditing: boolean;
		wasEditing: boolean;
		activeResizeCorner: ResizeCorner | null;
	}) => void;
	dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
	openResizeEditor?: () => void | Promise<void>;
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
	openResizeEditor,
}: CreateMountedPetControlSurfaceOptions): PetControlSurface {
	const defaultWindowActions = createDefaultControlSurfaceWindowActions();

	return createPetControlSurface({
		card: elements.card,
		contextMenu: elements.contextMenu,
		chatAction: elements.chatAction,
		labAction: elements.labAction ?? undefined,
		resizeAction: elements.resizeAction,
		settingsAction: elements.settingsAction,
			performancePowerModeAction: elements.performancePowerModeAction ?? undefined,
			toggleWorkingAction: elements.toggleWorkingAction ?? undefined,
			hidePetAction: elements.hidePetAction,

		closeWindowAction: elements.closeWindowAction,
		resizeOverlay: elements.resizeOverlay,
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
		performancePowerModeInputs: elements.performancePowerModeInputs,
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
			return defaultWindowActions.openChatWindow();
		},
		openStoryWindow() {
			return defaultWindowActions.openStoryWindow();
		},
		openSettingsWindow() {
			return defaultWindowActions.openSettingsWindow();
		},
		openResizeEditor,
		isSettingsWindowOpen() {
			return defaultWindowActions.isSettingsWindowOpen();
		},
		dispatchRuntimeCommand,
	});
}
