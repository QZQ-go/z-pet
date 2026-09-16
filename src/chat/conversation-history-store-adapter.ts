import type {
	ActiveSessionInput,
	AiFailureDiagnosticSummary,
	AppendActionEventInput,
	AppendMessageAttachmentInput,
	AppendMessageInput,
	ConversationActionEvent,
	ConversationImageAttachmentMediaType,
	ConversationMessage,
	ConversationMessageAttachment,
	ConversationMessageMetadata,
	ConversationSession,
	ConversationSessionTitleSource,
	ConversationStore,
	CreateSessionInput,
	DeleteSessionInput,
	GetAiFailureDiagnosticsInput,
	GetSessionInput,
	ListActionEventsInput,
	ListSessionsInput,
	MessageSearchResult,
	RenameSessionInput,
	SearchMessagesInput,
	SessionSummary,
	SetCurrentMessageInput,
	SetSessionModelInput,
	UpdateSessionTitleInput,
	UpdateSessionTitleResult,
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

function normalizeOptionalDateString(value: string | undefined): string | undefined {
	const normalized = normalizeDateString(value, '');

	return normalized || undefined;
}

function normalizeOptionalTitleMetadataString(value: string | undefined): string | undefined {
	const normalized = readString(value);

	return normalized || undefined;
}

function normalizeTitleSource(value: ConversationSessionTitleSource | undefined, fallback: ConversationSessionTitleSource): ConversationSessionTitleSource {
	if (
		value === 'default'
		|| value === 'first-user-message'
		|| value === 'ai-generated'
		|| value === 'user-renamed'
	) {
		return value;
	}

	return fallback;
}

function inferCreatedTitleSource(title: string, titleSource: ConversationSessionTitleSource | undefined): ConversationSessionTitleSource {
	const normalizedTitle = readString(title);
	const fallback = normalizedTitle && normalizedTitle !== DEFAULT_SESSION_TITLE
		? 'user-renamed'
		: 'default';

	return normalizeTitleSource(titleSource, fallback);
}

function readPositiveInteger(value: number | undefined): number | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return undefined;
	}

	const normalized = Math.trunc(value);
	return normalized > 0 ? normalized : undefined;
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
	const endpointKind = readString(metadata.endpointKind);
	const baseURLOrigin = readString(metadata.baseURLOrigin);
	const credentialSource = readString(metadata.credentialSource);
	const statusCode = readPositiveInteger(metadata.statusCode);
	const failureStage = readString(metadata.failureStage);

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
	if (endpointKind) {
		normalized.endpointKind = endpointKind;
	}
	if (baseURLOrigin) {
		normalized.baseURLOrigin = baseURLOrigin;
	}
	if (credentialSource) {
		normalized.credentialSource = credentialSource;
	}
	if (statusCode !== undefined) {
		normalized.statusCode = statusCode;
	}
	if (failureStage) {
		normalized.failureStage = failureStage;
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
	const endpointKind = readString(metadata.endpointKind);
	const baseURLOrigin = readString(metadata.baseURLOrigin);
	const credentialSource = readString(metadata.credentialSource);
	const statusCode = readPositiveInteger(metadata.statusCode);
	const failureStage = readString(metadata.failureStage);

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
	if (endpointKind) {
		normalized.endpointKind = endpointKind;
	}
	if (baseURLOrigin) {
		normalized.baseURLOrigin = baseURLOrigin;
	}
	if (credentialSource) {
		normalized.credentialSource = credentialSource;
	}
	if (statusCode !== undefined) {
		normalized.statusCode = statusCode;
	}
	if (failureStage) {
		normalized.failureStage = failureStage;
	}

	return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function normalizeImageAttachmentMediaType(value: string | undefined): ConversationImageAttachmentMediaType | undefined {
	if (value === 'image/png' || value === 'image/jpeg' || value === 'image/webp') {
		return value;
	}

	return undefined;
}

function normalizePositiveInteger(value: number | undefined): number | undefined {
	if (value === undefined || !Number.isFinite(value)) {
		return undefined;
	}

	const normalized = Math.trunc(value);
	return normalized > 0 ? normalized : undefined;
}

function normalizeAttachment(
	attachment: AppendMessageAttachmentInput,
	sessionId: string,
	messageId: string,
	createdAt: string,
	fallbackId: string,
): ConversationMessageAttachment | undefined {
	const id = readString(attachment.id) || fallbackId;
	const mediaType = normalizeImageAttachmentMediaType(attachment.mediaType);
	const displayName = readString(attachment.displayName) || '未命名图片';
	const sizeBytes = normalizePositiveInteger(attachment.sizeBytes);
	const storageRef = readString(attachment.storageRef) || readString(attachment.dataUrl);

	if (!id || attachment.kind !== 'image' || !mediaType || !sizeBytes || !storageRef) {
		return undefined;
	}

	const normalizedAttachment: ConversationMessageAttachment = {
		id,
		sessionId,
		messageId,
		kind: 'image',
		mediaType,
		displayName,
		sizeBytes,
		storageRef,
		createdAt: normalizeDateString(attachment.createdAt, createdAt),
	};
	const width = normalizePositiveInteger(attachment.width);
	const height = normalizePositiveInteger(attachment.height);
	const dataUrl = readString(attachment.dataUrl);

	if (width) {
		normalizedAttachment.width = width;
	}
	if (height) {
		normalizedAttachment.height = height;
	}
	if (dataUrl) {
		normalizedAttachment.dataUrl = dataUrl;
	}

	return normalizedAttachment;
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
	if (message.attachments && message.attachments.length > 0) {
		conversationMessage.attachments = message.attachments
			.map((attachment, index) => normalizeAttachment(attachment, sessionId, message.id, message.createdAt, `attachment-${message.id}-${index + 1}`))
			.filter((attachment): attachment is ConversationMessageAttachment => Boolean(attachment));
		if (conversationMessage.attachments.length === 0) {
			delete conversationMessage.attachments;
		}
	}

	return conversationMessage;
}

function toConversationSession(session: PetChatHistorySession): ConversationSession {
	const conversationSession: ConversationSession = {
		id: session.id,
		title: session.title,
		titleSource: inferCreatedTitleSource(session.title, session.titleSource),
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messages: session.messages.map((message) => toConversationMessage(session.id, message)),
	};

	if (session.modelSelection) {
		conversationSession.modelSelection = { ...session.modelSelection };
	}
	if (session.titleGeneratedAt) {
		conversationSession.titleGeneratedAt = session.titleGeneratedAt;
	}
	if (session.titleGenerationModelId) {
		conversationSession.titleGenerationModelId = session.titleGenerationModelId;
	}
	if (session.titleGenerationErrorCode) {
		conversationSession.titleGenerationErrorCode = session.titleGenerationErrorCode;
	}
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
	if (message.attachments && message.attachments.length > 0) {
		historyMessage.attachments = message.attachments.map((attachment) => ({ ...attachment }));
	}

	return historyMessage;
}

function toHistorySession(session: ConversationSession): PetChatHistorySession {
	const historySession: PetChatHistorySession = {
		id: session.id,
		title: session.title,
		titleSource: session.titleSource,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messages: session.messages.map(toHistoryMessage),
	};

	if (session.modelSelection) {
		historySession.modelSelection = { ...session.modelSelection };
	}
	if (session.titleGeneratedAt) {
		historySession.titleGeneratedAt = session.titleGeneratedAt;
	}
	if (session.titleGenerationModelId) {
		historySession.titleGenerationModelId = session.titleGenerationModelId;
	}
	if (session.titleGenerationErrorCode) {
		historySession.titleGenerationErrorCode = session.titleGenerationErrorCode;
	}
	if (session.currentMessageId) {
		historySession.currentMessageId = session.currentMessageId;
	}

	return historySession;
}

function cloneConversationMessage(message: ConversationMessage): ConversationMessage {
	return {
		...message,
		metadata: message.metadata ? { ...message.metadata } : undefined,
		attachments: message.attachments?.map((attachment) => ({ ...attachment })),
	};
}

function cloneConversationSession(session: ConversationSession): ConversationSession {
	return {
		...session,
		modelSelection: session.modelSelection ? { ...session.modelSelection } : undefined,
		messages: session.messages.map(cloneConversationMessage),
	};
}

function createUnsupportedActionEvent(input: AppendActionEventInput): ConversationActionEvent {
	const event: ConversationActionEvent = {
		id: readString(input.id) || `action-event-${Date.now()}`,
		sessionId: readString(input.sessionId),
		eventKind: input.eventKind,
		createdAt: normalizeDateString(input.createdAt, nowIsoString()),
	};
	const messageId = readString(input.messageId);
	const actionToken = readString(input.actionToken);
	const emotion = readString(input.emotion);
	const errorCode = readString(input.errorCode);

	if (messageId) {
		event.messageId = messageId;
	}
	if (actionToken) {
		event.actionToken = actionToken;
	}
	if (emotion) {
		event.emotion = emotion;
	}
	if (input.status) {
		event.status = input.status;
	}
	if (errorCode) {
		event.errorCode = errorCode;
	}

	return event;
}

function cloneActionEvent(event: ConversationActionEvent): ConversationActionEvent {
	return { ...event };
}

function summarizeSession(session: ConversationSession): SessionSummary {
	const latestMessage = [...session.messages].reverse().find((message) => readString(message.content));
	const summary: SessionSummary = {
		id: session.id,
		title: session.title,
		titleSource: session.titleSource,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messageCount: session.messages.length,
	};

	if (session.modelSelection) {
		summary.modelSelection = { ...session.modelSelection };
	}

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

function createAiFailureDiagnosticKey(metadata: Required<ConversationMessageMetadata>): string {
	return [
		metadata.errorCode,
		metadata.providerId,
		metadata.modelId,
		metadata.apiFormat,
		metadata.endpointKind,
		metadata.baseURLOrigin,
		metadata.credentialSource,
		metadata.statusCode === undefined ? '' : String(metadata.statusCode),
		metadata.failureStage,
	].join('\u0000');
}

function summarizeAiFailures(
	sessions: readonly ConversationSession[],
	input?: GetAiFailureDiagnosticsInput,
): AiFailureDiagnosticSummary[] {
	const summaries = new Map<string, AiFailureDiagnosticSummary>();

	for (const session of sessions) {
		for (const message of session.messages) {
			const metadata = message.metadata ? metadataToConversation(metadataToHistory(message.metadata)) : undefined;

			if (!metadata?.errorCode) {
				continue;
			}

			const key = createAiFailureDiagnosticKey({
				errorCode: metadata.errorCode,
				providerId: metadata.providerId ?? '',
				modelId: metadata.modelId ?? '',
				apiFormat: metadata.apiFormat ?? '',
				endpointKind: metadata.endpointKind ?? '',
				baseURLOrigin: metadata.baseURLOrigin ?? '',
				credentialSource: metadata.credentialSource ?? '',
				statusCode: metadata.statusCode ?? 0,
				failureStage: metadata.failureStage ?? '',
			});
			const existing = summaries.get(key);

			if (existing) {
				existing.count += 1;
				if (Date.parse(message.createdAt) > Date.parse(existing.latestCreatedAt)) {
					existing.latestCreatedAt = message.createdAt;
				}
				continue;
			}

			const summary: AiFailureDiagnosticSummary = {
				errorCode: metadata.errorCode,
				count: 1,
				latestCreatedAt: message.createdAt,
			};

			if (metadata.providerId) {
				summary.providerId = metadata.providerId;
			}
			if (metadata.modelId) {
				summary.modelId = metadata.modelId;
			}
			if (metadata.apiFormat) {
				summary.apiFormat = metadata.apiFormat;
			}
			if (metadata.endpointKind) {
				summary.endpointKind = metadata.endpointKind;
			}
			if (metadata.baseURLOrigin) {
				summary.baseURLOrigin = metadata.baseURLOrigin;
			}
			if (metadata.credentialSource) {
				summary.credentialSource = metadata.credentialSource;
			}
			if (metadata.statusCode !== undefined) {
				summary.statusCode = metadata.statusCode;
			}
			if (metadata.failureStage) {
				summary.failureStage = metadata.failureStage;
			}

			summaries.set(key, summary);
		}
	}

	return applyLimitOffset(
		Array.from(summaries.values()).sort((left, right) => {
			const latestDelta = Date.parse(right.latestCreatedAt) - Date.parse(left.latestCreatedAt);

			return latestDelta === 0 ? right.count - left.count : latestDelta;
		}),
		input,
	);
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

function applySessionTitleUpdate(
	session: ConversationSession,
	input: UpdateSessionTitleInput,
): UpdateSessionTitleResult {
	const expectedTitleSources = input.expectedTitleSources?.map((source) => normalizeTitleSource(source, 'default'));

	if (expectedTitleSources && !expectedTitleSources.includes(session.titleSource)) {
		return { applied: false, session: cloneConversationSession(session) };
	}
	if (input.expectedUpdatedAt && session.updatedAt !== normalizeDateString(input.expectedUpdatedAt, '')) {
		return { applied: false, session: cloneConversationSession(session) };
	}

	const updatedSession: ConversationSession = {
		...session,
		title: readString(input.title) || DEFAULT_SESSION_TITLE,
		titleSource: normalizeTitleSource(input.titleSource, 'default'),
		updatedAt: normalizeDateString(input.updatedAt, nowIsoString()),
		titleGeneratedAt: normalizeOptionalDateString(input.titleGeneratedAt),
		titleGenerationModelId: normalizeOptionalTitleMetadataString(input.titleGenerationModelId),
		titleGenerationErrorCode: normalizeOptionalTitleMetadataString(input.titleGenerationErrorCode),
	};

	return { applied: true, session: cloneConversationSession(updatedSession) };
}

export function createConversationStoreFromPetChatHistoryStore(historyStore: PetChatHistoryStore): ConversationStore {
	const actionEvents = new Map<string, ConversationActionEvent>();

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
			const title = readString(input.title) || DEFAULT_SESSION_TITLE;
			const session: ConversationSession = {
				id,
				title,
				titleSource: inferCreatedTitleSource(title, input.titleSource),
				createdAt,
				updatedAt: createdAt,
				messages: [],
			};
			if (input.modelSelection) {
				session.modelSelection = { ...input.modelSelection };
			}
			const suiteId = readString(input.suiteId);

			if (suiteId) {
				session.suiteId = suiteId;
			}

			writeState([...state.sessions.filter((candidate) => candidate.id !== id), session], state.activeSessionId ?? id);

			return cloneConversationSession(session);
		},
		async setSessionModel(input: SetSessionModelInput) {
			const state = readState();
			const updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
			const sessions = state.sessions.map((session) => session.id === input.sessionId
				? { ...session, modelSelection: { ...input.modelSelection }, updatedAt }
				: session);
			writeState(sessions, state.activeSessionId);
		},
		async renameSession(input: RenameSessionInput) {
			const state = readState();
			const updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
			const sessions = state.sessions.map((session) => session.id === input.sessionId
				? {
						...session,
						title: readString(input.title) || DEFAULT_SESSION_TITLE,
						titleSource: 'user-renamed' as const,
						titleGeneratedAt: undefined,
						titleGenerationModelId: undefined,
						titleGenerationErrorCode: undefined,
						updatedAt,
					}
				: session);

			writeState(sessions, state.activeSessionId);
		},
		async updateSessionTitle(input: UpdateSessionTitleInput) {
			const state = readState();
			let result: UpdateSessionTitleResult = { applied: false };
			const sessions = state.sessions.map((session) => {
				if (session.id !== input.sessionId) {
					return session;
				}

				result = applySessionTitleUpdate(session, input);

				return result.applied && result.session ? result.session : session;
			});

			writeState(sessions, state.activeSessionId);

			return result;
		},
		async deleteSession(input: DeleteSessionInput) {
			const state = readState();
			const sessions = state.sessions.filter((session) => session.id !== input.sessionId);
			const activeSessionId = state.activeSessionId === input.sessionId ? undefined : state.activeSessionId;

			for (const [eventId, event] of actionEvents) {
				if (event.sessionId === input.sessionId) {
					actionEvents.delete(eventId);
				}
			}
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
			const attachments = (input.attachments ?? [])
				.map((attachment, index) => normalizeAttachment(attachment, session.id, message.id, createdAt, `attachment-${message.id}-${index + 1}`))
				.filter((attachment): attachment is ConversationMessageAttachment => Boolean(attachment));
			if (attachments.length > 0) {
				message.attachments = attachments;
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
		async getAiFailureDiagnostics(input = {}) {
			return summarizeAiFailures(getOrderedSessions(readState().sessions, input), input);
		},
		async appendActionEvent(input: AppendActionEventInput) {
			const state = readState();
			const session = state.sessions.find((candidate) => candidate.id === input.sessionId);
			if (!session) {
				throw new Error(`Conversation session not found: ${input.sessionId}`);
			}

			const messageId = readString(input.messageId);
			if (messageId && !session.messages.some((message) => message.id === messageId)) {
				throw new Error(`Conversation message not found in session ${session.id}: ${messageId}`);
			}

			const event = createUnsupportedActionEvent(input);
			actionEvents.set(event.id, event);

			return cloneActionEvent(event);
		},
		async listActionEvents(input: ListActionEventsInput = {}) {
			const sessionId = readString(input.sessionId);
			const messageId = readString(input.messageId);
			const results = Array.from(actionEvents.values())
				.filter((event) => !sessionId || event.sessionId === sessionId)
				.filter((event) => !messageId || event.messageId === messageId)
				.filter((event) => !input.eventKind || event.eventKind === input.eventKind)
				.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));

			return applyLimitOffset(results, input).map(cloneActionEvent);
		},
	};
}
