import { describe, expect, it, vi } from 'vitest';

import type { AiPetActionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiChatPresenceFeedbackSignal } from './pet-chat-presence-feedback-router';
import {
	emitPetChatActionSuggested,
	emitPetChatPresenceFeedback,
	listenToPetChatActionSuggestions,
	listenToPetChatPresenceFeedback,
	PET_CHAT_ACTION_SUGGESTED_EVENT,
	PET_CHAT_PRESENCE_FEEDBACK_EVENT,
} from './pet-chat-action-events';

const actionEvent: AiPetActionSuggestedEvent = {
	type: 'pet-action-suggested',
	conversationId: 'conversation-1',
	intent: {
		schemaVersion: 1,
		conversationId: 'conversation-1',
		suiteId: 'suite-1',
		source: 'classifier',
		reason: 'assistant-reply',
		actionToken: 'expression',
		emotion: 'happy',
		intensity: 'medium',
		fallbackEmotion: 'happy',
		confidence: 0.7,
	},
};

describe('pet chat action events', () => {
	it('emits chat action suggestions on the shared app event name', async () => {
		const emit = vi.fn(async (_eventName: string, _payload: AiPetActionSuggestedEvent): Promise<void> => {});

		await emitPetChatActionSuggested(actionEvent, { emit });

		expect(emit).toHaveBeenCalledWith(PET_CHAT_ACTION_SUGGESTED_EVENT, actionEvent);
	});

	it('listens for chat action suggestions and returns the transport unlisten function', async () => {
		const unlisten = vi.fn();
		const handler = vi.fn();
		const listen = vi.fn(async (
			_eventName: string,
			callback: (event: { payload: AiPetActionSuggestedEvent }) => void,
		): Promise<() => void> => {
			callback({ payload: actionEvent });
			return unlisten;
		});

		const stopListening = await listenToPetChatActionSuggestions(handler, { listen });

		expect(listen).toHaveBeenCalledWith(PET_CHAT_ACTION_SUGGESTED_EVENT, expect.any(Function));
		expect(handler).toHaveBeenCalledWith(actionEvent);

		stopListening();

		expect(unlisten).toHaveBeenCalledTimes(1);
	});

	it('emits and listens for chat presence feedback on the shared app event name', async () => {
		const presenceSignal: AiChatPresenceFeedbackSignal = {
			type: 'presence-started',
			slot: 'thinking',
			conversationId: 'conversation-1',
			messageId: 'reply-1',
		} as const;
		const emit = vi.fn(async (_eventName: string, _payload: AiChatPresenceFeedbackSignal): Promise<void> => {});
		const unlisten = vi.fn();
		const handler = vi.fn();
		const listen = vi.fn(async (
			_eventName: string,
			callback: (event: { payload: typeof presenceSignal }) => void,
		): Promise<() => void> => {
			callback({ payload: presenceSignal });
			return unlisten;
		});

		await emitPetChatPresenceFeedback(presenceSignal, { emit });
		const stopListening = await listenToPetChatPresenceFeedback(handler, { listen });

		expect(emit).toHaveBeenCalledWith(PET_CHAT_PRESENCE_FEEDBACK_EVENT, presenceSignal);
		expect(listen).toHaveBeenCalledWith(PET_CHAT_PRESENCE_FEEDBACK_EVENT, expect.any(Function));
		expect(handler).toHaveBeenCalledWith(presenceSignal);

		stopListening();

		expect(unlisten).toHaveBeenCalledTimes(1);
	});

	it('passes malformed transport payloads through as unknown values for the runtime adapter to reject', async () => {
		const handler = vi.fn();
		const listen = vi.fn(async (
			_eventName: string,
			callback: (event: { payload: unknown }) => void,
		): Promise<() => void> => {
			callback({ payload: null });
			return () => {};
		});

		await listenToPetChatActionSuggestions(handler, { listen });

		expect(handler).toHaveBeenCalledWith(null);
	});
});
