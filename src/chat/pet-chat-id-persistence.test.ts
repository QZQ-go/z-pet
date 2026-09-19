// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryConversationStore } from './conversation-memory-store';
import { mountPetChatApp, type PetChatAppController } from './pet-chat-app';

const controllers: PetChatAppController[] = [];
afterEach(() => controllers.splice(0).forEach((controller) => controller.dispose()));

it('persists replies and failure details without reusing IDs from unloaded history or another window', async () => {
  const store = createMemoryConversationStore();
  await store.createSession({ id: 'session-1', suiteId: 'pet', title: '旧历史' });
  await store.appendMessage({ id: 'message-1', sessionId: 'session-1', role: 'user', content: '旧问题' });
  await store.appendMessage({ id: 'message-2', sessionId: 'session-1', role: 'assistant', content: '旧回复', parentId: 'message-1' });
  await store.createSession({ id: 'session-2', suiteId: 'pet', title: '空会话' });
  await store.setActiveSession({ sessionId: 'session-2' });

  // Match SQLite's global message primary key, including records not hydrated by the UI.
  const messageOwners = new Map([['message-1', 'session-1'], ['message-2', 'session-1']]);
  const append = store.appendMessage.bind(store);
  const collisions: string[] = [];
  vi.spyOn(store, 'appendMessage').mockImplementation(async (input) => {
    if (input.id && messageOwners.has(input.id)) {
      collisions.push(input.id);
      throw new Error('Message ID already exists');
    }
    const message = await append(input);
    messageOwners.set(message.id, message.sessionId);
    return message;
  });
  const getSession = vi.spyOn(store, 'getSession');
  const mount = async () => {
    const root = document.createElement('div');
    controllers.push(mountPetChatApp(root, {
      conversationStore: store,
      companionIdentity: { suiteId: 'pet' },
      async *respond(input) {
        const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
        if (input.messages[input.messages.length - 1]?.content === '失败诊断') {
          yield { type: 'chat-failed', ...ids, error: 'request-timeout', recoverable: true,
            diagnosticSummary: { providerId: 'openai-compatible', modelId: 'test-model', errorKind: 'request-timeout', failureStage: 'chat-request' } };
        } else {
          yield { type: 'chat-text-delta', ...ids, delta: '正常回复' };
          yield { type: 'chat-completed', ...ids };
        }
      },
    }));
    await vi.waitFor(() => expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('ready'));
    return root;
  };
  const firstRoot = await mount();
  await store.createSession({ id: 'session-other-window', suiteId: 'pet', title: '另一窗口' });
  await store.setActiveSession({ sessionId: 'session-other-window' });
  const roots = [firstRoot, await mount()];
  expect(getSession).not.toHaveBeenCalledWith({ sessionId: 'session-1' });

  for (const [index, root] of roots.entries()) {
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = index === 0 ? '正常对话' : '失败诊断';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(() => expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(2));
    root.querySelector<HTMLButtonElement>('[data-chat-new-session]')!.click();
  }
  await vi.waitFor(async () => {
    const summaries = await store.listSessions();
    expect(summaries).toHaveLength(4);
    const sessions = await Promise.all(summaries.map(({ id }) => store.getSession({ sessionId: id })));
    const messages = sessions.flatMap((session) => session?.messages ?? []);
    expect(messages).toHaveLength(6);
    expect(new Set(messages.map(({ id }) => id)).size).toBe(6);
    expect(messages.find(({ content }) => content === '正常回复')?.parentId)
      .toBe(messages.find(({ content }) => content === '正常对话')?.id);
    expect(await store.getAiFailureDiagnostics()).toEqual([
      expect.objectContaining({ errorCode: 'request-timeout', failureStage: 'chat-request', count: 1 }),
    ]);
  });
  expect(collisions).toEqual([]);
  expect((await store.getSession({ sessionId: 'session-1' }))?.messages.map(({ id }) => id))
    .toEqual(['message-1', 'message-2']);
});
