import { escapeHtml } from './chat-html';
import type { ConversationSessionStore } from './conversation-store';
import { hydrateConversationSessionSummary, type PetChatSession } from './pet-chat-session-state';

export const COMPANION_MESSAGES_PER_PAGE = 48;
export const COMPANION_DAYS_PER_PAGE = 30;

export async function readCompanionDates(store: ConversationSessionStore, suiteId: string, beforeDay?: string) {
	const page = await store.listSessions({ suiteId, kind: 'companion', beforeDay, limit: COMPANION_DAYS_PER_PAGE });
	const rows = page.filter((row) => row.suiteId === suiteId && row.companionDay && row.messageCount > 0)
		.map(hydrateConversationSessionSummary);
	return { rows, cursor: page.length === COMPANION_DAYS_PER_PAGE ? rows[rows.length - 1]?.companionDay : undefined };
}

export function dateDivider(row: PetChatSession): string {
	if (!row.companionDay || !row.messages.length) return '';
	const day = escapeHtml(row.companionDay);
	return `<time class="pet-chat-day" data-chat-day="${day}" datetime="${day}">${day}</time>`;
}

/** Keep authoritative tail metadata when prepending earlier pages. */
export function prependDayPage(earlier: PetChatSession, current: PetChatSession): PetChatSession {
	const seen = new Set(current.messages.map((message) => message.id));
	const prefix = earlier.messages.filter((message) => !seen.has(message.id));
	return { ...current, messages: [...prefix, ...current.messages] };
}

export function firstVisibleMessage(root: HTMLElement): { id: string; offset: number } | undefined {
	const scroller = root.querySelector<HTMLElement>('[data-chat-messages]');
	if (!scroller) return;
	const top = scroller.getBoundingClientRect().top;
	for (const message of scroller.querySelectorAll<HTMLElement>('article[data-chat-message-id]')) {
		const rect = message.getBoundingClientRect();
		if (rect.bottom > top) return { id: message.dataset.chatMessageId!, offset: rect.top - top };
	}
}

export function restoreVisibleMessage(root: HTMLElement, anchor: ReturnType<typeof firstVisibleMessage>): void {
	if (!anchor) return;
	const scroller = root.querySelector<HTMLElement>('[data-chat-messages]');
	const message = [...root.querySelectorAll<HTMLElement>('article[data-chat-message-id]')]
		.find((row) => row.dataset.chatMessageId === anchor.id);
	if (scroller && message) {
		scroller.style.scrollBehavior = 'auto';
		scroller.scrollTop += message.getBoundingClientRect().top - scroller.getBoundingClientRect().top - anchor.offset;
		scroller.style.removeProperty('scroll-behavior');
	}
}
