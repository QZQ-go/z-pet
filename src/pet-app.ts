import { createPetControlSurface } from './pet-control-surface';
import { createAlphaHitTester, type PetHitTester } from './pet-hit-test';
import { loadPetPreferences } from './pet-preferences';
import { createPetRuntime } from './pet-runtime';
import { renderPetStage } from './pet-stage';
import { createPetState } from './pet-state';
import { createPetWindowController, type PetWindowController } from './pet-window';

interface MountPetAppOptions {
  idleAssetUrl: string;
  workingAssetUrl: string;
  restPhoneAssetUrl: string;
  restTiptoeAssetUrl: string;
  hitTester?: PetHitTester;
  windowController?: PetWindowController;
  storage?: Storage;
}

const CURSOR_POLL_INTERVAL_MS = 100;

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

export function mountPetApp(
  root: HTMLElement,
  {
    idleAssetUrl,
    workingAssetUrl,
    restPhoneAssetUrl,
    restTiptoeAssetUrl,
    hitTester = createAlphaHitTester({ idleAssetUrl, workingAssetUrl, restPhoneAssetUrl, restTiptoeAssetUrl }),
    windowController = createPetWindowController(),
    storage,
  }: MountPetAppOptions,
): void {
  const preferencesStorage = resolveStorage(storage);
  const state = createPetState();
  const initialPetScale = loadPetPreferences(preferencesStorage).petScale;

  root.innerHTML = renderPetStage({
    state,
    idleAssetUrl,
    workingAssetUrl,
    restPhoneAssetUrl,
    restTiptoeAssetUrl,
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
  const image = root.querySelector<HTMLImageElement>('.pet-image');
  const contextMenu = root.querySelector<HTMLElement>('.pet-context-menu');
  const resizeAction = root.querySelector<HTMLElement>('[data-action="resize"]');
  const closeWindowAction = root.querySelector<HTMLElement>('[data-action="close-window"]');
  const resizeOverlay = root.querySelector<HTMLElement>('.pet-resize-overlay');
  const saveResizeAction = root.querySelector<HTMLElement>('[data-action="save-resize"]');
  const cancelResizeAction = root.querySelector<HTMLElement>('[data-action="cancel-resize"]');
  const resizeHandles = Array.from(root.querySelectorAll<HTMLElement>('.pet-resize-handle'));

  if (!stage || !card || !image || !contextMenu || !resizeAction || !closeWindowAction || !resizeOverlay || !saveResizeAction || !cancelResizeAction || resizeHandles.length !== 4) {
    throw new Error('Pet stage failed to mount');
  }

  const mountedImage = image;
  const mountedStage = stage;
  const mountedCard = card;
  const mountedContextMenu = contextMenu;
  const mountedResizeOverlay = resizeOverlay;
  const mountedResizeAction = resizeAction;
  const mountedCloseWindowAction = closeWindowAction;
  const mountedSaveResizeAction = saveResizeAction;
  const mountedCancelResizeAction = cancelResizeAction;
  const mountedResizeHandles = resizeHandles;

  function applyPetScale(scale: number): void {
    root.style.setProperty('--pet-scale', String(scale));
    mountedStage.style.setProperty('--pet-scale', String(scale));
  }

  const runtime = createPetRuntime({
    stage: mountedStage,
    card: mountedCard,
    image: mountedImage,
    controlSurface: {
      hasActivePointerGesture: () => controlSurface.hasActivePointerGesture(),
      isContextMenuOpen: () => controlSurface.isContextMenuOpen(),
      isResizeEditing: () => controlSurface.isResizeEditing(),
      consumeSuppressedClick: () => controlSurface.consumeSuppressedClick(),
      syncPointerProtection: (pointer) => controlSurface.syncPointerProtection(pointer),
    },
    hitTester,
    windowController,
    state,
    assetUrls: {
      idleAssetUrl,
      workingAssetUrl,
      restPhoneAssetUrl,
      restTiptoeAssetUrl,
    },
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
    preferencesStorage,
    windowController,
    applyPetScale,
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
