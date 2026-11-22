import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AiPetActionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiChatPresenceFeedbackSignal } from './pet-chat-presence-feedback-router';
import {
	emitPetChatActionSuggested,
	emitPetChatPresenceFeedback,
	listenToPetChatActionSuggestions,
	listenToPetChatPresenceFeedback,
	PET_CHAT_ACTION_SUGGESTED_ACK_EVENT,
	PET_CHAT_ACTION_SUGGESTED_EVENT,
	PET_CHAT_PRESENCE_FEEDBACK_ACK_EVENT,
	PET_CHAT_PRESENCE_FEEDBACK_EVENT,
} from './pet-chat-action-events';
import type { PetChatTransportAck } from './pet-chat-action-transport';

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
	afterEach(() => {
		vi.useRealTimers();
	});

	it('emits chat action suggestions on the shared app event name and waits for a main-window ack', async () => {
		const emit = vi.fn(async (_eventName: string, payload: unknown): Promise<void> => {
			const envelope = payload as { transportId: string };
			ackCallback?.({
				payload: {
					kind: 'pet-chat-action-transport-ack',
					version: 1,
					eventName: PET_CHAT_ACTION_SUGGESTED_EVENT,
					transportId: envelope.transportId,
					sourceWindow: 'main',
					targetWindow: 'pet-chat',
					status: 'received',
					receivedAt: '2026-06-01T00:00:00.000Z',
				} satisfies PetChatTransportAck,
			});
		});
		let ackCallback: ((event: { payload: PetChatTransportAck }) => void) | undefined;
		const listen = vi.fn(async (
			_eventName: string,
			callback: (event: { payload: PetChatTransportAck }) => void,
		): Promise<() => void> => {
			ackCallback = callback;
			return vi.fn<() => void>(() => {});
		});

		const result = await emitPetChatActionSuggested(actionEvent, {
			emit,
			listen,
			createTransportId: () => 'transport-1',
			now: () => new Date('2026-06-01T00:00:00.000Z'),
		});

		expect(listen).toHaveBeenCalledWith(PET_CHAT_ACTION_SUGGESTED_ACK_EVENT, expect.any(Function));
		expect(emit).toHaveBeenCalledWith(PET_CHAT_ACTION_SUGGESTED_EVENT, expect.objectContaining({
			kind: 'pet-chat-action-transport',
			transportId: 'transport-1',
			sourceWindow: 'pet-chat',
			targetWindow: 'main',
			payload: actionEvent,
		}));
		expect(result).toMatchObject({
			transportId: 'transport-1',
			ack: {
				status: 'received',
			},
		});
	});

	it.each(['pet-chat', 'pet-quick-input'])('receives action suggestions from %s and acks the sender', async (sourceWindow) => {
		const unlisten = vi.fn();
		const handler = vi.fn();
		const emit = vi.fn(async () => {});
		const listen = vi.fn(async (
			_eventName: string,
			callback: (event: { payload: unknown }) => void,
		): Promise<() => void> => {
			callback({
				payload: {
					kind: 'pet-chat-action-transport',
					version: 1,
					eventName: PET_CHAT_ACTION_SUGGESTED_EVENT,
					transportId: 'transport-1',
					sourceWindow,
					targetWindow: 'main',
					createdAt: '2026-06-01T00:00:00.000Z',
					payload: actionEvent,
				},
			});
			return unlisten;
		});

		const stopListening = await listenToPetChatActionSuggestions(handler, { emit, listen });

		expect(listen).toHaveBeenCalledWith(PET_CHAT_ACTION_SUGGESTED_EVENT, expect.any(Function));
		expect(emit).toHaveBeenCalledWith(PET_CHAT_ACTION_SUGGESTED_ACK_EVENT, expect.objectContaining({
			transportId: 'transport-1',
			status: 'received',
			sourceWindow: 'main',
			targetWindow: sourceWindow,
		}));
		expect(handler).toHaveBeenCalledWith(actionEvent, expect.objectContaining({ sourceWindow, status: 'received' }));

		stopListening();

		expect(unlisten).toHaveBeenCalledTimes(1);
	});

	it.each(['pet-quick-input', 'pet-chat'])('delivers thinking from %s and returns its main-window ack', async (sourceWindow) => {
		const presenceSignal: AiChatPresenceFeedbackSignal = {
			type: 'presence-started',
			slot: 'thinking',
			conversationId: 'conversation-1',
			messageId: 'reply-1',
		};
		const listeners = new Map<string, (event: { payload: unknown }) => void>();
		const listen = async (eventName: string, callback: (event: { payload: unknown }) => void) => {
			listeners.set(eventName, callback);
			return () => { listeners.delete(eventName); };
		};
		const emit = vi.fn(async (eventName: string, payload: unknown) => {
			listeners.get(eventName)?.({ payload });
		});
		const handler = vi.fn();
		const stopListening = await listenToPetChatPresenceFeedback(handler, { listen, emit });
		const result = await emitPetChatPresenceFeedback(presenceSignal, { sourceWindow, listen, emit });

		expect(handler).toHaveBeenCalledExactlyOnceWith(presenceSignal, expect.objectContaining({ sourceWindow, status: 'received' }));
		expect(result.ack).toMatchObject({
			eventName: PET_CHAT_PRESENCE_FEEDBACK_EVENT,
			transportId: result.transportId,
			sourceWindow: 'main',
			targetWindow: sourceWindow,
			status: 'received',
		});
		expect(emit).toHaveBeenCalledWith(PET_CHAT_PRESENCE_FEEDBACK_ACK_EVENT, result.ack);
		stopListening();
		expect(listeners.size).toBe(0);
	});

	it('dedupes repeated transport envelopes while still acking duplicates', async () => {
		const handler = vi.fn();
		const emit = vi.fn(async () => {});
		const onReceipt = vi.fn();
		const envelope = {
			kind: 'pet-chat-action-transport',
			version: 1,
			eventName: PET_CHAT_ACTION_SUGGESTED_EVENT,
			transportId: 'transport-1',
			sourceWindow: 'pet-chat',
			targetWindow: 'main',
			createdAt: '2026-06-01T00:00:00.000Z',
			payload: actionEvent,
		};
		const listen = vi.fn(async (
			_eventName: string,
			callback: (event: { payload: unknown }) => void,
		): Promise<() => void> => {
			callback({ payload: envelope });
			callback({ payload: envelope });
			return () => {};
		});

		await listenToPetChatActionSuggestions(handler, { emit, listen, onReceipt });

		expect(handler).toHaveBeenCalledTimes(1);
		expect(emit).toHaveBeenNthCalledWith(1, PET_CHAT_ACTION_SUGGESTED_ACK_EVENT, expect.objectContaining({
			status: 'received',
		}));
		expect(emit).toHaveBeenNthCalledWith(2, PET_CHAT_ACTION_SUGGESTED_ACK_EVENT, expect.objectContaining({
			status: 'duplicate',
		}));
		expect(onReceipt).toHaveBeenLastCalledWith(expect.objectContaining({
			status: 'duplicate',
			reason: 'duplicate-transport-event',
		}));
	});

	it('rejects emit when the main-window ack times out', async () => {
		vi.useFakeTimers();
		const emit = vi.fn(async () => {});
		const listen = vi.fn(async (): Promise<() => void> => vi.fn<() => void>(() => {}));

		const emitPromise = emitPetChatActionSuggested(actionEvent, {
			emit,
			listen,
			ackTimeoutMs: 10,
			createTransportId: () => 'transport-timeout',
		});
		const rejectionAssertion = expect(emitPromise).rejects.toThrow('transport-ack-timeout');
		await vi.advanceTimersByTimeAsync(10);

		await rejectionAssertion;
		expect(emit).toHaveBeenCalledWith(PET_CHAT_ACTION_SUGGESTED_EVENT, expect.objectContaining({
			transportId: 'transport-timeout',
			targetWindow: 'main',
		}));
	});

	it('rejects malformed and unwrapped transport payloads before the runtime adapter', async () => {
		const handler = vi.fn();
		const listen = vi.fn(async (
			_eventName: string,
			callback: (event: { payload: unknown }) => void,
		): Promise<() => void> => {
			callback({ payload: null });
			callback({ payload: actionEvent });
			return () => {};
		});

		await listenToPetChatActionSuggestions(handler, { listen });

		expect(handler).not.toHaveBeenCalled();
	});

	it.each([
		['main', PET_CHAT_ACTION_SUGGESTED_EVENT, listenToPetChatActionSuggestions],
		['pet-console', PET_CHAT_ACTION_SUGGESTED_EVENT, listenToPetChatActionSuggestions],
		['pet-console', PET_CHAT_PRESENCE_FEEDBACK_EVENT, listenToPetChatPresenceFeedback],
	] as const)('rejects events from %s on %s', async (sourceWindow, eventName, subscribe) => {
		const handler = vi.fn();
		const emit = vi.fn(async () => {});
		await subscribe(handler, {
			emit,
			listen: async (_name, callback) => {
				callback({ payload: { kind: 'pet-chat-action-transport', version: 1,
					eventName, transportId: 'spoofed',
					sourceWindow, targetWindow: 'main', createdAt: '2026-06-01', payload: actionEvent } });
				return () => {};
			},
		});
		expect(handler).not.toHaveBeenCalled();
		expect(emit).not.toHaveBeenCalled();
	});

	it('ignores an ACK with the right id and target but the wrong source', async () => {
		vi.useFakeTimers();
		let callback: ((event: { payload: unknown }) => void) | undefined;
		const promise = emitPetChatActionSuggested(actionEvent, {
			createTransportId: () => 'ack-source', ackTimeoutMs: 10,
			listen: async (_name, handler) => { callback = handler; return () => {}; },
			emit: async () => { callback?.({ payload: { kind: 'pet-chat-action-transport-ack', version: 1,
				eventName: PET_CHAT_ACTION_SUGGESTED_EVENT, transportId: 'ack-source',
				sourceWindow: 'pet-console', targetWindow: 'pet-chat', status: 'received', receivedAt: '2026-06-01' } }); },
		});
		const rejected = expect(promise).rejects.toThrow('transport-ack-timeout');
		await vi.advanceTimersByTimeAsync(10);
		await rejected;
	});
});
