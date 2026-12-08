// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import type { AiCredentialStatus, AiCredentialStatusReader } from '../ai/ai-chat-readiness';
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
  const readCredentialStatus = vi.fn<AiCredentialStatusReader>().mockResolvedValue(status);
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

  it('unlocks after first save and blocks on deletion while preserving the draft', async () => {
    const { root, store } = setup('available', true);
    draft(root);
    const configuration = store.saveConfiguration({ providerId: 'openai', modelId: 'my-model' });
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
    expect(root.querySelectorAll('[data-chat-model-option]')).toHaveLength(1);
    store.deleteConfiguration(configuration.id);
    expect(root.querySelectorAll('[data-chat-model-option]')).toHaveLength(0);
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('草稿不能丢失');
  });

  it('checks credentials again before sending and retains draft when credentials were removed', async () => {
    const { root, readCredentialStatus, createResponder } = setup();
    // 历史水合完成前发送门禁会拦截提交，先等 ready 再验证凭据缺失的拦截。
    await vi.waitFor(() => expect(root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull());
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

  it('keeps the pending credential check silent while still gating the send', async () => {
    const root = document.createElement('div');
    const store = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'saved-model' });
    let finish!: (status: AiCredentialStatus) => void;
    const readCredentialStatus = vi.fn(() => new Promise<AiCredentialStatus>((resolve) => { finish = resolve; }));
    const createResponder = vi.fn(async () => vi.fn<PetChatResponder>(async function* (input) {
      yield { type: 'chat-completed' as const, conversationId: input.conversationId!, messageId: input.messageId! };
    }));
    controllers.push(mountPetChatApp(root, {
      aiSettingsStore: store,
      readCredentialStatus,
      createResponder,
      conversationStore: createMemoryConversationStore(),
    }));

    const input = draft(root);
    expect(readCredentialStatus).toHaveBeenCalled();
    expect(root.querySelector('[data-chat-readiness]')).toBeNull();
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.placeholder).toBe('正在检查 AI 配置…');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
    submit(root);
    await Promise.resolve();
    expect(createResponder).not.toHaveBeenCalled();

    finish('available');
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
    expect(root.querySelector('[data-chat-readiness]')).toBeNull();
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('草稿不能丢失');
    expect(input.value).toBe('草稿不能丢失');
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
    await vi.waitFor(() => expect(root.querySelector('[data-chat-model-label]')?.textContent).toContain('saved-model'));
    let finish!: (value: AiCredentialStatus) => void;
    const pending = store.saveConfiguration({ providerId: 'openai', modelId: 'pending-model', serviceName: 'Pending' });
    readCredentialStatus.mockImplementation(async (settings): Promise<AiCredentialStatus> =>
      settings.modelId === pending.modelId ? new Promise((resolve) => { finish = resolve; }) : 'available');
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.click();
    Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]')).find((button) => button.textContent?.includes('pending-model'))?.click();
    store.deleteConfiguration(pending.id);
    finish('available');
    await Promise.resolve();
    draft(root);
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')?.textContent).toContain('已不可用'));
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
  });

  it.each(['retry', 'regenerate'])('blocks %s and edited sends when configuration disappears', async (action) => {
    const { root, store, createResponder, conversationStore } = setup();
    draft(root, '已发送的消息');
    // 检查期保持静默：用"草稿可发送"判断 readiness 已就绪。
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
    if (action === 'retry') createResponder.mockResolvedValueOnce(vi.fn(async function* (input) {
      yield { type: 'chat-failed' as const, conversationId: input.conversationId!, messageId: input.messageId!, error: 'provider-unavailable' as const, recoverable: true };
    }));
    submit(root);
    await vi.waitFor(() => expect(createResponder).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(root.querySelector('[data-chat-typing]')).toBeNull());
    store.deleteConfiguration(store.getActiveConfigurationId()!);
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
