import { invoke } from '@tauri-apps/api/core';

import type {
	ReplaceTailInput,
	ForkSessionInput,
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
	replaceTail(input: ReplaceTailInput): Promise<ConversationSession>;
	forkSession(input: ForkSessionInput): Promise<ConversationSession>;
	initialize(): Promise<ChatDatabaseStatus>;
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

/**
 * ZP-2026-0195.7：消息正文只由宿主轮次写入，WebView 写历史的 IPC 已删除。
 * 这四个方法只为满足 ConversationStore 形状而保留，调用即拒绝。
 */
function retiredWindowHistoryWrite(method: string): Promise<never> {
	return Promise.reject(new Error(`window-history-write-retired: ${method}`));
}

export function createConversationTauriSqliteDriver(
	invokeCommand: ConversationTauriSqliteInvoke = invoke,
): ConversationTauriSqliteDriver {
	return {
		replaceTail() {
			return retiredWindowHistoryWrite('replaceTail');
		},
		forkSession() {
			return retiredWindowHistoryWrite('forkSession');
		},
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
		appendMessage() {
			return retiredWindowHistoryWrite('appendMessage');
		},
		updateMessageContent() {
			return retiredWindowHistoryWrite('updateMessageContent');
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
		replaceTail(input) {
			return driver.replaceTail(input);
		},
		forkSession(input) {
			return driver.forkSession(input);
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
