import {
	getChildrenByParentId,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';

export type PetChatBranchDirection = -1 | 1;

export function findSessionMessageIndex(session: PetChatSession, messageId: string | undefined): number {
	return messageId ? session.messages.findIndex((message) => message.id === messageId) : -1;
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
