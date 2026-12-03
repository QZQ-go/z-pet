import { describe, expect, it, vi } from 'vitest';
import { createAiChatAbortError } from '../ai/ai-chat-cancellation';
import type { AiChatEvent } from '../ai/ai-chat-events';
import {
	SIMULATED_REPLY,
	SIMULATED_REPLY_DELAY_MS,
	createPetChatReplyController,
	createProviderUnavailableFailedEvent,
	handlePetChatReplyEvent,
	type PetChatReplyControllerEffect,
	type PetChatReplyControllerState,
	type PetChatResponderTurnContext,
} from './pet-chat-reply-controller';
import {
	getEmotionRuntimeStatus,
	getIdleRuntimeStatus,
	getStreamingRuntimeStatus,
} from './pet-chat-runtime-status';
import type { PetChatSession } from './pet-chat-session-state';
import type { ConversationContextBudget } from './conversation-store';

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

async function* streamEvents(events: readonly AiChatEvent[]): AsyncIterable<AiChatEvent> {
	for (const event of events) {
		yield event;
	}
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
		expect(result.shouldRender).toBe(false);
		expect(result.shouldStop).toBe(false);
	});

	it('ignores deltas after a terminal phase has been reached', () => {
		const session = createSession();
		const completed = handleEvent({
			session,
			event: {
				type: 'chat-completed',
				conversationId: session.id,
				messageId: 'reply-1',
			},
		});
		const late = handleEvent({
			session,
			state: completed.state,
			event: {
				type: 'chat-text-delta',
				conversationId: session.id,
				messageId: 'reply-1',
				delta: '迟到内容',
			},
		});

		expect(completed.state.phase).toBe('completed');
		expect(late.effects).toEqual([]);
		expect(late.state).toBe(completed.state);
		expect(session.currentMessageId).toBe('message-1');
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

	it('stages leading whitespace and does not create an empty assistant message', () => {
		const session = createSession();
		const createMessageId = createMessageIdFactory();
		const whitespace = handlePetChatReplyEvent({
			session,
			state: createState(),
			event: { type: 'chat-text-delta', conversationId: session.id, messageId: 'reply-1', delta: '  \n' },
			createMessageId,
			canGenerateTitle: false,
			resetRuntimeStatus: () => createState().runtimeStatus,
		});
		expect(session.messages).toHaveLength(1);
		expect(whitespace.state.pendingWhitespace).toBe('  \n');

		const visible = handlePetChatReplyEvent({
			session,
			state: whitespace.state,
			event: { type: 'chat-text-delta', conversationId: session.id, messageId: 'reply-1', delta: '回复' },
			createMessageId,
			canGenerateTitle: false,
			resetRuntimeStatus: () => createState().runtimeStatus,
		});
		expect(session.messages).toHaveLength(2);
		expect(visible.state.assistantMessage).toMatchObject({ text: '  \n回复', metadata: { status: 'streaming' } });
		expect(visible.effects).toHaveLength(1);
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
						status: 'failed',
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

	it('requests action persistence without dispatching before lifecycle completion', () => {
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
		]);
	});

	it('ignores action suggestions whose intent belongs to another suite', async () => {
		const session = { ...createSession(), suiteId: 'suite-a' };
		const appliedEffects: PetChatReplyControllerEffect[] = [];
		const traces: string[] = [];
		const controller = createPetChatReplyController({
			respond: () => streamEvents([
				{
					type: 'pet-action-suggested', conversationId: session.id, messageId: 'message-1',
					intent: {
						schemaVersion: 1, conversationId: session.id, suiteId: 'suite-b', source: 'assistant-emoji', reason: 'assistant-reply', actionToken: 'expression-happy',
					},
				},
				{ type: 'chat-completed', conversationId: session.id, messageId: 'message-1' },
			]),
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => createState().runtimeStatus,
			traceChatLifecycleEvent: vi.fn(),
			routePresenceFeedback: vi.fn(),
			appendTrace: vi.fn((input) => traces.push(input.result ?? '')),
			applyEffects: (_session, effects) => appliedEffects.push(...effects),
			render: vi.fn(),
		});

		await controller.queueAiReply(session.id);
		expect(appliedEffects.some((effect) => effect.type === 'persist-action-suggestion')).toBe(false);
		expect(traces).toContain('ignored');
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
				type: 'update-message-content',
				message: expect.objectContaining({ id: 'message-2', metadata: { status: 'completed' } }),
			},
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

	it('assembles AI requests, traces lifecycle events, and applies stream effects', async () => {
		const session = createSession();
		const traces: unknown[] = [];
		const lifecycleEvents: AiChatEvent[] = [];
		const presenceEvents: AiChatEvent[] = [];
		const appliedEffects: PetChatReplyControllerEffect[] = [];
		const render = vi.fn();
		const setRuntimeStatus = vi.fn();
		const setSessionThinking = vi.fn();
		let nextMessageId = 1;
		const respond = vi.fn(() => streamEvents([
			{
				type: 'chat-text-delta',
				conversationId: 'session-1',
				messageId: 'old-message',
				delta: '迟到内容',
			},
			{
				type: 'chat-text-delta',
				conversationId: 'session-1',
				messageId: 'message-1',
				delta: '收到啦',
			},
			{
				type: 'chat-completed',
				conversationId: 'session-1',
				messageId: 'message-1',
			},
		]));
		const controller = createPetChatReplyController({
			respond,
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: () => `message-${++nextMessageId}`,
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus,
			setSessionThinking,
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => getIdleRuntimeStatus({
				hasResponder: true,
				routeCapability: 'pet-actions',
			}),
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event),
			routePresenceFeedback: (event) => presenceEvents.push(event),
			appendTrace: (trace) => traces.push(trace),
			applyEffects: (_session, effects) => appliedEffects.push(...effects),
			render,
		});

		await controller.queueAiReply('session-1');

		expect(respond).toHaveBeenCalledWith(expect.objectContaining({
			conversationId: 'session-1',
			messageId: 'message-1',
			traceId: 'chat:session-1:message-1',
			messages: [
				{
					role: 'user',
					content: '帮我整理今天的素材',
				},
			],
			appendTrace: expect.any(Function),
		}));
		expect(traces).toEqual(expect.arrayContaining([
			expect.objectContaining({
				step: 'request-assembly',
				conversationId: 'session-1',
				messageId: 'message-1',
				result: 'ok',
				payloadSummary: expect.objectContaining({
					visibleMessageCount: 1,
				}),
			}),
			expect.objectContaining({
				step: 'chat-lifecycle',
				result: 'ignored',
				reason: 'turn-identity-mismatch',
			}),
		]));
		expect(lifecycleEvents.map((event) => event.type)).toEqual([
			'chat-text-delta',
			'chat-completed',
		]);
		expect(presenceEvents).toEqual(lifecycleEvents);
		expect(appliedEffects).toEqual(expect.arrayContaining([
			{
				type: 'append-message',
				message: expect.objectContaining({
					id: 'message-2',
					text: '收到啦',
					parentId: 'message-1',
				}),
			},
		]));
		expect(appliedEffects).toHaveLength(3);
		expect(setSessionThinking).toHaveBeenLastCalledWith('session-1', false);
		expect(render).toHaveBeenCalledTimes(1);
		controller.cancelReply('session-1');
		expect(lifecycleEvents.map((event) => event.type)).toEqual([
			'chat-text-delta',
			'chat-completed',
		]);
	});

	it('uses createResponder with resolved AI settings', async () => {
		const session = createSession();
		const responder = vi.fn(() => streamEvents([
			{
				type: 'chat-completed',
				conversationId: 'session-1',
				messageId: 'message-1',
			},
		]));
		const createResponder = vi.fn(async () => responder);
		const controller = createPetChatReplyController({
			createResponder,
			getAiSettings: () => ({
				providerId: 'openai-compatible',
				modelId: 'gpt-5.5',
				apiFormat: 'openai-chat-completions',
				baseURL: 'https://api.example.test/v1',
			}),
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => createState().runtimeStatus,
			traceChatLifecycleEvent: vi.fn(),
			routePresenceFeedback: vi.fn(),
			appendTrace: vi.fn(),
			applyEffects: vi.fn(),
			render: vi.fn(),
		});

		await controller.queueAiReply('session-1');

		expect(createResponder).toHaveBeenCalledWith({
			providerId: 'openai-compatible',
			modelId: 'gpt-5.5',
			apiFormat: 'openai-chat-completions',
			baseURL: 'https://api.example.test/v1',
		}, undefined, session.messages[0].text);
		expect(responder).toHaveBeenCalledTimes(1);
	});

	it('settles an unterminated stream as a recoverable failure for the original round', async () => {
		const session = createSession();
		const finishStreamingMessage = vi.fn();
		const lifecycleEvents: AiChatEvent[] = [];
		const presenceEvents: AiChatEvent[] = [];
		const controller = createPetChatReplyController({
			respond: () => streamEvents([
				{
					type: 'chat-text-delta',
					conversationId: 'session-1',
					messageId: 'message-1',
					delta: '未完整结束的回复',
				},
			]),
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => createState().runtimeStatus,
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event),
			routePresenceFeedback: (event) => presenceEvents.push(event),
			appendTrace: vi.fn(),
			applyEffects: (_session, effects) => {
				const appendedMessage = effects.find((effect) => effect.type === 'append-message')?.message;
				if (appendedMessage) session.currentMessageId = appendedMessage.id;
			},
			finishStreamingMessage,
			render: vi.fn(),
		});

		await controller.queueAiReply('session-1');

		expect(session.currentMessageId).toBe('message-2');
		expect(finishStreamingMessage).toHaveBeenCalledOnce();
		expect(finishStreamingMessage).toHaveBeenCalledWith(session, 'message-1');
		expect(lifecycleEvents.map((event) => event.type)).toEqual(['chat-text-delta', 'chat-failed']);
		expect(lifecycleEvents[1]).toMatchObject({
		 type: 'chat-failed',
		 error: 'unknown',
		 turnId: expect.any(String),
	});
		expect(presenceEvents).toEqual(lifecycleEvents);
	});

	it('excludes a partial failed assistant from the next AI context', () => {
		const session = createSession();
		const message = { id: 'message-2', parentId: 'message-1', role: 'pet' as const, text: '部分回复', includeInAiHistory: true, createdAt: 2 };
		session.messages.push(message);
		const result = handleEvent({
			session,
			state: { ...createState(), assistantMessage: message },
			event: { type: 'chat-failed', conversationId: session.id, messageId: 'reply-1', error: 'unknown', recoverable: true },
		});
		expect(result.state.assistantMessage).toMatchObject({ text: '部分回复', includeInAiHistory: false, metadata: { status: 'failed' } });
	});

	it('converts responder creation failure into provider-unavailable failure copy', async () => {
		const session = createSession();
		const appliedEffects: PetChatReplyControllerEffect[] = [];
		const lifecycleEvents: AiChatEvent[] = [];
		const presenceEvents: AiChatEvent[] = [];
		const controller = createPetChatReplyController({
			createResponder: async () => {
				session.currentMessageId = 'new-message-after-turn-start';
				throw new Error('no provider');
			},
			getAiSettings: () => ({
				providerId: 'openai',
				modelId: 'gpt-5.5',
			}),
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => createState().runtimeStatus,
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event),
			routePresenceFeedback: (event) => presenceEvents.push(event),
			appendTrace: vi.fn(),
			applyEffects: (_session, effects) => appliedEffects.push(...effects),
			render: vi.fn(),
		});

		await controller.queueAiReply('session-1');

		expect(lifecycleEvents).toEqual([
			expect.objectContaining({
				type: 'chat-failed',
				messageId: 'message-1',
				error: 'provider-unavailable',
				recoverable: true,
			}),
		]);
		expect(presenceEvents).toEqual(lifecycleEvents);
		expect(appliedEffects.slice(1)).toEqual([
			{
				type: 'update-message-content',
				message: expect.objectContaining({
					includeInAiHistory: false,
					errorKind: 'provider-unavailable',
					metadata: {
						errorCode: 'provider-unavailable',
						status: 'failed',
					},
				}),
			},
		]);
	});

	it('queues simulated replies with a completed lifecycle event and fallback copy', () => {
		const session = createSession();
		const appliedEffects: PetChatReplyControllerEffect[] = [];
		const lifecycleEvents: AiChatEvent[] = [];
		const presenceEvents: AiChatEvent[] = [];
		const scheduled: Array<{ handler: () => void; timeout: number }> = [];
		const render = vi.fn();
		const setRuntimeStatus = vi.fn();
		const setSessionThinking = vi.fn();
		const controller = createPetChatReplyController({
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus,
			setSessionThinking,
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => getIdleRuntimeStatus({
				hasResponder: false,
				routeCapability: 'text-only',
			}),
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event),
			routePresenceFeedback: (event) => presenceEvents.push(event),
			appendTrace: vi.fn(),
			applyEffects: (_session, effects) => appliedEffects.push(...effects),
			render,
			setTimeout: (handler, timeout) => {
				scheduled.push({ handler, timeout });
				return 1;
			},
		});

		controller.queueSimulatedReply('session-1');
		expect(scheduled).toEqual([
			{
				handler: expect.any(Function),
				timeout: SIMULATED_REPLY_DELAY_MS,
			},
		]);

		scheduled[0]?.handler();

		expect(lifecycleEvents).toEqual([
			expect.objectContaining({
				type: 'chat-completed',
				conversationId: 'session-1',
				messageId: 'message-1',
				turnId: expect.any(String),
			}),
		]);
		expect(presenceEvents).toEqual(lifecycleEvents);
		expect(setSessionThinking).toHaveBeenCalledWith('session-1', false);
		expect(setRuntimeStatus).toHaveBeenCalledWith(expect.objectContaining({
			kind: 'connected',
		}), 'session-1');
		expect(appliedEffects).toEqual(expect.arrayContaining([
			{
				type: 'append-message',
				message: expect.objectContaining({
					text: SIMULATED_REPLY,
					includeInAiHistory: true,
					parentId: 'message-1',
				}),
			},
		]));
		expect(appliedEffects).toHaveLength(2);
		expect(render).toHaveBeenCalledTimes(1);
	});

	it('turns an empty completed stream into a recoverable failed message', async () => {
		const session = createSession();
		const effects: PetChatReplyControllerEffect[] = [];
		const lifecycleEvents: AiChatEvent[] = [];
		const presenceEvents: AiChatEvent[] = [];
		const controller = createPetChatReplyController({
			respond: async function* () {
				yield { type: 'chat-completed', conversationId: session.id, messageId: 'message-1' };
			},
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(), setSessionThinking: vi.fn(), hasTitleGenerator: () => false,
			resetRuntimeStatus: () => createState().runtimeStatus,
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event), routePresenceFeedback: event => presenceEvents.push(event), appendTrace: vi.fn(),
			applyEffects: (_session, nextEffects) => effects.push(...nextEffects), render: vi.fn(),
		});

		await controller.queueAiReply(session.id);
		expect(lifecycleEvents.map((event) => event.type)).toEqual(['chat-failed']);
		expect(presenceEvents.map((event) => event.type)).toEqual(['chat-failed']);
		expect(effects).toHaveLength(2);
		expect(effects[1]).toMatchObject({ type: 'update-message-content', message: { errorKind: 'unknown', metadata: { status: 'failed' } } });
	});

	it('cancels an active responder without appending an error or title task', async () => {
		const session = createSession();
		const lifecycleEvents: AiChatEvent[] = [];
		const effects: PetChatReplyControllerEffect[] = [];
		let release: (() => void) | undefined;
		let reportBudget: ((budget: ConversationContextBudget) => void) | undefined;
		const budgetReports = vi.fn();
		const controller = createPetChatReplyController({
			onContextBudget: budgetReports,
			respond: ({ signal, onContextBudget }) => (async function* () {
				reportBudget = onContextBudget;
				yield { type: 'chat-text-delta', conversationId: session.id, messageId: 'message-1', delta: '部分回复' };
				await new Promise<void>((resolve) => {
					release = resolve;
					signal?.addEventListener('abort', () => resolve(), { once: true });
				});
				yield { type: 'chat-text-delta', conversationId: session.id, messageId: 'message-1', delta: '迟到内容' };
			})(),
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => true,
			resetRuntimeStatus: () => getIdleRuntimeStatus({ hasResponder: true, routeCapability: 'pet-actions' }),
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event),
			routePresenceFeedback: vi.fn(),
			appendTrace: vi.fn(),
			applyEffects: (_session, nextEffects) => effects.push(...nextEffects),
			render: vi.fn(),
		});

		const pending = controller.queueAiReply(session.id);
		await vi.waitFor(() => expect(session.messages[1]?.text).toBe('部分回复'));
		session.currentMessageId = 'message-99';
		controller.cancelReply(session.id);
		reportBudget?.('summarized');
		release?.();
		await pending;

		expect(lifecycleEvents.map((event) => event.type)).toEqual(['chat-text-delta', 'chat-cancelled']);
		expect(lifecycleEvents[1]).toMatchObject({ messageId: 'message-1' });
		expect(effects).toHaveLength(3);
		expect(effects.some((effect) => effect.type === 'start-title-task')).toBe(false);
		expect(budgetReports).toHaveBeenCalledTimes(1);
		expect(budgetReports).toHaveBeenCalledWith(session, 'message-1', 'full');
	});

	it('records native suite-switch cancellation reason on the originating message', async () => {
		const session = createSession();
		const lifecycleEvents: AiChatEvent[] = [];
		const controller = createPetChatReplyController({
			respond: () => (async function* () { throw createAiChatAbortError('suite-switch'); })(),
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => getIdleRuntimeStatus({ hasResponder: true, routeCapability: 'pet-actions' }),
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event),
			routePresenceFeedback: vi.fn(),
			appendTrace: vi.fn(),
			applyEffects: vi.fn(),
			render: vi.fn(),
		});

		await controller.queueAiReply(session.id, 'turn-suite-switch');

		expect(lifecycleEvents[lifecycleEvents.length - 1]).toMatchObject({ type: 'chat-cancelled', reason: 'suite-switch' });
		expect(session.messages[session.messages.length - 1]?.metadata).toMatchObject({ status: 'interrupted', interruptionReason: 'suite-switch' });
	});

	it('cancels a switched-away session and rejects its late delta', async () => {
		const session = createSession();
		const effects: PetChatReplyControllerEffect[] = [];
		const lifecycleEvents: AiChatEvent[] = [];
		let release: (() => void) | undefined;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const controller = createPetChatReplyController({
			respond: ({ signal }) => (async function* () {
				yield { type: 'chat-text-delta', conversationId: session.id, messageId: 'message-1', delta: '保留的前半段' };
				await gate;
				yield { type: 'chat-text-delta', conversationId: session.id, messageId: 'message-1', delta: '不应写入' };
				yield { type: 'chat-completed', conversationId: session.id, messageId: 'message-1' };
				void signal;
			})(),
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => true,
			resetRuntimeStatus: () => getIdleRuntimeStatus({ hasResponder: true, routeCapability: 'pet-actions' }),
			traceChatLifecycleEvent: (event) => lifecycleEvents.push(event),
			routePresenceFeedback: vi.fn(),
			appendTrace: vi.fn(),
			applyEffects: (_session, nextEffects) => effects.push(...nextEffects),
			render: vi.fn(),
		});

		const pending = controller.queueAiReply(session.id, 'turn-old');
		await vi.waitFor(() => expect(session.messages[1]?.text).toBe('保留的前半段'));
		controller.cancelReply(session.id, 'session-switch');
		release?.();
		await pending;

		expect(lifecycleEvents.map((event) => event.type)).toEqual(['chat-text-delta', 'chat-cancelled']);
		expect(lifecycleEvents[1]).toMatchObject({ type: 'chat-cancelled', reason: 'session-switch', turnId: 'turn-old' });
		expect(effects).toHaveLength(3);
		expect(JSON.stringify(effects)).not.toContain('不应写入');
	});

	it('cancels delayed simulated replies and disposes active turns', () => {
		const session = createSession();
		const scheduled: Array<() => void> = [];
		const effects: PetChatReplyControllerEffect[] = [];
		const controller = createPetChatReplyController({
			getAiSettings: () => undefined,
			getSessionById: () => session,
			createMessageId: createMessageIdFactory(),
			getRuntimeStatus: () => createState().runtimeStatus,
			setRuntimeStatus: vi.fn(),
			setSessionThinking: vi.fn(),
			hasTitleGenerator: () => false,
			resetRuntimeStatus: () => createState().runtimeStatus,
			traceChatLifecycleEvent: vi.fn(), routePresenceFeedback: vi.fn(), appendTrace: vi.fn(),
			applyEffects: (_session, nextEffects) => effects.push(...nextEffects), render: vi.fn(),
			setTimeout: (handler) => { scheduled.push(handler); return 1; },
		});
		controller.queueSimulatedReply(session.id);
		controller.cancelReply(session.id);
		scheduled[0]?.();
		expect(effects).toHaveLength(2);
		expect(session.messages[1]).toMatchObject({ text: '', includeInAiHistory: false, metadata: { status: 'cancelled' } });
		controller.dispose();
	});

	describe('turn context delivery (ZP-2026-0151 A2)', () => {
		function createTurnContextHarness() {
			const session = createSession();
			const contexts: Array<PetChatResponderTurnContext | undefined> = [];
			let prepareReplyCalls = 0;
			let releasePrepareReply: (() => void) | undefined;
			const controller = createPetChatReplyController({
				createResponder: async (_settings, turnContext) => {
					contexts.push(turnContext);
					return () => streamEvents([
						{ type: 'chat-text-delta', conversationId: session.id, messageId: 'message-1', delta: '收到' },
						{ type: 'chat-completed', conversationId: session.id, messageId: 'message-1' },
					]);
				},
				getAiSettings: () => ({ providerId: 'openai-compatible', modelId: 'gpt-5.5' }),
				getSessionById: () => session,
				createMessageId: createMessageIdFactory(),
				getRuntimeStatus: () => createState().runtimeStatus,
				setRuntimeStatus: vi.fn(),
				setSessionThinking: vi.fn(),
				hasTitleGenerator: () => false,
				resetRuntimeStatus: () => createState().runtimeStatus,
				traceChatLifecycleEvent: vi.fn(),
				routePresenceFeedback: vi.fn(),
				appendTrace: vi.fn(),
				applyEffects: vi.fn(),
				prepareReply: async () => {
					prepareReplyCalls += 1;
					await new Promise<void>((resolve) => { releasePrepareReply = resolve; });
				},
				render: vi.fn(),
			});
			return {
				session,
				contexts,
				get prepareReplyCalls() { return prepareReplyCalls; },
				releasePrepareReply: () => releasePrepareReply?.(),
				controller,
			};
		}

		it('delivers the submit-bound turn context to createResponder after the prepareReply wait', async () => {
			const harness = createTurnContextHarness();
			const pending = harness.controller.queueAiReply('session-1', 'turn-a', undefined, { suiteId: 'suite-a' });
			await vi.waitFor(() => expect(harness.prepareReplyCalls).toBe(1));
			harness.releasePrepareReply();
			await pending;

			expect(harness.contexts).toEqual([{ suiteId: 'suite-a' }]);
		});

		it('drops a cancelled run context and delivers only the next turn context', async () => {
			const harness = createTurnContextHarness();
			const cancelled = harness.controller.queueAiReply('session-1', 'turn-a', undefined, { suiteId: 'suite-a' });
			await vi.waitFor(() => expect(harness.prepareReplyCalls).toBe(1));
			harness.controller.cancelReply('session-1', 'user-stop');
			harness.releasePrepareReply();
			await cancelled;
			expect(harness.contexts).toEqual([]);

			const next = harness.controller.queueAiReply('session-1', 'turn-b', undefined, { suiteId: 'suite-b' });
			await vi.waitFor(() => expect(harness.prepareReplyCalls).toBe(2));
			harness.releasePrepareReply();
			await next;

			expect(harness.contexts).toEqual([{ suiteId: 'suite-b' }]);
		});

		it('passes undefined context to factories when the caller supplies none', async () => {
			const harness = createTurnContextHarness();
			const pending = harness.controller.queueAiReply('session-1');
			await vi.waitFor(() => expect(harness.prepareReplyCalls).toBe(1));
			harness.releasePrepareReply();
			await pending;

			expect(harness.contexts).toEqual([undefined]);
		});
	});
});
