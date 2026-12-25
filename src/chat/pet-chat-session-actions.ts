import {
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';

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

export function findLatestEmptySession(
	sessions: readonly PetChatSession[],
	canReuse: (session: PetChatSession) => boolean = (session) => !session.modelSelection,
): PetChatSession | undefined {
	return sessions
		.filter((session) => isEmptySession(session) && canReuse(session))
		.sort((left, right) => right.updatedAt - left.updatedAt)[0];
}

export function resolveNewSession(
	sessions: PetChatSession[],
	createSession: () => PetChatSession,
	canReuse?: (session: PetChatSession) => boolean,
): ResolveNewSessionResult {
	const emptySession = findLatestEmptySession(sessions, canReuse);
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

	const sameKind = sessions.filter((row) => Boolean(row.companionDay) === Boolean(deletedSession.companionDay));
	if (sameKind.length === 0) {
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
		activeSessionId: getSessionsByRecentUpdate(sameKind)[0]?.id ?? sameKind[0]?.id ?? '',
	};
}

export function getEditableUserMessage(
	session: PetChatSession,
	messageId: string,
): PetChatMessage | undefined {
	const message = session.messages.find((candidate) => candidate.id === messageId);

	return message?.role === 'user' ? message : undefined;
}

function getSessionsByRecentUpdate(sessions: readonly PetChatSession[]): PetChatSession[] {
	return [...sessions].sort((left, right) => right.updatedAt - left.updatedAt);
}
