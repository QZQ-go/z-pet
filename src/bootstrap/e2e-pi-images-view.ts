import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import type { AiCredentialStore } from '../ai/ai-credential-store';
import { openPetChatWindow } from '../shell/pet-chat-window';
import { parseTauriCommandError } from '../shell/tauri-command-policy';
import { bootstrapPetPreferences } from '../state/pet-preferences-bootstrap';
import { createDefaultPetBootstrapContext } from './default-pet-context';
import { startMainInstallExecutor } from '../pet-app/install-executor';
import { createTauriInstallJobClient } from '../suite/pet-install-job-client';

const SERVICE = 'Pi Images WebView acceptance';
const TEXT_MODEL = 'pi-image-main';
const VISION_MODEL = 'pi-image-vision';
const TOKEN = ['zpet', 'pi', 'images', 'e2e', 'token'].join('-');
const RESULT_EVENT = 'z-pet://e2e/pi-images-result';

type Check = { id: string; ok: boolean; expected?: unknown; actual?: unknown };
type Receipt = { ok: boolean; checks: Check[]; facts?: Record<string, unknown>; error?: string };

function check(checks: Check[], id: string, ok: boolean, expected?: unknown, actual?: unknown): void {
  checks.push({ id, ok, ...(expected === undefined ? {} : { expected }), ...(actual === undefined ? {} : { actual }) });
}

async function until<T>(read: () => T | Promise<T>, ready: (value: T) => boolean, label: string, timeoutMs = 45_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error(`Pi Images timeout: ${label}`);
}

function profileName(profile: string): string {
  return profile.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? '';
}

export function validatePiImagesFixture(profile: string, fixture: string): string {
  if (!/^com[.]qzq[.]zpet[.]pi-responses-images-[A-Za-z0-9-]+$/.test(profileName(profile))) {
    throw new Error('Pi Images acceptance requires an isolated profile');
  }
  const url = new URL(fixture);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('Pi Images acceptance requires an explicit loopback origin');
  }
  return url.origin;
}

function savedService(store: AiSettingsStore) {
  return store.getConfigurations().find((entry) => entry.serviceName === SERVICE);
}

async function configure(store: AiSettingsStore, credentials: AiCredentialStore, origin: string, model: string): Promise<{ id: string; text: { configurationId: string; modelId: string }; vision: { configurationId: string; modelId: string } }> {
  const existing = savedService(store);
  const configuration = store.saveConfiguration({
    ...(existing ?? {}),
    providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', serviceName: SERVICE,
    modelId: TEXT_MODEL, apiFormat: 'openai-chat-completions', baseURL: `${origin}/v1`, authPolicy: 'required',
    modelIds: [TEXT_MODEL, VISION_MODEL],
    models: [
      { id: TEXT_MODEL, added: true, enabled: true, source: 'manual', supportsToolCalls: true, supportsVision: false },
      { id: VISION_MODEL, added: true, enabled: true, source: 'manual', supportsToolCalls: true, supportsVision: true },
    ],
  });
  await credentials.setCredential(configuration.credentialRef, TOKEN);
  const text = { configurationId: configuration.id, modelId: TEXT_MODEL };
  const vision = { configurationId: configuration.id, modelId: VISION_MODEL };
  store.setImageUnderstandingModel(vision);
  store.setTitleTaskModel(null);
  store.setDefaultChatModel({ configurationId: configuration.id, modelId: model });
  store.setLastUsedModel({ configurationId: configuration.id, modelId: model });
  await store.flush?.();
  return { id: configuration.id, text, vision };
}

/** Configures an isolated connection, then hands control to the real pet-chat WebView. */
export async function runPiImagesWebviewE2e(action: string, fixture: string): Promise<void> {
  const checks: Check[] = [];
  const facts: Record<string, unknown> = {};
  let chat: WebviewWindow | undefined;
  let stopListening: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopExecutor: (() => void) | undefined;
  let unmountPreferences: (() => void) | undefined;
  let result: Receipt = { ok: false, checks, facts };
  let stage = 'validate-isolated-profile';
  try {
    const origin = validatePiImagesFixture(await appLocalDataDir(), fixture);
    stage = 'open-settings';
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('Isolated AI persistence unavailable');
    const authoring = action.startsWith('pi-responses-images-authoring-');
    const model = authoring ? TEXT_MODEL : VISION_MODEL;
    const saved = savedService(persistence.aiSettingsStore);
    stage = 'configure-test-connection';
    const route = action.endsWith('-reopen')
      ? saved ? { id: saved.id, text: { configurationId: saved.id, modelId: TEXT_MODEL }, vision: { configurationId: saved.id, modelId: VISION_MODEL } } : undefined
      : await configure(persistence.aiSettingsStore, persistence.aiCredentialStore, origin, model);
    if (!route) throw new Error('Saved Pi Images connection missing');
    stage = 'run-chat';
    check(checks, 'settings:loopback-chat-completions', savedService(persistence.aiSettingsStore)?.apiFormat === 'openai-chat-completions');
    check(checks, 'settings:vision-model-explicit', savedService(persistence.aiSettingsStore)?.models.find((model) => model.id === VISION_MODEL)?.supportsVision === true);
    check(checks, 'settings:text-model-explicitly-no-vision', savedService(persistence.aiSettingsStore)?.models.find((model) => model.id === TEXT_MODEL)?.supportsVision === false);
    facts.configurationId = route.id;
    facts.model = model;
    const generated = action.endsWith('-generated');
    const generatedMetadata: { id?: string; name?: string; version?: string } | undefined = generated
      ? await (await fetch(new URL('/e2e-control/generated-summary', origin))).json() : undefined;
    let preferences: Awaited<ReturnType<typeof bootstrapPetPreferences>> | undefined;
    let originalSuite: string | undefined;
    if (authoring) {
      const context = await createDefaultPetBootstrapContext();
      preferences = await bootstrapPetPreferences({ installedAssetRegistry: context.installedAssetRegistry });
      if (preferences.status !== 'ready') throw new Error('authoring-preferences-unavailable');
      originalSuite = preferences.service.getSnapshot()?.suiteLibrary.activeSuiteId;
      if (action.endsWith('-new-pet')) {
        const committed = (await createTauriInstallJobClient().list()).find((job) => job.status === 'committed');
        if (!committed?.result?.suiteId) throw new Error('new-pet-installed-suite-missing');
        const activated = await preferences.operations.setActiveSuiteId(committed.result.suiteId);
        check(checks, 'new-pet:explicitly-activated-before-authoring', activated.status === 'committed');
      }
      const executor = startMainInstallExecutor({ preferencesService: preferences.service, preferencesOperations: preferences.operations, installedAssetRegistry: context.installedAssetRegistry });
      if (!executor) throw new Error('authoring-install-executor-unavailable');
      stopExecutor = () => executor.stopExecutor();
      unmountPreferences = () => { if (preferences?.status === 'ready') preferences.service.unmount(); };
    }
    if (['pi-responses-images-run', 'pi-responses-images-reopen', 'pi-responses-images-authoring-run', 'pi-responses-images-authoring-reopen', 'pi-responses-images-authoring-new-pet', 'pi-responses-images-authoring-generated'].includes(action)) {
      const receiptPromise = new Promise<Receipt>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Pi Images chat receipt timed out')), 180_000);
        void listen<Receipt>(RESULT_EVENT, (event) => resolve(event.payload)).then((stop) => { stopListening = stop; });
      });
      await until(() => Boolean(stopListening), Boolean, 'result-listener');
      await openPetChatWindow();
      chat = await until(() => WebviewWindow.getByLabel('pet-chat'), Boolean, 'pet-chat-window') ?? undefined;
      const chatReceipt = await receiptPromise;
      checks.push(...chatReceipt.checks);
      result = { ...chatReceipt, checks, facts: { ...facts, ...(chatReceipt.facts ?? {}) } };
      if (!chatReceipt.ok) throw new Error(chatReceipt.error ?? 'Pi Images chat checks failed');
      if (authoring && preferences?.status === 'ready') {
        await preferences.service.reload();
        const snapshot = preferences.service.getSnapshot();
        const jobs = await createTauriInstallJobClient().list();
        const committed = jobs.filter((job) => job.status === 'committed');
        const expectedJobs = generated ? 3 : action.endsWith('-new-pet') ? 2 : 1;
        check(checks, `install:${expectedJobs}-real-committed-jobs`, jobs.length === expectedJobs && committed.length === jobs.length);
        const originalInstalled = snapshot?.suiteLibrary.suites.find((suite) => suite.packageMetadata?.id === 'authoring-acceptance');
        check(checks, action.endsWith('-new-pet') ? 'new-pet:authoring-keeps-new-pet-active' : 'install:original-author-remains-active', snapshot?.suiteLibrary.activeSuiteId === (action.endsWith('-new-pet') ? originalInstalled?.id : originalSuite));
        if (action.endsWith('-new-pet')) {
          const independentlyInstalled = snapshot?.suiteLibrary.suites.find((suite) => suite.packageMetadata?.id === 'authoring-new-pet');
          check(checks, 'new-pet:external-package-committed-as-distinct-suite', Boolean(independentlyInstalled && independentlyInstalled.id !== originalInstalled?.id && committed.some((job) => job.result?.suiteId === independentlyInstalled.id)));
        }
        const installed = generated ? snapshot?.suiteLibrary.suites.find((suite) => suite.packageMetadata?.id === generatedMetadata?.id && suite.packageMetadata?.version === generatedMetadata?.version)
          : originalInstalled;
        check(checks, 'install:canonical-suite-exists', installed?.name === (generated ? generatedMetadata?.name : '验收小宠'));
        if (!generated) check(checks, 'install:persona-lore-and-explicit-route-retained', installed?.aiPersona?.identity.name === '验收小宠'
          && installed.knowledgeSkill?.text === '这是一只用于验证制作闭环的小宠。'
          && installed.actionRoutes?.routes.some((route) => route.trigger.token === 'pet-click.head' && route.selection.type === 'pool' && route.selection.actionGroupIds.includes('greet')) === true);
        if ((action.endsWith('-run') || generated) && installed && originalSuite) {
          await chat?.close(); chat = undefined;
          const activated = await preferences.operations.setActiveSuiteId(installed.id);
          check(checks, 'activation:explicit-operation-committed', activated.status === 'committed');
          stopExecutor?.(); stopExecutor = undefined;
          const context = await createDefaultPetBootstrapContext();
          const installedJob = committed.find((job) => job.result?.suiteId === installed.id);
          if (!installedJob) throw new Error('installed-job-missing');
          const installedSources = new Set(context.installedAssetStoreIndex.assets
            .filter((asset) => asset.packageId === installedJob.packageInstanceId)
            .map((asset) => context.installedAssetRegistry[asset.assetId]?.src)
            .filter((src): src is string => Boolean(src)));
          const { mountPetApp } = await import('../pet-app');
          const root = document.querySelector<HTMLElement>('#app');
          if (!root) throw new Error('pet-root-missing');
          await mountPetApp(root, { appearance: context.appearance, installedAssetRegistry: context.installedAssetRegistry });
          const image = await until(() => root.querySelector<HTMLImageElement>('.pet-card__face--front .pet-image'),
            (value) => Boolean(value?.complete && value.naturalWidth > 16 && value.getBoundingClientRect().width > 0 && installedSources.has(value.currentSrc || value.src)), 'activated-native-pet-image');
          check(checks, 'activation:real-pet-renders-installed-image', Boolean(image));
          facts.activatedImageWidth = image?.naturalWidth ?? null;
          facts.activatedImageHeight = image?.naturalHeight ?? null;
          await image?.decode();
          const imageStyle = image ? getComputedStyle(image) : undefined;
          facts.activatedImagePresentation = {
            imageRect: image?.getBoundingClientRect().toJSON(),
            viewport: { width: innerWidth, height: innerHeight },
            opacity: imageStyle?.opacity, visibility: imageStyle?.visibility, display: imageStyle?.display,
          };
          // Capture this native WebView while it still displays the installed
          // pet. The harness starts with a hidden main window; WebKit does not
          // snapshot its composited image until that window has been presented.
          if (navigator.userAgent.includes('Macintosh')) {
            const main = await WebviewWindow.getByLabel('main');
            if (!main) throw new Error('capture-main-window-missing');
            const wasVisible = await main.isVisible();
            try {
              await main.show();
              await main.setFocus();
              await until(() => document.visibilityState, (value) => value === 'visible', 'capture-main-window-visible');
              await until(async () => {
                await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
                try {
                  await invoke('e2e_report_result', { payload: JSON.stringify({ captureOnly: true, ownView: generated ? 'generated-pet' : 'activated-pet' }) });
                  return true;
                } catch (error) {
                  if (typeof error === 'string' && error.includes('e2e-own-view-empty-snapshot')) return false;
                  throw error;
                }
              }, Boolean, 'capture-nonempty-compositing-frame', 5_000);
            } finally {
              if (!wasVisible) await main.hide();
            }
          }
          await fetch(new URL(`/e2e-control/activated${generated ? '?generated=1' : ''}`, origin), { method: 'POST' }).catch(() => undefined);
          await preferences.operations.setActiveSuiteId(originalSuite);
        }
        facts.installStatus = committed[0]?.status ?? null;
        facts.installedSuiteId = installed?.id ?? null;
        facts.originalSuiteId = originalSuite ?? null;
        if (action.endsWith('-new-pet') && originalSuite) await preferences.operations.setActiveSuiteId(originalSuite);
      }
    } else {
      throw new Error('Unknown Pi Images acceptance phase');
    }
    result.ok = checks.every((entry) => entry.ok);
  } catch (error) {
    result.ok = false;
    result.facts = { ...result.facts, failedStage: stage };
    const native = parseTauriCommandError(error);
    result.error = native ? `native:${native.code}:${native.stage}` : error instanceof Error ? error.message.replace(/[^a-zA-Z0-9_.: -]/g, '').slice(0, 240)
      : typeof error === 'string' && /^[a-z][a-z0-9-]{1,79}$/.test(error) ? error : 'Pi Images acceptance failed';
  } finally {
    clearTimeout(timer);
    stopListening?.();
    await chat?.close().catch(() => {});
    stopExecutor?.();
    unmountPreferences?.();
  }
  result.facts = { ...(result.facts ?? {}), ...facts };
  await invoke('e2e_report_result', { payload: JSON.stringify({ operation: action, ...result }) });
}
