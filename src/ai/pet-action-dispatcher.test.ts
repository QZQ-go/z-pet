import { describe, expect, it, vi } from 'vitest';

import type { PetActionIntent } from './ai-chat-events';
import { dispatchPetActionIntent } from './pet-action-dispatcher';

const baseIntent: PetActionIntent = {
  schemaVersion: 1,
  conversationId: 'conversation-1',
  suiteId: 'suite-1',
  source: 'classifier',
  reason: 'assistant-reply',
  actionToken: 'feedback-shy',
  emotion: 'shy',
  intensity: 'low',
  fallbackEmotion: 'shy',
  confidence: 0.7,
};

describe('pet action dispatcher', () => {
  it('accepts an allowlisted available action token', () => {
    const onActionAccepted = vi.fn();

    const result = dispatchPetActionIntent(baseIntent, {
      availableActionTokens: ['feedback-shy'],
      onActionAccepted,
	});

    expect(result).toEqual({
      status: 'accepted',
      actionToken: 'feedback-shy',
      reason: 'allowlisted-action',
    });
    expect(onActionAccepted).toHaveBeenCalledWith('feedback-shy', baseIntent);
  });

  it('accepts assistant emoji as a first-class action intent source', () => {
    const onActionAccepted = vi.fn();
    const intent: PetActionIntent = {
      ...baseIntent,
      source: 'assistant-emoji',
      actionToken: 'expression-happy',
      emotion: 'happy',
      fallbackEmotion: 'happy',
    };

    const result = dispatchPetActionIntent(intent, {
      availableActionTokens: ['expression-happy'],
      onActionAccepted,
    });

    expect(result).toEqual({
      status: 'accepted',
      actionToken: 'expression-happy',
      reason: 'allowlisted-action',
    });
    expect(onActionAccepted).toHaveBeenCalledWith('expression-happy', intent);
  });

	it('accepts basic expression action tokens for LLM-controlled expressions', () => {
		const expressionTokens = [
			'expression',
			'expression-singing',
			'expression-crying',
			'expression-angry',
			'expression-happy',
			'expression-sleepy',
			'expression-smug',
			'expression-confused',
		] as const;

		for (const actionToken of expressionTokens) {
			const onActionAccepted = vi.fn();
			const intent: PetActionIntent = {
				...baseIntent,
				actionToken,
				emotion: 'happy',
				fallbackEmotion: 'happy',
			};

			const result = dispatchPetActionIntent(intent, {
				availableActionTokens: [actionToken],
				onActionAccepted,
			});

			expect(result).toEqual({
				status: 'accepted',
				actionToken,
				reason: 'allowlisted-action',
			});
			expect(onActionAccepted).toHaveBeenCalledWith(actionToken, intent);
		}
	});

	it('falls back to emotion when the expression token is unavailable', () => {
		const onFallbackEmotion = vi.fn();
		const intent: PetActionIntent = {
			...baseIntent,
			actionToken: 'expression',
			emotion: 'happy',
			fallbackEmotion: 'happy',
		};

		const result = dispatchPetActionIntent(intent, {
			availableActionTokens: ['feedback-shy'],
			onFallbackEmotion,
		});

		expect(result).toEqual({
			status: 'fallback-emotion',
			emotion: 'happy',
			reason: 'action-unavailable',
		});
		expect(onFallbackEmotion).toHaveBeenCalledWith('happy', intent);
	});

  it('falls back to emotion when the requested action is not available', () => {
    const onFallbackEmotion = vi.fn();

    const result = dispatchPetActionIntent(baseIntent, {
      availableActionTokens: ['feedback-head-pat'],
      onFallbackEmotion,
    });

    expect(result).toEqual({
      status: 'fallback-emotion',
      emotion: 'shy',
      reason: 'action-unavailable',
    });
    expect(onFallbackEmotion).toHaveBeenCalledWith('shy', baseIntent);
  });

	it('accepts only the neutral free-activity token for the suite route', () => {
		const onActionAccepted = vi.fn();
		const intent: PetActionIntent = {
			...baseIntent,
			actionToken: 'free-activity',
			emotion: undefined,
			fallbackEmotion: undefined,
		};

		expect(dispatchPetActionIntent(intent, {
			availableActionTokens: ['free-activity'],
			onActionAccepted,
		})).toEqual({
			status: 'accepted',
			actionToken: 'free-activity',
			reason: 'allowlisted-action',
		});
		expect(onActionAccepted).toHaveBeenCalledWith('free-activity', intent);
		expect(dispatchPetActionIntent({ ...intent, actionToken: 'rest-phone' }, {
			availableActionTokens: ['free-activity'],
			onActionAccepted,
		})).toEqual({ status: 'rejected', reason: 'unknown-action-token' });
	});

	it('rejects suggestions that belong to a suite that is no longer active', () => {
		const onActionAccepted = vi.fn();
		const result = dispatchPetActionIntent(baseIntent, {
			activeSuiteId: 'suite-2',
			availableActionTokens: ['feedback-shy'],
			onActionAccepted,
		});

		expect(result).toEqual({ status: 'rejected', reason: 'stale-suite' });
		expect(onActionAccepted).not.toHaveBeenCalled();
	});

  it('rejects unknown action tokens before invoking handlers', () => {
    const onActionAccepted = vi.fn();

    const result = dispatchPetActionIntent(
      {
        ...baseIntent,
        actionToken: 'tauri:move-window',
      },
      {
        availableActionTokens: ['feedback-shy'],
        onActionAccepted,
      },
    );

    expect(result).toEqual({
      status: 'rejected',
      reason: 'unknown-action-token',
    });
    expect(onActionAccepted).not.toHaveBeenCalled();
  });

  it('rejects malformed payloads without throwing', () => {
    const result = dispatchPetActionIntent({ schemaVersion: 2, conversationId: 'conversation-1' }, {});

    expect(result).toEqual({
      status: 'rejected',
      reason: 'unsupported-schema-version',
    });
  });

  it('passes a sanitized intent to handlers instead of the original payload', () => {
    const onActionAccepted = vi.fn();
    const unsafeIntent = {
      ...baseIntent,
      tool_call_id: 'provider-call-1',
      Authorization: 'Bearer secret-provider-token',
      rawPayload: { arguments: { tauriCommand: 'move_window' } },
      selector: '#pet-card',
    };

    const result = dispatchPetActionIntent(unsafeIntent, {
      availableActionTokens: ['feedback-shy'],
      onActionAccepted,
    });

    expect(result.status).toBe('accepted');
    expect(onActionAccepted).toHaveBeenCalledWith('feedback-shy', baseIntent);
    expect(JSON.stringify(onActionAccepted.mock.calls)).not.toContain('secret-provider-token');
    expect(JSON.stringify(onActionAccepted.mock.calls)).not.toContain('tool_call_id');
    expect(JSON.stringify(onActionAccepted.mock.calls)).not.toContain('tauriCommand');
    expect(JSON.stringify(onActionAccepted.mock.calls)).not.toContain('#pet-card');
  });

  it('rejects invalid semantic fields before invoking handlers', () => {
    const onActionAccepted = vi.fn();

    const result = dispatchPetActionIntent(
      {
        ...baseIntent,
        source: 'openai-raw-tool-call',
      },
      {
        availableActionTokens: ['feedback-shy'],
        onActionAccepted,
      },
    );

    expect(result).toEqual({
      status: 'rejected',
      reason: 'invalid-intent',
    });
    expect(onActionAccepted).not.toHaveBeenCalled();
  });

  it('rejects invalid numeric hint fields before invoking handlers', () => {
    const onFallbackEmotion = vi.fn();

    const result = dispatchPetActionIntent(
      {
        ...baseIntent,
        actionToken: undefined,
        confidence: 2,
      },
      {
        onFallbackEmotion,
      },
    );

    expect(result).toEqual({
      status: 'rejected',
      reason: 'invalid-intent',
    });
    expect(onFallbackEmotion).not.toHaveBeenCalled();
  });
});
