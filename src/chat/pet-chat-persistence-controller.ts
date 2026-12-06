import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import type {
	AppendMessageAttachmentInput,
	AppendMessageInput,
	ConversationMessageAttachment,
	ConversationSessionStore,
	ConversationStore,
} from './conversation-store';
import {
	createMessagePersistenceMetadata,
	fromPersistedDate,
	getCurrentMessageId,
	hydrateConversationSession,
	getPersistedSessionTitle,
	toConversationRole,
	toPersistedDate,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';

export interface PetChatPersistenceController {
	readonly hasLocalConversationChanges: boolean;
	readonly hasPendingWrites: boolean;
	queue(operation: () => Promise<void>, sessionId?: string): void;
	flush(sessionId?: string): Promise<void>;
	retryFailedWrites(sessionId?: string): Promise<readonly (string | undefined)[]>;
	discardFailedWrites(sessionId: string | undefined): void;
	appendUserMessage(session: PetChatSession, message: PetChatMessage): Promise<void>;
	replaceTail(session: PetChatSession, messageId: string, replacement?: PetChatMessage): Promise<PetChatSession>;
	forkSession(session: PetChatSession, messageId: string): Promise<PetChatSession>;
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
	persistMessageContent(session: PetChatSession, message: PetChatMessage, options?: { immediate?: boolean }): void;
	persistCurrentMessage(session: PetChatSession): void;
}

export interface CreatePetChatPersistenceControllerOptions {
	conversationStore?: ConversationSessionStore;
	attachmentStorage?: ChatAttachmentStorageDriver;
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
	onWriteFailure?: (sessionId?: string) => void;
	messageContentWriteDelayMs?: number;
	setTimeout?: (handler: () => void, timeout: number) => unknown;
	clearTimeout?: (handle: unknown) => void;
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
	onWriteFailure,
	messageContentWriteDelayMs = 300,
	setTimeout: scheduleTimeout = globalThis.setTimeout,
	clearTimeout: cancelTimeout = (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}: CreatePetChatPersistenceControllerOptions): PetChatPersistenceController {
	const messageStore = conversationStore && supportsMessageWrites(conversationStore) ? conversationStore : undefined;
	let persistenceQueue: Promise<void> = Promise.resolve();
	let hasLocalConversationChanges = false;
	const writeFailures = new Map<string | undefined, unknown>();
	type QueuedWrite = { operation: () => Promise<void>; sessionId?: string };
	let failedWrites: QueuedWrite[] = [];
	const persistedSessionIds = new Set<string>();
	const pendingMessageContentUpdates = new Map<string, Parameters<ConversationStore['updateMessageContent']>[0]>();
	let messageContentWriteTimer: unknown;
	let pendingWrites = 0;

	async function executeWrite(write: QueuedWrite): Promise<void> {
		const { operation, sessionId } = write;
		if (sessionId !== undefined && writeFailures.has(sessionId)) {
			failedWrites.push(write);
			onWriteFailure?.(sessionId);
			return;
		}
		try {
			await operation();
		} catch (error) {
			writeFailures.set(sessionId, error);
			failedWrites.push(write);
			onWriteFailure?.(sessionId);
		}
	}

	function enqueue(operation: () => Promise<void>): void {
		pendingWrites += 1;
		persistenceQueue = persistenceQueue.then(operation).finally(() => { pendingWrites -= 1; });
	}

	function queue(operation: () => Promise<void>, sessionId?: string): void {
		if (!conversationStore) return;
		enqueue(() => executeWrite({ operation, sessionId }));
	}

	function enqueuePendingMessageContentUpdates(): void {
		if (!messageStore) return;
		if (messageContentWriteTimer !== undefined) {
			cancelTimeout(messageContentWriteTimer);
			messageContentWriteTimer = undefined;
		}
		const updates = [...pendingMessageContentUpdates.values()];
		pendingMessageContentUpdates.clear();
		for (const update of updates) {
			queue(async () => {
				const persisted = await messageStore.updateMessageContent(update);
				if (!persisted) {
					throw new Error(`CHAT_HISTORY_MESSAGE_NOT_FOUND: ${update.messageId}`);
				}
			}, update.sessionId);
		}
	}

	function schedulePendingMessageContentUpdates(): void {
		if (messageContentWriteTimer !== undefined) {
			return;
		}
		messageContentWriteTimer = scheduleTimeout(() => {
			messageContentWriteTimer = undefined;
			enqueuePendingMessageContentUpdates();
		}, Math.max(0, messageContentWriteDelayMs));
	}

	async function flush(sessionId?: string): Promise<void> {
		enqueuePendingMessageContentUpdates();
		await persistenceQueue;
		throwWriteFailure(sessionId);
	}

	function throwWriteFailure(sessionId?: string): void {
		const failure = sessionId !== undefined
			? writeFailures.get(sessionId)
			: writeFailures.values().next().value;
		if (failure) {
			throw failure;
		}
	}

	async function retryFailedWrites(sessionId?: string): Promise<readonly (string | undefined)[]> {
		enqueuePendingMessageContentUpdates();
		const retriedSessionIds = new Set<string | undefined>();
		enqueue(async () => {
			const retries = sessionId === undefined ? failedWrites : failedWrites.filter((retry) => retry.sessionId === sessionId);
			failedWrites = sessionId === undefined ? [] : failedWrites.filter((retry) => retry.sessionId !== sessionId);
			for (const retry of retries) retriedSessionIds.add(retry.sessionId);
			for (const id of retriedSessionIds) writeFailures.delete(id);
			for (const retry of retries) await executeWrite(retry);
		});
		await persistenceQueue;
		throwWriteFailure(sessionId);
		return [...retriedSessionIds];
	}

	function discardFailedWrites(sessionId: string | undefined): void {
		for (let index = failedWrites.length - 1; index >= 0; index -= 1) {
			if (failedWrites[index].sessionId === sessionId) failedWrites.splice(index, 1);
		}
		writeFailures.delete(sessionId);
	}

	function messageInput(session: PetChatSession, message: PetChatMessage): AppendMessageInput {
		return {
			id: message.id, sessionId: session.id, parentId: message.parentId,
			role: toConversationRole(message), content: message.text,
			includeInAiHistory: message.includeInAiHistory, createdAt: toPersistedDate(message.createdAt),
			metadata: createMessagePersistenceMetadata(message),
			attachments: message.attachments?.map(toAppendMessageAttachmentInput),
			expectedHistoryRevision: session.historyRevision ?? 0,
		};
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
		get hasPendingWrites() {
			return pendingWrites > 0 || pendingMessageContentUpdates.size > 0 || failedWrites.length > 0;
		},

		queue,
		flush,
		retryFailedWrites,
		discardFailedWrites,
		async appendUserMessage(session, message) {
			markLocalConversationChanged();
			const input = messageInput(session, message);
			await flush(session.id);
			if (!messageStore) return;
			queue(async () => {
				await ensureSessionPersisted(session);
				await messageStore.appendMessage(input);
			}, session.id);
			try {
				await flush(session.id);
			} catch (error) {
				// A rejected user submission stays in the composer, never in a replay queue.
				discardFailedWrites(session.id);
				throw error;
			}
		},

		async replaceTail(session, messageId, replacement) {
			const index = session.messages.findIndex((message) => message.id === messageId);
			if (index < 0) throw new Error('Message is no longer available');
			const input = {
				sessionId: session.id, fromMessageId: messageId,
				expectedHistoryRevision: session.historyRevision ?? 0,
				expectedMessageIds: session.messages.map((message) => message.id),
				replacement: replacement ? messageInput(session, replacement) : undefined,
			};
			await flush(session.id);
			if (messageStore) {
				await ensureSessionPersisted(session);
				const result = await messageStore.replaceTail(input);
				markLocalConversationChanged();
				return hydrateConversationSession(result);
			}
			const messages = session.messages.slice(0, index);
			if (replacement) messages.push({ ...replacement, parentId: messages[messages.length - 1]?.id });
			const result = { ...session, messages, linearHistory: true, historyRevision: (session.historyRevision ?? 0) + 1 };
			markSessionUpdated(result);
			return result;
		},

		async forkSession(session, messageId) {
			const index = session.messages.findIndex((message) => message.id === messageId);
			if (index < 0) throw new Error('Message is no longer available');
			const input = {
				sessionId: session.id, messageId, expectedHistoryRevision: session.historyRevision ?? 0,
				expectedMessageIds: session.messages.map((message) => message.id),
				title: `${getPersistedSessionTitle(session)} · 分支`,
			};
			await flush(session.id);
			if (messageStore) {
				await ensureSessionPersisted(session);
				const result = await messageStore.forkSession(input);
				persistedSessionIds.add(result.id);
				markLocalConversationChanged();
				return hydrateConversationSession(result);
			}
			const id = `session-${crypto.randomUUID()}`;
			let parentId: string | undefined;
			const messages = session.messages.slice(0, index + 1).map((message, sequence) => {
				const messageId = `message-${crypto.randomUUID()}`;
				const copy = { ...message, id: messageId, parentId, sequence,
					origin: message.origin ?? { sessionId: session.id, messageId: message.id },
					attachments: message.attachments?.map((attachment) => ({ ...attachment, id: `attachment-${crypto.randomUUID()}`, sessionId: id, messageId })),
				};
				parentId = messageId;
				return copy;
			});
			const result: PetChatSession = { ...session, id, title: input.title, titleSource: 'user-renamed',
				createdAt: Date.now(), messages, linearHistory: true, historyRevision: 0,
				forkedFrom: { sessionId: session.id, messageId },
			};
			markSessionUpdated(result);
			return result;
		},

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
			queue(() => store.setActiveSession({ sessionId }), sessionId);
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
			}, session.id);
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
			}, sessionId);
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
			}), session.id);
		},

			persistSessionDeleted(deletedSessionId, nextActiveSessionId) {
				const store = conversationStore;
				if (!store) {
					return;
				}

				for (const [key, update] of pendingMessageContentUpdates.entries()) {
					if (update.sessionId === deletedSessionId) {
						pendingMessageContentUpdates.delete(key);
					}
				}
				writeFailures.delete(deletedSessionId);
				for (let index = failedWrites.length - 1; index >= 0; index -= 1) {
					if (failedWrites[index]?.sessionId === deletedSessionId) {
						failedWrites.splice(index, 1);
					}
				}
				markLocalConversationChanged();
				queue(async () => {
					await store.deleteSession({ sessionId: deletedSessionId });
					await attachmentStorage?.deleteSessionAttachments(deletedSessionId).catch(() => undefined);
					persistedSessionIds.delete(deletedSessionId);
					await store.setActiveSession({ sessionId: nextActiveSessionId });
				}, deletedSessionId);
			},

		persistMessageAppended(session, message) {
			const store = messageStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			const input = messageInput(session, message);
			queue(async () => {
				await ensureSessionPersisted(session);
				await store.appendMessage(input);
			}, session.id);
		},

		persistSessionFallbackTitle(session, expectedUpdatedAt) {
			const store = conversationStore;
			if (!store || session.titleSource !== 'first-user-message') {
				return;
			}

			const expectedHistoryRevision = session.historyRevision ?? 0;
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
					expectedHistoryRevision,
					updatedAt: toPersistedDate(session.updatedAt),
				});
			}, session.id);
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

			const expectedHistoryRevision = session.historyRevision ?? 0;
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
					expectedHistoryRevision,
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
			}, session.id);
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

			const expectedHistoryRevision = session.historyRevision ?? 0;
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
					expectedHistoryRevision,
				updatedAt: toPersistedDate(session.updatedAt),
			}).then(() => undefined), session.id);
		},

		persistMessageContent(session, message, options) {
			const store = messageStore;
			if (!store) {
				return;
			}

			markLocalConversationChanged();
			const update = {
				sessionId: session.id,
				messageId: message.id,
				content: message.text,
				expectedHistoryRevision: session.historyRevision ?? 0,
				updatedAt: toPersistedDate(session.updatedAt),
				metadata: createMessagePersistenceMetadata(message),
				includeInAiHistory: message.includeInAiHistory,
			};
			pendingMessageContentUpdates.set(`${session.id}\0${message.id}`, update);
			if (options?.immediate) enqueuePendingMessageContentUpdates();
			else schedulePendingMessageContentUpdates();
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
			}), session.id);
		},
	};
}

function supportsMessageWrites(store: ConversationSessionStore): store is ConversationStore {
	return 'appendMessage' in store && 'updateMessageContent' in store && 'replaceTail' in store && 'forkSession' in store;
}

function markSessionUpdated(session: PetChatSession): void {
	session.currentMessageId = session.messages[session.messages.length - 1]?.id;
	session.updatedAt = Date.now();
	session.messageCount = session.messages.length;
	session.previewText = session.messages[session.messages.length - 1]?.text;
	session.isHydrated = true;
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
