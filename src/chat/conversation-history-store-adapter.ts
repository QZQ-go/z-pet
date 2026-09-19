import { createMemoryConversationStore } from './conversation-memory-store';
import type {
	ConversationActionEvent,
	ConversationMessage,
	ConversationMessageMetadata,
	ConversationSession,
	ConversationStore,
} from './conversation-store';
import type {
	PetChatHistoryMessage,
	PetChatHistoryMessageMetadata,
	PetChatHistorySession,
	PetChatHistoryStore,
} from './pet-chat-history-store';

function metadataToConversation(metadata: PetChatHistoryMessageMetadata | undefined): ConversationMessageMetadata | undefined {
	if (!metadata) return undefined;
	const { provider, model, ...rest } = metadata;
	return { ...rest, providerId: provider, modelId: model };
}

function metadataToHistory(metadata: ConversationMessageMetadata | undefined): PetChatHistoryMessageMetadata | undefined {
	if (!metadata) return undefined;
	const { providerId, modelId, ...rest } = metadata;
	return { ...rest, provider: providerId, model: modelId };
}

function toConversationMessage(sessionId: string, message: PetChatHistoryMessage): ConversationMessage {
	return { ...message, sessionId, metadata: metadataToConversation(message.metadata) };
}

function toConversationSession(session: PetChatHistorySession): ConversationSession {
	return {
		...session,
		titleSource: session.titleSource ?? (session.title && session.title !== '未命名会话' ? 'user-renamed' : 'default'),
		messages: session.messages.map((message) => toConversationMessage(session.id, message)),
	};
}

function toHistorySession(session: ConversationSession): PetChatHistorySession {
	return {
		...session,
		messages: session.messages.map(({ sessionId: _sessionId, ...message }) => ({
			...message, metadata: metadataToHistory(message.metadata),
		})),
	};
}

// Serializing at the backing snapshot boundary also protects two adapters over the same history store.
const historyQueues = new WeakMap<PetChatHistoryStore, Promise<unknown>>();

export function createConversationStoreFromPetChatHistoryStore(historyStore: PetChatHistoryStore): ConversationStore {
	let actionEvents: ConversationActionEvent[] = [];
	function run<T>(operation: (store: ConversationStore) => Promise<T>, write = false): Promise<T> {
		const result = (historyQueues.get(historyStore) ?? Promise.resolve()).then(async () => {
			const snapshot = historyStore.getSnapshot({ preserveHistory: true });
			const candidate = createMemoryConversationStore({
				activeSessionId: snapshot.activeSessionId,
				sessions: snapshot.sessions.map(toConversationSession),
				legacyBackups: snapshot.legacyBackups?.map(toConversationSession),
				actionEvents,
			});
			const output = await operation(candidate);
			if (write) {
				const next = candidate.getSnapshot();
				// setItem is atomic. A quota/disk failure rejects before exposing the candidate state.
				historyStore.setSnapshot({
					schemaVersion: 1,
					linearHistoryVersion: 1,
					activeSessionId: next.activeSessionId,
					sessions: next.sessions?.map(toHistorySession) ?? [],
					legacyBackups: next.legacyBackups?.map(toHistorySession),
				}, { strict: true });
				actionEvents = [...(next.actionEvents ?? [])];
			}
			return output;
		});
		historyQueues.set(historyStore, result.catch(() => undefined));
		return result;
	}
	return {
		listSessions: (input) => run((store) => store.listSessions(input)),
		getSession: (input) => run((store) => store.getSession(input)),
		createSession: (input) => run((store) => store.createSession(input), true),
		setSessionModel: (input) => run((store) => store.setSessionModel(input), true),
		renameSession: (input) => run((store) => store.renameSession(input), true),
		updateSessionTitle: (input) => run((store) => store.updateSessionTitle(input), true),
		deleteSession: (input) => run((store) => store.deleteSession(input), true),
		appendMessage: (input) => run((store) => store.appendMessage(input), true),
		updateMessageContent: (input) => run((store) => store.updateMessageContent(input), true),
		setCurrentMessage: (input) => run((store) => store.setCurrentMessage(input), true),
		getActiveSessionId: () => run((store) => store.getActiveSessionId()),
		setActiveSession: (input) => run((store) => store.setActiveSession(input), true),
		searchMessages: (input) => run((store) => store.searchMessages(input)),
		getAiFailureDiagnostics: (input) => run((store) => store.getAiFailureDiagnostics(input)),
		appendActionEvent: (input) => run((store) => store.appendActionEvent(input), true),
		listActionEvents: (input) => run((store) => store.listActionEvents(input)),
		linearizeSession: (input) => run((store) => store.linearizeSession(input), true),
		replaceTail: (input) => run((store) => store.replaceTail(input), true),
		forkSession: (input) => run((store) => store.forkSession(input), true),
		setSessionArchived: (input) => run((store) => store.setSessionArchived(input), true),
	};
}
