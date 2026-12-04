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
  return { suiteId, workspaceBinding: 'shared', workspacePath: `/local/assistant/${suiteId}`, permission: 'approval', tasks, files: [] };
}

function createClient(initial = fixture()) {
  let state = initial;
  const client = {
    snapshot: vi.fn(async () => structuredClone(state)),
    setPermission: vi.fn(async (_suite: string, permission: 'approval' | 'full') => { state = { ...state, permission }; return structuredClone(state); }),
    resolveApproval: vi.fn(async (_suite: string, _task: string, _approval: string, allow: boolean) => {
      state.tasks[0] = { ...state.tasks[0], status: allow ? 'running' : 'failed', approval: null };
    }),
    stopTask: vi.fn(async (_suite: string, taskId: string) => {
      state.tasks = state.tasks.map((task) => task.id === taskId ? { ...task, status: 'cancelled', approval: null } : task);
    }),
    openWorkspace: vi.fn(async () => {}), openResult: vi.fn(async () => {}), revealResult: vi.fn(async () => {}),
    chooseResource: vi.fn(async () => '/notes/selected.md'),
  } satisfies AssistantClient;
  return { client, set(next: AssistantSnapshot) { state = next; } };
}

const cleanups: Array<() => void> = [];
afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); vi.useRealTimers(); document.body.innerHTML = ''; });

function mount(client?: AssistantClient, options: { isMenuOpen?: boolean } = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  const selected = vi.fn();
  const openSpace = vi.fn(async () => {});
  const controller = createPetChatAssistantController({ client, suiteId: 'pet-a', companionName: '小 Z', onOpenSpace: openSpace, onResourceSelected: selected });
  // `+` 菜单壳与生产 layout 同构：能力原因和重检项落在"添加图片"与"选择文本文件"之间。
  // ZP-2026-0183：统一授权入口与生产 composer 同位，渲染在活动槽之后。
  root.innerHTML = `${controller.toolbarHtml()}${controller.activityHtml()}${controller.authorizationHtml()}${controller.permissionHtml()}
    <button data-chat-attach type="button"></button>
    <div id="pet-chat-attachment-menu" class="pet-ui-menu" data-chat-attachment-menu role="menu"${options.isMenuOpen ? '' : ' hidden'}>
      <button class="pet-ui-menu__item" data-chat-add-image role="menuitem" type="button">添加图片</button>
      ${controller.capabilityHtml()}
      <button class="pet-ui-menu__item" data-assistant-choose="file" role="menuitem" type="button">选择文本文件</button>
      <button class="pet-ui-menu__item" data-assistant-choose="directory" role="menuitem" type="button">选择目录</button>
    </div>
    <textarea data-user-draft></textarea>`;
  controller.bind(root);
  cleanups.push(() => controller.dispose());
  return { root, controller, selected, openSpace };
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

  it.each(['running', 'completed'] as const)('shows file work without auto-listing its file when a later ordinary chat is %s', async (status) => {
    const chat = { ...waitingTask(), status: 'running' as const, approval: null };
    const f = createClient(fixture('pet-a', [chat]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    const work = { ...chat, operations: [{ id: 'op-1', tool: 'create_text_file', path: '/local/result.md', code: 'created', ok: true, at: 1, bytes: 10, backupPath: null }] };
    f.set(fixture('pet-a', [work]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-operation="op-1"]')).not.toBeNull();
    expect(root.querySelector('[data-assistant-open]')).toBeNull();
    f.set(fixture('pet-a', [{ ...work, status: 'completed' }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task-status="completed"]')).not.toBeNull();
    f.set(fixture('pet-a', [{ ...chat, id: 'ordinary-chat', status }, { ...work, status: 'completed' }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    f.set(fixture('pet-a', [{ ...chat, id: 'ordinary-chat', status: 'completed' }, { ...work, status: 'completed' }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    expect(root.querySelector('[data-assistant-space-panel]')).toBeNull();
  });

  it('discloses the real directory, operation, task and remote reading before approval', async () => {
    const { client } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    expect(root.textContent).not.toContain('总结 Windows 运维记录');
    expect(root.textContent).toContain('此目录及子目录 · 只读 · 本次任务');
    expect(root.textContent).toContain('当前远端模型');
    const details = root.querySelector<HTMLDetailsElement>('[data-assistant-approval] [data-assistant-disclosure]')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('/notes/Windows');
    expect(details.textContent).toContain('/notes/Windows/记录.md');
    expect(root.querySelector('[data-assistant-approve]')!.closest('details')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-assistant-approve]')!.focus();
    click(root, '[data-assistant-approve]');
    await vi.waitFor(() => expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', true));
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')).toBeNull());
    expect(root.querySelector('[data-assistant-task-status="running"]')).not.toBeNull();
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-focus="task-task-pet-a"]'));
  });

  it('presents the pending approval in the unified composer entry instead of the timeline', async () => {
    const { client } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    // 时间线只承载工作状态与结果，授权卡片统一出现在输入框附近的入口里。
    expect(root.querySelector('[data-chat-assistant-activity] [data-assistant-approval]')).toBeNull();
    const entry = root.querySelector('[data-chat-assistant-authorization]')!;
    expect(entry.querySelector('[data-assistant-approval]')).not.toBeNull();
    expect(entry.textContent).toContain('允许');
    const allow = entry.querySelector<HTMLButtonElement>('[data-assistant-approve]')!;
    const deny = entry.querySelector<HTMLButtonElement>('[data-assistant-deny]')!;
    expect(allow.tagName).toBe('BUTTON');
    expect(deny.dataset.assistantFocus).toContain('deny-');
    click(root, '[data-assistant-approve]');
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')).toBeNull());
    expect(root.querySelector('[data-chat-assistant-authorization]')!.textContent!.trim()).toBe('');
  });

  it('routes parallel task approvals and stop to the selected conversation', async () => {
    const firstTask = {
      ...waitingTask(),
      id: 'task-conversation-a',
      conversationId: 'conversation-a',
      approval: { ...waitingTask().approval!, id: 'approval-conversation-a', taskId: 'task-conversation-a' },
    };
    const secondTask = {
      ...waitingTask(),
      id: 'task-conversation-b',
      conversationId: 'conversation-b',
      approval: { ...waitingTask().approval!, id: 'approval-conversation-b', taskId: 'task-conversation-b' },
    };
    const f = createClient(fixture('pet-a', [firstTask, secondTask]));
    const { root, controller } = mount(f.client);
    controller.setConversation('conversation-b');
    await controller.refresh();

    expect(root.querySelector('[data-assistant-approval]')?.getAttribute('data-assistant-approval')).toBe('approval-conversation-b');
    await controller.stopActiveForConversation('conversation-b');

    expect(f.client.stopTask).toHaveBeenCalledTimes(1);
    expect(f.client.stopTask).toHaveBeenCalledWith('pet-a', 'task-conversation-b');
		const snapshot = await f.client.snapshot();
    expect(snapshot.tasks.find((task) => task.id === 'task-conversation-a')?.status).toBe('waiting-approval');
    expect(snapshot.tasks.find((task) => task.id === 'task-conversation-b')?.status).toBe('cancelled');
  });

  it('clears the unified entry when the authorization request is cancelled or replaced', async () => {
    const { client, set } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    expect(root.querySelector('[data-chat-assistant-authorization] [data-assistant-approval]')).not.toBeNull();
    // 授权对象被原生撤下（任务继续运行但不再等待授权）后，入口不残留旧卡。
    set(fixture('pet-a', [{ ...waitingTask(), status: 'running', approval: null }]));
    await controller.refresh();
    expect(root.querySelector('[data-chat-assistant-authorization]')!.textContent!.trim()).toBe('');
    // 新的授权请求渲染为新对象，旧授权节点不能命中。
    set(fixture('pet-a', [{ ...waitingTask(), approval: { ...waitingTask().approval!, id: 'approval-next' } }]));
    await controller.refresh();
    const entry = root.querySelector('[data-chat-assistant-authorization]')!;
    expect(entry.querySelector('[data-assistant-approval]')!.getAttribute('data-assistant-approval')).toBe('approval-next');
    // 授权属于发起工作的对话：切到其他会话不提供控制入口，回到原会话恢复。
    // 无对话锚点的旧任务保持随处可见。
		controller.setConversation('conversation-a');
    set(fixture('pet-a', [{ ...waitingTask(), id: 'task-anchored', conversationId: 'conversation-a', approval: { ...waitingTask().approval!, id: 'approval-anchored', taskId: 'task-anchored' } }]));
    await controller.refresh();
    expect(root.querySelector('[data-chat-assistant-authorization] [data-assistant-approval]')!.getAttribute('data-assistant-approval')).toBe('approval-anchored');
    controller.setConversation('conversation-b');
    await controller.refresh();
    expect(root.querySelector('[data-chat-assistant-authorization]')!.textContent!.trim()).toBe('');
    controller.setConversation('conversation-a');
    await controller.refresh();
    expect(root.querySelector('[data-chat-assistant-authorization] [data-assistant-approval]')!.getAttribute('data-assistant-approval')).toBe('approval-anchored');
  });

  it('preserves the approval card DOM node, scroll position and expanded disclosure across unchanged polls', async () => {
    const command = Array.from({ length: 16 }, (_, index) => `echo "line ${index + 1}"`).join('\n');
    const task = waitingTask();
    task.approval = { ...task.approval!, operation: 'execute', path: '/local/assistant/pet-a', scope: 'current-task-shell', command, directory: false };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();

    const card = root.querySelector<HTMLElement>('[data-chat-assistant-authorization] .pet-chat-assistant__approval')!;
    const code = card.querySelector<HTMLElement>('.pet-chat-assistant__command')!;
    card.scrollTop = 128;
    code.scrollTop = 44;

    await controller.refresh();
    await controller.refresh();

    expect(root.querySelector('[data-chat-assistant-authorization] .pet-chat-assistant__approval')).toBe(card);
    expect(card.scrollTop).toBe(128);
    expect(code.scrollTop).toBe(44);
  });

  it('preserves file-approval disclosure state and restores focus to the task row when revoked externally', async () => {
    const { client, set } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();

    const card = root.querySelector<HTMLElement>('[data-chat-assistant-authorization] .pet-chat-assistant__approval')!;
    const details = card.querySelector<HTMLDetailsElement>('[data-assistant-disclosure]')!;
    details.open = true;
    card.scrollTop = 72;

    await controller.refresh();
    expect(root.querySelector('[data-chat-assistant-authorization] .pet-chat-assistant__approval')).toBe(card);
    expect(details.open).toBe(true);
    expect(card.scrollTop).toBe(72);

    root.querySelector<HTMLButtonElement>('[data-assistant-approve]')!.focus();
    set(fixture('pet-a', [{ ...waitingTask(), status: 'running', approval: null }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-approval]')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-focus="task-task-pet-a"]'));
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

  it.each([true, false])('shows the exact command and task-wide system scope before allow=%s', async (allow) => {
    const command = `mv -- '/notes/未命名 "配置".md' '/notes/设备配置.md'\nprintf '%s\\n' '<script>alert(1)</script> & $HOME'`;
    const task = waitingTask();
    task.approval = { ...task.approval!, operation: 'execute', path: '/local/assistant/pet-a', scope: 'current-task-shell', command, directory: false };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    const approval = root.querySelector('[data-assistant-approval]')!;
    expect(approval.getAttribute('aria-label')).toBe('等待命令执行授权');
    expect(approval.textContent).toContain('当前系统用户身份运行');
    expect(approval.textContent).toContain('工作目录之外的文件与网络');
    expect(approval.textContent).toContain('本次任务的后续命令同样有效');
    expect(approval.textContent).toContain('工作目录：/local/assistant/pet-a');
    expect(approval.textContent).not.toContain('授权范围：');
    expect(approval.querySelector('pre code')!.textContent).toBe(command);
    expect(approval.querySelector('pre')!.closest('details')).toBeNull();
    expect(approval.querySelector('script')).toBeNull();
    click(root, allow ? '[data-assistant-approve]' : '[data-assistant-deny]');
    await vi.waitFor(() => expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', allow));
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')).toBeNull());
  });

  it('shows the native Windows shell isolation boundary before task approval', async () => {
    const task = waitingTask();
    task.approval = { ...task.approval!, operation: 'execute', command: "Get-Content -LiteralPath 'notes.txt'" };
    const { client } = createClient(fixture('pet-a', [task]));
    const capability = vi.fn(async (): Promise<AssistantCapability> => ({ available: true, reason: null, shell: 'powershell', shellIsolation: 'current-user' }));
    const { root, controller } = mount({ ...client, capability });
    controller.setRoute({ providerId: 'openai-compatible', modelId: 'model' });
    await controller.refresh();
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')?.textContent).toContain('不提供文件系统沙箱'));
    expect(root.querySelector('[data-assistant-permission]')?.getAttribute('title')).toContain('不提供文件系统沙箱');
    expect(root.querySelector('[data-assistant-approval] pre code')?.textContent).toBe(task.approval.command);
  });

  it('keeps rejection available when a command approval has no reviewable command', async () => {
    const task = waitingTask();
    task.approval = { ...task.approval!, operation: 'execute' };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    expect(root.querySelector<HTMLButtonElement>('[data-assistant-approve]')!.disabled).toBe(true);
    expect(root.textContent).toContain('命令内容不可用');
    click(root, '[data-assistant-deny]');
    await vi.waitFor(() => expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', false));
  });

  it.each([true, false])('shows a reviewable search and its data sharing before allow=%s', async (allow) => {
    const query = '<script>alert("search")</script> & Tauri / Rust';
    const task = waitingTask();
    task.approval = { ...task.approval!, operation: 'search', path: 'https://mcp.exa.ai', scope: 'current-task-web-search', query, directory: false };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    const approval = root.querySelector('[data-assistant-approval]')!;
    expect(approval.getAttribute('aria-label')).toBe('等待联网搜索授权');
    expect(approval.textContent).toContain('允许本次任务联网搜索');
    expect(approval.textContent).toContain(`首次查询：${query}`);
    expect(approval.textContent).toContain('无需 API Key');
    expect(approval.textContent).toContain('查询词会发送给 Exa，搜索结果会发送给当前模型');
    expect(approval.textContent).toContain('本次任务的后续搜索同样有效');
    expect(approval.textContent).not.toContain('文件');
    expect(approval.querySelector('script')).toBeNull();
    expect(root.querySelector('.pet-chat-assistant__execution-meta')!.textContent).toBe('联网搜索');
    click(root, allow ? '[data-assistant-approve]' : '[data-assistant-deny]');
    await vi.waitFor(() => expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', allow));
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')).toBeNull());
  });

  it.each([
    ['fetch', '等待读取公开网页授权', '网页正文与来源会发送给当前模型。', true],
    ['import-image', '等待导入公开参考图片授权', '图片和来源记录会保存到这只桌宠的创作空间。', false],
  ] as const)('shows the target and resolves the request-scoped %s approval', async (operation, label, notice, allow) => {
    const task = waitingTask();
    const url = 'https://example.com/character?title=<img>';
    task.approval = { ...task.approval!, operation, path: url };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    const card = root.querySelector('[data-assistant-approval]')!;
    expect(card.getAttribute('aria-label')).toBe(label);
    expect(card.textContent).toContain(url);
    expect(card.textContent).toContain(notice);
    expect(card.textContent).toContain('本次授权只覆盖此请求。');
    expect(card.querySelector('img, a')).toBeNull();
    click(root, allow ? '[data-assistant-approve]' : '[data-assistant-deny]');
    await vi.waitFor(() => expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', allow));
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval]')).toBeNull());
  });

  it.each([undefined, '   '])('keeps rejection available when search query %s cannot be reviewed', async (query) => {
    const task = waitingTask();
    task.approval = { ...task.approval!, operation: 'search', query };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    expect(root.querySelector<HTMLButtonElement>('[data-assistant-approve]')!.disabled).toBe(true);
    expect(root.textContent).toContain('查询内容不可用');
    click(root, '[data-assistant-deny]');
    await vi.waitFor(() => expect(client.resolveApproval).toHaveBeenCalledWith('pet-a', 'task-pet-a', 'approval-pet-a', false));
  });

  it.each([
    ['ok', true, ''],
    ['search-rate-limited', false, '搜索次数暂时受限'],
    ['search-timeout', false, '搜索超时'],
    ['search-unavailable', false, '搜索暂时不可用'],
  ] as const)('shows search %s as a query record without file actions', async (code, ok, message) => {
    const query = '<img src=x onerror=alert(1)> Tauri / Rust';
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { id: 'search', tool: 'web_search', path: 'https://mcp.exa.ai', query, code, ok, at: 1, bytes: null, backupPath: null },
    ] };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    const record = root.querySelector('[data-assistant-disclosure="operation-search"]')!;
    expect(record.querySelector('.pet-chat-assistant__record-target')!.textContent).toBe(query);
    expect(record.textContent).toContain(`查询：${query}`);
    if (message) expect(record.closest('[data-assistant-operation]')!.textContent).toContain(message);
    expect(record.textContent).not.toContain('https://mcp.exa.ai');
    expect(root.querySelector('img, [data-assistant-open], [data-assistant-reveal]')).toBeNull();
    expect(client.openResult).not.toHaveBeenCalled();
  });

  it('persists exactly two permission modes without another confirmation', async () => {
    const { client } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    const trigger = root.querySelector<HTMLButtonElement>('[data-assistant-permission]')!;
    expect(trigger.textContent).toContain('需审批');
    trigger.click();
    const options = [...root.querySelectorAll<HTMLButtonElement>('[data-assistant-permission-option]')];
    expect(options.map((option) => option.dataset.assistantPermissionOption)).toEqual(['approval', 'full']);
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    options[1].click();
    await vi.waitFor(() => expect(client.setPermission).toHaveBeenCalledWith('pet-a', 'full'));
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-assistant-permission]')!.textContent).toContain('完全开放'));
  });

  it('opens the permission menu by keyboard, navigates options and dismisses by Escape or outside press', async () => {
    const { client } = createClient();
    const { root, controller } = mount(client);
    await controller.refresh();
    const trigger = root.querySelector<HTMLButtonElement>('[data-assistant-permission]')!;
    const list = root.querySelector<HTMLElement>('.pet-chat-assistant__permission-menu')!;
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(list.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-permission-option="approval"]'));
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-permission-option="full"]'));
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    trigger.click();
    expect(list.hidden).toBe(false);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(list.hidden).toBe(true);
    expect(client.setPermission).not.toHaveBeenCalled();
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

  it.each(['skills_list', 'skills_load', 'app_list_capabilities', 'suite_list', 'unknown-tool', 'bash', 'read'])(
    'renders legacy %s without readable details as a static status row', async (tool) => {
      const operation = { id: 'empty', tool, path: '  ', code: 'ok', ok: true, at: 1, bytes: null, backupPath: null, command: '  ', outputPath: '  ' };
      const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [operation] };
      const { client } = createClient(fixture('pet-a', [task]));
      const { root, controller } = mount(client);
      await controller.refresh();
      const row = root.querySelector('[data-assistant-operation="empty"]')!;
      expect(row.querySelector('details, summary, p, pre, button')).toBeNull();
      expect(row.querySelector('.pet-chat-assistant__record-line--static')!.getAttribute('tabindex')).toBe('-1');
      expect(row.textContent).toContain('完成');
      expect(root.querySelector('[data-assistant-disclosure="task-task-pet-a"]')).not.toBeNull();
    },
  );

  it('keeps a failed skill reason visible without an empty disclosure', async () => {
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { id: 'failed-skill', tool: 'skills_load', path: '', code: 'skill-not-found', ok: false, at: 1, bytes: null, backupPath: null },
    ] };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    const row = root.querySelector('[data-assistant-operation="failed-skill"]')!;
    expect(row.querySelector('details')).toBeNull();
    const notice = row.querySelector('.pet-chat-assistant__record-notice')!;
    expect(notice.textContent).toMatch(/Skill/);
    expect(notice.textContent).not.toBe('失败');
    expect(notice.closest('.pet-chat-assistant__record-details')).toBeNull();
  });

  it('only exposes nonempty skill and application summaries as readable details', async () => {
    const base = { path: '', code: 'ok', ok: true, at: 1, bytes: null, backupPath: null };
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { ...base, id: 'list', tool: 'skills_list', summary: { itemCount: 0, externalDiscovery: false } },
      { ...base, id: 'load', tool: 'skills_load', skillId: 'builtin/guide', bytes: 512, summary: { target: '桌宠指南', sourceKind: 'builtin', truncated: true } },
      { ...base, id: 'ref', tool: 'skills_read_reference', path: 'references/install.md', skillId: 'builtin/guide', bytes: 256 },
      { ...base, id: 'install', tool: 'suite_package_install', summary: { target: '小 Z', assetCount: 6 } },
    ] };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    for (const row of root.querySelectorAll('[data-assistant-operation]')) {
      expect(row.querySelector('details')).not.toBeNull();
      const paragraphs = [...row.querySelectorAll('.pet-chat-assistant__record-paths p')];
      expect(paragraphs.length).toBeGreaterThan(0);
      expect(paragraphs.every((p) => !!p.textContent?.trim())).toBe(true);
    }
    expect(root.querySelector('[data-assistant-operation="load"] .pet-chat-assistant__record-target')!.textContent).toBe('桌宠指南');
  });

  it('keeps zero-operation work static through approval and completion', async () => {
    const task = waitingTask();
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    expect(root.querySelector('[data-assistant-disclosure="task-task-pet-a"]')).toBeNull();
    expect(root.querySelector('[data-assistant-approve]')).not.toBeNull();
    for (const status of ['running', 'waiting-host', 'completed', 'failed'] as const) {
      f.set(fixture('pet-a', [{ ...task, approval: null, status }]));
      await controller.refresh();
      expect(root.querySelector('[data-assistant-disclosure="task-task-pet-a"]')).toBeNull();
      expect(root.querySelector('.pet-chat-assistant__execution-summary--static')).not.toBeNull();
    }
  });

  it('preserves focus when an operation and its parent become static', async () => {
    const operation = { id: 'changing', tool: 'read', path: '/notes/file.md', code: 'started', ok: false, at: 1, bytes: null, backupPath: null };
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [operation] };
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    root.querySelector<HTMLElement>('[data-assistant-focus="operation-changing"]')!.focus();
    f.set(fixture('pet-a', [{ ...task, operations: [{ ...operation, path: '', code: 'ok', ok: true }] }]));
    await controller.refresh();
    expect(document.activeElement).toBe(root.querySelector('.pet-chat-assistant__record-line--static'));
    root.querySelector<HTMLElement>('[data-assistant-focus="task-task-pet-a"]')!.focus();
    f.set(fixture('pet-a', [{ ...task, operations: [] }]));
    await controller.refresh();
    expect(document.activeElement).toBe(root.querySelector('.pet-chat-assistant__execution-summary--static'));
  });

  it('does not steal the draft focus when details arrive and preserves a manual collapse', async () => {
    const operation = { id: 'changing', tool: 'skills_load', path: '', code: 'started', ok: false, at: 1, bytes: null, backupPath: null };
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [operation] };
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    const draft = root.querySelector<HTMLTextAreaElement>('[data-user-draft]')!;
    draft.focus(); draft.value = '继续';
    const richer = { ...operation, skillId: 'builtin/guide', summary: { sourceKind: 'builtin' }, bytes: 512 };
    f.set(fixture('pet-a', [{ ...task, operations: [richer] }]));
    await controller.refresh();
    expect(document.activeElement).toBe(draft);
    const details = root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="operation-changing"]')!;
    details.open = false;
    f.set(fixture('pet-a', [{ ...task, operations: [{ ...richer, code: 'ok', ok: true }] }]));
    await controller.refresh();
    expect(root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="operation-changing"]')!.open).toBe(false);
    expect(draft.value).toBe('继续');
  });

  it('returns focus to the task heading when completion folds the focused operation', async () => {
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { id: 'active', tool: 'read', path: '/notes/file.md', code: 'started', ok: false, at: 1, bytes: null, backupPath: null },
    ] };
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    root.querySelector<HTMLElement>('[data-assistant-focus="operation-active"]')!.focus();
    f.set(fixture('pet-a', [{ ...task, status: 'completed' }]));
    await controller.refresh();
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-focus="task-task-pet-a"]'));
    expect(root.querySelector('[data-assistant-operation="active"]')!.getAttribute('data-operation-state')).toBe('stopped');
  });

  it('folds execution into a summary without repeating the prompt or a full path', async () => {
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { id: 'op-list', tool: 'list_directory', path: '/Users/example/Documents/Notes', code: 'listed', ok: true, at: 1, bytes: null, backupPath: null },
    ] };
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    f.set(fixture('pet-a', [{ ...task, status: 'completed' }]));
    await controller.refresh();
    const detail = root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="task-task-pet-a"]')!;
    const summary = detail.querySelector('summary')!;
    expect(detail.open).toBe(false);
    expect(summary.textContent).toContain('已完成');
    expect(summary.textContent).toContain('查看目录');
    expect(summary.textContent).not.toContain(task.operations[0].path);
    expect(root.textContent).not.toContain(task.title);
    detail.open = true;
    const record = detail.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="operation-op-list"]')!;
    expect(record.open).toBe(false);
    expect(record.querySelector('summary')!.textContent).toContain('Notes');
    expect(record.querySelector('summary')!.textContent).not.toContain('/Users/');
    record.open = true;
    expect(record.textContent).toContain(task.operations[0].path);
  });

  it('preserves a focused execution disclosure across opening, unrelated polling and new operations', async () => {
    const operation = { id: 'op-read', tool: 'read_text_file', path: '/notes/Windows/记录.md', code: 'read', ok: true, at: 1, bytes: 10, backupPath: null };
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [operation] };
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    const detail = root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="task-task-pet-a"]')!;
    const summary = detail.querySelector('summary')!;
    summary.focus();
    detail.open = true;
    detail.dispatchEvent(new Event('toggle'));
    f.set({ ...fixture('pet-a', [task]), files: [{ path: '/local/result.md', name: 'result.md', bytes: 40, modifiedAt: 2 }] });
    await controller.refresh();
    expect(root.querySelector('[data-assistant-disclosure="task-task-pet-a"]')).toBe(detail);
    expect(document.activeElement).toBe(summary);
    const record = detail.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="operation-op-read"]')!;
    record.open = true;
    record.querySelector('summary')!.focus();
    f.set(fixture('pet-a', [{ ...task, operations: [operation, { ...operation, id: 'op-read-2', path: '/notes/Windows/更多.md' }] }]));
    await controller.refresh();
    const nextDetail = root.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="task-task-pet-a"]')!;
    const nextRecord = nextDetail.querySelector<HTMLDetailsElement>('[data-assistant-disclosure="operation-op-read"]')!;
    expect(nextDetail.open).toBe(true);
    expect(nextRecord.open).toBe(true);
    expect(document.activeElement).toBe(nextRecord.querySelector('summary'));
    expect(nextDetail.querySelector('summary')!.textContent).toContain('读取文件 · 2 次');
    nextDetail.open = false;
    await controller.refresh();
    expect(root.querySelector('[data-assistant-disclosure="task-task-pet-a"]')).toBe(nextDetail);
    expect(nextDetail.open).toBe(false);
  });

  it('maps Pi file results and command logs without treating command working directories as files', async () => {
    const command = `printf '%s\\n' '<result> & "quoted"'\nexit 2`;
    const operation = { id: 'op-write', tool: 'write', path: '/local/result.md', code: 'ok', ok: true, at: 1, bytes: 20, backupPath: null };
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      operation,
      { ...operation, id: 'op-edit', tool: 'edit' },
      { ...operation, id: 'op-grep', tool: 'grep', path: '/notes' },
      { ...operation, id: 'op-bash-success', tool: 'bash', path: '/command/cwd', command: 'pwd', exitCode: 0 },
      { ...operation, id: 'op-bash-error', tool: 'bash', path: '/command/cwd', ok: false, command, exitCode: 2, outputPath: '/local/failed-command.log' },
    ] };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    expect([...root.querySelectorAll<HTMLElement>('.pet-chat-assistant__file-open')].map(button => button.dataset.assistantOpen)).toEqual(['/local/failed-command.log']);
    expect(root.querySelector('[data-assistant-open="/local/failed-command.log"]')!.closest('li')!.textContent).toContain('命令输出');
    const record = root.querySelector('[data-assistant-disclosure="operation-op-bash-error"]')!;
    expect(record.querySelector('code')!.textContent).toBe(command);
    expect(record.textContent).toContain('工作目录：/command/cwd');
    expect(record.textContent).toContain('退出码：2');
    expect(root.querySelector('[data-assistant-disclosure="operation-op-bash-success"]')!.textContent).toContain('退出码：0');
    expect(record.querySelector('result')).toBeNull();
    click(root, '[data-assistant-open="/local/failed-command.log"]');
    await vi.waitFor(() => expect(client.openResult).toHaveBeenCalledWith('pet-a', '/local/failed-command.log'));
  });

  it('keeps successful file operations in the work timeline without adding automatic deliverable cards', async () => {
    const operation = (id: string, path: string) => ({ id, tool: 'create_text_file', path, code: 'created', ok: true, at: 1, bytes: 10, backupPath: null });
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      operation('op-image', '/local/cover.webp'),
      operation('op-text', '/local/notes.md'),
      operation('op-archive', '/local/pet.zpet'),
      operation('op-plain', '/local/LICENSE'),
    ] };
    const { client } = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(client);
    await controller.refresh();
    expect(root.querySelector('.pet-chat-assistant__files')).toBeNull();
    expect(root.querySelector('[data-assistant-operation="op-image"]')).not.toBeNull();
    expect(root.querySelector('[data-assistant-file-menu]')).toBeNull();
  });

  it('keeps the file action menu open across polling re-renders and dismisses it predictably', async () => {
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { id: 'op-1', tool: 'bash', path: '/local', command: 'cat report.md', code: 'completed', ok: true, at: 1, bytes: 10, backupPath: null, exitCode: 0, outputPath: '/local/result.md' },
    ] };
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    const menu = () => root.querySelector<HTMLElement>('.pet-chat-assistant__file-menu')!;
    const caret = () => root.querySelector<HTMLButtonElement>('[data-assistant-file-menu]')!;
    const key = (value: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));

    caret().click();
    expect(menu().hidden).toBe(false);
    expect(caret().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(menu().querySelector('[data-assistant-open]'));
    // 快照变化触发整卡重渲染，菜单保持打开且焦点落在等价项上。
    f.set(fixture('pet-a', [{ ...task, operations: [{ ...task.operations[0]!, bytes: 11, at: 2 }] }]));
    await controller.refresh();
    expect(menu().hidden).toBe(false);
    expect(caret().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(menu().querySelector('[data-assistant-open]'));

    key('Escape');
    expect(menu().hidden).toBe(true);
    expect(caret().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(caret());

    caret().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(menu().hidden).toBe(false);
    expect(document.activeElement).toBe(menu().querySelector('[data-assistant-reveal]'));
    key('ArrowDown');
    expect(document.activeElement).toBe(menu().querySelector('[data-assistant-open]'));
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(menu().hidden).toBe(true);
  });

  it.each(['failed', 'cancelled', 'interrupted'] as const)('preserves %s status and failed operation details in the compact trace', async (status) => {
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { id: 'op-failed', tool: 'read_text_file', path: '/notes/missing.md', code: 'not-found', ok: false, at: 1, bytes: null, backupPath: null },
    ] };
    const f = createClient(fixture('pet-a', [task]));
    const { root, controller } = mount(f.client);
    await controller.refresh();
    f.set(fixture('pet-a', [{ ...task, status }]));
    await controller.refresh();
    expect(root.querySelector(`[data-assistant-task-status="${status}"]`)).not.toBeNull();
    expect(root.querySelector('.pet-chat-assistant__execution-summary')!.textContent).toContain({ failed: '未完成', cancelled: '已停止', interrupted: '已中断' }[status]);
    expect(root.querySelector('.pet-chat-assistant__record-status')!.textContent).toBe('失败');
  });

  it.each(['cancelled', 'user-declined', ' started '])('does not count a %s operation as a failure in a stopped task', async (code) => {
    const task: AssistantTask = { ...waitingTask(), status: 'running', approval: null, operations: [
      { id: 'op-done', tool: 'bash', path: '/command/cwd', command: 'echo done', code: 'executed', ok: true, at: 1, bytes: 4, backupPath: null, exitCode: 0 },
      { id: 'op-stopped', tool: 'bash', path: '/command/cwd', command: 'ping 192.0.2.10', code, ok: false, at: 2, bytes: null, backupPath: null },
    ] };
    const f = createClient(fixture('pet-a', [task]));
    const { client } = f;
    const { root, controller } = mount(client);
    await controller.refresh();
    f.set(fixture('pet-a', [{ ...task, status: 'cancelled' }]));
    await controller.refresh();
    const summary = root.querySelector('.pet-chat-assistant__execution-summary')!.textContent;
    expect(summary).toContain('2 次');
    expect(summary).not.toContain('项失败');
    expect(root.querySelector('[data-assistant-operation="op-stopped"]')?.textContent).toContain('已停止');
  });

  it('keeps a renamed pet space and rejects late snapshots without owning suite handoff cancellation', async () => {
    const f = createClient();
    const { root, controller } = mount(f.client);
    await controller.refresh();
    controller.setIdentity({ suiteId: 'pet-a', name: '新名字' });
    expect(root.querySelector('[data-assistant-space]')?.getAttribute('aria-label')).toBe('打开新名字的空间');
    expect(f.client.stopTask).not.toHaveBeenCalled();
    let resolveOld: (snapshot: AssistantSnapshot) => void = () => {};
    f.client.snapshot.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    const oldRefresh = controller.refresh();
    f.client.snapshot.mockImplementation(async (id?: string) => fixture(id ?? 'pet-b', id === 'pet-a' ? [waitingTask()] : []));
    controller.setIdentity({ suiteId: 'pet-b', name: '小 B' });
    expect(root.querySelector('[data-assistant-approval]')).toBeNull();
    expect(f.client.stopTask).not.toHaveBeenCalled();
    resolveOld(fixture());
    await oldRefresh;
    expect(root.querySelector('[data-assistant-space]')?.getAttribute('aria-label')).toBe('打开小 B的空间');
    expect(root.querySelector('[data-assistant-approval]')).toBeNull();
    expect(f.client.stopTask).not.toHaveBeenCalled();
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

  it('opens a separate space with current identity and keeps the draft, focus and scroll DOM intact', async () => {
    const { client } = createClient(fixture('pet-a', []));
    const { root, controller, openSpace } = mount(client);
    await controller.refresh();
    const draft = root.querySelector<HTMLTextAreaElement>('[data-user-draft]')!;
    draft.value = '继续整理';
    const activity = root.querySelector('[data-chat-assistant-activity]');
    root.scrollTop = 80;
    click(root, '[data-assistant-space]');
    // 空间窗拿到当前绑定（ZP-2026-0181），据此决定标题；它不改变桌宠身份。
    await vi.waitFor(() => expect(openSpace).toHaveBeenCalledWith({ suiteId: 'pet-a', companionName: '小 Z', binding: 'shared' }));
    expect(root.querySelector('[data-user-draft]')).toBe(draft);
    expect(draft.value).toBe('继续整理');
    expect(root.querySelector('[data-chat-assistant-activity]')).toBe(activity);
    expect(root.scrollTop).toBe(80);
    expect(root.querySelector('[data-assistant-space-panel]')).toBeNull();
    expect(client.openWorkspace).not.toHaveBeenCalled();
  });

  it('restores focus to the current space entry after chat rerenders while its window is open', async () => {
    const { client } = createClient(fixture('pet-a', []));
    const { root, controller, openSpace } = mount(client); await controller.refresh();
    click(root, '[data-assistant-space]');
    await vi.waitFor(() => expect(openSpace).toHaveBeenCalledOnce());
    root.innerHTML = controller.toolbarHtml() + controller.capabilityHtml() + controller.activityHtml();
    controller.bind(root);
    window.dispatchEvent(new Event('focus'));
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-space]'));
  });

  it('reports a failed window launch without replacing the composer and allows retry', async () => {
    const { client } = createClient(fixture('pet-a', []));
    const { root, controller, openSpace } = mount(client);
    await controller.refresh();
    openSpace.mockRejectedValueOnce(new Error('creation failed'));
    click(root, '[data-assistant-space]');
    await vi.waitFor(() => expect(root.textContent).toContain('空间窗口未能打开'));
    click(root, '[data-assistant-retry]');
    await vi.waitFor(() => expect(openSpace).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(root.textContent).not.toContain('空间窗口未能打开'));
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

  it('keeps automatic checks silent and clears the previous route result', async () => {
    const { client } = createClient();
    let resolveNext!: (value: AssistantCapability) => void;
    const capability = vi.fn(async (): Promise<AssistantCapability> => ({ available: false, reason: 'pi-node-missing' }));
    capability.mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
    const { root, controller } = mount({ ...client, capability });
    controller.setRoute({ providerId: 'openai', modelId: 'model-one' });

    // 自动初始检查期间没有文案、没有重检项，也不占位。
    expect(root.querySelector('[data-chat-assistant-capability]')?.textContent).toBe('');
    expect(root.querySelector('[data-assistant-capability]')).toBeNull();
    expect(root.querySelector('[data-assistant-recheck-capability]')).toBeNull();

    resolveNext({ available: false, reason: 'pi-node-missing' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('文件助理组件缺失'));
    expect(root.querySelector('[data-assistant-recheck-capability]')?.closest('[data-chat-attachment-menu]')).not.toBeNull();

    // 切换路由时立刻撤下旧路由的原因，新检查期间保持静默。
    capability.mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
    controller.setRoute({ providerId: 'openai', modelId: 'model-two' });
    expect(root.querySelector('[data-assistant-capability]')).toBeNull();
    expect(root.querySelector('[data-assistant-recheck-capability]')).toBeNull();
    resolveNext({ available: false, reason: 'unsupported-route' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('当前连接不支持文件助理'));
  });

  it('keeps the reason and focus while a same-route recheck is busy', async () => {
    const { client } = createClient();
    let resolveRecheck!: (value: AssistantCapability) => void;
    const capability = vi.fn(async (): Promise<AssistantCapability> => ({ available: false, reason: 'pi-node-missing' }));
    const { root, controller } = mount({ ...client, capability }, { isMenuOpen: true });
    controller.setRoute({ providerId: 'openai', modelId: 'model' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).not.toBeNull());

    capability.mockImplementationOnce(() => new Promise((resolve) => { resolveRecheck = resolve; }));
    const recheck = root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')!;
    recheck.focus();
    recheck.click();

    expect(capability).toHaveBeenCalledTimes(2);
    const busy = root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')!;
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    expect(busy.disabled).toBe(false);
    expect(document.activeElement).toBe(busy);
    expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('文件助理组件缺失');
    expect(capability).toHaveBeenLastCalledWith({ providerId: 'openai', modelId: 'model' });

    busy.click();
    expect(capability).toHaveBeenCalledTimes(2);

    capability.mockRejectedValueOnce(new Error('check failed'));
    resolveRecheck({ available: false, reason: 'pi-node-missing' });
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')?.hasAttribute('aria-busy')).toBe(false));
    expect(root.querySelector('[data-assistant-capability]')).not.toBeNull();
    click(root, '[data-assistant-recheck-capability]');
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')?.textContent).toContain('暂时无法检查文件助理'));
    const recovered = root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')!;
    expect(recovered.hasAttribute('aria-disabled')).toBe(false);
    expect(recovered.hasAttribute('aria-busy')).toBe(false);
  });

  it('moves focus to the file entry when an available result removes the reason', async () => {
    const { client } = createClient();
    let resolveRecheck!: (value: AssistantCapability) => void;
    const capability = vi.fn(async (): Promise<AssistantCapability> => ({ available: false, reason: 'unsupported-route' }));
    const { root, controller } = mount({ ...client, capability }, { isMenuOpen: true });
    controller.setRoute({ providerId: 'openai', modelId: 'model' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).not.toBeNull());

    capability.mockImplementationOnce(() => new Promise((resolve) => { resolveRecheck = resolve; }));
    const recheck = root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')!;
    recheck.focus();
    recheck.click();
    resolveRecheck({ available: true, reason: null });

    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).toBeNull());
    const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!;
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(root.querySelector('[data-assistant-choose="file"]'));
  });

  it('falls back to the first available menu item and to the trigger when the file entry cannot take focus', async () => {
    const { client } = createClient();
    let resolveRecheck!: (value: AssistantCapability) => void;
    const capability = vi.fn(async (): Promise<AssistantCapability> => ({ available: false, reason: 'unsupported-route' }));
    const { root, controller } = mount({ ...client, capability }, { isMenuOpen: true });
    controller.setRoute({ providerId: 'openai', modelId: 'model' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).not.toBeNull());
    root.querySelector<HTMLButtonElement>('[data-assistant-choose="file"]')!.disabled = true;

    capability.mockImplementationOnce(() => new Promise((resolve) => { resolveRecheck = resolve; }));
    const recheck = root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')!;
    recheck.focus();
    recheck.click();
    resolveRecheck({ available: true, reason: null });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).toBeNull());
    expect(document.activeElement).toBe(root.querySelector('[data-chat-add-image]'));

    // 菜单已关闭时焦点回到 `+` 触发器，不落到 body。
    capability.mockResolvedValueOnce({ available: false, reason: 'pi-node-missing' });
    controller.setRoute({ providerId: 'openai', modelId: 'other-model' });
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).not.toBeNull());
    const reopen = root.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]')!;
    reopen.focus();
    root.querySelector<HTMLElement>('[data-chat-attachment-menu]')!.hidden = true;
    capability.mockResolvedValueOnce({ available: true, reason: null });
    reopen.click();
    await vi.waitFor(() => expect(root.querySelector('[data-assistant-capability]')).toBeNull());
    expect(document.activeElement).toBe(root.querySelector('[data-chat-attach]'));
  });

  it('keeps failed steps visible in the summary of a completed task without counting in-flight steps', async () => {
    const f = createClient();
    const { root, controller } = mount(f.client);
    await controller.refresh();
    f.set(fixture('pet-a', [{ ...waitingTask(), status: 'completed', approval: null, operations: [
      { id: 'failed-read', tool: 'read_text_file', path: '/notes/missing.md', ok: false, code: 'not-found', at: 1, bytes: null, backupPath: null },
      { id: 'pending-read', tool: 'read_text_file', path: '/notes/next.md', ok: false, code: 'started', at: 2, bytes: null, backupPath: null },
    ] }]));
    await controller.refresh();
    expect(root.querySelector('.pet-chat-assistant__execution-summary')!.textContent).toContain('1 项失败');
    expect(root.querySelector<HTMLDetailsElement>('.pet-chat-assistant__execution')!.open).toBe(false);
  });

  it('keeps a finished task out of a new conversation while the independent space stays available', async () => {
    const f = createClient(fixture('pet-a', [{ ...waitingTask(), conversationId: 'conversation-a' }]));
    const { root, controller } = mount(f.client);
    controller.setConversation('conversation-a');
    await controller.refresh();
		f.set(fixture('pet-a', [{ ...waitingTask(), conversationId: 'conversation-a', status: 'completed', approval: null }]));
    await controller.refresh();
    expect(root.querySelector('[data-assistant-task-status="completed"]')).not.toBeNull();
    controller.setConversation('conversation-b');
    root.innerHTML = controller.toolbarHtml() + controller.activityHtml();
    controller.bind(root);
    expect(root.querySelector('[data-assistant-task]')).toBeNull();
    click(root, '[data-assistant-space]');
    expect(root.querySelector('[data-assistant-space-panel]')).toBeNull();
    expect(root.textContent).not.toContain('总结 Windows 运维记录');
  });
});

describe('assistant application tool host requests', () => {
  function hostWaitingTask(tool: string, extra: Record<string, unknown> = {}): AssistantTask {
    return {
      ...waitingTask(),
      status: 'waiting-host',
      approval: null,
      hostRequest: {
        id: 'host-1', taskId: 'task-pet-a', tool, kind: 'confirm', createdAt: 1, ...extra,
      },
    };
  }

  function mountWithTools(appTools: unknown, task: AssistantTask) {
    const f = createClient(fixture('pet-a', [task]));
    const root = document.createElement('div');
    document.body.append(root);
    const controller = createPetChatAssistantController({
      client: f.client, suiteId: 'pet-a', companionName: '小 Z',
      onOpenSpace: vi.fn(async () => {}), onResourceSelected: vi.fn(),
      appTools: appTools as never,
    });
    root.innerHTML = `${controller.toolbarHtml()}${controller.activityHtml()}${controller.authorizationHtml()}${controller.permissionHtml()}`;
    controller.bind(root);
    cleanups.push(() => controller.dispose());
    return { root, controller, client: f.client, set: f.set };
  }

  it.each([{}, { payloadPath: '/Downloads/foo.zpet' }, { sourceKind: 'directory' }])('observes package selection without rendering a host card', async (source) => {
    const appTools = { observe: vi.fn() };
    const task = hostWaitingTask('suite_package_select', { kind: 'auto', ...source });
    const { root, controller } = mountWithTools(appTools, task);
    await controller.refresh();
    await controller.refresh();
    expect(appTools.observe).toHaveBeenCalledTimes(1);
    expect(appTools.observe).toHaveBeenCalledWith(task.hostRequest);
    expect(root.querySelector('[data-assistant-host]')).toBeNull();
    expect(root.textContent).not.toContain('/Downloads/foo.zpet');
  });

  it('shows the skill execution details and runs only after explicit confirmation', async () => {
    const task = hostWaitingTask('skill_run', {
      skillId: 'zpet-character-production',
      entrypoint: 'scripts/assemble.py',
      skillArgs: ['--config', 'config.json'],
      resources: ['references/guide.md'],
      skillInputs: ['authoring/inputs/授权透明图.png'],
      projectPath: 'projects/鲸鱼娘-3f9a2c',
      skillRuntime: 'managed-python 3.12.16',
      timeoutSecs: 120,
    });
    const request = task.hostRequest!;
    const observe = vi.fn();
    const runSkillRun = vi.fn(async (_request: unknown) => {});
    const appTools = { observe, isHandled: vi.fn(() => false), decline: vi.fn(), runSkillRun };
    const { root, controller } = mountWithTools(appTools, task);

    await controller.refresh();

    expect(root.textContent).toContain('执行 Skill 脚本「scripts/assemble.py」');
    expect(root.textContent).toContain('Skill：zpet-character-production');
    expect(root.textContent).toContain('参数：--config config.json');
    expect(root.textContent).toContain('随行资源：references/guide.md');
    expect(root.textContent).toContain('输入文件：authoring/inputs/授权透明图.png');
    expect(root.textContent).toContain('写入工程：projects/鲸鱼娘-3f9a2c');
    expect(root.textContent).toContain('快照不提供文件系统沙箱');
    expect(root.textContent).toContain('managed-python 3.12.16');
    expect(root.querySelector('[data-assistant-host-confirm-skill-run]')?.textContent).toContain('确认执行');
    expect(observe).toHaveBeenCalledTimes(1);
    expect(runSkillRun).not.toHaveBeenCalled();

    click(root, '[data-assistant-host-confirm-skill-run]');
    await vi.waitFor(() => expect(runSkillRun).toHaveBeenCalledWith(request));
  });

  it('declines a skill execution request without running it and ignores its stale confirmation button', async () => {
    const task = hostWaitingTask('skill_run', { skillId: 'zpet-character-production', entrypoint: 'scripts/assemble.py' });
    const decline = vi.fn(async () => {});
    const runSkillRun = vi.fn(async (_request: unknown) => {});
    const appTools = { observe: vi.fn(), isHandled: vi.fn(() => false), decline, runSkillRun };
    const { root, controller, set } = mountWithTools(appTools, task);

    await controller.refresh();
    const staleConfirm = root.querySelector<HTMLButtonElement>('[data-assistant-host-confirm-skill-run]')!;
    click(root, '[data-assistant-host-decline]');
    await vi.waitFor(() => expect(decline).toHaveBeenCalledWith(task.hostRequest));
    expect(runSkillRun).not.toHaveBeenCalled();

    set(fixture('pet-a', [{ ...task, status: 'running', hostRequest: null }]));
    await controller.refresh();
    staleConfirm.click();
    expect(runSkillRun).not.toHaveBeenCalled();
  });

  it('exposes the exact image plan and quota before allowing a generation request', async () => {
    const task = hostWaitingTask('pet_hatch_start', {
      petName: '星灯',
      idleMotionStyle: 'vertical',
      generationPlan: {
        format: 'z-pet-generation-plan', version: 1, packageVersion: '1.0.0',
        provider: { id: 'grsai', model: 'gpt-image-2.5-sunburst', endpoint: 'https://grsai.dakka.com.cn', credentialRef: 'ai-connection:private-reference' },
        parameters: { quality: 'xhigh', dimensions: '2880x2880', background: 'transparent', outputFormat: 'png' },
        references: [{ role: 'identity', sourcePath: '/授权/角色.png' }, { role: 'style', sourcePath: '/授权/风格.png' }],
        outputs: [{ groupId: 'idle', materialId: 'main', prompt: '保留星形面孔，完整身体居中。<script>unsafe</script>' }],
        budget: { maxRequests: 2, maxAttemptsPerOutput: 2 },
      },
    });
    const runHatchStart = vi.fn(async (_request: unknown) => {});
    const { root, controller } = mountWithTools({ observe: vi.fn(), isHandled: vi.fn(() => false), decline: vi.fn(), runHatchStart }, task);
    await controller.refresh();
    expect(root.textContent).toContain('gpt-image-2.5-sunburst');
    expect(root.textContent).toContain('静息动效：上下呼吸');
    expect(root.textContent).toContain('本机凭据引用：ai-connection:private-reference');
    expect(root.textContent).toContain('会把这条本机凭据用于向上方 Grsai 地址发送生图请求');
    expect(root.textContent).toContain('本计划最多提交 2 次，每张最多 2 次');
    expect(root.textContent).toContain('参考图 1（identity）：/授权/角色.png');
    expect(root.textContent).toContain('参考图 2（style）：/授权/风格.png');
    expect(root.textContent).toContain('工程位置：当前工作区的 projects/ 下新建');
    expect(root.querySelector('details')?.textContent).toContain(task.hostRequest!.generationPlan!.outputs[0].prompt);
    expect(root.querySelector('script')).toBeNull();
    const card = root.querySelector<HTMLElement>('[data-chat-assistant-authorization] .pet-chat-assistant__approval')!;
    const details = card.querySelector<HTMLDetailsElement>('details')!;
    details.open = true;
    card.scrollTop = 96;
    await controller.refresh();
    expect(root.querySelector('[data-chat-assistant-authorization] .pet-chat-assistant__approval')).toBe(card);
    expect(details.open).toBe(true);
    expect(card.scrollTop).toBe(96);
    expect(runHatchStart).not.toHaveBeenCalled();
    click(root, '[data-assistant-host-confirm-hatch-start]');
    await vi.waitFor(() => expect(runHatchStart).toHaveBeenCalledWith(task.hostRequest));
  });

  it('names the creative project location on the generation card', async () => {
    const cases: [Record<string, string>, string][] = [
      [{ projectId: '星灯-3f9a2c' }, '工程位置：projects/星灯-3f9a2c（续做已有工程）'],
      [{ projectPath: '/示例/文档/星灯' }, '工程位置：/示例/文档/星灯'],
    ];
    for (const [fields, expected] of cases) {
      const task = hostWaitingTask('pet_hatch_start', { petName: '星灯', referencePath: '/授权/角色.png', ...fields });
      const { root, controller } = mountWithTools({ observe: vi.fn(), isHandled: vi.fn(() => false), decline: vi.fn(), runHatchStart: vi.fn() }, task);
      await controller.refresh();
      expect(root.textContent).toContain(expected);
    }
  });

  it('keeps a targeted retry behind confirmation and rejects a stale card after cancellation', async () => {
    // ZP-2026-0183：计划覆盖的续作是 auto，时间线不渲染确认卡。
    const covered = hostWaitingTask('pet_hatch_retry', { kind: 'auto', hatchTaskId: 'hatch-abc123', hatchRetryKind: 'repackage' });
    const coveredTools = { observe: vi.fn(), isHandled: vi.fn(() => false), decline: vi.fn(), runHatchRetry: vi.fn() };
    const coveredMount = mountWithTools(coveredTools, covered);
    await coveredMount.controller.refresh();
    expect(coveredMount.root.querySelector('[data-assistant-host]')).toBeNull();
    coveredMount.controller.dispose();
  });

  it('keeps a targeted retry behind confirmation and rejects a stale card after cancellation', async () => {
    const task = hostWaitingTask('pet_hatch_retry', { hatchTaskId: 'hatch-abc123', hatchSlotId: 'greet-main', hatchRetryKind: 'retry-slot' });
    const runHatchRetry = vi.fn(async (_request: unknown) => {});
    const decline = vi.fn(async () => {});
    const { root, controller, set } = mountWithTools({ observe: vi.fn(), isHandled: vi.fn(() => false), decline, runHatchRetry }, task);
    await controller.refresh();
    expect(root.textContent).toContain('仅补这一张图');
    expect(root.textContent).toContain('hatch-abc123');
    expect(root.textContent).toContain('greet-main');
    expect(root.textContent).toContain('沿用已确认的生成计划与重试额度');
    expect(root.textContent).toContain('补图会消耗图像服务额度');
    expect(runHatchRetry).not.toHaveBeenCalled();
    const staleConfirm = root.querySelector<HTMLButtonElement>('[data-assistant-host-confirm-hatch-retry]')!;
    click(root, '[data-assistant-host-decline]');
    await vi.waitFor(() => expect(decline).toHaveBeenCalledWith(task.hostRequest));
    set(fixture('pet-a', [{ ...task, status: 'running', hostRequest: null }]));
    await controller.refresh();
    staleConfirm.click();
    expect(runHatchRetry).not.toHaveBeenCalled();
    const next = hostWaitingTask('pet_hatch_retry', { hatchTaskId: 'hatch-abc123', hatchRetryKind: 'repackage' });
    set(fixture('pet-a', [next]));
    await controller.refresh();
    expect(root.textContent).toContain('重新构包');
    click(root, '[data-assistant-host-confirm-hatch-retry]');
    await vi.waitFor(() => expect(runHatchRetry).toHaveBeenCalledWith(next.hostRequest));
  });

  it('confirms resuming an existing image job as polling only', async () => {
    const task = hostWaitingTask('pet_hatch_retry', {
      hatchTaskId: 'hatch-abc123', hatchSlotId: 'greet-main', hatchRetryKind: 'resume-submission',
    });
    const runHatchRetry = vi.fn(async (_request: unknown) => {});
    const { root, controller } = mountWithTools(
      { observe: vi.fn(), isHandled: vi.fn(() => false), decline: vi.fn(), runHatchRetry },
      task,
    );
    await controller.refresh();
    expect(root.textContent).toContain('继续已提交的图片任务');
    expect(root.textContent).toContain('只查询并下载同一任务中已提交图片的结果');
    expect(root.textContent).not.toContain('会消耗图像服务额度');
    expect(runHatchRetry).not.toHaveBeenCalled();
    click(root, '[data-assistant-host-confirm-hatch-retry]');
    await vi.waitFor(() => expect(runHatchRetry).toHaveBeenCalledWith(task.hostRequest));
  });

  it('auto-executes an install host request without a confirmation card', async () => {
    const runInstall = vi.fn(async (_request: unknown, _options: unknown) => {});
    const observe = vi.fn();
    const appTools = {
      observe,
      isHandled: vi.fn(() => false),
      decline: vi.fn(),
      runInstall,
      suiteNameOf: vi.fn(() => 'Firefly'),
      activeSuiteId: vi.fn(() => 'pet-a'),
    };
    const installTask = hostWaitingTask('suite_package_install', { requestId: 'req-1', kind: 'auto' });
    const { root, controller } = mountWithTools(appTools, installTask);
    await controller.refresh();
    // The app layer owns the job, so the chat only observes the request once.
    expect(observe).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledWith(installTask.hostRequest);
    expect(root.querySelector('[data-assistant-host]')).toBeNull();
    expect(root.querySelector('[data-assistant-host-confirm]')).toBeNull();
    expect(root.querySelector('[data-assistant-host-trust-persona]')).toBeNull();
    expect(runInstall).not.toHaveBeenCalled();
  });

  it('auto-executes auto host requests once per request id without a tool card', async () => {
    const observe = vi.fn();
    const appTools = {
      observe,
      isHandled: vi.fn(() => false),
      decline: vi.fn(),
      suiteNameOf: vi.fn(() => 'Firefly'),
      activeSuiteId: vi.fn(() => 'pet-a'),
    };
    const autoTask: AssistantTask = {
      ...hostWaitingTask('suite_package_inspect', { requestId: 'req-1', kind: 'auto' }),
    };
    const { controller } = mountWithTools(appTools, autoTask);
    await controller.refresh();
    expect(observe).toHaveBeenCalledTimes(1);
    await controller.refresh();
    expect(observe).toHaveBeenCalledTimes(1);
    // ZP-2026-0183：切换与外部 Skill 源按明确指令直接执行；时间线不再渲染
    // 切换卡、Skill 源卡或“等待应用操作”占位卡。
    const activate = hostWaitingTask('suite_activate', { kind: 'auto', suiteId: 'suite-2' });
    const f2 = { client: createClient(fixture('pet-a', [activate])).client };
    controller.dispose();
    const root2 = document.createElement('div');
    document.body.append(root2);
    const controller2 = createPetChatAssistantController({
      client: f2.client, suiteId: 'pet-a', companionName: '小 Z',
      onOpenSpace: vi.fn(async () => {}), onResourceSelected: vi.fn(),
      appTools: appTools as never,
    });
    root2.innerHTML = `${controller2.toolbarHtml()}${controller2.activityHtml()}`;
    controller2.bind(root2);
    cleanups.push(() => controller2.dispose());
    await controller2.refresh();
    // 状态行保留“等待应用操作”，但没有任何带确认按钮或占位正文的工具卡。
    expect(root2.querySelector('[data-assistant-host]')).toBeNull();
    expect(root2.textContent).not.toContain('确认切换');
    expect(root2.querySelector('[data-assistant-host-confirm]')).toBeNull();
  });
});
