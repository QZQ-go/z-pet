import { getCurrentWindow } from '@tauri-apps/api/window';
import { createTauriAssistantClient, isAssistantDesktopAvailable } from '../assistant/assistant-client';
import { mountAssistantSpaceApp } from '../assistant/assistant-space-app';
import { mountPetTheme } from '../pet-theme';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import { PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY, type PetAssistantSpaceIdentity } from '../shell/pet-assistant-space-window';

function parseIdentity(value: string | null): PetAssistantSpaceIdentity | undefined {
  try {
    const parsed = JSON.parse(value ?? 'null');
    if (typeof parsed?.suiteId === 'string' && parsed.suiteId.trim() && typeof parsed.companionName === 'string' && parsed.companionName.trim()) return { suiteId: parsed.suiteId, companionName: parsed.companionName };
  } catch { /* An invalid local record cannot choose a workspace. */ }
  return undefined;
}

export async function mountAssistantSpaceView(root: HTMLElement): Promise<void> {
  // ZP-2026-0097.4：theme-only bootstrap（不动领域状态/提交权限）；读取失败维持默认主题。
  let unmountPetTheme: (() => void) | undefined;
  let unmountThemeService: (() => void) | undefined;
  try {
    const themeBootstrap = await bootstrapPetPreferences();
    if (themeBootstrap.status === 'ready') {
      unmountPetTheme = mountPetTheme(themeBootstrap.service);
      unmountThemeService = () => themeBootstrap.service.unmount();
    }
  } catch { /* 读取失败维持默认主题。 */ }
  /** 单一清理路径：beforeunload(once) 与 dispose() 都汇聚到这里，重复调用为 no-op。 */
  function disposeTheme(): void {
    unmountPetTheme?.();
    unmountPetTheme = undefined;
    unmountThemeService?.();
    unmountThemeService = undefined;
  }
  const disposeThemeOnUnload = () => disposeTheme();
  window.addEventListener('beforeunload', disposeThemeOnUnload, { once: true });
  const params = new URL(window.location.href).searchParams;
  let identity = parseIdentity(JSON.stringify({ suiteId: params.get('suiteId'), companionName: params.get('companionName') }));
  function storedIdentity() { try { return parseIdentity(window.localStorage.getItem(PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY)); } catch { return undefined; } }
  identity = storedIdentity() ?? identity;
  const native = isAssistantDesktopAvailable();
  if (!identity) {
    root.innerHTML = '<main class="pet-assistant-space"><div class="pet-assistant-space__empty" role="status">请从聊天窗口打开桌宠空间。</div></main>';
    return;
  }
  const client = import.meta.env.DEV && params.get('assistantFixture')
    ? (await import('../assistant/assistant-space-fixture')).createAssistantSpaceFixtureClient(identity.suiteId, params.get('assistantFixture')!)
    : native ? createTauriAssistantClient() : undefined;
  const updateTitle = (next: PetAssistantSpaceIdentity) => {
    document.title = `${next.companionName}的空间`;
    if (native) void getCurrentWindow().setTitle(document.title).catch(() => {});
  };
  updateTitle(identity);
  const app = mountAssistantSpaceApp(root, {
    identity, client,
    fileManagerName: /mac/i.test(navigator.userAgent) ? 'Finder' : '文件管理器',
    onClose: () => native ? getCurrentWindow().close() : window.close(),
    onIdentityChange: updateTitle,
  });
  function syncIdentity() { const next = storedIdentity(); if (next) app.setIdentity(next); }
  function onStorage(event: StorageEvent) { if (event.key === PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY) syncIdentity(); }
  function onFocus() { syncIdentity(); void app.refresh(); }
  function dispose() {
    app.dispose();
    window.removeEventListener('beforeunload', disposeThemeOnUnload);
    disposeTheme();
    window.removeEventListener('storage', onStorage); window.removeEventListener('focus', onFocus); window.removeEventListener('beforeunload', dispose);
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', onFocus);
  window.addEventListener('beforeunload', dispose);
}
