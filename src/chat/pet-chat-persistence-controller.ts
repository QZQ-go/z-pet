import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import type {
	AppendMessageAttachmentInput,
	ConversationMessageAttachment,
	ConversationStore,
} from './conversation-store';
import {
	createMessagePersistenceMetadata,
	fromPersistedDate,
	getCurrentMessageId,
	getPersistedSessionTitle,
	toConversationRole,
	toPersistedDate,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';

export interface PetChatPersistenceController {
	readonly hasLocalConversationChanges: boolean;
	queue(operation: () => Promise<void>): void;
	ensureSessionPersisted(session: PetChatSession, titleSource?: PetChatSession['titleSource']): Promise<void>;
	markSessionPersisted(sessionId: string): void;
	replacePersistedSessionIds(sessionIds: readonly string[]): void;
	persistActiveSession(sessionId: string | undefined): void;
	persistSessionCreated(session: PetChatSession): void;
	persistSessionModel(session: PetChatSession): void;
	persistSessionRenamed(session: PetChatSession): void;
	persistSessionDeleted(deletedSessionId: string, nextActiveSessionId: string | undefined): void;
	persistMessageAppended(session: PetChatSession, message: PetChatMessage): void;
	persistSessionFallbackTitle(session: PetChatSession, expectedUpdatedAt: number): void;
	persistGeneratedSessionTitle(input: PersistGeneratedSessionTitleInput): void;
	persistSessionTitleGenerationFailure(input: PersistSessionTitleGenerationFailureInput): void;
	persistMessageContent(session: PetChatSession, message: PetChatMessage): void;
	persistCurrentMessage(session: PetChatSession): void;
}

export interface CreatePetChatPersistenceControllerOptions {
	conversationStore?: ConversationStore;
	attachmentStorage?: ChatAttachmentStorageDriver;
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
}

export interface PersistGeneratedSessionTitleInput {
	session: PetChatSession;
	title: string;
	modelId: string;
	expectedUpdatedAt: number;
}

export interface PersistSessionTitleGenerationFailureInput {
	session: PetChatSession;
	errorCode: string;
	modelId?: string;
	expectedUpdatedAt: number;
}

export function createPetChatPersistenceController({
	conversationStore,
	attachmentStorage,
	getSessionById,
}: CreatePetChatPersistenceControllerOptions): PetChatPersistenceController {
	let persistenceQueue: Promise<void> = Promise.resolve();
	let hasLocalConversationChanges = false;
	const persistedSessionIds = new Set<string>();

	function queue(operation: () => Promise<void>): void {
		if (!conversationStore) {
			return;
		}

		persistenceQueue = persistenceQueue
			.then(operation)
			.catch(() => {
				// Conversation persistence is recoverable. The in-memory chat state remains
				// authoritative for the current window even if the async backing store fails.
			});
	}

	function markLocalConversationChanged(): void {
		hasLocalConversationChanges = true;
	}

	function ensureSessionPersisted(session: PetChatSession, titleSource = session.titleSource ?? 'default'): Promise<void> {
		if (!conversationStore || persistedSessionIds.has(session.id)) {
			return Promise.resolve();
		}

		return conversationStore.createSession({
			id: session.id,
			title: getPersistedSessionTitle(session),
			titleSource,
			createdAt: toPersistedDate(session.createdAt),
			suiteId: session.suiteId,
			modelSelection: session.modelSelection ? { ...session.modelSelection } : undefined,
		}).then(() => {
			persistedSessionIds.add(session.id);
		});
	}

	return {
		get hasLocalConversationChanges() {
			return hasLocalConversationChanges;
		},

		queue,

		ensureSessionPersisted,

		markSessionPersisted(sessionId) {
			persistedSessionIds.add(sessionId);
		},

		replacePersistedSessionIds(sessionIds) {
			persistedSessionIds.clear();
			for (const sessionId of sessionIds) {
				persistedSessionIds.add(sessionId);
			}
		},

		persistActiveSession(sessionId) {
			const store = conversationStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			queue(() => store.setActiveSession({ sessionId }));
		},

		persistSessionCreated(session) {
			const store = conversationStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			queue(async () => {
				await store.createSession({
					id: session.id,
					title: getPersistedSessionTitle(session),
					titleSource: session.titleSource ?? 'default',
					createdAt: toPersistedDate(session.createdAt),
					suiteId: session.suiteId,
					modelSelection: session.modelSelection ? { ...session.modelSelection } : undefined,
				});
				persistedSessionIds.add(session.id);
				await store.setActiveSession({ sessionId: session.id });
			});
		},

		persistSessionModel(session) {
			const store = conversationStore;
			if (!store || !session.modelSelection) {
				return;
			}

			markLocalConversationChanged();
			const sessionId = session.id;
			const modelSelection = { ...session.modelSelection };
			const updatedAt = toPersistedDate(session.updatedAt);
			queue(async () => {
				await ensureSessionPersisted(session);
				await store.setSessionModel({ sessionId, modelSelection, updatedAt });
			});
		},

		persistSessionRenamed(session) {
			const store = conversationStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			queue(() => store.renameSession({
				sessionId: session.id,
				title: getPersistedSessionTitle(session),
				updatedAt: toPersistedDate(session.updatedAt),
			}));
		},

		persistSessionDeleted(deletedSessionId, nextActiveSessionId) {
			const store = conversationStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			queue(async () => {
				await store.deleteSession({ sessionId: deletedSessionId });
				await attachmentStorage?.deleteSessionAttachments(deletedSessionId).catch(() => undefined);
				persistedSessionIds.delete(deletedSessionId);
				await store.setActiveSession({ sessionId: nextActiveSessionId });
			});
		},

		persistMessageAppended(session, message) {
			const store = conversationStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			queue(async () => {
				await ensureSessionPersisted(session);

				await store.appendMessage({
					id: message.id,
					sessionId: session.id,
					parentId: message.parentId,
					role: toConversationRole(message),
					content: message.text,
					includeInAiHistory: message.includeInAiHistory,
					createdAt: toPersistedDate(message.createdAt),
					metadata: createMessagePersistenceMetadata(message),
					attachments: message.attachments?.map(toAppendMessageAttachmentInput),
				});
			});
		},

		persistSessionFallbackTitle(session, expectedUpdatedAt) {
			const store = conversationStore;
			if (!store || session.titleSource !== 'first-user-message') {
				return;
			}

			markLocalConversationChanged();
			const title = getPersistedSessionTitle(session);
			queue(async () => {
				await ensureSessionPersisted(session, 'first-user-message');

				await store.updateSessionTitle({
					sessionId: session.id,
					title,
					titleSource: 'first-user-message',
					expectedTitleSources: ['default', 'first-user-message'],
					expectedUpdatedAt: toPersistedDate(expectedUpdatedAt),
					updatedAt: toPersistedDate(session.updatedAt),
				});
			});
		},

		persistGeneratedSessionTitle({
			session,
			title,
			modelId,
			expectedUpdatedAt,
		}) {
			const store = conversationStore;
			if (!store || session.titleSource !== 'ai-generated') {
				return;
			}

			markLocalConversationChanged();
			queue(async () => {
				const result = await store.updateSessionTitle({
					sessionId: session.id,
					title,
					titleSource: 'ai-generated',
					titleGeneratedAt: session.titleGeneratedAt,
					titleGenerationModelId: modelId,
					expectedTitleSources: ['first-user-message'],
					expectedUpdatedAt: toPersistedDate(expectedUpdatedAt),
					updatedAt: toPersistedDate(session.updatedAt),
				});

				if (!result.applied && result.session) {
					const currentSession = getSessionById(session.id);
					if (currentSession) {
						currentSession.title = result.session.title;
						currentSession.titleSource = result.session.titleSource;
						currentSession.titleGeneratedAt = result.session.titleGeneratedAt;
						currentSession.titleGenerationModelId = result.session.titleGenerationModelId;
						currentSession.titleGenerationErrorCode = result.session.titleGenerationErrorCode;
						currentSession.updatedAt = fromPersistedDate(result.session.updatedAt);
					}
				}
			});
		},

		persistSessionTitleGenerationFailure({
			session,
			errorCode,
			modelId,
			expectedUpdatedAt,
		}) {
			const store = conversationStore;
			if (!store || session.titleSource !== 'first-user-message') {
				return;
			}

			markLocalConversationChanged();
			const title = getPersistedSessionTitle(session);
			queue(() => store.updateSessionTitle({
				sessionId: session.id,
				title,
				titleSource: 'first-user-message',
				titleGenerationErrorCode: errorCode,
				titleGenerationModelId: modelId,
				expectedTitleSources: ['first-user-message'],
				expectedUpdatedAt: toPersistedDate(expectedUpdatedAt),
				updatedAt: toPersistedDate(session.updatedAt),
			}).then(() => undefined));
		},

		persistMessageContent(session, message) {
			const store = conversationStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			queue(() => store.updateMessageContent({
				sessionId: session.id,
				messageId: message.id,
				content: message.text,
				updatedAt: toPersistedDate(session.updatedAt),
				metadata: createMessagePersistenceMetadata(message),
			}).then(() => undefined));
		},

		persistCurrentMessage(session) {
			const store = conversationStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			queue(() => store.setCurrentMessage({
				sessionId: session.id,
				messageId: getCurrentMessageId(session),
				updatedAt: toPersistedDate(session.updatedAt),
			}));
		},
	};
}

function toAppendMessageAttachmentInput(attachment: ConversationMessageAttachment): AppendMessageAttachmentInput {
	return {
		id: attachment.id,
		kind: attachment.kind,
		mediaType: attachment.mediaType,
		displayName: attachment.displayName,
		sizeBytes: attachment.sizeBytes,
		width: attachment.width,
		height: attachment.height,
		storageRef: attachment.storageRef,
		createdAt: attachment.createdAt,
	};
}
