import { ChevronDown, X } from 'lucide';
import { escapeHtml } from './chat-html';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';
import { getCurrentMessageId, getVisibleMessages } from './pet-chat-session-state';

export function getLatestContextBudgetMessage(session: PetChatSession): PetChatMessage | undefined {
	const messages = getVisibleMessages(session);
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		if (messages[index].role === 'user' && messages[index].includeInAiHistory) return messages[index];
	}
	return undefined;
}

/**
 * 提示位于消息区 `role="log"` / `aria-live="polite"` 内，插入一次由该区域播报一次；
 * 这里不再嵌套 `role="status"`，避免同一句话被播报两遍。
 */
export function renderContextBudgetFeedback(
	message: PetChatMessage | undefined,
	options: { expanded: boolean; dismissed: boolean },
): string {
	const budget = message?.metadata?.contextBudget;
	if (!budget || budget === 'full') return '';
	const label = budget === 'summarized' ? '本轮已压缩较早内容'
		: budget === 'over-limit' ? '本轮超出上下文预算，未发送'
			: '本轮部分上下文未完整发送';
	const detail = budget === 'over-limit'
		? '这条消息连同必要的角色说明和规则超过了本轮的发送预算，模型没有收到请求。可以缩短消息、减少本轮引用的 Skill，或开始新对话后重试。'
		: budget === 'summarized'
			? '模型收到了当前消息、必要规则和较近的聊天内容。更早的内容以一段摘要加入本轮上下文，完整聊天记录仍保留在会话中。'
			: '模型收到了当前消息和能放入本轮预算的聊天内容。较早或可选的内容被省略，完整聊天记录仍保留在会话中。';
	const icon = (nodes: typeof X) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${nodes.map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${escapeHtml(String(value))}"`).join(' ')} />`).join('')}</svg>`;
	return `<div class="pet-chat-context-budget" data-chat-context-budget-notice data-chat-context-budget-kind="${escapeHtml(budget)}" data-chat-context-budget-dismissed="${options.dismissed}"${options.dismissed ? ' aria-hidden="true" inert' : ''}>
		<details data-chat-context-budget-details${options.expanded && !options.dismissed ? ' open' : ''}>
			<summary data-chat-context-budget-summary title="查看上下文提示">${label}${icon(ChevronDown)}</summary>
			<div class="pet-chat-context-budget__detail">${detail}</div>
		</details>
		<button class="pet-ui-icon-button pet-ui-icon-button--quiet" data-chat-context-budget-dismiss type="button" aria-label="忽略本轮上下文提示" title="忽略本轮上下文提示">${icon(X)}</button>
	</div>`;
}

export function createPetChatContextBudgetView(root: HTMLElement, getActiveSession: () => PetChatSession) {
  const dismissedContextBudgets = new Set<string>();
  const expandedContextBudgets = new Set<string>();

  function contextBudgetStateKey(sessionId: string, messageId: string): string {
    return `${sessionId}/${messageId}`;
  }

  function contextBudgetFeedbackOptions(session: PetChatSession, message: PetChatMessage): { dismissed: boolean; expanded: boolean } {
    const key = contextBudgetStateKey(session.id, message.id);
    return { dismissed: dismissedContextBudgets.has(key), expanded: expandedContextBudgets.has(key) };
  }

  /**
   * 插槽签名只在"该轮是最近有效用户轮次且实际发生裁剪或摘要"时非空。
   * 比较签名而不是重写整段 HTML，展开 / 忽略和流式回复都保持同一提示节点。
   */
  function contextBudgetSignature(session: PetChatSession, message: PetChatMessage): string {
    const budget = message.metadata?.contextBudget;
    if (!budget || budget === 'full') return '';
    // An older search page can end on a previous compaction. Only the
    // current turn should surface the one-time feedback.
    if (session.companionDay && session.currentMessageId !== getCurrentMessageId(session)) return '';
    if (getLatestContextBudgetMessage(session)?.id !== message.id) return '';
    const key = contextBudgetStateKey(session.id, message.id);
    return `${budget}:${dismissedContextBudgets.has(key) ? 'dismissed' : 'shown'}:${expandedContextBudgets.has(key) ? 'expanded' : 'collapsed'}`;
  }

  function contextBudgetSlotHtml(session: PetChatSession, message: PetChatMessage): string {
    const signature = contextBudgetSignature(session, message);
    const html = signature ? renderContextBudgetFeedback(message, contextBudgetFeedbackOptions(session, message)) : '';
    return `<div class="pet-chat-context-budget-slot" data-chat-context-budget-slot="${escapeHtml(message.id)}" data-chat-context-budget-signature="${signature}">${html}</div>`;
  }

  const boundContextBudgetControls = new WeakSet<Element>();

  function bindContextBudgetSlot(slot: HTMLElement): void {
    const key = contextBudgetStateKey(getActiveSession().id, slot.dataset.chatContextBudgetSlot ?? '');
    const details = slot.querySelector<HTMLDetailsElement>('[data-chat-context-budget-details]');
    if (details && !boundContextBudgetControls.has(details)) {
      boundContextBudgetControls.add(details);
      details.addEventListener('toggle', () => {
        if (details.open) expandedContextBudgets.add(key);
        else expandedContextBudgets.delete(key);
      });
      details.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !details.open) return;
        event.preventDefault();
        event.stopPropagation();
        details.open = false;
        details.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
      });
    }
    const dismiss = slot.querySelector<HTMLButtonElement>('[data-chat-context-budget-dismiss]');
    if (dismiss && !boundContextBudgetControls.has(dismiss)) {
      boundContextBudgetControls.add(dismiss);
      dismiss.addEventListener('click', () => {
        dismissedContextBudgets.add(key);
        expandedContextBudgets.delete(key);
        syncContextBudgetFeedback();
        root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.focus({ preventScroll: true });
      });
    }
  }

  function bindContextBudgetFeedback(): void {
    root.querySelectorAll<HTMLElement>('[data-chat-context-budget-slot]').forEach((slot) => bindContextBudgetSlot(slot));
  }

  /** 只更新对应轮次的插槽：贴底时继续跟随最新消息，回看历史时保留可见阅读锚点。 */
  function syncContextBudgetFeedback(): void {
    const session = getActiveSession();
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
    const scrollTop = messages?.scrollTop ?? 0;
    const shouldFollow = Boolean(messages && messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 48);
    let changed = false;
    root.querySelectorAll<HTMLElement>('[data-chat-context-budget-slot]').forEach((slot) => {
      const messageId = slot.dataset.chatContextBudgetSlot ?? '';
      const message = session.messages.find((candidate) => candidate.id === messageId && candidate.role === 'user');
      const signature = message ? contextBudgetSignature(session, message) : '';
      if (slot.dataset.chatContextBudgetSignature === signature) return;
      slot.dataset.chatContextBudgetSignature = signature;
      slot.innerHTML = message && signature ? renderContextBudgetFeedback(message, contextBudgetFeedbackOptions(session, message)) : '';
      bindContextBudgetSlot(slot);
      changed = true;
    });
    if (!changed || !messages) return;
    messages.style.scrollBehavior = 'auto';
    messages.scrollTop = shouldFollow ? messages.scrollHeight : scrollTop;
    messages.style.removeProperty('scroll-behavior');
  }

  return {
    renderSlot: contextBudgetSlotHtml,
    bind: bindContextBudgetFeedback,
    sync: syncContextBudgetFeedback,
  };
}
