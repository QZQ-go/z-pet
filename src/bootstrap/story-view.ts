import { getCurrentWindow } from '@tauri-apps/api/window';
import { readAiCredentialStatus, resolveAiChatReadiness, type AiChatReadiness } from '../ai/ai-chat-readiness';
import { createTauriAppScopedAiSettingsStore } from '../ai/ai-settings-persistence';
import { createStorageAiSettingsStore, resolveAiModelSelection, type AiSettingsSnapshot, type AiSettingsStore } from '../ai/ai-settings-store';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import {
  bootstrapPetPreferences,
  createStorageBackedLegacyCandidate,
} from '../state/pet-preferences-bootstrap';
import { createBrowserSandboxPreferencesRepository } from '../state/pet-preferences-browser-sandbox-repository';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { loadPetStoryCompanion, rememberPetStoryCompanion, resolvePetStoryCompanion, type PetStoryCompanion } from '../story/pet-story-availability';
import { mountPetStoryApp } from '../story/pet-story-app';
import { createPetStoryResponder } from '../story/pet-story-responder';
import { activatePetStoryWindow } from '../shell/pet-story-window';
import { openPetConsoleWindow } from '../shell/pet-console-window';

export async function mountStoryView(
  root: HTMLElement,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = window.localStorage,
): Promise<void> {
  const native = '__TAURI_INTERNALS__' in window;
  let disposed = false;
  let revision = 0;
  let mounted: Awaited<ReturnType<typeof mountPetStoryApp>> | undefined;
  let companion: PetStoryCompanion;
  let readiness: AiChatReadiness = { status: 'checking', message: '正在检查 AI 配置…' };
  let preparedSettings: AiSettingsSnapshot | undefined;
  let settingsStore: AiSettingsStore;
  // 注入 storage 时（预览 / 测试）preferences 也走同一 storage 的 sandbox；
  // 生产路径由 bootstrapPetPreferences 按 Tauri/浏览器选择 canonical。
  const preferencesBootstrap = storage === window.localStorage
    ? await bootstrapPetPreferences()
    : await bootstrapPetPreferences({
      repository: createBrowserSandboxPreferencesRepository({ storage, eventTarget: null }),
      legacyCandidate: createStorageBackedLegacyCandidate(storage),
    });
  if (preferencesBootstrap.status !== 'ready') {
    throw new Error(`story preferences bootstrap failed: ${preferencesBootstrap.status}`);
  }
  const preferencesService: PetPreferencesRepositoryService = preferencesBootstrap.service;
  const readPreferences = () => preferencesService.getSnapshot() ?? createDefaultPetPreferences();
  const unlisten: Array<() => void> = [];
  function dispose() {
    if (disposed) return;
    disposed = true; revision++; mounted?.dispose();
    unlisten.splice(0).forEach((stop) => stop());
    preferencesService.unmount();
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('focus', onFocus);
  }
  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (mounted?.hasUnsavedChanges()) { event.preventDefault(); event.returnValue = ''; return; }
    dispose();
  }
  function setReadiness(next: AiChatReadiness) {
    const changed = next.status !== readiness.status || next.message !== readiness.message || next.retryable !== readiness.retryable;
    readiness = next;
    if (changed) mounted?.refresh();
  }
  async function refreshReadiness(): Promise<boolean> {
    try { await settingsStore.refresh?.(); } catch {
      setReadiness({ status: 'blocked', message: '暂时无法读取 AI 配置，请稍后重试', retryable: true });
      return false;
    }
    const settings = resolveAiModelSelection(settingsStore);
    preparedSettings = settings;
    setReadiness(resolveAiChatReadiness(settings, settings ? await readAiCredentialStatus(settings) : 'missing'));
    return readiness.status === 'ready';
  }
  function refreshCompanion() {
    companion = resolvePetStoryCompanion(readPreferences(), companion);
    rememberPetStoryCompanion(storage, companion);
    mounted?.setCompanionNotice(companion.notice);
  }
  async function mountStory() {
    const currentRevision = ++revision;
    mounted?.dispose(); mounted = undefined;
    const preferences = readPreferences();
    companion = loadPetStoryCompanion(preferences, storage);
    rememberPetStoryCompanion(storage, companion);
    let submissionCompanion = companion;
    const app = mountPetStoryApp(root, {
      suiteId: companion.saveSuiteId,
      companionNotice: companion.notice,
      storage,
      getReadiness: () => readiness,
      async prepareSubmission() {
        if (disposed) return false;
        refreshCompanion();
        // All stages in one turn share this persona, even if preferences change.
        submissionCompanion = companion;
        return refreshReadiness();
      },
      createResponder: async (purpose) => createPetStoryResponder({
        aiSettingsStore: settingsStore, aiSettings: preparedSettings,
        suiteId: submissionCompanion.saveSuiteId, aiPersona: submissionCompanion.aiPersona, purpose,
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
  async function checkCompanion() {
    if (disposed) return;
    refreshCompanion();
    if (mounted && !mounted.isBusy()) await refreshReadiness();
  }
  function onFocus() { void checkCompanion(); }
  try {
    settingsStore = native
      ? await createTauriAppScopedAiSettingsStore({ legacyStorage: storage })
      : createStorageAiSettingsStore(storage);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('focus', onFocus);
    // preferences 变更（canonical revision）经 repository 订阅驱动 companion 复查。
    unlisten.push(preferencesService.subscribe(() => { void checkCompanion(); }));
    if (settingsStore.subscribe) unlisten.push(settingsStore.subscribe(() => { if (!mounted?.isBusy()) void refreshReadiness(); }));
    if (native) {
      unlisten.push(await getCurrentWindow().onCloseRequested((event) => {
        if (mounted?.hasUnsavedChanges()) { event.preventDefault(); mounted.refresh(); }
        else dispose();
      }));
    }
    await mountStory();
  } catch {
    dispose();
    root.innerHTML = '<main class="pet-story-window"><div class="pet-story-window__titlebar" data-tauri-drag-region aria-hidden="true"></div><section class="pet-story-window__workspace"><p role="status">异闻簿暂时无法打开。原有旅途已保留。</p></section></main>';
    if (native) await getCurrentWindow().show();
  }
}
