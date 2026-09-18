// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantCapability, AssistantClient, AssistantSnapshot, AssistantTask } from '../assistant/assistant-client';
import { createPetChatAssistantController } from './pet-chat-assistant-controller';

function waitingTask(suiteId = 'pet-a'): AssistantTask {
  return {
    id: `task-${suiteId}`, suiteId, title: '总结 Windows 运维记录', status: 'waiting-approval',
    startedAt: 1, finishedAt: null, operations: [],
    approval: { id: `approval-${suiteId}`, taskId: `task-${suiteId}`, path: '/notes/Windows/记录.md', scope: '/notes/Windows', operation: 'read', directory: true, remoteContent: true },
  };
}

function fixture(suiteId = 'pet-a', tasks = [waitingTask(suiteId)]): AssistantSnapshot {
  return { suiteId, workspacePath: `/local/assistant/${suiteId}`, permission: 'approval', tasks, files: [] };
}

function createClient(initial = fixture()) {
  let state = initial;
  const client = {
    snapshot: vi.fn(async () => structuredClone(state)),
    setPermission: vi.fn(async (_suite: string, permission: 'approval' | 'full') => { state = { ...state, permission }; return structuredClone(state); }),
    resolveApproval: vi.fn(async (_suite: string, _task: string, _approval: string, allow: boolean) => {
      state.tasks[0] = { ...state.tasks[0], status: allow ? 'running' : 'failed', approval: null };
    }),
    stopTask: vi.fn(async () => { state.tasks = state.tasks.map((task) => ({ ...task, status: 'cancelled', approval: null })); }),
    openWorkspace: vi.fn(async () => {}), openResult: vi.fn(async () => {}), revealResult: vi.fn(async () => {}),
    chooseResource: vi.fn(async () => '/notes/selected.md'),
  } satisfies AssistantClient;
  return { client, set(next: AssistantSnapshot) { state = next; } };
}

const cleanups: Array<() => void> = [];
afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); vi.useRealTimers(); document.body.innerHTML = ''; });

function mount(client?: AssistantClient) {
  const root = document.createElement('div');
  document.body.append(root);
  const stop = vi.fn();
  const selected = vi.fn();
  const controller = createPetChatAssistantController({ client, suiteId: 'pet-a', companionName: '小 Z', onStopReply: stop, onResourceSelected: selected });
  root.innerHTML = `${controller.toolbarHtml()}${controller.activityHtml()}${controller.permissionHtml()}<textarea data-user-draft></textarea>`;
  controller.bind(root);
  cleanups.push(() => controller.dispose());
  return { root, controller, stop, selected };
}

function click(root: HTMLElement, selector: string) {
  const button = root.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).not.toBeNull();
  button!.click();
}

describe('assistant chat state and authorization', () => {
  it.each(['running', 'completed', 'failed', 'cancelled', 'interrupted'] as const)(
    'keeps an ordinary %s chat out of task cards and workspace work history', async (status) => {
      const task = { ...waitingTask(), title: '你好', status: 'running' as const, approval: null };
      const f = createClient(fixture('pet-a', [task]));
      const { root, controller } = mount(f.client);
      await controller.refresh();
      expect(root.querySelector('[data-assistant-task]')).toBeNull();
      f.set(fixture('pet-a', [{ ...task, status }]));
      await controller.refresh();
      expect(root.querySelector('[data-assistant-task]')).toBeNull();
      click(root, '[data-assistant-space]');
      expect(root.querySelector('[data-assistant-disclosure="past-tasks"]')).toBeNull();
    },
  );

  it.each(['running', 'completed'] as const)('shows file work and hides its card when a later ordinary chat is %s', async (status) => {
    const chat = { ...waitingTask(), status: 'running' as const, approval: null };
    const f = createClient(fixture('pet-a', [chat]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    const work = { ...chat, operations: [{ id: 'op-1', tool: 'create_text_file', path: '/local/result.md', code: 'created', ok: true, at: 1, bytes: 10, backupPath: null }] };
    f.set(fixture('pet-a', [work]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-open]')?.getAttribute('data-assistant-open')).toBe('/local/result.md');
    f.set(fixture('pet-a', [{ ...work, status: 'completed' }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task-status="completed"]')).not.toBeNull();
    f.set(fixture('pet-a', [{ ...chat, id: 'ordinary-chat', status }, { ...work, status: 'completed' }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    f.set(fixture('pet-a', [{ ...chat, id: 'ordinary-chat', status: 'completed' }, { ...work, status: 'completed' }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    click(root, '[data-assistant-space]');
    expect(root.textContent).toContain('最近任务 · 1');
    expect(root.querySelector('[data-assistant-open]')).not.toBeNull();
  });

  it('discloses the real directory, operation, task and remote reading before approval', async () => {
    const { client } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    expect(root.textContent).toContain('总结 Windows 运维记录');
    expect(root.textContent).toContain('此目录及子目录 · 只读 · 本次任务');
    expect(root.textContent).toContain('当前远端模型');
    const details = root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure]')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('/notes/Windows');
    expect(details.textContent).toContain('/notes/Windows/记录.md');
    click(root, '[data-assistant-approve]');
    await vi.waitFor(() => expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', true));
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')).toBeNull());
    expect(root.querySelector('[data-assistant-task-status="running"]')).not.toBeNull();
  });

  it('denies once and does not re-approve an old detached approval node', async () => {
    const { client } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    const oldApprove = root.querySelector<HTMLButtonElement>('[data-assistant-approve]')!;
    click(root, '[data-assistant-deny]');
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')).toBeNull());
    oldApprove.click();
    expect(client.resolveApproval).toHaveBeenCalledTimes(1);
    expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', false);
  });

  it('persists exactly two permission modes without another confirmation', async () => {
    const { client } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    const select = root.querySelector<HTMLSelectElement>('[data-assistant-permission]')!;
    expect([...select.options].map((option) => option.value)).toEqual(['approval', 'full']);
    expect(select.value).toBe('approval');
    select.value = 'full';
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(client.setPermission).toHaveBeenCalledWith('pet-a', 'full'));
    await vi.waitFor(() => expect(root.querySelector<HTMLSelectElement>('[data-assistant-permission]')!.value).toBe('full'));
  });

  it('keeps drafts, keyboard focus and expanded paths while native state is polled', async () => {
    const f = createClient();
    const { root, controller } = mount(f.client);
    await controller.refresh();
    const draft = root.querySelector<HTMLTextAreaElement>('[data-user-draft]')!;
    draft.value = '帮我继续整理'; draft.focus();
    const detail = root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure]')!;
    detail.open = true; detail.dispatchEvent(new Event('toggle'));
    f.set({ ...fixture(), files: [{ path: '/local/assistant/pet-a/summary.md', name: 'summary.md', bytes: 100, modifiedAt: 1 }] });
    await controller.refresh();
    expect(document.activeElement).toBe(draft);
    expect(draft.value).toBe('帮我继续整理');
    expect(root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure]')!.open).toBe(true);
  });

  it('keeps a renamed pet space and rejects late snapshots from a previous pet', async () => {
    const f = createClient();
    const { root, controller } = mount(f.client);
    await controller.refresh();
    controller.setIdentity({ suiteId: 'pet-a', name: '新名字' });
    expect(root.textContent).toContain('新名字的空间');
    expect(f.client.stopTask).not.toHaveBeenCalled();
    let resolveOld: (snapshot: AssistantSnapshot) => void = () => {};
    f.client.snapshot.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    const oldRefresh = controller.refresh();
    f.client.snapshot.mockImplementation(async (id?: string) => fixture(id ?? 'pet-b', id === 'pet-a' ? [waitingTask()] : []));
    controller.setIdentity({ suiteId: 'pet-b', name: '小 B' });
    expect(root.querySelector('[data-assistant-approval]')).toBeNull();
    await vi.waitFor(() => expect(f.client.stopTask).toHaveBeenCalledWith('pet-a', 'task-pet-a'));
    resolveOld(fixture());
    await oldRefresh;
    expect(root.textContent).toContain('小 B的空间');
    expect(root.querySelector('[data-assistant-approval]')).toBeNull();
  });

  it('stops pending native work and removes polling on dispose', async () => {
    vi.useFakeTimers();
    const { client } = createClient();
    const { controller } = mount(client);
    await controller.refresh();
    controller.dispose();
    await vi.runAllTimersAsync();
    expect(client.stopTask).toHaveBeenCalledWith('pet-a', 'task-pet-a');
    const count = client.snapshot.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.snapshot).toHaveBeenCalledTimes(count);
  });

  it('treats a task already stopped by the reply abort as successfully stopped', async () => {
    const f = createClient();
    const { root, controller } = mount(f.client);
    await controller.refresh();
    f.set(fixture('pet-a', [{ ...waitingTask(), status: 'cancelled', approval: null }]));
    await controller.stopActive();
    expect(f.client.stopTask).not.toHaveBeenCalled();
    expect(root.textContent).toContain('已停止');
    expect(root.textContent).not.toContain('停止请求未能送达');
  });

  it('keeps failed file-open feedback visible when the next snapshot succeeds', async () => {
    const { client } = createClient({ ...fixture('pet-a', []), files: [{ name: '问题总结.md', path: '/local/assistant/pet-a/问题总结.md', bytes: 100, modifiedAt: 2 }] });
    client.openResult.mockRejectedValueOnce(new Error('missing'));
    const { root, controller } = mount(client);
    await controller.refresh();
    click(root, '[data-assistant-space]');
    click(root, '[data-assistant-open]');
    await vi.waitFor(() => expect(root.textContent).toContain('文件未能打开'));
    await controller.refresh();
    expect(root.textContent).toContain('文件未能打开');
  });

  it('offers prior files without relying on the latest chat reply and opens only their returned paths', async () => {
    const { client } = createClient({ ...fixture('pet-a', []), files: [{ name: '问题总结.md', path: '/local/assistant/pet-a/问题总结.md', bytes: 1024, modifiedAt: 2 }] });
    const { root, controller } = mount(client);
    await controller.refresh();
    click(root, '[data-assistant-space]');
    expect(root.textContent).toContain('问题总结.md');
    click(root, '[data-assistant-open]');
    await vi.waitFor(() => expect(client.openResult).toHaveBeenCalledWith('pet-a', '/local/assistant/pet-a/问题总结.md'));
  });

  it('resource selection only inserts a reference and does not grant access', async () => {
    const { client } = createClient();
    const { controller, selected } = mount(client);
    await controller.refresh();
    await controller.chooseResource('directory');
    await vi.waitFor(() => expect(selected).toHaveBeenCalledWith('/notes/selected.md'));
    expect(client.resolveApproval).not.toHaveBeenCalled();
    expect(client.setPermission).not.toHaveBeenCalled();
  });

  it('reports unavailable native tools honestly in a browser', () => {
    const { root } = mount();
    expect(root.querySelector<HTMLButtonElement>('[data-assistant-space]')!.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('[data-assistant-space]')!.title).toContain('仅在桌面版可用');
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
  });

  it('shows missing runtime prerequisites and refreshes capability when the connection changes', async () => {
    const { client } = createClient();
    const capability = vi.fn(async (): Promise<AssistantCapability> => ({ available: false, reason: 'pi-node-missing' }));
    const { root, controller } = mount({ ...client, capability });
    controller.setRoute({ providerId: 'openai', modelId: 'model-one' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('文件助理组件缺失'));
    expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('普通聊天仍可用');
    capability.mockResolvedValueOnce({ available: false, reason: 'unsupported-route' });
    controller.setRoute({ providerId: 'openai', modelId: 'model-two', apiFormat: 'responses' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('当前连接不支持文件助理'));
    expect(capability).toHaveBeenLastCalledWith({ providerId: 'openai', modelId: 'model-two', apiFormat: 'responses' });
    capability.mockResolvedValueOnce({ available: true, reason: null });
    click(root, '[data-assistant-recheck-capability]');
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).toBeNull());
  });

  it('ignores a stale capability check from the previous model', async () => {
    const { client } = createClient();
    let resolveFirst!: (value: AssistantCapability) => void;
    const capability = vi.fn(async (): Promise<AssistantCapability> => ({ available: true, reason: null }));
    capability.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    const { root, controller } = mount({ ...client, capability });
    controller.setRoute({ providerId: 'openai', modelId: 'old-model' });
    controller.setRoute({ providerId: 'openai', modelId: 'new-model' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).toBeNull());
    resolveFirst({ available: false, reason: 'pi-node-missing' });
    await Promise.resolve();
    expect(root.querySelector('[data-assistant-capability]')).toBeNull();
  });

  it('keeps a finished task reachable in the space without labeling it as the task of a new conversation', async () => {
    const f = createClient();
    const { root, controller } = mount(f.client);
    controller.setConversation('conversation-a');
    await controller.refresh();
    f.set(fixture('pet-a', [{ ...waitingTask(), status: 'completed', approval: null }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task-status="completed"]')).not.toBeNull();
    controller.setConversation('conversation-b');
    root.innerHTML = controller.toolbarHtml() + controller.activityHtml();
    controller.bind(root);
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    click(root, '[data-assistant-space]');
    expect(root.textContent).toContain('最近任务 · 1');
    expect(root.textContent).toContain('总结 Windows 运维记录');
  });
});
