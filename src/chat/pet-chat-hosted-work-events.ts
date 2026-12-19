import { isHostedTurnActive, type HostedToolOutcome, type HostedTurn } from './hosted-chat';

export interface HostedReplyFragment {
	seq: number;
	text: string;
	prefix: number;
}

export interface HostedToolStep {
	seq: number;
	toolCallId: string;
	name?: string | null;
	operationId?: string | null;
	executionId?: string | null;
	outcome?: HostedToolOutcome | null;
	error: boolean;
}

export type HostedWorkEvent =
	| { kind: 'reply'; fragment: HostedReplyFragment }
	| { kind: 'tool'; step: HostedToolStep };

/** The same vocabulary the operation records use. */
export type HostedToolStepState = 'running' | 'stopped' | 'completed' | 'failed';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function sequence(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function optionalText(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

function outcome(value: unknown): HostedToolOutcome | null {
	return value === 'succeeded' || value === 'failed' || value === 'cancelled' ? value : null;
}

function eventSequence(event: HostedWorkEvent): number {
	return event.kind === 'reply' ? event.fragment.seq : event.step.seq;
}

/**
 * The attempt's work process in the order the host recorded it. A malformed
 * entry and a second entry for a sequence are dropped, so a repeated or stale
 * snapshot can neither append to nor reorder what is shown.
 */
export function hostedWorkEvents(turn: Pick<HostedTurn, 'events'> | undefined): HostedWorkEvent[] {
	const bySequence = new Map<number, HostedWorkEvent>();
	for (const entry of turn?.events ?? []) {
		if (!isRecord(entry)) continue;
		const seq = sequence(entry.seq);
		if (seq === undefined || bySequence.has(seq)) continue;
		if (entry.kind === 'reply' && typeof entry.text === 'string') {
			bySequence.set(seq, {
				kind: 'reply',
				fragment: { seq, text: entry.text, prefix: typeof entry.prefix === 'number' && entry.prefix >= 0 ? entry.prefix : 0 },
			});
		} else if (entry.kind === 'tool' && typeof entry.toolCallId === 'string') {
			bySequence.set(seq, {
				kind: 'tool',
				step: {
					seq,
					toolCallId: entry.toolCallId,
					name: optionalText(entry.name),
					operationId: optionalText(entry.operationId),
					executionId: optionalText(entry.executionId),
					outcome: outcome(entry.outcome),
					error: entry.error === true,
				},
			});
		}
	}
	return [...bySequence.values()].sort((left, right) => eventSequence(left) - eventSequence(right));
}

/**
 * The reply the pet gives after its last tool call. The reply text that came
 * before a tool call belongs to the work process above, so it is left out of
 * the bubble. `persistedText` is the display index's reply row: a finished
 * attempt holds only this last step there, any other attempt the whole reply.
 */
export function hostedReplyText(turn: HostedTurn, persistedText: string | undefined): string {
	const fallback = persistedText ?? turn.reply ?? '';
	if (turn.state === 'succeeded') return fallback;
	const accumulated = turn.liveReply ?? fallback;
	let consumed = 0;
	for (const event of hostedWorkEvents(turn)) {
		if (event.kind === 'reply') consumed += event.fragment.prefix + event.fragment.text.length;
	}
	if (!consumed) return accumulated;
	// The worker separates two model steps with one blank line, which belongs to neither.
	const tail = accumulated.slice(Math.min(consumed, accumulated.length));
	return tail.startsWith('\n\n') ? tail.slice(2) : tail;
}

/** A step without a result is only running while its attempt is. */
export function hostedToolStepState(step: HostedToolStep, turn: HostedTurn | undefined): HostedToolStepState {
	if (step.outcome === 'succeeded') return 'completed';
	if (step.outcome === 'failed') return 'failed';
	if (step.outcome === 'cancelled') return 'stopped';
	return isHostedTurnActive(turn) ? 'running' : 'stopped';
}
