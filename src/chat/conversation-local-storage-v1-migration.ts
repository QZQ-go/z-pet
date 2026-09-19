import { getLegacyConversationPaths } from './conversation-linear-history';
import type { ConversationSession, ConversationStore } from './conversation-store';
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

	const { provider, model, ...metadata } = message.metadata;
	return { ...metadata, providerId: provider, modelId: model };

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

		const snapshot = sanitizePetChatHistorySnapshot(readStoredSnapshot(input.storage, input.historyKey), { preserveHistory: true });

		if (snapshot.sessions.length === 0) {
			return { status: 'skipped', reason: 'empty' };
		}

		// Validate every source before touching the destination. Never silently repair a missing parent.
		const sources = snapshot.sessions.map((session): ConversationSession => ({
			...session, titleSource: session.titleSource ?? inferLegacySessionTitleSource(session.title),
			messages: session.messages.map((message) => ({ ...message, sessionId: session.id, metadata: metadataToConversation(message) })),
		}));
		for (const session of sources) getLegacyConversationPaths(session);
		let messagesImported = 0;
		const orderedSessions = [...sources].reverse();

		for (const session of orderedSessions) {
			const existing = await input.store.getSession({ sessionId: session.id });
			// A prior interrupted import may already have completed and linearized this session.
			if (existing?.linearHistory) {
				messagesImported += session.messages.length;
				continue;
			}
			if (!existing) await input.store.createSession({
				legacyImport: true,
				id: session.id,
				title: session.title,
				titleSource: inferLegacySessionTitleSource(session.title),
				createdAt: session.createdAt,
				modelSelection: session.modelSelection,
				suiteId: session.suiteId,
			});

			const paths = getLegacyConversationPaths(session);
			const orderedMessages = new Map([...paths.selected, ...paths.alternatives.flat()].map((message) => [message.id, message]));
			const existingIds = new Set(existing?.messages.map((message) => message.id));
			for (const message of orderedMessages.values()) {
				if (!existingIds.has(message.id)) await input.store.appendMessage({
					id: message.id, sessionId: session.id, parentId: message.parentId,
					role: message.role, content: message.content,
					includeInAiHistory: message.includeInAiHistory,
					createdAt: message.createdAt, metadata: message.metadata,
					attachments: message.attachments,
				});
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
			await input.store.linearizeSession({ sessionId: session.id });
			if (session.archivedAt) await input.store.setSessionArchived({ sessionId: session.id, archived: true });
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
