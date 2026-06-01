import { emit as tauriEmit, listen as tauriListen } from '@tauri-apps/api/event';

import type { AiPetActionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiChatPresenceFeedbackSignal } from './pet-chat-presence-feedback-router';

export const PET_CHAT_ACTION_SUGGESTED_EVENT = 'z-pet://chat/pet-action-suggested';
export const PET_CHAT_PRESENCE_FEEDBACK_EVENT = 'z-pet://chat/presence-feedback';

type PetChatActionEmit = (eventName: string, payload: AiPetActionSuggestedEvent) => Promise<void>;
type PetChatPresenceFeedbackEmit = (eventName: string, payload: AiChatPresenceFeedbackSignal) => Promise<void>;
type PetChatActionListen = (
	eventName: string,
	handler: (event: { payload: unknown }) => void,
) => Promise<() => void>;

const defaultPetChatActionListen: PetChatActionListen = (eventName, handler) =>
	tauriListen<unknown>(eventName, handler);

export interface EmitPetChatActionSuggestedOptions {
	emit?: PetChatActionEmit;
}

export interface EmitPetChatPresenceFeedbackOptions {
	emit?: PetChatPresenceFeedbackEmit;
}

export interface ListenToPetChatActionSuggestionsOptions {
	listen?: PetChatActionListen;
}

export interface ListenToPetChatPresenceFeedbackOptions {
	listen?: PetChatActionListen;
}

export function emitPetChatActionSuggested(
	event: AiPetActionSuggestedEvent,
	options: EmitPetChatActionSuggestedOptions = {},
): Promise<void> {
	const emit = options.emit ?? tauriEmit;

	return emit(PET_CHAT_ACTION_SUGGESTED_EVENT, event);
}

export function emitPetChatPresenceFeedback(
	event: AiChatPresenceFeedbackSignal,
	options: EmitPetChatPresenceFeedbackOptions = {},
): Promise<void> {
	const emit = options.emit ?? tauriEmit;

	return emit(PET_CHAT_PRESENCE_FEEDBACK_EVENT, event);
}

export function listenToPetChatActionSuggestions(
	handler: (event: unknown) => void,
	options: ListenToPetChatActionSuggestionsOptions = {},
): Promise<() => void> {
	const listen = options.listen ?? defaultPetChatActionListen;

	return listen(PET_CHAT_ACTION_SUGGESTED_EVENT, (event) => {
		handler(event.payload);
	});
}

export function listenToPetChatPresenceFeedback(
	handler: (event: unknown) => void,
	options: ListenToPetChatPresenceFeedbackOptions = {},
): Promise<() => void> {
	const listen = options.listen ?? defaultPetChatActionListen;

	return listen(PET_CHAT_PRESENCE_FEEDBACK_EVENT, (event) => {
		handler(event.payload);
	});
}
