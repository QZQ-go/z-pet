import { type AssistantApproval, type AssistantCapability, type AssistantClient, type AssistantHostRequest, type AssistantOperation, type AssistantRoute, type AssistantSnapshot, type AssistantTask, type AssistantTaskStatus, ASSISTANT_TOOL_LABELS, assistantOperationResultPath, isAssistantCommandOperation, isAssistantOperationFailure, isAssistantTaskActive } from '../assistant/assistant-client';
import { presentAssistantOperation } from '../assistant/assistant-operation-presentation';
import type { AssistantAppToolExecutor } from '../assistant/assistant-app-tools';
import { escapeHtml } from './chat-html';
import type { PetChatMessage } from './pet-chat-session-state';

const STATUS_LABELS: Record<AssistantTaskStatus, string> = {
  running: '正在处理', 'waiting-approval': '等待授权', 'waiting-host': '等待应用操作', completed: '已完成',
  failed: '未完成', cancelled: '已停止', interrupted: '已中断',
};
const TOOL_LABELS = ASSISTANT_TOOL_LABELS;
const CAPABILITY_MESSAGES: Record<string, string> = {
  'pi-disabled': '文件助理已停用；普通聊天仍可用。',
  'unsupported-capability': '当前系统暂不支持文件助理；普通聊天仍可用。',
  'unsupported-platform': '当前系统暂不支持文件助理；普通聊天仍可用。',
  'unsupported-route': '当前连接不支持文件助理，请切换支持工具的 Chat Completions 连接；普通聊天仍可用。',
  'pi-node-missing': '文件助理组件缺失，请更新或重新安装应用；普通聊天仍可用。',
  'pi-node-version': '文件助理的自定义运行环境不兼容，请移除自定义配置后重试；普通聊天仍可用。',
  'pi-node-invalid': '文件助理的自定义运行环境无法启动，请移除自定义配置后重试；普通聊天仍可用。',
  'pi-config-invalid': '文件助理的本机配置无法读取；普通聊天仍可用。',
  'pi-runtime-invalid': '文件助理组件缺失或损坏，请重新安装应用；普通聊天仍可用。',
  'route-missing': '配置聊天模型后可检查文件助理。',
  'check-failed': '暂时无法检查文件助理；普通聊天仍可用。',
};

function pathName(path: string): string {
  return path.split(/[\\/]/u).filter(Boolean).pop() ?? path;
}

const FILE_KIND_LABELS = {
  image: '图片', video: '视频', audio: '音频', text: '文本', document: '文档',
  spreadsheet: '表格', presentation: '演示', archive: '压缩包', code: '代码', file: '文件',
} as const;
type FileKind = keyof typeof FILE_KIND_LABELS;
const FILE_KIND_EXTENSIONS: Record<FileKind, readonly string[]> = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'heic', 'heif', 'ico'],
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'flv'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wma'],
  text: ['txt', 'md', 'markdown', 'rtf', 'log'],
  document: ['pdf', 'doc', 'docx', 'pages', 'odt'],
  spreadsheet: ['xls', 'xlsx', 'csv', 'tsv', 'numbers', 'ods'],
  presentation: ['ppt', 'pptx', 'key', 'odp'],
  archive: ['zip', 'zpet', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar'],
  code: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts', 'json', 'jsonc', 'css', 'scss', 'less', 'html', 'htm', 'vue', 'svelte', 'py', 'rs', 'swift', 'go', 'java', 'kt', 'c', 'cc', 'cpp', 'h', 'hpp', 'sh', 'yml', 'yaml', 'toml', 'xml', 'sql', 'lua', 'rb', 'php'],
  file: [],
};

function fileKindOf(path: string): FileKind {
  const name = pathName(path);
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  for (const [kind, extensions] of Object.entries(FILE_KIND_EXTENSIONS) as [FileKind, readonly string[]][]) {
    if (extensions.includes(extension)) return kind;
  }
  return 'file';
}

const FILE_KIND_ICONS: Record<FileKind, string> = {
  image: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><rect x="3.4" y="4.4" width="13.2" height="11.2" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="7.4" cy="8.3" r="1.15" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="m5 14.8 3.1-3.1 2.2 2.2 2.6-2.6 2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  video: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><rect x="3.4" y="5" width="13.2" height="10" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8.5 8v4l3.4-2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  audio: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><path d="M8.2 13.6V5.5l5.4-1.3v8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="6.3" cy="13.8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="11.7" cy="12.4" r="1.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  text: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><path d="M5.4 2.8h9.2v14.4H5.4Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M7.6 7h4.8m-4.8 3h4.8m-4.8 3h3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  document: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><path d="M5.4 2.8h5.6l3.6 3.6v10.8H5.4Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M10.8 2.8v3.8h3.8M7.8 10.6h4.4m-4.4 2.8h4.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  spreadsheet: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><rect x="3.4" y="4.4" width="13.2" height="11.2" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M3.4 8.2h13.2M3.4 12h13.2M8 8.2v7.4M12 8.2v7.4" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>',
  presentation: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><rect x="3" y="3.8" width="14" height="9.4" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M10 13.2v2m-2.8 1.4 2.8-1.4 2.8 1.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  archive: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><path d="M4 7.4h12v8a1.2 1.2 0 0 1-1.2 1.2H5.2A1.2 1.2 0 0 1 4 15.4Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="m4 7.4 1.2-3h9.6l1.2 3M8 10.2h4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  code: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><path d="m7.2 6.8-3.2 3.2 3.2 3.2m5.6-6.4 3.2 3.2-3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  file: '<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" focusable="false"><path d="M5.4 2.8h5.6l3.6 3.6v10.8H5.4Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M10.8 2.8v3.8h3.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
};

export interface PetChatAssistantControllerOptions {
  client?: AssistantClient;
  suiteId?: string;
  companionName: string;
  onOpenSpace: (identity: { suiteId: string; companionName: string }) => Promise<void>;
  onStopReply: () => void;
  onResourceSelected: (path: string) => void;
  onStatusChange?: (status: AssistantTaskStatus | undefined) => void;
  pollMs?: number;
  appTools?: AssistantAppToolExecutor;
  onWorkspacePath?: (path: string) => void;
  credentialLabelForRef?: (credentialRef: string) => string | undefined;
}

/** Owns only assistant slots so polling never replaces the composer or message list. */
export function createPetChatAssistantController(options: PetChatAssistantControllerOptions) {
  const client = options.client;
  let suiteId = options.suiteId;
  let companionName = options.companionName;
  let snapshot: AssistantSnapshot | undefined;
  let root: HTMLElement | undefined;
  let disposed = false;
  let generation = 0;
  let readRevision = 0;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let openingSpace = false;
  let spaceOpenFailed = false;
  let returnFocusToSpace = false;
  let focusWindow: Window | undefined;
  let pendingAction = false;
  let error = '';
  let actionError = false;
  let loading = Boolean(client && suiteId);
  let route: AssistantRoute | undefined;
  let routeKey = '';
  let capabilityRevision = 0;
  let capabilityChecking = false;
  let capabilityRechecking = false;
  let capability: AssistantCapability | undefined;
  let conversationId: string | undefined;
  let visibleTaskId: string | undefined;
  let observedHostRequestId: string | undefined;
  let messages: readonly PetChatMessage[] | undefined;
  const requestTurns = new Map<string, { conversationId: string; messageId: string }>();
  const pendingAttempts = new Map<string, string | null>();
  let observedWorkTaskIds = new Set<string>();
  let lastToolbarHtml = '';
  let lastActivityKey = '';
  const boundControls = new WeakMap<Element, Set<string>>();
  let permissionDismiss: AbortController | undefined;
  let permissionDismissDocument: Document | undefined;
  let openFileMenuKey: string | undefined;
  let openFileMenuUp = false;
  let fileMenuDismiss: AbortController | undefined;
  let fileMenuDismissDocument: Document | undefined;
  const disclosures = new Map<string, boolean>();
  const appTools = options.appTools;

  function activeTask(): AssistantTask | undefined {
    return snapshot?.tasks.find(isAssistantTaskActive);
  }

  function visibleStatus(): AssistantTaskStatus | undefined {
    const task = activeTask();
    if (!task || !observedWorkTaskIds.has(task.id)) return undefined;
    const turn = task?.conversationId ? task : task && requestTurns.get(task.id);
    return (!messages && !turn) || turn?.conversationId === conversationId ? task.status : undefined;
  }

  function currentTask(): AssistantTask | undefined {
    const task = activeTask() ?? snapshot?.tasks.find((task) => task.id === visibleTaskId);
    if (!task || !observedWorkTaskIds.has(task.id)) return undefined;
    // The standalone fallback is only for old running tasks without a known turn.
    if (messages) return undefined;
    return task;
  }

  function taskForMessage(messageId: string): AssistantTask | undefined {
    const index = messages?.findIndex((message) => message.id === messageId) ?? -1;
    const message = index >= 0 ? messages?.[index] : undefined;
    const reply = index >= 0 ? messages?.[index + 1] : undefined;
    const pending = pendingAttempts.get(`${conversationId}/${messageId}`);
    // The streaming placeholder can be persisted before the native request ID is assigned.
    const usePendingAttempt = pending !== undefined && (reply?.role !== 'pet' || reply.metadata?.status === 'streaming');
    const requestId = usePendingAttempt ? pending : reply?.role === 'pet' ? reply.metadata?.workRequestId : undefined;
    if (requestId !== undefined) {
      return requestId ? snapshot?.tasks.find((task) => task.id === requestId && observedWorkTaskIds.has(task.id)) : undefined;
    }
    const origin = message?.origin;
    // A fork ending at a user message has not copied or executed its answer.
    if (origin && (!reply || reply.role !== 'pet')) return undefined;
    const candidates = snapshot?.tasks.filter((task) => {
      const turn = task.conversationId ? task : requestTurns.get(task.id);
      return ((turn?.conversationId === conversationId && turn?.messageId === messageId)
        || (origin && turn?.conversationId === origin.sessionId && turn?.messageId === origin.messageId))
        && observedWorkTaskIds.has(task.id)
        // Regenerations share a user message: keep an older selected reply with its attempt.
        && (!reply || reply.role !== 'pet' || task.startedAt <= reply.createdAt);
    });
    return candidates?.sort((a, b) => b.startedAt - a.startedAt)[0];
  }

  function disclosureAttributes(id: string, defaultOpen = false): string {
    const open = disclosures.get(id) ?? defaultOpen;
    return `data-assistant-disclosure="${escapeHtml(id)}" data-assistant-rendered-open="${open}"${open ? ' open' : ''}`;
  }

  function toolbarHtml(): string {
    const unavailable = !client || !suiteId;
    return `<div class="pet-chat-assistant__toolbar" data-chat-assistant-toolbar data-tauri-drag-region="false">
      <button class="pet-ui-button pet-ui-button--ghost pet-chat-assistant__space-button" data-assistant-space data-tauri-drag-region="false" type="button" aria-label="打开${escapeHtml(companionName)}的空间"${unavailable ? ' disabled title="文件助理仅在桌面版可用"' : ''}>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M2.5 6V4.8a1.3 1.3 0 0 1 1.3-1.3h4l2 2h6.4a1.3 1.3 0 0 1 1.3 1.3v8.4a1.3 1.3 0 0 1-1.3 1.3H3.8a1.3 1.3 0 0 1-1.3-1.3Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span>空间</span>
      </button>
    </div>`;
  }

  /** 自动初始检查与路由切换检查保持静默；只有当前路由已确认不可用时才说明原因。 */
  function capabilityMessage(): string {
    return !capabilityChecking && capability && !capability.available
      ? CAPABILITY_MESSAGES[capability.reason ?? 'check-failed'] ?? CAPABILITY_MESSAGES['check-failed']
      : '';
  }

  function recheckHtml(): string {
    return `<button class="pet-ui-menu__item pet-chat-assistant__capability-recheck" data-assistant-recheck-capability data-assistant-focus="recheck-capability" type="button" role="menuitem"${capabilityRechecking ? ' aria-disabled="true" aria-busy="true"' : ''}>重新检查</button>`;
  }

  /** 原因用普通文本呈现，不嵌套实时区域，避免在 role="menu" 中造成重复播报。 */
  function capabilityHtml(): string {
    const message = capabilityMessage();
    if (!message) return `<div class="pet-chat-assistant__capability-slot" data-chat-assistant-capability></div>`;
    return `<div class="pet-chat-assistant__capability-slot" data-chat-assistant-capability><p class="pet-chat-assistant__capability-reason" data-assistant-capability>${escapeHtml(message)}</p>${recheckHtml()}</div>`;
  }

  /**
   * 就地更新菜单内的原因与重检项。忙碌态切换不能替换节点：点击事件目标一旦
   * 被替换就会脱离菜单，外层点击处理会把 `+` 菜单误当成外部点击关闭。
   */
  function syncCapabilitySlot(): void {
    const slot = root?.querySelector<HTMLElement>('[data-chat-assistant-capability]');
    if (!slot) return;
    const message = capabilityMessage();
    const reason = slot.querySelector<HTMLElement>('[data-assistant-capability]');
    const recheck = slot.querySelector<HTMLButtonElement>('[data-assistant-recheck-capability]');
    if (!message) {
      if (!reason && !recheck) return;
      const focusWasInside = slot.contains(root!.ownerDocument.activeElement);
      slot.replaceChildren();
      if (focusWasInside) restoreCapabilityFocus();
      return;
    }
    if (!reason || !recheck) {
      slot.innerHTML = `<p class="pet-chat-assistant__capability-reason" data-assistant-capability>${escapeHtml(message)}</p>${recheckHtml()}`;
      return;
    }
    if (reason.textContent !== message) reason.textContent = message;
    if (capabilityRechecking) {
      recheck.setAttribute('aria-disabled', 'true');
      recheck.setAttribute('aria-busy', 'true');
    } else {
      recheck.removeAttribute('aria-disabled');
      recheck.removeAttribute('aria-busy');
    }
  }

  /** 菜单里的原因和重检项被撤下时，焦点按规则迁移，不落到 body 或隐藏节点。 */
  function restoreCapabilityFocus(): void {
    const menu = root?.querySelector<HTMLElement>('[data-chat-attachment-menu]');
    const trigger = root?.querySelector<HTMLButtonElement>('[data-chat-attach]');
    if (!menu || menu.hidden) { trigger?.focus({ preventScroll: true }); return; }
    const file = menu.querySelector<HTMLButtonElement>('[data-assistant-choose="file"]');
    const first = file && !file.disabled
      ? file
      : [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => !item.disabled);
    (first ?? trigger)?.focus({ preventScroll: true });
  }

  function permissionTitle(): string {
    const shellNotice = capability?.shellIsolation === 'current-user' ? '；Windows 命令使用当前用户权限，不提供文件系统沙箱' : '';
    return `需审批：外部文件访问、命令执行和联网搜索按本次任务确认；完全开放：文件、命令与搜索工具免应用审批${shellNotice}`;
  }

  function currentPermission(): 'approval' | 'full' {
    return snapshot?.permission === 'full' ? 'full' : 'approval';
  }

  function permissionLabel(permission: 'approval' | 'full'): string {
    return permission === 'full' ? '完全开放' : '需审批';
  }

  function permissionHtml(): string {
    const permission = currentPermission();
    const option = (value: 'approval' | 'full') => `<button class="pet-ui-select-menu__option" type="button" role="option" aria-selected="${value === permission}" data-assistant-permission-option="${value}"><span>${permissionLabel(value)}</span></button>`;
    return `<div class="pet-chat-assistant__permission" data-chat-assistant-permission data-permission="${permission}">
      <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false"><path d="m10 2.5 6 2.3v4.5c0 3.7-2.5 6.5-6 8.2-3.5-1.7-6-4.5-6-8.2V4.8Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M10 6.5v4m0 2.5v.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      <div class="pet-ui-select-menu pet-ui-select-menu--compact pet-ui-select-menu--quiet pet-chat-assistant__permission-menu-host">
        <button class="pet-ui-select-menu__trigger" data-assistant-permission type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="工作权限" title="${permissionTitle()}"${!client || !suiteId || !snapshot || loading || pendingAction ? ' disabled' : ''}><span>${permissionLabel(permission)}</span></button>
        <div class="pet-ui-select-menu__list pet-chat-assistant__permission-menu" role="listbox" aria-label="工作权限" hidden>${option('approval')}${option('full')}</div>
      </div>
    </div>`;
  }

  function disclosure(id: string, title: string, body: string): string {
    return `<details class="pet-ui-disclosure pet-chat-assistant__details" ${disclosureAttributes(id)}><summary class="pet-ui-disclosure__summary" data-assistant-focus="${escapeHtml(id)}">${escapeHtml(title)}</summary><div class="pet-ui-disclosure__body">${body}</div></details>`;
  }

  function approvalHtml(task: AssistantTask, approval: AssistantApproval): string {
    if (approval.operation === 'fetch' || approval.operation === 'import-image') {
      const importing = approval.operation === 'import-image';
      const action = importing ? '导入公开参考图片' : '读取公开网页';
      return `<section class="pet-chat-assistant__approval" data-assistant-approval="${escapeHtml(approval.id)}" aria-label="等待${action}授权">
        <p class="pet-chat-assistant__target">允许${action}</p>
        <p class="pet-chat-assistant__path">${escapeHtml(approval.path)}</p>
        <p class="pet-chat-assistant__notice">${importing ? '图片和来源记录会保存到这只桌宠的创作空间。' : '网页正文与来源会发送给当前模型。'}本次授权只覆盖此请求。</p>
        <div class="pet-chat-assistant__actions"><button class="pet-ui-button pet-ui-button--primary" data-assistant-approve="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="allow-${escapeHtml(approval.id)}" type="button"${pendingAction || !approval.path.trim() ? ' disabled' : ''}>允许此请求</button><button class="pet-ui-button pet-ui-button--ghost" data-assistant-deny="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="deny-${escapeHtml(approval.id)}" type="button"${pendingAction ? ' disabled' : ''}>拒绝</button></div>
      </section>`;
    }
    if (approval.operation === 'search') {
      return `<section class="pet-chat-assistant__approval" data-assistant-approval="${escapeHtml(approval.id)}" aria-label="等待联网搜索授权">
        <p class="pet-chat-assistant__target">允许本次任务联网搜索</p>
        <p class="pet-chat-assistant__path">首次查询：${escapeHtml(approval.query?.trim() ? approval.query : '查询内容不可用')}</p>
        <p class="pet-chat-assistant__notice">搜索由 Exa 提供，无需 API Key。查询词会发送给 Exa，搜索结果会发送给当前模型。授权对本次任务的后续搜索同样有效。</p>
        <div class="pet-chat-assistant__actions"><button class="pet-ui-button pet-ui-button--primary" data-assistant-approve="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="allow-${escapeHtml(approval.id)}" type="button"${pendingAction || !approval.query?.trim() ? ' disabled' : ''}>允许本次任务</button><button class="pet-ui-button pet-ui-button--ghost" data-assistant-deny="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="deny-${escapeHtml(approval.id)}" type="button"${pendingAction ? ' disabled' : ''}>拒绝</button></div>
      </section>`;
    }
    if (approval.operation === 'execute') {
      return `<section class="pet-chat-assistant__approval" data-assistant-approval="${escapeHtml(approval.id)}" aria-label="等待命令执行授权">
        <p class="pet-chat-assistant__target">允许本次任务执行命令</p>
        <p class="pet-chat-assistant__notice">命令以当前系统用户身份运行，可访问工作目录之外的文件与网络，也可修改或删除文件。授权对本次任务的后续命令同样有效。</p>
        ${capability?.shellIsolation === 'current-user' ? '<p class="pet-chat-assistant__notice">Windows 使用 PowerShell，不提供文件系统沙箱；请只批准你信任的任务。</p>' : ''}
        <p class="pet-chat-assistant__path">工作目录：${escapeHtml(approval.path)}</p>
        ${commandHtml(approval.command ?? '命令内容不可用', `approval-command-${approval.id}`)}
        ${approval.remoteContent ? '<p class="pet-chat-assistant__notice">命令输出会发送给当前远端模型，用于完成此任务。</p>' : ''}
        <div class="pet-chat-assistant__actions"><button class="pet-ui-button pet-ui-button--primary" data-assistant-approve="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="allow-${escapeHtml(approval.id)}" type="button"${pendingAction || !approval.command?.trim() ? ' disabled' : ''}>允许本次任务</button><button class="pet-ui-button pet-ui-button--ghost" data-assistant-deny="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="deny-${escapeHtml(approval.id)}" type="button"${pendingAction ? ' disabled' : ''}>拒绝</button></div>
      </section>`;
    }
    const operation = approval.operation === 'read' ? '只读' : approval.operation === 'create' ? '新建文件' : '修改已有文件';
    const scope = approval.scope || approval.path;
    return `<section class="pet-chat-assistant__approval" data-assistant-approval="${escapeHtml(approval.id)}" aria-label="等待文件访问授权">
      <p class="pet-chat-assistant__target">${escapeHtml(operation)}「${escapeHtml(pathName(scope))}」</p>
      <p class="pet-chat-assistant__scope">${approval.directory ? '此目录及子目录' : '此文件'} · ${operation} · 本次任务</p>
      ${disclosure(`approval-${approval.id}`, '查看完整路径', `<p class="pet-chat-assistant__path">授权范围：${escapeHtml(scope)}</p>${approval.path !== scope ? `<p class="pet-chat-assistant__path">当前目标：${escapeHtml(approval.path)}</p>` : ''}`)}
      ${approval.remoteContent ? '<p class="pet-chat-assistant__notice">相关读取内容会发送给当前远端模型，用于完成此任务。</p>' : ''}
      <div class="pet-chat-assistant__actions"><button class="pet-ui-button pet-ui-button--primary" data-assistant-approve="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="allow-${escapeHtml(approval.id)}" type="button"${pendingAction ? ' disabled' : ''}>允许本次任务</button><button class="pet-ui-button pet-ui-button--ghost" data-assistant-deny="${escapeHtml(task.id)}" data-approval-id="${escapeHtml(approval.id)}" data-assistant-focus="deny-${escapeHtml(approval.id)}" type="button"${pendingAction ? ' disabled' : ''}>拒绝</button></div>
    </section>`;
  }

  /** 成果操作是 zcode 式分割按钮：主区直接打开，箭头展开「打开 / 定位」菜单。 */
  function resultButtons(path: string, scope: string): string {
    const name = pathName(path);
    const key = `${scope}:${path}`;
    const menuOpen = openFileMenuKey === key;
    return `<div class="pet-chat-assistant__file-actions" data-assistant-file-actions="${escapeHtml(key)}">
      <div class="pet-chat-assistant__file-split">
        <button class="pet-ui-button pet-ui-button--ghost pet-chat-assistant__file-open" data-assistant-open="${escapeHtml(path)}" data-assistant-focus="open-${escapeHtml(scope)}-${escapeHtml(path)}" type="button" aria-label="打开 ${escapeHtml(name)}">打开</button>
        <button class="pet-ui-button pet-ui-button--ghost pet-chat-assistant__file-more" data-assistant-file-menu="${escapeHtml(key)}" data-assistant-focus="menu-${escapeHtml(scope)}-${escapeHtml(path)}" type="button" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-label="${escapeHtml(name)} 的更多操作"><svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true" focusable="false"><path d="m6 8.2 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <div class="pet-ui-menu pet-chat-assistant__file-menu${menuOpen && openFileMenuUp ? ' pet-chat-assistant__file-menu--up' : ''}" role="menu" aria-label="文件操作"${menuOpen ? '' : ' hidden'}>
        <button class="pet-ui-menu__item" data-assistant-open="${escapeHtml(path)}" data-assistant-focus="menu-open-${escapeHtml(scope)}-${escapeHtml(path)}" type="button" role="menuitem">打开</button>
        <button class="pet-ui-menu__item" data-assistant-reveal="${escapeHtml(path)}" data-assistant-focus="menu-reveal-${escapeHtml(scope)}-${escapeHtml(path)}" type="button" role="menuitem">定位</button>
      </div>
    </div>`;
  }

  function hostRequestHtml(request: AssistantHostRequest): string {
    const id = escapeHtml(request.id);
    if (request.tool === 'suite_package_select') {
      const pathLine = request.payloadPath
        ? `<p class="pet-chat-assistant__path">包路径：${escapeHtml(request.payloadPath)}</p>`
        : '';
      return `<section class="pet-chat-assistant__approval" data-assistant-host="${id}" aria-label="等待选择桌宠包">
        <p class="pet-chat-assistant__target">选择要导入的桌宠包</p>
        <p class="pet-chat-assistant__notice">包会先投递到当前桌宠的收件箱，经检查与预览、且你确认安装后才会导入为新套组；不会自动切换当前桌宠。</p>
        ${pathLine}
        <div class="pet-chat-assistant__actions">
          <button class="pet-ui-button pet-ui-button--primary" data-assistant-host-pick-file="${id}" data-assistant-focus="host-file-${id}" type="button"${pendingAction ? ' disabled' : ''}>选择包文件…</button>
          <button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-pick-directory="${id}" data-assistant-focus="host-dir-${id}" type="button"${pendingAction ? ' disabled' : ''}>选择包目录…</button>
          ${request.payloadPath ? `<button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-deliver="${id}" data-assistant-focus="host-deliver-${id}" type="button"${pendingAction ? ' disabled' : ''}>投递上面的路径</button>` : ''}
          <button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-decline="${id}" data-assistant-focus="host-decline-${id}" type="button"${pendingAction ? ' disabled' : ''}>取消</button>
        </div>
      </section>`;
    }
    if (request.tool === 'suite_activate') {
      const target = appTools?.suiteNameOf(request.suiteId) ?? request.suiteId ?? '目标套组';
      const current = appTools?.activeSuiteId();
      const currentName = current ? appTools?.suiteNameOf(current) ?? current : null;
      return `<section class="pet-chat-assistant__approval" data-assistant-host="${id}" aria-label="等待确认切换当前桌宠">
        <p class="pet-chat-assistant__target">把当前桌宠切换为「${escapeHtml(target)}」</p>
        ${currentName ? `<p class="pet-chat-assistant__path">当前桌宠：${escapeHtml(currentName)}</p>` : ''}
        <p class="pet-chat-assistant__notice">切换只改变当前桌宠；已安装套组保持不变。</p>
        <div class="pet-chat-assistant__actions">
          <button class="pet-ui-button pet-ui-button--primary" data-assistant-host-confirm="${id}" data-assistant-focus="host-confirm-${id}" type="button"${pendingAction ? ' disabled' : ''}>确认切换</button>
          <button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-decline="${id}" data-assistant-focus="host-decline-${id}" type="button"${pendingAction ? ' disabled' : ''}>取消</button>
        </div>
      </section>`;
    }
    if (request.tool === 'skills_set_external_discovery') {
      return `<section class="pet-chat-assistant__approval" data-assistant-host="${id}" aria-label="等待确认修改外部 Skill 源">
        <p class="pet-chat-assistant__target">${request.enabled ? '开启' : '关闭'}外部全局 Skill 源</p>
        <p class="pet-chat-assistant__notice">${request.enabled
          ? '开启后会扫描 ~/.agents、~/.codex、~/.zcode、~/.openclaw、~/.claude 的 skills 目录，并把发现的 Skill 描述提供给桌宠；需要时可使用 $skill-name。'
          : '关闭后不再扫描外部目录，也不会把外部 Skill 元数据放入上下文；已导入内容保留。'}</p>
        <div class="pet-chat-assistant__actions">
          <button class="pet-ui-button pet-ui-button--primary" data-assistant-host-confirm-skill-discovery="${id}" data-assistant-focus="host-confirm-${id}" type="button"${pendingAction ? ' disabled' : ''}>确认修改</button>
          <button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-decline="${id}" data-assistant-focus="host-decline-${id}" type="button"${pendingAction ? ' disabled' : ''}>取消</button>
        </div>
      </section>`;
    }
    if (request.tool === 'pet_hatch_start') {
      const profile = request.interactionProfile;
      const plan = request.generationPlan;
      const credentialRef = plan?.provider.credentialRef ?? '';
      const configuredCredentialLabel = credentialRef ? options.credentialLabelForRef?.(credentialRef) : undefined;
      const credentialLabel = configuredCredentialLabel && configuredCredentialLabel !== credentialRef
        ? `${configuredCredentialLabel} · ${credentialRef}`
        : credentialRef;
      const generationDetails = plan ? `
        <p class="pet-chat-assistant__path">图像服务：${escapeHtml(plan.provider.id)} · ${escapeHtml(plan.provider.model)}（${escapeHtml(plan.provider.endpoint)}）</p>
        <p class="pet-chat-assistant__path">本机凭据引用：${escapeHtml(credentialLabel)}</p>
        <p class="pet-chat-assistant__notice">确认后会把这条本机凭据用于向上方 Grsai 地址发送生图请求。</p>
        <p class="pet-chat-assistant__path">${escapeHtml(plan.parameters.quality)} · ${escapeHtml(plan.parameters.dimensions)} · 透明 PNG；包版本 ${escapeHtml(plan.packageVersion)}</p>
        <p class="pet-chat-assistant__notice">本计划最多提交 ${plan.budget.maxRequests} 次，每张最多 ${plan.budget.maxAttemptsPerOutput} 次；取消不能撤回服务已产生的消费。</p>
        ${plan.references.map((reference, index) => `<p class="pet-chat-assistant__path">参考图 ${index + 1}（${escapeHtml(reference.role)}）：${escapeHtml(reference.sourcePath)}</p>`).join('')}
        <details class="pet-ui-disclosure"><summary>查看 ${plan.outputs.length} 张图片的完整生成描述</summary>${plan.outputs.map((output) => `<p class="pet-chat-assistant__path">${escapeHtml(output.groupId)} / ${escapeHtml(output.materialId)}：${escapeHtml(output.prompt)}</p>`).join('')}</details>` : '';
      const routeLabels: Record<string, string> = {
        greet: '打招呼',
        observe: '观察回应',
        'head-pat': '摸头',
        shy: '害羞',
        'phone-call': '接电话',
        angry: '生气',
        confused: '疑惑',
        smug: '得意',
        none: '无反应',
      };
      const forbiddenLabels: Record<string, string> = {
        shy: '害羞',
        'star-eyes': '星星眼',
        singing: '唱歌',
        crying: '大哭',
        angry: '生气',
        happy: '开心',
        sleepy: '困倦',
        smug: '得意',
        confused: '疑惑',
      };
      const profileLines = profile
        ? [
            profile.relationship ? `关系与边界：${profile.relationship}` : '',
            profile.upperBodyClick ? `上半身点击：${routeLabels[profile.upperBodyClick] ?? profile.upperBodyClick}` : '',
            profile.lowerBodyClick ? `下半身点击：${routeLabels[profile.lowerBodyClick] ?? profile.lowerBodyClick}` : '',
            profile.freeActivity?.length ? `空闲动作组：${profile.freeActivity.join('、')}` : profile.freeActivity ? '空闲动作组：已禁用' : '',
            profile.forbiddenStates?.length ? `禁用 AI 状态：${profile.forbiddenStates.map((state) => forbiddenLabels[state] ?? state).join('、')}` : '',
          ].filter(Boolean)
        : [];
      return `<section class="pet-chat-assistant__approval" data-assistant-host="${id}" aria-label="等待确认开始生成桌宠">
        <p class="pet-chat-assistant__target">开始生成新桌宠「${escapeHtml(request.petName ?? '')}」</p>
        ${request.description ? `<p class="pet-chat-assistant__path">描述：${escapeHtml(request.description)}</p>` : ''}
        ${request.style ? `<p class="pet-chat-assistant__path">风格：${escapeHtml(request.style)}</p>` : ''}
        ${request.referencePath ? `<p class="pet-chat-assistant__path">参考图：${escapeHtml(request.referencePath)}</p>` : ''}
        ${generationDetails}
        ${profileLines.length ? `<p class="pet-chat-assistant__path">互动设定（将写入生成包的动作路由）：</p>${profileLines.map((line) => `<p class="pet-chat-assistant__path">· ${escapeHtml(line)}</p>`).join('')}` : '<p class="pet-chat-assistant__notice">动作与点击路由按本次角色动作计划构包，可在安装前检查实际配置。</p>'}
        <p class="pet-chat-assistant__notice">生成会调用已配置的图像服务并消耗额度。完成后可预览并安装为新套组；安装不切换当前桌宠，切换需另行确认。</p>
        <div class="pet-chat-assistant__actions">
          <button class="pet-ui-button pet-ui-button--primary" data-assistant-host-confirm-hatch-start="${id}" data-assistant-focus="host-confirm-${id}" type="button"${pendingAction ? ' disabled' : ''}>确认生成</button>
          <button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-decline="${id}" data-assistant-focus="host-decline-${id}" type="button"${pendingAction ? ' disabled' : ''}>取消</button>
        </div>
      </section>`;
    }
    if (request.tool === 'pet_hatch_retry') {
      const label = request.hatchRetryKind === 'retry-slot' ? '仅补这一张图' : request.hatchRetryKind === 'resume-submission' ? '继续已提交的图片任务' : request.hatchRetryKind === 'rerun-qa' ? '重新处理并检查素材' : '重新构包';
      return `<section class="pet-chat-assistant__approval" data-assistant-host="${id}" aria-label="等待确认继续制作">
        <p class="pet-chat-assistant__target">${label}</p>
        <p class="pet-chat-assistant__path">制作任务：${escapeHtml(request.hatchTaskId ?? '')}</p>
        ${request.hatchSlotId ? `<p class="pet-chat-assistant__path">目标图片：${escapeHtml(request.hatchSlotId)}</p>` : ''}
        <p class="pet-chat-assistant__notice">${request.hatchRetryKind === 'resume-submission' ? '只查询并下载同一任务中已提交图片的结果，不会再次提交生图请求。' : '保留其他已完成素材，沿用已确认的生成计划与重试额度。补图会消耗图像服务额度；重新检查或构包沿用现有图片。'}</p>
        <div class="pet-chat-assistant__actions">
          <button class="pet-ui-button pet-ui-button--primary" data-assistant-host-confirm-hatch-retry="${id}" data-assistant-focus="host-confirm-${id}" type="button"${pendingAction ? ' disabled' : ''}>确认继续</button>
          <button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-decline="${id}" data-assistant-focus="host-decline-${id}" type="button"${pendingAction ? ' disabled' : ''}>取消</button>
        </div>
      </section>`;
    }
    if (request.tool === 'skill_run') {
      const resources = request.resources?.length ? request.resources.join('、') : '';
      return `<section class="pet-chat-assistant__approval" data-assistant-host="${id}" aria-label="等待确认执行 Skill 脚本">
        <p class="pet-chat-assistant__target">执行 Skill 脚本「${escapeHtml(request.entrypoint ?? '')}」</p>
        <p class="pet-chat-assistant__path">Skill：${escapeHtml(request.skillId ?? '')}</p>
        ${request.skillArgs?.length ? `<p class="pet-chat-assistant__path">参数：${escapeHtml(request.skillArgs.join(' '))}</p>` : ''}
        ${resources ? `<p class="pet-chat-assistant__path">随行资源：${escapeHtml(resources)}</p>` : ''}
        ${request.skillInputs?.length ? `<p class="pet-chat-assistant__path">输入文件：${escapeHtml(request.skillInputs.join('、'))}</p>` : ''}
        <p class="pet-chat-assistant__notice">脚本使用本次确认的资源快照，在当前桌宠的制作工作区运行（运行时：${escapeHtml(request.skillRuntime ?? '按入口自动选择')}，最长 ${request.timeoutSecs ?? 120} 秒），输出保留在工作区。</p>
        <p class="pet-chat-assistant__notice">脚本以当前系统用户身份运行，可访问工作区之外的文件与网络；快照不提供文件系统沙箱。</p>
        <div class="pet-chat-assistant__actions">
          <button class="pet-ui-button pet-ui-button--primary" data-assistant-host-confirm-skill-run="${id}" data-assistant-focus="host-confirm-${id}" type="button"${pendingAction ? ' disabled' : ''}>确认执行</button>
          <button class="pet-ui-button pet-ui-button--ghost" data-assistant-host-decline="${id}" data-assistant-focus="host-decline-${id}" type="button"${pendingAction ? ' disabled' : ''}>取消</button>
        </div>
      </section>`;
    }
    return `<section class="pet-chat-assistant__approval" data-assistant-host="${id}" aria-label="等待应用操作">
      <p class="pet-chat-assistant__target">${escapeHtml(TOOL_LABELS[request.tool] ?? '应用操作')}执行中</p>
    </section>`;
  }

  function commandHtml(command: string, focusKey: string): string {
    return `<pre class="pet-chat-assistant__command" tabindex="0" data-assistant-focus="${escapeHtml(focusKey)}" aria-label="命令内容"><code>${escapeHtml(command)}</code></pre>`;
  }

  function operationsHtml(operations: readonly AssistantOperation[], status: AssistantTaskStatus): string {
    return operations.length ? `<ol class="pet-chat-assistant__records" aria-label="执行记录">${operations.map((operation) => {
      const id = `operation-${operation.id}`;
      const view = presentAssistantOperation(operation, status);
      const pending = view.state === 'running';
      const body = `${view.details.map((detail) => `<p class="pet-chat-assistant__path">${escapeHtml(detail)}</p>`).join('')}${view.command ? commandHtml(view.command, `operation-command-${operation.id}`) : ''}${view.exitCode != null ? `<p class="pet-chat-assistant__path">退出码：${view.exitCode}</p>` : ''}${view.outputPath ? `<div class="pet-chat-assistant__output"><span>命令输出</span>${resultButtons(view.outputPath, operation.id)}</div>` : ''}${view.backupPath ? `<p class="pet-chat-assistant__path">原件备份：${escapeHtml(view.backupPath)}</p>` : ''}`;
      const line = `<span class="pet-chat-assistant__record-tool">${escapeHtml(view.label)}</span><span class="pet-chat-assistant__record-target" title="${escapeHtml(view.target)}">${escapeHtml(view.target)}</span><span class="pet-chat-assistant__record-status" data-ok="${pending ? 'pending' : view.state === 'stopped' ? 'stopped' : view.state === 'completed'}">${view.statusLabel}</span>`;
      const record = body
        ? `<details class="pet-chat-assistant__record-details" ${disclosureAttributes(id, pending)}><summary class="pet-chat-assistant__record-line" data-assistant-focus="${escapeHtml(id)}">${line}</summary><div class="pet-chat-assistant__record-paths">${body}</div></details>`
        : `<div class="pet-chat-assistant__record-line pet-chat-assistant__record-line--static" data-assistant-focus="${escapeHtml(id)}" tabindex="-1">${line}</div>`;
      return `<li data-assistant-operation="${escapeHtml(operation.id)}" data-operation-state="${view.state}">${record}${view.notice ? `<p class="pet-chat-assistant__notice pet-chat-assistant__record-notice">${escapeHtml(view.notice)}</p>` : ''}</li>`;
    }).join('')}</ol>` : '';
  }

  function executionIcon(status: AssistantTaskStatus): string {
    const path = status === 'completed' ? '<path d="m4 8 2.5 2.5L12 5"/>'
      : status === 'running' ? '<path d="M13 8a5 5 0 1 1-3-4.6"/>'
      : status === 'waiting-approval' || status === 'waiting-host' ? '<path d="M8 4.5v4m0 2.5v.1"/><circle cx="8" cy="8" r="6"/>'
      : status === 'failed' ? '<path d="m5.5 5.5 5 5m-5 0 5-5"/><circle cx="8" cy="8" r="6"/>'
      : '<path d="M6 5v6m4-6v6"/><circle cx="8" cy="8" r="6"/>';
    return `<svg class="pet-chat-assistant__execution-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  }

  function executionSummary(task: AssistantTask): string {
    const tools = [...new Set(task.operations.map((operation) => TOOL_LABELS[operation.tool] ?? '工具操作'))];
    const approvalLabel = { execute: '命令执行', search: '联网搜索', fetch: '读取网页', 'import-image': '导入参考图片' };
    const operation = task.approval?.operation;
    const summary = tools.length === 1 ? `${tools[0]}${task.operations.length > 1 ? ` · ${task.operations.length} 次` : ''}`
      : task.operations.length ? `${task.operations.length} 次操作` : operation && operation in approvalLabel ? approvalLabel[operation as keyof typeof approvalLabel] : task.hostRequest ? TOOL_LABELS[task.hostRequest.tool] ?? '应用操作' : '文件访问';
    const failures = task.operations.filter(isAssistantOperationFailure).length;
    return failures ? `${summary} · ${failures} 项失败` : summary;
  }

  function taskHtml(task: AssistantTask, readOnly = false): string {
    const id = `task-${task.id}`;
    const body = `${operationsHtml(task.operations, task.status)}${task.status === 'cancelled' || task.status === 'interrupted' ? '<p class="pet-chat-assistant__notice">已完成的修改与成果保留；不会自动继续。</p>' : ''}`;
    const heading = `${executionIcon(task.status)}<span class="pet-chat-assistant__execution-label" role="status">${STATUS_LABELS[task.status]}</span><span class="pet-chat-assistant__execution-meta">${escapeHtml(executionSummary(task))}</span>${task.finishedAt && task.finishedAt >= task.startedAt ? `<span class="pet-chat-assistant__duration">${formatDuration(task.finishedAt - task.startedAt)}</span>` : ''}`;
    const execution = body
      ? `<details class="pet-ui-disclosure pet-chat-assistant__execution" ${disclosureAttributes(id, isAssistantTaskActive(task) || task.status === 'failed')}><summary class="pet-ui-disclosure__summary pet-chat-assistant__execution-summary" data-assistant-focus="${escapeHtml(id)}">${heading}</summary><div class="pet-chat-assistant__execution-body">${body}</div></details>`
      : `<div class="pet-chat-assistant__execution pet-chat-assistant__execution-summary pet-chat-assistant__execution-summary--static" data-assistant-focus="${escapeHtml(id)}" tabindex="-1">${heading}</div>`;
    return `<section class="pet-chat-assistant__task" data-assistant-task="${escapeHtml(task.id)}" data-assistant-task-status="${task.status}" aria-label="工作过程">${readOnly ? '<p class="pet-chat-assistant__notice">来源对话的工作记录</p>' : ''}
      <div class="pet-chat-assistant__execution-row">${execution}${!readOnly && isAssistantTaskActive(task) ? `<button class="pet-ui-button pet-ui-button--ghost pet-chat-assistant__stop" data-assistant-stop="${escapeHtml(task.id)}" data-assistant-focus="stop-${escapeHtml(task.id)}" type="button"${pendingAction ? ' disabled' : ''}>停止</button>` : ''}</div>
      ${!readOnly && task.approval && task.status === 'waiting-approval' ? approvalHtml(task, task.approval) : ''}
      ${!readOnly && task.hostRequest && task.status === 'waiting-host' && appTools ? hostRequestHtml(task.hostRequest) : ''}
    </section>`;
  }

  /** 成果文件独立成槽：工作过程留在用户消息下，文件卡片收在回复气泡下方。 */
  function outputsHtml(task: AssistantTask): string {
    const outputs = task.operations.flatMap((operation) => {
      const path = assistantOperationResultPath(operation);
      return path && !isAssistantCommandOperation(operation) ? [{ path }] : [];
    });
    const uniqueOutputs = [...new Map(outputs.map((output) => [output.path, output])).values()];
    return uniqueOutputs.length ? `<ul class="pet-chat-assistant__files" aria-label="本次成果">${uniqueOutputs.map((output) => {
      const kind = fileKindOf(output.path);
      return `<li><span class="pet-chat-assistant__file-icon" data-kind="${kind}" aria-hidden="true">${FILE_KIND_ICONS[kind]}</span><span class="pet-chat-assistant__file-description"><span class="pet-chat-assistant__filename" title="${escapeHtml(output.path)}">${escapeHtml(pathName(output.path))}</span><span class="pet-chat-assistant__file-kind">${FILE_KIND_LABELS[kind]}</span></span>${resultButtons(output.path, task.id)}</li>`;
    }).join('')}</ul>` : '';
  }

  function outputsSlotHtml(messageId: string): string {
    const task = taskForMessage(messageId);
    return `<div class="pet-chat-assistant__outputs" data-chat-assistant-outputs="${escapeHtml(messageId)}">${task ? outputsHtml(task) : ''}</div>`;
  }

  function formatDuration(ms: number): string {
    const seconds = Math.max(1, Math.round(ms / 1000));
    return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  }

  function activityHtml(messageId?: string): string {
    const task = messageId ? taskForMessage(messageId) : currentTask();
    // 无消息锚点的独立槽（旧任务回退）没有回复气泡可跟随，成果文件直接跟在区块内。
    return `<div class="pet-chat-assistant__activity" data-chat-assistant-activity="${escapeHtml(messageId ?? '')}">${!messageId && error ? `<div class="pet-chat-assistant__error" role="status"><span>${escapeHtml(error)}</span><button class="pet-ui-button pet-ui-button--ghost" data-assistant-retry data-assistant-focus="retry" type="button">重试</button></div>` : ''}${task ? taskHtml(task, Boolean(messageId && messages?.find((message) => message.id === messageId)?.origin && task.conversationId !== conversationId)) : ''}${!messageId && task ? outputsHtml(task) : ''}</div>`;
  }

  function activityKey(): string {
    return JSON.stringify([snapshot?.tasks, capability?.shellIsolation, [...requestTurns], conversationId, messages?.map(({ id, createdAt, metadata, origin }) => [id, createdAt, metadata?.workRequestId, origin]), [...pendingAttempts], pendingAction, error]);
  }

  function renderSlots(): void {
    if (!root || disposed) return;
    const toolbar = toolbarHtml();
    if (toolbar !== lastToolbarHtml) {
      root.querySelector('[data-chat-assistant-toolbar]')?.replaceWith(fragment(toolbar));
      lastToolbarHtml = toolbar;
    }
    syncCapabilitySlot();
    // Disclosure state lives in the existing DOM. Unchanged native work must not
    // replace a focused summary just because it was opened or space files changed.
    const nextActivityKey = activityKey();
    if (nextActivityKey !== lastActivityKey) {
      rememberDisclosures();
      const scroller = root.querySelector<HTMLElement>('[data-chat-messages]');
      const follow = scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48;
      root.querySelectorAll<HTMLElement>('[data-chat-assistant-activity]').forEach((slot) => {
        const html = activityHtml(slot.dataset.chatAssistantActivity || undefined);
        const next = fragment(html).firstElementChild!;
        if (slot.outerHTML !== next.outerHTML) replaceSlotElement(slot, next);
      });
      root.querySelectorAll<HTMLElement>('[data-chat-assistant-outputs]').forEach((slot) => {
        const html = outputsSlotHtml(slot.dataset.chatAssistantOutputs ?? '');
        const next = fragment(html).firstElementChild!;
        if (slot.outerHTML !== next.outerHTML) replaceSlotElement(slot, next);
      });
      if (follow && scroller) {
        scroller.style.scrollBehavior = 'auto';
        scroller.scrollTop = scroller.scrollHeight;
        scroller.style.removeProperty('scroll-behavior');
      }
      lastActivityKey = nextActivityKey;
    }
    const permission = root.querySelector<HTMLButtonElement>('[data-assistant-permission]');
    if (permission) {
      const value = currentPermission();
      permission.title = permissionTitle();
      permission.disabled = !client || !suiteId || !snapshot || loading || pendingAction;
      const label = permission.querySelector('span');
      if (label) label.textContent = permissionLabel(value);
      const host = permission.closest<HTMLElement>('[data-chat-assistant-permission]')!;
      host.dataset.permission = value;
      host.querySelectorAll<HTMLButtonElement>('[data-assistant-permission-option]').forEach((option) => {
        option.setAttribute('aria-selected', option.dataset.assistantPermissionOption === value ? 'true' : 'false');
      });
    }
    bindSlots();
    options.onStatusChange?.(visibleStatus());
  }

  function rememberDisclosures(): void {
    root?.querySelectorAll<HTMLDetailsElement>('[data-assistant-disclosure]').forEach((element) => {
      const key = element.dataset.assistantDisclosure!;
      if (element.open !== (element.dataset.assistantRenderedOpen === 'true')) {
        disclosures.set(key, element.open);
        element.dataset.assistantRenderedOpen = String(element.open);
      }
    });
  }

  function replaceSlotElement(previous: Element, next: Node): void {
    const focused = root!.ownerDocument.activeElement as HTMLElement | null;
    const focusKey = focused && previous.contains(focused) ? focused.dataset.assistantFocus : undefined;
    const taskId = previous.querySelector<HTMLElement>('[data-assistant-task]')?.dataset.assistantTask;
    previous.replaceWith(next);
    if (focusKey) {
      const controls = [...root!.querySelectorAll<HTMLElement>('[data-assistant-focus]')];
      const preferred = controls.find((element) => {
        if (element.dataset.assistantFocus !== focusKey || element.matches(':disabled')) return false;
        // A task may auto-collapse when it finishes. Restore focus to its header
        // instead of attempting to focus a now-hidden operation or command.
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          if (parent.matches('details:not([open])') && !parent.querySelector(':scope > summary')?.contains(element)) return false;
        }
        return true;
      });
      (preferred ?? controls.find((element) => element.dataset.assistantFocus === `task-${taskId}`))?.focus({ preventScroll: true });
    }
  }

  function fragment(html: string): DocumentFragment {
    const template = root!.ownerDocument.createElement('template');
    template.innerHTML = html;
    return template.content;
  }

  function schedulePoll(): void {
    clearTimeout(pollTimer);
    if (!disposed && client && suiteId) pollTimer = setTimeout(() => { void refresh(); }, options.pollMs ?? 800);
  }

  async function refresh(): Promise<void> {
    if (!client || !suiteId || disposed) return;
    const requestedSuite = suiteId;
    const epoch = generation;
    const revision = ++readRevision;
    try {
      const next = await client.snapshot(requestedSuite);
      if (disposed || epoch !== generation || revision !== readRevision || next.suiteId !== suiteId) return;
      snapshot = next;
      options.onWorkspacePath?.(next.workspacePath);
      // Native creates a task for every model turn. Only approvals and real tool
      // operations belong in the chat's work UI; remember an observed approval
      // while it is being resolved, and discard IDs no longer in the snapshot.
      observedWorkTaskIds = new Set(next.tasks
        .filter((task) => task.approval || task.hostRequest || task.operations.length > 0 || observedWorkTaskIds.has(task.id))
        .map((task) => task.id));
      const running = next.tasks.find(isAssistantTaskActive);
      if (running) visibleTaskId = observedWorkTaskIds.has(running.id) ? running.id : undefined;
      // Snapshots are newest first; a quick ordinary reply may finish between polls.
      else if (next.tasks[0] && !observedWorkTaskIds.has(next.tasks[0].id)) visibleTaskId = undefined;
      // Host-executed application tools fire once per host request id; auto
      // requests run without interaction, confirm requests wait for the card.
      if (appTools && running?.hostRequest) {
        if (observedHostRequestId !== running.hostRequest.id) {
          observedHostRequestId = running.hostRequest.id;
          appTools.observe(running.hostRequest);
        }
      }
      if (!actionError) error = '';
    } catch {
      if (disposed || epoch !== generation || revision !== readRevision) return;
      if (!actionError) error = '暂时无法读取助理空间，请重试。';
    } finally {
      if (!disposed && epoch === generation && revision === readRevision) {
        loading = false;
        renderSlots();
        schedulePoll();
      }
    }
  }

  /** `manual` 表示从 `+` 菜单手动重检：保留上一次原因与菜单位置，只表达忙碌状态。 */
  async function checkCapability(manual = false): Promise<void> {
    if (!client?.capability || disposed) return; // Explicitly injected fixtures can supply their own capability contract.
    if (manual && capabilityRechecking) return;
    const revision = ++capabilityRevision;
    if (manual) capabilityRechecking = true;
    if (!route) {
      capabilityChecking = false;
      capabilityRechecking = false;
      capability = { available: false, reason: 'route-missing' };
      renderSlots();
      return;
    }
    capabilityChecking = !manual;
    renderSlots();
    try {
      const result = await client.capability(route);
      if (disposed || revision !== capabilityRevision) return;
      capability = result;
    } catch {
      if (disposed || revision !== capabilityRevision) return;
      capability = { available: false, reason: 'check-failed' };
    } finally {
      if (!disposed && revision === capabilityRevision) {
        capabilityChecking = false;
        capabilityRechecking = false;
        renderSlots();
      }
    }
  }

  async function action(run: (currentSuite: string) => Promise<void>, message: string): Promise<void> {
    if (!client || !suiteId || disposed || pendingAction) return;
    const epoch = generation;
    const currentSuite = suiteId;
    pendingAction = true;
    error = '';
    actionError = false;
    renderSlots();
    try {
      await run(currentSuite);
      if (disposed || epoch !== generation) return;
      await refresh();
    } catch {
      if (disposed || epoch !== generation) return;
      error = message;
      actionError = true;
    } finally {
      if (!disposed && epoch === generation) { pendingAction = false; renderSlots(); }
    }
  }

  /** Runs one host-request action against the current snapshot's request. */
  async function handleHostAction(hostRequestId: string, run: (request: AssistantHostRequest) => Promise<void>, message: string | ((request: AssistantHostRequest) => string) = '应用操作未能完成，请重试。'): Promise<void> {
    if (!appTools || disposed || pendingAction) return;
    const task = snapshot?.tasks.find(isAssistantTaskActive);
    const request = task?.hostRequest;
    // A stale DOM node cannot act on a replaced or missing native request.
    if (!request || request.id !== hostRequestId) return;
    const epoch = generation;
    const failureMessage = typeof message === 'function' ? message(request) : message;
    pendingAction = true;
    error = '';
    actionError = false;
    renderSlots();
    try {
      await run(request);
      if (disposed || epoch !== generation) return;
      await refresh();
    } catch {
      if (disposed || epoch !== generation) return;
      error = failureMessage;
      actionError = true;
    } finally {
      if (!disposed && epoch === generation) { pendingAction = false; renderSlots(); }
    }
  }

  function restoreSpaceFocus(): void {
    if (!returnFocusToSpace || disposed) return;
    returnFocusToSpace = false;
    root?.querySelector<HTMLButtonElement>('[data-assistant-space]')?.focus({ preventScroll: true });
  }

  async function openSpace(): Promise<void> {
    if (disposed || !client || !suiteId || openingSpace) return;
    const epoch = generation;
    openingSpace = true;
    returnFocusToSpace = true;
    const button = root?.querySelector('[data-assistant-space]');
    button?.setAttribute('aria-busy', 'true');
    try {
      await options.onOpenSpace({ suiteId, companionName });
      if (!disposed && epoch === generation && spaceOpenFailed) {
        error = ''; actionError = false; spaceOpenFailed = false; renderSlots();
      }
    } catch {
      if (!disposed && epoch === generation) {
        error = '空间窗口未能打开，请重试。';
        actionError = true; spaceOpenFailed = true; returnFocusToSpace = false;
        renderSlots();
      }
    } finally {
      if (!disposed && epoch === generation) {
        openingSpace = false;
        root?.querySelector('[data-assistant-space]')?.removeAttribute('aria-busy');
      }
    }
  }

  function permissionMenuParts() {
    const host = root?.querySelector<HTMLElement>('[data-chat-assistant-permission]');
    const trigger = host?.querySelector<HTMLButtonElement>('[data-assistant-permission]');
    const list = host?.querySelector<HTMLElement>('.pet-ui-select-menu__list');
    const options = list ? [...list.querySelectorAll<HTMLButtonElement>('[data-assistant-permission-option]')] : [];
    return { host, trigger, list, options };
  }

  function setPermissionMenuOpen(open: boolean, focusSelected = false): void {
    const { trigger, list, options } = permissionMenuParts();
    if (!trigger || !list || (open && trigger.disabled)) return;
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    list.hidden = !open;
    if (open && focusSelected) {
      (options.find((option) => option.getAttribute('aria-selected') === 'true') ?? options[0])?.focus({ preventScroll: true });
    }
  }

  function closePermissionMenu(restoreFocus = false): void {
    setPermissionMenuOpen(false);
    if (restoreFocus) permissionMenuParts().trigger?.focus({ preventScroll: true });
  }

  function bindPermissionMenu(): void {
    const { host, trigger, options } = permissionMenuParts();
    if (!host || !trigger) return;
    trigger.addEventListener('click', () => {
      setPermissionMenuOpen(trigger.getAttribute('aria-expanded') !== 'true', true);
    });
    trigger.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      // The open key is consumed here; bubbling would re-navigate the fresh menu.
      event.stopPropagation();
      setPermissionMenuOpen(true, true);
    });
    options.forEach((option) => {
      option.addEventListener('click', () => {
        const value = option.dataset.assistantPermissionOption === 'full' ? 'full' : 'approval';
        closePermissionMenu(true);
        if (!client || value === currentPermission()) return;
        void action(async (id) => { await client.setPermission(id, value); }, '权限未能保存，请重试。');
      });
    });
    host.addEventListener('keydown', (event) => {
      if (trigger.getAttribute('aria-expanded') !== 'true') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePermissionMenu(true);
        return;
      }
      if (event.key === 'Tab') {
        closePermissionMenu();
        return;
      }
      const index = options.indexOf(root!.ownerDocument.activeElement as HTMLButtonElement);
      let next: number | undefined;
      if (event.key === 'ArrowDown') next = (index + 1) % options.length;
      else if (event.key === 'ArrowUp') next = (index <= 0 ? options.length : index) - 1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = options.length - 1;
      if (next === undefined || options.length === 0) return;
      event.preventDefault();
      options[next]?.focus({ preventScroll: true });
    });
    // Outside dismissal survives app re-renders: re-query the live DOM per event.
    const doc = host.ownerDocument;
    if (permissionDismissDocument !== doc) {
      permissionDismiss?.abort();
      permissionDismissDocument = doc;
      permissionDismiss = new AbortController();
      const { signal } = permissionDismiss;
      doc.addEventListener('pointerdown', (event) => {
        const parts = permissionMenuParts();
        if (parts.trigger?.getAttribute('aria-expanded') !== 'true') return;
        if (event.target instanceof Node && parts.host?.contains(event.target)) return;
        setPermissionMenuOpen(false);
      }, { signal });
      doc.addEventListener('wheel', () => {
        if (permissionMenuParts().trigger?.getAttribute('aria-expanded') !== 'true') return;
        setPermissionMenuOpen(false);
      }, { signal, passive: true });
    }
  }

  function fileMenuHosts(): HTMLElement[] {
    return root ? [...root.querySelectorAll<HTMLElement>('[data-assistant-file-actions]')] : [];
  }

  /** 开合状态同时驱动手工 DOM 同步与下一次整卡渲染，保证轮询的 outerHTML 比对不会闪关菜单。 */
  function syncFileMenuDom(focusItem?: 'first' | 'last'): void {
    for (const host of fileMenuHosts()) {
      const open = Boolean(openFileMenuKey) && host.dataset.assistantFileActions === openFileMenuKey;
      const trigger = host.querySelector<HTMLButtonElement>('[data-assistant-file-menu]');
      const menu = host.querySelector<HTMLElement>('.pet-chat-assistant__file-menu');
      if (!trigger || !menu) continue;
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      menu.hidden = !open;
      menu.classList.toggle('pet-chat-assistant__file-menu--up', open && openFileMenuUp);
      if (open && focusItem) {
        const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
        (focusItem === 'last' ? items[items.length - 1] : items[0])?.focus({ preventScroll: true });
      }
    }
  }

  function setFileMenuOpen(key: string | undefined, focusItem?: 'first' | 'last'): void {
    openFileMenuKey = key;
    if (!key) openFileMenuUp = false;
    syncFileMenuDom(focusItem);
  }

  function openFileMenu(host: HTMLElement, focusItem?: 'first' | 'last'): void {
    const key = host.dataset.assistantFileActions;
    if (!key) return;
    const menu = host.querySelector<HTMLElement>('.pet-chat-assistant__file-menu');
    openFileMenuKey = key;
    openFileMenuUp = false;
    if (menu) {
      menu.hidden = false;
      openFileMenuUp = fileMenuOpensUp(host, menu);
    }
    syncFileMenuDom(focusItem);
  }

  /** 消息区会裁剪溢出：靠近滚动容器底部时菜单向上展开。 */
  function fileMenuOpensUp(host: HTMLElement, menu: HTMLElement): boolean {
    const scroller = host.closest<HTMLElement>('[data-chat-messages]');
    if (!scroller) return false;
    const bounds = scroller.getBoundingClientRect();
    const hostBounds = host.getBoundingClientRect();
    const height = menu.offsetHeight || 72;
    const below = bounds.bottom - hostBounds.bottom;
    const above = hostBounds.top - bounds.top;
    return below < height + 8 && above > below;
  }

  function listen(element: Element | null, event: string, handler: EventListener): void {
    if (!element) return;
    const events = boundControls.get(element) ?? new Set<string>();
    if (events.has(event)) return;
    events.add(event);
    boundControls.set(element, events);
    element.addEventListener(event, handler);
  }

  function bindFileMenus(): void {
    root!.querySelectorAll<HTMLElement>('[data-assistant-file-actions]').forEach((host) => {      const trigger = host.querySelector<HTMLButtonElement>('[data-assistant-file-menu]');
      listen(trigger, 'click', () => {
        if (openFileMenuKey === host.dataset.assistantFileActions) setFileMenuOpen(undefined);
        else openFileMenu(host, 'first');
      });
      listen(trigger, 'keydown', (event) => {
        const key = (event as KeyboardEvent).key;
        if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
        event.preventDefault();
        event.stopPropagation();
        openFileMenu(host, key === 'ArrowUp' ? 'last' : 'first');
      });
      listen(host, 'click', (event) => {
        if (event.target instanceof Element && event.target.closest('[role="menuitem"]')) setFileMenuOpen(undefined);
      });
      listen(host, 'keydown', (event) => {
        if (openFileMenuKey !== host.dataset.assistantFileActions) return;
        const key = (event as KeyboardEvent).key;
        if (key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setFileMenuOpen(undefined);
          host.querySelector<HTMLButtonElement>('[data-assistant-file-menu]')?.focus({ preventScroll: true });
          return;
        }
        if (key === 'Tab') { setFileMenuOpen(undefined); return; }
        const items = [...host.querySelectorAll<HTMLButtonElement>('.pet-chat-assistant__file-menu [role="menuitem"]')];
        const index = items.indexOf(root!.ownerDocument.activeElement as HTMLButtonElement);
        if (index < 0) return;
        let next: number | undefined;
        if (key === 'ArrowDown') next = (index + 1) % items.length;
        else if (key === 'ArrowUp') next = (index <= 0 ? items.length : index) - 1;
        else if (key === 'Home') next = 0;
        else if (key === 'End') next = items.length - 1;
        if (next === undefined) return;
        event.preventDefault();
        items[next]?.focus({ preventScroll: true });
      });
    });
    // 外部点击与滚动撤销挂在文档上：跨整卡重渲染保持有效，且与权限菜单的撤销互不干扰。
    const doc = root!.ownerDocument;
    if (fileMenuDismissDocument !== doc) {
      fileMenuDismiss?.abort();
      fileMenuDismissDocument = doc;
      fileMenuDismiss = new AbortController();
      const { signal } = fileMenuDismiss;
      doc.addEventListener('pointerdown', (event) => {
        if (!openFileMenuKey) return;
        const target = event.target;
        if (target instanceof Node && fileMenuHosts().some((host) => host.contains(target))) return;
        setFileMenuOpen(undefined);
      }, { signal });
      doc.addEventListener('wheel', () => {
        if (openFileMenuKey) setFileMenuOpen(undefined);
      }, { signal, passive: true });
    }
  }

  function bindSlots(): void {
    if (!root) return;
    listen(root.querySelector('[data-assistant-space]'), 'click', () => { void openSpace(); });
    root.querySelectorAll<HTMLElement>('[data-assistant-disclosure]').forEach((element) => {
      listen(element, 'toggle', () => {
        if (!root?.contains(element)) return;
        const key = element.dataset.assistantDisclosure!;
        const open = (element as HTMLDetailsElement).open;
        if (open !== (element.dataset.assistantRenderedOpen === 'true')) {
          disclosures.set(key, open);
          element.dataset.assistantRenderedOpen = String(open);
        }
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-approve], [data-assistant-deny]').forEach((button) => {
      listen(button, 'click', () => {
        const allow = button.hasAttribute('data-assistant-approve');
        const taskId = button.dataset.assistantApprove ?? button.dataset.assistantDeny!;
        const approvalId = button.dataset.approvalId!;
        // A stale DOM node cannot approve a newly changed native request.
        const approval = snapshot?.tasks.find((task) => task.id === taskId)?.approval;
        if (!approval || approval.id !== approvalId) return;
        void action(async (id) => { await client!.resolveApproval(id, taskId, approvalId, allow); }, '授权未能处理，任务仍在等待，请重试。');
      });
    });
    listen(root.querySelector('[data-assistant-stop]'), 'click', () => { options.onStopReply(); void stopActive(); });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-pick-file]').forEach((button) => {
      listen(button, 'click', () => { void handleHostAction(button.dataset.assistantHostPickFile!, (request) => appTools!.selectWithPicker(request, 'file')); });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-pick-directory]').forEach((button) => {
      listen(button, 'click', () => { void handleHostAction(button.dataset.assistantHostPickDirectory!, (request) => appTools!.selectWithPicker(request, 'directory')); });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-deliver]').forEach((button) => {
      listen(button, 'click', () => { void handleHostAction(button.dataset.assistantHostDeliver!, (request) => appTools!.deliverRequestedPath(request)); });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-confirm]').forEach((button) => {
      listen(button, 'click', () => {
        void handleHostAction(button.dataset.assistantHostConfirm!, (request) => appTools!.runActivate(request), () => '切换未能完成，请重试。');
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-confirm-skill-discovery]').forEach((button) => {
      listen(button, 'click', () => {
        void handleHostAction(button.dataset.assistantHostConfirmSkillDiscovery!, (request) => appTools!.runSkillExternalDiscovery(request), () => '外部 Skill 源设置未能修改，请重试或在控制台调整。');
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-confirm-hatch-start]').forEach((button) => {
      listen(button, 'click', () => {
        void handleHostAction(button.dataset.assistantHostConfirmHatchStart!, (request) => appTools!.runHatchStart(request), () => '生成任务未能启动，请重试或检查参考图与生成服务。');
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-confirm-hatch-retry]').forEach((button) => {
      listen(button, 'click', () => {
        void handleHostAction(button.dataset.assistantHostConfirmHatchRetry!, (request) => appTools!.runHatchRetry(request), () => '制作任务未能继续，请检查任务状态与剩余额度。');
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-confirm-skill-run]').forEach((button) => {
      listen(button, 'click', () => {
        void handleHostAction(button.dataset.assistantHostConfirmSkillRun!, (request) => appTools!.runSkillRun(request), () => '脚本未能执行，请重试或检查运行环境。');
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-host-decline]').forEach((button) => {
      listen(button, 'click', () => { void handleHostAction(button.dataset.assistantHostDecline!, (request) => appTools!.decline(request)); });
    });
    listen(root.querySelector('[data-assistant-retry]'), 'click', () => {
      if (spaceOpenFailed) void openSpace();
      else { actionError = false; void refresh(); }
    });
    listen(root.querySelector('[data-assistant-recheck-capability]'), 'click', () => { void checkCapability(true); });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-open], [data-assistant-reveal]').forEach((button) => {
      listen(button, 'click', () => { void action((id) => button.dataset.assistantOpen ? client!.openResult(id, button.dataset.assistantOpen) : client!.revealResult(id, button.dataset.assistantReveal!), '文件未能打开，可能已移动或删除。'); });
    });
    bindFileMenus();
  }

  async function stopSuite(id: string, knownSnapshot?: AssistantSnapshot): Promise<void> {
    if (!client) return;
    const latest = await client.snapshot(id).catch(() => knownSnapshot);
    const tasks = latest?.tasks.filter(isAssistantTaskActive) ?? [];
    const results = await Promise.allSettled(tasks.map((task) => client.stopTask(id, task.id)));
    if (results.some((result) => result.status === 'rejected')) {
      // Reply cancellation may already have completed the same native stop.
      const afterStop = await client.snapshot(id);
      if (afterStop.tasks.some((task) => isAssistantTaskActive(task) && tasks.some((stopped) => stopped.id === task.id))) throw new Error('Task is still active');
    }
  }

  async function stopActive(): Promise<void> {
    await action((id) => stopSuite(id, snapshot), '停止请求未能送达，请重试。');
  }

  return {
    toolbarHtml,
    capabilityHtml,
    activityHtml,
    outputsSlotHtml,
    permissionHtml,
    canChooseResource: () => Boolean(client && suiteId && !disposed && !pendingAction),
    chooseResource(kind: 'file' | 'directory') {
      const epoch = generation;
      return action(async () => {
        const path = await client!.chooseResource(kind);
        if (path && !disposed && epoch === generation) options.onResourceSelected(path);
      }, '暂时无法选择资料，请重试。');
    },
    getStatus: visibleStatus,
    bind(nextRoot: HTMLElement) {
      root = nextRoot;
      if (focusWindow !== root.ownerDocument.defaultView) {
        focusWindow?.removeEventListener('focus', restoreSpaceFocus);
        focusWindow = root.ownerDocument.defaultView ?? undefined;
        focusWindow?.addEventListener('focus', restoreSpaceFocus);
      }
      lastToolbarHtml = toolbarHtml();
      lastActivityKey = activityKey();
      bindSlots();
      bindPermissionMenu();
    },
    refresh,
    rememberDisclosures,
    hasWork(messageId: string) { return Boolean(taskForMessage(messageId)); },
    beginAttempt(messageId: string) {
      pendingAttempts.set(`${conversationId}/${messageId}`, null);
      renderSlots();
    },
    registerRequest(requestId: string, origin: { conversationId: string; messageId: string }) {
      requestTurns.set(requestId, origin);
      pendingAttempts.set(`${origin.conversationId}/${origin.messageId}`, requestId);
      renderSlots();
    },
    setConversation(nextId: string, nextMessages?: readonly PetChatMessage[]) {
      messages = nextMessages;
      if (conversationId !== nextId) {
        conversationId = nextId;
        visibleTaskId = undefined;
      }
    },
    setRoute(nextRoute: AssistantRoute | undefined, recheck = false) {
      const nextKey = JSON.stringify(nextRoute ?? null);
      if (nextKey === routeKey && !recheck) return;
      const routeChanged = nextKey !== routeKey;
      routeKey = nextKey;
      route = nextRoute;
      // 切换路由时静默清除旧路由结果，避免新检查期间展示错误模型的原因。
      if (routeChanged) {
        capability = undefined;
        capabilityRechecking = false;
      }
      void checkCapability();
    },
    stopActive,
    setIdentity(next: { suiteId?: string; name: string }) {
      if (disposed) return;
      companionName = next.name;
      if (next.suiteId !== suiteId) {
        const previousSuite = suiteId;
        const previousSnapshot = snapshot;
        generation += 1;
        readRevision += 1;
        clearTimeout(pollTimer);
        closePermissionMenu();
        openFileMenuKey = undefined;
        openFileMenuUp = false;
        suiteId = next.suiteId;
        snapshot = undefined;
        visibleTaskId = undefined;
        openingSpace = false;
        spaceOpenFailed = false; returnFocusToSpace = false;
        observedWorkTaskIds.clear();
        requestTurns.clear();
        observedHostRequestId = undefined;
        pendingAction = false;
        error = '';
        actionError = false;
        loading = Boolean(client && suiteId);
        disclosures.clear();
        if (previousSuite) void stopSuite(previousSuite, previousSnapshot).catch(() => { /* Native window/turn cancellation also owns the stop boundary. */ });
        renderSlots();
        void refresh();
      } else renderSlots();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      focusWindow?.removeEventListener('focus', restoreSpaceFocus);
      permissionDismiss?.abort();
      permissionDismissDocument = undefined;
      fileMenuDismiss?.abort();
      fileMenuDismissDocument = undefined;
      openFileMenuKey = undefined;
      openFileMenuUp = false;
      generation += 1;
      clearTimeout(pollTimer);
      if (suiteId) void stopSuite(suiteId, snapshot).catch(() => { /* Native window close interrupts any remaining owner tasks. */ });
      root = undefined;
    },
  };
}
