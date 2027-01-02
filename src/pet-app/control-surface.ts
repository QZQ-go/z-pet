import { clampPetScale } from '../state/pet-preferences';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import {
  PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS,
  type PetRuntimeCommand,
} from '../runtime/pet-runtime-contract';
import type { PetWindowController } from '../shell/pet-window';
import type { PetVisualCalibration } from '../asset-store/pet-visual-scaling';
import type { MountedPetAppElements } from "./mounted-elements";
import { resolveOverlayResizeLayout } from "./overlay-resize-layout";
import { resolvePetResizeStrategy } from "./resize-strategy";
import { isSingleDisplayPetOverlayMode } from "./window-mode";
import { isMacOSTauriRuntime, isTauriRuntime } from "./runtime-environment";
import {
  PET_IDLE_SAFE_INSET_PX,
  PET_STAGE_BASE_HEIGHT_PX,
  PET_STAGE_BASE_WIDTH_PX,
  resolvePetLayoutContract,
  type PetLayoutContract,
  type PetWindowLayoutMode,
} from "./layout";
import type { ReplyBubbleLayoutHost } from "./reply-bubble-placement";
import {
  CONTEXT_MENU_SHADOW_SAFE_INSET_PX,
  type ContextMenuWorkArea,
  type PetContextControlsLayout,
  combinePetOverlayLayouts,
  fitPetOverlayInWindow,
  layoutFirstMeetingMenu,
  readMenuVisualBounds,
  resolvePetContextControlsLayout,
} from "./control-surface-menu";
import { createContextMenuMotion } from './control-surface-menu-motion';
import type { FirstMeetingMode } from './first-meeting';
import { createFirstMeetingProgress } from './first-meeting-progress';
import { createPetHoverQuickActions } from './pet-hover-quick-actions';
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
import { persistPetHostPreferenceCommit } from './preferences-persistence';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';

const DRAG_THRESHOLD_PX = 8;
const CONTEXT_MENU_CLOSE_DELAY_MS = 2000;
const CONTEXT_MENU_GRACE_PX = 8;
const CONTEXT_MENU_ACTIVATION_MS = 80;
const RESIZE_EXIT_CLOSING_ANIMATION_MS = 200;
const RESIZE_INTERACTIVE_REGION_GRACE_PX = 10;
const RESIZE_CONTROL_COLUMN_HORIZONTAL_GRACE_PX = 18;
const RESIZE_CONTROL_COLUMN_VERTICAL_GRACE_PX = 44;
const RESIZE_POINTER_RELEASE_GRACE_MS = 120;
const RESIZE_HIT_TEST_DEBUG_STORAGE_KEY = 'z-pet:debug-resize-hit-test';

export type { ResizeCorner };

function shouldUseManualResize(): boolean {
	return isSingleDisplayPetOverlayMode() || isMacOSTauriRuntime();
}

interface PetControlSurfaceElements {
  card: HTMLElement;
  contextMenu: HTMLElement;
  hoverActions: HTMLElement;
  quickInputAction: HTMLElement;
  quickInputHint: HTMLElement;
  chatAction?: HTMLElement;
  labAction?: HTMLElement;
  resizeAction: HTMLElement;
  settingsAction?: HTMLElement;
  hidePetAction?: HTMLElement;
  closeWindowAction: HTMLElement;
  resizeOverlay: HTMLElement;
  resizeScaleLabel?: HTMLElement;
  saveResizeAction: HTMLElement;
  cancelResizeAction: HTMLElement;
  resizeHandles: HTMLElement[];
}

interface FirstMeetingControls {
  openQuickInput(): void | Promise<void>;
  onMenuOpening(): void;
  onMenuReady(): void;
  onMenuFailed(): void;
  onDragChange(dragging: boolean): void;
  onDismiss(): void;
}

interface CreatePetControlSurfaceOptions extends PetControlSurfaceElements {
  firstMeeting?: FirstMeetingControls;
  configureReplyBubbleLayout?: (host: ReplyBubbleLayoutHost) => void;
  configuredPetScale: number;
  maxPetScale?: number;
  getVisualCalibration?: () => PetVisualCalibration | undefined;
  preferencesService: PetPreferencesRepositoryService;
  preferencesOperations: PetPreferencesOperations;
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
  overlayPetPosition?: {
    getAnchor(): { x: number; y: number };
    setAnchor(anchor: { x: number; y: number }): void;
    saveAnchor(): void;
  };
  interactiveOverlays?: Set<HTMLElement>;
  openChatWindow?: () => void | Promise<void>;
  openQuickInputWindow?: () => void | Promise<void>;
  openStoryWindow?: () => void | Promise<void>;
  openLabWindow?: () => void | Promise<void>;
  openSettingsWindow?: () => void | Promise<void>;
  openResizeEditor?: () => void | Promise<void>;
  dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
}

export interface PetControlSurface {
  attach(): void;
  setFirstMeetingMode(mode: FirstMeetingMode): void;
  consumeSuppressedClick(): boolean;
  hasActivePointerGesture(): boolean;
  isContextMenuOpen(): boolean;
  canShowHoverQuickActions(): boolean;
  sampleHoverQuickActions(sample: { x: number; y: number; insidePet: boolean; eligible: boolean }): void;
  cancelHoverQuickActions(blockUntilPointerExit?: boolean): void;
  disposeHoverQuickActions(): void;
  isContextMenuLayoutActive(): boolean;
  isReplyBubbleWindowTransitioning?(): boolean;
  getReplyBubbleLayoutVersion?(): number;
  hasReplyBubbleLayout?(): boolean;
  closeContextMenu(options?: { immediate?: boolean }): void;
  openContextMenuAt(position: { x: number; y: number }): void;
  onContextMenuVisibilityChange(listener: (isOpen: boolean) => void): () => void;
  isResizeEditing(): boolean;
  getWindowLayoutMode(): PetWindowLayoutMode;
  hasActiveManualResizeSession(): boolean;
  getActiveResizeCorner(): ResizeCorner | null;
  isResizeInteractiveAt(pointer: { x: number; y: number; cursorInsidePet: boolean }): boolean;
  syncResizePreviewScale(scale: number): void;
  syncPointerProtection(pointer: { x: number; y: number; cursorInsidePet: boolean }): void;
  cancelOverlayGesture(): void;
  rebaseOverlayDrag(point: { x: number; y: number }): boolean;
}

interface UiStateSnapshot {
  activeScale: number;
  isResizeEditing: boolean;
  layoutMode: PetWindowLayoutMode;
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
  hoverActions,
  quickInputAction,
  quickInputHint,
  chatAction,
  labAction,
  resizeAction,
  settingsAction,
  hidePetAction,
  closeWindowAction,
  resizeOverlay,
  resizeScaleLabel,
  saveResizeAction,
  cancelResizeAction,
  resizeHandles,
  configureReplyBubbleLayout,
  configuredPetScale,
  maxPetScale,
  getVisualCalibration,
  preferencesService,
  preferencesOperations,
  windowController,
  applyPetScale,
  syncWindowLayout,
  overlayPetPosition,
  openChatWindow,
  openQuickInputWindow,
  openStoryWindow,
  openLabWindow,
  openSettingsWindow,
  openResizeEditor,
  firstMeeting,
  dispatchRuntimeCommand,
  interactiveOverlays = new Set<HTMLElement>(),
}: CreatePetControlSurfaceOptions): PetControlSurface {
  let dragStartPosition: { x: number; y: number } | null = null;
  let overlayDragStartAnchor: { x: number; y: number } | null = null;
  let overlayDragGrabOffset: { x: number; y: number } | null = null;
  let suppressNextClick = false;
  let dragTriggered = false;
  let savedPetScale = clampConfiguredScaleForResizeEditing(configuredPetScale, maxPetScale);
  let draftPetScale = savedPetScale;
  let resizeStartingOverlayAnchor: { x: number; y: number } | null = null;
  let isContextMenuOpen = false;
  let isContextMenuHovered = false;
  let contextMenuLayout: PetLayoutContract | undefined;
  let quickActionLayout: PetLayoutContract | undefined;
  let contextMenuRequestId = 0;
  let quickActionPresentationRevision = 0;
  let quickActionWindowTransition: Promise<void> | null = null;
  let preserveQuickActionLayoutOnHide = false;
  let isContextMenuPositioning = false;
  let menuWindowTransition: Promise<void> | null = null;
  let replyLayout: PetLayoutContract | undefined;
  let replyTransitioning = false;
  let replyLayoutVersion = 0;
  let appliedLayout: PetLayoutContract | undefined;
  let uiSyncVersion = 0;
  const isOverlayWindow = isSingleDisplayPetOverlayMode();
  const canExpandMenuWindow = !isOverlayWindow && Boolean(windowController.getWorkAreaAt && windowController.getWindowOuterPosition && windowController.getScaleFactor && syncWindowLayout);
  const browserPreview = !canExpandMenuWindow && !isTauriRuntime();
  const stage = card.closest<HTMLElement>('.pet-stage');
  const meetingProgress = stage && firstMeeting && createFirstMeetingProgress(stage, interactiveOverlays, {
    exit: exitFirstMeetingOrMenu,
    openMenu() {
      const rect = card.getBoundingClientRect();
      openContextMenuAt({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    },
  });
  const menuButtons = Array.from(contextMenu.querySelectorAll<HTMLButtonElement>('button[data-action]'));
  const meetingLabels = menuButtons.flatMap(button => {
    const action = button.dataset.action;
    if (action !== 'open-chat' && action !== 'open-settings') return [];
    const label = document.createElement('span');
    label.className = 'pet-context-menu__meeting-label';
    label.setAttribute('aria-hidden', 'true');
    label.textContent = action === 'open-chat' ? '聊天' : '控制台';
    return [{ button, label, title: button.getAttribute('title') }];
  });
  const hoverActionButtons = [quickInputAction, chatAction]
    .filter((button): button is HTMLElement => button !== undefined);
  const menuMotion = createContextMenuMotion(menuButtons);
  const hoverActionsMotion = createContextMenuMotion(hoverActionButtons as HTMLButtonElement[]);
  let hoverActionControls: PetContextControlsLayout | undefined;
  const contextChatActionHome = chatAction?.parentNode
    ? { parent: chatAction.parentNode, nextSibling: chatAction.nextSibling }
    : undefined;
  const contextChatActionAttributes = chatAction ? {
    className: chatAction.className,
    role: chatAction.getAttribute('role'),
    ariaLabel: chatAction.getAttribute('aria-label'),
    title: chatAction.getAttribute('title'),
    tabIndex: chatAction.getAttribute('tabindex'),
    style: chatAction.getAttribute('style'),
  } : undefined;
  let pendingQuickChatRect: DOMRect | undefined;
  let quickActionHintTimer: number | undefined;
  let quickActionHintUsed = false;
  let meetingMode: FirstMeetingMode = 'off';
  let meetingRevision = 0;
  let emphasizeKeyboard = false;
  let meetingMenu: 'opening' | 'ready' | undefined;
  let menuControls: PetContextControlsLayout | undefined;
  let isContextMenuLeaving = false;
  let isResizeEditing = false;
  let isResizeExitSettling = false;
  let isResizeExitClosing = false;
  let contextMenuPosition = { x: 0, y: 0 };
  let contextMenuCloseTimeoutId: number | null = null;
  let contextMenuActionHandled = false;
  let contextMenuKeyboardMode = false;
  let lastPointerProtectionPoint: { x: number; y: number } | null = null;
  let menuBoundsSignature = '';
  let menuBoundsObserver: MutationObserver | undefined;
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

			preferencesService.getSnapshot()?.petScale ?? configuredPetScale,
		);
	let shouldIgnorePreAttachPreferenceScale =
		Math.abs(initialPreferenceSnapshotScale - savedPetScale) > 0.0001;
	const effectiveMaxPetScale = resolveResizeEditableMaxScale(maxPetScale);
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
			return;
		}

		shouldIgnorePreAttachPreferenceScale = false;
		savedPetScale = nextSavedPetScale;
		if (!isResizeEditing) {
			draftPetScale = savedPetScale;
		}
		if (isAttached && browserPreview) syncBrowserViewport();
	});

  function getActiveScale(): number {
    if (isResizeEditing) return draftPetScale;
    if (!browserPreview) return savedPetScale;
    // A fixed browser viewport cannot grow like a desktop window. Use the
    // same idle inset before, during and after the menu, without saving it.
    const calibration = getVisualCalibration?.();
    return Math.min(
      savedPetScale,
      Math.max(1, window.innerWidth - 2 * PET_IDLE_SAFE_INSET_PX)
        / Math.max(PET_STAGE_BASE_WIDTH_PX, calibration?.visibleWidth ?? 0),
      Math.max(1, window.innerHeight - 2 * PET_IDLE_SAFE_INSET_PX)
        / Math.max(PET_STAGE_BASE_HEIGHT_PX, calibration?.visibleHeight ?? 0),
    );
  }

  function syncBrowserViewport(): void {
    if (isResizeChromeVisible() || replyLayout) return;
    const scale = getActiveScale();
    if (stage?.style.getPropertyValue('--pet-scale') !== String(scale)) {
      void syncUi(captureUiState(), { syncWindow: false });
    }
    // A width-only resize can move the card without changing its scale.
    if (isContextMenuOpen) placeContextControlsInBrowserWindow();
    else if (!hoverActions.hidden) positionHoverActions();
  }

  function restoreChatActionAttribute(name: string, value: string | null): void {
    if (!chatAction) return;
    if (value === null) chatAction.removeAttribute(name);
    else chatAction.setAttribute(name, value);
  }

  function returnChatActionToMenu(): void {
    if (!chatAction || !contextChatActionHome || !contextChatActionAttributes) return;
    if (chatAction.parentNode !== contextChatActionHome.parent) {
      const nextSibling = contextChatActionHome.nextSibling?.parentNode === contextChatActionHome.parent
        ? contextChatActionHome.nextSibling : null;
      contextChatActionHome.parent.insertBefore(chatAction, nextSibling);
    }
    chatAction.className = contextChatActionAttributes.className;
    restoreChatActionAttribute('role', contextChatActionAttributes.role);
    restoreChatActionAttribute('aria-label', contextChatActionAttributes.ariaLabel);
    restoreChatActionAttribute('title', contextChatActionAttributes.title);
    restoreChatActionAttribute('tabindex', contextChatActionAttributes.tabIndex);
    restoreChatActionAttribute('style', contextChatActionAttributes.style);
  }

  function prepareChatActionForHover(): void {
    if (!chatAction || chatAction.parentNode === hoverActions) return;
    hoverActions.append(chatAction);
    chatAction.className = 'pet-hover-actions__button';
    chatAction.setAttribute('role', 'button');
    chatAction.setAttribute('aria-label', '打开聊天');
    chatAction.setAttribute('title', '打开聊天');
    chatAction.setAttribute('tabindex', '0');
    chatAction.removeAttribute('data-activated');
  }

  function overlapArea(
    left: number,
    top: number,
    width: number,
    height: number,
    other: DOMRect,
  ): number {
    const intersectionWidth = Math.max(0, Math.min(left + width, other.right) - Math.max(left, other.left));
    const intersectionHeight = Math.max(0, Math.min(top + height, other.bottom) - Math.max(top, other.top));
    return intersectionWidth * intersectionHeight;
  }

  function placeHoverControls(pet: ContextMenuWorkArea, workArea: ContextMenuWorkArea) {
    const candidates = (['left', 'right'] as const).map((preferSide) => ({
      preferSide,
      controls: resolvePetContextControlsLayout(pet, workArea, hoverActionButtons.length, {
        arrangement: 'single-column',
        preferSide,
      }),
    }));
    const replyRects = Array.from(interactiveOverlays)
      .filter((overlay) => overlay.hasAttribute('data-pet-reply-bubble-host') && isVisibleElement(overlay))
      .map((overlay) => overlay.getBoundingClientRect());
    const candidateScore = ({ controls }: typeof candidates[number]) => {
      return controls.offsets.reduce((score, offset) => score + replyRects.reduce((overlap, rect) =>
        overlap + overlapArea(controls.position.x + offset.x, controls.position.y + offset.y,
          controls.buttonSize, controls.buttonSize, rect), 0), 0);
    };
    const selected = candidates.reduce((best, candidate) =>
      candidateScore(candidate) < candidateScore(best) ? candidate : best);
    const { controls } = selected;
    // At a screen edge both candidates can be on the same side as the
    // invitation. Leave space below the entire sentence, including its shadow.
    if (meetingMode === 'keyboard' && candidateScore(selected)) {
      const bottom = Math.max(...replyRects.map(rect => rect.bottom));
      const top = Math.min(...replyRects.map(rect => rect.top));
      const below = bottom + 12;
      const above = top - 12 - controls.size.height;
      const inset = CONTEXT_MENU_SHADOW_SAFE_INSET_PX;
      if (below + controls.size.height <= workArea.y + workArea.height - inset) controls.position.y = below;
      else if (above >= workArea.y + inset) controls.position.y = above;
    }
    return controls;
  }

  function positionHoverActions(): boolean {
    const layout = appliedLayout ?? resolvePetLayoutContract(
      getActiveScale(), false, getWindowLayoutMode(), getVisualCalibration?.(),
    );
    const pet = readMenuVisualBounds(card, layout, getActiveScale());
    const workArea = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    const controls = placeHoverControls(pet, workArea);
    hoverActions.style.left = `${controls.position.x}px`;
    hoverActions.style.top = `${controls.position.y}px`;
    hoverActions.style.width = `${controls.size.width}px`;
    hoverActions.style.height = `${controls.size.height}px`;
    hoverActions.style.setProperty('--pet-menu-button-size', `${controls.buttonSize}px`);
    hoverActions.dataset.side = controls.position.x < pet.x + pet.width / 2 ? 'left' : 'right';
    hoverActionButtons.forEach((button, index) => {
      const offset = controls.offsets[index];
      button.style.left = `${offset.x}px`;
      button.style.top = `${offset.y}px`;
    });
    hoverActionControls = controls;

    const firstButtonX = controls.position.x + controls.offsets[0].x;
    const hintInset = controls.buttonSize + 150;
    const hintFits = hoverActions.dataset.side === 'right'
      ? workArea.width - firstButtonX - controls.buttonSize >= 150
      : firstButtonX >= hintInset;
    quickInputHint.hidden = quickActionHintUsed || !hintFits;
    if (!quickInputHint.hidden) {
      quickActionHintUsed = true;
      window.clearTimeout(quickActionHintTimer);
      quickActionHintTimer = window.setTimeout(() => {
        quickInputHint.hidden = true;
        quickActionHintTimer = undefined;
      }, 1_800);
    }
    return true;
  }

  async function expandWindowForHoverActions(revision: number): Promise<void> {
    if (!canExpandMenuWindow || !windowController.getWindowOuterPosition
      || !windowController.getScaleFactor || !windowController.getWorkAreaAt || !syncWindowLayout) {
      positionHoverActions();
      return;
    }
    const previousState = captureUiState();
    const currentLayout = appliedLayout ?? resolvePetLayoutContract(
      getActiveScale(), false, previousState.layoutMode, getVisualCalibration?.(),
    );
    const [origin, scale] = await Promise.all([
      windowController.getWindowOuterPosition(), windowController.getScaleFactor(),
    ]);
    if (revision !== quickActionPresentationRevision) return;
    if (!origin || !Number.isFinite(scale) || scale <= 0) throw new Error('Quick-action window geometry unavailable');
    const pointer = {
      x: origin.x + currentLayout.subjectFrameCenter.x * scale,
      y: origin.y + currentLayout.subjectFrameCenter.y * scale,
    };
    const workArea = await windowController.getWorkAreaAt(pointer);
    if (revision !== quickActionPresentationRevision) return;
    if (!workArea) throw new Error('Quick-action monitor work area unavailable');
    const localWorkArea = {
      x: (workArea.position.x - origin.x) / scale,
      y: (workArea.position.y - origin.y) / scale,
      width: workArea.size.width / scale,
      height: workArea.size.height / scale,
    };
    const pet = readMenuVisualBounds(card, currentLayout, getActiveScale());
    const controls = placeHoverControls(pet, localWorkArea);
    const plan = fitPetOverlayInWindow(controls.position, controls.size, currentLayout, getActiveScale());
    quickActionLayout = plan.layout;
    await syncUi(previousState);
    if (revision !== quickActionPresentationRevision) return;
    positionHoverActions();
  }

  function revealHoverQuickActions(): void {
    hoverActions.hidden = false;
    hoverActions.inert = false;
    hoverActions.removeAttribute('aria-hidden');
    quickInputAction.setAttribute('tabindex', '0');
    quickInputAction.setAttribute('aria-label', '快捷输入');
    quickInputAction.setAttribute('title', '快捷输入');
    hoverActions.dataset.visible = 'true';
    delete hoverActions.dataset.leaving;
    if (meetingMode === 'keyboard' && emphasizeKeyboard) {
      emphasizeKeyboard = false;
      quickInputAction.setAttribute('data-first-meeting-keyboard', '');
    }
    if (hoverActionControls) hoverActionsMotion.play(hoverActionControls, 'in');
  }

  function showHoverQuickActions(): void {
    if (!canShowHoverQuickActions()) {
      hoverQuickActions.cancel();
      return;
    }
    const isReturningDuringExit = !hoverActions.hidden && hoverActions.dataset.leaving === 'true';
    if (hoverActions.hidden) {
      prepareChatActionForHover();
      const revision = ++quickActionPresentationRevision;
      if (!canExpandMenuWindow) {
        positionHoverActions();
        revealHoverQuickActions();
        return;
      }
      void expandWindowForHoverActions(revision).then(() => {
        if (revision === quickActionPresentationRevision && hoverQuickActions.isVisible()) {
          revealHoverQuickActions();
        }
      }).catch((error) => {
        if (revision === quickActionPresentationRevision) {
          recordRendererDiagnostic({
            surface: 'main', category: 'pet-hover-actions-placement-failed', severity: 'warn',
            message: 'failed to place pet hover actions', error,
          });
          positionHoverActions();
          revealHoverQuickActions();
        }
      });
      return;
    }
    if (isReturningDuringExit) {
      hoverActions.inert = false;
      hoverActions.removeAttribute('aria-hidden');
      revealHoverQuickActions();
      return;
    }
    revealHoverQuickActions();
  }

  function hideHoverQuickActions(): void {
    const revision = ++quickActionPresentationRevision;
    const previousState = captureUiState();
    const shouldRestoreWindow = Boolean(quickActionLayout) && !preserveQuickActionLayoutOnHide;
    quickActionLayout = undefined;
    window.clearTimeout(quickActionHintTimer);
    quickActionHintTimer = undefined;
    quickInputHint.hidden = true;
    const active = document.activeElement;
    if (active instanceof HTMLElement && hoverActions.contains(active)) {
      active.blur();
      hoverQuickActions.setFocused(false);
    }
    hoverActions.hidden = true;
    hoverActions.inert = true;
    hoverActions.setAttribute('aria-hidden', 'true');
    delete hoverActions.dataset.visible;
    delete hoverActions.dataset.leaving;
    hoverActionsMotion.cancel();
    quickInputAction.removeAttribute('style');
    quickInputAction.removeAttribute('data-first-meeting-keyboard');
    quickInputAction.setAttribute('tabindex', '-1');
    returnChatActionToMenu();
    if (shouldRestoreWindow) {
      const transition = syncUi(previousState);
      quickActionWindowTransition = transition;
      void transition.catch((error) => {
        if (quickActionPresentationRevision === revision) {
          recordRendererDiagnostic({
            surface: 'main', category: 'pet-hover-actions-layout-restore-failed', severity: 'warn',
            message: 'failed to restore the pet window after hover actions closed', error,
          });
        }
      }).finally(() => {
        if (quickActionWindowTransition === transition) quickActionWindowTransition = null;
      });
    }
  }

  function afterHoverActionsRestored(action: () => void | Promise<void>): void {
    const report = (error: unknown) => recordRendererDiagnostic({
      surface: 'main', category: 'pet-hover-action-dispatch-failed', severity: 'warn',
      message: 'failed to open a surface from the pet hover actions', error,
    });
    const transition = quickActionWindowTransition;
    if (!transition) {
      try {
        void Promise.resolve(action()).catch(report);
      } catch (error) {
        report(error);
      }
      return;
    }
    void transition.catch(() => {}).then(action).catch(report);
  }

  const hoverQuickActions = createPetHoverQuickActions({
    onShow: showHoverQuickActions,
    onBeginLeave: () => {
      hoverActions.dataset.leaving = 'true';
      if (hoverActionControls) hoverActionsMotion.play(hoverActionControls, 'out');
    },
    onHide: hideHoverQuickActions,
    exitDurationMs: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : undefined,
  });

  function setFirstMeetingMode(mode: FirstMeetingMode): void {
    if (mode === meetingMode) return;
    if (meetingMode === 'off') {
      quickActionHintUsed = true;
      emphasizeKeyboard = true;
    }
    meetingMode = mode;
    ++meetingRevision;
    if (mode === 'off' && meetingMenu === 'opening') meetingMenu = undefined;
    if (meetingMenu !== 'ready') meetingProgress?.show(mode);
    if (mode === 'keyboard') {
      // The user may still be pointing at the same pixel after the head pat.
      hoverQuickActions.cancel({ blockUntilPointerExit: false });
      void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
    } else {
      hoverQuickActions.cancel();
    }
  }

  function animateChatActionFromHoverPosition(): void {
    const start = pendingQuickChatRect;
    pendingQuickChatRect = undefined;
    if (!start || !chatAction || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
      || typeof chatAction.animate !== 'function') return;
    const target = chatAction.getBoundingClientRect();
    const x = start.left - target.left;
    const y = start.top - target.top;
    if (!x && !y) return;
    chatAction.animate([
      { transform: `translate(${x}px, ${y}px)` },
      { transform: 'none' },
    ], { duration: 180, easing: 'ease-out' });
  }

  function getWindowLayoutMode(): PetWindowLayoutMode {
    if (isResizeLayoutActive()) {
      return 'resize-editing';
    }

    return (isContextMenuOpen || isContextMenuLeaving || quickActionLayout)
      && (!canExpandMenuWindow || contextMenuLayout || quickActionLayout)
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

  function positionOverlayResizeControls(): void {
    if (!isResizeEditing || !appliedLayout) return;
    const panel = getResizeControlsPanel();
    const frame = resizeOverlay.querySelector<HTMLElement>('.pet-visual-frame');
    if (!panel || !frame || !panel.offsetWidth) return;
    const bounds = resizeOverlay.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(frame).getPropertyValue('--pet-resize-frame-padding'));
    const layout = resolveOverlayResizeLayout(
      readMenuVisualBounds(card, appliedLayout, getActiveScale()),
      { width: window.innerWidth, height: window.innerHeight },
      { width: panel.offsetWidth, height: panel.offsetHeight },
      Number.isFinite(padding) ? padding : 0,
    );
    frame.style.left = `${layout.frame.left - bounds.left}px`;
    frame.style.top = `${layout.frame.top - bounds.top}px`;
    frame.style.right = `${bounds.right - layout.frame.right}px`;
    frame.style.bottom = `${bounds.bottom - layout.frame.bottom}px`;
    panel.style.left = `${layout.toolbar.x - bounds.left}px`;
    panel.style.top = `${layout.toolbar.y - bounds.top}px`;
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
    const hoverLayout = quickActionLayout && replyLayout
      ? combinePetOverlayLayouts(replyLayout, quickActionLayout) : quickActionLayout;
    const targetMenuLayout = contextMenuLayout ?? hoverLayout
      ?? (isContextMenuOpen || resizeLayoutActive ? undefined : replyLayout);
    const transitionFrom = canExpandMenuWindow && (targetMenuLayout || menuWindowTransition || replyTransitioning)
      ? appliedLayout : undefined;
    appliedLayout = targetMenuLayout ?? resolvePetLayoutContract(nextScale, resizeLayoutActive, layoutMode, getVisualCalibration?.());
    // A fixed browser viewport must not shift the subject when overlay
    // padding grows. Keep the window controller's transition contract intact.
    applyPetScale(nextScale, {
      resizeLayoutActive,
      layoutMode: browserPreview && layoutMode === 'interactive-overlay' ? 'idle' : layoutMode,
      layoutContract: targetMenuLayout,
      layoutTransitionFrom: transitionFrom,
    });

    contextMenu.hidden = !isContextMenuOpen && !isContextMenuLeaving;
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
      // Preferences can change the requested scale while the native frame settles.
      const isCurrentLayout = () => syncVersion === uiSyncVersion && nextScale === getActiveScale();
      if ((transitionFrom || targetMenuLayout) && isCurrentLayout()) {
        const target = targetMenuLayout ?? resolvePetLayoutContract(nextScale, resizeLayoutActive, layoutMode, getVisualCalibration?.());
        const deadline = Date.now() + 250;
        while (isCurrentLayout() &&
          (Math.abs(window.innerWidth - target.windowSize.width) > 1 ||
           Math.abs(window.innerHeight - target.windowSize.height) > 1)) {
          if (Date.now() >= deadline) throw new Error('Menu viewport did not reach the requested size');
          await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
        }
      }
      if (transitionFrom && isCurrentLayout()) {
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

  function completeMeetingMenu(requestId: number): void {
    if (meetingMenu !== 'opening' || requestId !== contextMenuRequestId || isContextMenuPositioning) return;
    meetingMenu = 'ready';
    for (const { button, label } of meetingLabels) {
      button.removeAttribute('title');
      button.append(label);
    }
    meetingProgress?.show('complete');
    firstMeeting?.onMenuReady();
  }

  function revealContextMenu(): void {
    if (!menuControls) return;
    const requestId = contextMenuRequestId;
    const animation = menuMotion.play(menuControls, 'in');
    animateChatActionFromHoverPosition();
    if (meetingMenu !== 'opening') return;
    if (animation) void animation.then(() => completeMeetingMenu(requestId));
    else completeMeetingMenu(requestId);
  }

  function closeContextMenu(options: { refreshRestCycle?: boolean; restoreFocus?: boolean; immediate?: boolean } = {}): void {
    const refreshRestCycle = options.refreshRestCycle ?? true;
    cancelScheduledContextMenuClose();

    if (!isContextMenuOpen && !isContextMenuHovered) {
      if (options.immediate && isContextMenuLeaving) menuMotion.cancel();
      return;
    }

    const previousState = captureUiState();
    const requestId = ++contextMenuRequestId;
    const exit = !options.immediate && !isContextMenuPositioning && menuControls
      ? menuMotion.play(menuControls, 'out') : undefined;
    isContextMenuLeaving = Boolean(exit);
    isContextMenuPositioning = false;
    const wasContextMenuOpen = isContextMenuOpen;
    isContextMenuOpen = false;
    const meetingMenuFailed = meetingMenu === 'opening';
    if (meetingMenu === 'ready') {
      meetingProgress?.show('off');
      for (const { button, label, title } of meetingLabels) {
        label.remove();
        if (title !== null) button.setAttribute('title', title);
      }
    }
    meetingMenu = undefined;
    delete contextMenu.dataset.labelSide;
    contextMenu.removeAttribute('data-compact-labels');
    isContextMenuHovered = false;
    contextMenuKeyboardMode = false;
    lastPointerProtectionPoint = null;
    if (!browserPreview) menuBoundsObserver?.disconnect();
    if (options.restoreFocus && card.isConnected) card.focus({ preventScroll: true });
    if (exit) {
      // Release DOM focus and native circular hits immediately, but keep
      // the expanded canvas until the last disc has folded away.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && contextMenu.contains(focused)) focused.blur();
      contextMenu.inert = true;
      contextMenu.setAttribute('aria-hidden', 'true');
    }
    const restore = (): Promise<void> => {
      if (requestId !== contextMenuRequestId) return Promise.resolve();
      isContextMenuLeaving = false;
      menuMotion.cancel();
      menuControls = undefined;
      contextMenuLayout = undefined;
      return syncUi(previousState);
    };
    // Mark restoration before syncUi applies styles or native move events fire.
    menuWindowTransition = Promise.resolve();
    const closing = exit ? exit.then(restore) : restore();
    menuWindowTransition = closing;
    void closing.finally(() => {
      if (menuWindowTransition !== closing) return;
      menuWindowTransition = null;
      // Returning to idle can flip the pet and temporarily disable its hits.
      // Let the discs finish first so a second right-click can reverse them.
      if ((canExpandMenuWindow || exit) && refreshRestCycle && !isContextMenuOpen && !isResizeChromeVisible()) {
        void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
      }
    }).catch(reportContextMenuFailure);
    if (wasContextMenuOpen) {
      notifyContextMenuVisibility(false);
    }
    if (meetingMenuFailed) firstMeeting?.onMenuFailed();
    void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
    void dispatchRuntimeCommand({ type: 'close-context-menu-pose', delayMs: PET_CONTEXT_MENU_POSE_RETURN_DELAY_MS });

    if (!canExpandMenuWindow && !exit && refreshRestCycle && !isResizeEditing) {
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    }
  }

  function afterMenuWindowRestored(action: () => void | Promise<void>): void {
    if ((canExpandMenuWindow || isContextMenuLeaving) && menuWindowTransition) {
      void menuWindowTransition.then(action).catch(reportContextMenuFailure);
    } else {
      void action();
    }
  }

  function scheduleContextMenuClose(): void {
    if (contextMenuCloseTimeoutId !== null || !isContextMenuOpen || contextMenuKeyboardMode || contextMenuActionHandled) {
      return;
    }

    contextMenuCloseTimeoutId = window.setTimeout(() => {
      contextMenuCloseTimeoutId = null;
      closeContextMenu();
    }, CONTEXT_MENU_CLOSE_DELAY_MS);
  }

  function isReadingMeetingProgress(x: number, y: number): boolean {
    return Boolean(meetingMenu) && isPointInsideElement(meetingProgress?.element, { x, y }, 0);
  }

  function isPointInsideContextMenuGraceRect(x: number, y: number): boolean {
    if (isReadingMeetingProgress(x, y)) return true;
    return menuButtons.some((button) => {
      if (button.hidden || button.style.visibility === 'hidden') return false;
      const rect = button.getBoundingClientRect();
      return x >= rect.left - CONTEXT_MENU_GRACE_PX
        && x <= rect.right + CONTEXT_MENU_GRACE_PX
        && y >= rect.top - CONTEXT_MENU_GRACE_PX
        && y <= rect.bottom + CONTEXT_MENU_GRACE_PX;
    });
  }

  function getVisualBoundsSignature(): string {
    return ['left', 'top', 'right', 'bottom']
      .map((edge) => stage?.style.getPropertyValue(`--pet-visual-${edge}-px`) ?? '')
      .join('|');
  }

  function applyContextControlsLayout(workArea: ContextMenuWorkArea, layout: PetLayoutContract) {
    const pet = readMenuVisualBounds(card, layout, getActiveScale());
    let controls = resolvePetContextControlsLayout(pet, workArea, menuButtons.length);
    if (meetingMenu) {
      const labeled = layoutFirstMeetingMenu(controls, workArea);
      contextMenu.dataset.labelSide = labeled.side;
      contextMenu.toggleAttribute('data-compact-labels', labeled.compact);
      controls = labeled.controls;
    }
    if (menuControls && !canExpandMenuWindow) menuMotion.reflow(menuControls, controls);
    menuControls = controls;
    contextMenu.style.width = `${controls.size.width}px`;
    contextMenu.style.height = `${controls.size.height}px`;
    contextMenu.style.setProperty('--pet-menu-button-size', `${controls.buttonSize}px`);
    menuButtons.forEach((button, index) => {
      const offset = controls.offsets[index];
      button.style.left = `${offset.x}px`;
      button.style.top = `${offset.y}px`;
    });
    menuBoundsSignature = getVisualBoundsSignature();
    return controls;
  }

  function placeContextControlsInBrowserWindow(): void {
    const layout = resolvePetLayoutContract(getActiveScale(), false, getWindowLayoutMode(), getVisualCalibration?.());
    const workArea = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    contextMenuPosition = applyContextControlsLayout(workArea, layout).position;
    contextMenu.style.left = `${contextMenuPosition.x}px`;
    contextMenu.style.top = `${contextMenuPosition.y}px`;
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

    const controls = applyContextControlsLayout(
      {
        x: (workArea.position.x - origin.x) / scale,
        y: (workArea.position.y - origin.y) / scale,
        width: workArea.size.width / scale,
        height: workArea.size.height / scale,
      },
      currentLayout,
    );
    const plan = fitPetOverlayInWindow(controls.position, controls.size, currentLayout, getActiveScale());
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
    if (!actualOrigin || !Number.isFinite(actualScale) || actualScale <= 0) throw new Error('Menu window geometry unavailable after resize');
    contextMenuPosition = {
      x: (menuScreenPoint.x - actualOrigin.x) / actualScale,
      y: (menuScreenPoint.y - actualOrigin.y) / actualScale,
    };
    // A display change during the native move can leave an otherwise valid
    // menu outside the WebView. Keep the invitation retryable in that case.
    if (meetingMenu === 'opening' && (contextMenuPosition.x < -1 || contextMenuPosition.y < -1
      || contextMenuPosition.x + controls.size.width > window.innerWidth + 1
      || contextMenuPosition.y + controls.size.height > window.innerHeight + 1)) {
      throw new Error('Menu outside the resized viewport');
    }
    isContextMenuPositioning = false;
    await syncUi(captureUiState(), { syncWindow: false });
  }

  function positionNativeMenu(
    position: { x: number; y: number },
    previousState: UiStateSnapshot,
    currentLayout: PetLayoutContract,
    opening: boolean,
  ): void {
    const requestId = contextMenuRequestId;
    const focused = opening ? menuButtons[0] : menuButtons.find(button => button === document.activeElement);
    isContextMenuPositioning = true;
    contextMenu.style.visibility = 'hidden';
    const transition = placeContextMenuInWindow(position, previousState, currentLayout, requestId);
    menuWindowTransition = transition;
    void transition.catch((error) => {
      reportContextMenuFailure(error);
      if (requestId === contextMenuRequestId) closeContextMenu();
    }).finally(() => {
      if (menuWindowTransition !== transition) return;
      menuWindowTransition = null;
      if (!isContextMenuOpen || requestId !== contextMenuRequestId) return;
      focused?.focus({ preventScroll: true });
      if (opening) void dispatchRuntimeCommand({ type: 'open-context-menu-pose' });
      void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
      if (opening) revealContextMenu();
      else completeMeetingMenu(requestId);
      reflowForVisualChange();
    });
  }

  // A suite's feedback pose can be wider than the sprite we right-clicked.
  // Ignore the temporary empty bounds while its image is being decoded.
  function reflowForVisualChange(): void {
    if (!isContextMenuOpen || isContextMenuPositioning || contextMenuActionHandled) return;
    const signature = getVisualBoundsSignature();
    if (signature === menuBoundsSignature || signature === '|||') return;
    if (!canExpandMenuWindow) {
      placeContextControlsInBrowserWindow();
      return;
    }
    if (!contextMenuLayout || !menuControls) return;
    const pet = readMenuVisualBounds(card, contextMenuLayout, getActiveScale());
    menuBoundsSignature = signature;
    // Compare the settled layout, not the animated discs' transient bounds.
    const { buttonSize, offsets } = menuControls;
    if (offsets.some(offset => {
      const left = contextMenuPosition.x + offset.x;
      const top = contextMenuPosition.y + offset.y;
      return left < pet.x + pet.width && left + buttonSize > pet.x
        && top < pet.y + pet.height && top + buttonSize > pet.y;
    })) {
      positionNativeMenu(contextMenuLayout.subjectFrameCenter, captureUiState(), contextMenuLayout, false);
    }
  }

  function openContextMenuAt(position: { x: number; y: number }): void {
    // Ignore re-entry during the short native frame handoff. Closing still
    // cancels the request immediately and queues restoration after that write.
    if (!menuButtons.length || isContextMenuPositioning) return;
    if (isContextMenuLeaving && contextMenuActionHandled) return;
    if (canExpandMenuWindow && menuWindowTransition && !isContextMenuLeaving) return;
    if (isContextMenuOpen) {
      cancelScheduledContextMenuClose();
      menuButtons[0].focus({ preventScroll: true });
      return;
    }
    const previousState = captureUiState();
    const currentLayout = contextMenuLayout ?? (quickActionLayout && appliedLayout) ?? replyLayout
      ?? resolvePetLayoutContract(getActiveScale(), false, previousState.layoutMode, getVisualCalibration?.());
    if (hoverQuickActions.isVisible() && chatAction?.parentNode === hoverActions) {
      pendingQuickChatRect = chatAction.getBoundingClientRect();
    }
    // A right-click also takes over an unfinished hover delay.
    preserveQuickActionLayoutOnHide = true;
    hoverQuickActions.cancel({ blockUntilPointerExit: true });
    preserveQuickActionLayoutOnHide = false;
    isContextMenuLeaving = false;
    menuWindowTransition = null;
    contextMenu.inert = false;
    contextMenu.removeAttribute('aria-hidden');
    quickActionLayout = undefined;
    if (replyLayout) ++replyLayoutVersion;
    replyLayout = undefined;
    ++contextMenuRequestId;
    contextMenuActionHandled = false;
    menuButtons.forEach(button => {
      button.removeAttribute('data-activated');
      button.removeAttribute('data-pet-overlay-hover');
    });
    if (stage && !browserPreview) {
      menuBoundsObserver ??= new MutationObserver(reflowForVisualChange);
      menuBoundsObserver.observe(stage, { attributes: true, attributeFilter: ['style'] });
    }
    cancelScheduledContextMenuClose();
    contextMenuPosition = { ...position };
    isContextMenuOpen = true;
    isContextMenuHovered = true;
    isContextMenuPositioning = canExpandMenuWindow;
    contextMenuKeyboardMode = false;
    lastPointerProtectionPoint = null;
    contextMenu.hidden = false;
    contextMenu.style.visibility = isContextMenuPositioning ? 'hidden' : '';
    if (meetingMode !== 'off') {
      meetingMenu = 'opening';
      firstMeeting?.onMenuOpening();
    }
    notifyContextMenuVisibility(true);
    if (canExpandMenuWindow) {
      positionNativeMenu(position, previousState, currentLayout, true);
      return;
    }

    void syncUi(previousState);
    placeContextControlsInBrowserWindow();
    void dispatchRuntimeCommand({ type: 'open-context-menu-pose' });
    menuButtons[0].focus({ preventScroll: true });
    revealContextMenu();
  }

  function resetDragTracking(): void {
    const wasDragging = dragTriggered;
    clearDocumentSelection();
    dragStartPosition = null;
    stage?.removeAttribute('data-pet-pressed');
    overlayDragStartAnchor = null;
    overlayDragGrabOffset = null;
    dragTriggered = false;
    manualResizeSession = null;
    window.removeEventListener('mousemove', handleWindowMouseMove);
    window.removeEventListener('mouseup', handleWindowMouseUp);
    if (wasDragging && meetingMode !== 'off') firstMeeting?.onDragChange(false);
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

  function enterResizeEditing(previousState = captureUiState()): void {
    clearDocumentSelection();
    isResizeEditing = true;
    resizeStartingOverlayAnchor = overlayPetPosition?.getAnchor() ?? null;
    activeResizeCorner = null;
    lastResizeCorner = null;
    pendingResizeExitCorner = null;
    draftPetScale = savedPetScale;
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
    syncUi(previousState);
    void dispatchRuntimeCommand({ type: 'refresh-interactivity' });
  }

  function handleResizeAction(): void {
    if (meetingMode !== 'off') firstMeeting?.onDismiss();
    // Only the expandable native window rebases to idle before editing.
    // On a fixed canvas, keep the subject anchored to its menu layout.
    const previousState = canExpandMenuWindow ? undefined : captureUiState();
    closeContextMenu({ refreshRestCycle: false });
    if (openResizeEditor && resolvePetResizeStrategy() === "isolated-resize-editor") {
      clearDocumentSelection();
      void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
      afterMenuWindowRestored(openResizeEditor);
      return;
    }

    afterMenuWindowRestored(() => enterResizeEditing(previousState));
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
    // Keyboard focus alone must not capture clicks across the entire work area.
    isResizePointerSessionActive = !isOverlayWindow;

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
	    if (isOverlayWindow) overlayPetPosition?.saveAnchor();
		pendingResizeExitCorner = activeResizeCorner ?? lastResizeCorner;
		isResizeEditing = false;
    isResizeExitSettling = true;
		activeResizeCorner = null;
		manualResizeSession = null;
    isResizePointerSessionActive = false;
		void persistPetHostPreferenceCommit(
			() => preferencesOperations.setConfiguredPetScale(savedPetScale),
			'resize-scale',
		);
		void finishResizeExit(previousState).then(() => {
			resizeStartingOverlayAnchor = null;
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
      if (isOverlayWindow && resizeStartingOverlayAnchor) {
        overlayPetPosition?.setAnchor(resizeStartingOverlayAnchor);
      }
      resizeStartingOverlayAnchor = null;
      void dispatchRuntimeCommand({ type: 'refresh-rest-cycle' });
    });
  }

  function handleSettingsAction(): void {
    closeContextMenu();
    afterMenuWindowRestored(() => openSettingsWindow?.());
  }

  function handleChatAction(): void {
    closeContextMenu();
    afterMenuWindowRestored(() => openChatWindow?.());
  }

  function handleQuickInputAction(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (hoverActions.hidden || !hoverQuickActions.isVisible()) return;
    hoverQuickActions.cancel({ blockUntilPointerExit: true });
    if (meetingMode === 'keyboard') {
      const revision = meetingRevision;
      afterHoverActionsRestored(() => {
        if (revision === meetingRevision && !isContextMenuOpen) return firstMeeting?.openQuickInput();
      });
    } else {
      afterHoverActionsRestored(() => openQuickInputWindow?.());
    }
  }

  function handleHoverChatAction(event: MouseEvent): void {
    if (chatAction?.parentNode !== hoverActions || !hoverQuickActions.isVisible()) return;
    event.preventDefault();
    event.stopPropagation();
    hoverQuickActions.cancel({ blockUntilPointerExit: true });
    if (meetingMode !== 'off') firstMeeting?.onDismiss();
    afterHoverActionsRestored(() => openChatWindow?.());
  }

  function handleHoverActionsKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !hoverQuickActions.isVisible()) return;
    event.preventDefault();
    event.stopPropagation();
    hoverQuickActions.cancel({ blockUntilPointerExit: true });
    if (meetingMode !== 'off') firstMeeting?.onDismiss();
  }

  function handleHoverActionsFocusOut(): void {
    queueMicrotask(() => hoverQuickActions.setFocused(hoverActions.contains(document.activeElement)));
  }

  function canShowHoverQuickActions(): boolean {
    return (meetingMode === 'off' || meetingMode === 'keyboard')
      && !isContextMenuOpen && !isContextMenuLeaving && !isContextMenuPositioning
      && !isResizeLayoutActive() && !isResizeExitClosing
      && dragStartPosition === null && activeResizeCorner === null && manualResizeSession === null
      && !isResizePointerSessionActive;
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
    afterMenuWindowRestored(() => windowController.hideWindow?.());
  }

  function handleCloseWindow(): void {
    closeContextMenu();
    afterMenuWindowRestored(() => windowController.closeWindow());
  }

  function handleContextMenuMouseEnter(): void {
    if (!isContextMenuOpen) return;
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
    if (!isContextMenuOpen || isContextMenuPositioning || isResizeEditing) {
      return;
    }

    contextMenuKeyboardMode = false;
    lastPointerProtectionPoint = { x: event.clientX, y: event.clientY };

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

    const shouldRefreshRestCycle = dragTriggered && !isContextMenuOpen && !isResizeEditing;
    if (isOverlayWindow && dragTriggered) overlayPetPosition?.saveAnchor();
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

    if (!dragStartPosition) return;
    if (dragTriggered && !isOverlayWindow) {
      // Windows can consume mouseup during a native window drag. WebView2
      // resumes with a move reporting that the primary button is up.
      if ((event.buttons & 1) === 0) {
        handleWindowMouseUp();
        suppressNextClick = false;
      }
      return;
    }

    const deltaX = event.clientX - dragStartPosition.x;
    const deltaY = event.clientY - dragStartPosition.y;

    if ((deltaX * deltaX) + (deltaY * deltaY) < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
      return;
    }

    if (!dragTriggered) {
      dragTriggered = true;
      if (meetingMode !== 'off') firstMeeting?.onDragChange(true);
    }
    suppressNextClick = !isResizeEditing;
    void dispatchRuntimeCommand({ type: 'interrupt-rest-cycle' });
    if (isOverlayWindow) {
      const startAnchor = overlayDragStartAnchor;
      if (!startAnchor) return;
      overlayPetPosition?.setAnchor({
        x: startAnchor.x + deltaX,
        y: startAnchor.y + deltaY,
      });
      return;
    }
    if (isContextMenuLeaving) menuMotion.cancel();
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
    stage?.setAttribute('data-pet-pressed', '');
    if (isOverlayWindow) {
      overlayDragStartAnchor = overlayPetPosition?.getAnchor() ?? null;
      overlayDragGrabOffset = overlayDragStartAnchor
        ? { x: event.clientX - overlayDragStartAnchor.x, y: event.clientY - overlayDragStartAnchor.y }
        : null;
      void dispatchRuntimeCommand({ type: 'set-interactive', interactive: true });
    }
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

  function exitFirstMeetingOrMenu(): void {
    if (meetingMode !== 'off') firstMeeting?.onDismiss();
    if (isContextMenuOpen) closeContextMenu({ restoreFocus: true });
  }

  function handleContextMenuKeyDown(event: KeyboardEvent): void {
    const buttons = menuButtons;
    if (!isContextMenuOpen || isContextMenuPositioning || !buttons.length) return;
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const lastIndex = buttons.length - 1;
    let nextIndex: number | undefined;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % buttons.length;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextIndex = currentIndex < 0 ? lastIndex : (currentIndex - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = lastIndex;
    else if (event.key === 'Tab') nextIndex = event.shiftKey
      ? (currentIndex <= 0 ? lastIndex : currentIndex - 1)
      : (currentIndex < 0 || currentIndex === lastIndex ? 0 : currentIndex + 1);
    if (nextIndex === undefined) return;
    event.preventDefault();
    contextMenuKeyboardMode = true;
    isContextMenuHovered = true;
    cancelScheduledContextMenuClose();
    buttons[nextIndex].focus({ preventScroll: true });
  }

  function bindContextMenuAction(action: HTMLElement | undefined, handler: () => void): void {
    action?.addEventListener('click', (event) => {
      if (!isContextMenuOpen || isContextMenuPositioning || contextMenuActionHandled) return;
      // An action can already be clicked during the opening animation.
      completeMeetingMenu(contextMenuRequestId);
      contextMenuActionHandled = true;
      cancelScheduledContextMenuClose();
      const requestId = contextMenuRequestId;
      action.dataset.activated = 'true';
      // The fold already shows the activated surface during its first frames.
      if (event.isTrusted && !menuMotion.enabled()) {
        window.setTimeout(() => {
          if (contextMenuRequestId === requestId) handler();
        }, CONTEXT_MENU_ACTIVATION_MS);
      } else {
        handler();
      }
    });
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

  // Idle calibration and the independent scale editor can resize the native
  // window without going through syncUi. Start with the live idle envelope.
  function currentBubbleLayout(): PetLayoutContract {
    return (quickActionLayout && appliedLayout) ?? replyLayout
      ?? resolvePetLayoutContract(getActiveScale(), false, 'idle', getVisualCalibration?.());
  }

  configureReplyBubbleLayout?.({
    currentLayout: currentBubbleLayout,
    petScale: getActiveScale,
    blocked: () => isContextMenuOpen || Boolean(menuWindowTransition) || isResizeLayoutActive(),
    async applyLayout(next) {
      if (!replyLayout && !next) return;
      if (next && replyLayout && (appliedLayout === replyLayout || quickActionLayout) &&
        next.windowSize.width === replyLayout.windowSize.width && next.windowSize.height === replyLayout.windowSize.height &&
        next.subjectFrameOffset.x === replyLayout.subjectFrameOffset.x && next.subjectFrameOffset.y === replyLayout.subjectFrameOffset.y &&
        next.subjectFrameSize.width === replyLayout.subjectFrameSize.width && next.subjectFrameSize.height === replyLayout.subjectFrameSize.height) return appliedLayout;
      ++replyLayoutVersion;
      if (next && !replyLayout) appliedLayout = currentBubbleLayout();
      replyLayout = next;
      if (isContextMenuOpen || isResizeLayoutActive()) return;
      replyTransitioning = true;
      try {
        await syncUi();
        return appliedLayout;
      } finally {
        replyTransitioning = false;
      }
    },
  });
  syncUi();

  return {
    setFirstMeetingMode,
    attach(): void {
			isAttached = true;
      card.addEventListener('mousedown', handleCardMouseDown);
      card.addEventListener('contextmenu', handleCardContextMenu);
      contextMenu.addEventListener('mouseenter', handleContextMenuMouseEnter);
      contextMenu.addEventListener('mouseleave', handleContextMenuMouseLeave);
      bindContextMenuAction(chatAction, handleChatAction);
      quickInputAction.addEventListener('click', handleQuickInputAction);
      chatAction?.addEventListener('click', handleHoverChatAction);
      hoverActions.addEventListener('focusin', () => hoverQuickActions.setFocused(true));
      hoverActions.addEventListener('focusout', handleHoverActionsFocusOut);
      hoverActions.addEventListener('keydown', handleHoverActionsKeyDown);
      bindContextMenuAction(contextMenu.querySelector<HTMLElement>('[data-action="open-story"]') ?? undefined, handleStoryAction);
      bindContextMenuAction(resizeAction, handleResizeAction);
      bindContextMenuAction(settingsAction, handleSettingsAction);
      bindContextMenuAction(hidePetAction, handleHidePet);
      bindContextMenuAction(closeWindowAction, handleCloseWindow);
      bindContextMenuAction(labAction, handleLabAction);
      contextMenu.addEventListener('keydown', handleContextMenuKeyDown);
      if (isOverlayWindow && stage) {
        // Stage anchor, calibrated sprite bounds and preview scale are CSS
        // properties. Observe the stage only, never our own child writes.
        const observer = new MutationObserver(positionOverlayResizeControls);
        observer.observe(stage, { attributes: true, attributeFilter: ['style'] });
        window.addEventListener('resize', positionOverlayResizeControls);
        const panel = getResizeControlsPanel();
        if (panel && typeof ResizeObserver !== 'undefined') {
          new ResizeObserver(positionOverlayResizeControls).observe(panel);
        }
      }
      if (browserPreview) {
        window.addEventListener('resize', syncBrowserViewport);
        // Calibration can arrive after mount, even before the first menu.
        if (stage) {
          let measured = getVisualBoundsSignature();
          menuBoundsObserver = new MutationObserver(() => {
            const next = getVisualBoundsSignature();
            if (next === measured) return;
            measured = next;
            if (next !== '|||') syncBrowserViewport();
          });
          menuBoundsObserver.observe(stage, { attributes: true, attributeFilter: ['style'] });
        }
      }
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
      resizeHandles.forEach((handle) => {
        handle.addEventListener('mousedown', (event) => {
          handleResizeHandleMouseDown(event, handle);
        });
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && (isContextMenuOpen || (meetingMode !== 'off' && card.isConnected))) {
          event.preventDefault();
          exitFirstMeetingOrMenu();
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
    cancelOverlayGesture(): void {
      if (!isOverlayWindow) return;
      if (dragStartPosition || manualResizeSession) resetDragTracking();
      cancelResizePointerRelease();
      activeResizeCorner = null;
      isResizePointerSessionActive = false;
      void dispatchRuntimeCommand({ type: 'set-interactive', interactive: false });
    },
    hasActivePointerGesture(): boolean {
      return dragStartPosition !== null
        || dragTriggered
        || activeResizeCorner !== null
        || manualResizeSession !== null
        || isResizePointerSessionActive
        || (!isOverlayWindow && (isResizeScaleInputEditing || isResizeExitSettling || isResizeExitClosing))
        || Boolean(canExpandMenuWindow && menuWindowTransition && !isContextMenuLeaving);
    },
    isContextMenuOpen(): boolean {
      return isContextMenuOpen;
    },
    canShowHoverQuickActions(): boolean {
      return canShowHoverQuickActions();
    },
    sampleHoverQuickActions({ x, y, insidePet, eligible }): void {
      let insideActions = false;
      if (!hoverActions.hidden && hoverActions.style.visibility !== 'hidden') {
        for (const button of hoverActionButtons) {
          const rect = button.getBoundingClientRect();
          const radius = Math.min(rect.width, rect.height) / 2;
          const hit = radius > 0 && Math.hypot(
            x - (rect.left + rect.width / 2), y - (rect.top + rect.height / 2),
          ) <= radius;
          button.toggleAttribute('data-pet-overlay-hover', hit);
          insideActions ||= hit;
        }
      }
      hoverQuickActions.sample({ x, y, insidePet, insideActions, eligible: eligible && canShowHoverQuickActions() });
    },
    cancelHoverQuickActions(blockUntilPointerExit?: boolean): void {
      // Pose changes cancel timers without clearing the menu's pointer-exit requirement.
      hoverQuickActions.cancel({ blockUntilPointerExit });
    },
    disposeHoverQuickActions(): void {
      hoverQuickActions.dispose();
    },
    isReplyBubbleWindowTransitioning: () => replyTransitioning,
    getReplyBubbleLayoutVersion: () => replyLayoutVersion,
    hasReplyBubbleLayout: () => Boolean(replyLayout),
    isContextMenuLayoutActive: () => Boolean(contextMenuLayout || quickActionLayout
      || (canExpandMenuWindow && menuWindowTransition) || quickActionWindowTransition),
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

      const movedDuringKeyboardMode = lastPointerProtectionPoint !== null
        && Math.hypot(x - lastPointerProtectionPoint.x, y - lastPointerProtectionPoint.y) > 2;
      lastPointerProtectionPoint = { x, y };
      if (contextMenuKeyboardMode && !movedDuringKeyboardMode) return;
      if (movedDuringKeyboardMode) contextMenuKeyboardMode = false;

      // The completion text keeps the menu open without taking desktop clicks.
      if (cursorInsidePet || isReadingMeetingProgress(x, y)) {
        cancelScheduledContextMenuClose();
        return;
      }

      scheduleContextMenuClose();
    },
	    rebaseOverlayDrag(point): boolean {
	      if (!isOverlayWindow || !dragTriggered || !overlayDragGrabOffset) return false;
      const nextAnchor = {
        x: point.x - overlayDragGrabOffset.x,
        y: point.y - overlayDragGrabOffset.y,
      };
      overlayPetPosition?.setAnchor(nextAnchor);
      overlayDragStartAnchor = overlayPetPosition?.getAnchor() ?? nextAnchor;
      dragStartPosition = { ...point };
      return true;
    },
  };
}

interface CreateMountedPetControlSurfaceOptions {
  firstMeeting?: FirstMeetingControls;
	configureReplyBubbleLayout?: (host: ReplyBubbleLayoutHost) => void;
	elements: MountedPetAppElements;
	configuredPetScale: number;
	maxPetScale: number;
	getVisualCalibration?: () => PetVisualCalibration | undefined;
	preferencesService: PetPreferencesRepositoryService;
	preferencesOperations: PetPreferencesOperations;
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
	overlayPetPosition?: {
		getAnchor(): { x: number; y: number };
		setAnchor(anchor: { x: number; y: number }): void;
		saveAnchor(): void;
	};
	interactiveOverlays: Set<HTMLElement>;
	dispatchRuntimeCommand: (command: PetRuntimeCommand) => void | Promise<void>;
	openResizeEditor?: () => void | Promise<void>;
}

export function createMountedPetControlSurface({
  firstMeeting,
	configureReplyBubbleLayout,
	elements,
	configuredPetScale,
	maxPetScale,
	getVisualCalibration,
	preferencesService,
	preferencesOperations,
	windowController,
	applyPetScale,
	syncWindowLayout,
	overlayPetPosition,
	dispatchRuntimeCommand,
	openResizeEditor,
  interactiveOverlays,
}: CreateMountedPetControlSurfaceOptions): PetControlSurface {
	const defaultWindowActions = createDefaultControlSurfaceWindowActions();

	return createPetControlSurface({
    firstMeeting,
		configureReplyBubbleLayout,
		card: elements.card,
		contextMenu: elements.contextMenu,
    hoverActions: elements.hoverActions,
    quickInputAction: elements.quickInputAction,
    quickInputHint: elements.quickInputHint,
		chatAction: elements.chatAction,
		labAction: elements.labAction ?? undefined,
		resizeAction: elements.resizeAction,
		settingsAction: elements.settingsAction,
			hidePetAction: elements.hidePetAction,

		closeWindowAction: elements.closeWindowAction,
		resizeOverlay: elements.resizeOverlay,
		resizeScaleLabel: elements.resizeScaleLabel,
		saveResizeAction: elements.saveResizeAction,
		cancelResizeAction: elements.cancelResizeAction,
		resizeHandles: elements.resizeHandles,
		configuredPetScale,
		maxPetScale,
		getVisualCalibration,
		preferencesService,
		preferencesOperations,
		windowController,
		applyPetScale,
		syncWindowLayout,
		overlayPetPosition,
    interactiveOverlays,
		openChatWindow() {
			return defaultWindowActions.openChatWindow();
		},
    openQuickInputWindow() {
      return defaultWindowActions.openQuickInputWindow();
    },
		openStoryWindow() {
			return defaultWindowActions.openStoryWindow();
		},
		openSettingsWindow() {
			return defaultWindowActions.openSettingsWindow();
		},
		openResizeEditor,
		dispatchRuntimeCommand,
	});
}
