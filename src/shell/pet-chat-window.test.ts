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

function getPetChatWindowOptions(): unknown {
  const call = webviewWindowConstructorMock.mock.calls.find(
    ([label]) => label === PET_CHAT_WINDOW_LABEL,
  );

  if (!call) {
    throw new Error('Expected pet chat window constructor call');
  }

  return call[1];
}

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
    expect(
      webviewWindowConstructorMock.mock.calls.some(
        ([label]) => label === PET_CHAT_WINDOW_LABEL,
      ),
    ).toBe(false);
  });

  it('creates a centered chat window routed to view=chat', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1440,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    });

    await openPetChatWindow();

    expect(getPetChatWindowOptions()).toMatchObject({
      url: 'http://localhost:3000/?view=chat',
      title: 'z-pet Chat',
      width: 979,
      height: 713,
      minWidth: 800,
      minHeight: 560,
      center: true,
      resizable: true,
      decorations: true,
      titleBarStyle: 'overlay',
      hiddenTitle: true,
      trafficLightPosition: expect.objectContaining({
        x: 16,
        y: 18,
      }),
      transparent: false,
      focus: true,
    });
  });

  it('keeps the chat window slightly below the console size floor on smaller screens', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 980,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 700,
    });

    await openPetChatWindow();

    expect(getPetChatWindowOptions()).toMatchObject({
      width: 800,
      height: 560,
      minWidth: 800,
      minHeight: 560,
    });
  });
});
