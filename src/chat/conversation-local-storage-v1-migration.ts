import type { ConversationStore } from './conversation-store';
import type { ConversationMessageMetadata } from './conversation-store';
import {
	sanitizePetChatHistorySnapshot,
	type PetChatHistorySnapshot,
	type PetChatHistoryStorage,
} from './pet-chat-history-store';
import type { ConversationTauriSqliteDriver } from './conversation-tauri-sqlite-store';

const DEFAULT_CONVERSATION_SESSION_TITLE = '未命名会话';

export type LocalStorageV1MigrationResult =
	| { status: 'skipped'; reason: 'already-imported' | 'empty' }
	| { status: 'imported'; sessionsImported: number; messagesImported: number; importedAt: string }
	| { status: 'failed'; error: unknown };

function metadataToConversation(message: PetChatHistorySnapshot['sessions'][number]['messages'][number]): ConversationMessageMetadata | undefined {
	if (!message.metadata) {
		return undefined;
	}

	const metadata = {
		providerId: message.metadata.provider,
		modelId: message.metadata.model,
		apiFormat: message.metadata.apiFormat,
		errorCode: message.metadata.errorCode,
	};
	const entries = Object.entries(metadata).filter(([, value]) => typeof value === 'string' && value.trim());

	return entries.length > 0 ? Object.fromEntries(entries) as ConversationMessageMetadata : undefined;
}

function inferLegacySessionTitleSource(title: string): 'default' | 'user-renamed' {
	const normalizedTitle = title.trim();

	return !normalizedTitle || normalizedTitle === DEFAULT_CONVERSATION_SESSION_TITLE
		? 'default'
		: 'user-renamed';
}

export async function migrateLocalStorageV1ChatHistoryToSqlite(input: {
	storage: Pick<PetChatHistoryStorage, 'getItem'> | undefined;
	driver: Pick<ConversationTauriSqliteDriver, 'getLocalStorageV1ImportedAt' | 'markLocalStorageV1Imported'>;
	store: ConversationStore;
	historyKey: string;
}): Promise<LocalStorageV1MigrationResult> {
	try {
		const importedAt = await input.driver.getLocalStorageV1ImportedAt();

		if (importedAt) {
			return { status: 'skipped', reason: 'already-imported' };
		}

		const snapshot = sanitizePetChatHistorySnapshot(readStoredSnapshot(input.storage, input.historyKey));

		if (snapshot.sessions.length === 0) {
			return { status: 'skipped', reason: 'empty' };
		}

		let messagesImported = 0;
		const orderedSessions = [...snapshot.sessions].reverse();

		for (const session of orderedSessions) {
			await input.store.createSession({
				id: session.id,
				title: session.title,
				titleSource: inferLegacySessionTitleSource(session.title),
				createdAt: session.createdAt,
				modelSelection: session.modelSelection,
			});

			const importedMessageIds = new Set<string>();

			for (const message of session.messages) {
				const parentId = message.parentId && importedMessageIds.has(message.parentId)
					? message.parentId
					: undefined;

				await input.store.appendMessage({
					id: message.id,
					sessionId: session.id,
					parentId,
					role: message.role,
					content: message.content,
					includeInAiHistory: message.includeInAiHistory,
					createdAt: message.createdAt,
					metadata: metadataToConversation(message),
				});
				importedMessageIds.add(message.id);
				messagesImported += 1;
			}

			const currentMessageId = session.currentMessageId && session.messages.some((message) => message.id === session.currentMessageId)
				? session.currentMessageId
				: undefined;

			await input.store.setCurrentMessage({
				sessionId: session.id,
				messageId: currentMessageId,
				updatedAt: session.updatedAt,
			});
			await input.store.updateSessionTitle({
				sessionId: session.id,
				title: session.title,
				titleSource: inferLegacySessionTitleSource(session.title),
				updatedAt: session.updatedAt,
			});
		}

		await input.store.setActiveSession({ sessionId: snapshot.activeSessionId });
		const markedImportedAt = await input.driver.markLocalStorageV1Imported();

		return {
			status: 'imported',
			sessionsImported: snapshot.sessions.length,
			messagesImported,
			importedAt: markedImportedAt,
		};
	} catch (error) {
		return { status: 'failed', error };
	}
}

function readStoredSnapshot(
	storage: Pick<PetChatHistoryStorage, 'getItem'> | undefined,
	historyKey: string,
): unknown {
	let stored: string | null;

	try {
		stored = storage?.getItem(historyKey) ?? null;
	} catch {
		return undefined;
	}

	if (!stored) {
		return undefined;
	}

	try {
		return JSON.parse(stored);
	} catch {
		return undefined;
	}
}
