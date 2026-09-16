// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import type { AssistantClient, AssistantSnapshot } from '../assistant/assistant-client';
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
  const snapshot: AssistantSnapshot = { suiteId: 'pet-a', permission: 'approval', workspacePath: '/local/pet-a', tasks: [], files: [] };
  const client: AssistantClient = {
    snapshot: vi.fn(async () => structuredClone(snapshot)),
    setPermission: vi.fn(async (_suite, permission) => { snapshot.permission = permission; return structuredClone(snapshot); }),
    resolveApproval: vi.fn(async () => { snapshot.tasks[0].approval = null; snapshot.tasks[0].status = 'running'; }),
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
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('缺少 Node.js'));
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

  it('ends visible work while waiting for approval and resumes it after approval', async () => {
    vi.useFakeTimers();
    const { client, snapshot } = clientFixture();
    const root = document.createElement('div'); document.body.append(root);
    let finishWork!: () => void;
    const finishing = new Promise<void>((resolve) => { finishWork = resolve; });
    const onPresenceFeedback = vi.fn(async (_signal: AiChatPresenceFeedbackSignal) => {});
    const respond: PetChatResponder = async function* (input) {
      const ids = { conversationId: input.conversationId!, messageId: input.messageId! };
      yield { type: 'chat-started', ...ids, suiteId: 'pet-a', providerId: 'openai', modelId: 'test-model' };
      yield { type: 'chat-execution-started', ...ids, executionId: 'files', category: 'work' };
      await finishing;
      yield { type: 'chat-execution-ended', ...ids, executionId: 'files', category: 'work', outcome: 'succeeded' };
      yield { type: 'chat-completed', ...ids };
    };
    controllers.push(mountPetChatApp(root, { assistantClient: client, respond, onPresenceFeedback, companionIdentity: { suiteId: 'pet-a', name: '小 Z' } }));
    await vi.advanceTimersByTimeAsync(0);
    submit(root);
    await vi.advanceTimersByTimeAsync(10);
    expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'presence-started', slot: 'working' }));
    snapshot.tasks = [{ id: 'work-task', suiteId: 'pet-a', title: '整理笔记', status: 'waiting-approval', startedAt: 1, finishedAt: null, operations: [], approval: { id: 'approval', taskId: 'work-task', path: '/notes', scope: '/notes', operation: 'read', directory: true, remoteContent: true } }];
    await vi.advanceTimersByTimeAsync(800);
    expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'presence-ended', slot: 'working', reason: 'superseded' }));
    expect(root.querySelector('[data-chat-typing]')?.textContent).toContain('等你授权');
    root.querySelector<HTMLButtonElement>('[data-assistant-approve]')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'presence-started', slot: 'working' }));
    finishWork();
    await vi.advanceTimersByTimeAsync(3000);
  });
});
