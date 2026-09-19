import type { ConversationHistoryGuard, ConversationMessage, ConversationSession } from './conversation-store';

export function requireHistoryRevision(session: ConversationSession, expected: number | undefined): void {
	if (expected !== undefined && expected !== (session.historyRevision ?? 0)) {
		throw new Error('CHAT_HISTORY_CONFLICT: conversation has changed');
	}
}

export function requireHistoryGuard(session: ConversationSession, input: ConversationHistoryGuard): void {
	requireHistoryRevision(session, input.expectedHistoryRevision);
	if (session.messages.length !== input.expectedMessageIds.length
		|| session.messages.some((message, index) => message.id !== input.expectedMessageIds[index])) {
		throw new Error('CHAT_HISTORY_CONFLICT: conversation messages have changed');
	}
}

export function sequenceConversationMessages(messages: readonly ConversationMessage[]): ConversationMessage[] {
	return messages.map((message, index) => ({ ...message, sequence: index, parentId: messages[index - 1]?.id }));
}
