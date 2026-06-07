import { describe, expect, it } from 'vitest';
import type { AiChatEvent } from '../ai/ai-chat-events';
import {
	createProviderUnavailableFailedEvent,
	handlePetChatReplyEvent,
	type PetChatReplyControllerState,
} from './pet-chat-reply-controller';
import {
	getEmotionRuntimeStatus,
	getIdleRuntimeStatus,
	getStreamingRuntimeStatus,
} from './pet-chat-runtime-status';
import type { PetChatSession } from './pet-chat-session-state';

function createSession(): PetChatSession {
	return {
		id: 'session-1',
		title: '未命名会话',
		titleSource: 'first-user-message',
		createdAt: 1,
		updatedAt: 1,
		currentMessageId: 'message-1',
		messages: [
			{
				id: 'message-1',
				role: 'user',
				text: '帮我整理今天的素材',
				includeInAiHistory: true,
				createdAt: 1,
			},
		],
	};
}

function createState(): PetChatReplyControllerState {
	return {
		isThinking: true,
		runtimeStatus: getIdleRuntimeStatus({
			hasResponder: true,
			routeCapability: 'pet-actions',
		}),
	};
}

function createMessageIdFactory(): () => string {
	let nextId = 1;
	return () => `message-${++nextId}`;
}

function handleEvent(
	input: {
		session?: PetChatSession;
		state?: PetChatReplyControllerState;
		event: AiChatEvent;
		canGenerateTitle?: boolean;
		now?: number;
	},
) {
	return handlePetChatReplyEvent({
		session: input.session ?? createSession(),
		state: input.state ?? createState(),
		event: input.event,
		createMessageId: createMessageIdFactory(),
		canGenerateTitle: input.canGenerateTitle ?? false,
		now: input.now,
		resetRuntimeStatus: () => getIdleRuntimeStatus({
			hasResponder: true,
			routeCapability: 'pet-actions',
		}),
	});
}

describe('pet-chat-reply-controller', () => {
	it('enters model thinking status on chat-started', () => {
		const result = handleEvent({
			event: {
				type: 'chat-started',
				conversationId: 'session-1',
				messageId: 'reply-1',
				suiteId: 'suite-1',
				providerId: 'openai',
				modelId: 'gpt-5.5',
			},
		});

		expect(result.state.runtimeStatus).toMatchObject({
			kind: 'thinking',
			detail: '模型已开始处理这条消息。',
		});
		expect(result.effects).toEqual([]);
		expect(result.shouldRender).toBe(true);
		expect(result.shouldStop).toBe(false);
	});

	it('appends the first streaming delta once and updates later content', () => {
		const session = createSession();
		const createMessageId = createMessageIdFactory();
		const first = handlePetChatReplyEvent({
			session,
			state: createState(),
			event: {
				type: 'chat-text-delta',
				conversationId: 'session-1',
				messageId: 'reply-1',
				delta: '第一段',
			},
			createMessageId,
			canGenerateTitle: false,
			now: 2,
			resetRuntimeStatus: () => getIdleRuntimeStatus({
				hasResponder: true,
				routeCapability: 'pet-actions',
			}),
		});

		expect(first.state.runtimeStatus).toEqual(getStreamingRuntimeStatus());
		expect(first.effects).toEqual([
			{
				type: 'append-message',
				message: expect.objectContaining({
					id: 'message-2',
					role: 'pet',
					text: '第一段',
					parentId: 'message-1',
				}),
			},
		]);
		expect(session.currentMessageId).toBe('message-2');

		const second = handlePetChatReplyEvent({
			session,
			state: first.state,
			event: {
				type: 'chat-text-delta',
				conversationId: 'session-1',
				messageId: 'reply-1',
				delta: '，第二段',
			},
			createMessageId,
			canGenerateTitle: false,
			now: 3,
			resetRuntimeStatus: () => getIdleRuntimeStatus({
				hasResponder: true,
				routeCapability: 'pet-actions',
			}),
		});

		expect(second.state.assistantMessage?.text).toBe('第一段，第二段');
		expect(second.effects).toEqual([
			{
				type: 'update-message-content',
				message: expect.objectContaining({
					id: 'message-2',
					text: '第一段，第二段',
				}),
			},
		]);
		expect(session.updatedAt).toBe(3);
	});

	it('appends a low-sensitive recoverable failure message and stops the reply', () => {
		const session = createSession();
		const result = handleEvent({
			session,
			event: {
				type: 'chat-failed',
				conversationId: 'session-1',
				messageId: 'reply-1',
				error: 'missing-credential',
				recoverable: true,
				providerId: 'openai-compatible',
				modelId: 'gpt-5.5',
				apiFormat: 'openai-chat-completions',
			},
			now: 4,
		});

		expect(result.state.isThinking).toBe(false);
		expect(result.state.runtimeStatus).toMatchObject({
			kind: 'error',
		});
		expect(result.effects).toEqual([
			{
				type: 'append-message',
				message: expect.objectContaining({
					role: 'pet',
					includeInAiHistory: false,
					errorKind: 'missing-credential',
					metadata: {
						errorCode: 'missing-credential',
						providerId: 'openai-compatible',
						modelId: 'gpt-5.5',
						apiFormat: 'openai-chat-completions',
					},
				}),
			},
		]);
		expect(JSON.stringify(result.effects)).not.toContain('Authorization');
		expect(result.shouldStop).toBe(true);
	});

	it('requests emotion persistence and callback dispatch without adding messages', () => {
		const state = createState();
		const event = {
			type: 'pet-emotion-suggested',
			conversationId: 'session-1',
			emotion: 'happy',
			intensity: 'medium',
			reason: 'assistant-reply',
		} as const;
		const result = handleEvent({ state, event });

		expect(result.state.runtimeStatus).toEqual(getEmotionRuntimeStatus('happy'));
		expect(result.effects).toEqual([
			{
				type: 'persist-emotion-suggestion',
				event,
				assistantMessage: undefined,
			},
			{
				type: 'notify-emotion-suggestion',
				event,
			},
		]);
		expect(result.shouldStop).toBe(false);
	});

	it('requests action persistence and runtime dispatch without adding messages', () => {
		const event = {
			type: 'pet-action-suggested',
			conversationId: 'session-1',
			intent: {
				schemaVersion: 1,
				conversationId: 'session-1',
				suiteId: 'suite-1',
				source: 'assistant-emoji',
				reason: 'assistant-reply',
				actionToken: 'expression-happy',
				emotion: 'happy',
				fallbackEmotion: 'happy',
			},
		} as const;
		const result = handleEvent({ event });

		expect(result.state.runtimeStatus).toMatchObject({
			kind: 'action',
		});
		expect(result.effects).toEqual([
			{
				type: 'persist-action-suggestion',
				event,
				assistantMessage: undefined,
			},
			{
				type: 'dispatch-action-suggestion',
				event,
			},
		]);
	});

	it('triggers title generation on completed first assistant reply and resets transient status', () => {
		const session = createSession();
		const message = {
			id: 'message-2',
			role: 'pet',
			text: '可以先整理导入、抠图和导出步骤。',
			includeInAiHistory: true,
			createdAt: 2,
			parentId: 'message-1',
		} as const;
		session.messages.push(message);
		const result = handleEvent({
			session,
			state: {
				assistantMessage: message,
				isThinking: true,
				runtimeStatus: getStreamingRuntimeStatus(),
			},
			event: {
				type: 'chat-completed',
				conversationId: 'session-1',
				messageId: 'reply-1',
			},
			canGenerateTitle: true,
		});

		expect(result.state.isThinking).toBe(false);
		expect(result.state.runtimeStatus).toMatchObject({
			kind: 'connected',
		});
		expect(result.effects).toEqual([
			{
				type: 'start-title-task',
				sessionId: 'session-1',
				assistantMessageId: 'message-2',
			},
		]);
		expect(result.shouldStop).toBe(true);
	});

	it('keeps emotion status after chat-completed instead of resetting to idle', () => {
		const result = handleEvent({
			state: {
				isThinking: true,
				runtimeStatus: getEmotionRuntimeStatus('shy'),
			},
			event: {
				type: 'chat-completed',
				conversationId: 'session-1',
				messageId: 'reply-1',
			},
		});

		expect(result.state.isThinking).toBe(false);
		expect(result.state.runtimeStatus).toEqual(getEmotionRuntimeStatus('shy'));
	});

	it('creates provider-unavailable fallback failure events for catch paths', () => {
		const session = createSession();
		expect(createProviderUnavailableFailedEvent(session)).toEqual({
			type: 'chat-failed',
			conversationId: 'session-1',
			messageId: 'message-1',
			error: 'provider-unavailable',
			recoverable: true,
		});
	});
});
