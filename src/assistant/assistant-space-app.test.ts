// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountAssistantSpaceApp } from './assistant-space-app';
import type { AssistantClient, AssistantSnapshot, AssistantTask } from './assistant-client';

const cleanups: Array<() => void> = [];
afterEach(() => { cleanups.splice(0).forEach(fn => fn()); vi.useRealTimers(); document.body.innerHTML = ''; });

function snapshot(suiteId = 'pet-a'): AssistantSnapshot {
  return {
    suiteId, workspaceBinding: 'dedicated', workspacePath: `/space/${suiteId}`, tasks: [],
    files: [
      { name: '较早.md', path: `/space/${suiteId}/较早.md`, bytes: 10, modifiedAt: 1 },
      { name: '较新.md', path: `/space/${suiteId}/较新.md`, bytes: 1024, modifiedAt: 2 },
    ],
  };
}

function task(id: string, work: boolean): AssistantTask {
  return { id, suiteId: 'pet-a', title: work ? '整理记录' : '你好', status: 'completed', startedAt: 1, finishedAt: 2, operations: work ? [{ id: 'op-1', tool: 'create_text_file', path: '/space/pet-a/较新.md', code: 'created', ok: true, at: 2, bytes: 1024, backupPath: null }] : [] };
}

function mount(initial = snapshot()) {
  let state = initial;
  const client = {
    snapshot: vi.fn(async () => structuredClone(state)),
    openWorkspace: vi.fn(async () => {}), openResult: vi.fn(async () => {}), revealResult: vi.fn(async () => {}),
    stopTask: vi.fn(),
  };
  const root = document.createElement('div'); document.body.append(root);
  const close = vi.fn();
  const app = mountAssistantSpaceApp(root, { identity: { suiteId: initial.suiteId, companionName: '小 Z' }, client, onClose: close, pollMs: 60_000 });
  cleanups.push(app.dispose);
  return { root, app, client, close, set(next: AssistantSnapshot) { state = next; } };
}

function click(root: HTMLElement, selector: string): void { root.querySelector<HTMLButtonElement>(selector)!.click(); }

describe('independent assistant space', () => {
  it('sorts files by modification time and sends only their returned paths to native open/reveal', async () => {
    const { root, app, client } = mount(); await app.refresh();
    expect([...root.querySelectorAll('.pet-assistant-space__filename')].map(el => el.textContent)).toEqual(['较新.md', '较早.md']);
    click(root, '[data-space-open]');
    await vi.waitFor(() => expect(client.openResult).toHaveBeenCalledWith('pet-a', '/space/pet-a/较新.md'));
    click(root, '[data-space-reveal]');
    await vi.waitFor(() => expect(client.revealResult).toHaveBeenCalledWith('pet-a', '/space/pet-a/较新.md'));
    click(root, '[data-space-open-workspace]');
    await vi.waitFor(() => expect(client.openWorkspace).toHaveBeenCalledWith('pet-a'));
  });

  it('shows a quiet empty state with its folder still available', async () => {
    const { root, app } = mount({ ...snapshot(), files: [] }); await app.refresh();
    expect(root.textContent).toContain('这里还没有文件');
    expect(root.querySelector<HTMLButtonElement>('[data-space-open-workspace]')!.disabled).toBe(false);
    expect(root.querySelector<HTMLElement>('[data-space-location]')!.hidden).toBe(true);
  });

  it('keeps Pi outputs and failed command logs actionable with exact execution evidence', async () => {
    const command = `printf '%s\\n' '<script>"quoted" & path</script>'\nexit 3`;
    const operation = task('work', true).operations[0];
    const work: AssistantTask = { ...task('work', true), operations: [
      { ...operation, tool: 'write', path: '/space/pet-a/result.md' },
      { ...operation, id: 'edit', tool: 'edit', path: '/notes/changed.md' },
      { ...operation, id: 'grep', tool: 'grep', path: '/notes' },
      { ...operation, id: 'bash-ok', tool: 'bash', path: '/command/cwd', command: 'pwd', exitCode: 0 },
      { ...operation, id: 'bash-error', tool: 'bash', path: '/command/cwd', command, exitCode: 3, ok: false, outputPath: '/space/pet-a/command.log' },
    ] };
    const { root, app, client } = mount({ ...snapshot(), files: [], tasks: [work] });
    await app.refresh();
    expect([...root.querySelectorAll<HTMLElement>('[data-space-open]')].map(button => button.dataset.spaceOpen)).toEqual(['/space/pet-a/result.md', '/notes/changed.md', '/space/pet-a/command.log']);
    expect([...root.querySelectorAll('pre code')].map(code => code.textContent)).toEqual(['pwd', command]);
    expect(root.querySelector('script')).toBeNull();
    expect(root.textContent).toContain('工作目录：/command/cwd');
    expect(root.textContent).toContain('退出码：0');
    expect(root.textContent).toContain('退出码：3');
    click(root, '[data-space-open="/space/pet-a/command.log"]');
    await vi.waitFor(() => expect(client.openResult).toHaveBeenCalledWith('pet-a', '/space/pet-a/command.log'));
  });

  it('keeps the original backup visible and opens and locates the recorded result through the suite route', async () => {
    const resultPath = '/notes/changed.md';
    const backupPath = '/private/pet-a/backups/changed.md';
    const work = task('work', true);
    work.operations = [{ ...work.operations[0], tool: 'edit', code: 'updated', path: resultPath, backupPath }];
    const { root, app, client } = mount({ ...snapshot(), files: [], tasks: [work] });
    await app.refresh();

    expect(root.querySelector('[data-space-operation="op-1"]')?.textContent).toContain(backupPath);
    click(root, '[data-space-open]');
    await vi.waitFor(() => expect(client.openResult).toHaveBeenCalledExactlyOnceWith('pet-a', resultPath));
    click(root, '[data-space-reveal]');
    await vi.waitFor(() => expect(client.revealResult).toHaveBeenCalledExactlyOnceWith('pet-a', resultPath));
  });

  it('keeps polling from replacing focused file actions, scroll or expanded work records', async () => {
    const state = { ...snapshot(), tasks: [task('work', true), task('chat', false)] };
    const f = mount(state); await f.app.refresh();
    expect(f.root.textContent).toContain('最近工作 · 1');
    expect(f.root.textContent).not.toContain('你好');
    const scroll = f.root.querySelector<HTMLElement>('[data-space-scroll]')!;
    const details = f.root.querySelector<HTMLDetailsElement>('[data-space-disclosure]')!;
    details.open = true; details.dispatchEvent(new Event('toggle'));
    const button = f.root.querySelector<HTMLButtonElement>('[data-space-open]')!; button.focus();
    await f.app.refresh(); expect(document.activeElement).toBe(button);
    scroll.scrollTop = 140;
    f.set({ ...state, files: [...state.files, { name: '新结果.md', path: '/space/pet-a/新结果.md', modifiedAt: 3, bytes: 10 }] });
    await f.app.refresh();
    expect(scroll.scrollTop).toBe(140);
    expect((document.activeElement as HTMLElement).dataset.spaceOpen).toBe('/space/pet-a/较新.md');
    expect(f.root.querySelector<HTMLDetailsElement>('[data-space-disclosure]')!.open).toBe(true);
  });

  it('shows search queries and readable failures without treating the provider as a file', async () => {
    const query = '<script>"latest" & Tauri / Rust</script>';
    const operation = task('work', true).operations[0];
    const work: AssistantTask = { ...task('search', true), operations: [
      { ...operation, tool: 'web_search', path: 'https://mcp.exa.ai', query, code: 'ok' },
      { ...operation, id: 'search-error', tool: 'web_search', path: 'https://mcp.exa.ai', query, ok: false, code: 'search-timeout' },
    ] };
    const { root, app, client } = mount({ ...snapshot(), files: [], tasks: [work] });
    await app.refresh();
    expect(root.textContent).toContain(`查询：${query}`);
    expect(root.textContent).toContain('联网搜索 · 完成');
    expect(root.textContent).toContain('搜索超时');
    expect(root.textContent).not.toContain('https://mcp.exa.ai');
    expect(root.querySelector('script, [data-space-open], [data-space-reveal]')).toBeNull();
    expect(client.openResult).not.toHaveBeenCalled();
  });

  it('keeps file errors visible through successful polling and can recover on retry', async () => {
    const { root, app, client } = mount(); await app.refresh();
    client.openResult.mockRejectedValueOnce(new Error('gone'));
    click(root, '[data-space-open]');
    await vi.waitFor(() => expect(root.textContent).toContain('文件未能打开'));
    await app.refresh(); expect(root.querySelector<HTMLElement>('[data-space-error]')!.hidden).toBe(false);
    click(root, '[data-space-retry]');
    await vi.waitFor(() => expect(root.querySelector<HTMLElement>('[data-space-error]')!.hidden).toBe(true));
  });

  it('shares Skill summaries and readable failures while rendering no empty detail paragraphs', async () => {
    const base = { ...task('work', true).operations[0], path: '', bytes: null };
    const work: AssistantTask = { ...task('work', true), operations: [
      { ...base, id: 'empty', tool: 'future_tool', path: ' ', backupPath: ' ' },
      { ...base, id: 'skill', tool: 'skills_load', skillId: 'builtin/hatch', bytes: 512, summary: { target: '<桌宠生成>', sourceKind: 'builtin' } },
      { ...base, id: 'error', tool: 'skills_load', ok: false, code: 'skill-not-found', skillId: 'builtin/missing' },
      { ...base, id: 'unknown', tool: 'future_tool', ok: false, code: 'RAW PRIVATE RESPONSE' },
    ] };
    const f = mount({ ...snapshot(), files: [], tasks: [work] }); await f.app.refresh();
    expect(f.root.textContent).toContain('读取 Skill 说明 · 完成 · <桌宠生成>');
    expect(f.root.textContent).toContain('读取：512 B');
    expect(f.root.textContent).toContain('来源：应用内置');
    expect(f.root.textContent).toContain('未找到该 Skill');
    expect(f.root.textContent).toContain('未记录可读的失败原因');
    expect(f.root.textContent).not.toContain('RAW PRIVATE RESPONSE');
    expect([...f.root.querySelectorAll('.pet-assistant-space__records p')].every(el => el.textContent!.trim())).toBe(true);
    expect(f.root.querySelector('[data-space-operation=empty] p, script')).toBeNull();
  });

  it.each(['completed', 'failed', 'cancelled', 'interrupted'] as const)('shows unfinished operations stopped after task %s', async (status) => {
    const base = { ...task('work', true).operations[0], path: '', bytes: null, ok: false };
    const work: AssistantTask = { ...task('work', true), status, operations: [
      { ...base, id: 'pending', tool: 'skills_load', code: 'started' },
      { ...base, id: 'cancel', tool: 'web_search', code: 'cancelled' },
      { ...base, id: 'decline', tool: 'suite_package_select', code: 'user-declined' },
    ] };
    const f = mount({ ...snapshot(), files: [], tasks: [work] }); await f.app.refresh();
    const rows = [...f.root.querySelectorAll<HTMLElement>('[data-space-operation]')];
    expect(rows.every(row => row.dataset.operationState === 'stopped' && row.textContent!.includes('已停止'))).toBe(true);
    expect(rows.every(row => !row.textContent!.includes('失败'))).toBe(true);
  });

  it('keeps zero-operation application work visible as a static work row through completion', async () => {
    const pending: AssistantTask = { ...task('pending', false), title: '读取资料', status: 'waiting-host', hostRequest: { id: 'confirmation', taskId: 'pending', tool: 'skill_run', createdAt: 1 } };
    const f = mount({ ...snapshot(), files: [], tasks: [pending] }); await f.app.refresh();
    expect(f.root.querySelector('[data-space-disclosure=pending]')).toBeNull();
    const row = f.root.querySelector<HTMLElement>('[data-space-task=pending]')!;
    expect(row.textContent).toBe('正在处理 · 读取资料');
    expect(row.querySelector('summary, button, [tabindex]')).toBeNull();
    expect(f.root.textContent).not.toContain('尚无执行记录');
    f.set({ ...snapshot(), files: [], tasks: [{ ...pending, status: 'cancelled', hostRequest: null }] });
    await f.app.refresh();
    expect(f.root.querySelector('[data-space-task=pending]')!.textContent).toBe('已停止 · 读取资料');
  });

  it('preserves focused commands and falls back to the work summary when detail disappears', async () => {
    const work: AssistantTask = { ...task('command-task', true), operations: [{ ...task('work', true).operations[0], tool: 'bash', command: 'pwd' }] };
    const f = mount({ ...snapshot(), files: [], tasks: [work] }); await f.app.refresh();
    for (const details of f.root.querySelectorAll<HTMLDetailsElement>('[data-space-disclosure]')) { details.open = true; details.dispatchEvent(new Event('toggle')); }
    f.root.querySelector<HTMLElement>('[data-space-command]')!.focus();
    f.set({ ...snapshot(), files: [], tasks: [{ ...work, finishedAt: 3 }] });
    await f.app.refresh();
    expect((document.activeElement as HTMLElement).dataset.spaceCommand).toBe('op-1');
    // A task can lose its detail on a status-only legacy snapshot.
    f.root.querySelector<HTMLElement>('[data-space-disclosure=command-task] > summary')!.focus();
    f.set({ ...snapshot(), files: [], tasks: [{ ...work, operations: [] }] });
    await f.app.refresh();
    expect(document.activeElement).toBe(f.root.querySelector('[data-space-disclosure=work] > summary'));
  });

  it('retains prior files on a read failure and recovers without losing the window', async () => {
    const { root, app, client } = mount(); await app.refresh();
    client.snapshot.mockRejectedValueOnce(new Error('offline')); await app.refresh();
    expect(root.textContent).toContain('暂时无法读取空间');
    expect(root.textContent).toContain('较新.md');
    await app.refresh(); expect(root.querySelector<HTMLElement>('[data-space-error]')!.hidden).toBe(true);
  });

  it('rejects late reads and action failures after switching pets, while rename keeps files', async () => {
    const f = mount(); await f.app.refresh();
    f.app.setIdentity({ suiteId: 'pet-a', companionName: '新名字' });
    expect(f.root.textContent).toContain('新名字的专属工作区');
    expect(f.root.textContent).toContain('较新.md');
    let resolveOld!: (value: AssistantSnapshot) => void;
    f.client.snapshot.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    const pending = f.app.refresh();
    let rejectOpen!: (value: Error) => void;
    f.client.openResult.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectOpen = reject; }));
    click(f.root, '[data-space-open]');
    f.set({ ...snapshot('pet-b'), files: [] });
    f.app.setIdentity({ suiteId: 'pet-b', companionName: '小 B' });
    await f.app.refresh();
    resolveOld(snapshot()); rejectOpen(new Error('old action')); await pending;
    expect(f.root.textContent).toContain('小 B的专属工作区');
    expect(f.root.textContent).not.toContain('较新.md');
    expect(f.root.querySelector<HTMLElement>('[data-space-error]')!.hidden).toBe(true);
  });

  it('supports menu arrows, path disclosure and Escape without closing chat work', async () => {
    const { root, app, close, client } = mount(); await app.refresh();
    // ZP-2026-0097.5：菜单容器/项接共享 pet-ui-menu 基线，仅保留定位领域 class。
    const menu = root.querySelector<HTMLElement>('[data-space-menu]')!;
    expect(menu.classList.contains('pet-ui-menu')).toBe(true);
    expect(menu.classList.contains('pet-context-menu')).toBe(false);
    for (const item of menu.querySelectorAll('[role="menuitem"]')) {
      expect(item.classList.contains('pet-ui-menu__item')).toBe(true);
      expect(item.classList.contains('pet-context-menu__action')).toBe(false);
    }
    click(root, '[data-space-menu-toggle]');
    expect(document.activeElement).toBe(root.querySelector('[data-space-refresh]'));
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(root.querySelector('[data-space-location-toggle]'));
    click(root, '[data-space-location-toggle]');
    expect(root.querySelector<HTMLElement>('[data-space-location]')!.hidden).toBe(false);
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector<HTMLElement>('[data-space-location]')!.hidden).toBe(true);
    expect(close).not.toHaveBeenCalled();
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    app.dispose();
    expect(client.stopTask).not.toHaveBeenCalled();
  });

  it('stops polling on dispose and ignores outstanding results', async () => {
    vi.useFakeTimers();
    const f = mount(); await f.app.refresh();
    const count = f.client.snapshot.mock.calls.length;
    f.app.dispose(); await vi.advanceTimersByTimeAsync(120000);
    expect(f.client.snapshot).toHaveBeenCalledTimes(count);
    expect(f.client.stopTask).not.toHaveBeenCalled();
  });

  it('escapes names and task metadata instead of interpreting them as markup', async () => {
    const initial = snapshot(); initial.files[0].name = '<img src=x onerror=alert(1)>';
    initial.tasks = [{ ...task('safe', true), title: '<script>bad()</script>' }];
    const { root, app } = mount(initial); await app.refresh();
    expect(root.querySelector('img,script')).toBeNull(); expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});

describe('assistant space by verified space id', () => {
  const spaceId = 'a'.repeat(12);

  function mountSpace(overrides: Partial<import('./assistant-space-client').AssistantSpaceSnapshot> = {}) {
    let state: import('./assistant-space-client').AssistantSpaceSnapshot = {
      spaceId,
      binding: 'dedicated',
      suites: [],
      suiteId: 'removed-suite',
      name: '旧桌宠',
      ownership: 'preserved',
      reason: null,
      workspacePath: `/spaces/${spaceId}/workspace`,
      files: [
        { name: '保留.md', path: `/spaces/${spaceId}/workspace/保留.md`, bytes: 12, modifiedAt: 5 },
      ],
      filesTruncated: false,
      tasks: [],
      taskState: 'missing',
      ...overrides,
    };
    const spaceClient = {
      spaceSnapshot: vi.fn(async () => structuredClone(state)),
      openSpaceFolder: vi.fn(async () => {}),
      openSpaceResult: vi.fn(async () => {}),
      revealSpaceResult: vi.fn(async () => {}),
    };
    const root = document.createElement('div'); document.body.append(root);
    const close = vi.fn();
    const app = mountAssistantSpaceApp(root, {
      identity: { spaceId, companionName: '旧桌宠', ownership: 'preserved' },
      spaceClient,
      onClose: close,
      pollMs: 60_000,
    });
    cleanups.push(app.dispose);
    return { root, app, spaceClient, close, set(next: typeof state) { state = next; } };
  }

  it('opens a retained space read-only with its true ownership label', async () => {
    const f = mountSpace(); await f.app.refresh();
    expect(f.root.querySelector('[data-space-name]')!.textContent).toBe('旧桌宠');
    const banner = f.root.querySelector<HTMLElement>('[data-space-ownership]')!;
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toBe('桌宠已删除，资料保留');
    expect(f.root.textContent).toContain('保留.md');
    expect(f.root.textContent).not.toContain('小 Z');
    expect(f.root.querySelector<HTMLButtonElement>('[data-space-open-workspace]')!.disabled).toBe(false);
    click(f.root, '[data-space-open]');
    await vi.waitFor(() => expect(f.spaceClient.openSpaceResult).toHaveBeenCalledWith(spaceId, `/spaces/${spaceId}/workspace/保留.md`));
    click(f.root, '[data-space-reveal]');
    await vi.waitFor(() => expect(f.spaceClient.revealSpaceResult).toHaveBeenCalledWith(spaceId, `/spaces/${spaceId}/workspace/保留.md`));
    click(f.root, '[data-space-open-workspace]');
    await vi.waitFor(() => expect(f.spaceClient.openSpaceFolder).toHaveBeenCalledWith(spaceId));
  });

  it('keeps unconfirmed ownership honest and explains the native reason', async () => {
    const f = mountSpace({ ownership: 'unconfirmed', reason: 'canonical-unavailable', suiteId: null, name: null, taskState: 'unreadable' });
    f.app.setIdentity({ spaceId, companionName: '未确认归属的空间', ownership: 'unconfirmed' });
    await f.app.refresh();
    const banner = f.root.querySelector<HTMLElement>('[data-space-ownership]')!;
    expect(banner.textContent).toContain('归属待确认');
    expect(banner.textContent).toContain('偏好设置暂不可用');
    expect(banner.textContent).not.toContain('资料保留');
    expect(f.root.textContent).toContain('任务记录暂时无法读取');
    expect(f.root.textContent).toContain('保留.md');
  });

  it('explains that a browser preview cannot read space files instead of loading forever', async () => {
    const root = document.createElement('div'); document.body.append(root);
    const app = mountAssistantSpaceApp(root, {
      identity: { spaceId, companionName: '旧桌宠', ownership: 'preserved' },
      onClose: vi.fn(),
      pollMs: 60_000,
    });
    cleanups.push(app.dispose);
    await app.refresh();
    expect(root.textContent).toContain('请在桌面应用中查看这个空间的文件。');
    expect(root.textContent?.split('请在桌面应用中查看这个空间的文件。').length).toBe(2);
    expect(root.textContent).not.toContain('正在读取空间…');
    expect(root.querySelector<HTMLElement>('[data-space-error]')!.hidden).toBe(true);
  });

  it('labels bounded file lists instead of implying a complete total', async () => {
    const f = mountSpace({ filesTruncated: true }); await f.app.refresh();
    expect(f.root.querySelector('[data-space-count]')!.textContent).toBe('最近 1 个文件');
  });

  it('rejects late snapshots for the previous space and keeps the window usable', async () => {
    const f = mountSpace(); await f.app.refresh();
    let resolveOld!: (value: import('./assistant-space-client').AssistantSpaceSnapshot) => void;
    f.spaceClient.spaceSnapshot.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    const pending = f.app.refresh();
    const secondId = 'b'.repeat(12);
    f.set({ spaceId: secondId, binding: 'dedicated', suites: [], suiteId: null, name: null, ownership: 'unconfirmed', reason: 'owner-unverified', workspacePath: `/spaces/${secondId}/workspace`, files: [], filesTruncated: false, tasks: [], taskState: 'missing' });
    f.app.setIdentity({ spaceId: secondId, companionName: '另一个空间', ownership: 'unconfirmed' });
    await f.app.refresh();
    resolveOld({ spaceId, binding: 'dedicated', suites: [], suiteId: null, name: null, ownership: 'unconfirmed', reason: 'owner-unverified', workspacePath: '/old', files: [{ name: '迟到.md', path: '/old/迟到.md', bytes: 1, modifiedAt: 1 }], filesTruncated: false, tasks: [], taskState: 'missing' });
    await pending;
    expect(f.root.textContent).not.toContain('迟到.md');
    expect(f.root.querySelector<HTMLElement>('[data-space-error]')!.hidden).toBe(true);
  });
});

describe('workspace binding in the space window', () => {
  function mountBinding(initial: AssistantSnapshot, setWorkspaceBinding?: AssistantClient['setWorkspaceBinding']) {
    let state = initial;
    const client = {
      snapshot: vi.fn(async () => structuredClone(state)),
      openWorkspace: vi.fn(async () => {}), openResult: vi.fn(async () => {}), revealResult: vi.fn(async () => {}),
      stopTask: vi.fn(),
      ...(setWorkspaceBinding ? { setWorkspaceBinding } : {}),
    };
    const root = document.createElement('div'); document.body.append(root);
    const app = mountAssistantSpaceApp(root, {
      identity: { suiteId: initial.suiteId, companionName: '小 Z', ...(initial.workspaceBinding ? { binding: initial.workspaceBinding } : {}) },
      client, onClose: vi.fn(), pollMs: 60_000,
    });
    cleanups.push(app.dispose);
    return { root, app, client, set(next: AssistantSnapshot) { state = next; } };
  }

  it('titles a shared workspace without a pet name and lists the pets that share it', async () => {
    const f = mountBinding({ ...snapshot(), workspaceBinding: 'shared', workspacePath: '/profile/workspace', files: [] });
    await f.app.refresh();
    expect(f.root.querySelector<HTMLElement>('[data-space-name]')!.textContent).toBe('共享工作区');
    expect(f.root.textContent).toContain('这里还没有文件');
    expect(f.root.textContent).toContain('所有桌宠共用的位置');
    expect(f.root.textContent).not.toContain('小 Z的');
  });

  it('switches to a dedicated workspace through the options menu and follows the returned snapshot', async () => {
    const dedicated: AssistantSnapshot = {
      ...snapshot(), workspaceBinding: 'dedicated', workspacePath: '/profile/workspace-0123456789ab', files: [],
    };
    const setWorkspaceBinding = vi.fn(async () => structuredClone(dedicated));
    const f = mountBinding({ ...snapshot(), workspaceBinding: 'shared', workspacePath: '/profile/workspace', files: [] }, setWorkspaceBinding);
    await f.app.refresh();
    const toggle = f.root.querySelector<HTMLButtonElement>('[data-space-binding-toggle]')!;
    expect(toggle.hidden).toBe(false);
    expect(toggle.textContent).toBe('改用专属工作区');
    toggle.click();
    await vi.waitFor(() => expect(setWorkspaceBinding).toHaveBeenCalledWith('pet-a', 'dedicated'));
    await vi.waitFor(() => expect(f.root.querySelector<HTMLElement>('[data-space-name]')!.textContent).toBe('小 Z的专属工作区'));
    expect(f.root.querySelector<HTMLElement>('[data-space-path]')!.textContent).toBe('/profile/workspace-0123456789ab');
    expect(f.root.querySelector<HTMLButtonElement>('[data-space-binding-toggle]')!.textContent).toBe('改用共享工作区');
    expect(f.root.textContent).toContain('专属工作区');
  });

  it('explains a refused switch while a task is running and keeps the current workspace', async () => {
    const setWorkspaceBinding = vi.fn(async () => { throw 'task-active'; });
    const f = mountBinding({ ...snapshot(), workspaceBinding: 'shared', workspacePath: '/profile/workspace' }, setWorkspaceBinding);
    await f.app.refresh();
    click(f.root, '[data-space-binding-toggle]');
    await vi.waitFor(() => expect(f.root.querySelector<HTMLElement>('[data-space-error]')!.hidden).toBe(false));
    expect(f.root.querySelector<HTMLElement>('[data-space-error]')!.textContent).toContain('桌宠正在处理任务，完成后再切换工作区');
    expect(f.root.querySelector<HTMLElement>('[data-space-name]')!.textContent).toBe('共享工作区');
    expect(f.root.querySelector<HTMLElement>('[data-space-path]')!.textContent).toBe('/profile/workspace');
  });

  it('never offers the switch for console-opened spaces or when the host lacks the command', async () => {
    const f = mountBinding(snapshot());
    await f.app.refresh();
    expect(f.root.querySelector<HTMLButtonElement>('[data-space-binding-toggle]')!.hidden).toBe(true);
    const spaceId = 'c'.repeat(12);
    const spaceClient: import('./assistant-space-client').AssistantSpaceViewerClient = {
      spaceSnapshot: vi.fn(async () => ({ spaceId, binding: 'dedicated' as const, suites: [], suiteId: 'pet-a', name: '小 Z', ownership: 'attached' as const, reason: null, workspacePath: '/profile/workspace-c', files: [], filesTruncated: false, tasks: [], taskState: 'missing' as const })),
      openSpaceFolder: vi.fn(async () => {}), openSpaceResult: vi.fn(async () => {}), revealSpaceResult: vi.fn(async () => {}),
    };
    const root = document.createElement('div'); document.body.append(root);
    const app = mountAssistantSpaceApp(root, { identity: { spaceId, companionName: '小 Z' }, spaceClient, onClose: vi.fn(), pollMs: 60_000 });
    cleanups.push(app.dispose);
    await app.refresh();
    expect(root.querySelector<HTMLButtonElement>('[data-space-binding-toggle]')!.hidden).toBe(true);
    // 只读投影说明它是专属工作区，但不提供切换。
    expect(root.querySelector<HTMLElement>('[data-space-name]')!.textContent).toBe('小 Z的专属工作区');
  });
});
