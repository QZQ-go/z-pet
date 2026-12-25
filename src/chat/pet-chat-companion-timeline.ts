import { escapeHtml } from './chat-html';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';

export const COMPANION_MESSAGES_PER_PAGE = 48;

/** `YYYY-MM-DD` of a message timestamp in the viewer's local calendar. */
export function localDateOf(timestamp: number): string {
	const date = new Date(timestamp);
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dateDivider(day: string): string {
	const escaped = escapeHtml(day);
	return `<time class="pet-chat-day" data-chat-day="${escaped}" datetime="${escaped}">${escaped}</time>`;
}

/**
 * The main chat spans days (ZP-2026-0225), so its timeline is one session:
 * a divider opens each local date the loaded messages cross.
 */
export function renderDatedTimeline(
	messages: readonly PetChatMessage[],
	render: (message: PetChatMessage) => string,
): string {
	let day: string | undefined;
	let html = '';
	for (const message of messages) {
		const next = localDateOf(message.createdAt);
		if (next !== day) {
			day = next;
			html += dateDivider(next);
		}
		html += render(message);
	}
	return html;
}

/** Keep authoritative tail metadata when prepending earlier pages. */
export function prependPage(earlier: PetChatSession, current: PetChatSession): PetChatSession {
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
