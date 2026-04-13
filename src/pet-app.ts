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
import { createAlphaHitTester, type PetHitTester } from './pet-hit-test';
import { clampPetScale, loadPetPreferences, MAX_PET_SCALE, MIN_PET_SCALE, PREFERENCES_KEY } from './pet-preferences';
import { createPetRuntime } from './pet-runtime';
import { renderPetStage } from './pet-stage';
import { createPetState, type PetMode } from './pet-state';
import {
  createPetWindowController,
  type LogicalPointValue,
  type LogicalSizeValue,
  type PetWindowController,
  type PetWindowResizeAnchor,
} from './pet-window';
import {
  DEFAULT_PET_VISUAL_GEOMETRY,
  loadPetVisualGeometry,
  resolveContainedImageRect,
  type PetVisualBounds,
  type PetVisualGeometry,
} from './pet-geometry';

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
const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX = 44;
const PET_WINDOW_HORIZONTAL_MARGIN_PX = PET_WINDOW_BASE_WIDTH_PX - PET_STAGE_BASE_WIDTH_PX;
const PET_WINDOW_TOP_MARGIN_PX = PET_WINDOW_BASE_HEIGHT_PX - PET_STAGE_BASE_HEIGHT_PX;

interface PetLayoutState {
  petScale: number;
  isEditing: boolean;
}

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
  const scaledHorizontalMargin = PET_WINDOW_HORIZONTAL_MARGIN_PX * petScale;
  const scaledTopMargin = PET_WINDOW_TOP_MARGIN_PX * petScale;
  const scaledResizeEditTopClearance = isEditing
    ? Math.max(PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX, Math.round(PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX * petScale))
    : 0;

  return {
    width: Math.round((PET_STAGE_BASE_WIDTH_PX * petScale) + scaledHorizontalMargin),
    height: Math.round(
      (PET_STAGE_BASE_HEIGHT_PX * petScale)
        + scaledTopMargin
        + scaledResizeEditTopClearance,
    ),
  };
}

function resolveStageLogicalSize(petScale: number): LogicalSizeValue {
  return {
    width: PET_STAGE_BASE_WIDTH_PX * petScale,
    height: PET_STAGE_BASE_HEIGHT_PX * petScale,
  };
}

function resolveStageOrigin(layout: LogicalSizeValue, petScale: number): LogicalPointValue {
  const stageSize = resolveStageLogicalSize(petScale);

  return {
    x: (layout.width - stageSize.width) / 2,
    y: layout.height - stageSize.height,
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

function resolveAnchorRatios(bounds: PetVisualBounds, activeResizeCorner: ResizeCorner | null): { x: number; y: number } {
  switch (activeResizeCorner) {
    case 'top-left':
      return { x: bounds.right, y: bounds.bottom };
    case 'top-right':
      return { x: bounds.left, y: bounds.bottom };
    case 'bottom-left':
      return { x: bounds.right, y: bounds.top };
    case 'bottom-right':
      return { x: bounds.left, y: bounds.top };
    default:
      return {
        x: (bounds.left + bounds.right) / 2,
        y: bounds.bottom,
      };
  }
}

function resolveWindowAnchorPoint(
  layout: LogicalSizeValue,
  petScale: number,
  geometry: PetVisualGeometry,
  activeResizeCorner: ResizeCorner | null,
): LogicalPointValue {
  const stageSize = resolveStageLogicalSize(petScale);
  const stageOrigin = resolveStageOrigin(layout, petScale);
  const anchorRatios = resolveAnchorRatios(geometry.bounds, activeResizeCorner);
  const renderedImageRect = resolveContainedImageRect(stageSize, geometry.imageSize);

  return {
    x: stageOrigin.x + renderedImageRect.left + (renderedImageRect.width * anchorRatios.x),
    y: stageOrigin.y + renderedImageRect.top + (renderedImageRect.height * anchorRatios.y),
  };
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
  let currentVisualGeometry: PetVisualGeometry = {
    bounds: { ...DEFAULT_PET_VISUAL_GEOMETRY.bounds },
    imageSize: { ...DEFAULT_PET_VISUAL_GEOMETRY.imageSize },
  };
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
  let pendingWindowLayoutRequest: {
    size: LogicalSizeValue;
    anchorPoint: { current: LogicalPointValue; next: LogicalPointValue } | null;
    fallbackAnchor: PetWindowResizeAnchor;
  } | null = null;
  let activeWindowLayoutSync: Promise<void> | null = null;

  function applyPetScale(scale: number): void {
    currentPetScale = scale;
    root.style.setProperty('--pet-scale', String(scale));
    mountedStage.style.setProperty('--pet-scale', String(scale));
  }

  function applyVisualGeometry(geometry: PetVisualGeometry): void {
    currentVisualGeometry = geometry;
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

  function flushWindowLayoutSync(): void {
    if (activeWindowLayoutSync || !pendingWindowLayoutRequest) {
      return;
    }

    const nextRequest = pendingWindowLayoutRequest;
    pendingWindowLayoutRequest = null;
    const nextLayout = nextRequest.size;

    if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
      flushWindowLayoutSync();
      return;
    }

    activeWindowLayoutSync = (
      nextRequest.anchorPoint && windowController.syncWindowSizeKeepingPoint
        ? windowController.syncWindowSizeKeepingPoint(nextLayout, nextRequest.anchorPoint)
        : windowController.syncWindowSizeKeepingAnchor
          ? windowController.syncWindowSizeKeepingAnchor(nextLayout, nextRequest.fallbackAnchor)
          : windowController.syncWindowSizeKeepingBottomCenter(nextLayout)
    )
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
    previousPetScale,
    isEditing,
    wasEditing,
    activeResizeCorner,
  }: {
    petScale: number;
    previousPetScale: number;
    isEditing: boolean;
    wasEditing: boolean;
    activeResizeCorner: ResizeCorner | null;
  }): void {
    const previousState: PetLayoutState = {
      petScale: previousPetScale,
      isEditing: wasEditing,
    };
    const nextState: PetLayoutState = {
      petScale,
      isEditing,
    };
    const nextLayout = resolvePetWindowLayout(nextState.petScale, nextState.isEditing);
    const previousLayout = resolvePetWindowLayout(previousState.petScale, previousState.isEditing);
    const effectiveResizeCorner = nextState.isEditing ? activeResizeCorner : null;
    const fallbackAnchor = resolveResizeWindowAnchor(activeResizeCorner, isEditing);
    const anchorPoint = {
      current: resolveWindowAnchorPoint(previousLayout, previousState.petScale, currentVisualGeometry, effectiveResizeCorner),
      next: resolveWindowAnchorPoint(nextLayout, nextState.petScale, currentVisualGeometry, effectiveResizeCorner),
    };

    if (
      areLogicalSizesEqual(pendingWindowLayoutRequest?.size ?? null, nextLayout)
      || areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)
    ) {
      return;
    }

    pendingWindowLayoutRequest = {
      size: nextLayout,
      anchorPoint,
      fallbackAnchor,
    };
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
      const previousPetScale = currentPetScale;
      applyPetScale(nextScale);
      syncWindowLayout({
        petScale: nextScale,
        previousPetScale,
        isEditing: false,
        wasEditing: false,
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
