import { type AssistantCapability, type AssistantClient, type AssistantHostRequest, type AssistantOperation, type AssistantRoute, type AssistantSnapshot, type AssistantTask, type AssistantTaskStatus, type AssistantWorkspaceBinding, ASSISTANT_TOOL_LABELS, isAssistantOperationFailure, isAssistantTaskActive } from '../assistant/assistant-client';
import { presentAssistantOperation } from '../assistant/assistant-operation-presentation';
import type { AssistantAppToolExecutor } from '../assistant/assistant-app-tools';
import { escapeHtml } from './chat-html';
import { chatFileRevealLabel } from './pet-chat-file-link-menu';
import type { HostedTurn } from './hosted-chat';
import { hostedToolStepState, hostedWorkEvents, type HostedToolStep, type HostedToolStepState, type HostedWorkEvent } from './pet-chat-hosted-work-events';
import { fromPersistedDate, type PetChatMessage } from './pet-chat-session-state';

const STATUS_LABELS: Record<AssistantTaskStatus, string> = {
  running: '正在处理', 'waiting-host': '正在处理', completed: '已完成',
  failed: '未完成', cancelled: '已停止', interrupted: '已中断',
};
const TOOL_LABELS = ASSISTANT_TOOL_LABELS;
const STEP_STATUS_LABELS: Record<HostedToolStepState, string> = {
  running: '执行中', stopped: '已停止', completed: '完成', failed: '失败',
};
/** The broker status that matches how the host settled an attempt with no broker record. */
const HOSTED_TASK_STATUS: Record<HostedTurn['state'], AssistantTaskStatus> = {
  accepted: 'running', running: 'running', stopping: 'running', 'stop-failed': 'running',
  succeeded: 'completed', failed: 'failed', cancelled: 'cancelled', interrupted: 'interrupted',
};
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

function fileActionErrorMessage(error: unknown, operation: 'open' | 'reveal', chatLink = false): string {
  const code = error instanceof Error ? error.message : error;
  switch (code) {
    case 'result-out-of-scope':
      return '文件超出允许打开和定位的范围。';
    case 'private-app-data':
    case 'forbidden-path':
    case 'symlink-not-supported':
    case 'hard-link-not-supported':
      return '此文件路径受保护，无法打开或定位。';
    case 'invalid-path':
      return '文件路径无效。';
    case 'symlink-or-invalid-directory':
      return '文件路径无效或包含不支持的链接。';
    case 'os-permission-denied':
      return '当前系统用户没有访问此文件的权限。';
    case 'unsupported-file-type':
      if (chatLink && operation === 'open') {
        return `此文件类型不支持直接打开。右键可选择「${chatFileRevealLabel()}」。`;
      }
      return '此文件类型不支持打开或定位。';
    case 'file-not-found':
    case 'not-found':
      return '文件已不存在，可能已移动或删除。';
    case 'open-failed':
      if (chatLink && operation === 'open') {
        return `系统未能打开文件。右键可选择「${chatFileRevealLabel()}」。`;
      }
      return operation === 'open' ? '系统未能打开文件，请重试。' : '系统未能定位文件，请重试。';
    default:
      return operation === 'open' ? '文件未能打开，请重试。' : '文件未能定位，请重试。';
  }
}

function pathName(path: string): string {
  return path.split(/[\\/]/u).filter(Boolean).pop() ?? path;
}

export interface PetChatAssistantControllerOptions {
  client?: AssistantClient;
  suiteId?: string;
  companionName: string;
  onOpenSpace: (identity: { suiteId: string; companionName: string; binding?: AssistantWorkspaceBinding }) => Promise<void>;
  onResourceSelected: (path: string) => void;
  onStatusChange?: (status: AssistantTaskStatus | undefined) => void;
  onConversationStatusesChange?: (statuses: ReadonlyMap<string, AssistantTaskStatus>) => void;
  pollMs?: number;
  appTools?: AssistantAppToolExecutor;
  hostedRequestId?: (taskId: string) => string | undefined;
  onWorkspacePath?: (path: string) => void;
  /** The hosted turns of a conversation, newest last. An attempt with a recorded work process is shown in arrival order. */
  hostedTurns?: (conversationId: string) => readonly HostedTurn[] | undefined;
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
  let route: AssistantRoute | undefined;
  let routeKey = '';
  let capabilityRevision = 0;
  let capabilityChecking = false;
  let capabilityRechecking = false;
  let capability: AssistantCapability | undefined;
  let conversationId: string | undefined;
  let visibleTaskId: string | undefined;
  let messages: readonly PetChatMessage[] | undefined;
  let hostedConversation = false;
  const requestTurns = new Map<string, { conversationId: string; messageId: string }>();
  const pendingAttempts = new Map<string, string | null>();
  let observedWorkTaskIds = new Set<string>();
  let lastToolbarHtml = '';
  let lastActivityKey = '';
  let lastConversationStatusesKey = '[]';
  const boundControls = new WeakMap<Element, Set<string>>();
  let openFileMenuKey: string | undefined;
  let openFileMenuUp = false;
  let fileMenuDismiss: AbortController | undefined;
  let fileMenuDismissDocument: Document | undefined;
  const disclosures = new Map<string, boolean>();
  const appTools = options.appTools;
  let hostedList: readonly HostedTurn[] | undefined;
  let hostedAttempts = new Map<string, HostedTurn>();
  const hostedEvents = new WeakMap<HostedTurn, HostedWorkEvent[]>();

  /** The attempt a pet reply stands for, when the host recorded its work process. */
  function syncHostedAttempts(): Map<string, HostedTurn> {
    if (hostedConversation && conversationId) {
      const list = options.hostedTurns?.(conversationId);
      if (list !== hostedList) {
        hostedList = list;
        hostedAttempts = new Map((list ?? []).map((turn) => [turn.target.attemptId, turn]));
      }
    } else if (hostedList !== undefined) {
      hostedList = undefined;
      hostedAttempts = new Map();
    }
    return hostedAttempts;
  }

  function hostedAttempt(attemptId: string): HostedTurn | undefined {
    return syncHostedAttempts().get(attemptId);
  }

  function eventsOf(turn: HostedTurn | undefined): HostedWorkEvent[] {
    if (!turn) return [];
    let events = hostedEvents.get(turn);
    if (!events) hostedEvents.set(turn, (events = hostedWorkEvents(turn)));
    return events;
  }

  /** The pet replies that answer the user message at `index`, in order. */
  function repliesAfter(index: number): PetChatMessage[] {
    const replies: PetChatMessage[] = [];
    for (let cursor = index + 1; messages && cursor < messages.length && messages[cursor].role === 'pet'; cursor += 1) {
      replies.push(messages[cursor]);
    }
    return replies;
  }

  /** The broker record of an attempt, or what the host knows of it before the record arrives. */
  function hostedTask(turn: HostedTurn): AssistantTask {
    const recorded = turn.taskId
      ? snapshot?.tasks.find((task) => task.id === turn.taskId
        && task.suiteId === turn.target.suiteId
        && (task.attemptId ? task.attemptId === turn.target.attemptId : task.conversationId === turn.target.conversationId))
      : undefined;
    if (recorded) return recorded;
    return {
      id: turn.target.attemptId,
      suiteId: turn.target.suiteId,
      conversationId: turn.target.conversationId,
      messageId: turn.messageId,
      attemptId: turn.target.attemptId,
      title: '',
      status: HOSTED_TASK_STATUS[turn.state],
      startedAt: fromPersistedDate(turn.createdAt),
      finishedAt: null,
      operations: [],
    };
  }

  function taskBelongsToConversation(task: AssistantTask, targetConversationId = conversationId): boolean {
    const turn = task.conversationId ? task : requestTurns.get(task.id);
    return turn ? turn.conversationId === targetConversationId : targetConversationId === undefined;
  }

  function activeTask(): AssistantTask | undefined {
	    return snapshot?.tasks.find((task) => isAssistantTaskActive(task) && taskBelongsToConversation(task));
  }

  function visibleStatus(): AssistantTaskStatus | undefined {
    const task = activeTask();
    if (!task || !observedWorkTaskIds.has(task.id)) return undefined;
    const turn = task?.conversationId ? task : task && requestTurns.get(task.id);
    return (!messages && !turn) || turn?.conversationId === conversationId ? 'running' : undefined;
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
    let reply = index >= 0 ? messages?.[index + 1] : undefined;
    if (hostedConversation && reply?.role === 'pet' && messages) {
      for (let cursor = index + 2; messages[cursor]?.role === 'pet'; cursor += 1) reply = messages[cursor];
    }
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

  function commandHtml(command: string, focusKey: string): string {
    return `<pre class="pet-chat-assistant__command" tabindex="0" data-assistant-focus="${escapeHtml(focusKey)}" aria-label="命令内容"><code>${escapeHtml(command)}</code></pre>`;
  }

  function operationHtml(operation: AssistantOperation, status: AssistantTaskStatus, step?: { state: HostedToolStepState; seq: number }): string {
    const id = `operation-${operation.id}`;
    const view = presentAssistantOperation(operation, status);
    // A recorded step says how its call ended; the broker record alone cannot.
    const state = step?.state ?? view.state;
    const pending = state === 'running';
    const statusLabel = step ? STEP_STATUS_LABELS[state] : view.statusLabel;
      const body = `${view.details.map((detail) => `<p class="pet-chat-assistant__path">${escapeHtml(detail)}</p>`).join('')}${view.command ? commandHtml(view.command, `operation-command-${operation.id}`) : ''}${view.exitCode != null ? `<p class="pet-chat-assistant__path">退出码：${view.exitCode}</p>` : ''}${view.outputPath ? `<div class="pet-chat-assistant__output"><span>命令输出</span>${resultButtons(view.outputPath, operation.id)}</div>` : ''}${view.backupPath ? `<p class="pet-chat-assistant__path">原件备份：${escapeHtml(view.backupPath)}</p>` : ''}`;
      const line = `<span class="pet-chat-assistant__record-tool">${escapeHtml(view.label)}</span><span class="pet-chat-assistant__record-target" title="${escapeHtml(view.target)}">${escapeHtml(view.target)}</span><span class="pet-chat-assistant__record-status" data-ok="${pending ? 'pending' : state === 'stopped' ? 'stopped' : state === 'completed'}">${statusLabel}</span>`;
      const record = body
        ? `<details class="pet-chat-assistant__record-details" ${disclosureAttributes(id, pending)}><summary class="pet-chat-assistant__record-line" data-assistant-focus="${escapeHtml(id)}">${line}</summary><div class="pet-chat-assistant__record-paths">${body}</div></details>`
        : `<div class="pet-chat-assistant__record-line pet-chat-assistant__record-line--static" data-assistant-focus="${escapeHtml(id)}" tabindex="-1">${line}</div>`;
      return `<li data-assistant-operation="${escapeHtml(operation.id)}" data-operation-state="${state}"${step ? ` data-assistant-step="tool" data-assistant-seq="${step.seq}"` : ''}>${record}${view.notice ? `<p class="pet-chat-assistant__notice pet-chat-assistant__record-notice">${escapeHtml(view.notice)}</p>` : ''}</li>`;
  }

  function operationsHtml(operations: readonly AssistantOperation[], status: AssistantTaskStatus): string {
    return operations.length ? `<ol class="pet-chat-assistant__records" aria-label="执行记录">${operations.map((operation) => operationHtml(operation, status)).join('')}</ol>` : '';
  }

  /** One tool call as the host recorded it. Details come only from the broker operation bound to this call. */
  function toolStepHtml(step: HostedToolStep, task: AssistantTask, turn: HostedTurn): string {
    const state = hostedToolStepState(step, turn);
    const operation = step.operationId ? task.operations.find((candidate) => candidate.id === step.operationId) : undefined;
    if (operation) return operationHtml(operation, task.status, { state, seq: step.seq });
    return `<li data-assistant-step="tool" data-assistant-seq="${step.seq}" data-operation-state="${state}"><div class="pet-chat-assistant__record-line pet-chat-assistant__record-line--static" tabindex="-1"><span class="pet-chat-assistant__record-tool">${escapeHtml(TOOL_LABELS[step.name ?? ''] ?? '工具操作')}</span><span class="pet-chat-assistant__record-status" data-ok="${state === 'running' ? 'pending' : state === 'stopped' ? 'stopped' : state === 'completed'}">${STEP_STATUS_LABELS[state]}</span></div></li>`;
  }

  /** The attempt's work process in the order it arrived: reply text and tool calls as they came. */
  function orderedHtml(events: readonly HostedWorkEvent[], task: AssistantTask, turn: HostedTurn): string {
    const steps = events.map((event) => event.kind === 'reply'
      ? `<li data-assistant-step="reply" data-assistant-seq="${event.fragment.seq}" data-operation-state="reply"><p class="pet-chat-assistant__fragment">${escapeHtml(event.fragment.text)}</p></li>`
      : toolStepHtml(event.step, task, turn));
    return `<ol class="pet-chat-assistant__records pet-chat-assistant__records--ordered" aria-label="工作过程">${steps.join('')}</ol>`;
  }

  function executionIcon(status: AssistantTaskStatus): string {
    const path = status === 'completed' ? '<path d="m4 8 2.5 2.5L12 5"/>'
      : status === 'running' ? '<path d="M13 8a5 5 0 1 1-3-4.6"/>'
      : status === 'failed' ? '<path d="m5.5 5.5 5 5m-5 0 5-5"/><circle cx="8" cy="8" r="6"/>'
      : '<path d="M6 5v6m4-6v6"/><circle cx="8" cy="8" r="6"/>';
    return `<svg class="pet-chat-assistant__execution-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  }

  function toolSummary(tools: readonly string[], count: number, failures: number, fallback: string): string {
    const summary = tools.length === 1 ? `${tools[0]}${count > 1 ? ` · ${count} 次` : ''}`
      : count ? `${count} 次操作` : fallback;
    return failures ? `${summary} · ${failures} 项失败` : summary;
  }

  function executionSummary(task: AssistantTask, ordered?: { events: readonly HostedWorkEvent[]; turn: HostedTurn }): string {
    if (ordered && !task.operations.length) {
      const steps = ordered.events.flatMap((event) => event.kind === 'tool' ? [event.step] : []);
      const tools = [...new Set(steps.map((step) => TOOL_LABELS[step.name ?? ''] ?? '工具操作'))];
      return toolSummary(tools, steps.length, steps.filter((step) => hostedToolStepState(step, ordered.turn) === 'failed').length, '工具操作');
    }
    const tools = [...new Set(task.operations.map((operation) => TOOL_LABELS[operation.tool] ?? '工具操作'))];
    return toolSummary(tools, task.operations.length, task.operations.filter(isAssistantOperationFailure).length,
      task.hostRequest ? TOOL_LABELS[task.hostRequest.tool] ?? '应用操作' : '工具操作');
  }

  function taskHtml(task: AssistantTask, readOnly = false, ordered?: { events: readonly HostedWorkEvent[]; turn: HostedTurn; replyText: string }): string {
    const id = `task-${task.id}`;
    const active = isAssistantTaskActive(task);
    const status = active ? 'running' : task.status;
    const ended = task.status === 'cancelled' || task.status === 'interrupted';
    // An ended attempt whose reply bubble says nothing beyond its process keeps the process open.
    const open = active || task.status === 'failed' || Boolean(ordered && !active && !ordered.replyText.trim());
    const body = `${ordered ? orderedHtml(ordered.events, task, ordered.turn) : operationsHtml(task.operations, task.status)}${ended ? '<p class="pet-chat-assistant__notice">已完成的修改与成果保留；不会自动继续。</p>' : ''}${ordered?.turn.detail === 'result-unconfirmed' ? '<p class="pet-chat-assistant__notice">有一步没有留下结果，继续之前请先核实。</p>' : ''}`;
    const heading = `${executionIcon(status)}<span class="pet-chat-assistant__execution-label" role="status">${STATUS_LABELS[status]}</span><span class="pet-chat-assistant__execution-meta">${escapeHtml(executionSummary(task, ordered))}</span>${task.finishedAt && task.finishedAt >= task.startedAt ? `<span class="pet-chat-assistant__duration">${formatDuration(task.finishedAt - task.startedAt)}</span>` : ''}`;
    const execution = body
      ? `<details class="pet-ui-disclosure pet-chat-assistant__execution" ${disclosureAttributes(id, open)}><summary class="pet-ui-disclosure__summary pet-chat-assistant__execution-summary" data-assistant-focus="${escapeHtml(id)}">${heading}</summary><div class="pet-chat-assistant__execution-body">${body}</div></details>`
      : `<div class="pet-chat-assistant__execution pet-chat-assistant__execution-summary pet-chat-assistant__execution-summary--static" data-assistant-focus="${escapeHtml(id)}" tabindex="-1">${heading}</div>`;
    // 停止统一由 composer 的停止按钮负责（取消回复并停止任务），工作过程不单独放停止。
    return `<section class="pet-chat-assistant__task" data-assistant-task="${escapeHtml(task.id)}" data-assistant-task-status="${status}" aria-label="工作过程">${readOnly ? '<p class="pet-chat-assistant__notice">来源对话的工作记录</p>' : ''}
      ${execution}
    </section>`;
  }

  function formatDuration(ms: number): string {
    const seconds = Math.max(1, Math.round(ms / 1000));
    return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  }

  /** A hosted attempt's recorded work process, shown right before its own reply. */
  function hostedWork(reply: PetChatMessage): string | undefined {
    const turn = hostedAttempt(reply.id);
    const events = eventsOf(turn);
    if (!turn || !events.length) return undefined;
    const task = hostedTask(turn);
    // A fork shows the work of the conversation it copied the reply from.
    return taskHtml(task, Boolean(reply.origin && task.conversationId !== conversationId), { events, turn, replyText: reply.text });
  }

  function activityHtml(messageId?: string): string {
    const message = messageId ? messages?.find((candidate) => candidate.id === messageId) : undefined;
    let card = '';
    if (message?.role === 'pet') {
      // Each attempt's process sits before its own reply, so a retry never shows another attempt's work.
      card = hostedWork(message) ?? '';
    } else {
      // Work the host recorded is shown with the attempt's reply, not gathered after the request.
      const index = message ? messages?.indexOf(message) ?? -1 : -1;
      const recorded = message?.role === 'user' && index >= 0 && repliesAfter(index).some((reply) => eventsOf(hostedAttempt(reply.id)).length > 0);
      const task = recorded ? undefined : messageId ? taskForMessage(messageId) : currentTask();
      if (task) card = taskHtml(task, Boolean(messageId && message?.origin && task.conversationId !== conversationId));
    }
    // 无消息锚点的独立槽只保留错误恢复和工作过程，不猜测旧任务的回复归属。
    return `<div class="pet-chat-assistant__activity" data-chat-assistant-activity="${escapeHtml(messageId ?? '')}">${!messageId && error ? `<div class="pet-chat-assistant__error" role="status"><span>${escapeHtml(error)}</span><button class="pet-ui-button pet-ui-button--ghost" data-assistant-retry data-assistant-focus="retry" type="button">重试</button></div>` : ''}${card}</div>`;
  }

  function activityKey(): string {
    const hosted = hostedConversation
      ? [...syncHostedAttempts().values()].map((turn) => [turn.target.attemptId, turn.state, turn.detail, turn.taskId, turn.events])
      : null;
    return JSON.stringify([snapshot?.tasks, [...requestTurns], conversationId, messages?.map(({ id, createdAt, metadata, origin }) => [id, createdAt, metadata?.workRequestId, origin]), [...pendingAttempts], pendingAction, error, hosted]);
  }

  function collectConversationStatuses(): Map<string, AssistantTaskStatus> {
    const statuses = new Map<string, AssistantTaskStatus>();
    for (const task of snapshot?.tasks ?? []) {
      if (!isAssistantTaskActive(task) || !observedWorkTaskIds.has(task.id)) continue;
      const turn = task.conversationId ? task : requestTurns.get(task.id);
      const targetConversationId = turn?.conversationId;
      if (!targetConversationId) continue;
      statuses.set(targetConversationId, 'running');
    }
    return statuses;
  }

  function renderSlots(): void {
    if (disposed) return;
    if (root) {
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
        if (follow && scroller) {
          scroller.style.scrollBehavior = 'auto';
          scroller.scrollTop = scroller.scrollHeight;
          scroller.style.removeProperty('scroll-behavior');
        }
        lastActivityKey = nextActivityKey;
      }
      bindSlots();
    }
    options.onStatusChange?.(visibleStatus());
    if (options.onConversationStatusesChange) {
      const conversationStatuses = collectConversationStatuses();
      const nextKey = JSON.stringify([...conversationStatuses.entries()].sort(([a], [b]) => a.localeCompare(b)));
      if (nextKey !== lastConversationStatusesKey) {
        lastConversationStatusesKey = nextKey;
        options.onConversationStatusesChange(conversationStatuses);
      }
    }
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
      // Preserve observed work while a host request resolves. Ordinary model turns
      // without tool operations stay out of the work timeline.
      observedWorkTaskIds = new Set(next.tasks
        .filter((task) => task.hostRequest || task.operations.length > 0 || observedWorkTaskIds.has(task.id))
        .map((task) => task.id));
	      const running = next.tasks.find((task) => isAssistantTaskActive(task) && taskBelongsToConversation(task));
      if (running) visibleTaskId = observedWorkTaskIds.has(running.id) ? running.id : undefined;
      // Snapshots are newest first; a quick ordinary reply may finish between polls.
      else if (next.tasks[0] && !observedWorkTaskIds.has(next.tasks[0].id)) visibleTaskId = undefined;
      // A host request can outlive the selected conversation; its executor
      // deduplicates all observations by request ID.
      if (appTools) {
        for (const task of next.tasks.filter(isAssistantTaskActive)) {
          const request = scopedHostRequest(task);
          if (request) void appTools.observe(request);
        }
      }
      if (!actionError) error = '';
    } catch {
      if (disposed || epoch !== generation || revision !== readRevision) return;
      if (!actionError) error = '暂时无法读取助理空间，请重试。';
    } finally {
      if (!disposed && epoch === generation && revision === readRevision) {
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

  async function action(run: (currentSuite: string) => Promise<void>, message: string | ((error: unknown) => string)): Promise<void> {
    if (!client || !suiteId || disposed || pendingAction) return;
    const epoch = generation;
    const currentSuite = suiteId;
    const currentConversation = conversationId;
    pendingAction = true;
    error = '';
    actionError = false;
    renderSlots();
    try {
      await run(currentSuite);
      if (disposed || epoch !== generation) return;
      await refresh();
    } catch (cause) {
      if (disposed || epoch !== generation || currentConversation !== conversationId) return;
      error = typeof message === 'string' ? message : message(cause);
      actionError = true;
    } finally {
      if (!disposed && epoch === generation) { pendingAction = false; renderSlots(); }
    }
  }

  /** Runs one host-request action against the current snapshot's request. */
  function scopedHostRequest(task: AssistantTask): AssistantHostRequest | undefined {
    const request = task.hostRequest;
    if (!request) return undefined;
    if (!task.attemptId) return request;
    if (!task.conversationId || options.hostedRequestId?.(task.id) !== request.id) return undefined;
    return { ...request, target: { suiteId: task.suiteId, conversationId: task.conversationId, attemptId: task.attemptId } };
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
      await options.onOpenSpace({
        suiteId,
        companionName,
        ...(snapshot?.workspaceBinding ? { binding: snapshot.workspaceBinding } : {}),
      });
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
    listen(root.querySelector('[data-assistant-retry]'), 'click', () => {
      if (spaceOpenFailed) void openSpace();
      else { actionError = false; void refresh(); }
    });
    listen(root.querySelector('[data-assistant-recheck-capability]'), 'click', () => { void checkCapability(true); });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-open], [data-assistant-reveal]').forEach((button) => {
      listen(button, 'click', () => {
        const path = button.dataset.assistantOpen;
        if (path) void action((id) => client!.openResult(id, path), (cause) => fileActionErrorMessage(cause, 'open'));
        else void action((id) => client!.revealResult(id, button.dataset.assistantReveal!), (cause) => fileActionErrorMessage(cause, 'reveal'));
      });
    });
    bindFileMenus();
  }

  async function stopSuite(id: string, knownSnapshot?: AssistantSnapshot): Promise<void> {
    if (!client) return;
    const latest = await client.snapshot(id).catch(() => knownSnapshot);
    const tasks = latest?.tasks.filter((task) => isAssistantTaskActive(task) && !task.attemptId) ?? [];
    const results = await Promise.allSettled(tasks.map((task) => client.stopTask(id, task.id)));
    if (results.some((result) => result.status === 'rejected')) {
      // Reply cancellation may already have completed the same native stop.
      const afterStop = await client.snapshot(id);
      if (afterStop.tasks.some((task) => isAssistantTaskActive(task) && tasks.some((stopped) => stopped.id === task.id))) throw new Error('Task is still active');
    }
  }

  async function stopActive(): Promise<void> {
	    const targetConversationId = conversationId;
	    await action(async (id) => {
	      if (!client || !targetConversationId) return;
	      const latest = await client.snapshot(id).catch(() => snapshot);
	      const tasks = latest?.tasks.filter((task) => {
	        if (!isAssistantTaskActive(task)) return false;
	        const turn = task.conversationId ? task : requestTurns.get(task.id);
	        return turn?.conversationId === targetConversationId;
	      }) ?? [];
	      const results = await Promise.allSettled(tasks.map((task) => client.stopTask(id, task.id)));
	      if (results.some((result) => result.status === 'rejected')) {
	        const afterStop = await client.snapshot(id);
	        if (afterStop.tasks.some((task) => isAssistantTaskActive(task) && tasks.some((stopped) => stopped.id === task.id))) {
	          throw new Error('Task is still active');
	        }
	      }
	    }, '停止请求未能送达，请重试。');
  }

  async function stopActiveForConversation(targetConversationId: string): Promise<void> {
    await action(async (id) => {
      if (!client) return;
      const latest = await client.snapshot(id).catch(() => snapshot);
      const tasks = latest?.tasks.filter((task) => {
        if (!isAssistantTaskActive(task)) return false;
        const turn = task.conversationId ? task : requestTurns.get(task.id);
        return turn?.conversationId === targetConversationId;
      }) ?? [];
      const results = await Promise.allSettled(tasks.map((task) => client.stopTask(id, task.id)));
      if (results.some((result) => result.status === 'rejected')) {
        const afterStop = await client.snapshot(id);
        if (afterStop.tasks.some((task) => isAssistantTaskActive(task) && tasks.some((stopped) => stopped.id === task.id))) {
          throw new Error('Task is still active');
        }
      }
    }, '停止请求未能送达，请重试。');
  }

  function hasActiveTaskForConversation(targetConversationId: string): boolean {
    return Boolean(snapshot?.tasks.some((task) => isAssistantTaskActive(task) && taskBelongsToConversation(task, targetConversationId)));
  }

  async function confirmStopForConversation(targetConversationId: string): Promise<void> {
    if (!client || !suiteId || disposed) return;
    const targetSuiteId = suiteId;
    const latest = await client.snapshot(targetSuiteId);
    const tasks = latest.tasks.filter((task) => {
      if (!isAssistantTaskActive(task)) return false;
      const turn = task.conversationId ? task : requestTurns.get(task.id);
      return turn?.conversationId === targetConversationId;
    });
    if (tasks.length === 0) return;
    const results = await Promise.allSettled(tasks.map((task) => client.stopTask(targetSuiteId, task.id)));
    const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (rejected.length > 0) {
      if (rejected.some((result) => String(result.reason).includes('request-stop-timeout'))) {
        throw new Error('request-stop-timeout');
      }
      const afterStop = await client.snapshot(targetSuiteId);
      if (afterStop.tasks.some((task) => isAssistantTaskActive(task) && tasks.some((stopped) => stopped.id === task.id))) {
        throw new Error('Task is still active');
      }
    }
    if (!disposed && suiteId === targetSuiteId) {
      void refresh();
    }
  }

  return {
    toolbarHtml,
    capabilityHtml,
    activityHtml,
    canChooseResource: () => Boolean(client && suiteId && !disposed && !pendingAction),
    chooseResource(kind: 'file' | 'directory') {
      const epoch = generation;
      return action(async () => {
        const path = await client!.chooseResource(kind);
        if (path && !disposed && epoch === generation) options.onResourceSelected(path);
      }, '暂时无法选择资料，请重试。');
    },
    getStatus: visibleStatus,
    hasActiveTaskForConversation,
    confirmStopForConversation,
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
    },
    refresh,
    rememberDisclosures,
    /** The recorded work process of a hosted attempt, to place right before its reply. */
    beforeMessageHtml(messageId: string) {
      const message = messages?.find((candidate) => candidate.id === messageId);
      return message?.role === 'pet' && eventsOf(hostedAttempt(messageId)).length ? activityHtml(messageId) : '';
    },
    hasWork(messageId: string) {
      const index = messages?.findIndex((message) => message.id === messageId) ?? -1;
      return Boolean(taskForMessage(messageId))
        || (index >= 0 && repliesAfter(index).some((reply) => eventsOf(hostedAttempt(reply.id)).length > 0));
    },
    openChatFileLink(path: string) {
      return action((id) => client!.openResult(id, path, { chatLink: true }), (cause) => fileActionErrorMessage(cause, 'open', true));
    },
    revealChatFileLink(path: string) {
      return action((id) => client!.revealResult(id, path, { chatLink: true }), (cause) => fileActionErrorMessage(cause, 'reveal'));
    },
    beginAttempt(messageId: string) {
      pendingAttempts.set(`${conversationId}/${messageId}`, null);
      renderSlots();
    },
    registerRequest(requestId: string, origin: { conversationId: string; messageId: string }) {
      requestTurns.set(requestId, origin);
      pendingAttempts.set(`${origin.conversationId}/${origin.messageId}`, requestId);
      renderSlots();
    },
    setConversation(nextId: string, nextMessages?: readonly PetChatMessage[], nextIsHosted = false) {
      messages = nextMessages;
      hostedConversation = nextIsHosted;
      if (conversationId !== nextId) {
        conversationId = nextId;
        visibleTaskId = undefined;
        if (actionError) error = '';
        actionError = false;
        spaceOpenFailed = false;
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
    stopActiveForConversation,
    setIdentity(next: { suiteId?: string; name: string }) {
      if (disposed) return;
      companionName = next.name;
      if (next.suiteId !== suiteId) {
        generation += 1;
        readRevision += 1;
        clearTimeout(pollTimer);
        openFileMenuKey = undefined;
        openFileMenuUp = false;
        suiteId = next.suiteId;
        snapshot = undefined;
        visibleTaskId = undefined;
        openingSpace = false;
        spaceOpenFailed = false; returnFocusToSpace = false;
        observedWorkTaskIds.clear();
        requestTurns.clear();
        hostedList = undefined;
        hostedAttempts = new Map();
        pendingAction = false;
        error = '';
        actionError = false;
        disclosures.clear();
        renderSlots();
        void refresh();
      } else renderSlots();
    },
    detach() {
      focusWindow?.removeEventListener('focus', restoreSpaceFocus);
      focusWindow = undefined;
      fileMenuDismiss?.abort();
      fileMenuDismiss = undefined;
      fileMenuDismissDocument = undefined;
      openFileMenuKey = undefined;
      openFileMenuUp = false;
      root = undefined;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      focusWindow?.removeEventListener('focus', restoreSpaceFocus);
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
