import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import type { AiCredentialStore } from '../ai/ai-credential-store';
import { openPetChatWindow } from '../shell/pet-chat-window';
import { parseTauriCommandError } from '../shell/tauri-command-policy';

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
  let result: Receipt = { ok: false, checks, facts };
  try {
    const origin = validatePiImagesFixture(await appLocalDataDir(), fixture);
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('Isolated AI persistence unavailable');
    const saved = savedService(persistence.aiSettingsStore);
    const route = action === 'pi-responses-images-reopen'
      ? saved ? { id: saved.id, text: { configurationId: saved.id, modelId: TEXT_MODEL }, vision: { configurationId: saved.id, modelId: VISION_MODEL } } : undefined
      : await configure(persistence.aiSettingsStore, persistence.aiCredentialStore, origin, VISION_MODEL);
    if (!route) throw new Error('Saved Pi Images connection missing');
    check(checks, 'settings:loopback-chat-completions', savedService(persistence.aiSettingsStore)?.apiFormat === 'openai-chat-completions');
    check(checks, 'settings:vision-model-explicit', savedService(persistence.aiSettingsStore)?.models.find((model) => model.id === VISION_MODEL)?.supportsVision === true);
    check(checks, 'settings:text-model-explicitly-no-vision', savedService(persistence.aiSettingsStore)?.models.find((model) => model.id === TEXT_MODEL)?.supportsVision === false);
    facts.configurationId = route.id;
    facts.model = VISION_MODEL;
    if (['pi-responses-images-run', 'pi-responses-images-reopen'].includes(action)) {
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
    } else {
      throw new Error('Unknown Pi Images acceptance phase');
    }
    result.ok = checks.every((entry) => entry.ok);
  } catch (error) {
    const native = parseTauriCommandError(error);
    result.error = native ? `native:${native.code}:${native.stage}` : error instanceof Error ? error.message.replace(/[^a-zA-Z0-9_.: -]/g, '').slice(0, 240) : 'Pi Images acceptance failed';
  } finally {
    clearTimeout(timer);
    stopListening?.();
    await chat?.close().catch(() => {});
  }
  await invoke('e2e_report_result', { payload: JSON.stringify({ operation: action, ...result }) });
}
