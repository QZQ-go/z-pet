import type {
	ActiveSessionInput,
	AiFailureDiagnosticSummary,
	AppendActionEventInput,
	AppendMessageAttachmentInput,
	AppendMessageInput,
	ConversationActionEvent,
	ConversationActionEventKind,
	ConversationActionEventStatus,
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
	const fallback = normalizedTitle && normalizedTitle !== DEFAULT_CONVERSATION_SESSION_TITLE
		? 'user-renamed'
		: 'default';

	return normalizeTitleSource(titleSource, fallback);
}

function normalizeOptionalDateString(value: string | undefined): string | undefined {
	const normalized = normalizeDateString(value, '');

	return normalized || undefined;
}

function normalizeOptionalTitleMetadataString(value: string | undefined): string | undefined {
	const normalized = readString(value);

	return normalized || undefined;
}

function applySessionTitleUpdate(
	session: ConversationSession,
	input: UpdateSessionTitleInput,
): UpdateSessionTitleResult {
	const expectedTitleSources = input.expectedTitleSources?.map((source) => normalizeTitleSource(source, 'default'));

	if (expectedTitleSources && !expectedTitleSources.includes(session.titleSource)) {
		return { applied: false, session: cloneSession(session) };
	}
	if (input.expectedUpdatedAt && session.updatedAt !== normalizeDateString(input.expectedUpdatedAt, '')) {
		return { applied: false, session: cloneSession(session) };
	}

	const updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
	session.title = readString(input.title) || DEFAULT_CONVERSATION_SESSION_TITLE;
	session.titleSource = normalizeTitleSource(input.titleSource, 'default');
	session.updatedAt = updatedAt;
	session.titleGeneratedAt = normalizeOptionalDateString(input.titleGeneratedAt);
	session.titleGenerationModelId = normalizeOptionalTitleMetadataString(input.titleGenerationModelId);
	session.titleGenerationErrorCode = normalizeOptionalTitleMetadataString(input.titleGenerationErrorCode);

	if (
		session.titleSource !== 'ai-generated'
		&& !input.titleGeneratedAt
		&& !input.titleGenerationModelId
		&& !input.titleGenerationErrorCode
	) {
		session.titleGeneratedAt = undefined;
		session.titleGenerationModelId = undefined;
		session.titleGenerationErrorCode = undefined;
	}

	return { applied: true, session: cloneSession(session) };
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
	const endpointKind = readString(metadata.endpointKind);
	const baseURLOrigin = readString(metadata.baseURLOrigin);
	const credentialSource = readString(metadata.credentialSource);
	const statusCode = normalizePositiveInteger(metadata.statusCode);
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

function normalizeImageAttachmentMediaType(value: string): ConversationImageAttachmentMediaType | undefined {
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

function cloneAttachment(attachment: ConversationMessageAttachment): ConversationMessageAttachment {
	return { ...attachment };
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
	if (message.attachments && message.attachments.length > 0) {
		clonedMessage.attachments = message.attachments.map(cloneAttachment);
	}

	return clonedMessage;
}

function cloneSession(session: ConversationSession): ConversationSession {
	const clonedSession: ConversationSession = {
		id: session.id,
		title: session.title,
		titleSource: session.titleSource,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messages: session.messages.map(cloneMessage),
	};

	if (session.modelSelection) {
		clonedSession.modelSelection = { ...session.modelSelection };
	}
	if (session.titleGeneratedAt) {
		clonedSession.titleGeneratedAt = session.titleGeneratedAt;
	}
	if (session.titleGenerationModelId) {
		clonedSession.titleGenerationModelId = session.titleGenerationModelId;
	}
	if (session.titleGenerationErrorCode) {
		clonedSession.titleGenerationErrorCode = session.titleGenerationErrorCode;
	}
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
		titleSource: session.titleSource,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		messageCount: session.messages.length,
	};

	if (session.modelSelection) {
		summary.modelSelection = { ...session.modelSelection };
	}
	if (session.titleGeneratedAt) {
		summary.titleGeneratedAt = session.titleGeneratedAt;
	}
	if (session.titleGenerationModelId) {
		summary.titleGenerationModelId = session.titleGenerationModelId;
	}
	if (session.titleGenerationErrorCode) {
		summary.titleGenerationErrorCode = session.titleGenerationErrorCode;
	}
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

function createAiFailureDiagnosticKey(metadata: {
	errorCode: string;
	providerId: string;
	modelId: string;
	apiFormat: string;
	endpointKind: string;
	baseURLOrigin: string;
	credentialSource: string;
	statusCode: number;
	failureStage: string;
}): string {
	return [
		metadata.errorCode,
		metadata.providerId,
		metadata.modelId,
		metadata.apiFormat,
		metadata.endpointKind,
		metadata.baseURLOrigin,
		metadata.credentialSource,
		String(metadata.statusCode),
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
			const metadata = normalizeMetadata(message.metadata);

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

function normalizeActionEventKind(value: ConversationActionEventKind): ConversationActionEventKind {
	if (value === 'pet-action-suggested' || value === 'pet-emotion-suggested') {
		return value;
	}

	return 'pet-action-suggested';
}

function normalizeActionEventStatus(value: ConversationActionEventStatus | undefined): ConversationActionEventStatus | undefined {
	if (value === 'suggested' || value === 'accepted' || value === 'fallback' || value === 'rejected' || value === 'failed') {
		return value;
	}

	return undefined;
}

function cloneActionEvent(event: ConversationActionEvent): ConversationActionEvent {
	return { ...event };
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

			if (!messageId || (!content && !message.attachments?.length)) {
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

			const attachments = (message.attachments ?? [])
				.map((attachment, index) => normalizeAttachment({
					id: attachment.id,
					kind: attachment.kind,
					mediaType: attachment.mediaType,
					displayName: attachment.displayName,
					sizeBytes: attachment.sizeBytes,
					width: attachment.width,
					height: attachment.height,
					storageRef: attachment.storageRef,
					dataUrl: attachment.dataUrl,
					createdAt: attachment.createdAt,
				}, id, messageId, normalizedMessage.createdAt, `attachment-${index + 1}`))
				.filter((attachment): attachment is ConversationMessageAttachment => Boolean(attachment));
			if (attachments.length > 0) {
				normalizedMessage.attachments = attachments;
			}

			return normalizedMessage;
		})
		.filter((message): message is ConversationMessage => Boolean(message));
	const normalizedSession: ConversationSession = {
		id,
		title: readString(session.title) || DEFAULT_CONVERSATION_SESSION_TITLE,
		titleSource: inferCreatedTitleSource(session.title, session.titleSource),
		createdAt,
		updatedAt,
		messages,
	};
	const suiteId = readString(session.suiteId);
	const archivedAt = normalizeDateString(session.archivedAt, '');
	const currentMessageId = readString(session.currentMessageId) || messages[messages.length - 1]?.id;
	const titleGeneratedAt = normalizeOptionalDateString(session.titleGeneratedAt);
	const titleGenerationModelId = normalizeOptionalTitleMetadataString(session.titleGenerationModelId);
	const titleGenerationErrorCode = normalizeOptionalTitleMetadataString(session.titleGenerationErrorCode);

	if (session.modelSelection) {
		normalizedSession.modelSelection = {
			configurationId: session.modelSelection.configurationId,
			modelId: session.modelSelection.modelId,
		};
	}
	if (titleGeneratedAt) {
		normalizedSession.titleGeneratedAt = titleGeneratedAt;
	}
	if (titleGenerationModelId) {
		normalizedSession.titleGenerationModelId = titleGenerationModelId;
	}
	if (titleGenerationErrorCode) {
		normalizedSession.titleGenerationErrorCode = titleGenerationErrorCode;
	}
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
	const actionEvents = new Map<string, ConversationActionEvent>();
	let nextActionEventId = 1;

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
			const title = readString(input.title) || DEFAULT_CONVERSATION_SESSION_TITLE;
			const session: ConversationSession = {
				id,
				title,
				titleSource: inferCreatedTitleSource(title, input.titleSource),
				createdAt,
				updatedAt: createdAt,
				messages: [],
			};
			if (input.modelSelection) {
				session.modelSelection = {
					configurationId: input.modelSelection.configurationId,
					modelId: input.modelSelection.modelId,
				};
			}
			const suiteId = readString(input.suiteId);
			const titleGeneratedAt = normalizeOptionalDateString(input.titleGeneratedAt);
			const titleGenerationModelId = normalizeOptionalTitleMetadataString(input.titleGenerationModelId);
			const titleGenerationErrorCode = normalizeOptionalTitleMetadataString(input.titleGenerationErrorCode);

			if (titleGeneratedAt) {
				session.titleGeneratedAt = titleGeneratedAt;
			}
			if (titleGenerationModelId) {
				session.titleGenerationModelId = titleGenerationModelId;
			}
			if (titleGenerationErrorCode) {
				session.titleGenerationErrorCode = titleGenerationErrorCode;
			}
			if (suiteId) {
				session.suiteId = suiteId;
			}

			sessions.set(id, session);
			activeSessionId ??= id;

			return cloneSession(session);
		},
		async setSessionModel(input: SetSessionModelInput) {
			const session = requireSession(input.sessionId);
			if (!session) {
				return;
			}
			session.modelSelection = {
				configurationId: input.modelSelection.configurationId,
				modelId: input.modelSelection.modelId,
			};
			session.updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
		},
		async renameSession(input: RenameSessionInput) {
			const session = requireSession(input.sessionId);

			if (!session) {
				return;
			}

			session.title = readString(input.title) || DEFAULT_CONVERSATION_SESSION_TITLE;
			session.titleSource = 'user-renamed';
			session.titleGeneratedAt = undefined;
			session.titleGenerationModelId = undefined;
			session.titleGenerationErrorCode = undefined;
			session.updatedAt = normalizeDateString(input.updatedAt, nowIsoString());
		},
		async updateSessionTitle(input: UpdateSessionTitleInput) {
			const session = requireSession(input.sessionId);

			if (!session) {
				return { applied: false };
			}

			return applySessionTitleUpdate(session, input);
		},
		async deleteSession(input: DeleteSessionInput) {
			const sessionId = readString(input.sessionId);

			sessions.delete(sessionId);
			for (const [eventId, event] of actionEvents) {
				if (event.sessionId === sessionId) {
					actionEvents.delete(eventId);
				}
			}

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
			const attachments = (input.attachments ?? [])
				.map((attachment, index) => normalizeAttachment(attachment, session.id, message.id, createdAt, `attachment-${message.id}-${index + 1}`))
				.filter((attachment): attachment is ConversationMessageAttachment => Boolean(attachment));
			if (attachments.length > 0) {
				message.attachments = attachments;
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
		async getAiFailureDiagnostics(input = {}) {
			return summarizeAiFailures(getOrderedSessions(input), input);
		},
		async appendActionEvent(input: AppendActionEventInput) {
			const session = requireSession(input.sessionId);

			if (!session) {
				throw new Error(`Conversation session not found: ${input.sessionId}`);
			}

			const messageId = readString(input.messageId);

			if (messageId && !session.messages.some((message) => message.id === messageId)) {
				throw new Error(`Conversation message not found in session ${session.id}: ${messageId}`);
			}

			const actionEvent: ConversationActionEvent = {
				id: readString(input.id) || createSequentialId('action-event', nextActionEventId++),
				sessionId: session.id,
				eventKind: normalizeActionEventKind(input.eventKind),
				createdAt: normalizeDateString(input.createdAt, nowIsoString()),
			};
			const actionToken = readString(input.actionToken);
			const emotion = readString(input.emotion);
			const status = normalizeActionEventStatus(input.status);
			const errorCode = readString(input.errorCode);

			if (messageId) {
				actionEvent.messageId = messageId;
			}
			if (actionToken) {
				actionEvent.actionToken = actionToken;
			}
			if (emotion) {
				actionEvent.emotion = emotion;
			}
			if (status) {
				actionEvent.status = status;
			}
			if (errorCode) {
				actionEvent.errorCode = errorCode;
			}

			actionEvents.set(actionEvent.id, actionEvent);

			return cloneActionEvent(actionEvent);
		},
		async listActionEvents(input: ListActionEventsInput = {}) {
			const sessionId = readString(input.sessionId);
			const messageId = readString(input.messageId);
			const eventKind = input.eventKind ? normalizeActionEventKind(input.eventKind) : undefined;
			const results = Array.from(actionEvents.values())
				.filter((event) => !sessionId || event.sessionId === sessionId)
				.filter((event) => !messageId || event.messageId === messageId)
				.filter((event) => !eventKind || event.eventKind === eventKind)
				.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));

			return applyLimitOffset(results, input).map(cloneActionEvent);
		},
	};
}
