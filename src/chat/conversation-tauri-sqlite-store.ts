import { invoke } from '@tauri-apps/api/core';

import type {
	LinearizeSessionInput,
	ReplaceTailInput,
	ForkSessionInput,
	SetSessionArchivedInput,
	ActiveSessionInput,
	AiFailureDiagnosticSummary,
	AppendActionEventInput,
	AppendMessageInput,
	ConversationActionEvent,
	ConversationMessage,
	ConversationSession,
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

export type ChatDatabaseStatus = {
	path: string;
	schemaVersion: number;
};

export type ConversationTauriSqliteInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export type ConversationTauriSqliteDriver = {
	linearizeSession(input: LinearizeSessionInput): Promise<ConversationSession>;
	replaceTail(input: ReplaceTailInput): Promise<ConversationSession>;
	forkSession(input: ForkSessionInput): Promise<ConversationSession>;
	setSessionArchived(input: SetSessionArchivedInput): Promise<void>;
	initialize(): Promise<ChatDatabaseStatus>;
	getLocalStorageV1ImportedAt(): Promise<string | undefined>;
	markLocalStorageV1Imported(): Promise<string>;
	listSessions(input?: ListSessionsInput): Promise<SessionSummary[]>;
	getSession(input: GetSessionInput): Promise<ConversationSession | undefined>;
	createSession(input?: CreateSessionInput): Promise<ConversationSession>;
	setSessionModel(input: SetSessionModelInput): Promise<void>;
	renameSession(input: RenameSessionInput): Promise<void>;
	updateSessionTitle(input: UpdateSessionTitleInput): Promise<UpdateSessionTitleResult>;
	deleteSession(input: DeleteSessionInput): Promise<void>;
	appendMessage(input: AppendMessageInput): Promise<ConversationMessage>;
	updateMessageContent(input: UpdateMessageContentInput): Promise<ConversationMessage | undefined>;
	setCurrentMessage(input: SetCurrentMessageInput): Promise<void>;
	getActiveSessionId(): Promise<string | undefined>;
	setActiveSession(input: ActiveSessionInput): Promise<void>;
	searchMessages(input: SearchMessagesInput): Promise<MessageSearchResult[]>;
	getAiFailureDiagnostics(input?: GetAiFailureDiagnosticsInput): Promise<AiFailureDiagnosticSummary[]>;
	appendActionEvent(input: AppendActionEventInput): Promise<ConversationActionEvent>;
	listActionEvents(input?: ListActionEventsInput): Promise<ConversationActionEvent[]>;
};

export function createConversationTauriSqliteDriver(
	invokeCommand: ConversationTauriSqliteInvoke = invoke,
): ConversationTauriSqliteDriver {
	return {
		linearizeSession(input) {
			return invokeCommand<ConversationSession>('chat_linearize_session', { input });
		},
		replaceTail(input) {
			return invokeCommand<ConversationSession>('chat_replace_tail', { input });
		},
		forkSession(input) {
			return invokeCommand<ConversationSession>('chat_fork_session', { input });
		},
		setSessionArchived(input) {
			return invokeCommand<void>('chat_set_session_archived', { input });
		},
		initialize() {
			return invokeCommand<ChatDatabaseStatus>('initialize_chat_database');
		},
		getLocalStorageV1ImportedAt() {
			return invokeCommand<string | undefined>('chat_get_local_storage_v1_imported_at');
		},
		markLocalStorageV1Imported() {
			return invokeCommand<string>('chat_mark_local_storage_v1_imported');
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
		appendMessage(input) {
			return invokeCommand<ConversationMessage>('chat_append_message', { input });
		},
		updateMessageContent(input) {
			return invokeCommand<ConversationMessage | undefined>('chat_update_message_content', { input });
		},
		setCurrentMessage(input) {
			return invokeCommand<void>('chat_set_current_message', { input });
		},
		getActiveSessionId() {
			return invokeCommand<string | undefined>('chat_get_active_session_id');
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
): ConversationStore {
	return {
		linearizeSession(input) {
			return driver.linearizeSession(input);
		},
		replaceTail(input) {
			return driver.replaceTail(input);
		},
		forkSession(input) {
			return driver.forkSession(input);
		},
		setSessionArchived(input) {
			return driver.setSessionArchived(input);
		},
		listSessions(input) {
			return driver.listSessions(input);
		},
		getSession(input) {
			return driver.getSession(input);
		},
		createSession(input) {
			return driver.createSession(input);
		},
		setSessionModel(input) {
			return driver.setSessionModel(input);
		},
		renameSession(input) {
			return driver.renameSession(input);
		},
		updateSessionTitle(input) {
			return driver.updateSessionTitle(input);
		},
		deleteSession(input) {
			return driver.deleteSession(input);
		},
		appendMessage(input) {
			return driver.appendMessage(input);
		},
		updateMessageContent(input) {
			return driver.updateMessageContent(input);
		},
		setCurrentMessage(input) {
			return driver.setCurrentMessage(input);
		},
		getActiveSessionId() {
			return driver.getActiveSessionId();
		},
		setActiveSession(input) {
			return driver.setActiveSession(input);
		},
		searchMessages(input) {
			return driver.searchMessages(input);
		},
		getAiFailureDiagnostics(input) {
			return driver.getAiFailureDiagnostics(input);
		},
		appendActionEvent(input) {
			return driver.appendActionEvent(input);
		},
		listActionEvents(input) {
			return driver.listActionEvents(input);
		},
	};
}
