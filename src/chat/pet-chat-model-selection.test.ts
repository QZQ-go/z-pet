// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore, type AiSettingsSnapshot } from '../ai/ai-settings-store';
import { createMemoryConversationStore } from './conversation-memory-store';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from './pet-chat-app';
import { getChatModelKey } from './pet-chat-ai-routing-state';

const controllers: PetChatAppController[] = [];
afterEach(() => { controllers.splice(0).forEach((controller) => controller.dispose()); document.body.innerHTML = ''; });
function setup() {
  const settings = createMemoryAiSettingsStore();
  const personal = settings.saveConfiguration({ providerId: 'openai-compatible', serviceName: 'Personal', baseURL: 'https://personal.example/v1', modelId: 'shared', apiFormat: 'openai-chat-completions' });
  const work = settings.saveConfiguration({ providerId: 'openai-compatible', serviceName: 'Work', baseURL: 'https://work.example/v1', modelId: 'shared', apiFormat: 'openai-chat-completions' });
  const history = createMemoryConversationStore();
  const createResponder = vi.fn(async (_settings: AiSettingsSnapshot): Promise<PetChatResponder> => async function* (input) {
    yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '收到' };
    yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
  });
  const mount = () => {
    const root = document.createElement('div'); document.body.append(root);
    const controller = mountPetChatApp(root, { aiSettingsStore: settings, conversationStore: history, createResponder, companionIdentity: { suiteId: 'pet' } });
    controllers.push(controller);
    return { root, controller };
  };
  return { settings, personal, work, history, createResponder, mount };
}
async function ready(root: HTMLElement) {
  await vi.waitFor(() => expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('ready'));
}
function choose(root: HTMLElement, configurationId: string, modelId = 'shared') {
  root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')!.click();
  const key = getChatModelKey({ configurationId, modelId });
  Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]')).find((button) => button.dataset.chatModelOption === key)!.click();
}
function send(root: HTMLElement, text = '你好') {
  const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
  input.value = text; input.dispatchEvent(new Event('input', { bubbles: true }));
  root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
}

describe('conversation model selection', () => {
  it('switches same-name models across accounts and sends the selected credential reference', async () => {
    const { personal, work, settings, createResponder, mount } = setup();
    const { root } = mount(); await ready(root);
    choose(root, work.id);
    settings.saveConfiguration({ ...personal, serviceName: 'Renamed personal account' });
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Work');
    send(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ credentialRef: work.credentialRef, baseURL: work.baseURL, modelId: 'shared' });
  });

  it('persists a separate choice for each session and restores it after remount', async () => {
    const { personal, work, history, mount } = setup();
    const { root, controller } = mount(); await ready(root);
    const firstId = await history.getActiveSessionId();
    choose(root, work.id);
    send(root);
    await vi.waitFor(() => expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(2));
    root.querySelector<HTMLButtonElement>('[data-chat-new-session]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Personal'));
    choose(root, personal.id);
    await vi.waitFor(async () => {
      const currentId = await history.getActiveSessionId();
      expect(currentId).not.toBe(firstId);
      expect((await history.getSession({ sessionId: currentId! }))?.modelSelection?.configurationId).toBe(personal.id);
      expect((await history.getSession({ sessionId: firstId! }))?.modelSelection?.configurationId).toBe(work.id);
    });
    root.querySelector<HTMLButtonElement>(`[data-chat-session-row][data-chat-session-id="${firstId}"]`)!.click();
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Work');
    await vi.waitFor(async () => expect(await history.getActiveSessionId()).toBe(firstId));
    controller.dispose(); root.remove();
    const resumed = mount(); await ready(resumed.root);
    expect(resumed.root.querySelector('[data-chat-model-label]')?.textContent).toContain('Work');
  });

  it('changes only new-session defaults and blocks a deleted selection without switching accounts', async () => {
    const { personal, work, settings, mount, createResponder } = setup();
    const { root } = mount(); await ready(root);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Personal'));
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '保留草稿'; input.dispatchEvent(new Event('input', { bubbles: true }));
    settings.setModelPoolOrder([{ configurationId: work.id, modelId: 'shared' }, { configurationId: personal.id, modelId: 'shared' }]);
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Personal');
    settings.deleteConfiguration(personal.id);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('重新选择'));
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('保留草稿');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.disabled).toBe(false);
    expect(createResponder).not.toHaveBeenCalled();
    const recovery = root.querySelector<HTMLButtonElement>('[data-chat-replace-model]')!;
    expect(recovery.textContent).toContain('shared');
    recovery.click();
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('保留草稿');
    expect(createResponder).not.toHaveBeenCalled();
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false);
  });

  it('updates and reuses a clean preview when GLM is disabled, then binds the DeepSeek account on first send', async () => {
    const { personal, work, settings, history, createResponder, mount } = setup();
    settings.saveConfiguration({ ...personal, serviceName: 'GLM' });
    settings.saveConfiguration({ ...work, serviceName: 'DeepSeek', modelId: 'deepseek-flash', models: [
      { id: 'deepseek-flash', enabled: false, added: true, source: 'manual' },
    ] });
    const { root, controller } = mount();
    await ready(root);
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('GLM');
    const sessionId = await history.getActiveSessionId();
    expect((await history.getSession({ sessionId: sessionId! }))?.modelSelection).toBeUndefined();

    const configured = settings.getConfigurations();
    settings.saveConfiguration({ ...configured[0], models: configured[0].models.map((model) => ({ ...model, enabled: false })) });
    settings.saveConfiguration({ ...configured[1], models: configured[1].models.map((model) => ({ ...model, enabled: true })) });
    root.querySelector<HTMLButtonElement>('[data-chat-new-session]')!.click();
    expect(controller.getDraftState().sessionId).toBe(sessionId);
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('deepseek-flash');
    expect((await history.getSession({ sessionId: sessionId! }))?.modelSelection).toBeUndefined();

    send(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledOnce());
    expect(createResponder.mock.calls[0][0]).toMatchObject({ modelId: 'deepseek-flash', credentialRef: work.credentialRef });
    await vi.waitFor(async () => expect((await history.getSession({ sessionId: sessionId! }))?.modelSelection).toEqual({
      configurationId: work.id, modelId: 'deepseek-flash',
    }));
  });

  it('honors an older bound empty session when resumed and skips it when starting a new conversation', async () => {
    const { work, history, mount } = setup();
    const older = await history.createSession({
      suiteId: 'pet', modelSelection: { configurationId: work.id, modelId: 'shared' },
    });
    await history.setActiveSession({ sessionId: older.id });
    const { root, controller } = mount();
    await ready(root);
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Work');

    root.querySelector<HTMLButtonElement>('[data-chat-new-session]')!.click();
    expect(controller.getDraftState().sessionId).not.toBe(older.id);
    expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('Personal');
  });

  it('filters by connection name and supports search, arrows and Escape focus return', async () => {
    const { mount } = setup(); const { root } = mount(); await ready(root);
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')!.click();
    const search = root.querySelector<HTMLInputElement>('[data-chat-model-search]')!;
    expect(document.activeElement).toBe(search);
    search.value = 'work'; search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelectorAll('[data-chat-model-option]:not([hidden])')).toHaveLength(1);
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect((document.activeElement as HTMLElement).dataset.chatModelOption).toBeDefined();
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(root.querySelector('[data-chat-model-switch]'));
  });

  it('keeps an explicit geometry-stable check glyph on the selected model radio', async () => {
    const { mount } = setup(); const { root } = mount(); await ready(root);
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')!.click();
    const options = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]'));
    expect(options.length).toBeGreaterThan(1);
    for (const option of options) {
      const mark = option.querySelector('.pet-chat-composer__route-option-check');
      expect(mark, 'every radio renders a check slot').not.toBeNull();
      expect(mark?.getAttribute('aria-hidden')).toBe('true');
      expect(mark?.textContent).toBe(option.getAttribute('aria-checked') === 'true' ? '✓' : '');
    }
    expect(options.filter((option) => option.getAttribute('aria-checked') === 'true')).toHaveLength(1);
  });
});
