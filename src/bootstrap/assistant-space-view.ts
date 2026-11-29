import { getCurrentWindow } from '@tauri-apps/api/window';
import { createTauriAssistantClient, isAssistantDesktopAvailable } from '../assistant/assistant-client';
import { createTauriSpaceAdminClient, isAssistantSpaceId, isAssistantSpaceOwnership } from '../assistant/assistant-space-client';
import type { AssistantWorkspaceBinding } from '../assistant/assistant-client';
import { mountAssistantSpaceApp } from '../assistant/assistant-space-app';
import { mountPetTheme } from '../pet-theme';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import {
  PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY,
  assistantSpaceWindowTitle,
  type PetAssistantSpaceIdentity,
} from '../shell/pet-assistant-space-window';

function parseIdentity(value: string | null): PetAssistantSpaceIdentity | undefined {
  try {
    const parsed = JSON.parse(value ?? 'null');
    const companionName = typeof parsed?.companionName === 'string' ? parsed.companionName.trim() : '';
    const suiteId = typeof parsed?.suiteId === 'string' && parsed.suiteId.trim() ? parsed.suiteId : undefined;
    const spaceId = isAssistantSpaceId(parsed?.spaceId) ? parsed.spaceId as string : undefined;
    const ownership = isAssistantSpaceOwnership(parsed?.ownership) ? parsed.ownership : undefined;
    const binding = parsed?.binding === 'shared' || parsed?.binding === 'dedicated' ? parsed.binding as AssistantWorkspaceBinding : undefined;
    if (companionName && (suiteId || spaceId)) {
      return { companionName, ...(suiteId ? { suiteId } : {}), ...(spaceId ? { spaceId } : {}), ...(ownership ? { ownership } : {}), ...(binding ? { binding } : {}) };
    }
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
  const fromQuery = parseIdentity(JSON.stringify({
    suiteId: params.get('suiteId'),
    spaceId: params.get('spaceId'),
    companionName: params.get('companionName'),
    ownership: params.get('ownership'),
    binding: params.get('binding'),
  }));
  function storedIdentity() { try { return parseIdentity(window.localStorage.getItem(PET_ASSISTANT_SPACE_IDENTITY_STORAGE_KEY)); } catch { return undefined; } }
  const identity = storedIdentity() ?? fromQuery;
  const native = isAssistantDesktopAvailable();
  if (!identity) {
    root.innerHTML = '<main class="pet-assistant-space"><div class="pet-assistant-space__empty" role="status">请从聊天窗口或空间管理打开桌宠空间。</div></main>';
    return;
  }
  const fixture = import.meta.env.DEV && params.get('assistantFixture') && !identity.spaceId
    ? await import('../assistant/assistant-space-fixture')
    : undefined;
  const client = fixture
    ? fixture.createAssistantSpaceFixtureClient(identity.suiteId!, params.get('assistantFixture')!)
    : native && identity.suiteId ? createTauriAssistantClient() : undefined;
  const spaceClient = fixture ? undefined : native ? createTauriSpaceAdminClient() : undefined;
  const updateTitle = (next: PetAssistantSpaceIdentity) => {
    document.title = assistantSpaceWindowTitle(next);
    if (native) void getCurrentWindow().setTitle(document.title).catch(() => {});
  };
  updateTitle(identity);
  const app = mountAssistantSpaceApp(root, {
    identity, client, spaceClient,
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
