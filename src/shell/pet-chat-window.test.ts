// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getByLabelMock,
  showMock,
  setFocusMock,
  webviewWindowConstructorMock,
  webviewWindowInstances,
  recordRendererDiagnosticMock,
} = vi.hoisted(() => ({
  getByLabelMock: vi.fn(),
  showMock: vi.fn(async () => undefined),
  setFocusMock: vi.fn(async () => undefined),
  webviewWindowConstructorMock: vi.fn(),
  webviewWindowInstances: [] as Array<{ once: ReturnType<typeof vi.fn> }>,
  recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class MockWebviewWindow {
    static getByLabel = getByLabelMock;
    once = vi.fn();

    constructor(label: string, options: unknown) {
      webviewWindowConstructorMock(label, options);
      webviewWindowInstances.push(this);
    }
  },
}));

vi.mock('../diagnostics/local-diagnostic-producer', () => ({
  recordRendererDiagnostic: recordRendererDiagnosticMock,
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
    webviewWindowInstances.length = 0;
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

  it('records a low-sensitivity diagnostic before using the browser fallback', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const error = new Error('failed to inspect window');
    getByLabelMock.mockRejectedValue(error);

    await openPetChatWindow();

    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
      surface: 'main',
      category: 'window-open-fallback',
      severity: 'warn',
      message: 'falling back to browser chat window',
      error,
      payload: {
        label: PET_CHAT_WINDOW_LABEL,
        view: 'chat',
      },
    });
    expect(openSpy).toHaveBeenCalledWith(
      'http://localhost:3000/?view=chat',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('records tauri window creation errors with a low-sensitivity payload', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetChatWindow();

    const errorHandler = webviewWindowInstances[0]?.once.mock.calls.find(
      ([eventName]) => eventName === 'tauri://error',
    )?.[1];
    const error = new Error('native create failed');

    errorHandler?.(error);

    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
      surface: 'main',
      category: 'window-create-error',
      severity: 'warn',
      message: 'chat window creation failed',
      error,
      payload: {
        label: PET_CHAT_WINDOW_LABEL,
        view: 'chat',
      },
    });
  });
});
