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
import type {
	PetChatHistoryMessage,
	PetChatHistoryMessageMetadata,
	PetChatHistorySession,
	PetChatHistoryStore,
} from './pet-chat-history-store';

const DEFAULT_SESSION_TITLE = '未命名会话';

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

function metadataToConversation(metadata: PetChatHistoryMessageMetadata | undefined): ConversationMessageMetadata | undefined {
	if (!metadata) {
		return undefined;
	}

	const normalized: ConversationMessageMetadata = {};
	const providerId = readString(metadata.provider);
	const modelId = readString(metadata.model);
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

function metadataToHistory(metadata: ConversationMessageMetadata | undefined): PetChatHistoryMessageMetadata | undefined {
	if (!metadata) {
		return undefined;
	}

	const normalized: PetChatHistoryMessageMetadata = {};
	const provider = readString(metadata.providerId);
	const model = readString(metadata.modelId);
	const apiFormat = readString(metadata.apiFormat);
	const errorCode = readString(metadata.errorCode);

	if (provider) {
		normalized.provider = provider;
	}
	if (model) {
		normalized.model = model;
	}
	if (apiFormat) {
		normalized.apiFormat = apiFormat;
	}
	if (errorCode) {
		normalized.errorCode = errorCode;
	}

	return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function toConversationMessage(sessionId: string, message: PetChatHistoryMessage): ConversationMessage {
	const conversationMessage: ConversationMessage = {
		id: message.id,
		sessionId,
		role: message.role,
		content: message.content,
		includeInAiHistory: message.includeInAiHistory,
		createdAt: message.createdAt,
	};
	const metadata = metadataToConversation(message.metadata);

	if (message.parentId) {
		conversationMessage.parentId = message.parentId;
	}
	if (metadata) {
		conversationMessage.metadata = metadata;
	}

	return conversationMessage;
}

function toConversationSession(session: PetChatHistorySession): ConversationSession {
	const conversationSession: ConversationSession = {
		id: session.id,
		title: session.title,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messages: session.messages.map((message) => toConversationMessage(session.id, message)),
	};

	if (session.currentMessageId) {
		conversationSession.currentMessageId = session.currentMessageId;
	}

	return conversationSession;
}

function toHistoryMessage(message: ConversationMessage): PetChatHistoryMessage {
	const historyMessage: PetChatHistoryMessage = {
		id: message.id,
		role: message.role,
		content: message.content,
		createdAt: message.createdAt,
		includeInAiHistory: message.includeInAiHistory,
	};
	const metadata = metadataToHistory(message.metadata);

	if (message.parentId) {
		historyMessage.parentId = message.parentId;
	}
	if (metadata) {
		historyMessage.metadata = metadata;
	}

	return historyMessage;
}

function toHistorySession(session: ConversationSession): PetChatHistorySession {
	const historySession: PetChatHistorySession = {
		id: session.id,
		title: session.title,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messages: session.messages.map(toHistoryMessage),
	};

	if (session.currentMessageId) {
		historySession.currentMessageId = session.currentMessageId;
	}

	return historySession;
}

function cloneConversationMessage(message: ConversationMessage): ConversationMessage {
	return {
		...message,
		metadata: message.metadata ? { ...message.metadata } : undefined,
	};
}

function cloneConversationSession(session: ConversationSession): ConversationSession {
	return {
		...session,
		messages: session.messages.map(cloneConversationMessage),
	};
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

	if (session.currentMessageId) {
		summary.currentMessageId = session.currentMessageId;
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

function getOrderedSessions(sessions: readonly ConversationSession[], input?: ListSessionsInput): ConversationSession[] {
	return sessions
		.filter((session) => input?.includeArchived || !session.archivedAt)
		.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

function writeSessions(
	historyStore: PetChatHistoryStore,
	sessions: readonly ConversationSession[],
	activeSessionId: string | undefined,
): void {
	historyStore.setSnapshot({
		schemaVersion: 1,
		activeSessionId,
		sessions: sessions.map(toHistorySession),
	});
}

export function createConversationStoreFromPetChatHistoryStore(historyStore: PetChatHistoryStore): ConversationStore {
	function readState(): { activeSessionId?: string; sessions: ConversationSession[] } {
		const snapshot = historyStore.getSnapshot();

		return {
			activeSessionId: snapshot.activeSessionId,
			sessions: snapshot.sessions.map(toConversationSession),
		};
	}

	function writeState(sessions: readonly ConversationSession[], activeSessionId: string | undefined): void {
		writeSessions(historyStore, sessions, activeSessionId);
	}

	return {
		async listSessions(input = {}) {
			const { sessions } = readState();

			return applyLimitOffset(getOrderedSessions(sessions, input), input).map(summarizeSession);
		},
		async getSession(input: GetSessionInput) {
			const session = readState().sessions.find((candidate) => candidate.id === input.sessionId);

			return session ? cloneConversationSession(session) : undefined;
		},
		async createSession(input: CreateSessionInput = {}) {
			const state = readState();
			const createdAt = normalizeDateString(input.createdAt, nowIsoString());
			const id = readString(input.id) || createSequentialId('session', findNextSequentialId('session', state.sessions.map((session) => session.id)));
			const session: ConversationSession = {
				id,
				title: readString(input.title) || DEFAULT_SESSION_TITLE,
				createdAt,
				updatedAt: createdAt,
				messages: [],
			};
			const suiteId = readString(input.suiteId);

			if (suiteId) {
				session.suiteId = suiteId;
			}

			writeState([...state.sessions.filter((candidate) => candidate.id !== id), session], state.activeSessionId ?? id);

			return cloneConversationSession(session);
		},
		async renameSession(input: RenameSessionInput) {
			const state = readState();
			const updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
			const sessions = state.sessions.map((session) => session.id === input.sessionId
				? {
						...session,
						title: readString(input.title) || DEFAULT_SESSION_TITLE,
						updatedAt,
					}
				: session);

			writeState(sessions, state.activeSessionId);
		},
		async deleteSession(input: DeleteSessionInput) {
			const state = readState();
			const sessions = state.sessions.filter((session) => session.id !== input.sessionId);
			const activeSessionId = state.activeSessionId === input.sessionId ? undefined : state.activeSessionId;

			writeState(sessions, activeSessionId);
		},
		async appendMessage(input: AppendMessageInput) {
			const state = readState();
			const session = state.sessions.find((candidate) => candidate.id === input.sessionId);

			if (!session) {
				throw new Error(`Conversation session not found: ${input.sessionId}`);
			}

			const createdAt = normalizeDateString(input.createdAt, nowIsoString());
			const message: ConversationMessage = {
				id: readString(input.id) || createSequentialId(
					'message',
					findNextSequentialId('message', state.sessions.flatMap((candidate) => candidate.messages.map((candidateMessage) => candidateMessage.id))),
				),
				sessionId: session.id,
				role: input.role,
				content: readString(input.content),
				includeInAiHistory: input.includeInAiHistory ?? true,
				createdAt,
			};
			const parentId = readString(input.parentId);
			const metadata = input.metadata && Object.keys(input.metadata).length > 0 ? { ...input.metadata } : undefined;

			if (parentId) {
				message.parentId = parentId;
			}
			if (metadata) {
				message.metadata = metadata;
			}

			const sessions = state.sessions.map((candidate) => candidate.id === session.id
				? {
						...candidate,
						updatedAt: createdAt,
						currentMessageId: message.id,
						messages: [...candidate.messages, message],
					}
				: candidate);

			writeState(sessions, state.activeSessionId);

			return cloneConversationMessage(message);
		},
		async updateMessageContent(input: UpdateMessageContentInput) {
			const state = readState();
			let updatedMessage: ConversationMessage | undefined;
			const updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
			const sessions = state.sessions.map((session) => {
				if (session.id !== input.sessionId) {
					return session;
				}

				const messages = session.messages.map((message) => {
					if (message.id !== input.messageId) {
						return message;
					}

					updatedMessage = {
						...message,
						content: input.content,
						metadata: input.metadata ? { ...input.metadata } : message.metadata,
					};

					return updatedMessage;
				});

				return updatedMessage ? { ...session, updatedAt, messages } : session;
			});

			writeState(sessions, state.activeSessionId);

			return updatedMessage ? cloneConversationMessage(updatedMessage) : undefined;
		},
		async setCurrentMessage(input: SetCurrentMessageInput) {
			const state = readState();
			const updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
			const sessions = state.sessions.map((session) => {
				if (session.id !== input.sessionId) {
					return session;
				}

				const messageId = readString(input.messageId);

				if (messageId && !session.messages.some((message) => message.id === messageId)) {
					return session;
				}

				return {
					...session,
					updatedAt,
					currentMessageId: messageId || undefined,
				};
			});

			writeState(sessions, state.activeSessionId);
		},
		async getActiveSessionId() {
			return readState().activeSessionId;
		},
		async setActiveSession(input: ActiveSessionInput) {
			const state = readState();
			const sessionId = readString(input.sessionId);
			const activeSessionId = sessionId && state.sessions.some((session) => session.id === sessionId)
				? sessionId
				: undefined;

			writeState(state.sessions, activeSessionId);
		},
		async searchMessages(input: SearchMessagesInput) {
			const query = input.query.trim().toLocaleLowerCase();

			if (!query) {
				return [];
			}

			const results: MessageSearchResult[] = [];

			for (const session of getOrderedSessions(readState().sessions, input)) {
				for (const message of session.messages) {
					if (message.content.toLocaleLowerCase().includes(query)) {
						results.push({
							sessionId: session.id,
							sessionTitle: session.title,
							message: cloneConversationMessage(message),
						});
					}
				}
			}

			return applyLimitOffset(results, input);
		},
	};
}
