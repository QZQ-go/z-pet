import { ChevronDown, X } from 'lucide';
import { escapeHtml } from './chat-html';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';
import { getVisibleMessages } from './pet-chat-session-state';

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
