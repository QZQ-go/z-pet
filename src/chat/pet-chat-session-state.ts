import type { AiChatErrorKind } from '../ai/ai-chat-events';
import type {
	ConversationMessage,
	ConversationMessageAttachment,
	ConversationMessageMetadata,
	ConversationSession,
	ConversationSessionTitleSource,
	SessionSummary,
} from './conversation-store';

type PetChatMessageRole = 'pet' | 'user';

export interface PetChatMessage {
	id: string;
	role: PetChatMessageRole;
	text: string;
	includeInAiHistory: boolean;
	createdAt: number;
	parentId?: string;
	errorKind?: AiChatErrorKind;
	metadata?: ConversationMessageMetadata;
	attachments?: ConversationMessageAttachment[];
}

export interface PetChatSession {
	id: string;
	suiteId?: string;
	title?: string;
	titleSource?: ConversationSessionTitleSource;
	titleGeneratedAt?: string;
	titleGenerationModelId?: string;
	titleGenerationErrorCode?: string;
	messages: PetChatMessage[];
	createdAt: number;
	updatedAt: number;
	currentMessageId?: string;
	previewText?: string;
	messageCount?: number;
	isHydrated?: boolean;
}

export type PetChatHistoryLoadStatus = 'idle' | 'loading' | 'ready' | 'failed';
export type PetChatSessionSearchStatus = 'idle' | 'loading' | 'ready' | 'failed';

const AI_CHAT_ERROR_KINDS: Record<AiChatErrorKind, true> = {
	'missing-credential': true,
	'invalid-credential': true,
	'provider-unavailable': true,
	'model-unavailable': true,
	'rate-limited': true,
	'request-timeout': true,
	'unsupported-capability': true,
	unknown: true,
};

function isAiChatErrorKind(value: string | undefined): value is AiChatErrorKind {
	return Boolean(value && value in AI_CHAT_ERROR_KINDS);
}

export function createSequentialId(prefix: string, value: number): string {
	return `${prefix}-${value}`;
}

function readSequentialIdNumber(prefix: string, value: string): number | undefined {
	if (!value.startsWith(`${prefix}-`)) {
		return undefined;
	}

	const numericPart = Number(value.slice(prefix.length + 1));

	return Number.isInteger(numericPart) && numericPart > 0 ? numericPart : undefined;
}

export function findNextSequentialId(prefix: string, values: readonly string[]): number {
	const highest = values.reduce((currentHighest, value) => {
		const numericPart = readSequentialIdNumber(prefix, value);

		return numericPart && numericPart > currentHighest ? numericPart : currentHighest;
	}, 0);

	return highest + 1;
}

function normalizeSessionTitleText(value: string): string {
	return value.trim().replace(/\s+/g, ' ');
}

function truncateSessionTitle(value: string, maxLength = 18): string {
	return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

export function deriveFallbackSessionTitleFromFirstUserMessage(message: PetChatMessage): string {
	const text = normalizeSessionTitleText(message.text);
	if (text && text !== '请看看这张图片。') {
		return truncateSessionTitle(text);
	}

	if (message.attachments && message.attachments.length > 0) {
		return '图片对话';
	}

	return '未命名会话';
}

export function getPersistedSessionTitle(session: PetChatSession): string {
	const customTitle = session.title?.trim();
	if (customTitle) {
		return customTitle;
	}

	const firstUserMessage = session.messages.find((message) => message.role === 'user');

	if (!firstUserMessage) {
		return '未命名会话';
	}

	return deriveFallbackSessionTitleFromFirstUserMessage(firstUserMessage);
}

export function toPersistedDate(value: number): string {
	return new Date(value).toISOString();
}

export function fromPersistedDate(value: string): number {
	const timestamp = Date.parse(value);

	return Number.isFinite(timestamp) ? timestamp : Date.now();
}

export function hydrateConversationSession(session: ConversationSession): PetChatSession {
	return {
		id: session.id,
		suiteId: session.suiteId,
		title: session.title,
		titleSource: session.titleSource,
		titleGeneratedAt: session.titleGeneratedAt,
		titleGenerationModelId: session.titleGenerationModelId,
		titleGenerationErrorCode: session.titleGenerationErrorCode,
		createdAt: fromPersistedDate(session.createdAt),
		updatedAt: fromPersistedDate(session.updatedAt),
		currentMessageId: session.currentMessageId,
		messageCount: session.messages.length,
		isHydrated: true,
		messages: session.messages.map((message) => ({
			id: message.id,
			role: message.role === 'user' ? 'user' : 'pet',
			text: message.content,
			includeInAiHistory: message.includeInAiHistory,
			createdAt: fromPersistedDate(message.createdAt),
			parentId: message.parentId,
			errorKind: isAiChatErrorKind(message.metadata?.errorCode) ? message.metadata.errorCode : undefined,
			metadata: message.metadata,
			attachments: message.attachments?.map((attachment) => ({ ...attachment })),
		})),
	};
}

export function hydrateConversationSessionSummary(summary: SessionSummary): PetChatSession {
	const session: PetChatSession = {
		id: summary.id,
		suiteId: summary.suiteId,
		title: summary.title,
		titleSource: summary.titleSource,
		titleGeneratedAt: summary.titleGeneratedAt,
		titleGenerationModelId: summary.titleGenerationModelId,
		titleGenerationErrorCode: summary.titleGenerationErrorCode,
		createdAt: fromPersistedDate(summary.createdAt),
		updatedAt: fromPersistedDate(summary.updatedAt),
		currentMessageId: summary.currentMessageId,
		messages: [],
		messageCount: summary.messageCount,
		isHydrated: summary.messageCount === 0,
	};

	if (summary.preview) {
		session.previewText = summary.preview;
	}

	return session;
}

export function toConversationRole(message: PetChatMessage): ConversationMessage['role'] {
	return message.role === 'user' ? 'user' : 'assistant';
}

export function createMessagePersistenceMetadata(
	message: PetChatMessage,
): ConversationMessageMetadata | undefined {
	const metadata: ConversationMessageMetadata = {
		...message.metadata,
	};

	if (message.errorKind) {
		metadata.errorCode = message.errorKind;
	}

	return Object.keys(metadata).length > 0 ? metadata : undefined;
}

export function getSessionTitle(session: PetChatSession, activeSessionId: string): string {
	const customTitle = session.title?.trim();
	if (customTitle) {
		return customTitle;
	}

	const firstUserMessage = session.messages.find((message) => message.role === 'user');
	if (!firstUserMessage) {
		return session.id === activeSessionId ? '当前会话' : '未命名会话';
	}

	return deriveFallbackSessionTitleFromFirstUserMessage(firstUserMessage);
}

export function getSessionPreview(session: PetChatSession): string {
	if (session.messages.length === 0 && session.previewText) {
		return `宠：${session.previewText.length > 24 ? `${session.previewText.slice(0, 24)}…` : session.previewText}`;
	}

	const latestMessage = session.messages[session.messages.length - 1];
	if (!latestMessage) {
		return '还没有消息';
	}

	const speaker = latestMessage.role === 'user' ? '你' : '宠';
	const text = latestMessage.text.length > 24 ? `${latestMessage.text.slice(0, 24)}…` : latestMessage.text;
	return `${speaker}：${text}`;
}

export function normalizeSessionSearch(value: string): string {
	return value.trim().toLocaleLowerCase();
}

export function getSessionSearchText(session: PetChatSession, activeSessionId: string): string {
	return [
		getSessionTitle(session, activeSessionId),
		getSessionPreview(session),
		session.previewText ?? '',
		...session.messages.map((message) => message.text),
	]
		.join('\n')
		.toLocaleLowerCase();
}

export function getChildrenByParentId(messages: readonly PetChatMessage[]): Map<string, PetChatMessage[]> {
	const childrenByParentId = new Map<string, PetChatMessage[]>();

	for (const message of messages) {
		if (!message.parentId) {
			continue;
		}

		const siblings = childrenByParentId.get(message.parentId) ?? [];
		siblings.push(message);
		childrenByParentId.set(message.parentId, siblings);
	}

	for (const siblings of childrenByParentId.values()) {
		siblings.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
	}

	return childrenByParentId;
}

export function getCurrentMessageId(session: PetChatSession): string | undefined {
	if (session.currentMessageId && session.messages.some((message) => message.id === session.currentMessageId)) {
		return session.currentMessageId;
	}

	return session.messages[session.messages.length - 1]?.id;
}

export function getVisibleMessages(session: PetChatSession): PetChatMessage[] {
	const messageById = new Map(session.messages.map((message) => [message.id, message]));
	const currentMessageId = getCurrentMessageId(session);
	const chain: PetChatMessage[] = [];
	let currentMessage = currentMessageId ? messageById.get(currentMessageId) : undefined;
	const visitedIds = new Set<string>();

	while (currentMessage && !visitedIds.has(currentMessage.id)) {
		chain.push(currentMessage);
		visitedIds.add(currentMessage.id);
		currentMessage = currentMessage.parentId ? messageById.get(currentMessage.parentId) : undefined;
	}

	return chain.reverse();
}

export function markSessionMessageAppended(session: PetChatSession): void {
	session.currentMessageId = session.messages[session.messages.length - 1]?.id;
	session.updatedAt = Date.now();
	session.messageCount = session.messages.length;
	session.previewText = session.messages[session.messages.length - 1]?.text;
	session.isHydrated = true;
}
