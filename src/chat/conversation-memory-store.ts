import type {
	ActiveSessionInput,
	AppendMessageInput,
	ConversationMessage,
	ConversationMessageMetadata,
	ConversationSession,
	ConversationStore,
	CreateSessionInput,
	DeleteSessionInput,
	GetSessionInput,
	ListSessionsInput,
	MessageSearchResult,
	RenameSessionInput,
	SearchMessagesInput,
	SessionSummary,
	SetCurrentMessageInput,
	UpdateMessageContentInput,
} from './conversation-store';

export const DEFAULT_CONVERSATION_SESSION_TITLE = '未命名会话';

type ConversationMemoryStoreSeed = {
	activeSessionId?: string;
	sessions?: readonly ConversationSession[];
};

function readString(value: string | undefined): string {
	return typeof value === 'string' ? value.trim() : '';
}

function nowIsoString(): string {
	return new Date().toISOString();
}

function normalizeDateString(value: string | undefined, fallback: string): string {
	const candidate = readString(value);

	return candidate && !Number.isNaN(Date.parse(candidate)) ? new Date(candidate).toISOString() : fallback;
}

function normalizeMetadata(metadata: ConversationMessageMetadata | undefined): ConversationMessageMetadata | undefined {
	if (!metadata) {
		return undefined;
	}

	const normalized: ConversationMessageMetadata = {};
	const providerId = readString(metadata.providerId);
	const modelId = readString(metadata.modelId);
	const apiFormat = readString(metadata.apiFormat);
	const errorCode = readString(metadata.errorCode);

	if (providerId) {
		normalized.providerId = providerId;
	}
	if (modelId) {
		normalized.modelId = modelId;
	}
	if (apiFormat) {
		normalized.apiFormat = apiFormat;
	}
	if (errorCode) {
		normalized.errorCode = errorCode;
	}

	return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function cloneMessage(message: ConversationMessage): ConversationMessage {
	const clonedMessage: ConversationMessage = {
		id: message.id,
		sessionId: message.sessionId,
		role: message.role,
		content: message.content,
		includeInAiHistory: message.includeInAiHistory,
		createdAt: message.createdAt,
	};

	if (message.parentId) {
		clonedMessage.parentId = message.parentId;
	}
	if (message.metadata) {
		clonedMessage.metadata = { ...message.metadata };
	}

	return clonedMessage;
}

function cloneSession(session: ConversationSession): ConversationSession {
	const clonedSession: ConversationSession = {
		id: session.id,
		title: session.title,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messages: session.messages.map(cloneMessage),
	};

	if (session.suiteId) {
		clonedSession.suiteId = session.suiteId;
	}
	if (session.currentMessageId) {
		clonedSession.currentMessageId = session.currentMessageId;
	}
	if (session.archivedAt) {
		clonedSession.archivedAt = session.archivedAt;
	}

	return clonedSession;
}

function summarizeSession(session: ConversationSession): SessionSummary {
	const latestMessage = [...session.messages].reverse().find((message) => readString(message.content));
	const summary: SessionSummary = {
		id: session.id,
		title: session.title,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messageCount: session.messages.length,
	};

	if (session.suiteId) {
		summary.suiteId = session.suiteId;
	}
	if (session.currentMessageId) {
		summary.currentMessageId = session.currentMessageId;
	}
	if (session.archivedAt) {
		summary.archivedAt = session.archivedAt;
	}
	if (latestMessage) {
		summary.preview = latestMessage.content;
	}

	return summary;
}

function applyLimitOffset<T>(items: readonly T[], input: { limit?: number; offset?: number } | undefined): T[] {
	const offset = Math.max(0, Math.trunc(input?.offset ?? 0));
	const limit = input?.limit === undefined ? undefined : Math.max(0, Math.trunc(input.limit));
	const offsetItems = items.slice(offset);

	return limit === undefined ? offsetItems : offsetItems.slice(0, limit);
}

function createSequentialId(prefix: string, nextId: number): string {
	return `${prefix}-${nextId}`;
}

function findNextSequentialId(prefix: string, ids: Iterable<string>): number {
	let nextId = 1;
	const pattern = new RegExp(`^${prefix}-(\\d+)$`);

	for (const id of ids) {
		const match = pattern.exec(id);
		const numericId = match ? Number(match[1]) : Number.NaN;

		if (Number.isInteger(numericId) && numericId >= nextId) {
			nextId = numericId + 1;
		}
	}

	return nextId;
}

function sanitizeSeedSession(session: ConversationSession): ConversationSession | undefined {
	const id = readString(session.id);
	const updatedAt = normalizeDateString(session.updatedAt, nowIsoString());
	const createdAt = normalizeDateString(session.createdAt, updatedAt);

	if (!id) {
		return undefined;
	}

	const messages = session.messages
		.map((message) => {
			const messageId = readString(message.id);
			const content = readString(message.content);

			if (!messageId || !content) {
				return undefined;
			}

			const normalizedMessage: ConversationMessage = {
				id: messageId,
				sessionId: id,
				role: message.role,
				content,
				includeInAiHistory: message.includeInAiHistory,
				createdAt: normalizeDateString(message.createdAt, updatedAt),
			};
			const parentId = readString(message.parentId);
			const metadata = normalizeMetadata(message.metadata);

			if (parentId) {
				normalizedMessage.parentId = parentId;
			}
			if (metadata) {
				normalizedMessage.metadata = metadata;
			}

			return normalizedMessage;
		})
		.filter((message): message is ConversationMessage => Boolean(message));
	const normalizedSession: ConversationSession = {
		id,
		title: readString(session.title) || DEFAULT_CONVERSATION_SESSION_TITLE,
		createdAt,
		updatedAt,
		messages,
	};
	const suiteId = readString(session.suiteId);
	const archivedAt = normalizeDateString(session.archivedAt, '');
	const currentMessageId = readString(session.currentMessageId) || messages[messages.length - 1]?.id;

	if (suiteId) {
		normalizedSession.suiteId = suiteId;
	}
	if (currentMessageId) {
		normalizedSession.currentMessageId = currentMessageId;
	}
	if (archivedAt) {
		normalizedSession.archivedAt = archivedAt;
	}

	return normalizedSession;
}

export function createMemoryConversationStore(seed: ConversationMemoryStoreSeed = {}): ConversationStore {
	const sessions = new Map<string, ConversationSession>();

	for (const session of seed.sessions ?? []) {
		const sanitizedSession = sanitizeSeedSession(session);

		if (sanitizedSession) {
			sessions.set(sanitizedSession.id, sanitizedSession);
		}
	}

	let activeSessionId = seed.activeSessionId && sessions.has(seed.activeSessionId)
		? seed.activeSessionId
		: undefined;
	let nextSessionId = findNextSequentialId('session', sessions.keys());
	let nextMessageId = findNextSequentialId(
		'message',
		Array.from(sessions.values()).flatMap((session) => session.messages.map((message) => message.id)),
	);

	function getOrderedSessions(input?: ListSessionsInput): ConversationSession[] {
		return Array.from(sessions.values())
			.filter((session) => input?.includeArchived || !session.archivedAt)
			.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
	}

	function requireSession(sessionId: string): ConversationSession | undefined {
		return sessions.get(readString(sessionId));
	}

	return {
		async listSessions(input = {}) {
			return applyLimitOffset(getOrderedSessions(input), input).map(summarizeSession);
		},
		async getSession(input: GetSessionInput) {
			const session = requireSession(input.sessionId);

			return session ? cloneSession(session) : undefined;
		},
		async createSession(input: CreateSessionInput = {}) {
			const createdAt = normalizeDateString(input.createdAt, nowIsoString());
			const id = readString(input.id) || createSequentialId('session', nextSessionId++);
			const session: ConversationSession = {
				id,
				title: readString(input.title) || DEFAULT_CONVERSATION_SESSION_TITLE,
				createdAt,
				updatedAt: createdAt,
				messages: [],
			};
			const suiteId = readString(input.suiteId);

			if (suiteId) {
				session.suiteId = suiteId;
			}

			sessions.set(id, session);
			activeSessionId ??= id;

			return cloneSession(session);
		},
		async renameSession(input: RenameSessionInput) {
			const session = requireSession(input.sessionId);

			if (!session) {
				return;
			}

			session.title = readString(input.title) || DEFAULT_CONVERSATION_SESSION_TITLE;
			session.updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
		},
		async deleteSession(input: DeleteSessionInput) {
			const sessionId = readString(input.sessionId);

			sessions.delete(sessionId);

			if (activeSessionId === sessionId) {
				activeSessionId = undefined;
			}
		},
		async appendMessage(input: AppendMessageInput) {
			const session = requireSession(input.sessionId);

			if (!session) {
				throw new Error(`Conversation session not found: ${input.sessionId}`);
			}

			const createdAt = normalizeDateString(input.createdAt, nowIsoString());
			const message: ConversationMessage = {
				id: readString(input.id) || createSequentialId('message', nextMessageId++),
				sessionId: session.id,
				role: input.role,
				content: readString(input.content),
				includeInAiHistory: input.includeInAiHistory ?? true,
				createdAt,
			};
			const parentId = readString(input.parentId);
			const metadata = normalizeMetadata(input.metadata);

			if (parentId) {
				message.parentId = parentId;
			}
			if (metadata) {
				message.metadata = metadata;
			}

			session.messages.push(message);
			session.currentMessageId = message.id;
			session.updatedAt = createdAt;

			return cloneMessage(message);
		},
		async updateMessageContent(input: UpdateMessageContentInput) {
			const session = requireSession(input.sessionId);
			const message = session?.messages.find((candidate) => candidate.id === input.messageId);

			if (!session || !message) {
				return undefined;
			}

			message.content = input.content;
			message.metadata = normalizeMetadata(input.metadata) ?? message.metadata;
			session.updatedAt = normalizeDateString(input.updatedAt, nowIsoString());

			return cloneMessage(message);
		},
		async setCurrentMessage(input: SetCurrentMessageInput) {
			const session = requireSession(input.sessionId);

			if (!session) {
				return;
			}

			const messageId = readString(input.messageId);

			if (messageId && !session.messages.some((message) => message.id === messageId)) {
				return;
			}

			session.currentMessageId = messageId || undefined;
			session.updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
		},
		async getActiveSessionId() {
			return activeSessionId;
		},
		async setActiveSession(input: ActiveSessionInput) {
			const sessionId = readString(input.sessionId);

			activeSessionId = sessionId && sessions.has(sessionId) ? sessionId : undefined;
		},
		async searchMessages(input: SearchMessagesInput) {
			const query = input.query.trim().toLocaleLowerCase();

			if (!query) {
				return [];
			}

			const results: MessageSearchResult[] = [];

			for (const session of getOrderedSessions(input)) {
				for (const message of session.messages) {
					if (message.content.toLocaleLowerCase().includes(query)) {
						results.push({
							sessionId: session.id,
							sessionTitle: session.title,
							message: cloneMessage(message),
						});
					}
				}
			}

			return applyLimitOffset(results, input);
		},
	};
}
