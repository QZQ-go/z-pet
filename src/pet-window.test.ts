import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getCurrentWindowMock } = vi.hoisted(() => ({
  getCurrentWindowMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: getCurrentWindowMock,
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

describe('pet-window', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('closes the current tauri window when requested', async () => {
    const close = vi.fn(async () => undefined);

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

    expect(close).toHaveBeenCalledOnce();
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
});
