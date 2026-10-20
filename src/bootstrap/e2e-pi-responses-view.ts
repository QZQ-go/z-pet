import { invoke } from '@tauri-apps/api/core';
import { appLocalDataDir } from '@tauri-apps/api/path';
import { listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { bootstrapAiPersistence } from '../ai/ai-persistence-bootstrap';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import { openPetChatWindow } from '../shell/pet-chat-window';
import { parseTauriCommandError } from '../shell/tauri-command-policy';

const SERVICE = 'Pi Responses WebView acceptance';
const MODEL = 'pi-responses-model';
const TOKEN = 'zpet-pi-responses-e2e-token';
const RESULT_EVENT = 'z-pet://e2e/pi-responses-result';
type Check = { id: string; ok: boolean; expected?: string | number | boolean; actual?: string | number | boolean };
type Receipt = { ok: boolean; checks: Check[]; facts?: Record<string, unknown>; error?: string };

export function validatePiResponsesFixture(profile: string, fixture: string): string {
  const profileName = profile.split(String.fromCharCode(92)).join('/').split('/').filter(Boolean).pop() ?? '';
  if (!/^com[.]qzq[.]zpet[.]pi-responses-[a-zA-Z0-9-]+$/.test(profileName)) {
    throw new Error('Pi Responses acceptance requires an isolated profile');
  }
  const url = new URL(fixture);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Pi Responses acceptance requires an explicit loopback origin');
  }
  return url.origin;
}

async function until<T>(read: () => T | Promise<T>, ready: (value: T) => boolean, label: string): Promise<T> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (ready(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  throw new Error('Pi Responses settings did not settle: ' + label);
}
function control<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error('Production settings control missing: ' + selector);
  for (let parent = found.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement && !parent.open) parent.querySelector('summary')?.click();
  }
  return found;
}
function click(root: HTMLElement, selector: string): void {
  const button = control<HTMLButtonElement>(root, selector);
  if (button.disabled || button.closest('[hidden]')) throw new Error('Production settings control unavailable: ' + selector);
  button.click();
}
function fill(root: HTMLElement, selector: string, value: string): void {
  const input = control<HTMLInputElement>(root, selector);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
const savedService = (store: AiSettingsStore) => store.getConfigurations().find(entry => entry.serviceName === SERVICE);

/** Explicit debug fixture: production settings controls, native persistence and chat window. */
export async function runPiResponsesWebviewE2e(root: HTMLElement, action: string, fixture: string): Promise<void> {
  const checks: Check[] = [];
  const equal = (id: string, expected: string | number | boolean, actual: string | number | boolean): void => {
    checks.push({ id, ok: expected === actual, expected, actual });
    if (expected !== actual) throw new Error('Pi Responses check failed: ' + id);
  };
  let unmount: (() => void) | undefined;
  let chat: WebviewWindow | undefined;
  let unlisten: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let receipt: Receipt = { ok: false, checks };
  try {
    const origin = validatePiResponsesFixture(await appLocalDataDir(), fixture);
    const persistence = await bootstrapAiPersistence().whenSettled();
    if (persistence.status !== 'ready') throw new Error('Isolated AI persistence unavailable');
    const { aiSettingsStore: store, aiCredentialStore: credentials } = persistence;
    const url = new URL(window.location.href);
    url.searchParams.set('section', 'ai');
    window.history.replaceState(window.history.state, '', url);
    const [{ mountPetConsoleApp }, { createDefaultPetBootstrapContext }] = await Promise.all([
      import('../console/app'), import('./default-pet-context'),
    ]);
    const context = await createDefaultPetBootstrapContext();
    unmount = await mountPetConsoleApp(root, {
      appearance: context.appearance, aiSettingsStore: store, aiCredentialStore: credentials,
      installedAssetRegistry: context.installedAssetRegistry, installedAssetStoreIndex: context.installedAssetStoreIndex,
    });
    if (action === 'pi-responses-save') {
      equal('save:fresh-profile', 0, store.getConfigurations().length);
      click(root, '[data-ai-settings-form-open="create"]');
      click(root, '[data-ai-service-preset-more]');
      click(root, '[data-ai-service-preset-choose="custom-openai-compatible"]');
      fill(root, '[data-ai-setting="serviceName"]', SERVICE);
      fill(root, '[data-ai-setting="baseURL"]', origin + '/v1');
      fill(root, '[data-ai-credential-input]', TOKEN);
      const menu = control<HTMLElement>(root, '[data-ai-form-select-menu="apiFormat"]');
      click(menu, '[data-select-menu-trigger]');
      click(menu, '[data-select-menu-value="openai-responses"]');
      fill(root, '[data-ai-model-list-input]', MODEL);
      click(root, '[data-ai-model-list-add]');
      for (const candidate of [...root.querySelectorAll<HTMLElement>('[data-ai-model-list-item]')]) {
        if (candidate.dataset.aiModelListItem !== MODEL) click(root, '[data-ai-model-list-remove="' + candidate.dataset.aiModelListItem + '"]');
      }
      click(root, '[data-ai-configuration-save]');
      await until(() => root.querySelector('[data-ai-settings-dialog]'), dialog => !dialog, 'save dialog');
      await store.flush?.();
      equal('save:no-probe-record', 0, savedService(store)?.modelTests?.length ?? 0);
    }
    const saved = savedService(store);
    if (!saved) throw new Error('Saved Responses connection missing');
    equal('saved:exact-preset', 'custom-openai-compatible', saved.servicePresetId ?? '');
    equal('saved:responses-protocol', 'openai-responses', saved.apiFormat ?? '');
    equal('saved:exact-endpoint', origin + '/v1', saved.baseURL ?? '');
    equal('saved:exact-model', MODEL, saved.models.filter(model => model.added ?? model.enabled).map(model => model.id).join(','));
    equal('saved:credential-configured', 'configured', credentials.getCredentialStatus(saved.credentialRef).status);
    equal('saved:one-rendered-model', 1, root.querySelectorAll('[data-ai-model-row]').length);
    if (action === 'pi-responses-run') {
      equal('restart:still-unverified', 0, saved.modelTests?.length ?? 0);
      click(root, '[data-ai-model-action="test"]');
      await until(() => savedService(store), value => value?.modelTests?.some(test => test.modelId === MODEL && test.ok) === true, 'probe result');
      await until(() => root.querySelector<HTMLButtonElement>('[data-ai-model-action="test"]')?.disabled, value => value === false, 'probe idle');
      equal('probe:one-successful-model-record', 1, savedService(store)?.modelTests?.filter(test => test.ok && test.modelId === MODEL).length ?? 0);
      const defaultSelect = control<HTMLSelectElement>(root, '[data-ai-default-chat-model-select]');
      defaultSelect.value = JSON.stringify({ configurationId: saved.id, modelId: MODEL });
      defaultSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const titleSelect = control<HTMLSelectElement>(root, '[data-ai-title-task-model-select]');
      const option = [...titleSelect.options].find(option => option.dataset.aiTitleTaskConfigurationId === saved.id && option.dataset.aiTitleTaskModelId === MODEL);
      if (!option) throw new Error('Production automatic title model option missing');
      titleSelect.value = option.value;
      titleSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await store.flush?.();
      equal('title:explicit-model-selection', MODEL, store.getTitleTaskModel()?.modelId ?? '');
    } else if (action === 'pi-responses-reopen') {
      equal('reopen:verified-model', true, saved.modelTests?.some(test => test.modelId === MODEL && test.ok) ?? false);
      equal('reopen:title-model', MODEL, store.getTitleTaskModel()?.modelId ?? '');
    } else if (action !== 'pi-responses-save') throw new Error('Unknown Pi Responses acceptance phase');
    if (action === 'pi-responses-run' || action === 'pi-responses-reopen') {
      const result = new Promise<Receipt>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Pi Responses chat receipt timed out')), 150_000);
        void listen<Receipt>(RESULT_EVENT, event => resolve(event.payload)).then(stop => { unlisten = stop; });
      });
      void result.catch(() => {});
      await until(() => Boolean(unlisten), Boolean, 'result listener');
      if (action === 'pi-responses-run') click(root, '[data-ai-model-action="chat"]');
      // Reopen the saved active session without a connection intent, which could
      // legitimately create a new session when the restored draft is non-empty.
      else await openPetChatWindow();
      chat = await until(() => WebviewWindow.getByLabel('pet-chat'), Boolean, 'native chat window') ?? undefined;
      const chatReceipt = await result;
      checks.push(...chatReceipt.checks);
      receipt.facts = chatReceipt.facts;
      if (!chatReceipt.ok) throw new Error(chatReceipt.error ?? 'Pi Responses chat checks failed');
    }
    receipt.ok = checks.every(check => check.ok);
  } catch (error) {
    const native = parseTauriCommandError(error);
    const safeField = (value: string): string => value.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80);
    receipt.error = native ? `native:${safeField(native.code)}:${safeField(native.stage)}`
      : error instanceof Error && /^(Pi Responses|Production|Isolated|Saved|Unknown) /.test(error.message)
        ? error.message : 'Pi Responses acceptance failed';
  } finally {
    clearTimeout(timer);
    unlisten?.();
    await chat?.close().catch(() => {});
    unmount?.();
  }
  await invoke('e2e_report_result', { payload: JSON.stringify({ operation: action, ...receipt }) });
}
