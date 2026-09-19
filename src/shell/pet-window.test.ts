import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getCurrentWindowMock, invokeMock, listenMock } = vi.hoisted(() => ({
  getCurrentWindowMock: vi.fn(),
  invokeMock: vi.fn(),
  listenMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: listenMock,
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: getCurrentWindowMock,
  PhysicalPosition: class PhysicalPosition {
    constructor(
      public x: number,
      public y: number,
    ) {}
  },
  LogicalSize: class LogicalSize {
    constructor(
      public width: number,
      public height: number,
    ) {}
  },
  LogicalPosition: class LogicalPosition {
    constructor(
      public x: number,
      public y: number,
    ) {}
  },
}));

import { createPetWindowController } from './pet-window';

type ScaleChangedEvent = {
  payload: {
    scaleFactor: number;
    size: { width: number; height: number };
  };
};

describe('pet-window', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
    listenMock.mockResolvedValue(() => {});
  });

  it('exits the tauri app when requested from the pet window controller', async () => {
    const close = vi.fn(async () => undefined);
    invokeMock.mockResolvedValue(undefined);

    getCurrentWindowMock.mockReturnValue({
      close,
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.closeWindow();

    expect(invokeMock).toHaveBeenCalledOnce();
    expect(invokeMock).toHaveBeenCalledWith('exit_app');
    expect(close).not.toHaveBeenCalled();
  });

  it('raises the host into the topmost band before focusing it', async () => {
    const calls: string[] = [];
    const setAlwaysOnTop = vi.fn(async () => {
      calls.push('topmost');
    });
    const setFocus = vi.fn(async () => {
      calls.push('focus');
    });

    getCurrentWindowMock.mockReturnValue({
      setAlwaysOnTop,
      setFocus,
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();
    await controller.raiseWindow?.();

    expect(setAlwaysOnTop).toHaveBeenCalledWith(true);
    expect(setFocus).toHaveBeenCalledOnce();
    expect(calls).toEqual(['topmost', 'focus']);
  });

  it('shows the current tauri window when reveal is requested', async () => {
    const show = vi.fn(async () => undefined);
    invokeMock.mockResolvedValue(undefined);

    getCurrentWindowMock.mockReturnValue({
      show,
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.showWindow?.();

    expect(show).toHaveBeenCalledOnce();
    expect(invokeMock).toHaveBeenCalledWith('write_pet_visibility_reason', {
      reason: 'visible',
    });
  });

  it('hides the current tauri window when visual handoff is requested', async () => {
    const hide = vi.fn(async () => undefined);
    invokeMock.mockResolvedValue(undefined);

    getCurrentWindowMock.mockReturnValue({
      hide,
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.hideWindow?.();

    expect(hide).toHaveBeenCalledOnce();
    expect(invokeMock).toHaveBeenCalledWith('write_pet_visibility_reason', {
      reason: 'hidden-by-user',
    });
  });

  it('transiently hides and restores without changing the stored visibility reason', async () => {
    const hide = vi.fn(async () => undefined);
    const show = vi.fn(async () => undefined);
    invokeMock.mockResolvedValue(undefined);

    getCurrentWindowMock.mockReturnValue({
      hide,
      show,
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.hideWindowTransient?.();
    await controller.showWindowTransient?.();

    expect(hide).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledOnce();
    expect(invokeMock).not.toHaveBeenCalledWith('write_pet_visibility_reason', expect.anything());
  });

  it('reads current tauri window visibility for recovery decisions', async () => {
    const isVisible = vi.fn(async () => false);

    getCurrentWindowMock.mockReturnValue({
      isVisible,
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await expect(controller.isWindowVisible?.()).resolves.toBe(false);
    expect(isVisible).toHaveBeenCalledOnce();
  });

  it('listens for native pet visibility changes', async () => {
    const unlisten = vi.fn();
    let visibilityHandler: ((event: { payload: unknown }) => void) | null = null;
    listenMock.mockImplementation(async (_eventName, handler) => {
      visibilityHandler = handler;
      return unlisten;
    });

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();
    const handler = vi.fn();
    const stopListening = await controller.onVisibilityChanged?.(handler);
    const emitNativeVisibilityChanged = (payload: unknown) => {
      expect(visibilityHandler).not.toBeNull();
      const activeHandler = visibilityHandler as (event: { payload: unknown }) => void;
      activeHandler({ payload });
    };

    emitNativeVisibilityChanged({ visible: false, reason: 'hidden-by-user' });
    emitNativeVisibilityChanged({ visible: true, reason: 'visible' });

    expect(listenMock).toHaveBeenCalledWith(
      'z-pet://presence/visibility-changed',
      expect.any(Function),
    );
    expect(handler).toHaveBeenNthCalledWith(1, false, {
      visible: false,
      reason: "hidden-by-user",
    });
    expect(handler).toHaveBeenNthCalledWith(2, true, {
      visible: true,
      reason: "visible",
    });

    stopListening?.();

    expect(unlisten).toHaveBeenCalledOnce();
  });

  it('centers the current tauri window when no saved position can be restored', async () => {
    const center = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      center,
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.centerWindow?.();

    expect(center).toHaveBeenCalledOnce();
  });

  it('persists desktop pet window positions through the tauri window-state command', async () => {
    invokeMock.mockResolvedValue(undefined);
    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.saveWindowOuterPosition?.({ x: 121.4, y: -80.5 });

    expect(invokeMock).toHaveBeenCalledWith('write_pet_window_state', {
      position: { x: 121, y: -80 },
    });
  });

  it('loads sanitized desktop pet window positions from the tauri window-state command', async () => {
    invokeMock.mockResolvedValue({ position: { x: 120.8, y: -90.3 } });
    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await expect(controller.loadSavedWindowOuterPosition?.()).resolves.toEqual({
      x: 121,
      y: -90,
    });
    expect(invokeMock).toHaveBeenCalledWith('read_pet_window_state');
  });

  it('passes actual pet geometry and legacy physical coordinates to native restore and saves the same geometry', async () => {
    getCurrentWindowMock.mockReturnValue({});
    invokeMock.mockResolvedValue({ position: { x: -1840, y: 560 } });
    const controller = createPetWindowController();
    const layout = {
      windowSize: { width: 269, height: 343 },
      subjectFrameOffset: { x: 36, y: 36 },
      subjectFrameSize: { width: 197, height: 271 },
    };
    const legacyPosition = { x: -2600, y: 500 };
    controller.setWindowPlacementLayout?.(layout);
    const position = await controller.loadSavedWindowOuterPosition?.(layout, legacyPosition);
    expect(invokeMock).toHaveBeenCalledWith('read_pet_window_state', { layout, legacyPosition });
    expect(position).toEqual({ x: -1840, y: 560 });
    // The command captures a geometry snapshot, independent of later mutations.
    layout.subjectFrameOffset.x = 72;
    await controller.saveWindowOuterPosition?.(position!);
    expect(invokeMock).toHaveBeenLastCalledWith('write_pet_window_state', {
      position,
      layout: { ...layout, subjectFrameOffset: { x: 36, y: 36 } },
    });
  });

  it('uses the restored target display scale on macOS before the window has moved to that display', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Macintosh' });
    const setPosition = vi.fn(async (_position: { x: number; y: number }) => undefined);
    getCurrentWindowMock.mockReturnValue({ setPosition, scaleFactor: vi.fn(async () => 2) });
    invokeMock.mockResolvedValue({ position: { x: -1400, y: 120 }, scaleFactor: 1 });
    const controller = createPetWindowController();
    const position = await controller.loadSavedWindowOuterPosition?.();
    await controller.setWindowOuterPosition?.(position!);
    expect(setPosition.mock.calls[0][0]).toMatchObject({ x: -1400, y: 120 });
    expect(setPosition.mock.calls[0][0].constructor.name).toBe('LogicalPosition');
    // Subsequent drag / resize calls keep the normal physical coordinate API.
    await controller.setWindowOuterPosition?.({ x: -1200, y: 200 });
    expect(setPosition.mock.calls[1][0].constructor.name).toBe('PhysicalPosition');
  });

  it('expands the window upward while keeping the bottom center anchored', async () => {
    const setSize = vi.fn(async () => undefined);
    const setPosition = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      setSize,
      setPosition,
      outerPosition: vi.fn(async () => ({ x: 300, y: 500 })),
      outerSize: vi.fn(async () => ({ width: 360, height: 480 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.syncWindowSizeKeepingBottomCenter({ width: 420, height: 620 });

    expect(setSize).toHaveBeenCalledOnce();
    expect(setPosition).toHaveBeenCalledOnce();

    const firstCall = setPosition.mock.calls[0] as unknown;
    const position = Array.isArray(firstCall) ? firstCall[0] : undefined;

    expect(position).toBeDefined();
    expect(position).toMatchObject({ x: 270, y: 360 });
  });

  it('resizes the window while keeping the center stable', async () => {
    const setSize = vi.fn(async () => undefined);
    const setPosition = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      setSize,
      setPosition,
      outerPosition: vi.fn(async () => ({ x: 300, y: 500 })),
      outerSize: vi.fn(async () => ({ width: 360, height: 480 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.syncWindowSizeKeepingCenter?.({ width: 420, height: 620 });

    expect(setSize).toHaveBeenCalledOnce();
    expect(setPosition).toHaveBeenCalledOnce();

    const firstCall = setPosition.mock.calls[0] as unknown;
    const position = Array.isArray(firstCall) ? firstCall[0] : undefined;

    expect(position).toBeDefined();
    expect(position).toMatchObject({ x: 270, y: 430 });
  });

  it('schedules position and size together when a centered resize also moves the window', async () => {
    invokeMock.mockRejectedValueOnce(new Error('native frame sync unavailable'));
    let resolvePosition!: () => void;
    const setPosition = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePosition = resolve;
        }),
    );
    const setSize = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      setSize,
      setPosition,
      outerPosition: vi.fn(async () => ({ x: 300, y: 500 })),
      outerSize: vi.fn(async () => ({ width: 360, height: 556 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();
    const resizePromise = controller.syncWindowSizeKeepingCenter?.({
      width: 504,
      height: 480,
    });

    for (let index = 0; index < 4; index += 1) {
      await Promise.resolve();
    }

    expect(setPosition).toHaveBeenCalledOnce();
    expect(setSize).toHaveBeenCalledOnce();

    resolvePosition();
    await resizePromise;
  });

  it('uses the native frame sync command in the tauri runtime when a resize also moves the window', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.stubGlobal('navigator', {
      platform: 'MacIntel',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    });
    invokeMock.mockResolvedValue(undefined);
    const setSize = vi.fn(async () => undefined);
    const setPosition = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      setSize,
      setPosition,
      outerPosition: vi.fn(async () => ({ x: 300, y: 500 })),
      outerSize: vi.fn(async () => ({ width: 360, height: 556 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.syncWindowSizeKeepingCenter?.({
      width: 504,
      height: 480,
    });

    expect(invokeMock).toHaveBeenCalledWith('sync_pet_window_frame', {
      position: { x: 228, y: 538 },
      size: { width: 504, height: 480 },
    });
    expect(setPosition).not.toHaveBeenCalled();
    expect(setSize).not.toHaveBeenCalled();
  });

  it('moves the window for a changed subject offset even when its size is unchanged', async () => {
    const setSize = vi.fn(async () => undefined);
    const setPosition = vi.fn(async () => undefined);
    getCurrentWindowMock.mockReturnValue({
      setSize, setPosition,
      outerPosition: async () => ({ x: -600, y: 400 }),
      outerSize: async () => ({ width: 784, height: 1024 }),
      scaleFactor: async () => 2,
    });
    const controller = createPetWindowController();
    await controller.syncWindowSizeKeepingPoint?.({ width: 392, height: 512 }, {
      current: { x: 36, y: 36 }, next: { x: 72, y: 72 },
    });
    expect(setPosition).toHaveBeenCalledWith(expect.objectContaining({ x: -336, y: 164 }));
  });

  it('can keep the top-left corner anchored while resizing', async () => {
    const setSize = vi.fn(async () => undefined);
    const setPosition = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      setSize,
      setPosition,
      outerPosition: vi.fn(async () => ({ x: 300, y: 500 })),
      outerSize: vi.fn(async () => ({ width: 360, height: 556 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.syncWindowSizeKeepingAnchor?.({ width: 300, height: 420 }, 'top-left');

    expect(setSize).toHaveBeenCalledOnce();
    expect(setPosition).toHaveBeenCalledOnce();

    const firstCall = setPosition.mock.calls[0] as unknown;
    const position = Array.isArray(firstCall) ? firstCall[0] : undefined;

    expect(position).toBeDefined();
    expect(position).toMatchObject({ x: 300, y: 500 });
  });

  it('starts native resize dragging from a mapped corner direction', async () => {
    const startResizeDragging = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      startResizeDragging,
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      outerSize: vi.fn(async () => ({ width: 360, height: 480 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
      onResized: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await expect(controller.startResizing?.('top-left')).resolves.toBe(true);
    await expect(controller.startResizing?.('bottom-right')).resolves.toBe(true);

    expect(startResizeDragging).toHaveBeenNthCalledWith(1, 'NorthWest');
    expect(startResizeDragging).toHaveBeenNthCalledWith(2, 'SouthEast');
  });

  it('can set and clear the minimum logical window size', async () => {
    const setMinSize = vi.fn(async () => undefined);

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      startResizeDragging: vi.fn(async () => undefined),
      setMinSize,
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      outerSize: vi.fn(async () => ({ width: 360, height: 480 })),
      scaleFactor: vi.fn(async () => 1),
      onFocusChanged: vi.fn(async () => () => {}),
      onResized: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await controller.setMinWindowSize?.({ width: 233.6, height: 338.4 });
    await controller.setMinWindowSize?.(null);

    expect(setMinSize).toHaveBeenNthCalledWith(1, expect.objectContaining({ width: 234, height: 338 }));
    expect(setMinSize).toHaveBeenNthCalledWith(2, null);
  });

  it('returns logical outer size for the current window', async () => {
    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      startResizeDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      outerSize: vi.fn(async () => ({ width: 720, height: 960 })),
      scaleFactor: vi.fn(async () => 2),
      onFocusChanged: vi.fn(async () => () => {}),
      onResized: vi.fn(async () => () => {}),
    });

    const controller = createPetWindowController();

    await expect(controller.getWindowOuterSize?.()).resolves.toEqual({ width: 360, height: 480 });
  });

  it('forwards host scale factor change events to the controller handler', async () => {
    const onScaleChanged = vi.fn(async (_handler: (event: ScaleChangedEvent) => void | Promise<void>) => () => {});

    getCurrentWindowMock.mockReturnValue({
      close: vi.fn(async () => undefined),
      setIgnoreCursorEvents: vi.fn(async () => undefined),
      setFocus: vi.fn(async () => undefined),
      startDragging: vi.fn(async () => undefined),
      startResizeDragging: vi.fn(async () => undefined),
      outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
      outerSize: vi.fn(async () => ({ width: 720, height: 960 })),
      scaleFactor: vi.fn(async () => 2),
      onFocusChanged: vi.fn(async () => () => {}),
      onResized: vi.fn(async () => () => {}),
      onScaleChanged,
    });

    const controller = createPetWindowController();
    const handler = vi.fn();

    await controller.onScaleChanged?.(handler);

    const registeredHandler = onScaleChanged.mock.calls[0]?.[0];
    if (!registeredHandler) {
      throw new Error('Expected scale change handler to be registered');
    }
    await registeredHandler?.({ payload: { scaleFactor: 2, size: { width: 720, height: 960 } } });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(2);
  });
});
