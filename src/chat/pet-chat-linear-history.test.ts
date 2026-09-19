// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession, ConversationStore } from './conversation-store';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from './pet-chat-app';

const cleanup: PetChatAppController[] = [];
afterEach(() => { cleanup.splice(0).forEach((app) => app.dispose()); document.body.replaceChildren(); });
const date = '2026-09-19T10:00:00.000Z';
function seed(): ConversationSession {
  return { id: 'chat', suiteId: 'pet', title: '原对话', titleSource: 'user-renamed', linearHistory: true, historyRevision: 0,
    createdAt: date, updatedAt: date, currentMessageId: 'a2', messages: ['旧问题', '旧回复', '后续问题', '后续回复'].map((content, sequence) => ({
      id: ['u1', 'a1', 'u2', 'a2'][sequence], parentId: [undefined, 'u1', 'a1', 'u2'][sequence], sequence,
      sessionId: 'chat', role: sequence % 2 ? 'assistant' : 'user', content, includeInAiHistory: true, createdAt: date,
    })) };
}
async function setup(store: ConversationStore = createMemoryConversationStore({ activeSessionId: 'chat', sessions: [seed()] })) {
  const root = document.createElement('div'); document.body.append(root);
  const respond = vi.fn<PetChatResponder>(async function* (input) {
    yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '新回复' };
    yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
  });
  const app = mountPetChatApp(root, { conversationStore: store, respond, companionIdentity: { suiteId: 'pet' } });
  cleanup.push(app);
  await vi.waitFor(() => expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('ready'));
  return { root, respond, store, app };
}
function click(root: HTMLElement, selector: string) {
  const button = root.querySelector<HTMLButtonElement>(selector); expect(button, selector).not.toBeNull(); button!.click();
}
function edit(root: HTMLElement, text = '修改后的问题', id = 'u1') {
  click(root, `[data-chat-edit-message][data-chat-message-id="${id}"]`);
  const input = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')!;
  input.value = text; input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('linear conversation history', () => {
  it('replaces an earlier question and its suffix, persists only the new route, and remounts it', async () => {
    const f = await setup(); edit(f.root);
    expect(f.root.querySelector('[data-chat-message-editor]')?.textContent).toContain('3');
    click(f.root, '[data-chat-edit-save]');
    await vi.waitFor(() => expect(f.respond).toHaveBeenCalledOnce());
    await vi.waitFor(async () => expect((await f.store.getSession({ sessionId: 'chat' }))!.messages.map(m => m.content)).toEqual(['修改后的问题', '新回复']));
    expect(f.respond.mock.calls[0][0].messages).toEqual([{ role: 'user', content: '修改后的问题' }]);
    const saved = (await f.store.getSession({ sessionId: 'chat' }))!;
    expect(saved.messages[0].id).not.toBe('u1');
    expect(saved.historyRevision).toBe(1);
    expect(f.root.querySelector('[data-chat-branch-switcher]')).toBeNull();
    f.app.dispose(); f.root.remove();
    const again = await setup(f.store);
    expect(again.root.querySelector('[data-chat-messages]')?.textContent).toContain('修改后的问题');
    expect(again.root.querySelector('[data-chat-messages]')?.textContent).not.toContain('后续问题');
    expect(await f.store.searchMessages({ query: '后续问题' })).toEqual([]);
  });

  it('keeps the original history and edit draft when the atomic write fails', async () => {
    const store = createMemoryConversationStore({ activeSessionId: 'chat', sessions: [seed()] });
    const replace = vi.spyOn(store, 'replaceTail').mockRejectedValueOnce(new Error('disk full'));
    const f = await setup(store); edit(f.root); click(f.root, '[data-chat-edit-save]');
    await vi.waitFor(() => expect(f.root.querySelector('[data-chat-message-editor] [role="alert"]')).not.toBeNull());
    expect(f.root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')?.value).toBe('修改后的问题');
    expect((await store.getSession({ sessionId: 'chat' }))!.messages).toHaveLength(4);
    expect(f.respond).not.toHaveBeenCalled();
    click(f.root, '[data-chat-edit-save]');
    await vi.waitFor(() => expect(f.respond).toHaveBeenCalledOnce());
    expect(replace).toHaveBeenCalledTimes(2);
  });

  it('forks through a chosen response without generating and keeps the source independent', async () => {
    const f = await setup(); click(f.root, '[data-chat-fork-message][data-chat-message-id="a1"]');
    await vi.waitFor(() => expect(f.root.textContent).toContain('已创建独立分支'));
    const sessions = await f.store.listSessions();
    const branch = sessions.find(s => s.id !== 'chat')!;
    expect(branch.forkedFrom).toEqual({ sessionId: 'chat', messageId: 'a1' });
    const saved = (await f.store.getSession({ sessionId: branch.id }))!;
    expect(saved.messages.map(m => m.content)).toEqual(['旧问题', '旧回复']);
    expect(saved.messages[0].origin).toEqual({ sessionId: 'chat', messageId: 'u1' });
    expect(saved.messages[0].id).not.toBe('u1');
    expect(f.respond).not.toHaveBeenCalled();
    await f.store.deleteSession({ sessionId: 'chat' });
    expect((await f.store.getSession({ sessionId: branch.id }))!.messages).toHaveLength(2);
  });

  it('can preserve the old route by forking directly from an unsaved edit', async () => {
    const f = await setup(); edit(f.root, '分支的新想法'); click(f.root, '[data-chat-edit-fork]');
    await vi.waitFor(() => expect(f.root.textContent).toContain('已创建独立分支'));
    expect(f.root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')?.value).toBe('分支的新想法');
    expect((await f.store.getSession({ sessionId: 'chat' }))!.messages).toHaveLength(4);
    expect(f.respond).not.toHaveBeenCalled();
    click(f.root, '[data-chat-edit-save]');
    await vi.waitFor(() => expect(f.respond).toHaveBeenCalledOnce());
    expect(f.respond.mock.calls[0][0].conversationId).not.toBe('chat');
    expect(f.respond.mock.calls[0][0].messages).toEqual([{ role: 'user', content: '分支的新想法' }]);
  });

  it('explains removal before regenerating an earlier answer and then truncates the suffix', async () => {
    const f = await setup(); click(f.root, '[data-chat-regenerate-message][data-chat-message-id="a1"]');
    expect(f.respond).not.toHaveBeenCalled();
    expect(f.root.querySelector('[aria-label="重新生成确认"]')?.textContent).toContain('2 条消息');
    click(f.root, '[data-chat-regenerate-confirm]');
    await vi.waitFor(() => expect(f.respond).toHaveBeenCalledOnce());
    await vi.waitFor(async () => expect((await f.store.getSession({ sessionId: 'chat' }))!.messages.map(m => m.content)).toEqual(['旧问题', '新回复']));
    expect(f.respond.mock.calls[0][0].messages).toEqual([{ role: 'user', content: '旧问题' }]);
  });

  it('rejects a stale edit after another window appends without losing that message', async () => {
    const f = await setup(); edit(f.root);
    await f.store.appendMessage({ id: 'external', sessionId: 'chat', parentId: 'a2', role: 'user', content: '另一窗口的新消息', expectedHistoryRevision: 0 });
    click(f.root, '[data-chat-edit-save]');
    await vi.waitFor(() => expect(f.root.querySelector('[data-chat-message-editor] [role="alert"]')).not.toBeNull());
    expect((await f.store.getSession({ sessionId: 'chat' }))!.messages).toHaveLength(5);
    expect(f.respond).not.toHaveBeenCalled();
  });

  it('makes migrated alternatives discoverable as archives and restores them explicitly', async () => {
    const legacy = seed(); delete legacy.linearHistory;
    legacy.messages.push({ ...legacy.messages[0], id: 'other-user', content: '另一条旧路线', parentId: 'a1' });
    const f = await setup(createMemoryConversationStore({ sessions: [legacy], activeSessionId: 'chat' }));
    expect(f.root.querySelector('[data-chat-branch-switcher]')).toBeNull();
    click(f.root, '[data-chat-archive-toggle]');
    expect(f.root.querySelector('[data-chat-history-panel]')?.textContent).toContain('旧分支');
    const branch = (await f.store.listSessions({ includeArchived: true })).find(s => s.archivedAt)!;
    click(f.root, `[data-chat-session-row][data-chat-session-id="${branch.id}"]`);
    await vi.waitFor(() => expect(f.root.querySelector('[data-chat-edit-message]')).not.toBeNull());
    expect(f.root.querySelector<HTMLButtonElement>('[data-chat-edit-message]')?.disabled).toBe(true);
    expect(f.root.querySelector<HTMLButtonElement>('[data-chat-regenerate-message]')?.disabled).toBe(true);
    click(f.root, '[data-chat-session-restore]');
    await vi.waitFor(() => expect(f.root.textContent).toContain('已恢复对话'));
    expect((await f.store.getSession({ sessionId: branch.id }))!.archivedAt).toBeUndefined();
    expect(f.root.querySelector<HTMLButtonElement>('[data-chat-edit-message]')?.disabled).toBe(false);
  });
});

it('keeps a normal send as a draft when another window extended the same linear conversation', async () => {
  const f = await setup();
  await f.store.appendMessage({ id: 'external', sessionId: 'chat', parentId: 'a2', role: 'user', content: '另一窗口', expectedHistoryRevision: 0 });
  const input = f.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
  input.value = '本窗口草稿'; input.dispatchEvent(new Event('input', { bubbles: true }));
  click(f.root, '[data-chat-send]');
  await vi.waitFor(() => expect(f.root.textContent).toContain('消息尚未保存'));
  expect(f.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('本窗口草稿');
  expect(f.respond).not.toHaveBeenCalled();
  expect((await f.store.getSession({ sessionId: 'chat' }))!.messages.map(m => m.content)).not.toContain('本窗口草稿');
});


it('can reload after a failed assistant append and continue without retrying the obsolete append', async () => {
  const f = await setup();
  const append = f.store.appendMessage.bind(f.store);
  let failReply = true;
  vi.spyOn(f.store, 'appendMessage').mockImplementation(async input => {
    if (input.role === 'assistant' && failReply) { failReply = false; throw new Error('disk full'); }
    return append(input);
  });
  const send = (text: string) => {
    const input = f.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = text; input.dispatchEvent(new Event('input', { bubbles: true }));
    click(f.root, '[data-chat-send]');
  };
  send('第一条新消息');
  await vi.waitFor(() => expect(f.respond).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(f.root.querySelector('[data-chat-stop]')).toBeNull());
  send('继续的草稿');
  await vi.waitFor(() => expect(f.root.textContent).toContain('消息尚未保存'));
  click(f.root, '[data-chat-history-reload]');
  await vi.waitFor(() => expect(f.root.textContent).not.toContain('消息尚未保存'));
  expect(f.root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('继续的草稿');
  click(f.root, '[data-chat-send]');
  await vi.waitFor(() => expect(f.respond).toHaveBeenCalledTimes(2));
  await vi.waitFor(async () => expect((await f.store.getSession({sessionId:'chat'}))?.messages.map(m => m.content)).toEqual(['旧问题', '旧回复', '后续问题', '后续回复', '第一条新消息', '继续的草稿', '新回复']));
});
