// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantClient, AssistantSnapshot, AssistantTask } from '../assistant/assistant-client';
import { createPetChatAssistantController } from './pet-chat-assistant-controller';
import { mountPetChatApp } from './pet-chat-app';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { PetChatMessage } from './pet-chat-session-state';

const cleanup: Array<() => void> = [];
afterEach(() => { cleanup.splice(0).forEach((run) => run()); document.body.innerHTML = ''; });
const message = (id: string, role: 'user' | 'pet', createdAt: number): PetChatMessage => ({ id, role, createdAt, text: id, includeInAiHistory: true });
function work(id: string, messageId: string, startedAt: number, status: AssistantTask['status'] = 'completed'): AssistantTask {
  return { id, suiteId: 'pet', conversationId: 'chat-a', messageId, title: '整理笔记', startedAt, finishedAt: startedAt + 10, status, approval: null,
    operations: [{ id: `${id}-command`, tool: 'bash', path: '/work', command: 'ls -lh notes.md', code: status === 'running' ? 'started' : 'ok', ok: status !== 'running', at: startedAt, bytes: null, backupPath: null }] };
}
function setup(tasks: AssistantTask[]) {
  const state: AssistantSnapshot = { suiteId: 'pet', workspaceBinding: 'shared', workspacePath: '/work', permission: 'approval', files: [], tasks };
  const client: AssistantClient = { snapshot: async () => structuredClone(state), setPermission: async () => state,
    resolveApproval: vi.fn(async () => {}), stopTask: vi.fn(async () => {}), openWorkspace: vi.fn(async () => {}),
    openResult: vi.fn(async () => {}), revealResult: vi.fn(async () => {}), chooseResource: async () => null };
  const root = document.createElement('div'); document.body.append(root);
  const controller = createPetChatAssistantController({ client, suiteId: 'pet', companionName: '小 Z', onOpenSpace: async () => {}, onResourceSelected: () => {} });
  cleanup.push(() => controller.dispose());
  function render(messages: PetChatMessage[], conversationId = 'chat-a') {
    controller.rememberDisclosures();
    controller.setConversation(conversationId, messages);
    // ZP-2026-0183：统一授权入口与生产 composer 同位，独立于消息时间线。
    root.innerHTML = `<section data-chat-messages>${messages.map(m => `<article data-chat-message-id="${m.id}">${m.text}</article>${m.role === 'user' ? controller.activityHtml(m.id) : ''}`).join('')}${controller.activityHtml()}</section>${controller.authorizationHtml()}<textarea></textarea>`;
    controller.bind(root);
  }
  return { root, controller, state, render, client };
}

describe('work in the conversation timeline', () => {
  it('uses exact request identity and hides previous work while a new attempt has not dispatched', async () => {
    const f = setup([work('old-request', 'user', 10), work('new-request', 'user', 40)]);
    const user = message('user', 'user', 1);
    f.render([user, { ...message('answer', 'pet', 60), metadata: { workRequestId: 'old-request' } }]);
    await f.controller.refresh();
    expect(f.root.querySelector('[data-assistant-task]')?.getAttribute('data-assistant-task')).toBe('old-request');
    f.controller.beginAttempt('user');
    f.render([user]);
    expect(f.root.querySelector('[data-assistant-task]')).toBeNull();
    f.render([user, { ...message('plain-answer', 'pet', 80), metadata: { workRequestId: 'none' } }]);
    expect(f.root.querySelector('[data-assistant-task]')).toBeNull();
    f.render([user, { ...message('answer', 'pet', 60), metadata: { workRequestId: 'new-request' } }]);
    expect(f.root.querySelector('[data-assistant-task]')?.getAttribute('data-assistant-task')).toBe('new-request');
  });

  it('shows copied work as provenance without allowing control of the source task', async () => {
    const task = work('original', 'user', 10, 'waiting-approval');
    task.approval = { id: 'approval', taskId: task.id, operation: 'execute', command: 'ls', path: '/work', scope: 'current-task-shell', directory: false, remoteContent: true };
    const f = setup([task]);
    const user = { ...message('copy-user', 'user', 1), origin: { sessionId: 'chat-a', messageId: 'user' } };
    f.render([user, { ...message('copy-answer', 'pet', 30), metadata: { workRequestId: 'original' } }], 'branch');
    await f.controller.refresh();
    expect(f.root.textContent).toContain('来源对话的工作记录');
    expect(f.root.querySelector('[data-assistant-approve]')).toBeNull();
    f.render([user], 'branch');
    expect(f.root.querySelector('[data-assistant-task]')).toBeNull();
  });
  it('renders native history between the persisted user request and answer in the real chat app', async () => {
    const task = work('saved-work', 'request', 10);
    const f = setup([task]);
    const root = document.createElement('div'); document.body.append(root);
    const date = (ms: number) => new Date(ms).toISOString();
    const app = mountPetChatApp(root, { assistantClient: f.client, companionIdentity: { suiteId: 'pet', name: '小 Z' },
      conversationStore: createMemoryConversationStore({ activeSessionId: 'chat-a', sessions: [{
        id: 'chat-a', suiteId: 'pet', title: '笔记整理', titleSource: 'user-renamed', createdAt: date(1), updatedAt: date(30), currentMessageId: 'answer',
        messages: [{ id: 'request', sessionId: 'chat-a', role: 'user', content: '整理笔记', includeInAiHistory: true, createdAt: date(1) },
          { id: 'answer', parentId: 'request', sessionId: 'chat-a', role: 'assistant', content: '整理完成。', includeInAiHistory: true, createdAt: date(30) }],
      }] }),
    });
    cleanup.push(() => app.dispose());
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-task="saved-work"]')).not.toBeNull());
    expect([...root.querySelectorAll('[data-chat-messages] article, [data-assistant-task]')].map(el => el.getAttribute('data-chat-message-id') || el.getAttribute('data-assistant-task'))).toEqual(['request', 'saved-work', 'answer']);
  });

  it('restores multiple completed turns above their own answers, including work completed between polls', async () => {
    const f = setup([work('newer', 'user-2', 40), work('older', 'user-1', 10)]);
    f.render([message('user-1', 'user', 1), message('answer-1', 'pet', 30), message('user-2', 'user', 35), message('answer-2', 'pet', 60), message('ordinary', 'user', 70), message('greeting', 'pet', 80)]);
    await f.controller.refresh();
    expect([...f.root.querySelectorAll('[data-chat-message-id], [data-assistant-task]')].map(el => el.getAttribute('data-chat-message-id') || el.getAttribute('data-assistant-task'))).toEqual(['user-1', 'older', 'answer-1', 'user-2', 'newer', 'answer-2', 'ordinary', 'greeting']);
    f.render([message('other', 'user', 1)], 'chat-b');
    await f.controller.refresh();
    expect(f.root.querySelector('[data-assistant-task]')).toBeNull();
    f.render([message('user-1', 'user', 1), message('answer-1', 'pet', 30)]);
    expect(f.root.querySelector('[data-assistant-task="older"]')).not.toBeNull();
    expect(f.root.querySelector('[data-assistant-task="newer"]')).toBeNull();
  });

  it('only attaches a legacy task after an exact request dispatch association, never by current chat or title', async () => {
    const task = work('legacy-request', 'user', 10, 'running');
    delete task.conversationId; delete task.messageId;
    const f = setup([task]); f.render([message('user', 'user', 1)]);
    await f.controller.refresh();
    expect(f.root.querySelector('[data-assistant-task]')).toBeNull();
    f.controller.registerRequest(task.id, { conversationId: 'chat-a', messageId: 'user' });
    expect(f.root.querySelector('[data-assistant-task]')).not.toBeNull();
    f.render([message('user', 'user', 1)], 'chat-b');
    await f.controller.refresh();
    expect(f.root.querySelector('[data-assistant-task]')).toBeNull();
    expect(f.controller.getStatus()).toBeUndefined();
  });

  it('keeps a selected older response with its original attempt after regenerating', async () => {
    const f = setup([work('retry', 'user-1', 40), work('original', 'user-1', 10)]);
    f.render([message('user-1', 'user', 1), message('answer-old', 'pet', 30)]);
    await f.controller.refresh();
    expect(f.root.querySelector('[data-assistant-task]')?.getAttribute('data-assistant-task')).toBe('original');
    f.render([message('user-1', 'user', 1), message('answer-new', 'pet', 60)]);
    expect(f.root.querySelector('[data-assistant-task]')?.getAttribute('data-assistant-task')).toBe('retry');
  });

  it('opens the active command, collapses after completion and preserves explicit choices across full renders', async () => {
    const task = work('work', 'user', 10, 'running');
    const f = setup([task]);
    const messages = [message('user', 'user', 1)];
    f.render(messages); await f.controller.refresh();
    const detail = () => f.root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="task-work"]')!;
    const command = () => f.root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="operation-work-command"]')!;
    expect(detail().open).toBe(true); expect(command().open).toBe(true);
    expect(command().querySelector('summary')?.textContent).toContain('ls -lh notes.md');
    task.status = 'completed'; task.operations[0].code = 'ok'; task.operations[0].ok = true;
    await f.controller.refresh();
    expect(detail().open).toBe(false); expect(command().open).toBe(false);
    detail().open = true; command().open = true;
    f.render(messages);
    expect(detail().open).toBe(true); expect(command().open).toBe(true);
    const focused = command().querySelector('summary')!; focused.focus();
    f.state.tasks.unshift(work('elsewhere', 'missing', 50));
    await f.controller.refresh();
    expect(document.activeElement).toBe(focused);
  });

  it('keeps a manually collapsed running trace closed as additional steps arrive', async () => {
    const task = work('work', 'user', 10, 'running'); const f = setup([task]);
    f.render([message('user', 'user', 1)]); await f.controller.refresh();
    f.root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="task-work"]')!.open = false;
    task.operations.push({ ...task.operations[0], id: 'next', tool: 'read', path: '/work/notes.md' });
    await f.controller.refresh();
    expect(f.root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="task-work"]')!.open).toBe(false);
    expect([...f.root.querySelectorAll('[data-assistant-operation]')].map(el => el.getAttribute('data-assistant-operation'))).toEqual(['work-command', 'next']);
  });

  it('does not move a reader to the bottom when approval arrives and keeps their draft focused', async () => {
    const task = work('work', 'user', 10, 'running'); const f = setup([task]);
    f.render([message('user', 'user', 1)]); await f.controller.refresh();
    const scroller = f.root.querySelector<HTMLElement>('[data-chat-messages]')!;
    Object.defineProperties(scroller, { scrollHeight: { value: 1600 }, clientHeight: { value: 400 } });
    scroller.scrollTop = 100;
    const input = f.root.querySelector('textarea')!; input.value = '草稿'; input.focus();
    task.status = 'waiting-approval';
    task.approval = { id: 'approval', taskId: task.id, operation: 'execute', command: 'ls', path: '/work', scope: 'current-task-shell', directory: false, remoteContent: true };
    await f.controller.refresh();
    expect(scroller.scrollTop).toBe(100); expect(document.activeElement).toBe(input); expect(input.value).toBe('草稿');
    expect(f.root.querySelector('[data-assistant-approve]')!.closest('details')).toBeNull();
  });

  it.each(['cancelled', 'interrupted', 'failed'] as const)('does not leave a %s command spinning', async status => {
    const task = work('work', 'user', 10, 'running'); task.status = status;
    const f = setup([task]); f.render([message('user', 'user', 1)]); await f.controller.refresh();
    expect(f.root.querySelector('[data-operation-state="running"]')).toBeNull();
    expect(f.root.querySelector('.pet-chat-assistant__record-status')?.textContent).toBe('已停止');
  });
});
