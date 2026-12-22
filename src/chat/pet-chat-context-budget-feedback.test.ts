// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPetChatAiResponder } from './pet-chat-ai-responder';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from './pet-chat-app';
import { createMemoryConversationStore } from './conversation-memory-store';
import { createConversationStoreFromPetChatHistoryStore } from './conversation-history-store-adapter';
import { createMemoryPetChatHistoryStore } from './pet-chat-history-store';
import type { ConversationContextBudget, ConversationSession, ConversationStore } from './conversation-store';
import { MAX_AI_CONTEXT_CHARS } from './pet-chat-ai-message-projection';

const controllers: PetChatAppController[] = [];
afterEach(() => { controllers.splice(0).forEach((controller) => controller.dispose()); document.body.replaceChildren(); });

function session(count: number, contextBudget?: ConversationContextBudget): ConversationSession {
  const messages = Array.from({ length: count }, (_, index) => ({
    id: `m-${index}`, sessionId: 'session-1', parentId: index ? `m-${index - 1}` : undefined,
    role: index % 2 ? 'assistant' as const : 'user' as const, content: `历史 ${index}`,
    includeInAiHistory: true, createdAt: new Date(index + 1).toISOString(),
    ...(index === count - 1 && contextBudget ? { metadata: { contextBudget } } : {}),
  }));
  return { id: 'session-1', title: '预算验收', titleSource: 'user-renamed', createdAt: new Date(1).toISOString(), updatedAt: new Date(count + 1).toISOString(), currentMessageId: messages[messages.length - 1]?.id, messages };
}

function completedResponder(observe?: (input: Parameters<PetChatResponder>[0]) => void): PetChatResponder {
  return async function* (input) {
    observe?.(input);
    const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
    yield { type: 'chat-started', ...ids, suiteId: 'mock', providerId: 'mock', modelId: 'mock' };
    yield { type: 'chat-text-delta', ...ids, delta: '第一段。' };
    yield { type: 'chat-text-delta', ...ids, delta: '第二段。' };
    yield { type: 'chat-completed', ...ids };
  };
}

async function mount(store: ConversationStore, respond = completedResponder()): Promise<HTMLElement> {
  const root = document.createElement('div');
  document.body.append(root);
  controllers.push(mountPetChatApp(root, { conversationStore: store, respond }));
  await vi.waitFor(() => expect(root.querySelector('[data-chat-history-summary]')?.textContent).not.toContain('加载'));
  return root;
}

async function send(root: HTMLElement, text = '继续聊聊'): Promise<void> {
  const before = root.querySelectorAll('[data-chat-message]').length;
  const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
  await vi.waitFor(() => {
    expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(before + 2);
    expect(root.querySelector('[data-chat-stop]')).toBeNull();
  });
}

describe('context budget feedback', () => {
  it('does not warn before reduction, including at the exact 40 message boundary', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'session-1', sessions: [session(39)] });
    const root = await mount(store);
    expect(root.querySelector('[data-chat-context-budget-notice]')).toBeNull();
    await send(root);
    expect(root.querySelector('[data-chat-context-budget-notice]')).toBeNull();
    expect((await store.getSession({ sessionId: 'session-1' }))?.messages[39]?.metadata?.contextBudget).toBeUndefined();
  });

  it('shows one notice across deltas and consecutive reduced turns without adding model or history messages', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'session-1', sessions: [session(40)] });
    const requests: Parameters<PetChatResponder>[0][] = [];
    const root = await mount(store, completedResponder((input) => requests.push(input)));
    await send(root);
    const notice = root.querySelector('[data-chat-context-budget-notice]')!;
    expect(root.querySelectorAll('[data-chat-context-budget-notice]')).toHaveLength(1);
    // 提示跟随最近有效用户轮次，落在用户消息与工作过程之间，且不在 composer。
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]')!;
    const slot = notice.closest<HTMLElement>('[data-chat-context-budget-slot]')!;
    expect(messages.contains(slot)).toBe(true);
    expect(notice.closest('[data-chat-composer]')).toBeNull();
    expect(root.querySelectorAll('[data-chat-context-budget-slot]:not(:empty)')).toHaveLength(1);
    const lastUser = [...messages.querySelectorAll<HTMLElement>('article[data-chat-message="user"]')].pop()!;
    expect(lastUser.nextElementSibling).toBe(slot);
    const activity = slot.nextElementSibling;
    expect(activity?.getAttribute('data-chat-assistant-activity')).toBe(lastUser.dataset.chatMessageId);
    const reply = activity?.nextElementSibling;
    expect(reply?.getAttribute('data-chat-message')).toBe('pet');
    expect(reply?.querySelector('[data-chat-assistant-outputs]')).toBeNull();
    expect(root.querySelector('[data-chat-input]')).toBe(document.activeElement);
    Object.defineProperties(messages, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } });
    messages.scrollTop = 37;
    root.querySelector<HTMLButtonElement>('[data-chat-context-budget-dismiss]')!.click();
    expect(root.querySelector('[data-chat-context-budget-notice]')?.getAttribute('data-chat-context-budget-dismissed')).toBe('true');
    // 忽略后保留占位节点，并保留用户回看历史时的阅读锚点。
    expect(messages.contains(slot)).toBe(true);
    expect(messages.scrollTop).toBe(37);
    expect(root.querySelector('[data-chat-input]')).toBe(document.activeElement);
    await send(root, '下一轮');
    expect(root.querySelectorAll('[data-chat-context-budget-notice]')).toHaveLength(1);
    expect(root.querySelector('[data-chat-context-budget-notice]')?.getAttribute('data-chat-context-budget-dismissed')).toBe('false');
    // 完整 render 会重建消息区，重新取当前节点再断言提示跟随新的用户轮次。
    const nextMessages = root.querySelector<HTMLElement>('[data-chat-messages]')!;
    const nextSlot = root.querySelector('[data-chat-context-budget-notice]')!.closest<HTMLElement>('[data-chat-context-budget-slot]')!;
    const nextLastUser = [...nextMessages.querySelectorAll<HTMLElement>('article[data-chat-message="user"]')].pop()!;
    expect(nextSlot).not.toBe(slot);
    expect(nextLastUser.nextElementSibling).toBe(nextSlot);
    expect(root.querySelectorAll('[data-chat-context-budget-slot]:not(:empty)')).toHaveLength(1);
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests.map((request) => request.messages))).not.toContain('上下文');
    await vi.waitFor(async () => expect((await store.getSession({ sessionId: 'session-1' }))?.messages).toHaveLength(44));
    expect((await store.getSession({ sessionId: 'session-1' }))?.messages.some((message) => message.content.includes('上下文提示'))).toBe(false);
  });

  it('shows the over-limit notice when the turn was refused before sending', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'session-1', sessions: [session(2)] });
    const root = await mount(store, async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      input.onContextBudget?.('over-limit');
      yield { type: 'chat-failed', ...ids, error: 'context-over-limit', recoverable: true };
    });
    await send(root);

    const notice = root.querySelector<HTMLElement>('[data-chat-context-budget-notice]')!;
    expect(notice).not.toBeNull();
    expect(root.querySelector('[data-chat-context-budget-summary]')?.textContent).toContain('未发送');
    expect(notice.textContent).toContain('模型没有收到请求');
    expect(notice.dataset.chatContextBudgetKind).toBe('over-limit');
    await vi.waitFor(async () => expect((await store.getSession({ sessionId: 'session-1' }))?.messages[2]?.metadata?.contextBudget).toBe('over-limit'));
  });

  it('restores the exact final assembly result from the user turn after an assistant reply and reopen', async () => {
    const requests: unknown[] = [];
    const respond = createPetChatAiResponder({
      service: { streamTextChat(input) { requests.push(input.messages); return completedResponder()(input); }, testConnection() { throw new Error('unused'); } },
      providerId: 'openai', modelId: 'mock', suiteId: 'mock',
    });
    const saved = session(1);
    saved.messages[0].content = '旧背景'.repeat(Math.floor((MAX_AI_CONTEXT_CHARS - 200) / 3));
    const backing = createMemoryPetChatHistoryStore({ schemaVersion: 2, activeSessionId: saved.id, sessions: [saved] });
    const store = createConversationStoreFromPetChatHistoryStore(backing);
    const root = await mount(store, respond);
    await send(root);
    expect(root.querySelector('[data-chat-context-budget-summary]')?.textContent).toContain('压缩');
    expect(root.querySelector('[data-chat-context-budget-details]')?.textContent).toContain('更早的内容以一段摘要');
    await vi.waitFor(async () => expect((await store.getSession({ sessionId: saved.id }))?.messages[1]?.metadata?.contextBudget).toBe('summarized'));
    const before = root.querySelector('[data-chat-context-budget-summary]')?.textContent;
    controllers.pop()!.dispose();
    root.remove();
    const reopened = await mount(createConversationStoreFromPetChatHistoryStore(backing));
    expect(reopened.querySelector('[data-chat-context-budget-summary]')?.textContent).toBe(before);
    expect(JSON.stringify(requests)).not.toContain('聊天记录仍保留');
    const details = reopened.querySelector<HTMLDetailsElement>('[data-chat-context-budget-details]')!;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    details.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(details.querySelector('summary'));
  });

  it('keeps the same notice, focus and reading position while text deltas arrive', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'session-1', sessions: [session(40)] });
    let nextDelta: () => void = () => {};
    let finish: () => void = () => {};
    const root = await mount(store, async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      yield { type: 'chat-started', ...ids, suiteId: 'mock', providerId: 'mock', modelId: 'mock' };
      yield { type: 'chat-text-delta', ...ids, delta: '第一段。' };
      await new Promise<void>((resolve) => { nextDelta = resolve; });
      yield { type: 'chat-text-delta', ...ids, delta: '第二段。' };
      await new Promise<void>((resolve) => { finish = resolve; });
      yield { type: 'chat-completed', ...ids };
    });
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.focus(); input.value = '继续聊聊';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(() => expect(root.textContent).toContain('第一段。'));
    const notice = root.querySelector('[data-chat-context-budget-notice]');
    const focusedInput = root.querySelector('[data-chat-input]');
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]')!;
    Object.defineProperties(messages, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } });
    messages.scrollTop = 37;
    nextDelta();
    await vi.waitFor(() => expect(root.textContent).toContain('第二段。'));
    expect(root.querySelector('[data-chat-context-budget-notice]')).toBe(notice);
    expect(document.activeElement).toBe(focusedInput);
    expect(messages.scrollTop).toBe(37);
    finish();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-stop]')).toBeNull());
  });

  it('keeps the reading position pinned to the latest message when the reader is near the bottom', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'session-1', sessions: [session(40)] });
    const root = await mount(store);
    await send(root);
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]')!;
    Object.defineProperties(messages, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } });
    // 贴底跟随：同一套判定同时服务提示插入与忽略，避免插入后把最新消息推出视口。
    messages.scrollTop = 795;
    root.querySelector<HTMLButtonElement>('[data-chat-context-budget-dismiss]')!.click();
    expect(messages.scrollTop).toBe(messages.scrollHeight);
  });

  it('announces the notice once from the message log without a nested live region', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'session-1', sessions: [session(40)] });
    const root = await mount(store);
    await send(root);
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]')!;
    const notice = root.querySelector<HTMLElement>('[data-chat-context-budget-notice]')!;
    expect(messages.getAttribute('role')).toBe('log');
    expect(messages.getAttribute('aria-live')).toBe('polite');
    expect(messages.contains(notice)).toBe(true);
    expect(notice.querySelector('[role="status"], [aria-live]')).toBeNull();
  });

  it('restores the notice control focus after a full render', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'session-1', sessions: [session(40)] });
    const root = await mount(store);
    await send(root);
    root.querySelector<HTMLElement>('[data-chat-context-budget-summary]')!.focus();
    controllers[controllers.length - 1].setCompanionIdentity({ name: '当前桌宠' });
    expect(root.querySelector('[data-chat-context-budget-summary]')).toBe(document.activeElement);
  });

  it('uses only the latest user turn marker and restores it after an unrelated full render', async () => {
    const saved = session(3, 'full');
    saved.messages[0].metadata = { contextBudget: 'trimmed' };
    const store = createMemoryConversationStore({ activeSessionId: saved.id, sessions: [saved] });
    const root = await mount(store);
    expect(root.querySelector('[data-chat-context-budget-notice]')).toBeNull();
    await store.updateMessageContent({ sessionId: saved.id, messageId: 'm-2', content: 'latest', metadata: { contextBudget: 'trimmed' } });
    controllers.pop()!.dispose(); root.remove();
    const next = await mount(store);
    const details = next.querySelector<HTMLDetailsElement>('[data-chat-context-budget-details]')!;
    details.open = true; details.dispatchEvent(new Event('toggle'));
    controllers[controllers.length - 1].setCompanionIdentity({ name: '当前桌宠' });
    expect(next.querySelector<HTMLDetailsElement>('[data-chat-context-budget-details]')?.open).toBe(true);
    expect(next.querySelector('[data-chat-context-budget-notice]')?.closest('[data-chat-context-budget-slot]')?.getAttribute('data-chat-context-budget-slot')).toBe('m-2');
  });
});
