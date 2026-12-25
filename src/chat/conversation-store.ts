export type ConversationModelSelection = {
	configurationId: string;
	modelId: string;
};

export type ConversationMessageRole = 'user' | 'assistant' | 'system';

export type ConversationContextBudget = 'full' | 'summarized' | 'trimmed' | 'over-limit';

export type ConversationMessageStatus = 'streaming' | 'completed' | 'failed' | 'cancelled' | 'interrupted';

export type ConversationMessageInterruptionReason =
	| 'user-stop'
	| 'session-switch'
	| 'suite-switch'
	| 'disposed'
	| 'superseded'
	| 'worker-execution'
	| 'channel'
	| 'persistence'
	| 'unknown';

export type ConversationMessageMetadata = {
	contextBudget?: ConversationContextBudget;
	status?: ConversationMessageStatus;
	interruptionReason?: ConversationMessageInterruptionReason;
	workRequestId?: string;
	providerId?: string;
	modelId?: string;
	apiFormat?: string;
	errorCode?: string;
	endpointKind?: string;
	baseURLOrigin?: string;
	credentialSource?: string;
	statusCode?: number;
	failureStage?: string;
};

export type ConversationAttachmentKind = 'image';

export type ConversationImageAttachmentMediaType = 'image/png' | 'image/jpeg' | 'image/webp';

export type ConversationMessageAttachment = {
	id: string;
	sessionId: string;
	messageId: string;
	kind: ConversationAttachmentKind;
	mediaType: ConversationImageAttachmentMediaType;
	displayName: string;
	sizeBytes: number;
	width?: number;
	height?: number;
	storageRef: string;
	dataUrl?: string;
	aiDataUrl?: string;
	createdAt: string;
};

export type ConversationMessageOrigin = {
	sessionId: string;
	messageId: string;
};

export type ConversationMessage = {
	sequence?: number;
	origin?: ConversationMessageOrigin;
	id: string;
	sessionId: string;
	parentId?: string;
	role: ConversationMessageRole;
	content: string;
	includeInAiHistory: boolean;
	createdAt: string;
	metadata?: ConversationMessageMetadata;
	attachments?: ConversationMessageAttachment[];
};

export type ConversationSessionTitleSource =
	| 'default'
	| 'first-user-message'
	| 'ai-generated'
	| 'user-renamed';

export type ConversationSession = {
	/** Marks the suite's main chat (ZP-2026-0225); the value is the local day it was first opened, not a shard key or date filter. */
	companionDay?: string;
	linearHistory?: boolean;
	historyRevision?: number;
	forkedFrom?: ConversationMessageOrigin;
	id: string;
	title: string;
	titleSource: ConversationSessionTitleSource;
	titleGeneratedAt?: string;
	titleGenerationModelId?: string;
	titleGenerationErrorCode?: string;
	suiteId?: string;
	modelSelection?: ConversationModelSelection;
	createdAt: string;
	updatedAt: string;
	currentMessageId?: string;
	messages: ConversationMessage[];
};

export type SessionSummary = Omit<ConversationSession, 'messages'> & {
	messageCount: number;
	preview?: string;
};

export type MessageSearchResult = {
	companionDay?: string;
	sessionId: string;
	sessionTitle: string;
	message: ConversationMessage;
};

export type AiFailureDiagnosticSummary = {
	errorCode: string;
	providerId?: string;
	modelId?: string;
	apiFormat?: string;
	endpointKind?: string;
	baseURLOrigin?: string;
	credentialSource?: string;
	statusCode?: number;
	failureStage?: string;
	count: number;
	latestCreatedAt: string;
};

export type ConversationActionEventKind =
	| 'pet-action-suggested'
	| 'pet-emotion-suggested';

export type ConversationActionEventStatus =
	| 'suggested'
	| 'accepted'
	| 'fallback'
	| 'rejected'
	| 'failed';

export type ConversationActionEvent = {
	id: string;
	sessionId: string;
	messageId?: string;
	eventKind: ConversationActionEventKind;
	actionToken?: string;
	emotion?: string;
	status?: ConversationActionEventStatus;
	errorCode?: string;
	createdAt: string;
};

export type ConversationKind = 'companion' | 'work';

export type ListSessionsInput = {
	/** `companion` lists the suites' main chats (sessions carrying a `companionDay` marker); `work` lists independent conversations. */
	kind?: ConversationKind;
	limit?: number;
	offset?: number;
	/** When set, only sessions of this suite (plus unassigned legacy sessions) are listed. */
	suiteId?: string;
};

export type GetSessionInput = {
	sessionId: string;
	/** A bounded page ending before this sequence, returned oldest to newest. */
	messageLimit?: number;
	beforeSequence?: number;
};

export type CreateSessionInput = {
	id?: string;
	title?: string;
	titleSource?: ConversationSessionTitleSource;
	titleGeneratedAt?: string;
	titleGenerationModelId?: string;
	titleGenerationErrorCode?: string;
	suiteId?: string;
	modelSelection?: ConversationModelSelection;
	createdAt?: string;
};

export type SetSessionModelInput = {
	sessionId: string;
	modelSelection: ConversationModelSelection;
	updatedAt?: string;
};

export type RenameSessionInput = {
	sessionId: string;
	title: string;
	updatedAt?: string;
};

export type UpdateSessionTitleInput = {
	sessionId: string;
	title: string;
	titleSource: ConversationSessionTitleSource;
	updatedAt?: string;
	titleGeneratedAt?: string;
	titleGenerationModelId?: string;
	titleGenerationErrorCode?: string;
	expectedTitleSources?: readonly ConversationSessionTitleSource[];
	expectedUpdatedAt?: string;
	expectedHistoryRevision?: number;
};

export type UpdateSessionTitleResult = {
	applied: boolean;
	session?: ConversationSession;
};

export type DeleteSessionInput = {
	sessionId: string;
};

export type AppendMessageInput = {
	expectedHistoryRevision?: number;
	id?: string;
	sessionId: string;
	parentId?: string;
	role: ConversationMessageRole;
	content: string;
	includeInAiHistory?: boolean;
	createdAt?: string;
	metadata?: ConversationMessageMetadata;
	attachments?: readonly AppendMessageAttachmentInput[];
};

export type AppendMessageAttachmentInput = {
	id?: string;
	kind: ConversationAttachmentKind;
	mediaType: ConversationImageAttachmentMediaType;
	displayName: string;
	sizeBytes: number;
	width?: number;
	height?: number;
	storageRef?: string;
	dataUrl?: string;
	createdAt?: string;
};

export type UpdateMessageContentInput = {
	expectedHistoryRevision?: number;
	sessionId: string;
	messageId: string;
	content: string;
	updatedAt?: string;
	metadata?: ConversationMessageMetadata;
	includeInAiHistory?: boolean;
};

export type SetCurrentMessageInput = {
	sessionId: string;
	messageId?: string;
	updatedAt?: string;
};

export type SearchMessagesInput = {
	kind?: ConversationKind;
	query: string;
	limit?: number;
	offset?: number;
	/** When set, only messages of this suite's sessions (plus unassigned legacy sessions) match. */
	suiteId?: string;
};

export type GetAiFailureDiagnosticsInput = {
	limit?: number;
	offset?: number;
};

export type ActiveSessionInput = {
	sessionId?: string;
	suiteId?: string;
};

export type AppendActionEventInput = {
	id?: string;
	sessionId: string;
	messageId?: string;
	eventKind: ConversationActionEventKind;
	actionToken?: string;
	emotion?: string;
	status?: ConversationActionEventStatus;
	errorCode?: string;
	createdAt?: string;
};

export type ListActionEventsInput = {
	sessionId?: string;
	messageId?: string;
	eventKind?: ConversationActionEventKind;
	limit?: number;
	offset?: number;
};

export type ConversationHistoryGuard = {
	sessionId: string;
	expectedHistoryRevision: number;
	expectedMessageIds: readonly string[];
};

export type ReplaceTailInput = ConversationHistoryGuard & {
	fromMessageId: string;
	replacement?: AppendMessageInput;
};

export type ForkSessionInput = ConversationHistoryGuard & {
	messageId: string;
	title?: string;
};

export type ConversationSessionStore = {
	listSessions(input?: ListSessionsInput): Promise<SessionSummary[]>;
	getSession(input: GetSessionInput): Promise<ConversationSession | undefined>;
	createSession(input?: CreateSessionInput): Promise<ConversationSession>;
	setSessionModel(input: SetSessionModelInput): Promise<void>;
	renameSession(input: RenameSessionInput): Promise<void>;
	updateSessionTitle(input: UpdateSessionTitleInput): Promise<UpdateSessionTitleResult>;
	deleteSession(input: DeleteSessionInput): Promise<void>;
	setCurrentMessage(input: SetCurrentMessageInput): Promise<void>;
	getActiveSessionId(suiteId?: string): Promise<string | undefined>;
	setActiveSession(input: ActiveSessionInput): Promise<void>;
	searchMessages(input: SearchMessagesInput): Promise<MessageSearchResult[]>;
	getAiFailureDiagnostics(input?: GetAiFailureDiagnosticsInput): Promise<AiFailureDiagnosticSummary[]>;
	appendActionEvent(input: AppendActionEventInput): Promise<ConversationActionEvent>;
	listActionEvents(input?: ListActionEventsInput): Promise<ConversationActionEvent[]>;
};

export type ConversationStore = ConversationSessionStore & {
	replaceTail(input: ReplaceTailInput): Promise<ConversationSession>;
	forkSession(input: ForkSessionInput): Promise<ConversationSession>;
	appendMessage(input: AppendMessageInput): Promise<ConversationMessage>;
	updateMessageContent(input: UpdateMessageContentInput): Promise<ConversationMessage | undefined>;
};
