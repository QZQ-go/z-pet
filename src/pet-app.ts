import {
  createPetStageVisualSnapshot,
  getPetSlotBindings,
  replacePetAssetSource,
  resolveAssetForSlot,
  type PetAppearanceConfig,
  type PetVisualSlot,
} from './pet-appearance';
import { openPetConsoleWindow } from './pet-console-window';
import { createPetControlSurface, type ResizeCorner } from './pet-control-surface';
import {
  DEFAULT_PET_VISUAL_GEOMETRY,
  loadPetVisualGeometry,
  resolveContainedImageRect,
  type PetVisualGeometry,
} from './pet-geometry';
import { createAlphaHitTester, type PetHitTester } from './pet-hit-test';
import { clampPetScale, loadPetPreferences, MAX_PET_SCALE, MIN_PET_SCALE, PREFERENCES_KEY } from './pet-preferences';
import { createPetRuntime } from './pet-runtime';
import { createPetState, type PetMode } from './pet-state';
import { renderPetStage } from './pet-stage';
import {
  createPetWindowController,
  type LogicalPointValue,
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

export interface PetLayoutContract {
  safeInsets: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  controlAllowance: LogicalSizeValue;
  subjectFrameSize: LogicalSizeValue;
  subjectFrameOffset: LogicalPointValue;
  subjectFrameCenter: LogicalPointValue;
  windowSize: LogicalSizeValue;
}

const CURSOR_POLL_INTERVAL_MS = 100;
const PET_STAGE_BASE_WIDTH_PX = 320;
const PET_STAGE_BASE_HEIGHT_PX = 440;
const PET_LAYOUT_SAFE_INSET_PX = 72;
const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX = 76;
const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX = 44;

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

export function resolvePetLayoutContract(petScale: number, isEditing: boolean): PetLayoutContract {
  const subjectFrameSize = {
    width: Math.round(PET_STAGE_BASE_WIDTH_PX * petScale),
    height: Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale),
  } satisfies LogicalSizeValue;
  const controlAllowance = {
    width: 0,
    height: isEditing
      ? Math.max(PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX, Math.round(PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX * petScale))
      : 0,
  } satisfies LogicalSizeValue;
  const windowSize = {
    width: subjectFrameSize.width + (PET_LAYOUT_SAFE_INSET_PX * 2) + controlAllowance.width,
    height: subjectFrameSize.height + (PET_LAYOUT_SAFE_INSET_PX * 2) + controlAllowance.height,
  } satisfies LogicalSizeValue;
  const subjectFrameOffset = {
    x: (windowSize.width - subjectFrameSize.width) / 2,
    y: (windowSize.height - subjectFrameSize.height - controlAllowance.height) / 2,
  } satisfies LogicalPointValue;

  return {
    safeInsets: {
      top: PET_LAYOUT_SAFE_INSET_PX,
      right: PET_LAYOUT_SAFE_INSET_PX,
      bottom: PET_LAYOUT_SAFE_INSET_PX,
      left: PET_LAYOUT_SAFE_INSET_PX,
    },
    controlAllowance,
    subjectFrameSize,
    subjectFrameOffset,
    subjectFrameCenter: {
      x: subjectFrameOffset.x + (subjectFrameSize.width / 2),
      y: subjectFrameOffset.y + (subjectFrameSize.height / 2),
    },
    windowSize,
  };
}

function resolvePetWindowLayout(petScale: number, isEditing: boolean): LogicalSizeValue {
  return resolvePetLayoutContract(petScale, isEditing).windowSize;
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

function resolvePetScaleFromWindowWidth(width: number, maxPetScale: number): number {
  if (!Number.isFinite(width) || width <= 0) {
    return 1;
  }

  const subjectFrameWidth = width - (PET_LAYOUT_SAFE_INSET_PX * 2);

  if (subjectFrameWidth <= 0) {
    return 1;
  }

  return clampPetScale(subjectFrameWidth / PET_STAGE_BASE_WIDTH_PX, { max: maxPetScale });
}

function applySavedAppearanceSources(
  baseAppearance: PetAppearanceConfig,
  appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetAppearanceConfig {
  const slotBindings = getPetSlotBindings(baseAppearance);

  return Object.entries(appearanceSources).reduce((appearanceConfig, [slot, source]) => {
    if (!source) {
      return appearanceConfig;
    }

    return replacePetAssetSource(appearanceConfig, slotBindings[slot as PetVisualSlot], {
      src: source,
      hitTestSrc: source,
    });
  }, baseAppearance);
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
  const initialPreferences = loadPetPreferences(preferencesStorage);
  const state = createPetState();
  const maxPetScale = resolveMaxPetScaleForScreenHeight(window.screen?.availHeight ?? 0);
  const initialPetScale = clampPetScale(initialPreferences.petScale, { max: maxPetScale });
  let activeAppearance = applySavedAppearanceSources(appearance, initialPreferences.appearanceSources);
  let activeHitTester = hitTester ?? createAlphaHitTester({ appearance: activeAppearance });
  let currentPetScale = initialPetScale;
  let currentMode: PetMode = state.mode;
  let visualBoundsRequestId = 0;
  const initialAsset = resolveAssetForSlot(activeAppearance, state.mode);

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
      scaleLabel: '100%',
    },
  });

  const stage = root.querySelector<HTMLElement>('.pet-stage');
  const card = root.querySelector<HTMLElement>('.pet-card');
  const frontFace = root.querySelector<HTMLElement>('.pet-card__face--front');
  const backFace = root.querySelector<HTMLElement>('.pet-card__face--back');
  const contextMenu = root.querySelector<HTMLElement>('.pet-context-menu');
  const resizeAction = root.querySelector<HTMLElement>('[data-action="resize"]');
  const settingsAction = root.querySelector<HTMLElement>('[data-action="open-settings"]');
  const closeWindowAction = root.querySelector<HTMLElement>('[data-action="close-window"]');
  const resizeOverlay = root.querySelector<HTMLElement>('.pet-resize-overlay');
  const resizeScaleLabel = root.querySelector<HTMLElement>('[data-resize-scale-label]');
  const saveResizeAction = root.querySelector<HTMLElement>('[data-action="save-resize"]');
  const cancelResizeAction = root.querySelector<HTMLElement>('[data-action="cancel-resize"]');
  const resizeHandles = Array.from(root.querySelectorAll<HTMLElement>('.pet-resize-handle'));

  if (
    !stage
    || !card
    || !contextMenu
    || !resizeAction
    || !settingsAction
    || !closeWindowAction
    || !resizeOverlay
    || !resizeScaleLabel
    || !saveResizeAction
    || !cancelResizeAction
    || resizeHandles.length === 0
  ) {
    throw new Error('Pet stage failed to mount');
  }

  const mountedStage = stage;
  const mountedCard = card;
  const mountedContextMenu = contextMenu;
  const mountedResizeOverlay = resizeOverlay;
  const mountedResizeAction = resizeAction;
  const mountedSettingsAction = settingsAction;
  const mountedCloseWindowAction = closeWindowAction;
  const mountedSaveResizeAction = saveResizeAction;
  const mountedCancelResizeAction = cancelResizeAction;
  const mountedResizeHandles = resizeHandles;
  let lastAppliedWindowLayout: LogicalSizeValue | null = null;

  function applySubjectFrameSize(scale: number): void {
    const { subjectFrameSize } = resolvePetLayoutContract(scale, false);
    const frameProperties: Array<[string, string]> = [
      ['--pet-subject-frame-width', `${subjectFrameSize.width}px`],
      ['--pet-subject-frame-height', `${subjectFrameSize.height}px`],
    ];

    frameProperties.forEach(([property, value]) => {
      root.style.setProperty(property, value);
      mountedStage.style.setProperty(property, value);
    });
  }

  function applyPetScale(scale: number): void {
    currentPetScale = scale;
    root.style.setProperty('--pet-scale', String(scale));
    mountedStage.style.setProperty('--pet-scale', String(scale));
    applySubjectFrameSize(scale);
  }

  function applyVisualGeometry(geometry: PetVisualGeometry): void {
    const renderedImageRect = resolveContainedImageRect(
      {
        width: PET_STAGE_BASE_WIDTH_PX,
        height: PET_STAGE_BASE_HEIGHT_PX,
      },
      geometry.imageSize,
    );

    const visualRatioProperties: Array<[string, number]> = [
      ['--pet-visual-left-ratio', (renderedImageRect.left + (renderedImageRect.width * geometry.bounds.left)) / PET_STAGE_BASE_WIDTH_PX],
      ['--pet-visual-top-ratio', (renderedImageRect.top + (renderedImageRect.height * geometry.bounds.top)) / PET_STAGE_BASE_HEIGHT_PX],
      ['--pet-visual-right-ratio', (renderedImageRect.left + (renderedImageRect.width * geometry.bounds.right)) / PET_STAGE_BASE_WIDTH_PX],
      ['--pet-visual-bottom-ratio', (renderedImageRect.top + (renderedImageRect.height * geometry.bounds.bottom)) / PET_STAGE_BASE_HEIGHT_PX],
    ];

    visualRatioProperties.forEach(([property, value]) => {
      const serializedValue = Number(value).toFixed(6);
      root.style.setProperty(property, serializedValue);
      mountedStage.style.setProperty(property, serializedValue);
    });
  }

  function refreshVisualBounds(mode: PetMode = currentMode): void {
    const requestId = visualBoundsRequestId + 1;
    visualBoundsRequestId = requestId;
    const resolvedAsset = resolveAssetForSlot(activeAppearance, mode);

    void loadPetVisualGeometry(resolvedAsset.hitTestSrc, 8).then((geometry) => {
      if (requestId !== visualBoundsRequestId) {
        return;
      }

      applyVisualGeometry(geometry ?? DEFAULT_PET_VISUAL_GEOMETRY);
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

    if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
      return;
    }

    const resizePromise = isEditing && activeResizeCorner && windowController.syncWindowSizeKeepingAnchor
      ? windowController.syncWindowSizeKeepingAnchor(nextLayout, activeResizeCorner)
      : windowController.syncWindowSizeKeepingCenter?.(nextLayout)
        ?? windowController.syncWindowSizeKeepingBottomCenter(nextLayout);

    void resizePromise
      .catch(() => {})
      .then(() => {
        lastAppliedWindowLayout = nextLayout;
      });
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
    hitTester: {
      isInteractiveAt(args) {
        return activeHitTester.isInteractiveAt(args);
      },
    },
    windowController,
    state,
    appearance: activeAppearance,
    restConfig: initialPreferences.restConfig,
    onModeChanged(mode) {
      currentMode = mode;
      refreshVisualBounds(mode);
    },
  });

  function refreshPreferencesFromStorage(): void {
    const nextPreferences = loadPetPreferences(preferencesStorage);
    const nextAppearance = applySavedAppearanceSources(appearance, nextPreferences.appearanceSources);

    activeAppearance = nextAppearance;

    if (!hitTester) {
      activeHitTester = createAlphaHitTester({ appearance: nextAppearance });
    }

    void runtime.dispatch({ type: 'update-rest-config', restConfig: nextPreferences.restConfig });
    void runtime.dispatch({ type: 'update-appearance', appearance: nextAppearance });
    refreshVisualBounds(currentMode);

    const nextScale = clampPetScale(nextPreferences.petScale, { max: maxPetScale });
    if (Math.abs(nextScale - currentPetScale) > 0.0001) {
      applyPetScale(nextScale);
      syncWindowLayout({
        petScale: nextScale,
        isEditing: false,
        activeResizeCorner: null,
      });
    }
  }

  const controlSurface = createPetControlSurface({
    card: mountedCard,
    contextMenu: mountedContextMenu,
    resizeAction: mountedResizeAction,
    settingsAction: mountedSettingsAction,
    closeWindowAction: mountedCloseWindowAction,
    resizeOverlay: mountedResizeOverlay,
    resizeScaleLabel,
    saveResizeAction: mountedSaveResizeAction,
    cancelResizeAction: mountedCancelResizeAction,
    resizeHandles: mountedResizeHandles,
    initialPetScale,
    maxPetScale,
    preferencesStorage,
    windowController,
    applyPetScale,
    syncWindowLayout,
    openSettingsWindow() {
      return openPetConsoleWindow();
    },
    dispatchRuntimeCommand(command) {
      void runtime.dispatch(command);
    },
  });

  runtime.attach();
  controlSurface.attach();
  applyVisualGeometry(DEFAULT_PET_VISUAL_GEOMETRY);
  refreshVisualBounds(currentMode);

  void runtime.dispatch({ type: 'set-interactive', interactive: false });
  void windowController.onFocusChanged(() => {});
  void windowController.onResized?.((size) => {
    if (!controlSurface.isResizeEditing()) {
      return;
    }

    const nextScale = resolvePetScaleFromWindowWidth(size.width, maxPetScale);
    controlSurface.syncResizePreviewScale(nextScale);

    const expectedLayout = resolvePetWindowLayout(nextScale, true);
    if (areLogicalSizesEqual(size, expectedLayout)) {
      lastAppliedWindowLayout = expectedLayout;
      return;
    }

    const activeResizeCorner = controlSurface.getActiveResizeCorner();
    const correction = activeResizeCorner && windowController.syncWindowSizeKeepingAnchor
      ? windowController.syncWindowSizeKeepingAnchor(expectedLayout, activeResizeCorner as PetWindowResizeAnchor)
      : windowController.syncWindowSizeKeepingCenter?.(expectedLayout)
        ?? windowController.syncWindowSizeKeepingBottomCenter(expectedLayout);

    void correction.catch(() => {}).then(() => {
      lastAppliedWindowLayout = expectedLayout;
    });
  });

  window.addEventListener('storage', (event) => {
    if (event.key && event.key !== PREFERENCES_KEY) {
      return;
    }

    refreshPreferencesFromStorage();
  });

  window.setInterval(() => {
    void runtime.syncInteractivityFromCursor();
  }, CURSOR_POLL_INTERVAL_MS);
}
