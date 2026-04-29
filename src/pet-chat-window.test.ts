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

import { openPetChatWindow, PET_CHAT_WINDOW_LABEL } from './pet-chat-window';

describe('pet-chat-window', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('focuses an existing chat window when one is already open', async () => {
    getByLabelMock.mockResolvedValue({
      show: showMock,
      setFocus: setFocusMock,
    });

    await openPetChatWindow();

    expect(getByLabelMock).toHaveBeenCalledWith(PET_CHAT_WINDOW_LABEL);
    expect(showMock).toHaveBeenCalledOnce();
    expect(setFocusMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
  });

  it('creates a centered chat window routed to view=chat', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetChatWindow();

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[0]).toBe(PET_CHAT_WINDOW_LABEL);
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      url: 'http://localhost:3000/?view=chat',
      title: 'z-pet Chat',
      width: 520,
      height: 720,
      minWidth: 420,
      minHeight: 560,
      center: true,
      resizable: true,
      decorations: true,
      transparent: false,
      focus: true,
    });
  });
});
