import { isAiChatErrorKind } from '../ai/ai-chat-events';
import type { HostedTurn } from './hosted-chat';
import { hostedReplyText } from './pet-chat-hosted-work-events';
import { fromPersistedDate, type PetChatMessage, type PetChatSession } from './pet-chat-session-state';

export function hostedStageTurnId(attemptId: string): string {
	return `hosted:${attemptId}`;
}

export function isHostedStageTurn(turnId: string | undefined): boolean {
	return turnId?.startsWith('hosted:') ?? false;
}

export function hostedReplyMetadata(turn: HostedTurn): NonNullable<PetChatMessage['metadata']> {
	const task = turn.taskId ? { workRequestId: turn.taskId } : {};
	switch (turn.state) {
		case 'succeeded': return { ...task, status: 'completed' };
		case 'cancelled': return { ...task, status: 'cancelled', interruptionReason: 'user-stop' };
		case 'interrupted': return { ...task, status: 'interrupted', interruptionReason: turn.detail === 'suite-switch' ? 'suite-switch' : 'unknown',
			...(turn.detail === 'result-unconfirmed' ? { errorCode: turn.detail } : {}) };
		case 'failed': return { ...task, status: 'failed', ...(turn.detail ? { errorCode: turn.detail } : {}) };
		default: return { ...task, status: 'streaming' };
	}
}

export function projectHostedChatSession(session: PetChatSession, turns: readonly HostedTurn[]): PetChatSession {
	if (!turns.length) return session;
	const messages = new Map(session.messages.map((message) => [message.id, message]));
	const hostedIds = new Set(turns.flatMap((turn) => [turn.messageId, turn.target.attemptId]));
	const visible = session.messages.filter((message) => !hostedIds.has(message.id));
	for (const turn of turns) {
		if (turn.editsMessageId) {
			const editedIndex = visible.findIndex((message) => message.id === turn.editsMessageId);
			if (editedIndex >= 0) visible.splice(editedIndex);
		}
		const time = fromPersistedDate(turn.createdAt);
		if (!turn.retryOf || !visible.some((message) => message.id === turn.messageId)) {
			const persistedUser = messages.get(turn.messageId);
			visible.push({
				...persistedUser,
				id: turn.messageId,
				role: 'user',
				text: persistedUser?.text ?? turn.message,
				createdAt: persistedUser?.createdAt ?? time,
				includeInAiHistory: persistedUser?.includeInAiHistory ?? true,
				...(turn.contextCompaction === true ? { metadata: { ...persistedUser?.metadata, contextBudget: 'summarized' as const } } : {}),
			});
		}
		const persistedReply = messages.get(turn.target.attemptId);
		visible.push({
			...persistedReply,
			id: turn.target.attemptId,
			role: 'pet',
			text: hostedReplyText(turn, persistedReply?.text),
			createdAt: persistedReply?.createdAt ?? time,
			includeInAiHistory: turn.state === 'succeeded',
			errorKind: turn.state === 'failed' ? isAiChatErrorKind(turn.detail) ? turn.detail : 'unknown' : undefined,
			metadata: { ...persistedReply?.metadata, ...hostedReplyMetadata(turn) },
		});
	}
	const last = visible[visible.length - 1];
	return {
		...session,
		modelSelection: session.modelSelection ?? turns.find((turn) => turn.firstModelSelection)?.firstModelSelection,
		messages: visible,
		isHydrated: true,
		currentMessageId: last?.id,
		messageCount: visible.length,
		previewText: last?.text,
		updatedAt: Math.max(session.updatedAt, last?.createdAt ?? 0),
	};
}
