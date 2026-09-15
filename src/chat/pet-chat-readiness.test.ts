// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import type { AiCredentialStatus } from '../ai/ai-chat-readiness';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from './pet-chat-app';
import { createMemoryConversationStore } from './conversation-memory-store';

const controllers: PetChatAppController[] = [];
afterEach(() => { controllers.splice(0).forEach((controller) => controller.dispose()); });
function draft(root: HTMLElement, text = '草稿不能丢失') {
  const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input;
}
function submit(root: HTMLElement) {
  root.querySelector('[data-chat-composer]')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
}
function setup(status: AiCredentialStatus = 'available', empty = false) {
  const root = document.createElement('div');
  const store = createMemoryAiSettingsStore(empty ? undefined : { providerId: 'openai', modelId: 'saved-model' });
  const readCredentialStatus = vi.fn(async (): Promise<AiCredentialStatus> => status);
  const respond = vi.fn<PetChatResponder>(async function* (input) {
    yield { type: 'chat-text-delta' as const, conversationId: input.conversationId!, messageId: input.messageId!, delta: '已收到' };
    yield { type: 'chat-completed' as const, conversationId: input.conversationId!, messageId: input.messageId! };
  });
  const createResponder = vi.fn(async () => respond);
  const conversationStore = createMemoryConversationStore();
  controllers.push(mountPetChatApp(root, { aiSettingsStore: store, readCredentialStatus, createResponder, conversationStore }));
  return { root, store, readCredentialStatus, createResponder, conversationStore };
}

describe('chat readiness gates', () => {
  it('blocks Enter and form submission before configuration without persisting a message or thinking', async () => {
    const { root, createResponder, conversationStore } = setup('available', true);
    const input = draft(root);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    submit(root);
    await Promise.resolve();
    expect(root.querySelectorAll('[data-chat-model-option]')).toHaveLength(0);
    expect(root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(root.querySelector('[data-chat-typing]')).toBeNull();
    expect(createResponder).not.toHaveBeenCalled();
    for (const session of await conversationStore.listSessions()) {
      expect((await conversationStore.getSession({ sessionId: session.id }))?.messages).toEqual([]);
    }
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('草稿不能丢失');
  });

  it('unlocks after saving and disables again on deactivation/deletion while preserving draft', async () => {
    const { root, store } = setup('available', true);
    draft(root);
    const configuration = store.saveConfiguration({ providerId: 'openai', modelId: 'my-model' });
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
    expect(root.querySelectorAll('[data-chat-model-option]')).toHaveLength(1);
    store.deactivateConfiguration(configuration.id);
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('草稿不能丢失');
    store.activateConfiguration(configuration.id);
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
    store.deleteConfiguration(configuration.id);
    expect(root.querySelectorAll('[data-chat-model-option]')).toHaveLength(0);
  });

  it('checks credentials again before sending and retains draft when credentials were removed', async () => {
    const { root, readCredentialStatus, createResponder } = setup();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')).toBeNull());
    draft(root);
    readCredentialStatus.mockResolvedValue('missing');
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('API Key'));
    expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(0);
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('草稿不能丢失');
    expect(createResponder).not.toHaveBeenCalled();
    readCredentialStatus.mockResolvedValue('available');
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
    submit(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledTimes(1));
  });

  it('does not replace the composer when a focus refresh leaves readiness unchanged', async () => {
    const { root } = setup();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')).toBeNull());
    const input = draft(root);
    window.dispatchEvent(new Event('focus'));
    await Promise.resolve();
    await Promise.resolve();
    expect(root.querySelector('[data-chat-input]')).toBe(input);
    expect(input.value).toBe('草稿不能丢失');
  });

  it('ignores stale credential results from a previous connection', async () => {
    const { root, store, readCredentialStatus } = setup();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')).toBeNull());
    let finish!: (value: AiCredentialStatus) => void;
    readCredentialStatus.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    store.saveConfiguration({ providerId: 'openai', modelId: 'pending-model', serviceName: 'Pending' });
    store.deactivateConfiguration(store.getActiveConfigurationId()!);
    finish('available');
    await Promise.resolve();
    draft(root);
    expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('尚未配置');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
  });

  it.each(['retry', 'regenerate'])('blocks %s and edited sends when configuration disappears', async (action) => {
    const { root, store, createResponder, conversationStore } = setup();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')).toBeNull());
    if (action === 'retry') createResponder.mockResolvedValueOnce(vi.fn(async function* (input) {
      yield { type: 'chat-failed' as const, conversationId: input.conversationId!, messageId: input.messageId!, error: 'provider-unavailable' as const, recoverable: true };
    }));
    draft(root, '已发送的消息');
    submit(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(root.querySelector('[data-chat-typing]')).toBeNull());
    store.deactivateConfiguration(store.getActiveConfigurationId()!);
    expect(root.querySelector(`[data-chat-${action}-message]`)).not.toBeNull();
    root.querySelectorAll<HTMLButtonElement>('[data-chat-retry-message], [data-chat-regenerate-message]').forEach((button) => {
      expect(button.disabled).toBe(true);
      button.dispatchEvent(new Event('click'));
    });
    root.querySelector<HTMLButtonElement>('[data-chat-edit-message]')?.click();
    draft(root, '编辑但不能发送');
    submit(root);
    await Promise.resolve();
    expect(createResponder).toHaveBeenCalledTimes(1);
    const sessions = await conversationStore.listSessions();
    const session = await conversationStore.getSession({ sessionId: sessions[0].id });
    expect(session?.messages.filter((message) => message.role === 'user').map((message) => message.content)).toEqual(['已发送的消息']);
  });
});
