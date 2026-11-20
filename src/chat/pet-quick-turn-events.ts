import type { CompanionTurnOutcome } from './companion-turn-coordinator';
import {
	emitPetChatTransportEvent,
	listenToPetChatTransportEvent,
	type PetChatTransportEmit,
	type PetChatTransportEmitResult,
	type PetChatTransportListen,
	type PetChatTransportReceipt,
	type PetChatTransportWindowLabel,
} from './pet-chat-action-transport';

/**
 * ZP-2026-0076 Wave 3: quick turn terminal events.
 *
 * The quick input window emits one settled event per turn to the main pet
 * window. The payload is a low-sensitivity projection (stable message
 * identity + outcome + bounded summary) of the assistant message that is
 * already persisted in the conversation store; the desktop bubble is a
 * transient projection of chat history, never a second message record.
 */
export const PET_QUICK_TURN_SETTLED_EVENT = 'z-pet://chat/quick-turn-settled';
export const PET_QUICK_TURN_SETTLED_ACK_EVENT = 'z-pet://chat/quick-turn-settled-ack';

/** Bounded with the same limit as the desktop bubble summary. */
export const PET_QUICK_TURN_SUMMARY_MAX_LENGTH = 120;

export interface PetQuickTurnSettledPayload {
	sessionId: string;
	userMessageId: string;
	assistantMessageId: string | undefined;
	outcome: CompanionTurnOutcome;
	suiteId: string | undefined;
	summaryText: string | undefined;
	settledAt: number;
}

export interface EmitPetQuickTurnSettledOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	ackTimeoutMs?: number;
	createTransportId?: () => string;
	now?: () => Date;
	sourceWindow?: PetChatTransportWindowLabel;
	targetWindow?: PetChatTransportWindowLabel;
}

export interface ListenToPetQuickTurnSettledOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	now?: () => Date;
	onReceipt?: (receipt: PetChatTransportReceipt<PetQuickTurnSettledPayload>) => void;
}

export function truncateQuickTurnSummary(text: string | undefined, maxLength = PET_QUICK_TURN_SUMMARY_MAX_LENGTH): string | undefined {
	if (text === undefined) {
		return undefined;
	}
	const normalized = text.replace(/\s+/g, ' ').trim();
	if (!normalized) {
		return undefined;
	}
	return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}

export function emitPetQuickTurnSettled(
	payload: PetQuickTurnSettledPayload,
	options: EmitPetQuickTurnSettledOptions = {},
): Promise<PetChatTransportEmitResult> {
	return emitPetChatTransportEvent({
		eventName: PET_QUICK_TURN_SETTLED_EVENT,
		ackEventName: PET_QUICK_TURN_SETTLED_ACK_EVENT,
		payload: {
			...payload,
			summaryText: truncateQuickTurnSummary(payload.summaryText),
		},
		emit: options.emit,
		listen: options.listen,
		ackTimeoutMs: options.ackTimeoutMs,
		createTransportId: options.createTransportId,
		now: options.now,
		sourceWindow: options.sourceWindow ?? 'pet-quick-input',
		targetWindow: options.targetWindow,
	});
}

export function listenToPetQuickTurnSettled(
	handler: (payload: PetQuickTurnSettledPayload) => void,
	options: ListenToPetQuickTurnSettledOptions = {},
): Promise<() => void> {
	return listenToPetChatTransportEvent<PetQuickTurnSettledPayload>({
		eventName: PET_QUICK_TURN_SETTLED_EVENT,
		ackEventName: PET_QUICK_TURN_SETTLED_ACK_EVENT,
		handler,
		emit: options.emit,
		listen: options.listen,
		now: options.now,
		onReceipt: options.onReceipt,
		sourceWindows: ['pet-quick-input'],
	});
}

export function isPetQuickTurnSettledPayload(value: unknown): value is PetQuickTurnSettledPayload {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const candidate = value as Partial<PetQuickTurnSettledPayload>;
	return typeof candidate.sessionId === 'string'
		&& typeof candidate.userMessageId === 'string'
		&& (candidate.assistantMessageId === undefined || typeof candidate.assistantMessageId === 'string')
		&& (candidate.outcome === 'completed' || candidate.outcome === 'failed' || candidate.outcome === 'cancelled')
		&& (candidate.suiteId === undefined || typeof candidate.suiteId === 'string')
		&& (candidate.summaryText === undefined || typeof candidate.summaryText === 'string')
		&& typeof candidate.settledAt === 'number';
}
