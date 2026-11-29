// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getByLabel, construct, currentMonitor, outerPosition, outerSize, listeners, creation } = vi.hoisted(() => ({
  getByLabel: vi.fn(),
  construct: vi.fn(),
  currentMonitor: vi.fn(),
  outerPosition: vi.fn(),
  outerSize: vi.fn(),
  listeners: new Map<string, () => void>(),
  creation: { event: 'tauri://created' },
}));

vi.mock('@tauri-apps/api/window', () => ({
  currentMonitor,
  getCurrentWindow: () => ({ outerPosition, outerSize }),
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class {
    static getByLabel = getByLabel;
    constructor(label: string, options: unknown) { construct(label, options); }
    once(event: string, callback: () => void) {
      listeners.set(event, callback);
      if (event === creation.event) queueMicrotask(callback);
      return Promise.resolve(() => listeners.delete(event));
    }
  },
}));

function createStorageStub(): Storage {
  const map = new Map<string, string>();

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

const identity = { suiteId: 'cat-z', companionName: '猫娘小Z' };
let launcher: typeof import('./pet-assistant-space-window');

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  listeners.clear();
  vi.stubGlobal('localStorage', createStorageStub());
  document.body.innerHTML = '<div id="app" data-os="mac"></div>';
  creation.event = 'tauri://created';
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  getByLabel.mockResolvedValue(null);
  currentMonitor.mockResolvedValue({
    scaleFactor: 2,
    workArea: { position: { x: 0, y: 48 }, size: { width: 3840, height: 2072 } },
  });
  outerPosition.mockResolvedValue({ x: 100, y: 120 });
  outerSize.mockResolvedValue({ width: 2000, height: 1400 });
  launcher = await import('./pet-assistant-space-window');
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('independent assistant space window', () => {
  it('creates a custom shadowed Windows frame for the shared titlebar', async () => {
    document.querySelector<HTMLElement>('#app')!.dataset.os = 'windows';
    await launcher.openPetAssistantSpaceWindow(identity);
    const options = construct.mock.calls[0][1];
    expect(options).toMatchObject({ decorations: false, shadow: true });
    expect(options).not.toHaveProperty('titleBarStyle');
    expect(options).not.toHaveProperty('trafficLightPosition');
  });

  it('uses a clean route, shares only identity and opens beside chat on a Retina screen', async () => {
    history.replaceState(null, '', '/?view=chat&handoffId=old&section=ai#chat');
    await launcher.openPetAssistantSpaceWindow(identity);

    expect(construct).toHaveBeenCalledOnce();
    const [label, options] = construct.mock.calls[0];
    expect(label).toBe('pet-assistant-space');
    expect(options).toMatchObject({
      title: '猫娘小Z的空间', width: 560, height: 640,
      minWidth: 400, minHeight: 360, x: 1062, y: 60,
      resizable: true, decorations: true, titleBarStyle: 'overlay',
      hiddenTitle: true, transparent: false, focus: true,
    });
    const url = new URL(options.url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      view: 'assistant-space', ...identity,
    });
    expect(url.hash).toBe('');
    expect(JSON.parse(localStorage.getItem(launcher.PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY)!)).toEqual(identity);
  });

  it('publishes a verified space identity for retained spaces without a suite route', async () => {
    const spaceIdentity = {
      spaceId: 'a'.repeat(64),
      companionName: '旧桌宠',
      ownership: 'preserved' as const,
    };
    await launcher.openPetAssistantSpaceWindow(spaceIdentity);
    const [, options] = construct.mock.calls[0];
    expect(options.title).toBe('旧桌宠');
    const url = new URL(options.url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      view: 'assistant-space',
      spaceId: 'a'.repeat(64),
      ownership: 'preserved',
      companionName: '旧桌宠',
    });
    expect(JSON.parse(localStorage.getItem(launcher.PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY)!)).toEqual(spaceIdentity);
    expect(launcher.assistantSpaceWindowTitle({ suiteId: 'cat-z', companionName: '猫娘小Z' })).toBe('猫娘小Z的空间');
    // ZP-2026-0181：共享工作区不带桌宠名，专属工作区标明归属；保留 / 待确认仍用中性名称。
    expect(launcher.assistantSpaceWindowTitle({ suiteId: 'cat-z', companionName: '猫娘小Z', binding: 'shared' })).toBe('共享工作区');
    expect(launcher.assistantSpaceWindowTitle({ suiteId: 'cat-z', companionName: '猫娘小Z', binding: 'dedicated' })).toBe('猫娘小Z的专属工作区');
    expect(launcher.assistantSpaceWindowTitle({ spaceId: 'shared', companionName: '共享工作区', ownership: 'shared', binding: 'shared' })).toBe('共享工作区');
    expect(launcher.assistantSpaceWindowTitle({ spaceId: 'a'.repeat(64), companionName: '未确认归属的空间', ownership: 'unconfirmed' })).toBe('未确认归属的空间');
  });

  it('joins simultaneous opens while publishing the latest explicitly requested companion', async () => {
    const first = launcher.openPetAssistantSpaceWindow(identity);
    const secondIdentity = { suiteId: 'second', companionName: '小白' };
    const second = launcher.openPetAssistantSpaceWindow(secondIdentity);
    expect(second).toBe(first);
    await first;
    expect(construct).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem(launcher.PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY)!)).toEqual(secondIdentity);
  });

  it('restores and focuses an existing window without resetting its size or position', async () => {
    const existing = { unminimize: vi.fn(), show: vi.fn(), setFocus: vi.fn() };
    getByLabel.mockResolvedValue(existing);
    await launcher.openPetAssistantSpaceWindow(identity);
    expect(existing.unminimize).toHaveBeenCalledOnce();
    expect(existing.show).toHaveBeenCalledOnce();
    expect(existing.setFocus).toHaveBeenCalledOnce();
    expect(construct).not.toHaveBeenCalled();
    expect(currentMonitor).not.toHaveBeenCalled();
  });

  it('uses the left side when only that side has room', async () => {
    outerPosition.mockResolvedValue({ x: 1600, y: 120 });
    await launcher.openPetAssistantSpaceWindow(identity);
    expect(construct.mock.calls[0][1]).toMatchObject({ x: 228, y: 60 });
  });

  it('clamps the fallback inside a monitor with negative coordinates and a short work area', async () => {
    currentMonitor.mockResolvedValue({
      scaleFactor: 2,
      workArea: { position: { x: -2880, y: 48 }, size: { width: 2880, height: 1052 } },
    });
    outerPosition.mockResolvedValue({ x: -2760, y: 120 });
    outerSize.mockResolvedValue({ width: 2640, height: 900 });
    await launcher.openPetAssistantSpaceWindow(identity);
    expect(construct.mock.calls[0][1]).toMatchObject({
      x: -572, y: 36, width: 560, height: 502,
    });
  });

  it('still opens centered when optional monitor lookup fails', async () => {
    currentMonitor.mockRejectedValue(new Error('monitor unavailable'));
    await launcher.openPetAssistantSpaceWindow(identity);
    expect(construct.mock.calls[0][1]).toMatchObject({ center: true, width: 560, height: 640 });
  });

  it('returns native creation errors to the caller and permits a later retry', async () => {
    const browserOpen = vi.spyOn(window, 'open');
    creation.event = 'tauri://error';
    await expect(launcher.openPetAssistantSpaceWindow(identity)).rejects.toThrow('空间窗口未能打开');
    expect(browserOpen).not.toHaveBeenCalled();
    creation.event = 'tauri://created';
    await launcher.openPetAssistantSpaceWindow(identity);
    expect(construct).toHaveBeenCalledTimes(2);
  });

  it('returns native lookup errors without opening a browser fallback', async () => {
    getByLabel.mockRejectedValue(new Error('native unavailable'));
    const browserOpen = vi.spyOn(window, 'open');
    await expect(launcher.openPetAssistantSpaceWindow(identity)).rejects.toThrow('native unavailable');
    expect(browserOpen).not.toHaveBeenCalled();
  });

  it('opens the browser popup during the click and reuses it without reloading its page', async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    const popup = { closed: false, focus: vi.fn() };
    const browserOpen = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    const first = launcher.openPetAssistantSpaceWindow(identity);
    expect(browserOpen).toHaveBeenCalledOnce();
    await first;
    await launcher.openPetAssistantSpaceWindow({ suiteId: 'second', companionName: '小白' });
    expect(browserOpen).toHaveBeenCalledOnce();
    expect(browserOpen.mock.calls[0][1]).toBe(launcher.PET_ASSISTANT_SPACE_WINDOW_LABEL);
    expect(popup.focus).toHaveBeenCalledTimes(2);
    expect(getByLabel).not.toHaveBeenCalled();
    popup.closed = true;
    window.dispatchEvent(new Event('focus'));
    await launcher.openPetAssistantSpaceWindow(identity);
    expect(browserOpen).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('focus'));
  });

  it('reports a blocked browser popup', async () => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    vi.spyOn(window, 'open').mockReturnValue(null);
    await expect(launcher.openPetAssistantSpaceWindow(identity)).rejects.toThrow('允许此页面打开弹出窗口');
  });
});
