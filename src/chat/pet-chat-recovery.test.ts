// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession, ConversationStore } from './conversation-store';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from './pet-chat-app';
import { hydrateConversationSession } from './pet-chat-session-state';
import { createAiMessagesFromSession } from './pet-chat-ai-message-projection';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';

const apps: PetChatAppController[] = [];
afterEach(() => { apps.splice(0).forEach(app => app.dispose()); document.body.replaceChildren(); });
const date = '2026-10-12T00:00:00.000Z';
function seed(status: 'streaming' | 'cancelled' | 'failed' | 'interrupted', content = '已保存的部分回复'): ConversationSession {
  return { id: 'chat', suiteId: 'pet', title: '恢复测试', titleSource: 'user-renamed', linearHistory: true, historyRevision: 0,
    createdAt: date, updatedAt: date, currentMessageId: 'a1', messages: [
      { id: 'u1', sessionId: 'chat', role: 'user', content: '原问题', includeInAiHistory: true, createdAt: date },
      { id: 'a1', sessionId: 'chat', role: 'assistant', parentId: 'u1', content, includeInAiHistory: true, metadata: { status }, createdAt: date },
    ] };
}
function success(): PetChatResponder {
  return async function* (input) {
    yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, turnId: input.turnId, delta: '完整回复' };
    yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId!, turnId: input.turnId };
  };
}
async function setup(store: ConversationStore, respond: PetChatResponder = success()) {
  const root = document.createElement('div'); document.body.append(root);
  const presence = vi.fn();
  const responder = vi.fn(respond);
  const aiSettingsStore = createMemoryAiSettingsStore({ configurations: [{ id: 'vision', providerId: 'openai-compatible', baseURL: 'http://127.0.0.1:11434/v1', apiFormat: 'openai-responses', modelId: 'gpt-4o-mini', models: [{ id: 'gpt-4o-mini', enabled: true, source: 'manual', supportsVision: true }] }] });
  aiSettingsStore.setDefaultChatModel({ configurationId: aiSettingsStore.getConfigurations()[0].id, modelId: 'gpt-4o-mini' });
  const app = mountPetChatApp(root, { conversationStore: store, aiSettingsStore, respond: responder, companionIdentity: { suiteId: 'pet' }, onPresenceFeedback: presence });
  apps.push(app);
  await vi.waitFor(() => expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('ready'));
  return { root, responder, presence, app };
}
function click(root: HTMLElement, selector = '[data-chat-retry-message]') {
  const button = root.querySelector<HTMLButtonElement>(selector); expect(button).not.toBeNull(); button!.click();
}
function send(root: HTMLElement) {
  const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
  input.value = '原问题'; input.dispatchEvent(new Event('input', { bubbles: true }));
  click(root, '[data-chat-send]');
}

describe('interrupted chat recovery', () => {
  it.each(['streaming', 'cancelled', 'failed', 'interrupted'] as const)('restores %s, preserves its content and retries the same user once', async status => {
    const store = createMemoryConversationStore({ activeSessionId: 'chat', sessions: [seed(status)] });
    const f = await setup(store);
    expect(f.root.textContent).toContain(status === 'cancelled' ? '已停止' : status === 'failed' ? '本轮失败' : '本轮中断');
    expect(f.root.textContent).toContain('已保存的部分回复');
    expect(f.root.querySelector('[data-chat-stop]')).toBeNull();
    expect(f.responder).not.toHaveBeenCalled();
    click(f.root); click(f.root);
    await vi.waitFor(() => expect(f.root.textContent).toContain('完整回复'));
    expect(f.responder).toHaveBeenCalledOnce();
    expect(f.responder.mock.calls[0][0].messages).toEqual([{ role: 'user', content: '原问题' }]);
    await vi.waitFor(async () => expect((await store.getSession({ sessionId: 'chat' }))!.messages[2]?.metadata?.status).toBe('completed'));
    const saved = (await store.getSession({ sessionId: 'chat' }))!;
    expect(saved.messages.map(m => m.content)).toEqual(['原问题', '已保存的部分回复', '完整回复']);
    expect(saved.messages[2]).toMatchObject({ includeInAiHistory: true, metadata: { status: 'completed' } });
    expect(f.root.querySelector<HTMLButtonElement>('[data-chat-retry-message]')?.disabled).toBe(true);
    f.app.dispose();
    const reopened = await setup(store);
    expect(reopened.root.textContent).toContain('已保存的部分回复');
    expect(createAiMessagesFromSession(hydrateConversationSession(saved))).toEqual([
      { role: 'user', content: '原问题' }, { role: 'assistant', content: '完整回复' },
    ]);
  });

  it('saves an empty active reply before text, recovers it after closing, and rejects the late reply', async () => {
    const store = createMemoryConversationStore();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const f = await setup(store, async function* (input) {
      await gate;
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '迟到回复' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    });
    send(f.root);
    await vi.waitFor(() => expect(f.responder).toHaveBeenCalledOnce());
    const sessionId = f.responder.mock.calls[0][0].conversationId!;
    const active = (await store.getSession({ sessionId }))!;
    expect(active.messages[1]).toMatchObject({ content: '', includeInAiHistory: false, metadata: { status: 'streaming' } });
    f.app.dispose();
    await vi.waitFor(async () => expect((await store.getSession({ sessionId }))!.messages[1]?.metadata?.status).toBe('interrupted'));
    release();
    const reopened = await setup(store);
    expect(reopened.root.textContent).toContain('本轮中断');
    expect(reopened.root.querySelector('[data-chat-retry-message]')).not.toBeNull();
    expect(reopened.root.querySelector('[data-chat-stop]')).toBeNull();
    expect((await store.getSession({ sessionId }))!.messages[1]).toMatchObject({ content: '', metadata: { status: 'interrupted', interruptionReason: 'disposed' } });
    expect(reopened.root.textContent).not.toContain('迟到回复');
    await vi.waitFor(() => expect(f.presence.mock.calls.some(([event]) => event.type === 'presence-ended')).toBe(true));
    expect(f.presence.mock.calls.some(([event]) => event.type === 'presence-started' && event.slot === 'responding')).toBe(false);
  });

  it('retains every failed retry, uses distinct turns and succeeds without duplicating the image user', async () => {
    const session = seed('interrupted');
    session.messages[0].attachments = [{ id: 'img', sessionId: 'chat', messageId: 'u1', kind: 'image', mediaType: 'image/png', displayName: 'reference.png', sizeBytes: 1, storageRef: 'data:image/png;base64,eA==', dataUrl: 'data:image/png;base64,eA==', createdAt: date }];
    const store = createMemoryConversationStore({ activeSessionId: 'chat', sessions: [session] });
    let attempt = 0;
    const f = await setup(store, async function* (input) {
      if (++attempt < 3) {
        yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: `尝试${attempt}` };
        yield { type: 'chat-failed', conversationId: input.conversationId!, messageId: input.messageId!, error: 'provider-unavailable', recoverable: true };
      } else yield* success()(input);
    });
    for (let count = 1; count <= 3; count++) {
      click(f.root, '[data-chat-retry-message][data-chat-message-id="a1"]');
      await vi.waitFor(() => expect(f.responder.mock.calls.length, f.root.querySelector('[data-chat-messages]')?.textContent ?? '').toBe(count));
      await vi.waitFor(() => expect(f.root.querySelector('[data-chat-stop]')).toBeNull());
    }
    await vi.waitFor(async () => expect((await store.getSession({ sessionId: 'chat' }))!.messages[4]?.metadata?.status).toBe('completed'));
    const calls = f.responder.mock.calls.map(([input]) => input);
    expect(new Set(calls.map(input => input.turnId)).size).toBe(3);
    expect(calls.map(input => input.messageId)).toEqual(['u1', 'u1', 'u1']);
    expect(calls.every(input => JSON.stringify(input.messages) === JSON.stringify(calls[0].messages))).toBe(true);
    const saved = (await store.getSession({ sessionId: 'chat' }))!;
    expect(saved.messages.map(m => m.content)).toEqual(['原问题', '已保存的部分回复', '尝试1', '尝试2', '完整回复']);
    expect(saved.messages.filter(m => m.role === 'user')).toHaveLength(1);
    expect(saved.messages[0].attachments).toHaveLength(1);
  });

  it('requires confirmation for a historical retry, retaining failed attempts and excluding the later user', async () => {
    const session = seed('failed');
    session.messages.push({ id: 'u2', sessionId: 'chat', parentId: 'a1', role: 'user', content: '后续问题', includeInAiHistory: true, createdAt: date });
    session.currentMessageId = 'u2';
    const f = await setup(createMemoryConversationStore({ activeSessionId: 'chat', sessions: [session] }));
    click(f.root);
    expect(f.responder).not.toHaveBeenCalled();
    expect(f.root.querySelector('[aria-label="重新生成确认"]')?.textContent).toContain('后续 1 条消息');
    click(f.root, '[data-chat-regenerate-confirm]');
    await vi.waitFor(() => expect(f.root.textContent).toContain('完整回复'));
    expect(f.root.textContent).toContain('已保存的部分回复');
    expect(f.responder.mock.calls[0][0].messages).toEqual([{ role: 'user', content: '原问题' }]);
    expect(f.root.querySelector('[data-chat-messages]')?.textContent).not.toContain('后续问题');
  });

  it('marks an empty stream failed and a user stop cancelled, including before the first delta', async () => {
    const store = createMemoryConversationStore();
    const f = await setup(store, async function* () {});
    send(f.root);
    await vi.waitFor(() => expect(f.root.textContent).toContain('本轮失败'));
    expect(f.root.querySelector('[data-chat-retry-message]')).not.toBeNull();
    expect(f.root.querySelector('[data-chat-message="user"]')?.textContent).toContain('原问题');
    expect(f.app.getDraftText()).toBe('');
    f.app.dispose();
    const stopped = await setup(createMemoryConversationStore(), async function* (input) {
      await new Promise<void>(resolve => input.signal!.addEventListener('abort', () => resolve(), { once: true }));
    });
    send(stopped.root);
    await vi.waitFor(() => expect(stopped.responder).toHaveBeenCalledOnce());
    click(stopped.root, '[data-chat-stop]');
    expect(stopped.root.textContent).toContain('已停止');
    expect(stopped.root.textContent).not.toContain('本轮失败');
    expect(stopped.root.querySelector('[data-chat-retry-message]')).not.toBeNull();
    expect(stopped.root.querySelector('[data-chat-message="user"]')?.textContent).toContain('原问题');
    expect(stopped.app.getDraftText()).toBe('');
  });

  it('preserves new input typed while the previous message is being saved', async () => {
    const store = createMemoryConversationStore();
    let finishSaving!: () => void;
    const saving = new Promise<void>(resolve => { finishSaving = resolve; });
    const appendMessage = vi.fn(async (input: Parameters<ConversationStore['appendMessage']>[0]) => {
      await saving;
      return store.appendMessage(input);
    });
    const f = await setup({ ...store, appendMessage }, async function* () {});
    send(f.root);
    await vi.waitFor(() => expect(appendMessage).toHaveBeenCalledOnce());
    const input = f.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '下一条草稿';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    finishSaving();
    await vi.waitFor(() => expect(f.root.textContent).toContain('本轮失败'));
    expect(f.root.querySelector('[data-chat-message="user"]')?.textContent).toContain('原问题');
    expect(f.app.getDraftText()).toBe('下一条草稿');
  });
});
