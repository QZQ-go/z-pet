import { emit as tauriEmit, listen as tauriListen } from '@tauri-apps/api/event';

import type { AiPetActionSuggestedEvent } from '../ai/ai-chat-events';

export const PET_CHAT_ACTION_SUGGESTED_EVENT = 'z-pet://chat/pet-action-suggested';

type PetChatActionEmit = (eventName: string, payload: AiPetActionSuggestedEvent) => Promise<void>;
type PetChatActionListen = (
	eventName: string,
	handler: (event: { payload: unknown }) => void,
) => Promise<() => void>;

const defaultPetChatActionListen: PetChatActionListen = (eventName, handler) =>
	tauriListen<unknown>(eventName, handler);

export interface EmitPetChatActionSuggestedOptions {
	emit?: PetChatActionEmit;
}

export interface ListenToPetChatActionSuggestionsOptions {
	listen?: PetChatActionListen;
}

export function emitPetChatActionSuggested(
	event: AiPetActionSuggestedEvent,
	options: EmitPetChatActionSuggestedOptions = {},
): Promise<void> {
	const emit = options.emit ?? tauriEmit;

	return emit(PET_CHAT_ACTION_SUGGESTED_EVENT, event);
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
