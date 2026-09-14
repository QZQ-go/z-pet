import type { AiChatEvent } from '../ai/ai-chat-events';
import {
	createAiChatRoundTraceId,
	type AppendAiChatTraceInput,
	type AiChatTracePayloadSummary,
} from './pet-chat-observability';
import type { AiChatPresenceFeedbackSignal } from './pet-chat-presence-feedback-router';
import { getCurrentMessageId, type PetChatSession } from './pet-chat-session-state';

export function getAiChatEventMessageId(event: AiChatEvent): string | undefined {
	return 'messageId' in event ? event.messageId : undefined;
}

export function summarizeChatLifecycleEvent(event: AiChatEvent): AiChatTracePayloadSummary {
	if (event.type === 'chat-started') {
		return {
			eventType: event.type,
			providerId: event.providerId,
			modelId: event.modelId,
			suiteId: event.suiteId,
		};
	}

	if (event.type === 'chat-text-delta') {
		return {
			eventType: event.type,
			deltaLength: event.delta.length,
		};
	}

	if (event.type === 'chat-execution-started') {
		return {
			eventType: event.type,
			executionId: event.executionId,
			category: event.category,
			state: 'started',
		};
	}

	if (event.type === 'chat-execution-ended') {
		return {
			eventType: event.type,
			executionId: event.executionId,
			category: event.category,
			state: 'ended',
			outcome: event.outcome,
		};
	}

	if (event.type === 'chat-failed') {
		return {
			eventType: event.type,
			errorKind: event.error,
			recoverable: event.recoverable,
			providerId: event.providerId ?? null,
			modelId: event.modelId ?? null,
			apiFormat: event.apiFormat ?? null,
		};
	}

	if (event.type === 'pet-emotion-suggested') {
		return {
			eventType: event.type,
			emotion: event.emotion,
			intensity: event.intensity,
			reason: event.reason,
		};
	}

	if (event.type === 'pet-action-suggested') {
		return {
			eventType: event.type,
			actionToken: event.intent.actionToken ?? null,
			emotion: event.intent.emotion ?? null,
			fallbackEmotion: event.intent.fallbackEmotion ?? null,
			intentSource: event.intent.source,
			intentReason: event.intent.reason,
		};
	}

	return {
		eventType: event.type,
	};
}

export function createChatLifecycleTraceInput(event: AiChatEvent): AppendAiChatTraceInput {
	const messageId = getAiChatEventMessageId(event);

	return {
		traceId: createAiChatRoundTraceId(event.conversationId, messageId),
		step: 'chat-lifecycle',
		conversationId: event.conversationId,
		messageId,
		payloadSummary: summarizeChatLifecycleEvent(event),
		result: event.type === 'chat-failed' ? 'failed' : 'ok',
		reason: event.type === 'chat-failed' ? event.error : undefined,
	};
}

export function createPresenceFeedbackIgnoredTraceInput(event: AiChatEvent): AppendAiChatTraceInput {
	const messageId = getAiChatEventMessageId(event);

	return {
		traceId: createAiChatRoundTraceId(event.conversationId, messageId),
		step: 'presence-routed',
		conversationId: event.conversationId,
		messageId,
		payloadSummary: {
			eventType: event.type,
			signalCount: 0,
		},
		result: 'ignored',
		reason: 'no-presence-signal',
	};
}

export function createPresenceFeedbackSignalTraceInput(
	event: AiChatEvent,
	signal: AiChatPresenceFeedbackSignal,
): AppendAiChatTraceInput {
	return {
		traceId: createAiChatRoundTraceId(signal.conversationId, signal.messageId),
		step: 'presence-routed',
		conversationId: signal.conversationId,
		messageId: signal.messageId,
		payloadSummary: {
			eventType: event.type,
			signalType: signal.type,
			slot: signal.slot,
			reason: signal.type === 'presence-ended' ? signal.reason : null,
		},
		result: 'ok',
	};
}

export function createPresenceFeedbackFailedTraceInput(
	signal: AiChatPresenceFeedbackSignal,
	error: unknown,
): AppendAiChatTraceInput {
	return {
		traceId: createAiChatRoundTraceId(signal.conversationId, signal.messageId),
		step: 'presence-routed',
		conversationId: signal.conversationId,
		messageId: signal.messageId,
		payloadSummary: {
			signalType: signal.type,
			slot: signal.slot,
		},
		result: 'failed',
		reason: error instanceof Error ? error.message : 'presence-feedback-callback-failed',
	};
}

export function createLocalThinkingStartedEvent(session: PetChatSession): AiChatEvent {
	return {
		type: 'chat-started',
		conversationId: session.id,
		messageId: getCurrentMessageId(session) ?? session.id,
		suiteId: 'local-chat',
		providerId: 'local',
		modelId: 'local',
	};
}
