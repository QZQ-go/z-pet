// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createTauriAssistantClient, type AssistantClient, type AssistantSnapshot } from '../assistant/assistant-client';
import { createMemoryConversationStore } from './conversation-memory-store';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from './pet-chat-app';
import type { AiChatPresenceFeedbackSignal } from './pet-chat-presence-feedback-router';

const controllers: PetChatAppController[] = [];
afterEach(() => {
  controllers.splice(0).forEach((controller) => controller.dispose());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function clientFixture() {
  const snapshot: AssistantSnapshot = { suiteId: 'pet-a', workspaceBinding: 'shared', workspacePath: '/local/pet-a', tasks: [], files: [] };
  const client: AssistantClient = {
    snapshot: vi.fn(async () => structuredClone(snapshot)),
    stopTask: vi.fn(async () => { snapshot.tasks = []; }),
    openResult: vi.fn(async () => {}), revealResult: vi.fn(async () => {}), openWorkspace: vi.fn(async () => {}), chooseResource: vi.fn(async () => null),
  };
  return { client, snapshot };
}

function submit(root: HTMLElement) {
  const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
  input.value = '帮我整理笔记';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  root.querySelector('[data-chat-composer]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

describe('assistant integration in the chat app', () => {
  it.each(['file', 'directory'] as const)('selects a %s from the composer without losing the draft', async (kind) => {
    const { client } = clientFixture();
    const path = kind === 'file' ? '/notes/summary.md' : '/notes';
    client.chooseResource = vi.fn(async () => path);
    const root = document.createElement('div'); document.body.append(root);
    controllers.push(mountPetChatApp(root, { assistantClient: client, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '帮我看一下'; input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(root.querySelector('[data-chat-assistant-toolbar]')?.textContent).not.toContain('添加资料');
    root.querySelector<HTMLButtonElement>('[data-chat-attach]')!.click();
    expect(root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!.hidden).toBe(false);
    root.querySelector<HTMLButtonElement>(`[data-assistant-choose="${kind}"]`)!.click();
    await vi.waitFor(() => expect(input.value).toBe(`帮我看一下\n${path}`));
    expect(client.chooseResource).toHaveBeenCalledWith(kind);
    expect(root.querySelector('[data-chat-input]')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!.hidden).toBe(true);
  });

  it('navigates the attachment menu by keyboard and dismisses it without replacing the input', () => {
    const { client } = clientFixture();
    const root = document.createElement('div'); document.body.append(root);
    controllers.push(mountPetChatApp(root, { assistantClient: client, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    const trigger = root.querySelector<HTMLButtonElement>('[data-chat-attach]')!;
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!;
    const key = (value: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
    trigger.focus(); key('ArrowDown');
    expect(document.activeElement).toBe(root.querySelector('[data-chat-add-image]'));
    key('ArrowDown');
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-choose="file"]'));
    key('End');
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-choose="directory"]'));
    key('Escape');
    expect(menu.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    trigger.click(); key('Tab');
    expect(menu.hidden).toBe(true);
    trigger.click();
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu.hidden).toBe(true);
    expect(root.querySelector('[data-chat-input]')).toBe(input);
  });

  it('keeps the image picker usable when native file selection is unavailable', () => {
    const root = document.createElement('div'); document.body.append(root);
    controllers.push(mountPetChatApp(root));
    const imageInput = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]')!;
    const openPicker = vi.spyOn(imageInput, 'click');
    root.querySelector<HTMLButtonElement>('[data-chat-attach]')!.click();
    expect(root.querySelector<HTMLButtonElement>('[data-assistant-choose="file"]')!.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-assistant-choose="directory"]')!.disabled).toBe(true);
    const image = root.querySelector<HTMLButtonElement>('[data-chat-add-image]')!;
    image.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(image);
    image.click();
    expect(openPicker).toHaveBeenCalledOnce();
    expect(root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!.hidden).toBe(true);
  });

  it('keeps ordinary chat usable when file execution prerequisites are missing', async () => {
    const { client } = clientFixture();
    client.capability = vi.fn(async () => ({ available: false, reason: 'pi-node-missing' }));
    const root = document.createElement('div'); document.body.append(root);
    const settings = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'chat-model' });
    const respond: PetChatResponder = async function* (input) {
      yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '可以继续聊天。' };
      yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
    };
    controllers.push(mountPetChatApp(root, { assistantClient: client, respond, aiSettingsStore: settings, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('文件助理组件缺失'));
    // 原因只存在于已关闭的 `+` 菜单内，composer 其他位置没有能力行。
    const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!;
    expect(menu.hidden).toBe(true);
    expect(root.querySelector('[data-assistant-capability]')?.closest('[data-chat-attachment-menu]')).toBe(menu);
    expect(root.querySelector('.pet-chat-workspace__heading [data-assistant-capability]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-chat-attach]')!.click();
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(root.querySelector('[data-chat-add-image]'));
    expect(client.capability).toHaveBeenCalledWith(expect.objectContaining({ providerId: 'openai', modelId: 'chat-model' }));
    submit(root);
    await vi.waitFor(() => expect(root.textContent).toContain('可以继续聊天。'));
    expect(root.querySelector('[data-chat-readiness]')).toBeNull();
    const connection = settings.saveConfiguration({ providerId: 'openai', modelId: 'other-model' });
    expect(client.capability).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: 'chat-model' }));
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')!.click();
    Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]'))
      .find((button) => button.dataset.chatModelOption === JSON.stringify([connection.id, 'other-model']))!.click();
    await vi.waitFor(() => expect(client.capability).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: 'other-model' })));
  });

  it('navigates the capability reason inside the menu and keeps it open when the check recovers', async () => {
    const { client } = clientFixture();
    client.capability = vi.fn(async () => ({ available: false, reason: 'unsupported-route' }));
    const root = document.createElement('div'); document.body.append(root);
    const settings = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'chat-model' });
    controllers.push(mountPetChatApp(root, { assistantClient: client, aiSettingsStore: settings, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).not.toBeNull());

    const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!;
    const key = (value: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-attach]')!.click();
    expect(document.activeElement).toBe(root.querySelector('[data-chat-add-image]'));
    key('ArrowDown');
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-recheck-capability]'));
    key('ArrowDown');
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-choose="file"]'));
    key('End');
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-choose="directory"]'));
    key('Home');
    expect(document.activeElement).toBe(root.querySelector('[data-chat-add-image]'));

    client.capability = vi.fn(async () => ({ available: true, reason: null }));
    const recheck = root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')!;
    recheck.focus();
    recheck.click();
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).toBeNull());
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-choose="file"]'));

    const imageInput = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]')!;
    const openPicker = vi.spyOn(imageInput, 'click');
    root.querySelector<HTMLButtonElement>('[data-chat-add-image]')!.click();
    expect(openPicker).toHaveBeenCalledOnce();
    expect(menu.hidden).toBe(true);
  });

  it('collapses the rail on entering a short window and keeps the toggle and draft available', () => {
    const root = document.createElement('div'); document.body.append(root);
    controllers.push(mountPetChatApp(root, { layoutVariant: 'rail-stage' }));
    const draft = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    draft.value = '继续输入'; draft.dispatchEvent(new Event('input', { bubbles: true }));
    vi.stubGlobal('innerWidth', 560); vi.stubGlobal('innerHeight', 420);
    window.dispatchEvent(new Event('resize'));
    expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-sidebar-collapsed')).toBe('true');
    expect(root.querySelector('[data-chat-input]')).toBe(draft);
    root.querySelector<HTMLButtonElement>('[data-chat-sidebar-toggle]')!.click();
    expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-sidebar-collapsed')).toBe('false');
    root.querySelector('[data-chat-workspace]')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-sidebar-collapsed')).toBe('true');
    expect(draft.value).toBe('继续输入');
  });

  it('maintains visible work while an application request completes', async () => {
    vi.useFakeTimers();
    const { client, snapshot } = clientFixture();
    const root = document.createElement('div'); document.body.append(root);
    let finishWork!: () => void;
    const finishing = new Promise<void>((resolve) => { finishWork = resolve; });
    const onPresenceFeedback = vi.fn(async (_signal: AiChatPresenceFeedbackSignal) => {});
    const respond: PetChatResponder = async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      input.appendTrace?.({ ...ids, traceId: 'test-work', step: 'runner-dispatch', result: 'ok', payloadSummary: { requestId: 'work-task' } });
      yield { type: 'chat-started', ...ids, suiteId: 'pet-a', providerId: 'openai', modelId: 'test-model' };
      yield { type: 'chat-execution-started', ...ids, executionId: 'files', category: 'work' };
      await finishing;
      yield { type: 'chat-execution-ended', ...ids, executionId: 'files', category: 'work', outcome: 'succeeded' };
      yield { type: 'chat-completed', ...ids };
    };
    const controller = mountPetChatApp(root, { assistantClient: client, respond, onPresenceFeedback, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } });
    controllers.push(controller);
    await vi.advanceTimersByTimeAsync(0);
    submit(root);
    await vi.advanceTimersByTimeAsync(10);
    expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'presence-started', slot: 'working' }));
    const working = onPresenceFeedback.mock.lastCall?.[0];
    snapshot.tasks = [{ id: 'work-task', suiteId: 'pet-a', title: '整理笔记', status: 'waiting-host', startedAt: 1, finishedAt: null, operations: [], hostRequest: { id: 'confirmation', taskId: 'work-task', tool: 'skill_run', createdAt: 1 } }];
    await vi.advanceTimersByTimeAsync(800);
    expect(onPresenceFeedback).toHaveBeenLastCalledWith(working);
    expect(root.querySelector('[data-chat-typing]')?.textContent).toContain('正在处理');
    snapshot.tasks[0] = { ...snapshot.tasks[0], status: 'running', hostRequest: null };
    await vi.advanceTimersByTimeAsync(800);
    expect(onPresenceFeedback).toHaveBeenLastCalledWith(working);
    finishWork();
    await vi.advanceTimersByTimeAsync(3000);
  });

  it('shows work during an edited resend before the reply has text and keeps it after stopping', async () => {
    vi.useFakeTimers();
    const { client, snapshot } = clientFixture();
    const root = document.createElement('div');
    document.body.append(root);
    const date = '2026-11-26T04:00:00.000Z';
    const conversationStore = createMemoryConversationStore({ activeSessionId: 'session', sessions: [{
      id: 'session', suiteId: 'pet-a', title: '整理笔记', titleSource: 'user-renamed', createdAt: date, updatedAt: date,
      currentMessageId: 'old-reply', messages: [
        { id: 'old-question', sessionId: 'session', role: 'user', content: '帮我整理笔记', includeInAiHistory: true, createdAt: date },
        { id: 'old-reply', sessionId: 'session', role: 'assistant', content: '旧回复', parentId: 'old-question', includeInAiHistory: true, createdAt: date },
      ],
    }] });
    client.stopTask = vi.fn(async () => {
      snapshot.tasks[0].status = 'cancelled';
      snapshot.tasks[0].finishedAt = Date.now();
    });
    const respond: PetChatResponder = async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      input.appendTrace?.({ ...ids, traceId: 'edited-work', step: 'runner-dispatch', result: 'ok', payloadSummary: { requestId: 'work-task' } });
      snapshot.tasks = [{
        id: 'work-task', suiteId: 'pet-a', ...ids, title: '整理笔记', status: 'running', startedAt: Date.now(), finishedAt: null,
        operations: [{
          id: 'command', tool: 'bash', command: 'pwd', path: '/local/pet-a', code: 'started',
          ok: false, at: Date.now(), bytes: null, backupPath: null,
        }],
      }];
      yield { type: 'chat-execution-started', ...ids, executionId: 'command', category: 'work' };
      await new Promise<void>((resolve) => input.signal?.addEventListener('abort', () => resolve(), { once: true }));
    };
    controllers.push(mountPetChatApp(root, { assistantClient: client, conversationStore, respond, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    await vi.advanceTimersByTimeAsync(0);
    root.querySelector<HTMLButtonElement>('[data-chat-edit-message]')!.click();
    root.querySelector<HTMLButtonElement>('[data-chat-edit-save]')!.click();

    await vi.advanceTimersByTimeAsync(800);
    const messageId = snapshot.tasks[0]?.messageId;
    expect(messageId).toBeTruthy();
    expect(messageId).not.toBe('old-question');
    expect((await conversationStore.getSession({ sessionId: 'session' }))?.historyRevision).toBe(1);
    const work = () => root.querySelector(`[data-chat-assistant-activity="${messageId}"] [data-assistant-task="work-task"]`);
    expect(work()?.getAttribute('data-assistant-task-status')).toBe('running');
    expect(work()?.querySelector('[data-assistant-operation="command"]')?.textContent).toContain('pwd');
    expect(root.querySelector('[data-chat-typing]')?.textContent).toContain('正在处理你的任务');
    // 停止入口只有 composer 一处：工作过程不自带停止按钮，由它同时取消回复并停止任务。
    expect(root.querySelectorAll('[data-chat-stop]')).toHaveLength(1);
    expect(work()?.querySelector('button')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-chat-stop]')!.click();

    await vi.advanceTimersByTimeAsync(0);
    expect(work()?.getAttribute('data-assistant-task-status')).toBe('cancelled');
    expect(work()?.querySelector('[data-assistant-operation="command"]')?.textContent).toContain('pwd');
    expect(root.querySelector('[data-chat-typing], [data-chat-stop]')).toBeNull();
  });

  it('keeps the live work process under the user message without auto-listing created files as deliverables', async () => {
    const { client } = clientFixture();
    const root = document.createElement('div'); document.body.append(root);
    let finish!: () => void;
    const finishing = new Promise<void>((resolve) => { finish = resolve; });
    const respond: PetChatResponder = async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      await finishing;
      yield { type: 'chat-text-delta', ...ids, delta: '整理好了。' };
      yield { type: 'chat-completed', ...ids };
    };
    controllers.push(mountPetChatApp(root, { assistantClient: client, respond, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    submit(root);
    // 答复产生前：工作过程跟在用户消息后面（中间隔着常驻的上下文预算槽）。
    await vi.waitFor(() => {
      const pendingUser = [...root.querySelectorAll<HTMLElement>('article[data-chat-message="user"]')].pop()!;
      const budgetSlot = pendingUser.nextElementSibling;
      expect(budgetSlot?.getAttribute('data-chat-context-budget-slot')).toBe(pendingUser.dataset.chatMessageId);
      expect(budgetSlot?.nextElementSibling?.getAttribute('data-chat-assistant-activity')).toBe(pendingUser.dataset.chatMessageId);
      expect(root.querySelector('[data-chat-assistant-outputs]')).toBeNull();
    });
    finish();
    await vi.waitFor(() => expect(root.textContent).toContain('整理好了。'));
    const user = [...root.querySelectorAll<HTMLElement>('article[data-chat-message="user"]')].pop()!;
    const activity = user.nextElementSibling?.nextElementSibling;
    expect(user.nextElementSibling?.getAttribute('data-chat-context-budget-slot')).toBe(user.dataset.chatMessageId);
    expect(activity?.getAttribute('data-chat-assistant-activity')).toBe(user.dataset.chatMessageId);
    const reply = activity?.nextElementSibling;
    expect(reply?.getAttribute('data-chat-message')).toBe('pet');
    expect(reply?.textContent).toContain('整理好了。');
    expect(reply?.querySelector('[data-chat-assistant-outputs]')).toBeNull();
  });

  it('opens assistant file links and exposes the file actions from the native context menu', async () => {
    const { client } = clientFixture();
    const root = document.createElement('div'); document.body.append(root);
    const respond: PetChatResponder = async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      yield { type: 'chat-text-delta', ...ids, delta: '[报告](file:///local/pet-a/report%20final.pdf)' };
      yield { type: 'chat-completed', ...ids };
    };
    controllers.push(mountPetChatApp(root, { assistantClient: client, respond, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    submit(root);

    const link = await vi.waitFor(() => {
      const rendered = root.querySelector<HTMLAnchorElement>('a[data-chat-file-link]');
      expect(rendered).not.toBeNull();
      return rendered!;
    });
    const path = '/local/pet-a/report final.pdf';
    link.click();
    await vi.waitFor(() => expect(client.openResult).toHaveBeenCalledExactlyOnceWith('pet-a', path, { chatLink: true }));

    // Let the first native file action finish its assistant snapshot refresh.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const contextMenuEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 });
    link.dispatchEvent(contextMenuEvent);
    expect(contextMenuEvent.defaultPrevented).toBe(true);
    const menu = document.querySelector<HTMLElement>('.pet-chat-file-link-menu')!;
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)).toEqual([
      '打开文件', '在文件管理器中定位', '复制文件路径',
    ]);
    menu.querySelector<HTMLButtonElement>('[role="menuitem"]:nth-child(2)')!.click();
    await vi.waitFor(() => expect(client.revealResult).toHaveBeenCalledExactlyOnceWith('pet-a', path, { chatLink: true }));
    expect(document.querySelector('.pet-chat-file-link-menu')).toBeNull();

    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    link.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    document.querySelector<HTMLButtonElement>('.pet-chat-file-link-menu [role="menuitem"]:nth-child(3)')!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(path));
    expect(client.openResult).toHaveBeenCalledTimes(1);
    expect(client.revealResult).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['result-out-of-scope', '文件超出允许打开和定位的范围。', '文件超出允许打开和定位的范围。'],
    ['private-app-data', '此文件路径受保护，无法打开或定位。', '此文件路径受保护，无法打开或定位。'],
    ['unsupported-file-type', '此文件类型不支持直接打开。右键可选择「在文件管理器中定位」。', '此文件类型不支持打开或定位。'],
    ['file-not-found', '文件已不存在，可能已移动或删除。', '文件已不存在，可能已移动或删除。'],
    ['open-failed', '系统未能打开文件。右键可选择「在文件管理器中定位」。', '系统未能定位文件，请重试。'],
    ['state-unavailable', '文件未能打开，请重试。', '文件未能定位，请重试。'],
  ])('shows the reason for %s on left-click and menu reveal', async (code, openMessage, revealMessage) => {
    const { snapshot } = clientFixture();
    const call = vi.fn(async (command: string, _args: Record<string, unknown>) => {
      if (command === 'assistant_open_result' || command === 'assistant_reveal_result') throw code;
      return structuredClone(snapshot);
    });
    const root = document.createElement('div'); document.body.append(root);
    const respond: PetChatResponder = async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      yield { type: 'chat-text-delta', ...ids, delta: '[报告](file:///external/report.pdf)' };
      yield { type: 'chat-completed', ...ids };
    };
    controllers.push(mountPetChatApp(root, {
      assistantClient: createTauriAssistantClient(call), respond, companionIdentity: { suiteId: 'pet-a', name: '小 Z' },
    }));
    submit(root);

    const link = await vi.waitFor(() => {
      const rendered = root.querySelector<HTMLAnchorElement>('a[data-chat-file-link]');
      expect(rendered).not.toBeNull();
      return rendered!;
    });
    const params = { suiteId: 'pet-a', path: '/external/report.pdf', chatLink: true };
    const notice = () => root.querySelector('.pet-chat-assistant__error span')?.textContent;
    link.click();
    await vi.waitFor(() => expect(notice()).toBe(openMessage));
    expect(call).toHaveBeenCalledWith('assistant_open_result', params);

    link.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    document.querySelector<HTMLButtonElement>('.pet-chat-file-link-menu [role="menuitem"]:nth-child(2)')!.click();
    await vi.waitFor(() => expect(notice()).toBe(revealMessage));
    expect(call).toHaveBeenCalledWith('assistant_reveal_result', params);
  });

  it('offers Finder after a package link cannot be opened and clears the error after reveal', async () => {
    const { client } = clientFixture();
    const path = '/local/pet-a/deliverables/ganyu-0.1.2.zpet';
    const root = document.createElement('div'); document.body.append(root);
    const respond: PetChatResponder = async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      yield { type: 'chat-text-delta', ...ids, delta: `[甘雨](file://${path})` };
      yield { type: 'chat-completed', ...ids };
    };
    vi.mocked(client.openResult).mockRejectedValue(new Error('unsupported-file-type'));
    controllers.push(mountPetChatApp(root, { assistantClient: client, respond, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    submit(root);

    const link = await vi.waitFor(() => {
      const rendered = root.querySelector<HTMLAnchorElement>('a[data-chat-file-link]');
      expect(rendered).not.toBeNull();
      return rendered!;
    });
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    link.click();
    await vi.waitFor(() => expect(root.querySelector('.pet-chat-assistant__error span')?.textContent)
      .toBe('此文件类型不支持直接打开。右键可选择「在 Finder 中定位」。'));

    link.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    document.querySelector<HTMLButtonElement>('[data-chat-file-reveal]')!.click();
    await vi.waitFor(() => expect(client.revealResult).toHaveBeenCalledExactlyOnceWith('pet-a', path, { chatLink: true }));
    expect(root.querySelector('.pet-chat-assistant__error')).toBeNull();
  });
});
