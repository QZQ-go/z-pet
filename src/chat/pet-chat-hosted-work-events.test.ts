import { describe, expect, it } from 'vitest';
import type { HostedTurn, HostedTurnEvent } from './hosted-chat';
import { hostedReplyText, hostedToolStepState, hostedWorkEvents } from './pet-chat-hosted-work-events';

const target = { conversationId: 'chat', suiteId: 'pet', attemptId: 'attempt' };
const turn = (events: HostedTurnEvent[], state: HostedTurn['state'] = 'running'): HostedTurn => ({
	target, submissionId: 'submit', messageId: 'message', message: '整理笔记', createdAt: '2026-12-19T00:00:00.000Z',
	state, taskId: 'task', projectionPending: false, events,
});
const step = (seq: number, outcome: 'succeeded' | 'failed' | 'cancelled' | null): HostedTurnEvent => ({
	kind: 'tool', seq, toolCallId: `call-${seq}`, name: 'bash', operationId: `operation-${seq}`, outcome, error: false,
});

describe('hosted work events', () => {
	it('lays the record out in the order the host assigned', () => {
		const events = hostedWorkEvents(turn([
			step(3, 'succeeded'),
			{ kind: 'reply', seq: 1, text: '我先看看目录。', prefix: 0 },
			{ kind: 'reply', seq: 2, text: '目录里有三个文件。', prefix: 2 },
		]));
		expect(events.map((event) => event.kind)).toEqual(['reply', 'reply', 'tool']);
	});

	it('drops a malformed entry and a second entry for a sequence', () => {
		const events = hostedWorkEvents(turn([
			{ kind: 'reply', seq: 2, text: '后来的一段。', prefix: 2 },
			{ kind: 'reply', seq: 1, text: '先来的一段。', prefix: 0 },
			// A stale or repeated snapshot tries to replace and to append.
			{ kind: 'reply', seq: 1, text: '重复的一段。', prefix: 0 },
			{ kind: 'tool', seq: 9 } as unknown as HostedTurnEvent,
			{ kind: 'reasoning', seq: 10, text: 'hidden' } as unknown as HostedTurnEvent,
		]));
		expect(events.map((event) => event.kind === 'reply' ? event.fragment.text : event.step.seq)).toEqual(['先来的一段。', '后来的一段。']);
	});

	it('keeps only the reply after the last tool call in the bubble', () => {
		const events: HostedTurnEvent[] = [
			{ kind: 'reply', seq: 1, text: '我先看看目录。', prefix: 0 },
			step(2, 'succeeded'),
			{ kind: 'reply', seq: 3, text: '目录里有三个文件。', prefix: 2 },
			step(4, 'succeeded'),
		];
		const streamed = '我先看看目录。\n\n目录里有三个文件。\n\n读完了，一共三件事。';
		const live = { ...turn(events), liveReply: streamed };
		expect(hostedReplyText(live, undefined)).toBe('读完了，一共三件事。');
		// The display index keeps the whole text for an attempt that did not finish.
		const interrupted = { ...turn(events, 'interrupted') };
		expect(hostedReplyText(interrupted, streamed)).toBe('读完了，一共三件事。');
		// A finished attempt holds only its last reply there.
		expect(hostedReplyText(turn(events, 'succeeded'), '读完了，一共三件事。')).toBe('读完了，一共三件事。');
	});

	it('leaves the reply alone when no tool call came before it', () => {
		const plain = { ...turn([]), liveReply: '今天也想陪着你。' };
		expect(hostedReplyText(plain, '旧文本')).toBe('今天也想陪着你。');
		const saved = { ...turn([{ kind: 'reply', seq: 1, text: '只剩前半句。', prefix: 0 }]), state: 'interrupted' as const };
		expect(hostedReplyText(saved, '只剩前半句。')).toBe('');
	});

	it('shows a step without a result as running only while its attempt runs', () => {
		const open = { seq: 1, toolCallId: 'call-1', error: false };
		expect(hostedToolStepState(open, turn([], 'running'))).toBe('running');
		expect(hostedToolStepState(open, turn([], 'stopping'))).toBe('running');
		expect(hostedToolStepState(open, turn([], 'cancelled'))).toBe('stopped');
		expect(hostedToolStepState(open, turn([], 'interrupted'))).toBe('stopped');
		expect(hostedToolStepState(open, undefined)).toBe('stopped');
		expect(hostedToolStepState({ ...open, outcome: 'succeeded' }, turn([], 'interrupted'))).toBe('completed');
		expect(hostedToolStepState({ ...open, outcome: 'failed' }, turn([], 'running'))).toBe('failed');
		expect(hostedToolStepState({ ...open, outcome: 'cancelled' }, turn([], 'cancelled'))).toBe('stopped');
	});
});
