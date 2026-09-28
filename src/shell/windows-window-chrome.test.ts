// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountWindowsWindowChrome, type WindowsWindowChromePort } from './windows-window-chrome';

const { getCurrentWindow, recordDiagnostic } = vi.hoisted(() => ({
  getCurrentWindow: vi.fn(),
  recordDiagnostic: vi.fn(),
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow }));
vi.mock('../diagnostics/local-diagnostic-producer', () => ({ recordRendererDiagnostic: recordDiagnostic }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

function createPort() {
  let resized = () => {};
  let focused = (_focused: boolean) => {};
  const unlistenResize = vi.fn();
  const unlistenFocus = vi.fn();
  const port = {
    minimize: vi.fn(async () => {}),
    toggleMaximize: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    isMaximized: vi.fn(async () => false),
    isFocused: vi.fn(async () => true),
    onResized: vi.fn(async (handler: () => void): Promise<() => void> => { resized = handler; return unlistenResize; }),
    onFocusChanged: vi.fn(async (handler: (value: boolean) => void): Promise<() => void> => { focused = handler; return unlistenFocus; }),
  } satisfies WindowsWindowChromePort;
  return { port, resize: () => resized(), focus: (value: boolean) => focused(value), unlistenResize, unlistenFocus };
}

let root: HTMLElement;
let cleanup = () => {};

function button(command: string): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(`[data-window-command="${command}"]`)!;
}

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = '<div id="app" data-os="windows"><button id="page-action">页面操作</button></div>';
  root = document.querySelector('#app')!;
  delete document.documentElement.dataset.windowMaximized;
  delete document.documentElement.dataset.windowInactive;
});

afterEach(() => {
  cleanup();
  cleanup = () => {};
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('Windows custom window chrome', () => {
  it.each(['chat', 'console', 'story', 'assistant-space', 'gallery-preview', 'lab', 'playground'])(
    'renders the stable titlebar for the %s tool view', (view) => {
      const pageAction = root.firstElementChild;
      const pageClick = vi.fn();
      root.addEventListener('click', pageClick);
      cleanup = mountWindowsWindowChrome({ root, view, port: null });

      const titlebar = document.querySelector<HTMLElement>('.pet-window-titlebar')!;
      expect(titlebar.parentElement).toBe(document.body);
      expect(titlebar.nextElementSibling).toBe(root);
      expect(titlebar.dataset.windowView).toBe(view);
      expect(root.dataset.windowChrome).toBe('custom');
      expect(root.firstElementChild).toBe(pageAction);
      expect(root.querySelector('.pet-window-titlebar')).toBeNull();
      root.innerHTML = '<button id="new-page-action">重新渲染</button>';
      root.querySelector<HTMLButtonElement>('button')!.click();
      expect(pageClick).toHaveBeenCalledOnce();
      expect(document.querySelector('.pet-window-titlebar')).toBe(titlebar);
      expect(titlebar.querySelectorAll('button')).toHaveLength(3);
      expect(button('minimize').disabled).toBe(true);
      expect(button('maximize').disabled).toBe(true);
      expect(button('close').disabled).toBe(true);
      expect(getCurrentWindow).not.toHaveBeenCalled();
    },
  );

  it.each([null, 'main', 'quick-input', 'pet-resize-editor', 'resize-editor', 'toString', 'unknown'])(
    'does not add chrome to excluded view %s', (view) => {
      cleanup = mountWindowsWindowChrome({ root, view, port: createPort().port });
      expect(document.querySelector('.pet-window-titlebar')).toBeNull();
      expect(root.dataset.windowChrome).toBeUndefined();
    },
  );

  it.each(['mac', 'other'] as const)('leaves %s chrome to the platform', (os) => {
    cleanup = mountWindowsWindowChrome({ root, view: 'chat', os });
    expect(document.querySelector('.pet-window-titlebar')).toBeNull();
    expect(getCurrentWindow).not.toHaveBeenCalled();
  });

  it('uses real native commands and reads the resulting maximize state', async () => {
    const { port } = createPort();
    cleanup = mountWindowsWindowChrome({ root, view: 'chat', port });
    await settle();
    expect(button('maximize').getAttribute('aria-label')).toBe('最大化');
    expect(document.querySelector('.pet-window-titlebar__title')?.textContent).toBe('聊天');

    button('minimize').click();
    await settle();
    expect(port.minimize).toHaveBeenCalledOnce();
    port.isMaximized.mockResolvedValue(true);
    button('maximize').click();
    await settle();
    expect(port.toggleMaximize).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset.windowMaximized).toBe('true');
    expect(button('maximize').getAttribute('aria-label')).toBe('还原');
    expect(button('maximize').title).toBe('还原');
    button('close').click();
    await settle();
    expect(port.close).toHaveBeenCalledOnce();
    // A prevented native close leaves the titlebar intact and usable.
    expect(button('close').disabled).toBe(false);
    expect(document.querySelector('.pet-window-titlebar')).not.toBeNull();
  });

  it('updates restore and inactive states from native resize and focus events', async () => {
    const source = createPort();
    cleanup = mountWindowsWindowChrome({ root, view: 'console', port: source.port });
    await settle();
    const titlebar = document.querySelector<HTMLElement>('.pet-window-titlebar')!;
    const maximizeGlyph = button('maximize').innerHTML;
    source.port.isMaximized.mockResolvedValue(true);
    source.resize();
    source.focus(false);
    await settle();
    expect(button('maximize').innerHTML).not.toBe(maximizeGlyph);
    expect(titlebar.dataset.windowInactive).toBe('true');
    expect(document.documentElement.dataset.windowInactive).toBe('true');
    source.port.isMaximized.mockResolvedValue(false);
    source.resize();
    source.focus(true);
    await settle();
    expect(button('maximize').innerHTML).toBe(maximizeGlyph);
    expect(titlebar.dataset.windowInactive).toBe('false');
    expect(document.documentElement.dataset.windowMaximized).toBe('false');
  });

  it('ignores stale asynchronous maximize and focus reads after newer events', async () => {
    const source = createPort();
    const initialMaximized = deferred<boolean>();
    const initialFocused = deferred<boolean>();
    source.port.isMaximized.mockReturnValueOnce(initialMaximized.promise);
    source.port.isFocused.mockReturnValueOnce(initialFocused.promise);
    cleanup = mountWindowsWindowChrome({ root, view: 'chat', port: source.port });
    source.port.isMaximized.mockResolvedValue(true);
    source.resize();
    source.focus(false);
    await settle();
    initialMaximized.resolve(false);
    initialFocused.resolve(true);
    await settle();
    expect(document.documentElement.dataset.windowMaximized).toBe('true');
    expect(document.documentElement.dataset.windowInactive).toBe('true');
  });

  it('catches command failures without fabricating success and permits retry', async () => {
    const { port } = createPort();
    const pendingMaximize = deferred<void>();
    port.toggleMaximize.mockReturnValueOnce(pendingMaximize.promise);
    port.close.mockRejectedValueOnce(new Error('close denied'));
    cleanup = mountWindowsWindowChrome({ root, view: 'chat', port });
    await settle();
    button('maximize').click();
    button('maximize').click();
    expect(port.toggleMaximize).toHaveBeenCalledOnce();
    expect(button('maximize').disabled).toBe(true);
    pendingMaximize.reject(new Error('maximize denied'));
    await settle();
    expect(button('maximize').disabled).toBe(false);
    expect(document.documentElement.dataset.windowMaximized).toBe('false');
    expect(button('maximize').getAttribute('aria-label')).toBe('最大化');
    button('close').click();
    await settle();
    expect(button('close').disabled).toBe(false);
    button('close').click();
    await settle();
    expect(port.close).toHaveBeenCalledTimes(2);
    expect(recordDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ payload: { view: 'chat', operation: 'maximize' } }));
  });

  it('contains initialization and listener failures while keeping window actions usable', async () => {
    const { port } = createPort();
    port.isMaximized.mockRejectedValue(new Error('state unavailable'));
    port.isFocused.mockRejectedValue(new Error('focus unavailable'));
    port.onResized.mockRejectedValue(new Error('resize unavailable'));
    port.onFocusChanged.mockRejectedValue(new Error('focus listener unavailable'));
    cleanup = mountWindowsWindowChrome({ root, view: 'chat', port });
    await settle();
    expect(recordDiagnostic).toHaveBeenCalledTimes(4);
    button('close').click();
    await settle();
    expect(port.close).toHaveBeenCalledOnce();
  });

  it('unregisters listeners and page state on cleanup even when registration finishes late', async () => {
    const source = createPort();
    const registration = deferred<() => void>();
    source.port.onResized.mockReturnValueOnce(registration.promise);
    const unlistenLate = vi.fn();
    const initialMaximized = deferred<boolean>();
    source.port.isMaximized.mockReturnValueOnce(initialMaximized.promise);
    cleanup = mountWindowsWindowChrome({ root, view: 'chat', port: source.port });
    await settle();
    const detachedClose = button('close');
    cleanup();
    cleanup();
    expect(source.unlistenFocus).toHaveBeenCalledOnce();
    registration.resolve(unlistenLate);
    initialMaximized.resolve(true);
    await settle();
    expect(unlistenLate).toHaveBeenCalledOnce();
    expect(root.dataset.windowChrome).toBeUndefined();
    expect(document.documentElement.dataset.windowMaximized).toBeUndefined();
    expect(document.documentElement.dataset.windowInactive).toBeUndefined();
    expect(document.querySelector('.pet-window-titlebar')).toBeNull();
    source.focus(false);
    detachedClose.click();
    expect(document.documentElement.dataset.windowInactive).toBeUndefined();
    expect(source.port.close).not.toHaveBeenCalled();
  });

  it('replaces its previous mount and cleans up on pagehide', async () => {
    const first = createPort();
    mountWindowsWindowChrome({ root, view: 'chat', port: first.port });
    await settle();
    const second = createPort();
    cleanup = mountWindowsWindowChrome({ root, view: 'console', port: second.port });
    await settle();
    expect(document.querySelectorAll('.pet-window-titlebar')).toHaveLength(1);
    expect(first.unlistenResize).toHaveBeenCalledOnce();
    expect(first.unlistenFocus).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('pagehide'));
    expect(second.unlistenResize).toHaveBeenCalledOnce();
    expect(second.unlistenFocus).toHaveBeenCalledOnce();
    expect(document.querySelector('.pet-window-titlebar')).toBeNull();
  });

  it('uses preview controls without resolving a native window in the browser', () => {
    cleanup = mountWindowsWindowChrome({ root, view: 'chat', title: '<not markup>' });
    expect(getCurrentWindow).not.toHaveBeenCalled();
    expect(document.querySelector('.pet-window-titlebar__title')?.textContent).toBe('<not markup>');
    expect(document.querySelector('.pet-window-titlebar__title')?.children).toHaveLength(0);
    expect(button('close').disabled).toBe(true);
  });

  it('adapts the native API event payloads and calls close instead of destroy', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    const source = createPort();
    let focused = (_event: { payload: boolean }) => {};
    const destroy = vi.fn();
    getCurrentWindow.mockReturnValue({
      ...source.port,
      destroy,
      onFocusChanged: vi.fn(async (handler: typeof focused) => { focused = handler; return () => {}; }),
    });
    cleanup = mountWindowsWindowChrome({ root, view: 'story' });
    await settle();
    focused({ payload: false });
    expect(document.documentElement.dataset.windowInactive).toBe('true');
    button('close').click();
    await settle();
    expect(source.port.close).toHaveBeenCalledOnce();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('contains a synchronous native API initialization failure', () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    getCurrentWindow.mockImplementation(() => { throw new Error('missing native metadata'); });
    cleanup = mountWindowsWindowChrome({ root, view: 'chat' });
    expect(button('close').disabled).toBe(true);
    expect(recordDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ payload: { view: 'chat', operation: 'initialize' } }));
  });
});
