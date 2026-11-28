import {
  type AssistantClient,
  type AssistantFile,
  type AssistantOperation,
  type AssistantSnapshot,
  type AssistantTask,
  type AssistantWorkspaceBinding,
  assistantOperationResultPath,
} from './assistant-client';
import {
  type AssistantSpaceOwnership,
  type AssistantSpaceSuite,
  type AssistantSpaceViewerClient,
  sharedSpacePetsLabel,
} from './assistant-space-client';
import { presentAssistantOperation } from './assistant-operation-presentation';
import { escapeHtml } from '../chat/chat-html';
import { assistantSpaceWindowTitle, type PetAssistantSpaceIdentity } from '../shell/pet-assistant-space-window';

const FILE_ICON = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M5 2.5h6l4 4v11H5Zm6 0v4h4M7.5 10h5m-5 3h5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
const TASK_LABELS: Record<AssistantTask['status'], string> = { running: '正在处理', 'waiting-approval': '等待授权', 'waiting-host': '等待应用操作', completed: '已完成', failed: '未完成', cancelled: '已停止', interrupted: '已中断' };

/** 低敏原因码 → 用户可读说明；未知码保留为中性说明，不回显路径。 */
const SPACE_REASON_LABELS: Record<string, string> = {
  'canonical-unavailable': '偏好设置暂不可用，无法确认归属',
  'metadata-corrupt': '空间管理记录损坏，原始文件仍保留',
  'metadata-unsupported': '空间管理记录版本不受支持',
  'metadata-mismatch': '空间管理记录与目录不一致',
  'metadata-unreadable': '空间管理记录暂时无法读取',
  'metadata-too-large': '空间管理记录超出读取限制',
  'metadata-not-a-file': '空间管理记录不是文件',
  'owner-unverified': '没有可验证的原桌宠信息',
  'space-unreadable': '空间目录暂时无法读取',
  'unsafe-space': '空间目录不安全或来自链接',
  'workspace-unavailable': '空间文件目录不可用',
};

interface AssistantSpaceView {
  workspacePath: string;
  binding?: AssistantWorkspaceBinding;
  /** 共享工作区当前绑定的桌宠；专属工作区为空。 */
  suites?: AssistantSpaceSuite[];
  files: AssistantFile[];
  filesTruncated: boolean;
  tasks: AssistantTask[];
  taskState: 'suite' | 'ready' | 'missing' | 'unreadable';
  ownership?: AssistantSpaceOwnership;
  reason?: string | null;
}

export interface AssistantSpaceAppOptions {
  identity: PetAssistantSpaceIdentity;
  client?: Pick<AssistantClient, 'snapshot' | 'openWorkspace' | 'openResult' | 'revealResult' | 'setWorkspaceBinding'>;
  /** 空间标识入口的只读查询；与 chat 的 suite 快照互不替代。 */
  spaceClient?: AssistantSpaceViewerClient;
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

export function assistantSpaceOwnershipLabel(
  ownership: AssistantSpaceOwnership | undefined,
  reason?: string | null,
): string {
  if (ownership === 'preserved') return '桌宠已删除，资料保留';
  if (ownership === 'unconfirmed') {
    return reason ? `归属待确认 · ${SPACE_REASON_LABELS[reason] ?? '暂时无法确认归属'}` : '归属待确认';
  }
  return '';
}

/** 共享工作区的说明：它是所有未绑定专属工作区的桌宠共用的一处位置。 */
export function sharedSpaceOwnershipLabel(
  pets: readonly AssistantSpaceSuite[] | undefined,
  reason?: string | null,
): string {
  if (reason) return `所有桌宠共用 · ${SPACE_REASON_LABELS[reason] ?? '暂时无法确认归属'}`;
  return sharedSpacePetsLabel(pets ?? []);
}

function viewFromSnapshot(snapshot: AssistantSnapshot): AssistantSpaceView {
  return {
    workspacePath: snapshot.workspacePath,
    binding: snapshot.workspaceBinding,
    suites: [],
    files: snapshot.files,
    filesTruncated: false,
    tasks: snapshot.tasks,
    taskState: 'suite',
  };
}

/** A file browser only. Disposing this window must never cancel the pet's work. */
export function mountAssistantSpaceApp(root: HTMLElement, options: AssistantSpaceAppOptions) {
  let identity = options.identity;
  let view: AssistantSpaceView | undefined;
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
  const spaceClient = options.spaceClient;
  /** 浏览器预览没有原生只读投影，明确说明而不是停留在加载态。 */
  const DESKTOP_ONLY_MESSAGE = '请在桌面应用中查看这个空间的文件。';
  const desktopOnly = !options.client && !spaceClient;
  const manager = options.fileManagerName ?? '文件管理器';
  root.innerHTML = `<main class="pet-assistant-space" data-assistant-space-app>
    <header class="pet-assistant-space__header" data-tauri-drag-region>
      <h1 data-space-name></h1>
      <div class="pet-assistant-space__menu-anchor" data-tauri-drag-region="false">
        <button class="pet-ui-icon-button" data-space-menu-toggle type="button" aria-label="空间选项" aria-haspopup="menu" aria-expanded="false" aria-controls="space-options"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><g fill="currentColor"><circle cx="4" cy="10" r="1.4"/><circle cx="10" cy="10" r="1.4"/><circle cx="16" cy="10" r="1.4"/></g></svg></button>
        <div class="pet-ui-menu pet-assistant-space__menu" id="space-options" data-space-menu role="menu" aria-label="空间选项" hidden>
          <button class="pet-ui-menu__item" role="menuitem" data-space-refresh type="button">刷新文件</button>
          <button class="pet-ui-menu__item" role="menuitem" data-space-binding-toggle type="button" hidden></button>
          <button class="pet-ui-menu__item" role="menuitem" data-space-location-toggle type="button">空间位置</button>
        </div>
      </div>
      <button class="pet-ui-icon-button" data-space-close type="button" aria-label="关闭空间" data-tauri-drag-region="false"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="m5 5 10 10M5 15 15 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
    </header>
    <p class="pet-assistant-space__ownership" data-space-ownership hidden></p>
    <div class="pet-assistant-space__location" data-space-location hidden><div><span>空间位置</span><button class="pet-ui-button pet-ui-button--ghost" data-space-location-close type="button">收起</button></div><p data-space-path></p></div>
    <div class="pet-assistant-space__error" data-space-error role="status" hidden><span></span><button class="pet-ui-button pet-ui-button--ghost" data-space-retry type="button">重试</button></div>
    <section class="pet-assistant-space__body" data-space-scroll tabindex="-1" aria-label="空间文件与最近工作"><div data-space-content></div></section>
    <footer class="pet-assistant-space__footer"><span data-space-count></span><button class="pet-ui-button pet-ui-button--ghost" data-space-open-workspace type="button">在${escapeHtml(manager)}中打开 <span aria-hidden="true">↗</span></button></footer>
  </main>`;
  const name = root.querySelector<HTMLElement>('[data-space-name]')!;
  const ownership = root.querySelector<HTMLElement>('[data-space-ownership]')!;
  const content = root.querySelector<HTMLElement>('[data-space-content]')!;
  const scroll = root.querySelector<HTMLElement>('[data-space-scroll]')!;
  const error = root.querySelector<HTMLElement>('[data-space-error]')!;
  const menu = root.querySelector<HTMLElement>('[data-space-menu]')!;
  const menuToggle = root.querySelector<HTMLButtonElement>('[data-space-menu-toggle]')!;
  const location = root.querySelector<HTMLElement>('[data-space-location]')!;

  function title(): string {
    return assistantSpaceWindowTitle({
      ...identity,
      binding: view?.binding ?? identity.binding,
      ownership: view?.ownership ?? identity.ownership,
    });
  }

  /** 只有从聊天打开（带 suite 身份）且宿主支持切换时才提供；切换只影响后续新任务。 */
  function canSwitchBinding(): boolean {
    return Boolean(identity.suiteId && client?.setWorkspaceBinding && view?.binding);
  }

  function resultButtons(path: string): string {
    return `<div class="pet-assistant-space__file-actions"><button class="pet-ui-button pet-ui-button--ghost" data-space-open="${escapeHtml(path)}" type="button">打开</button><button class="pet-ui-button pet-ui-button--ghost" data-space-reveal="${escapeHtml(path)}" type="button">定位</button></div>`;
  }

  function details(id: string, titleText: string, body: string): string {
    if (!body) return `<p class="pet-assistant-space__work-row" data-space-task="${escapeHtml(id)}">${escapeHtml(titleText)}</p>`;
    return `<details class="pet-ui-disclosure" data-space-disclosure="${escapeHtml(id)}"${disclosures.has(id) ? ' open' : ''}><summary class="pet-ui-disclosure__summary">${escapeHtml(titleText)}</summary><div class="pet-ui-disclosure__body">${body}</div></details>`;
  }

  function operationHtml(operation: AssistantOperation, taskStatus: AssistantTask['status']): string {
    const presented = presentAssistantOperation(operation, taskStatus);
    const result = assistantOperationResultPath(operation);
    return `<li data-space-operation="${escapeHtml(operation.id)}" data-operation-state="${presented.state}"><div>${escapeHtml(presented.label)} · ${presented.statusLabel}${presented.target ? ` · ${escapeHtml(presented.target)}` : ''}</div>${presented.notice ? `<p>${escapeHtml(presented.notice)}</p>` : ''}${presented.details.map(detail => `<p>${escapeHtml(detail)}</p>`).join('')}${presented.command ? `<pre class="pet-chat-assistant__command" tabindex="0" data-space-command="${escapeHtml(operation.id)}" aria-label="命令内容"><code>${escapeHtml(presented.command)}</code></pre>` : ''}${presented.exitCode != null ? `<p>退出码：${presented.exitCode}</p>` : ''}${presented.outputPath ? `<p>命令输出：${escapeHtml(presented.outputPath)}</p>` : ''}${presented.backupPath ? `<p>原件备份：${escapeHtml(presented.backupPath)}</p>` : ''}${result ? resultButtons(result) : ''}</li>`;
  }

  function renderContent(): string {
    if (!view) {
      const pendingLabel = desktopOnly ? DESKTOP_ONLY_MESSAGE : readError ? '暂时无法读取空间。' : '正在读取空间…';
      return `<p class="pet-assistant-space__empty">${pendingLabel}</p>`;
    }
    const files = [...view.files].sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name));
    const tasks = view.tasks.filter(task => observedWork.has(task.id));
    const work = tasks.length ? details('work', `最近工作 · ${tasks.length}`, tasks.map(task => details(task.id, `${TASK_LABELS[task.status]} · ${task.title}`, task.operations.length
      ? `<ul class="pet-assistant-space__records">${task.operations.map(operation => operationHtml(operation, task.status)).join('')}</ul>`
      : '')).join('')) : '';
    const taskWarning = view.taskState === 'unreadable'
      ? '<p class="pet-assistant-space__note" data-space-task-state>任务记录暂时无法读取，文件仍可查看和取回。</p>'
      : '';
    const fileList = files.length ? `<h2>最近文件</h2><ul class="pet-assistant-space__files">${files.map(file => {
      const relative = file.path.replace(/\\/g, '/').slice(view!.workspacePath.replace(/\\/g, '/').replace(/\/$/, '').length + 1);
      const folder = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) : '';
      return `<li>${FILE_ICON}<div class="pet-assistant-space__file-description"><span class="pet-assistant-space__filename">${escapeHtml(file.name)}</span><span class="pet-assistant-space__file-meta">${escapeHtml([formatTime(file.modifiedAt), formatBytes(file.bytes), folder].filter(Boolean).join(' · '))}</span></div>${resultButtons(file.path)}</li>`;
    }).join('')}</ul>` : `<div class="pet-assistant-space__empty"><p>这里还没有文件</p><span>${view!.binding === 'shared' ? '交给桌宠的资料和完成的成果，会收在这个所有桌宠共用的位置。' : '交给这只桌宠的资料和完成的成果，会收在它的专属工作区。'}</span></div>`;
    return `${taskWarning}${fileList}${work}`;
  }

  function render(): void {
    if (disposed) return;
    name.textContent = title();
    const shownOwnership = view?.ownership ?? identity.ownership;
    const ownershipLabel = view?.binding === 'shared' && shownOwnership !== 'unconfirmed'
      ? sharedSpaceOwnershipLabel(view.suites, view.reason ?? null)
      : assistantSpaceOwnershipLabel(shownOwnership, view?.reason ?? null);
    ownership.textContent = ownershipLabel;
    ownership.hidden = !ownershipLabel;
    const bindingToggle = menu.querySelector<HTMLButtonElement>('[data-space-binding-toggle]')!;
    bindingToggle.hidden = !canSwitchBinding();
    bindingToggle.disabled = pending;
    bindingToggle.textContent = view?.binding === 'dedicated' ? '改用共享工作区' : '改用专属工作区';
    const message = actionError || readError;
    error.hidden = !message || desktopOnly;
    error.querySelector('span')!.textContent = message;
    root.querySelector<HTMLElement>('[data-space-path]')!.textContent = view?.workspacePath ?? '正在读取空间位置…';
    const fileCount = view ? `${view.filesTruncated ? '最近 ' : ''}${view.files.length} 个文件` : '';
    root.querySelector<HTMLElement>('[data-space-count]')!.textContent = fileCount;
    const key = JSON.stringify([view?.files, view?.tasks, [...observedWork], view?.taskState, !view && readError]);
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
    root.querySelectorAll<HTMLButtonElement>('[data-space-open-workspace], [data-space-open], [data-space-reveal]').forEach(button => { button.disabled = pending || !view; });
  }

  async function readSnapshot(): Promise<AssistantSpaceView> {
    if (identity.spaceId) {
      if (!spaceClient) throw new Error('space-client-unavailable');
      const next = await spaceClient.spaceSnapshot(identity.spaceId);
      if (next.spaceId !== identity.spaceId) throw new Error('space-changed');
      return {
        workspacePath: next.workspacePath,
        binding: next.binding,
        suites: next.suites,
        files: next.files,
        filesTruncated: next.filesTruncated,
        tasks: next.tasks,
        taskState: next.taskState,
        ownership: next.ownership,
        reason: next.reason,
      };
    }
    if (!client || !identity.suiteId) throw new Error('space-client-unavailable');
    const next = await client.snapshot(identity.suiteId);
    if (next.suiteId !== identity.suiteId) throw new Error('space-changed');
    return viewFromSnapshot(next);
  }

  async function refresh(): Promise<void> {
    clearTimeout(timer);
    if (disposed || desktopOnly) { render(); return; }
    const epoch = generation;
    const request = ++revision;
    try {
      const next = await readSnapshot();
      if (disposed || epoch !== generation || request !== revision) return;
      view = next;
      // 打开窗口时未必知道绑定：以读到的快照为准同步窗口标题。
      syncBindingIdentity(next.binding);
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

  function runOpenWorkspace(): Promise<void> {
    if (identity.spaceId) return spaceClient!.openSpaceFolder(identity.spaceId);
    return client!.openWorkspace(identity.suiteId!);
  }

  function runOpenResult(path: string): Promise<void> {
    if (identity.spaceId) return spaceClient!.openSpaceResult(identity.spaceId, path);
    return client!.openResult(identity.suiteId!, path);
  }

  function runRevealResult(path: string): Promise<void> {
    if (identity.spaceId) return spaceClient!.revealSpaceResult(identity.spaceId, path);
    return client!.revealResult(identity.suiteId!, path);
  }

  /** 切换共享 / 专属工作区。不搬运文件；活动任务进行中时原生拒绝，提示稍后再试。 */
  async function switchBinding(): Promise<void> {
    if (disposed || pending || !identity.suiteId || !canSwitchBinding()) return;
    const next: AssistantWorkspaceBinding = view!.binding === 'shared' ? 'dedicated' : 'shared';
    const epoch = generation;
    pending = true; actionError = ''; render();
    try {
      const snapshot = await client!.setWorkspaceBinding!(identity.suiteId, next);
      if (disposed || epoch !== generation) return;
      view = viewFromSnapshot(snapshot);
      syncBindingIdentity(snapshot.workspaceBinding);
      readError = '';
    } catch (error) {
      if (!disposed && epoch === generation) {
        const code = typeof error === 'string' ? error : (error as { code?: string } | null)?.code;
        actionError = code === 'task-active'
          ? '桌宠正在处理任务，完成后再切换工作区。'
          : '工作区未能切换，请重试。';
      }
    } finally {
      if (!disposed && epoch === generation) { pending = false; render(); }
    }
  }

  function syncBindingIdentity(binding: AssistantWorkspaceBinding | undefined): void {
    if (!binding || binding === identity.binding) return;
    identity = { ...identity, binding };
    options.onIdentityChange?.(identity);
  }

  async function fileAction(run: () => Promise<void>, message: string): Promise<void> {
    if (disposed || pending || !view) return;
    const epoch = generation;
    pending = true; actionError = ''; render();
    try { await run(); }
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
      closeMenu(); actionError = ''; readError = ''; void refresh();
    } else if (button.matches('[data-space-binding-toggle]')) {
      closeMenu(true); void switchBinding();
    } else if (button.matches('[data-space-location-toggle]')) {
      closeMenu(); location.hidden = !location.hidden;
      if (!location.hidden) location.querySelector<HTMLButtonElement>('button')!.focus();
    } else if (button.matches('[data-space-location-close]')) {
      location.hidden = true; menuToggle.focus();
    } else if (button.matches('[data-space-open-workspace]')) {
      void fileAction(() => runOpenWorkspace(), '文件夹未能打开，请重试。');
    } else if (button.dataset.spaceOpen) {
      void fileAction(() => runOpenResult(button.dataset.spaceOpen!), '文件未能打开，可能已移动或删除。');
    } else if (button.dataset.spaceReveal) {
      void fileAction(() => runRevealResult(button.dataset.spaceReveal!), '文件未能定位，可能已移动或删除。');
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
    const element = event.target as HTMLDetailsElement;
    if (!element.dataset.spaceDisclosure) return;
    if (element.open) disclosures.add(element.dataset.spaceDisclosure); else disclosures.delete(element.dataset.spaceDisclosure);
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
      const changed = identity.suiteId !== next.suiteId
        || identity.spaceId !== next.spaceId
        || identity.ownership !== next.ownership;
      if (disposed || (!changed && identity.companionName === next.companionName)) return;
      identity = next;
      if (changed) {
        generation++; revision++; clearTimeout(timer);
        view = undefined; pending = false; actionError = ''; readError = ''; contentKey = '';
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
