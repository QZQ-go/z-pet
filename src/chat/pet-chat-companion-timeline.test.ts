import { describe, expect, it } from 'vitest';
import { dateDivider, localDateOf, prependPage, renderDatedTimeline } from './pet-chat-companion-timeline';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';

const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0, 0).getTime();

function message(id: string, createdAt: number, sequence: number): PetChatMessage {
	return { id, role: 'user', text: id, includeInAiHistory: true, createdAt, sequence };
}

describe('main chat timeline (ZP-2026-0225)', () => {
	it('names the local calendar date of a message', () => {
		expect(localDateOf(at(25, 0))).toBe('2026-12-25');
		expect(localDateOf(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05');
	});

	it('opens every local date the loaded messages cross with one divider', () => {
		const messages = [
			message('a', at(23, 9), 0),
			message('b', at(23, 22), 1),
			message('c', at(24, 0), 2),
			message('d', at(25, 8), 3),
		];
		const html = renderDatedTimeline(messages, (row) => `<p>${row.id}</p>`);
		expect(html).toBe(
			dateDivider('2026-12-23') + '<p>a</p><p>b</p>'
			+ dateDivider('2026-12-24') + '<p>c</p>'
			+ dateDivider('2026-12-25') + '<p>d</p>',
		);
		expect(html.match(/data-chat-day=/g)).toHaveLength(3);
		expect(renderDatedTimeline([], () => '<p></p>')).toBe('');
	});

	it('escapes nothing into the divider attributes and keeps the datetime machine-readable', () => {
		const divider = dateDivider('2026-12-24');
		expect(divider).toContain('datetime="2026-12-24"');
		expect(divider).toContain('>2026-12-24</time>');
	});

	it('prepends an earlier page without duplicating the tail', () => {
		const current = { id: 'main', messages: [message('c', at(24, 0), 2), message('d', at(25, 8), 3)] } as PetChatSession;
		const earlier = { id: 'main', messages: [message('a', at(23, 9), 0), message('b', at(23, 22), 1), message('c', at(24, 0), 2)] } as PetChatSession;
		const merged = prependPage(earlier, current);
		expect(merged.messages.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd']);
		expect(merged.id).toBe('main');
	});
});
