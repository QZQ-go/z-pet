import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getCurrentWindowMock } = vi.hoisted(() => ({
  getCurrentWindowMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: getCurrentWindowMock,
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
});
