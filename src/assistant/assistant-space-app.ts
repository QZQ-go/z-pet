import { type AssistantClient, type AssistantOperation, type AssistantSnapshot, type AssistantTask, assistantOperationResultPath } from './assistant-client';
import { presentAssistantOperation } from './assistant-operation-presentation';
import { escapeHtml } from '../chat/chat-html';
import type { PetAssistantSpaceIdentity } from '../shell/pet-assistant-space-window';

const FILE_ICON = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M5 2.5h6l4 4v11H5Zm6 0v4h4M7.5 10h5m-5 3h5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
const TASK_LABELS: Record<AssistantTask['status'], string> = { running: '正在处理', 'waiting-approval': '等待授权', 'waiting-host': '等待应用操作', completed: '已完成', failed: '未完成', cancelled: '已停止', interrupted: '已中断' };

export interface AssistantSpaceAppOptions {
  identity: PetAssistantSpaceIdentity;
  client?: Pick<AssistantClient, 'snapshot' | 'openWorkspace' | 'openResult' | 'revealResult'>;
  onClose: () => Promise<void> | void;
  onIdentityChange?: (identity: PetAssistantSpaceIdentity) => void;
  fileManagerName?: string;
  pollMs?: number;
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(at: number): string {
  return at > 0 ? new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at) : '';
}

/** A file browser only. Disposing this window must never cancel the pet's work. */
export function mountAssistantSpaceApp(root: HTMLElement, options: AssistantSpaceAppOptions) {
  let identity = options.identity;
  let snapshot: AssistantSnapshot | undefined;
  let disposed = false;
  let revision = 0;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  let actionError = '';
  let readError = '';
  let contentKey = '';
  const observedWork = new Set<string>();
  const disclosures = new Set<string>();
  const client = options.client;
  const manager = options.fileManagerName ?? '文件管理器';
  root.innerHTML = `<main class="pet-assistant-space" data-assistant-space-app>
    <header class="pet-assistant-space__header" data-tauri-drag-region>
      <h1 data-space-name></h1>
      <div class="pet-assistant-space__menu-anchor" data-tauri-drag-region="false">
        <button class="pet-ui-icon-button" data-space-menu-toggle type="button" aria-label="空间选项" aria-haspopup="menu" aria-expanded="false" aria-controls="space-options"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><g fill="currentColor"><circle cx="4" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="16" cy="10" r="1.4"/></g></svg></button>
        <div class="pet-ui-menu pet-assistant-space__menu" id="space-options" data-space-menu role="menu" aria-label="空间选项" hidden>
          <button class="pet-ui-menu__item" role="menuitem" data-space-refresh type="button">刷新文件</button>
          <button class="pet-ui-menu__item" role="menuitem" data-space-location-toggle type="button">空间位置</button>
        </div>
      </div>
      <button class="pet-ui-icon-button" data-space-close type="button" aria-label="关闭空间" data-tauri-drag-region="false"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="m5 5 10 10M5 15 15 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
    </header>
    <div class="pet-assistant-space__location" data-space-location hidden><div><span>空间位置</span><button class="pet-ui-button pet-ui-button--ghost" data-space-location-close type="button">收起</button></div><p data-space-path></p></div>
    <div class="pet-assistant-space__error" data-space-error role="status" hidden><span></span><button class="pet-ui-button pet-ui-button--ghost" data-space-retry type="button">重试</button></div>
    <section class="pet-assistant-space__body" data-space-scroll tabindex="-1" aria-label="空间文件与最近工作"><div data-space-content></div></section>
    <footer class="pet-assistant-space__footer"><span data-space-count></span><button class="pet-ui-button pet-ui-button--ghost" data-space-open-workspace type="button">在${escapeHtml(manager)}中打开 <span aria-hidden="true">↗</span></button></footer>
  </main>`;
  const name = root.querySelector<HTMLElement>('[data-space-name]')!;
  const content = root.querySelector<HTMLElement>('[data-space-content]')!;
  const scroll = root.querySelector<HTMLElement>('[data-space-scroll]')!;
  const error = root.querySelector<HTMLElement>('[data-space-error]')!;
  const menu = root.querySelector<HTMLElement>('[data-space-menu]')!;
  const menuToggle = root.querySelector<HTMLButtonElement>('[data-space-menu-toggle]')!;
  const location = root.querySelector<HTMLElement>('[data-space-location]')!;

  function resultButtons(path: string): string {
    return `<div class="pet-assistant-space__file-actions"><button class="pet-ui-button pet-ui-button--ghost" data-space-open="${escapeHtml(path)}" type="button">打开</button><button class="pet-ui-button pet-ui-button--ghost" data-space-reveal="${escapeHtml(path)}" type="button">定位</button></div>`;
  }

  function details(id: string, title: string, body: string): string {
    if (!body) return `<p class="pet-assistant-space__work-row" data-space-task="${escapeHtml(id)}">${escapeHtml(title)}</p>`;
    return `<details class="pet-ui-disclosure" data-space-disclosure="${escapeHtml(id)}"${disclosures.has(id) ? ' open' : ''}><summary class="pet-ui-disclosure__summary">${escapeHtml(title)}</summary><div class="pet-ui-disclosure__body">${body}</div></details>`;
  }

  function operationHtml(operation: AssistantOperation, taskStatus: AssistantTask['status']): string {
    const view = presentAssistantOperation(operation, taskStatus);
    const result = assistantOperationResultPath(operation);
    return `<li data-space-operation="${escapeHtml(operation.id)}" data-operation-state="${view.state}"><div>${escapeHtml(view.label)} · ${view.statusLabel}${view.target ? ` · ${escapeHtml(view.target)}` : ''}</div>${view.notice ? `<p>${escapeHtml(view.notice)}</p>` : ''}${view.details.map(detail => `<p>${escapeHtml(detail)}</p>`).join('')}${view.command ? `<pre class="pet-chat-assistant__command" tabindex="0" data-space-command="${escapeHtml(operation.id)}" aria-label="命令内容"><code>${escapeHtml(view.command)}</code></pre>` : ''}${view.exitCode != null ? `<p>退出码：${view.exitCode}</p>` : ''}${view.outputPath ? `<p>命令输出：${escapeHtml(view.outputPath)}</p>` : ''}${view.backupPath ? `<p>原件备份：${escapeHtml(view.backupPath)}</p>` : ''}${result ? resultButtons(result) : ''}</li>`;
  }

  function renderContent(): string {
    if (!client) return '<p class="pet-assistant-space__empty">请在桌面应用中查看空间文件。</p>';
    if (!snapshot) return `<p class="pet-assistant-space__empty">${readError ? '暂时无法读取空间。' : '正在读取空间…'}</p>`;
    const files = [...snapshot.files].sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name));
    const tasks = snapshot.tasks.filter(task => observedWork.has(task.id));
    const work = tasks.length ? details('work', `最近工作 · ${tasks.length}`, tasks.map(task => details(task.id, `${TASK_LABELS[task.status]} · ${task.title}`, task.operations.length
      ? `<ul class="pet-assistant-space__records">${task.operations.map(operation => operationHtml(operation, task.status)).join('')}</ul>`
      : '')).join('')) : '';
    return `${files.length ? `<h2>最近文件</h2><ul class="pet-assistant-space__files">${files.map(file => {
      const relative = file.path.replace(/\\/g, '/').slice(snapshot!.workspacePath.replace(/\\/g, '/').replace(/\/$/, '').length + 1);
      const folder = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) : '';
      return `<li>${FILE_ICON}<div class="pet-assistant-space__file-description"><span class="pet-assistant-space__filename">${escapeHtml(file.name)}</span><span class="pet-assistant-space__file-meta">${escapeHtml([formatTime(file.modifiedAt), formatBytes(file.bytes), folder].filter(Boolean).join(' · '))}</span></div>${resultButtons(file.path)}</li>`;
    }).join('')}</ul>` : '<div class="pet-assistant-space__empty"><p>这里还没有文件</p><span>交给桌宠的资料和完成的成果，会收在这里。</span></div>'}${work}`;
  }

  function render(): void {
    if (disposed) return;
    name.textContent = `${identity.companionName}的空间`;
    const message = actionError || readError;
    error.hidden = !message;
    error.querySelector('span')!.textContent = message;
    root.querySelector<HTMLElement>('[data-space-path]')!.textContent = snapshot?.workspacePath ?? '正在读取空间位置…';
    root.querySelector<HTMLElement>('[data-space-count]')!.textContent = snapshot ? `${snapshot.files.length >= 100 ? '最近 ' : ''}${snapshot.files.length} 个文件` : '';
    const key = JSON.stringify([snapshot?.files, snapshot?.tasks, [...observedWork], !snapshot && readError]);
    if (key !== contentKey) {
      contentKey = key;
      const top = scroll.scrollTop;
      const focused = root.ownerDocument.activeElement as HTMLElement | null;
      const focusKey = focused?.getAttribute('data-space-open') ?? focused?.getAttribute('data-space-reveal');
      const action = focused?.hasAttribute('data-space-open') ? 'data-space-open' : 'data-space-reveal';
      const disclosureId = focused?.tagName === 'SUMMARY' ? focused.parentElement?.dataset.spaceDisclosure : undefined;
      const commandId = focused?.dataset.spaceCommand;
      content.innerHTML = renderContent();
      scroll.scrollTop = top;
      if (focusKey) [...content.querySelectorAll<HTMLButtonElement>(`[${action}]`)].find(button => button.getAttribute(action) === focusKey)?.focus({ preventScroll: true });
      if (disclosureId || commandId) {
        const target = commandId
          ? [...content.querySelectorAll<HTMLElement>('[data-space-command]')].find(el => el.dataset.spaceCommand === commandId)
          : [...content.querySelectorAll<HTMLDetailsElement>('[data-space-disclosure]')].find(el => el.dataset.spaceDisclosure === disclosureId)?.querySelector('summary');
        (target ?? content.querySelector<HTMLElement>('[data-space-disclosure="work"] > summary') ?? scroll).focus({ preventScroll: true });
      }
    }
    root.querySelectorAll<HTMLButtonElement>('[data-space-open-workspace], [data-space-open], [data-space-reveal]').forEach(button => { button.disabled = pending || !client || !snapshot; });
  }

  async function refresh(): Promise<void> {
    clearTimeout(timer);
    if (!client || disposed) { render(); return; }
    const epoch = generation;
    const request = ++revision;
    try {
      const next = await client.snapshot(identity.suiteId);
      if (disposed || epoch !== generation || request !== revision || next.suiteId !== identity.suiteId) return;
      snapshot = next;
      for (const id of observedWork) if (!next.tasks.some(task => task.id === id)) observedWork.delete(id);
      next.tasks.filter(task => task.operations.length > 0 || task.approval || task.hostRequest).forEach(task => observedWork.add(task.id));
      readError = '';
    } catch {
      if (disposed || epoch !== generation || request !== revision) return;
      readError = '暂时无法读取空间，请重试。';
    } finally {
      if (!disposed && epoch === generation && request === revision) {
        render();
        timer = setTimeout(() => { void refresh(); }, options.pollMs ?? 1500);
      }
    }
  }

  async function fileAction(run: (suiteId: string) => Promise<void>, message: string): Promise<void> {
    if (disposed || pending || !client || !snapshot) return;
    const epoch = generation;
    pending = true; actionError = ''; render();
    try { await run(identity.suiteId); }
    catch { if (!disposed && epoch === generation) actionError = message; }
    finally { if (!disposed && epoch === generation) { pending = false; render(); } }
  }

  function closeMenu(restoreFocus = false): void {
    menu.hidden = true; menuToggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) menuToggle.focus();
  }

  function onClick(event: MouseEvent): void {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button || button.disabled) return;
    if (button.matches('[data-space-menu-toggle]')) {
      menu.hidden = !menu.hidden;
      menuToggle.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) menu.querySelector<HTMLButtonElement>('button')!.focus();
    } else if (button.matches('[data-space-close]')) {
      void Promise.resolve().then(options.onClose).catch(() => { actionError = '窗口未能关闭，请重试。'; render(); });
    } else if (button.matches('[data-space-refresh], [data-space-retry]')) {
      closeMenu(); actionError = ''; void refresh();
    } else if (button.matches('[data-space-location-toggle]')) {
      closeMenu(); location.hidden = !location.hidden;
      if (!location.hidden) location.querySelector<HTMLButtonElement>('button')!.focus();
    } else if (button.matches('[data-space-location-close]')) {
      location.hidden = true; menuToggle.focus();
    } else if (button.matches('[data-space-open-workspace]')) {
      void fileAction(id => client!.openWorkspace(id), '文件夹未能打开，请重试。');
    } else if (button.dataset.spaceOpen) {
      void fileAction(id => client!.openResult(id, button.dataset.spaceOpen!), '文件未能打开，可能已移动或删除。');
    } else if (button.dataset.spaceReveal) {
      void fileAction(id => client!.revealResult(id, button.dataset.spaceReveal!), '文件未能定位，可能已移动或删除。');
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!menu.hidden) closeMenu(true);
      else if (!location.hidden) { location.hidden = true; menuToggle.focus(); }
      else void Promise.resolve().then(options.onClose).catch(() => { actionError = '窗口未能关闭，请重试。'; render(); });
    } else if (!menu.hidden && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = [...menu.querySelectorAll<HTMLButtonElement>('button')];
      const current = items.indexOf(root.ownerDocument.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    } else if (event.key === 'Tab') closeMenu();
  }

  function onOutside(event: PointerEvent): void { if (!(event.target as Element).closest('[data-space-menu], [data-space-menu-toggle]')) closeMenu(); }
  function onToggle(event: Event): void {
    const details = event.target as HTMLDetailsElement;
    if (!details.dataset.spaceDisclosure) return;
    if (details.open) disclosures.add(details.dataset.spaceDisclosure); else disclosures.delete(details.dataset.spaceDisclosure);
  }
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  root.addEventListener('toggle', onToggle, true);
  root.ownerDocument.addEventListener('pointerdown', onOutside);
  render();
  void refresh();
  return {
    refresh,
    setIdentity(next: PetAssistantSpaceIdentity) {
      if (disposed || (identity.suiteId === next.suiteId && identity.companionName === next.companionName)) return;
      const changed = identity.suiteId !== next.suiteId;
      identity = next;
      if (changed) {
        generation++; revision++; clearTimeout(timer);
        snapshot = undefined; pending = false; actionError = ''; readError = ''; contentKey = '';
        observedWork.clear(); disclosures.clear(); closeMenu(); location.hidden = true; scroll.scrollTop = 0;
      }
      options.onIdentityChange?.(identity);
      render();
      if (changed) void refresh();
    },
    dispose() {
      disposed = true; revision++; clearTimeout(timer);
      root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey);
      root.removeEventListener('toggle', onToggle, true); root.ownerDocument.removeEventListener('pointerdown', onOutside);
    },
  };
}
