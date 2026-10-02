// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { getByLabel, construct, show, focus, storyFeature } = vi.hoisted(() => ({
  getByLabel: vi.fn(), construct: vi.fn(), show: vi.fn(async () => {}), focus: vi.fn(async () => {}),
  storyFeature: { enabled: true },
}));
// ZP-2026-0099：默认封存（false）下不创建窗口；这里用可切换 mock 保留启用态的窗口契约。
vi.mock('../story/pet-story-feature', () => ({ get PET_STORY_FEATURE_ENABLED() { return storyFeature.enabled; } }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ show, setFocus: focus }) }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: class {
  static getByLabel = getByLabel;
  constructor(label: string, options: unknown) { construct(label, options); }
  once(event: string, callback: () => void) { if (event === 'tauri://created') queueMicrotask(callback); return Promise.resolve(() => {}); }
} }));
import { activatePetStoryWindow, buildPetStoryUrl, openPetStoryWindow } from './pet-story-window';
beforeEach(() => {
  vi.clearAllMocks();
  storyFeature.enabled = true;
  document.body.innerHTML = '<div id="app" data-os="mac"></div>';
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
});
afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  document.body.replaceChildren();
});
describe('independent story window', () => {
  it('uses the shared Windows custom frame without changing its hidden startup', async () => {
    document.querySelector<HTMLElement>('#app')!.dataset.os = 'windows';
    getByLabel.mockResolvedValue(null);
    await openPetStoryWindow();
    const options = construct.mock.calls[0][1];
    expect(options).toMatchObject({ decorations: false, shadow: true, visible: false, focus: false });
    expect(options).not.toHaveProperty('titleBarStyle');
  });

  it('creates one hidden native window before the workspace is ready and joins simultaneous opens', async () => {
    getByLabel.mockResolvedValue(null);
    await Promise.all([openPetStoryWindow(), openPetStoryWindow()]);
    expect(construct).toHaveBeenCalledOnce();
    expect(construct).toHaveBeenCalledWith('pet-story', expect.objectContaining({
      url: buildPetStoryUrl(), visible: false, focus: false, width: 1180, minWidth: 760,
    }));
    expect(show).not.toHaveBeenCalled();
    await activatePetStoryWindow();
    expect(show).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
  });
  it('focuses an existing story without mounting a duplicate', async () => {
    const existing = { show: vi.fn(async () => {}), setFocus: vi.fn(async () => {}) };
    getByLabel.mockResolvedValue(existing);
    await openPetStoryWindow();
    expect(existing.show).toHaveBeenCalledOnce(); expect(existing.setFocus).toHaveBeenCalledOnce();
    expect(construct).not.toHaveBeenCalled();
  });
  it('stays sealed while the story feature flag is disabled', async () => {
    storyFeature.enabled = false;
    await expect(openPetStoryWindow()).resolves.toBeUndefined();
    expect(getByLabel).not.toHaveBeenCalled();
    expect(construct).not.toHaveBeenCalled();
  });
});
