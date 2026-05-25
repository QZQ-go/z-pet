export type ConversationMessageRole = 'user' | 'assistant' | 'system';

export type ConversationMessageMetadata = {
	providerId?: string;
	modelId?: string;
	apiFormat?: string;
	errorCode?: string;
};

export type ConversationMessage = {
	id: string;
	sessionId: string;
	parentId?: string;
	role: ConversationMessageRole;
	content: string;
	includeInAiHistory: boolean;
	createdAt: string;
	metadata?: ConversationMessageMetadata;
};

export type ConversationSession = {
	id: string;
	title: string;
	suiteId?: string;
	createdAt: string;
	updatedAt: string;
	currentMessageId?: string;
	archivedAt?: string;
	messages: ConversationMessage[];
};

export type SessionSummary = Omit<ConversationSession, 'messages'> & {
	messageCount: number;
	preview?: string;
};

export type MessageSearchResult = {
	sessionId: string;
	sessionTitle: string;
	message: ConversationMessage;
};

export type ListSessionsInput = {
	limit?: number;
	offset?: number;
	includeArchived?: boolean;
};

export type GetSessionInput = {
	sessionId: string;
};

export type CreateSessionInput = {
	id?: string;
	title?: string;
	suiteId?: string;
	createdAt?: string;
};

export type RenameSessionInput = {
	sessionId: string;
	title: string;
	updatedAt?: string;
};

export type DeleteSessionInput = {
	sessionId: string;
};

export type AppendMessageInput = {
	id?: string;
	sessionId: string;
	parentId?: string;
	role: ConversationMessageRole;
	content: string;
	includeInAiHistory?: boolean;
	createdAt?: string;
	metadata?: ConversationMessageMetadata;
};

export type UpdateMessageContentInput = {
	sessionId: string;
	messageId: string;
	content: string;
	updatedAt?: string;
	metadata?: ConversationMessageMetadata;
};

export type SetCurrentMessageInput = {
	sessionId: string;
	messageId?: string;
	updatedAt?: string;
};

export type SearchMessagesInput = {
	query: string;
	limit?: number;
	offset?: number;
	includeArchived?: boolean;
};

export type ActiveSessionInput = {
	sessionId?: string;
};

export type ConversationStore = {
	listSessions(input?: ListSessionsInput): Promise<SessionSummary[]>;
	getSession(input: GetSessionInput): Promise<ConversationSession | undefined>;
	createSession(input?: CreateSessionInput): Promise<ConversationSession>;
	renameSession(input: RenameSessionInput): Promise<void>;
	deleteSession(input: DeleteSessionInput): Promise<void>;
	appendMessage(input: AppendMessageInput): Promise<ConversationMessage>;
	updateMessageContent(input: UpdateMessageContentInput): Promise<ConversationMessage | undefined>;
	setCurrentMessage(input: SetCurrentMessageInput): Promise<void>;
	getActiveSessionId(): Promise<string | undefined>;
	setActiveSession(input: ActiveSessionInput): Promise<void>;
	searchMessages(input: SearchMessagesInput): Promise<MessageSearchResult[]>;
};
