import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { createConversationStoreFromPetChatHistoryStore } from './conversation-history-store-adapter';
import { createStoragePetChatHistoryStore, type PetChatHistoryStore } from './pet-chat-history-store';
import { createConversationTauriSqliteDriver, createConversationTauriSqliteStore } from './conversation-tauri-sqlite-store';
import type { ConversationSessionStore } from './conversation-store';

export type ConversationPersistenceState =
	| { status: 'ready'; backend: 'sqlite' | 'browser-local' | 'injected' }
	| { status: 'unavailable'; backend: 'sqlite' | 'browser-local' };

export type ConversationPersistenceResolution = {
	state: ConversationPersistenceState;
	store?: ConversationSessionStore;
};

export function hasDesktopConversationRuntime(): boolean {
	return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

export async function resolveConversationPersistence(options: {
	conversationStore?: ConversationSessionStore;
	chatHistoryStore?: PetChatHistoryStore;
} = {}): Promise<ConversationPersistenceResolution> {
	if (options.conversationStore) {
		return { state: { status: 'ready', backend: 'injected' }, store: options.conversationStore };
	}
	const backend = hasDesktopConversationRuntime() ? 'sqlite' : 'browser-local';
	try {
		if (backend === 'sqlite') {
			const driver = createConversationTauriSqliteDriver();
			await driver.initialize();
			return { state: { status: 'ready', backend }, store: createConversationTauriSqliteStore(driver) };
		}
		const history = options.chatHistoryStore ?? createStoragePetChatHistoryStore(window.localStorage, { strictRead: true });
		history.getSnapshot();
		return { state: { status: 'ready', backend }, store: createConversationStoreFromPetChatHistoryStore(history) };
	} catch {
		// Native errors can contain paths or SQL. Only the storage boundary is diagnostic data.
		recordRendererDiagnostic({
			surface: 'chat', category: 'chat-persistence-initialize', severity: 'error',
			message: 'Conversation storage unavailable; sending is blocked.',
			payload: { backend, fallback: false },
		});
		return { state: { status: 'unavailable', backend } };
	}
}
