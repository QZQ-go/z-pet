// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getByLabelMock,
  emitMock,
  showMock,
  setFocusMock,
  closeMock,
  invokeMock,
  webviewWindowConstructorMock,
  webviewWindowInstances,
  recordRendererDiagnosticMock,
} = vi.hoisted(() => ({
  getByLabelMock: vi.fn(),
  emitMock: vi.fn(async () => undefined),
  showMock: vi.fn(async () => undefined),
  setFocusMock: vi.fn(async () => undefined),
  closeMock: vi.fn(async () => undefined),
  invokeMock: vi.fn(async () => undefined),
  webviewWindowConstructorMock: vi.fn(),
  webviewWindowInstances: [] as Array<{ once: ReturnType<typeof vi.fn> }>,
  recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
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

import { openPetConsoleWindow, PET_CONSOLE_WINDOW_LABEL } from './pet-console-window';
import { closePetConsoleWindow, isPetConsoleWindowOpen } from './pet-console-window';

describe('pet-console-window', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    webviewWindowInstances.length = 0;
    invokeMock.mockResolvedValue(undefined);
    document.body.innerHTML = '<div id="app" data-os="mac"></div>';
  });

  it('focuses an existing console window when one is already open', async () => {
    getByLabelMock.mockResolvedValue({
      emit: emitMock,
      show: showMock,
      setFocus: setFocusMock,
      close: closeMock,
    });

    await openPetConsoleWindow();

    expect(getByLabelMock).toHaveBeenCalledWith(PET_CONSOLE_WINDOW_LABEL);
    expect(showMock).toHaveBeenCalledOnce();
    expect(setFocusMock).toHaveBeenCalledOnce();
    expect(emitMock).not.toHaveBeenCalled();
    expect(invokeMock).toHaveBeenCalledWith('refresh_system_presence_menu');
    expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
  });

  it('asks an existing console window to switch to a requested section before focusing it', async () => {
    getByLabelMock.mockResolvedValue({
      emit: emitMock,
      show: showMock,
      setFocus: setFocusMock,
      close: closeMock,
    });

    await openPetConsoleWindow({ section: 'ai' });

    expect(emitMock).toHaveBeenCalledWith('pet-console:navigate-section', {
      section: 'ai',
    });
    expect(showMock).toHaveBeenCalledOnce();
    expect(setFocusMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
  });

  it('creates the console window when it does not exist yet', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 1440,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 900,
    });

    await openPetConsoleWindow();

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[0]).toBe(PET_CONSOLE_WINDOW_LABEL);
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      title: 'z-pet Control Console',
      url: 'http://localhost:3000/?view=console&section=general',
      width: 1180,
      height: 720,
      minWidth: 960,
      minHeight: 600,
      center: true,
      decorations: true,
      titleBarStyle: 'overlay',
      hiddenTitle: true,
      dragDropEnabled: false,
      transparent: false,
      trafficLightPosition: expect.objectContaining({
        x: 16,
        y: 18,
      }),
    });
  });

  it('uses custom Windows chrome without macOS titlebar options', async () => {
    document.querySelector<HTMLElement>('#app')?.setAttribute('data-os', 'windows');
    getByLabelMock.mockResolvedValue(null);

    await openPetConsoleWindow();

    const options = webviewWindowConstructorMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(options).toMatchObject({ decorations: false, shadow: true });
    expect(options).not.toHaveProperty('titleBarStyle');
    expect(options).not.toHaveProperty('hiddenTitle');
    expect(options).not.toHaveProperty('trafficLightPosition');
  });

  it('keeps the console window within smaller screens without falling below the minimum size', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 980,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 700,
    });

    await openPetConsoleWindow();

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      width: 960,
      height: 600,
      minWidth: 960,
      minHeight: 600,
    });
  });

  it('keeps the initial console window below a full workspace size on high-resolution displays', async () => {
    getByLabelMock.mockResolvedValue(null);

    Object.defineProperty(window.screen, 'availWidth', {
      configurable: true,
      value: 2560,
    });
    Object.defineProperty(window.screen, 'availHeight', {
      configurable: true,
      value: 1440,
    });

    await openPetConsoleWindow();

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      width: 1180,
      height: 720,
      minWidth: 960,
      minHeight: 600,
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

  it('supports opening the console directly to the pet-traits section', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetConsoleWindow({ section: 'traits' });

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      url: 'http://localhost:3000/?view=console&section=traits',
    });
  });

  it('supports opening the console directly to first-run AI setup', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetConsoleWindow({ section: 'ai', aiSetup: 'first-run' });

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      url: 'http://localhost:3000/?view=console&section=ai&aiSetup=first-run',
    });
  });

  it('supports opening the console directly to the pet-suite section', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetConsoleWindow({ section: 'suite' });

    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
      url: 'http://localhost:3000/?view=console&section=suite',
    });
  });

  it('records a low-sensitivity diagnostic before using the browser fallback', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const error = new Error('failed to inspect window');
    getByLabelMock.mockRejectedValue(error);

    await openPetConsoleWindow({ section: 'ai' });

    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
      surface: 'main',
      category: 'window-open-fallback',
      severity: 'warn',
      message: 'falling back to browser console window',
      error,
      payload: {
        label: PET_CONSOLE_WINDOW_LABEL,
        view: 'console',
        section: 'ai',
      },
    });
    expect(openSpy).toHaveBeenCalledWith(
      'http://localhost:3000/?view=console&section=ai',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('records tauri window creation errors with a low-sensitivity payload', async () => {
    getByLabelMock.mockResolvedValue(null);

    await openPetConsoleWindow({ section: 'suite' });

    const errorHandler = webviewWindowInstances[0]?.once.mock.calls.find(
      ([eventName]) => eventName === 'tauri://error',
    )?.[1];
    const error = new Error('native create failed');

    errorHandler?.(error);

    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
      surface: 'main',
      category: 'window-create-error',
      severity: 'warn',
      message: 'console window creation failed',
      error,
      payload: {
        label: PET_CONSOLE_WINDOW_LABEL,
        view: 'console',
        section: 'suite',
      },
    });
  });

  it('reports whether the console window is open', async () => {
    getByLabelMock.mockResolvedValue({
      emit: emitMock,
      show: showMock,
      setFocus: setFocusMock,
      close: closeMock,
    });

    await expect(isPetConsoleWindowOpen()).resolves.toBe(true);

    getByLabelMock.mockResolvedValue(null);

    await expect(isPetConsoleWindowOpen()).resolves.toBe(false);
  });

  it('closes an existing console window and refreshes the system presence menu', async () => {
    getByLabelMock.mockResolvedValue({
      emit: emitMock,
      show: showMock,
      setFocus: setFocusMock,
      close: closeMock,
    });

    await closePetConsoleWindow();

    expect(closeMock).toHaveBeenCalledOnce();
    expect(invokeMock).toHaveBeenCalledWith('refresh_system_presence_menu');
  });

  it('records a low-sensitivity diagnostic when closing the console window fails', async () => {
    const error = new Error('native close failed');
    getByLabelMock.mockResolvedValue({
      emit: emitMock,
      show: showMock,
      setFocus: setFocusMock,
      close: vi.fn(async () => {
        throw error;
      }),
    });

    await closePetConsoleWindow();

    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
      surface: 'main',
      category: 'window-close-fallback',
      severity: 'warn',
      message: 'console window close failed',
      error,
      payload: {
        label: PET_CONSOLE_WINDOW_LABEL,
        view: 'console',
      },
    });
  });
});
