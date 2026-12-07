import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { currentMonitor, monitorFromPoint, getCurrentWindow, LogicalPosition, LogicalSize, PhysicalPosition } from '@tauri-apps/api/window';
import { isMacOSTauriRuntime, isTauriRuntime } from './runtime-environment';

export interface PhysicalPoint {
  x: number;
  y: number;
}

export interface PhysicalSizeValue {
  width: number;
  height: number;
}

export interface LogicalSizeValue {
  width: number;
  height: number;
}

export interface LogicalPointValue {
  x: number;
  y: number;
}

/** Logical geometry of the pet body, independent of temporary menu padding. */
export interface PetWindowPlacementLayout {
  windowSize: LogicalSizeValue;
  subjectFrameOffset: LogicalPointValue;
  subjectFrameSize: LogicalSizeValue;
}

export type PetWindowResizeAnchor = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
export type PetWindowResizeCorner = Exclude<PetWindowResizeAnchor, 'bottom-center'>;

export interface PetWindowController {
  setInteractive(interactive: boolean): Promise<void>;
  focusWindow(): Promise<void>;
  raiseWindow?(): Promise<void>;
  startDragging(): Promise<void>;
  startResizing?(corner: PetWindowResizeCorner): Promise<boolean>;
  setMinWindowSize?(size: LogicalSizeValue | null): Promise<void>;
  closeWindow(): Promise<void>;
  showWindow?(): Promise<void>;
  hideWindow?(): Promise<void>;
  showWindowTransient?(): Promise<void>;
  hideWindowTransient?(): Promise<void>;
  isWindowVisible?(): Promise<boolean>;
  centerWindow?(): Promise<void>;
  loadSavedWindowOuterPosition?(layout?: PetWindowPlacementLayout, legacyPosition?: PhysicalPoint): Promise<PhysicalPoint | null>;
  setWindowPlacementLayout?(layout: PetWindowPlacementLayout): void;
  setWindowOuterPosition?(position: PhysicalPoint): Promise<void>;
  saveWindowOuterPosition?(position: PhysicalPoint): Promise<void>;
  syncWindowSizeKeepingBottomCenter(size: LogicalSizeValue): Promise<void>;
  syncWindowSizeKeepingCenter?(size: LogicalSizeValue): Promise<void>;
  syncWindowSizeKeepingPoint?(size: LogicalSizeValue, anchor: { current: LogicalPointValue; next?: LogicalPointValue }): Promise<void>;
  syncWindowSizeKeepingAnchor?(size: LogicalSizeValue, anchor: PetWindowResizeAnchor): Promise<void>;
  getWindowOuterSize?(): Promise<LogicalSizeValue | null>;
  getCursorPosition(): Promise<(PhysicalPoint & { space?: 'logical' }) | null>;
  getWindowOuterPosition(): Promise<PhysicalPoint | null>;
  getScaleFactor(options?: { requireNative?: boolean }): Promise<number>;
  /** Monitor work area in physical screen pixels, including negative origins. */
  getWorkAreaAt?(position: PhysicalPoint): Promise<{ position: PhysicalPoint; size: PhysicalSizeValue } | null>;
  onFocusChanged(handler: (focused: boolean) => void | Promise<void>): Promise<() => void>;
  onVisibilityChanged?(handler: (visible: boolean, payload?: PetVisibilityChangedPayload) => void | Promise<void>): Promise<() => void>;
  onMoved?(handler: (position: PhysicalPoint) => void | Promise<void>): Promise<(() => void) | null>;
  onResized?(handler: (size: LogicalSizeValue) => void | Promise<void>): Promise<(() => void) | null>;
  onScaleChanged?(handler: (scaleFactor: number) => void | Promise<void>): Promise<(() => void) | null>;
}

const PET_VISIBILITY_CHANGED_EVENT = 'z-pet://presence/visibility-changed';

export interface PetVisibilityChangedPayload {
  visible?: boolean;
  reason?: unknown;
}

function normalizeVisibilityChangedPayload(payload: unknown): PetVisibilityChangedPayload | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const candidate = payload as PetVisibilityChangedPayload;
  return typeof candidate.visible === 'boolean'
    ? {
        visible: candidate.visible,
        reason: typeof candidate.reason === 'string' ? candidate.reason : undefined,
      }
    : null;
}

function resolveResizeDirection(corner: PetWindowResizeCorner): 'NorthWest' | 'NorthEast' | 'SouthWest' | 'SouthEast' {
  switch (corner) {
    case 'top-left':
      return 'NorthWest';
    case 'top-right':
      return 'NorthEast';
    case 'bottom-left':
      return 'SouthWest';
    case 'bottom-right':
      return 'SouthEast';
  }
}

export function createPetWindowController(): PetWindowController {
  let currentWindow: ReturnType<typeof getCurrentWindow> | null = null;
  let placementLayout: PetWindowPlacementLayout | undefined;
  let pendingRestoredPlacement: { position: PhysicalPoint; scaleFactor: number } | null = null;

  function sanitizePhysicalPoint(value: unknown): PhysicalPoint | null {
    if (typeof value !== 'object' || value === null) {
      return null;
    }

    const candidate = value as Partial<PhysicalPoint>;
    if (
      typeof candidate.x !== 'number' ||
      typeof candidate.y !== 'number' ||
      !Number.isFinite(candidate.x) ||
      !Number.isFinite(candidate.y) ||
      Math.abs(candidate.x) > 100_000 ||
      Math.abs(candidate.y) > 100_000
    ) {
      return null;
    }

    return {
      x: Math.round(candidate.x),
      y: Math.round(candidate.y),
    };
  }

  function resolveNamedAnchorPoint(size: LogicalSizeValue, anchor: PetWindowResizeAnchor): LogicalPointValue {
    switch (anchor) {
      case 'top-right':
        return { x: size.width, y: 0 };
      case 'bottom-left':
        return { x: 0, y: size.height };
      case 'bottom-center':
        return { x: size.width / 2, y: size.height };
      case 'bottom-right':
        return { x: size.width, y: size.height };
      case 'top-left':
        return { x: 0, y: 0 };
    }
  }

  async function resizeWindow(
    size: LogicalSizeValue,
    resolveAnchorPoints: (currentSize: LogicalSizeValue, nextSize: LogicalSizeValue) => {
      current: LogicalPointValue;
      next: LogicalPointValue;
    },
  ): Promise<void> {
    if (!currentWindow) {
      return;
    }

    try {
      const [scaleFactor, outerPosition, outerSize] = await Promise.all([
        currentWindow.scaleFactor(),
        currentWindow.outerPosition(),
        currentWindow.outerSize(),
      ]);
      const currentWidth = outerSize.width / scaleFactor;
      const currentHeight = outerSize.height / scaleFactor;
      const nextWidth = Math.max(1, Math.round(size.width));
      const nextHeight = Math.max(1, Math.round(size.height));
      const currentSize = { width: currentWidth, height: currentHeight };
      const nextSize = { width: nextWidth, height: nextHeight };

      const currentX = outerPosition.x / scaleFactor;
      const currentY = outerPosition.y / scaleFactor;
      const { current: currentAnchor, next: nextAnchor } = resolveAnchorPoints(currentSize, nextSize);
      const nextX = currentX + currentAnchor.x - nextAnchor.x;
      const nextY = currentY + currentAnchor.y - nextAnchor.y;
      const roundedNextX = Math.round(nextX);
      const roundedNextY = Math.round(nextY);
      const roundedCurrentX = Math.round(currentX);
      const roundedCurrentY = Math.round(currentY);
      const positionChanged = roundedNextX !== roundedCurrentX || roundedNextY !== roundedCurrentY;

      if (!positionChanged && nextWidth === Math.round(currentWidth) && nextHeight === Math.round(currentHeight)) {
        return;
      }

      if (positionChanged) {
        const didSyncNativeFrame = await syncWindowFrameNatively({
          position: { x: roundedNextX, y: roundedNextY },
          size: { width: nextWidth, height: nextHeight },
        });

        if (didSyncNativeFrame) {
          return;
        }

        await Promise.all([
          currentWindow.setSize(new LogicalSize(nextWidth, nextHeight)),
          currentWindow.setPosition(new LogicalPosition(roundedNextX, roundedNextY)),
        ]);
        return;
      }

      await currentWindow.setSize(new LogicalSize(nextWidth, nextHeight));
      await currentWindow.setPosition(new LogicalPosition(roundedNextX, roundedNextY));
    } catch (error) {
      logWindowControllerError('sync window size', error);
    }
  }

  function logWindowControllerError(action: string, error: unknown): void {
    if (import.meta.env.DEV) {
      console.debug(`[pet-window] ${action} failed`, error);
    }
  }

  async function writeVisibilityReason(reason: 'visible' | 'hidden-by-user'): Promise<void> {
    try {
      await invoke('write_pet_visibility_reason', { reason });
    } catch (error) {
      logWindowControllerError('sync visibility reason', error);
    }
  }

  function dispatchFallbackVisibilityChange(visible: boolean): void {
    if (typeof window === 'undefined') {
      return;
    }

    window.dispatchEvent(new CustomEvent(PET_VISIBILITY_CHANGED_EVENT, {
      detail: { visible },
    }));
  }

  async function syncWindowFrameNatively(options: {
    position: LogicalPointValue;
    size: LogicalSizeValue;
  }): Promise<boolean> {
    if (!isTauriRuntime() || !isMacOSTauriRuntime()) {
      return false;
    }

    try {
      await invoke('sync_pet_window_frame', {
        position: {
          x: Math.round(options.position.x),
          y: Math.round(options.position.y),
        },
        size: {
          width: Math.max(1, Math.round(options.size.width)),
          height: Math.max(1, Math.round(options.size.height)),
        },
      });
      return true;
    } catch (error) {
      logWindowControllerError('sync native window frame', error);
      return false;
    }
  }

  try {
    currentWindow = getCurrentWindow();
  } catch (error) {
    logWindowControllerError('get current window', error);
    currentWindow = null;
  }

  return {
    getWorkAreaAt: isTauriRuntime() ? async (position) => {
      const monitor = await monitorFromPoint(position.x, position.y) ?? await currentMonitor();
      // Like outerPosition(), both fields returned by Tauri are physical pixels.
      return monitor ? { position: monitor.workArea.position, size: monitor.workArea.size } : null;
    } : undefined,
    async setInteractive(interactive: boolean): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.setIgnoreCursorEvents(!interactive);
      } catch (error) {
        logWindowControllerError('set interactive state', error);
      }
    },
    async focusWindow(): Promise<void> {
      if (!currentWindow) {
        window.focus();
        return;
      }

      try {
        await currentWindow.setFocus();
      } catch (error) {
        logWindowControllerError('focus window', error);
      }
    },
    async raiseWindow(): Promise<void> {
      if (!currentWindow) {
        window.focus();
        return;
      }

      try {
        await currentWindow.setAlwaysOnTop(true);
        await currentWindow.setFocus();
      } catch (error) {
        logWindowControllerError('raise window', error);
      }
    },
    async startDragging(): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.startDragging();
      } catch (error) {
        logWindowControllerError('start dragging', error);
      }
    },
    async startResizing(corner: PetWindowResizeCorner): Promise<boolean> {
      if (!currentWindow) {
        return false;
      }

      try {
        await currentWindow.startResizeDragging(resolveResizeDirection(corner));
        return true;
      } catch (error) {
        logWindowControllerError('start resizing', error);
        return false;
      }
    },
    async setMinWindowSize(size: LogicalSizeValue | null): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.setMinSize(
          size
            ? new LogicalSize(
                Math.max(1, Math.round(size.width)),
                Math.max(1, Math.round(size.height)),
              )
            : null,
        );
      } catch (error) {
        logWindowControllerError('set minimum window size', error);
      }
    },
    async closeWindow(): Promise<void> {
      if (!currentWindow) {
        window.close();
        return;
      }

      try {
        await invoke('exit_app');
      } catch (error) {
        logWindowControllerError('exit app', error);
      }
    },
    async showWindow(): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.show();
        await writeVisibilityReason('visible');
        dispatchFallbackVisibilityChange(true);
      } catch (error) {
        logWindowControllerError('show window', error);
      }
    },
    async hideWindow(): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.hide();
        await writeVisibilityReason('hidden-by-user');
        dispatchFallbackVisibilityChange(false);
      } catch (error) {
        logWindowControllerError('hide window', error);
      }
    },
    async showWindowTransient(): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.show();
        dispatchFallbackVisibilityChange(true);
      } catch (error) {
        logWindowControllerError('transient show window', error);
      }
    },
    async hideWindowTransient(): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.hide();
        dispatchFallbackVisibilityChange(false);
      } catch (error) {
        logWindowControllerError('transient hide window', error);
      }
    },
    async isWindowVisible(): Promise<boolean> {
      if (!currentWindow) {
        return typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
      }

      try {
        return await currentWindow.isVisible();
      } catch (error) {
        logWindowControllerError('check window visibility', error);
        return true;
      }
    },
    async centerWindow(): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        await currentWindow.center();
      } catch (error) {
        logWindowControllerError('center window', error);
      }
    },
    setWindowPlacementLayout(layout): void {
      placementLayout = {
        windowSize: { ...layout.windowSize },
        subjectFrameOffset: { ...layout.subjectFrameOffset },
        subjectFrameSize: { ...layout.subjectFrameSize },
      };
    },
    async loadSavedWindowOuterPosition(layout, legacyPosition): Promise<PhysicalPoint | null> {
      try {
        type RestoreState = { position?: unknown; scaleFactor?: number };
        const state = layout || legacyPosition
          ? await invoke<RestoreState>('read_pet_window_state', { layout, legacyPosition })
          : await invoke<RestoreState>('read_pet_window_state');
        const position = sanitizePhysicalPoint(state.position);
        pendingRestoredPlacement = position && typeof state.scaleFactor === 'number'
          && Number.isFinite(state.scaleFactor) && state.scaleFactor > 0
          ? { position, scaleFactor: state.scaleFactor } : null;
        return position;
      } catch (error) {
        logWindowControllerError('load saved window outer position', error);
        return null;
      }
    },
    async setWindowOuterPosition(position: PhysicalPoint): Promise<void> {
      if (!currentWindow) {
        return;
      }

      try {
        const restored = pendingRestoredPlacement;
        pendingRestoredPlacement = null;
        if (isMacOSTauriRuntime() && restored
          && position.x === restored.position.x && position.y === restored.position.y) {
          await currentWindow.setPosition(new LogicalPosition(
            position.x / restored.scaleFactor, position.y / restored.scaleFactor,
          ));
          return;
        }
        await currentWindow.setPosition(new PhysicalPosition(
          Math.round(position.x),
          Math.round(position.y),
        ));
      } catch (error) {
        logWindowControllerError('set window outer position', error);
      }
    },
    async saveWindowOuterPosition(position: PhysicalPoint): Promise<void> {
      try {
        await invoke('write_pet_window_state', {
          position: {
            x: Math.round(position.x),
            y: Math.round(position.y),
          },
          ...(placementLayout ? { layout: placementLayout } : {}),
        });
      } catch (error) {
        logWindowControllerError('save window outer position', error);
      }
    },
    async syncWindowSizeKeepingBottomCenter(size: LogicalSizeValue): Promise<void> {
      await resizeWindow(size, (currentSize, nextSize) => ({
        current: resolveNamedAnchorPoint(currentSize, 'bottom-center'),
        next: resolveNamedAnchorPoint(nextSize, 'bottom-center'),
      }));
    },
    async syncWindowSizeKeepingCenter(size: LogicalSizeValue): Promise<void> {
      await resizeWindow(size, (currentSize, nextSize) => ({
        current: {
          x: currentSize.width / 2,
          y: currentSize.height / 2,
        },
        next: {
          x: nextSize.width / 2,
          y: nextSize.height / 2,
        },
      }));
    },
    async syncWindowSizeKeepingPoint(size: LogicalSizeValue, anchor: { current: LogicalPointValue; next?: LogicalPointValue }): Promise<void> {
      await resizeWindow(size, () => ({
        current: anchor.current,
        next: anchor.next ?? anchor.current,
      }));
    },
    async syncWindowSizeKeepingAnchor(size: LogicalSizeValue, anchor: PetWindowResizeAnchor): Promise<void> {
      await resizeWindow(size, (currentSize, nextSize) => ({
        current: resolveNamedAnchorPoint(currentSize, anchor),
        next: resolveNamedAnchorPoint(nextSize, anchor),
      }));
    },
    async getWindowOuterSize(): Promise<LogicalSizeValue | null> {
      if (!currentWindow) {
        return {
          width: window.outerWidth,
          height: window.outerHeight,
        };
      }

      try {
        const [outerSize, scaleFactor] = await Promise.all([
          currentWindow.outerSize(),
          currentWindow.scaleFactor(),
        ]);

        return {
          width: outerSize.width / scaleFactor,
          height: outerSize.height / scaleFactor,
        };
      } catch (error) {
        logWindowControllerError('get window outer size', error);
        return null;
      }
    },
    async getCursorPosition() {
      try {
        return isMacOSTauriRuntime()
          ? await invoke<PhysicalPoint & { space?: 'logical' }>('cursor_position', { logical: true })
          : await invoke<PhysicalPoint>('cursor_position');
      } catch (error) {
        logWindowControllerError('get cursor position', error);
        return null;
      }
    },
    async getWindowOuterPosition(): Promise<PhysicalPoint | null> {
      if (!currentWindow) {
        return null;
      }

      try {
        return await currentWindow.outerPosition();
      } catch (error) {
        logWindowControllerError('get window outer position', error);
        return null;
      }
    },
    async getScaleFactor({ requireNative = false } = {}): Promise<number> {
      if (!currentWindow) {
        return window.devicePixelRatio || 1;
      }

      try {
        return await currentWindow.scaleFactor();
      } catch (error) {
        logWindowControllerError('get scale factor', error);
        if (requireNative) throw error;
        return window.devicePixelRatio || 1;
      }
    },
    async onFocusChanged(handler: (focused: boolean) => void | Promise<void>): Promise<() => void> {
      if (!currentWindow) {
        const handleWindowBlur = () => {
          void handler(false);
        };
        const handleWindowFocus = () => {
          void handler(true);
        };

        window.addEventListener('blur', handleWindowBlur);
        window.addEventListener('focus', handleWindowFocus);

        return () => {
          window.removeEventListener('blur', handleWindowBlur);
          window.removeEventListener('focus', handleWindowFocus);
        };
      }

      try {
        return await currentWindow.onFocusChanged(({ payload: focused }) => handler(focused));
      } catch (error) {
        logWindowControllerError('listen for focus changes', error);
        return () => {};
      }
    },
    async onVisibilityChanged(handler: (visible: boolean, payload?: PetVisibilityChangedPayload) => void | Promise<void>): Promise<() => void> {
      if (!currentWindow) {
        const handleFallbackVisibilityChange = (event: Event) => {
          const visible = normalizeVisibilityChangedPayload(
            event instanceof CustomEvent ? event.detail : null,
          );

          if (visible?.visible !== undefined) {
            void handler(visible.visible, visible);
          }
        };

        window.addEventListener(PET_VISIBILITY_CHANGED_EVENT, handleFallbackVisibilityChange);

        return () => {
          window.removeEventListener(PET_VISIBILITY_CHANGED_EVENT, handleFallbackVisibilityChange);
        };
      }

      const unlistenFns: Array<() => void> = [];
      const handleVisibilityPayload = (payload: unknown) => {
        const visible = normalizeVisibilityChangedPayload(payload);

        if (visible?.visible !== undefined) {
          void handler(visible.visible, visible);
        }
      };

      try {
        unlistenFns.push(await listen(PET_VISIBILITY_CHANGED_EVENT, ({ payload }) => {
          handleVisibilityPayload(payload);
        }));
      } catch (error) {
        logWindowControllerError('listen for native visibility changes', error);
      }

      if (typeof window !== 'undefined') {
        const handleFallbackVisibilityChange = (event: Event) => {
          handleVisibilityPayload(event instanceof CustomEvent ? event.detail : null);
        };
        window.addEventListener(PET_VISIBILITY_CHANGED_EVENT, handleFallbackVisibilityChange);
        unlistenFns.push(() => {
          window.removeEventListener(PET_VISIBILITY_CHANGED_EVENT, handleFallbackVisibilityChange);
        });
      }

      return () => {
        for (const unlisten of unlistenFns) {
          unlisten();
        }
      };
    },
    async onMoved(handler: (position: PhysicalPoint) => void | Promise<void>) {
      if (!currentWindow) {
        return null;
      }

      try {
        return await currentWindow.onMoved(({ payload }) => handler({
          x: payload.x,
          y: payload.y,
        }));
      } catch (error) {
        logWindowControllerError('listen for move changes', error);
        return null;
      }
    },
    async onResized(handler: (size: LogicalSizeValue) => void | Promise<void>) {
      if (!currentWindow) {
        return null;
      }

      try {
        const activeWindow = currentWindow;

        return await activeWindow.onResized(async ({ payload }) => {
          const scaleFactor = await activeWindow.scaleFactor();
          await handler({
            width: payload.width / scaleFactor,
            height: payload.height / scaleFactor,
          });
        });
      } catch (error) {
        logWindowControllerError('listen for resize changes', error);
        return null;
      }
    },
    async onScaleChanged(handler: (scaleFactor: number) => void | Promise<void>) {
      if (!currentWindow) {
        return null;
      }

      try {
        return await currentWindow.onScaleChanged(({ payload }) => handler(payload.scaleFactor));
      } catch (error) {
        logWindowControllerError('listen for scale factor changes', error);
        return null;
      }
    },
  };
}
