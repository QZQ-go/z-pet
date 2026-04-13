import {
  createPetStageVisualSnapshot,
  resolveAssetForSlot,
  type PetAppearanceConfig,
} from './pet-appearance';
import { createPetControlSurface, type ResizeCorner } from './pet-control-surface';
import { createAlphaHitTester, type PetHitTester } from './pet-hit-test';
import { clampPetScale, loadPetPreferences, MAX_PET_SCALE, MIN_PET_SCALE } from './pet-preferences';
import { createPetRuntime } from './pet-runtime';
import { renderPetStage } from './pet-stage';
import { createPetState } from './pet-state';
import {
  createPetWindowController,
  type LogicalSizeValue,
  type PetWindowController,
  type PetWindowResizeAnchor,
} from './pet-window';

interface MountPetAppOptions {
  appearance: PetAppearanceConfig;
  hitTester?: PetHitTester;
  windowController?: PetWindowController;
  storage?: Storage;
}

const CURSOR_POLL_INTERVAL_MS = 100;
const PET_STAGE_BASE_WIDTH_PX = 320;
const PET_STAGE_BASE_HEIGHT_PX = 440;
const PET_WINDOW_BASE_WIDTH_PX = 360;
const PET_WINDOW_BASE_HEIGHT_PX = 480;
const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX = 76;
const PET_WINDOW_HORIZONTAL_MARGIN_PX = PET_WINDOW_BASE_WIDTH_PX - PET_STAGE_BASE_WIDTH_PX;
const PET_WINDOW_TOP_MARGIN_PX = PET_WINDOW_BASE_HEIGHT_PX - PET_STAGE_BASE_HEIGHT_PX;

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

function resolvePetWindowLayout(petScale: number, isEditing: boolean): LogicalSizeValue {
  return {
    width: Math.round((PET_STAGE_BASE_WIDTH_PX * petScale) + PET_WINDOW_HORIZONTAL_MARGIN_PX),
    height: Math.round(
      (PET_STAGE_BASE_HEIGHT_PX * petScale)
        + PET_WINDOW_TOP_MARGIN_PX
        + (isEditing ? PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX : 0),
    ),
  };
}

function resolveMaxPetScaleForScreenHeight(screenHeight: number): number {
  if (!Number.isFinite(screenHeight) || screenHeight <= 0) {
    return MAX_PET_SCALE;
  }

  const maxScaleFromScreen = (screenHeight / 2) / PET_STAGE_BASE_HEIGHT_PX;
  return Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxScaleFromScreen));
}

function areLogicalSizesEqual(left: LogicalSizeValue | null, right: LogicalSizeValue | null): boolean {
  return left?.width === right?.width && left?.height === right?.height;
}

function resolveResizeWindowAnchor(activeResizeCorner: ResizeCorner | null, isEditing: boolean): PetWindowResizeAnchor {
  if (!isEditing || !activeResizeCorner) {
    return 'bottom-center';
  }

  switch (activeResizeCorner) {
    case 'top-left':
      return 'bottom-right';
    case 'top-right':
      return 'bottom-left';
    case 'bottom-left':
      return 'top-right';
    case 'bottom-right':
      return 'top-left';
  }
}

export function mountPetApp(
  root: HTMLElement,
  {
    appearance,
    hitTester,
    windowController = createPetWindowController(),
    storage,
  }: MountPetAppOptions,
): void {
  const preferencesStorage = resolveStorage(storage);
  const state = createPetState();
  const maxPetScale = resolveMaxPetScaleForScreenHeight(window.screen?.availHeight ?? 0);
  const initialPetScale = clampPetScale(loadPetPreferences(preferencesStorage).petScale, { max: maxPetScale });
  const mountedHitTester = hitTester ?? createAlphaHitTester({ appearance });
  const initialAsset = resolveAssetForSlot(appearance, state.mode);

  root.innerHTML = renderPetStage({
    visualSnapshot: createPetStageVisualSnapshot({
      mode: state.mode,
      frontAssetSrc: initialAsset.src,
      backAssetSrc: initialAsset.src,
    }),
    petScale: initialPetScale,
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
  const resizeHandles = Array.from(root.querySelectorAll<HTMLElement>('.pet-resize-handle'));

  if (!stage || !card || !contextMenu || !resizeAction || !closeWindowAction || !resizeOverlay || !saveResizeAction || !cancelResizeAction || resizeHandles.length === 0) {
    throw new Error('Pet stage failed to mount');
  }

  const mountedStage = stage;
  const mountedCard = card;
  const mountedContextMenu = contextMenu;
  const mountedResizeOverlay = resizeOverlay;
  const mountedResizeAction = resizeAction;
  const mountedCloseWindowAction = closeWindowAction;
  const mountedSaveResizeAction = saveResizeAction;
  const mountedCancelResizeAction = cancelResizeAction;
  const mountedResizeHandles = resizeHandles;
  let lastAppliedWindowLayout: LogicalSizeValue | null = null;
  let pendingWindowLayout: LogicalSizeValue | null = null;
  let pendingWindowAnchor: PetWindowResizeAnchor = 'bottom-center';
  let activeWindowLayoutSync: Promise<void> | null = null;

  function applyPetScale(scale: number): void {
    root.style.setProperty('--pet-scale', String(scale));
    mountedStage.style.setProperty('--pet-scale', String(scale));
  }

  function flushWindowLayoutSync(): void {
    if (activeWindowLayoutSync || !pendingWindowLayout) {
      return;
    }

    const nextLayout = pendingWindowLayout;
    pendingWindowLayout = null;

    if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
      flushWindowLayoutSync();
      return;
    }

    const nextAnchor = pendingWindowAnchor;

    activeWindowLayoutSync = (windowController.syncWindowSizeKeepingAnchor
      ? windowController.syncWindowSizeKeepingAnchor(nextLayout, nextAnchor)
      : windowController.syncWindowSizeKeepingBottomCenter(nextLayout))
      .catch(() => {})
      .then(() => {
        lastAppliedWindowLayout = nextLayout;
      })
      .finally(() => {
        activeWindowLayoutSync = null;
        flushWindowLayoutSync();
      });
  }

  function syncWindowLayout({
    petScale,
    isEditing,
    activeResizeCorner,
  }: {
    petScale: number;
    isEditing: boolean;
    activeResizeCorner: ResizeCorner | null;
  }): void {
    const nextLayout = resolvePetWindowLayout(petScale, isEditing);
    pendingWindowAnchor = resolveResizeWindowAnchor(activeResizeCorner, isEditing);

    if (areLogicalSizesEqual(pendingWindowLayout, nextLayout) || areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
      return;
    }

    pendingWindowLayout = nextLayout;
    flushWindowLayoutSync();
  }

  const runtime = createPetRuntime({
    stage: mountedStage,
    card: mountedCard,
    frontFace: frontFace ?? undefined,
    backFace: backFace ?? undefined,
    controlSurface: {
      hasActivePointerGesture: () => controlSurface.hasActivePointerGesture(),
      isContextMenuOpen: () => controlSurface.isContextMenuOpen(),
      isResizeEditing: () => controlSurface.isResizeEditing(),
      consumeSuppressedClick: () => controlSurface.consumeSuppressedClick(),
      syncPointerProtection: (pointer) => controlSurface.syncPointerProtection(pointer),
    },
    hitTester: mountedHitTester,
    windowController,
    state,
    appearance,
  });

  const controlSurface = createPetControlSurface({
    card: mountedCard,
    contextMenu: mountedContextMenu,
    resizeAction: mountedResizeAction,
    closeWindowAction: mountedCloseWindowAction,
    resizeOverlay: mountedResizeOverlay,
    saveResizeAction: mountedSaveResizeAction,
    cancelResizeAction: mountedCancelResizeAction,
    resizeHandles: mountedResizeHandles,
    initialPetScale,
    maxPetScale,
    preferencesStorage,
    windowController,
    applyPetScale,
    syncWindowLayout,
    dispatchRuntimeCommand(command) {
      void runtime.dispatch(command);
    },
  });

  runtime.attach();
  controlSurface.attach();

  void runtime.dispatch({ type: 'set-interactive', interactive: false });
  void windowController.onFocusChanged(() => {});

  window.setInterval(() => {
    void runtime.syncInteractivityFromCursor();
  }, CURSOR_POLL_INTERVAL_MS);
}
