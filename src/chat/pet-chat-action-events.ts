import { PET_QUICK_INPUT_WINDOW_LABEL } from '../shell/pet-quick-input-window';
import type { AiPetActionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiChatPresenceFeedbackSignal } from './pet-chat-presence-feedback-router';
import {
	emitPetChatTransportEvent,
	listenToPetChatTransportEvent,
	PET_CHAT_WINDOW_LABEL,
	type PetChatTransportEmit,
	type PetChatTransportEmitResult,
	type PetChatTransportListen,
	type PetChatTransportReceipt,
	type PetChatTransportWindowLabel,
} from './pet-chat-action-transport';

export const PET_CHAT_ACTION_SUGGESTED_EVENT = 'z-pet://chat/pet-action-suggested';
export const PET_CHAT_PRESENCE_FEEDBACK_EVENT = 'z-pet://chat/presence-feedback';
export const PET_CHAT_ACTION_SUGGESTED_ACK_EVENT = 'z-pet://chat/pet-action-suggested-ack';
export const PET_CHAT_PRESENCE_FEEDBACK_ACK_EVENT = 'z-pet://chat/presence-feedback-ack';

export interface EmitPetChatActionSuggestedOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	ackTimeoutMs?: number;
	createTransportId?: () => string;
	now?: () => Date;
	sourceWindow?: PetChatTransportWindowLabel;
	targetWindow?: PetChatTransportWindowLabel;
}

export interface EmitPetChatPresenceFeedbackOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	ackTimeoutMs?: number;
	createTransportId?: () => string;
	now?: () => Date;
	sourceWindow?: PetChatTransportWindowLabel;
	targetWindow?: PetChatTransportWindowLabel;
}

export interface ListenToPetChatActionSuggestionsOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	now?: () => Date;
	onReceipt?: (receipt: PetChatTransportReceipt<AiPetActionSuggestedEvent>) => void;
}

export type PetChatActionSuggestionHandler = (
	event: AiPetActionSuggestedEvent | unknown,
	receipt?: PetChatTransportReceipt<AiPetActionSuggestedEvent>,
) => void;

export type PetChatPresenceFeedbackHandler = (
	event: AiChatPresenceFeedbackSignal | unknown,
	receipt?: PetChatTransportReceipt<AiChatPresenceFeedbackSignal>,
) => void;

export interface ListenToPetChatPresenceFeedbackOptions {
	emit?: PetChatTransportEmit;
	listen?: PetChatTransportListen;
	now?: () => Date;
	onReceipt?: (receipt: PetChatTransportReceipt<AiChatPresenceFeedbackSignal>) => void;
}

export function emitPetChatActionSuggested(
	event: AiPetActionSuggestedEvent,
	options: EmitPetChatActionSuggestedOptions = {},
): Promise<PetChatTransportEmitResult> {
	return emitPetChatTransportEvent({
		eventName: PET_CHAT_ACTION_SUGGESTED_EVENT,
		ackEventName: PET_CHAT_ACTION_SUGGESTED_ACK_EVENT,
		payload: event,
		emit: options.emit,
		listen: options.listen,
		ackTimeoutMs: options.ackTimeoutMs,
		createTransportId: options.createTransportId,
		now: options.now,
		sourceWindow: options.sourceWindow,
		targetWindow: options.targetWindow,
	});
}

export function emitPetChatPresenceFeedback(
	event: AiChatPresenceFeedbackSignal,
	options: EmitPetChatPresenceFeedbackOptions = {},
): Promise<PetChatTransportEmitResult> {
	return emitPetChatTransportEvent({
		eventName: PET_CHAT_PRESENCE_FEEDBACK_EVENT,
		ackEventName: PET_CHAT_PRESENCE_FEEDBACK_ACK_EVENT,
		payload: event,
		emit: options.emit,
		listen: options.listen,
		ackTimeoutMs: options.ackTimeoutMs,
		createTransportId: options.createTransportId,
		now: options.now,
		sourceWindow: options.sourceWindow,
		targetWindow: options.targetWindow,
	});
}

export function listenToPetChatActionSuggestions(
	handler: PetChatActionSuggestionHandler,
	options: ListenToPetChatActionSuggestionsOptions = {},
): Promise<() => void> {
	return listenToPetChatTransportEvent<AiPetActionSuggestedEvent>({
		eventName: PET_CHAT_ACTION_SUGGESTED_EVENT,
		ackEventName: PET_CHAT_ACTION_SUGGESTED_ACK_EVENT,
		sourceWindows: [PET_CHAT_WINDOW_LABEL, PET_QUICK_INPUT_WINDOW_LABEL],
		handler,
		emit: options.emit,
		listen: options.listen,
		now: options.now,
		onReceipt: options.onReceipt,
	});
}

export function listenToPetChatPresenceFeedback(
	handler: PetChatPresenceFeedbackHandler,
	options: ListenToPetChatPresenceFeedbackOptions = {},
): Promise<() => void> {
	return listenToPetChatTransportEvent<AiChatPresenceFeedbackSignal>({
		eventName: PET_CHAT_PRESENCE_FEEDBACK_EVENT,
		ackEventName: PET_CHAT_PRESENCE_FEEDBACK_ACK_EVENT,
		sourceWindows: [PET_CHAT_WINDOW_LABEL, PET_QUICK_INPUT_WINDOW_LABEL],
		handler,
		emit: options.emit,
		listen: options.listen,
		now: options.now,
		onReceipt: options.onReceipt,
	});
}
