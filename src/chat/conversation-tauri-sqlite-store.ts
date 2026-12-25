import { invoke } from '@tauri-apps/api/core';

import type {
	AiFailureDiagnosticSummary,
	ConversationActionEvent,
	ConversationSession,
	ConversationSessionStore,
	MessageSearchResult,
	SessionSummary,
	UpdateSessionTitleResult,
} from './conversation-store';

export type ChatDatabaseStatus = {
	path: string;
	schemaVersion: number;
};

export type ConversationTauriSqliteInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export type ConversationTauriSqliteDriver = ConversationSessionStore & {
	initialize(): Promise<ChatDatabaseStatus>;
};

export function createConversationTauriSqliteDriver(
	invokeCommand: ConversationTauriSqliteInvoke = invoke,
): ConversationTauriSqliteDriver {
	return {
		initialize() {
			return invokeCommand<ChatDatabaseStatus>('initialize_chat_database');
		},
		listSessions(input = {}) {
			return invokeCommand<SessionSummary[]>('chat_list_sessions', { input });
		},
		getSession(input) {
			return invokeCommand<ConversationSession | undefined>('chat_get_session', { input });
		},
		createSession(input = {}) {
			return invokeCommand<ConversationSession>('chat_create_session', { input });
		},
		setSessionModel(input) {
			return invokeCommand<void>('chat_set_session_model', { input });
		},
		renameSession(input) {
			return invokeCommand<void>('chat_rename_session', { input });
		},
		updateSessionTitle(input) {
			return invokeCommand<UpdateSessionTitleResult>('chat_update_session_title', { input });
		},
		deleteSession(input) {
			return invokeCommand<void>('chat_delete_session', { input });
		},
		setCurrentMessage(input) {
			return invokeCommand<void>('chat_set_current_message', { input });
		},
		getActiveSessionId(suiteId) {
			return invokeCommand<string | undefined>('chat_get_active_session_id', suiteId ? { suiteId } : undefined);
		},
		setActiveSession(input) {
			return invokeCommand<void>('chat_set_active_session', { input });
		},
		searchMessages(input) {
			return invokeCommand<MessageSearchResult[]>('chat_search_messages', { input });
		},
		getAiFailureDiagnostics(input = {}) {
			return invokeCommand<AiFailureDiagnosticSummary[]>('chat_get_ai_failure_diagnostics', { input });
		},
		appendActionEvent(input) {
			return invokeCommand<ConversationActionEvent>('chat_append_action_event', { input });
		},
		listActionEvents(input = {}) {
			return invokeCommand<ConversationActionEvent[]>('chat_list_action_events', { input });
		},
	};
}

export function createConversationTauriSqliteStore(
	driver: ConversationTauriSqliteDriver = createConversationTauriSqliteDriver(),
): ConversationSessionStore {
	const { initialize: _initialize, ...store } = driver;
	return store;
}
