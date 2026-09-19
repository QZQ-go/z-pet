import type { ConversationHistoryGuard, ConversationMessage, ConversationSession } from './conversation-store';

export function requireHistoryRevision(session: ConversationSession, expected: number | undefined): void {
	if (expected !== undefined && expected !== (session.historyRevision ?? 0)) {
		throw new Error('CHAT_HISTORY_CONFLICT: conversation has changed');
	}
}

export function requireHistoryGuard(session: ConversationSession, input: ConversationHistoryGuard): void {
	if (!session.linearHistory) throw new Error('CHAT_HISTORY_CONFLICT: conversation must be linearized first');
	requireHistoryRevision(session, input.expectedHistoryRevision);
	if (session.messages.length !== input.expectedMessageIds.length
		|| session.messages.some((message, index) => message.id !== input.expectedMessageIds[index])) {
		throw new Error('CHAT_HISTORY_CONFLICT: conversation messages have changed');
	}
}

/** Validate every route before constructing any replacement, including routes outside the selected path. */
export function getLegacyConversationPaths(session: ConversationSession): {
	selected: ConversationMessage[];
	alternatives: ConversationMessage[][];
} {
	const byId = new Map(session.messages.map((message) => [message.id, message]));
	if (byId.size !== session.messages.length) throw new Error('CHAT_HISTORY_INVALID: duplicate message ID');
	const parentIds = new Set<string>();
	const pathTo = (id: string): ConversationMessage[] => {
		const path: ConversationMessage[] = [];
		const visited = new Set<string>();
		let next: string | undefined = id;
		while (next) {
			if (visited.has(next)) throw new Error('CHAT_HISTORY_INVALID: message cycle');
			visited.add(next);
			const message = byId.get(next);
			if (!message) throw new Error('CHAT_HISTORY_INVALID: missing message parent or current message');
			path.push(message);
			next = message.parentId;
		}
		return path.reverse();
	};
	const validated = new Set<string>();
	for (const message of session.messages) {
		if (message.parentId) parentIds.add(message.parentId);
		const visiting = new Set<string>();
		let next: string | undefined = message.id;
		while (next && !validated.has(next)) {
			if (visiting.has(next)) throw new Error('CHAT_HISTORY_INVALID: message cycle');
			visiting.add(next);
			const parent = byId.get(next);
			if (!parent) throw new Error('CHAT_HISTORY_INVALID: missing message parent');
			next = parent.parentId;
		}
		for (const id of visiting) validated.add(id);
	}
	const currentId = session.currentMessageId ?? session.messages[session.messages.length - 1]?.id;
	const selected = currentId ? pathTo(currentId) : [];
	const alternatives = session.messages
		.filter((message) => !parentIds.has(message.id) && message.id !== currentId)
		.map((message) => pathTo(message.id));
	return { selected, alternatives };
}

export function sequenceConversationMessages(messages: readonly ConversationMessage[]): ConversationMessage[] {
	return messages.map((message, index) => ({ ...message, sequence: index, parentId: messages[index - 1]?.id }));
}
