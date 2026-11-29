export const PET_CHAT_WINDOW_HIDDEN_EVENT = 'z-pet://chat/window-hidden';
export const PET_CHAT_WINDOW_SHOWN_EVENT = 'z-pet://chat/window-shown';

export function isPetChatWindowVisibilityPayload(value: unknown): value is { revision: number } {
	return typeof value === 'object' && value !== null && 'revision' in value
		&& typeof value.revision === 'number' && Number.isSafeInteger(value.revision)
		&& value.revision > 0;
}
