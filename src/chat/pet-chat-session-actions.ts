import {
	getChildrenByParentId,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';

export type PetChatBranchDirection = -1 | 1;

export interface DeleteSessionResult {
	deletedSession: PetChatSession;
	wasActiveSession: boolean;
	activeSessionId: string;
	createdSession?: PetChatSession;
}

export interface ResolveNewSessionResult {
	session: PetChatSession;
	created: boolean;
}

export function findSessionMessageIndex(session: PetChatSession, messageId: string | undefined): number {
	return messageId ? session.messages.findIndex((message) => message.id === messageId) : -1;
}

export function appendNewSession(
	sessions: PetChatSession[],
	createSession: () => PetChatSession,
): PetChatSession {
	const session = createSession();
	sessions.push(session);
	return session;
}

export function isEmptySession(session: PetChatSession): boolean {
	return session.messages.length === 0 && (session.messageCount ?? 0) === 0 && !session.previewText?.trim();
}

export function findLatestEmptySession(sessions: readonly PetChatSession[]): PetChatSession | undefined {
	return sessions
		.filter(isEmptySession)
		.sort((left, right) => right.updatedAt - left.updatedAt)[0];
}

export function resolveNewSession(
	sessions: PetChatSession[],
	createSession: () => PetChatSession,
): ResolveNewSessionResult {
	const emptySession = findLatestEmptySession(sessions);
	if (emptySession) {
		return {
			session: emptySession,
			created: false,
		};
	}

	return {
		session: appendNewSession(sessions, createSession),
		created: true,
	};
}

export function renameSession(
	session: PetChatSession,
	title: string,
	now = Date.now(),
): boolean {
	const trimmedTitle = title.trim();
	if (!trimmedTitle) {
		return false;
	}

	session.title = trimmedTitle;
	session.titleSource = 'user-renamed';
	session.titleGeneratedAt = undefined;
	session.titleGenerationModelId = undefined;
	session.titleGenerationErrorCode = undefined;
	session.updatedAt = now;
	return true;
}

export function deleteSessionAndResolveActive(
	sessions: PetChatSession[],
	input: {
		deletedSessionId: string | undefined;
		activeSessionId: string;
		createSession: () => PetChatSession;
	},
): DeleteSessionResult | undefined {
	const deletedSession = input.deletedSessionId
		? sessions.find((session) => session.id === input.deletedSessionId)
		: undefined;
	if (!deletedSession) {
		return undefined;
	}

	const wasActiveSession = deletedSession.id === input.activeSessionId;
	sessions.splice(0, sessions.length, ...sessions.filter((session) => session.id !== deletedSession.id));

	if (!wasActiveSession) {
		return {
			deletedSession,
			wasActiveSession,
			activeSessionId: input.activeSessionId,
		};
	}

	if (sessions.length === 0) {
		const createdSession = appendNewSession(sessions, input.createSession);
		return {
			deletedSession,
			wasActiveSession,
			activeSessionId: createdSession.id,
			createdSession,
		};
	}

	return {
		deletedSession,
		wasActiveSession,
		activeSessionId: getSessionsByRecentUpdate(sessions)[0]?.id ?? sessions[0]?.id ?? '',
	};
}

export function setSessionCurrentBranchFromMessage(
	session: PetChatSession,
	messageId: string,
	now = Date.now(),
): boolean {
	const message = session.messages.find((candidate) => candidate.id === messageId);
	if (!message) {
		return false;
	}

	const childrenByParentId = getChildrenByParentId(session.messages);
	let currentMessageId = message.id;

	while (true) {
		const children = childrenByParentId.get(currentMessageId) ?? [];
		if (children.length === 0) {
			break;
		}

		currentMessageId = children[children.length - 1]?.id ?? currentMessageId;
	}

	session.currentMessageId = currentMessageId;
	session.updatedAt = now;
	session.previewText = session.messages.find((candidate) => candidate.id === currentMessageId)?.text ?? session.previewText;
	session.messageCount = session.messages.length;
	return true;
}

export function switchSessionSiblingBranch(
	session: PetChatSession,
	messageId: string,
	direction: PetChatBranchDirection,
	now = Date.now(),
): boolean {
	const message = session.messages.find((candidate) => candidate.id === messageId);
	if (!message) {
		return false;
	}

	const siblings = getMessageSiblings(session, message);
	const currentIndex = siblings.findIndex((candidate) => candidate.id === message.id);
	const nextSibling = siblings[currentIndex + direction];
	if (!nextSibling) {
		return false;
	}

	return setSessionCurrentBranchFromMessage(session, nextSibling.id, now);
}

export function prepareSessionRetryFromMessage(
	session: PetChatSession,
	messageId: string,
	now = Date.now(),
): boolean {
	const message = session.messages[findSessionMessageIndex(session, messageId)];
	if (!message || message.role !== 'pet') {
		return false;
	}

	session.currentMessageId = message.parentId;
	session.updatedAt = now;
	return true;
}

export function prepareSessionRegenerateFromMessage(
	session: PetChatSession,
	messageId: string,
	now = Date.now(),
): boolean {
	const message = session.messages[findSessionMessageIndex(session, messageId)];
	if (!message || message.role !== 'pet' || message.errorKind) {
		return false;
	}

	session.currentMessageId = message.parentId;
	session.updatedAt = now;
	return true;
}

export function getEditableUserMessage(
	session: PetChatSession,
	messageId: string,
): PetChatMessage | undefined {
	const message = session.messages.find((candidate) => candidate.id === messageId);

	return message?.role === 'user' ? message : undefined;
}

function getMessageSiblings(session: PetChatSession, message: PetChatMessage): PetChatMessage[] {
	if (message.parentId) {
		return getChildrenByParentId(session.messages).get(message.parentId) ?? [];
	}

	return session.messages
		.filter((candidate) => !candidate.parentId)
		.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

function getSessionsByRecentUpdate(sessions: readonly PetChatSession[]): PetChatSession[] {
	return [...sessions].sort((left, right) => right.updatedAt - left.updatedAt);
}
