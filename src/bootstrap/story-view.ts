import { getCurrentWindow } from '@tauri-apps/api/window';
import { readAiCredentialStatus, resolveAiChatReadiness, type AiChatReadiness } from '../ai/ai-chat-readiness';
import { createTauriAppScopedAiSettingsStore } from '../ai/ai-settings-persistence';
import { createStorageAiSettingsStore, resolveAiModelSelection, type AiSettingsSnapshot, type AiSettingsStore } from '../ai/ai-settings-store';
import { loadPetPreferences, PREFERENCES_KEY } from '../state/pet-preferences';
import { resolveActiveSuiteCompanionIdentity } from '../state/pet-suite-companion-identity';
import { resolveActivePetStorySuite } from '../story/pet-story-availability';
import { mountPetStoryApp } from '../story/pet-story-app';
import { createPetStoryResponder } from '../story/pet-story-responder';
import { activatePetStoryWindow } from '../shell/pet-story-window';
import { openPetConsoleWindow } from '../shell/pet-console-window';

export async function mountStoryView(root: HTMLElement): Promise<void> {
  const native = '__TAURI_INTERNALS__' in window;
  let disposed = false;
  let revision = 0;
  let mounted: Awaited<ReturnType<typeof mountPetStoryApp>> | undefined;
  let suiteId: string | undefined;
  let readiness: AiChatReadiness = { status: 'checking', message: '正在检查 AI 配置…' };
  let preparedSettings: AiSettingsSnapshot | undefined;
  let settingsStore: AiSettingsStore;
  const unlisten: Array<() => void> = [];
  function dispose() {
    if (disposed) return;
    disposed = true; revision++; mounted?.dispose();
    unlisten.splice(0).forEach((stop) => stop());
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('focus', onFocus);
  }
  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (mounted?.hasUnsavedChanges()) { event.preventDefault(); event.returnValue = ''; return; }
    dispose();
  }
  async function refreshReadiness(): Promise<boolean> {
    try { await settingsStore.refresh?.(); } catch {
      readiness = { status: 'blocked', message: '暂时无法读取 AI 配置，请稍后重试', retryable: true };
      mounted?.refresh(); return false;
    }
    const settings = resolveAiModelSelection(settingsStore);
    readiness = resolveAiChatReadiness(settings, settings ? await readAiCredentialStatus(settings) : 'missing');
    preparedSettings = settings;
    mounted?.refresh();
    return readiness.status === 'ready';
  }
  async function mountSuite() {
    const currentRevision = ++revision;
    mounted?.dispose(); mounted = undefined;
    const preferences = loadPetPreferences(window.localStorage);
    const storySuite = resolveActivePetStorySuite(preferences);
    const identity = resolveActiveSuiteCompanionIdentity(preferences);
    suiteId = storySuite?.id;
    if (!storySuite || identity.suiteId !== storySuite.id) {
      root.innerHTML = '<main class="pet-story-window"><div class="pet-story-window__titlebar" data-tauri-drag-region aria-hidden="true"></div><section class="pet-story-window__workspace"><p role="status">当前桌宠没有可用的异闻。请在控制台切换到小Z。</p></section></main>';
      if (native) await getCurrentWindow().show();
      return;
    }
    const app = mountPetStoryApp(root, {
      suiteId: storySuite.id,
      storage: window.localStorage,
      getReadiness: () => readiness,
      async prepareSubmission() {
        if (resolveActivePetStorySuite(loadPetPreferences(window.localStorage))?.id !== suiteId) {
          void mountSuite(); return false;
        }
        return refreshReadiness();
      },
      createResponder: async (purpose) => createPetStoryResponder({
        aiSettingsStore: settingsStore, aiSettings: preparedSettings,
        suiteId: storySuite.id, aiPersona: identity.aiPersona, purpose,
      }),
      onConfigure: () => { void openPetConsoleWindow({ section: 'ai' }); },
    });
    if (disposed || currentRevision !== revision) { app.dispose(); return; }
    mounted = app;
    await refreshReadiness();
    if (disposed || currentRevision !== revision) return;
    // Reveal only this window; daily chat/work and desktop presence are independent.
    await activatePetStoryWindow();
  }
  function onStorage(event: StorageEvent) { if (event.key === PREFERENCES_KEY) void checkSuite(); }
  async function checkSuite() {
    if (disposed) return;
    if (mounted?.hasUnsavedChanges()) { mounted.refresh(); return; }
    if (resolveActivePetStorySuite(loadPetPreferences(window.localStorage))?.id !== suiteId) await mountSuite();
    else if (mounted && !mounted.isBusy()) await refreshReadiness();
  }
  function onFocus() { void checkSuite(); }
  try {
    settingsStore = native
      ? await createTauriAppScopedAiSettingsStore({ legacyStorage: window.localStorage })
      : createStorageAiSettingsStore(window.localStorage);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocus);
    if (settingsStore.subscribe) unlisten.push(settingsStore.subscribe(() => { if (!mounted?.isBusy()) void refreshReadiness(); }));
    if (native) {
      unlisten.push(await getCurrentWindow().onCloseRequested((event) => {
        if (mounted?.hasUnsavedChanges()) { event.preventDefault(); mounted.refresh(); }
        else dispose();
      }));
    }
    await mountSuite();
  } catch {
    dispose();
    root.innerHTML = '<main class="pet-story-window"><div class="pet-story-window__titlebar" data-tauri-drag-region aria-hidden="true"></div><section class="pet-story-window__workspace"><p role="status">异闻簿暂时无法打开。原有旅途已保留。</p></section></main>';
    if (native) await getCurrentWindow().show();
  }
}
