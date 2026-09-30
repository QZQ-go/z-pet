// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountAssistantSpaceApp } from './assistant-space-app';
import type { AssistantSnapshot, AssistantTask } from './assistant-client';

const cleanups: Array<() => void> = [];
afterEach(() => { cleanups.splice(0).forEach(fn => fn()); vi.useRealTimers(); document.body.innerHTML = ''; });

function snapshot(suiteId = 'pet-a'): AssistantSnapshot {
  return {
    suiteId, workspacePath: `/space/${suiteId}`, permission: 'approval', tasks: [],
    files: [
      { name: '较早.md', path: `/space/${suiteId}/较早.md`, bytes: 10, modifiedAt: 1 },
      { name: '较新.md', path: `/space/${suiteId}/较新.md`, bytes: 1024, modifiedAt: 2 },
    ],
  };
}

function task(id: string, work: boolean): AssistantTask {
  return { id, suiteId: 'pet-a', title: work ? '整理记录' : '你好', status: 'completed', startedAt: 1, finishedAt: 2, approval: null, operations: work ? [{ id: 'op-1', tool: 'create_text_file', path: '/space/pet-a/较新.md', code: 'created', ok: true, at: 2, bytes: 1024, backupPath: null }] : [] };
}

function mount(initial = snapshot()) {
  let state = initial;
  const client = {
    snapshot: vi.fn(async () => structuredClone(state)),
    openWorkspace: vi.fn(async () => {}), openResult: vi.fn(async () => {}), revealResult: vi.fn(async () => {}),
    stopTask: vi.fn(), setPermission: vi.fn(), resolveApproval: vi.fn(),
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
    expect(root.textContent).toContain('联网搜索 · 已完成');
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
    expect(f.root.textContent).toContain('新名字的空间');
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
    expect(f.root.textContent).toContain('小 B的空间');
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
    expect(client.setPermission).not.toHaveBeenCalled();
    expect(client.resolveApproval).not.toHaveBeenCalled();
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
