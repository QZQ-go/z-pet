import { describe, expect, test, vi } from 'vitest';
import { createAiChatAbortError } from './ai-chat-cancellation';
import type { AiChatEvent, AiPetActionSuggestedEvent } from './ai-chat-events';
import {
  createCompanionAgentBridge,
  type CompanionAgentAdapter,
  type CompanionAgentEvent,
  type CompanionAgentRequest,
} from './companion-agent-bridge';

const request: CompanionAgentRequest = {
  turn: { turnId: 'turn-1', conversationId: 'conversation-1', messageId: 'user-1', suiteId: 'suite-1' },
  messages: [{ role: 'user', content: 'hello' }],
};
const ids = { conversationId: 'conversation-1', messageId: 'user-1' };
const started: AiChatEvent = { type: 'chat-started', ...ids, turnId: 'turn-1', suiteId: 'suite-1', providerId: 'openai', modelId: 'test-model' };
const delta: AiChatEvent = { type: 'chat-text-delta', ...ids, turnId: 'turn-1', delta: '你好' };
const completed: AiChatEvent = { type: 'chat-completed', ...ids, turnId: 'turn-1' };
const action: AiPetActionSuggestedEvent = {
  type: 'pet-action-suggested', conversationId: ids.conversationId, messageId: ids.messageId, turnId: 'turn-1',
  intent: { schemaVersion: 1, conversationId: ids.conversationId, suiteId: 'suite-1', source: 'assistant-emoji', reason: 'assistant-reply', actionToken: 'expression-happy' },
};
const wrap = (event: AiChatEvent, turnId = 'turn-1'): CompanionAgentEvent => ({ turnId, event });

function adapterFor(events: CompanionAgentEvent[]): CompanionAgentAdapter {
  return { backendId: 'test', async *streamTurn() { yield* events; } };
}
async function collect(stream: AsyncIterable<AiChatEvent>): Promise<AiChatEvent[]> {
  const events: AiChatEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe('companion turn boundary', () => {
  test('delivers deltas before the backend completes and keeps repeated text', async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const adapter: CompanionAgentAdapter = {
      backendId: 'test',
      async *streamTurn() {
        yield wrap(started);
        yield wrap(delta);
        await pending;
        yield wrap(delta);
        yield wrap(completed);
      },
    };
    const stream = createCompanionAgentBridge(adapter).streamTurn(request)[Symbol.asyncIterator]();
    expect((await stream.next()).value).toEqual(started);
    expect((await stream.next()).value).toEqual(delta);
    release();
    expect((await stream.next()).value).toEqual(delta);
    expect((await stream.next()).value).toEqual(completed);
    expect((await stream.next()).done).toBe(true);
  });

  test('rejects foreign turns, conversations, messages and suite-bound suggestions', async () => {
    const events = [
      wrap(delta, 'old-turn'),
      wrap({ ...delta, conversationId: 'other-conversation' }),
      wrap({ ...delta, messageId: 'other-message' }),
      wrap({ ...started, suiteId: 'other-suite' }),
      wrap({ type: 'chat-failed', ...ids, messageId: 'other-message', error: 'unknown', recoverable: true }),
      wrap({ ...action, intent: { ...action.intent, suiteId: 'other-suite' } }),
      wrap({ ...action, intent: { ...action.intent, conversationId: 'other-conversation' } }),
      wrap(started), wrap(started), wrap({ ...delta, delta: '' }), wrap(delta), wrap(action), wrap(completed),
    ];
    expect(await collect(createCompanionAgentBridge(adapterFor(events)).streamTurn(request)))
      .toEqual([started, delta, action, completed]);
  });

  test('normalizes bounded execution ids and rejects malformed execution events', async () => {
    const validStarted = {
      type: 'chat-execution-started', ...ids, executionId: '  work-1  ', category: 'work', rawPayload: 'discard',
    } as unknown as AiChatEvent;
    const invalidStarted = {
      type: 'chat-execution-started', ...ids, executionId: ' '.repeat(129), category: 'work',
    } as unknown as AiChatEvent;
    const invalidEnded = {
      type: 'chat-execution-ended', ...ids, executionId: 'work-1', category: 'work', outcome: 'unknown',
    } as unknown as AiChatEvent;
    const validEnded = {
      type: 'chat-execution-ended', ...ids, executionId: ' work-1 ', category: 'work', outcome: 'succeeded', rawPayload: 'discard',
    } as unknown as AiChatEvent;

    const events = await collect(createCompanionAgentBridge(adapterFor([
      wrap(validStarted), wrap(invalidStarted), wrap(invalidEnded), wrap(validEnded), wrap(completed),
    ])).streamTurn(request));

    expect(events).toEqual([
      { type: 'chat-execution-started', ...ids, turnId: 'turn-1', executionId: 'work-1', category: 'work' },
      { type: 'chat-execution-ended', ...ids, turnId: 'turn-1', executionId: 'work-1', category: 'work', outcome: 'succeeded' },
      completed,
    ]);
    expect(JSON.stringify(events)).not.toContain('discard');
  });

  test('preserves suite-switch cancellation reason across the turn boundary', async () => {
    const adapter: CompanionAgentAdapter = {
      backendId: 'test',
      async *streamTurn() {
        throw createAiChatAbortError('suite-switch');
      },
    };
    expect(await collect(createCompanionAgentBridge(adapter).streamTurn(request))).toEqual([
      { type: 'chat-cancelled', ...ids, suiteId: 'suite-1', turnId: 'turn-1', reason: 'suite-switch' },
    ]);
  });

  test.each(['chat-completed', 'chat-failed'] as const)('stops at %s and closes the iterator', async (type) => {
    const cleanup = vi.fn();
    const terminal: AiChatEvent = type === 'chat-completed'
      ? completed
      : { type, ...ids, turnId: 'turn-1', error: 'rate-limited', recoverable: true };
    const afterTerminal = vi.fn();
    const adapter: CompanionAgentAdapter = {
      backendId: 'test',
      async *streamTurn() {
        try {
          yield wrap(terminal);
          afterTerminal();
          yield wrap(action);
        } finally {
          cleanup();
        }
      },
    };
    expect(await collect(createCompanionAgentBridge(adapter).streamTurn(request))).toEqual([terminal]);
    expect(afterTerminal).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  test.each(['empty', 'truncated', 'throw-before', 'throw-after'])(
    'turns %s streams into one redacted failure', async (mode) => {
      const partial = mode === 'truncated' || mode === 'throw-after';
      const adapter: CompanionAgentAdapter = {
        backendId: 'test',
        async *streamTurn() {
          if (partial) yield wrap(delta);
          if (mode.startsWith('throw')) throw new Error('raw provider secret');
        },
      };
      const events = await collect(createCompanionAgentBridge(adapter).streamTurn(request));
      expect(events).toEqual([
        ...(partial ? [delta] : []),
        { type: 'chat-failed', ...ids, turnId: 'turn-1', error: 'unknown', recoverable: true },
      ]);
      expect(JSON.stringify(events)).not.toContain('raw provider secret');
    },
  );

  test('preserves route diagnostics and discards unknown fields', async () => {
    const diagnostic = { providerId: 'openai', modelId: 'test-model', statusCode: 429, errorKind: 'rate-limited' as const, failureStage: 'chat-request' as const, requestId: 'chat-attempt-1', causeCode: 'rate-limited' };
    const failed: AiChatEvent = {
      type: 'chat-failed', ...ids, turnId: 'turn-1', error: 'rate-limited', recoverable: true,
      providerId: 'openai', modelId: 'test-model', apiFormat: 'openai-responses', diagnosticSummary: diagnostic,
    };
    const withExtraFields = { ...failed, rawBody: 'discard', diagnosticSummary: { ...diagnostic, rawBody: 'discard' } };
    const extraAction = { ...action, intent: { ...action.intent, rawToolPayload: 'discard' } };
    const events = await collect(createCompanionAgentBridge(adapterFor([wrap(extraAction), wrap(withExtraFields)])).streamTurn(request));
    expect(events).toEqual([action, failed]);
    expect(JSON.stringify(events)).not.toContain('discard');
  });

  test('does not add another terminal event when cleanup fails', async () => {
    const adapter: CompanionAgentAdapter = {
      backendId: 'test',
      async *streamTurn() {
        try { yield wrap(completed); } finally { throw new Error('cleanup'); }
      },
    };
    expect(await collect(createCompanionAgentBridge(adapter).streamTurn(request))).toEqual([completed]);
  });

  test('releases the adapter when the consumer stops reading', async () => {
    const cleanup = vi.fn();
    const adapter: CompanionAgentAdapter = {
      backendId: 'test',
      async *streamTurn() {
        try { yield wrap(delta); yield wrap(completed); } finally { cleanup(); }
      },
    };
    for await (const event of createCompanionAgentBridge(adapter).streamTurn(request)) {
      expect(event).toEqual(delta);
      break;
    }
    expect(cleanup).toHaveBeenCalledOnce();
  });
});
