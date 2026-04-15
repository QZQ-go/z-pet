// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getByLabelMock,
  showMock,
  setFocusMock,
  webviewWindowConstructorMock,
} = vi.hoisted(() => ({
  getByLabelMock: vi.fn(),
  showMock: vi.fn(async () => undefined),
  setFocusMock: vi.fn(async () => undefined),
  webviewWindowConstructorMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class MockWebviewWindow {
    static getByLabel = getByLabelMock;
    once = vi.fn();

    constructor(label: string, options: unknown) {
      webviewWindowConstructorMock(label, options);
    }
  },
}));

import { openPetConsoleWindow, PET_CONSOLE_WINDOW_LABEL } from './pet-console-window';

describe('pet-console-window', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('focuses an existing console window when one is already open', async () => {
    getByLabelMock.mockResolvedValue({
      show: showMock,
      setFocus: setFocusMock,
    });

    await openPetConsoleWindow();

    expect(getByLabelMock).toHaveBeenCalledWith(PET_CONSOLE_WINDOW_LABEL);
    expect(showMock).toHaveBeenCalledOnce();
    expect(setFocusMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
  });

  it('creates the console window when it does not exist yet', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetConsoleWindow();

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[0]).toBe(PET_CONSOLE_WINDOW_LABEL);
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      title: 'z-pet Control Console',
      width: 1120,
      height: 760,
      center: true,
    });
  });

  it('opens the console directly to a requested section', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetConsoleWindow({ section: 'gallery' });

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      url: 'http://localhost:3000/?view=console&section=gallery',
    });
  });
});
