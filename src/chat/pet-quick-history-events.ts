export const PET_QUICK_HISTORY_CHANGED_EVENT = 'z-pet://chat/quick-history-changed';

export interface PetQuickHistoryChanged {
	sessionId: string;
	assistantMessageId?: string;
	streaming: boolean;
	sequence: number;
}

export function parsePetQuickHistoryChanged(input: unknown): PetQuickHistoryChanged | undefined {
	if (!input || typeof input !== 'object') return undefined;
	const { sessionId, assistantMessageId, streaming, sequence } = input as Record<string, unknown>;
	if (typeof sessionId !== 'string' || !sessionId
		|| typeof streaming !== 'boolean'
		|| typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 1) return undefined;
	return { sessionId, assistantMessageId: typeof assistantMessageId === 'string' ? assistantMessageId : undefined, streaming, sequence };
}
