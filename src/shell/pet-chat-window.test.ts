// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getByLabelMock,
  invokeMock,
  showMock,
  setFocusMock,
  webviewWindowConstructorMock,
  webviewWindowInstances,
  recordRendererDiagnosticMock,
  beginHandoffMock,
  createHandoffIdMock,
} = vi.hoisted(() => ({
  getByLabelMock: vi.fn(),
  invokeMock: vi.fn(async () => undefined),
  showMock: vi.fn(async () => undefined),
  setFocusMock: vi.fn(async () => undefined),
  webviewWindowConstructorMock: vi.fn(),
	  webviewWindowInstances: [] as Array<{ once: ReturnType<typeof vi.fn> }>,
  recordRendererDiagnosticMock: vi.fn(),
  beginHandoffMock: vi.fn(async () => ({
    handoffId: "handoff-1",
    state: "chatDocking" as const,
  })),
  createHandoffIdMock: vi.fn(() => "handoff-1"),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class MockWebviewWindow {
    static getByLabel = getByLabelMock;
	    once = vi.fn(async () => vi.fn());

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
    createHandoffIdMock.mockReturnValue("handoff-1");
    document.body.innerHTML = '<div id="app" data-os="mac"></div>';
  });

  it('focuses an existing chat window when one is already open', async () => {
	    const existingWindow = {
	      show: showMock,
	      setFocus: setFocusMock,
	      once: vi.fn(async () => vi.fn()),
	    };
    getByLabelMock.mockResolvedValue(existingWindow);

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

    expect(getByLabelMock).toHaveBeenCalledWith(PET_CHAT_WINDOW_LABEL);
    expect(showMock).toHaveBeenCalledOnce();
    expect(setFocusMock).toHaveBeenCalledOnce();
    expect(beginHandoffMock).toHaveBeenCalledWith({
      handoffId: "handoff-1",
      chatWindow: existingWindow,
    });
    expect(invokeMock).toHaveBeenCalledWith("refresh_system_presence_menu");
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

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

    expect(getPetChatWindowOptions()).toMatchObject({
      url: 'http://localhost:3000/?view=chat&chatLayout=rail-stage&handoffId=handoff-1',
      title: 'z-pet Chat',
      width: 1040,
      height: 640,
      minWidth: 760,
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
    expect(beginHandoffMock).toHaveBeenCalledWith({
      handoffId: "handoff-1",
      chatWindow: webviewWindowInstances[0],
    });
    expect(invokeMock).toHaveBeenCalledWith("refresh_system_presence_menu");
  });

  it('uses custom Windows chrome without macOS titlebar options', async () => {
    document.querySelector<HTMLElement>('#app')?.setAttribute('data-os', 'windows');
    getByLabelMock.mockResolvedValue(null);

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

    const options = getPetChatWindowOptions() as Record<string, unknown>;
    expect(options).toMatchObject({ decorations: false, shadow: true });
    expect(options).not.toHaveProperty('titleBarStyle');
    expect(options).not.toHaveProperty('hiddenTitle');
    expect(options).not.toHaveProperty('trafficLightPosition');
  });

  it('keeps the chat window within smaller screens without falling below the minimum size', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 980,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 700,
    });

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

    expect(getPetChatWindowOptions()).toMatchObject({
      width: 902,
      height: 560,
      minWidth: 760,
      minHeight: 560,
    });
  });

  it('keeps short-screen chat windows at the raised stage-fit minimum height', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 900,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 580,
    });

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

    expect(getPetChatWindowOptions()).toMatchObject({
      width: 828,
      height: 560,
      minWidth: 760,
      minHeight: 560,
    });
  });

  it('keeps the initial chat window below a full workspace size on high-resolution displays', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 2560,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1440,
    });

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

    expect(getPetChatWindowOptions()).toMatchObject({
      width: 1040,
      height: 640,
      minWidth: 760,
      minHeight: 560,
    });
  });

  it('records a low-sensitivity diagnostic before using the browser fallback', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const error = new Error('failed to inspect window');
    getByLabelMock.mockRejectedValue(error);

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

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
      'http://localhost:3000/?view=chat&chatLayout=rail-stage',
      '_blank',
      'noopener,noreferrer',
    );
    expect(beginHandoffMock).not.toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalledWith("refresh_system_presence_menu");
  });

  it('records tauri window creation errors with a low-sensitivity payload', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });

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
