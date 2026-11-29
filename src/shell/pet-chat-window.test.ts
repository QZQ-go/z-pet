// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  listenMock,
  webviewEmitMock,
  windowCreationMockState,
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
  listenMock: vi.fn(async (_eventName: string, _handler: (event: { payload: unknown }) => void) => vi.fn()),
  webviewEmitMock: vi.fn(async (_eventName: string, _payload: unknown) => undefined),
  windowCreationMockState: { automaticCreated: true },
}));

vi.mock('@tauri-apps/api/event', () => ({ listen: listenMock }));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class MockWebviewWindow {
    static getByLabel = getByLabelMock;
		once = vi.fn(async (eventName: string, handler: (event?: unknown) => void) => {
			if (eventName === 'tauri://created' && windowCreationMockState.automaticCreated) {
				queueMicrotask(() => handler());
			}
			return vi.fn();
		});
		show = showMock;
		setFocus = setFocusMock;
		emit = webviewEmitMock;

    constructor(label: string, options: unknown) {
      webviewWindowConstructorMock(label, options);
      webviewWindowInstances.push(this);
    }
  },
}));

vi.mock('../diagnostics/local-diagnostic-producer', () => ({
  recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

import { closePetChatWindow, openPetChatWindow, PET_CHAT_WINDOW_LABEL } from './pet-chat-window';
import {
  PET_CHAT_CONNECTION_INTENT_EVENT,
  PET_CHAT_CONNECTION_READY_EVENT,
  PET_CHAT_CONNECTION_RECEIVED_EVENT,
} from '../chat/pet-chat-connection-intent';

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
    windowCreationMockState.automaticCreated = true;
    createHandoffIdMock.mockReturnValue("handoff-1");
    listenMock.mockResolvedValue(vi.fn());
    document.body.innerHTML = '<div id="app" data-os="mac"></div>';
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    webviewWindowInstances.forEach((instance) => {
      const createdHandler = instance.once.mock.calls.find(([eventName]) => eventName === 'tauri://created')?.[1];
      createdHandler?.();
    });
    vi.useRealTimers();
  });

  it('routes close to the host and reuses the retained chat only after stage handoff', async () => {
    let visible = true;
    const existingWindow = {
      close: vi.fn(async () => { visible = false; }),
      isVisible: vi.fn(async () => visible),
      show: vi.fn(async () => { visible = true; }),
      setFocus: setFocusMock,
    };
    getByLabelMock.mockResolvedValue(existingWindow);
    const beginHandoff = vi.fn(async ({ revealRetainedWindow }: { revealRetainedWindow?: () => Promise<void> }) => {
      expect(visible).toBe(false);
      await revealRetainedWindow?.();
      return { handoffId: 'retained', state: 'chatDocked' as const };
    });

    await closePetChatWindow();
    expect(existingWindow.close).toHaveBeenCalledOnce();
    expect(visible).toBe(false);
    await openPetChatWindow({ handoffController: { beginHandoff } });
    expect(beginHandoff).toHaveBeenCalledOnce();
    expect(existingWindow.show).toHaveBeenCalledOnce();
    expect(setFocusMock).toHaveBeenCalledOnce();
    expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
    expect(visible).toBe(true);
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

  it('passes the same non-sensitive connection intent in a new window URL and browser fallback', async () => {
    const connectionIntent = { intentId: 'intent-account-b', configurationId: 'account-b', modelId: 'b-2' };
    getByLabelMock.mockResolvedValue(null);
    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
      connectionIntent,
    });
    const url = new URL((getPetChatWindowOptions() as { url: string }).url);
    expect(url.searchParams.get('connectionIntentId')).toBe(connectionIntent.intentId);
    expect(url.searchParams.get('configurationId')).toBe(connectionIntent.configurationId);
    expect(url.searchParams.get('modelId')).toBe(connectionIntent.modelId);

    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    getByLabelMock.mockRejectedValue(new Error('browser fallback'));
    await openPetChatWindow({ connectionIntent });
    const fallbackUrl = new URL(openSpy.mock.calls[openSpy.mock.calls.length - 1]?.[0] as string);
    expect(fallbackUrl.searchParams.get('connectionIntentId')).toBe(connectionIntent.intentId);
    expect(fallbackUrl.searchParams.get('configurationId')).toBe(connectionIntent.configurationId);
    expect(fallbackUrl.searchParams.get('modelId')).toBe(connectionIntent.modelId);
  });

  it('creates a model-scoped intent from window options', async () => {
    getByLabelMock.mockResolvedValue(null);
    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
      configurationId: 'account-b',
      modelId: 'b-2',
    });
    const url = new URL((getPetChatWindowOptions() as { url: string }).url);
    expect(url.searchParams.get('configurationId')).toBe('account-b');
    expect(url.searchParams.get('modelId')).toBe('b-2');
    expect(url.searchParams.get('connectionIntentId')).toBeTruthy();
  });

  it('delivers a stable intent to an existing window and resends when a delayed view becomes ready', async () => {
    vi.useFakeTimers();
    const emit = vi.fn(async () => undefined);
    const connectionIntent = { intentId: 'intent-account-b', configurationId: 'account-b', modelId: 'b-2' };
    const existingWindow = { show: showMock, setFocus: setFocusMock, emit, once: vi.fn(async () => vi.fn()) };
    getByLabelMock.mockResolvedValue(existingWindow);

    const opening = openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
      connectionIntent,
    });
    await vi.advanceTimersByTimeAsync(400);
    expect(emit).toHaveBeenCalledWith(PET_CHAT_CONNECTION_INTENT_EVENT, connectionIntent);
    const readyListener = listenMock.mock.calls.find(([eventName]) => eventName === PET_CHAT_CONNECTION_READY_EVENT)?.[1] as
      ((event: { payload: { windowLabel: string } }) => void) | undefined;
    expect(readyListener).toBeTypeOf('function');
    const sendsBeforeReady = emit.mock.calls.length;
    readyListener?.({ payload: { windowLabel: 'pet-chat' } });
    expect(emit).toHaveBeenCalledTimes(sendsBeforeReady + 1);
    expect(emit).toHaveBeenLastCalledWith(PET_CHAT_CONNECTION_INTENT_EVENT, connectionIntent);
    const receiptListener = listenMock.mock.calls.find(([eventName]) => eventName === PET_CHAT_CONNECTION_RECEIVED_EVENT)?.[1] as
      ((event: { payload: { intentId: string } }) => void) | undefined;
    receiptListener?.({ payload: { intentId: connectionIntent.intentId } });
    await opening;
  });

  it('drops a superseded send when rapid clicks target different connections', async () => {
    vi.useFakeTimers();
    const emit = vi.fn(async () => undefined);
    getByLabelMock.mockResolvedValue({ show: showMock, setFocus: setFocusMock, emit, once: vi.fn(async () => vi.fn()) });
    const openOptions = { handoffController: { beginHandoff: beginHandoffMock }, createHandoffId: createHandoffIdMock };
    const openingA = openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'intent-a', configurationId: 'account-a' } });
    await vi.advanceTimersByTimeAsync(1);
    const openingB = openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'intent-b', configurationId: 'account-b' } });
    await vi.advanceTimersByTimeAsync(400);
    const readinessHandlers = listenMock.mock.calls
      .filter(([eventName]) => eventName === PET_CHAT_CONNECTION_READY_EVENT)
      .map(([, handler]) => handler as (event: { payload: { windowLabel: string } }) => void);
    const sendsBeforeReady = emit.mock.calls.length;
    readinessHandlers.forEach((handler) => handler({ payload: { windowLabel: 'pet-chat' } }));
    expect(emit).toHaveBeenCalledTimes(sendsBeforeReady + 1);
    expect(emit).toHaveBeenLastCalledWith(PET_CHAT_CONNECTION_INTENT_EVENT, { intentId: 'intent-b', configurationId: 'account-b' });
    const receiptListeners = listenMock.mock.calls
      .filter(([eventName]) => eventName === PET_CHAT_CONNECTION_RECEIVED_EVENT)
      .map(([, handler]) => handler as (event: { payload: { intentId: string } }) => void);
    receiptListeners.forEach((handler) => handler({ payload: { intentId: 'intent-b' } }));
    await Promise.all([openingA, openingB]);
  });

  it('shares one native creation for concurrent cold A/B clicks and delivers B without waiting for A handoff', async () => {
    vi.useFakeTimers();
    windowCreationMockState.automaticCreated = false;
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    let completeFirstHandoff!: () => void;
    let firstHandoffCompleted = false;
    const firstHandoff = new Promise<void>((resolve) => { completeFirstHandoff = resolve; });
    beginHandoffMock.mockImplementationOnce(async () => {
      await firstHandoff;
      firstHandoffCompleted = true;
      return { handoffId: 'handoff-1', state: 'chatDocking' as const };
    });
    getByLabelMock.mockResolvedValue(null);
    const openOptions = { handoffController: { beginHandoff: beginHandoffMock }, createHandoffId: createHandoffIdMock };
    const openingA = openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'cold-a', configurationId: 'account-a' } });
    const openingB = openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'cold-b', configurationId: 'account-b' } });
    await vi.advanceTimersByTimeAsync(1);
    expect(getByLabelMock).toHaveBeenCalledTimes(2);
    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewEmitMock).not.toHaveBeenCalled();
    const initialUrl = new URL((getPetChatWindowOptions() as { url: string }).url);
    expect(initialUrl.searchParams.get('connectionIntentId')).toBe('cold-b');
    expect(initialUrl.searchParams.get('configurationId')).toBe('account-b');

    const createdHandler = webviewWindowInstances[0].once.mock.calls.find(([eventName]) => eventName === 'tauri://created')?.[1];
    createdHandler?.();
    await vi.advanceTimersByTimeAsync(1);
    expect(webviewEmitMock).toHaveBeenCalledWith(PET_CHAT_CONNECTION_INTENT_EVENT, { intentId: 'cold-b', configurationId: 'account-b' });
    expect(firstHandoffCompleted).toBe(false);
    const receiptListener = listenMock.mock.calls.find(([eventName]) => eventName === PET_CHAT_CONNECTION_RECEIVED_EVENT)?.[1] as
      ((event: { payload: { intentId: string } }) => void) | undefined;
    receiptListener?.({ payload: { intentId: 'cold-b' } });
    await vi.advanceTimersByTimeAsync(100);
    await openingB;
    expect(firstHandoffCompleted).toBe(false);
    expect(openSpy).not.toHaveBeenCalled();
    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    completeFirstHandoff();
    await openingA;
  });

  it('does not open an old A fallback when its late inspection failure arrives after a newer B open', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    let failFirstInspection!: (error: Error) => void;
    const firstInspection = new Promise<null>((_, reject) => { failFirstInspection = reject; });
    getByLabelMock.mockReturnValueOnce(firstInspection).mockResolvedValue(null);
    const openOptions = { handoffController: { beginHandoff: beginHandoffMock }, createHandoffId: createHandoffIdMock };
    const openingA = openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'cold-a', configurationId: 'account-a' } });
    await openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'cold-b', configurationId: 'account-b' } });
    failFirstInspection(new Error('old inspection failed'));
    await openingA;
    expect(openSpy).not.toHaveBeenCalled();
    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    const initialUrl = new URL((getPetChatWindowOptions() as { url: string }).url);
    expect(initialUrl.searchParams.get('configurationId')).toBe('account-b');
  });

  it('keeps creation coordinated after A returns while the native created event is still pending', async () => {
    vi.useFakeTimers();
    windowCreationMockState.automaticCreated = false;
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    getByLabelMock.mockResolvedValue(null);
    const openOptions = { handoffController: { beginHandoff: beginHandoffMock }, createHandoffId: createHandoffIdMock };
    await openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'cold-a', configurationId: 'account-a' } });
    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    const openingB = openPetChatWindow({ ...openOptions, connectionIntent: { intentId: 'cold-b', configurationId: 'account-b' } });
    await vi.advanceTimersByTimeAsync(1);
    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
    expect(webviewEmitMock).not.toHaveBeenCalled();
    const createdHandler = webviewWindowInstances[0].once.mock.calls.find(([eventName]) => eventName === 'tauri://created')?.[1];
    createdHandler?.();
    await vi.advanceTimersByTimeAsync(1);
    expect(webviewEmitMock).toHaveBeenCalledWith(PET_CHAT_CONNECTION_INTENT_EVENT, { intentId: 'cold-b', configurationId: 'account-b' });
    const receiptListener = listenMock.mock.calls.find(([eventName]) => eventName === PET_CHAT_CONNECTION_RECEIVED_EVENT)?.[1] as
      ((event: { payload: { intentId: string } }) => void) | undefined;
    receiptListener?.({ payload: { intentId: 'cold-b' } });
    await vi.advanceTimersByTimeAsync(100);
    await openingB;
    expect(openSpy).not.toHaveBeenCalled();
    expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
  });

  it('reports receipt timeouts while retaining the target in its browser fallback and cleaning listeners', async () => {
    vi.useFakeTimers();
    const emit = vi.fn(async () => undefined);
    const unlisten = vi.fn();
    listenMock.mockResolvedValue(unlisten);
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    getByLabelMock.mockResolvedValue({ show: showMock, setFocus: setFocusMock, emit, once: vi.fn(async () => vi.fn()) });
    const opening = openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
      connectionIntent: { intentId: 'intent-b', configurationId: 'account-b' },
    });
    const rejected = expect(opening).rejects.toThrow('could not receive');
    await vi.advanceTimersByTimeAsync(8_001);
    await rejected;
    expect(unlisten).toHaveBeenCalledTimes(2);
    const fallbackUrl = new URL(openSpy.mock.calls[0]?.[0] as string);
    expect(fallbackUrl.searchParams.get('connectionIntentId')).toBe('intent-b');
    expect(fallbackUrl.searchParams.get('configurationId')).toBe('account-b');
  });

  it('cleans stale entry parameters before an ordinary open', async () => {
    window.history.replaceState({}, '', '/?view=chat&handoffId=stale&focusSessionId=old&focusMessageId=old-message&demo=1&connectionIntentId=stale-intent&configurationId=old-account&modelId=old-model');
    getByLabelMock.mockResolvedValue(null);
    await openPetChatWindow({
      handoffController: { beginHandoff: beginHandoffMock },
      createHandoffId: createHandoffIdMock,
    });
    const url = new URL((getPetChatWindowOptions() as { url: string }).url);
    expect(url.searchParams.get('handoffId')).toBe('handoff-1');
    for (const parameter of ['focusSessionId', 'focusMessageId', 'demo', 'connectionIntentId', 'configurationId', 'modelId']) {
      expect(url.searchParams.has(parameter)).toBe(false);
    }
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
