import { describe, expect, it, vi } from 'vitest';

import type { AiPetActionSuggestedEvent } from '../ai/ai-chat-events';
import { dispatchPetChatActionSuggestedToRuntime } from './pet-chat-action-runtime-adapter';

const expressionEvent: AiPetActionSuggestedEvent = {
	type: 'pet-action-suggested',
	conversationId: 'conversation-1',
	intent: {
		schemaVersion: 1,
		conversationId: 'conversation-1',
		suiteId: 'suite-1',
		source: 'classifier',
		reason: 'assistant-reply',
		actionToken: 'expression-singing',
		emotion: 'happy',
		intensity: 'medium',
		fallbackEmotion: 'happy',
		confidence: 0.7,
	},
};

const expressionActionTokens = [
	'expression',
	'expression-singing',
	'expression-crying',
	'expression-angry',
	'expression-happy',
	'expression-sleepy',
	'expression-smug',
	'expression-confused',
] as const;

type TestPlayActionGroupCommand = {
	type: 'play-action-group';
	actionToken: string;
};

describe('pet chat action runtime adapter', () => {
	it.each([
		[null, 'invalid-intent'],
		['pet-action-suggested', 'invalid-intent'],
		[{ type: 'chat-completed', conversationId: 'conversation-1' }, 'invalid-intent'],
		[{ type: 'pet-action-suggested', conversationId: 'conversation-1' }, 'invalid-intent'],
		[{ type: 'pet-action-suggested', conversationId: 'conversation-1', intent: null }, 'invalid-intent'],
		[
			{
				type: 'pet-action-suggested',
				conversationId: 'conversation-1',
				intent: {
					...expressionEvent.intent,
					schemaVersion: 2,
				},
			},
			'unsupported-schema-version',
		],
	] as const)('rejects malformed outer event payloads without dispatching runtime commands %#', async (event, reason) => {
		const dispatch = vi.fn(async (_command: TestPlayActionGroupCommand): Promise<void> => {});

		const result = await dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: expressionActionTokens,
			dispatchRuntimeCommand: dispatch,
		});

		expect(result).toEqual({
			status: 'rejected',
			reason,
		});
		expect(dispatch).not.toHaveBeenCalled();
	});

	it.each(expressionActionTokens)('dispatches accepted chat %s action suggestions to the runtime command boundary', async (actionToken) => {
		const dispatch = vi.fn(async (_command: TestPlayActionGroupCommand): Promise<void> => {});
		const event: AiPetActionSuggestedEvent = {
			...expressionEvent,
			intent: {
				...expressionEvent.intent,
				actionToken,
			},
		};

		const result = await dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: expressionActionTokens,
			dispatchRuntimeCommand: dispatch,
		});

		expect(result).toEqual({
			status: 'accepted',
			actionToken,
			reason: 'allowlisted-action',
		});
		expect(dispatch).toHaveBeenCalledWith({
			type: 'play-action-group',
			actionToken,
		});
	});

	it('falls back emotion-only chat action suggestions to a visible runtime action group', async () => {
		const dispatch = vi.fn(async (_command: TestPlayActionGroupCommand): Promise<void> => {});
		const event: AiPetActionSuggestedEvent = {
			...expressionEvent,
			intent: {
				...expressionEvent.intent,
				actionToken: undefined,
				emotion: 'happy',
				fallbackEmotion: 'happy',
			},
		};

		const result = await dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: expressionActionTokens,
			dispatchRuntimeCommand: dispatch,
		});

		expect(result).toEqual({
			status: 'fallback-emotion',
			emotion: 'happy',
			reason: 'emotion-only-intent',
		});
		expect(dispatch).toHaveBeenCalledWith({
			type: 'play-action-group',
			actionToken: 'expression-happy',
		});
	});

	it('falls back unavailable chat action suggestions to a visible runtime action group', async () => {
		const dispatch = vi.fn(async (_command: TestPlayActionGroupCommand): Promise<void> => {});
		const event: AiPetActionSuggestedEvent = {
			...expressionEvent,
			intent: {
				...expressionEvent.intent,
				actionToken: 'expression-angry',
				emotion: 'happy',
				fallbackEmotion: 'happy',
			},
		};

		const result = await dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: ['expression'],
			dispatchRuntimeCommand: dispatch,
		});

		expect(result).toEqual({
			status: 'fallback-emotion',
			emotion: 'happy',
			reason: 'action-unavailable',
		});
		expect(dispatch).toHaveBeenCalledWith({
			type: 'play-action-group',
			actionToken: 'expression',
		});
	});

	it('does not dispatch fallback emotion commands when no visible fallback action token is available', async () => {
		const dispatch = vi.fn(async (_command: TestPlayActionGroupCommand): Promise<void> => {});
		const event: AiPetActionSuggestedEvent = {
			...expressionEvent,
			intent: {
				...expressionEvent.intent,
				actionToken: undefined,
				emotion: 'sleepy',
				fallbackEmotion: 'sleepy',
			},
		};

		const result = await dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: ['expression'],
			dispatchRuntimeCommand: dispatch,
		});

		expect(result).toEqual({
			status: 'fallback-emotion',
			emotion: 'sleepy',
			reason: 'emotion-only-intent',
		});
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('does not dispatch runtime commands for rejected chat action suggestions', async () => {
		const dispatch = vi.fn(async (_command: TestPlayActionGroupCommand): Promise<void> => {});

		const result = await dispatchPetChatActionSuggestedToRuntime(
			{
				...expressionEvent,
				intent: {
					...expressionEvent.intent,
					actionToken: 'tauri:move-window',
				},
			},
			{
				availableActionTokens: ['expression-singing'],
				dispatchRuntimeCommand: dispatch,
			},
		);

		expect(result).toEqual({
			status: 'rejected',
			reason: 'unknown-action-token',
		});
		expect(dispatch).not.toHaveBeenCalled();
	});
});
