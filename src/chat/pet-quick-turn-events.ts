import type { CompanionTurnOutcome } from './companion-turn-coordinator';
import {
	emitPetChatTransportEvent,
	isPetChatTransportAckTimeoutError,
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

/**
 * ZP-2026-0194: full chat turn settled events.
 *
 * The full chat window emits one event per successfully completed turn, and
 * only after the final assistant text is persisted while its window is still
 * collapsed. It shares the bounded projection and transport of quick turns but
 * keeps its own event name: the quick input direction stays limited to the
 * quick input window, and the main window can keep full chat bubbles out of
 * the quick reply expression pairing. Failed, cancelled and interrupted turns
 * never emit; the session row status remains their feedback.
 */
export const PET_CHAT_TURN_SETTLED_EVENT = 'z-pet://chat/turn-settled';
export const PET_CHAT_TURN_SETTLED_ACK_EVENT = 'z-pet://chat/turn-settled-ack';
const PET_CHAT_TURN_SOURCE_WINDOW: PetChatTransportWindowLabel = 'pet-chat';
const PET_QUICK_TURN_SOURCE_WINDOW: PetChatTransportWindowLabel = 'pet-quick-input';

export type PetChatTurnSettledPayload = Omit<PetQuickTurnSettledPayload, 'outcome'> & {
	outcome: 'completed';
};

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

export interface EmitPetChatTurnSettledOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	ackTimeoutMs?: number;
	createTransportId?: () => string;
	now?: () => Date;
}

export interface ListenToPetChatTurnSettledOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	now?: () => Date;
	onReceipt?: (receipt: PetChatTransportReceipt<PetChatTurnSettledPayload>) => void;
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
		sourceWindow: options.sourceWindow ?? PET_QUICK_TURN_SOURCE_WINDOW,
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
		handler: (payload) => handler(payload),
		emit: options.emit,
		listen: options.listen,
		now: options.now,
		onReceipt: options.onReceipt,
		sourceWindows: [PET_QUICK_TURN_SOURCE_WINDOW],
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

function emitChatTurnSettled(
	payload: PetChatTurnSettledPayload,
	options: EmitPetChatTurnSettledOptions,
): Promise<PetChatTransportEmitResult> {
	return emitPetChatTransportEvent({
		eventName: PET_CHAT_TURN_SETTLED_EVENT,
		ackEventName: PET_CHAT_TURN_SETTLED_ACK_EVENT,
		payload: {
			...payload,
			summaryText: truncateQuickTurnSummary(payload.summaryText),
		},
		emit: options.emit,
		listen: options.listen,
		ackTimeoutMs: options.ackTimeoutMs,
		createTransportId: options.createTransportId,
		now: options.now,
		sourceWindow: PET_CHAT_TURN_SOURCE_WINDOW,
	});
}

export async function emitPetChatTurnSettled(
	payload: PetChatTurnSettledPayload,
	options: EmitPetChatTurnSettledOptions = {},
): Promise<PetChatTransportEmitResult> {
	try {
		return await emitChatTurnSettled(payload, options);
	} catch (error) {
		// Only a missing ack deserves one more delivery: the first event may
		// still have reached the main window, whose dedup by session and
		// assistant message identity keeps a retry to a single bubble.
		if (!isPetChatTransportAckTimeoutError(error)) {
			throw error;
		}
	}
	return emitChatTurnSettled(payload, options);
}

export function listenToPetChatTurnSettled(
	handler: (payload: PetChatTurnSettledPayload) => void,
	options: ListenToPetChatTurnSettledOptions = {},
): Promise<() => void> {
	return listenToPetChatTransportEvent<PetChatTurnSettledPayload>({
		eventName: PET_CHAT_TURN_SETTLED_EVENT,
		ackEventName: PET_CHAT_TURN_SETTLED_ACK_EVENT,
		handler: (payload) => handler(payload),
		emit: options.emit,
		listen: options.listen,
		now: options.now,
		onReceipt: options.onReceipt,
		sourceWindows: [PET_CHAT_TURN_SOURCE_WINDOW],
	});
}

export function isPetChatTurnSettledPayload(value: unknown): value is PetChatTurnSettledPayload {
	return isPetQuickTurnSettledPayload(value) && value.outcome === 'completed';
}
