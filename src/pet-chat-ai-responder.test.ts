import { describe, expect, it } from 'vitest';

import type { AiChatEvent } from './ai/ai-chat-events';
import { createMemoryAiCredentialStore } from './ai/ai-credential-store';
import type { AiTextStreamRunner } from './ai/ai-gateway';
import type { AiGatewayService, AiGatewayServiceTextChatInput } from './ai/ai-gateway-service';
import { createMemoryAiSettingsStore } from './ai/ai-settings-store';
import { createDefaultPetChatAiResponder, createPetChatAiResponder } from './pet-chat-ai-responder';

async function collectEvents(events: AsyncIterable<AiChatEvent>): Promise<AiChatEvent[]> {
  const collected: AiChatEvent[] = [];

  for await (const event of events) {
    collected.push(event);
  }

  return collected;
}

describe('pet chat AI responder', () => {
  it('routes UI chat history through the AI Gateway service', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const service: AiGatewayService = {
      streamTextChat(input) {
        requests.push(input);
        return collectableStream([
          {
            type: 'chat-text-delta',
            conversationId: input.conversationId,
            messageId: input.messageId,
            delta: '你好呀',
          },
        ]);
      },
      testConnection() {
        throw new Error('testConnection should not be used by chat responder tests');
      },
    };
    const responder = createPetChatAiResponder({
      service,
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'current-suite',
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await expect(collectEvents(responder({
      messages: [
        { role: 'user', content: '早上好' },
      ],
    }))).resolves.toEqual([
      {
        type: 'chat-text-delta',
        conversationId: 'conversation-1',
        messageId: 'reply-1',
        delta: '你好呀',
      },
    ]);
    expect(requests).toEqual([
      {
        conversationId: 'conversation-1',
        messageId: 'reply-1',
        suiteId: 'current-suite',
        providerId: 'openai',
        modelId: 'gpt-4o-mini',
        messages: [
          { role: 'user', content: '早上好' },
        ],
      },
    ]);
  });

  it('passes saved provider settings including baseURL into the AI Gateway service', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const service: AiGatewayService = {
      streamTextChat(input) {
        requests.push(input);
        return collectableStream([]);
      },
      testConnection() {
        throw new Error('testConnection should not be used by chat responder tests');
      },
    };
    const responder = createPetChatAiResponder({
      service,
      providerId: 'openai-compatible',
      modelId: 'local-model',
      baseURL: 'http://localhost:11434/v1',
      suiteId: 'current-suite',
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: 'hello' }] }));

    expect(requests[0]).toMatchObject({
      providerId: 'openai-compatible',
      modelId: 'local-model',
      baseURL: 'http://localhost:11434/v1',
    });
  });

  it('creates the default responder from saved AI settings and credential store', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const responder = await createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore({
        providerId: 'openai-compatible',
        modelId: 'local-model',
        baseURL: 'http://localhost:11434/v1',
      }),
      credentialStore: createMemoryAiCredentialStore({
        'openai-compatible': 'stored-compatible-key',
      }),
      runTextStream(request) {
        runnerRequests.push(request);
        return textDeltas('hello');
      },
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: 'hello' }] }));

    expect(runnerRequests).toEqual([
      {
        providerId: 'openai-compatible',
        modelId: 'local-model',
        apiKey: 'stored-compatible-key',
        baseURL: 'http://localhost:11434/v1',
        messages: [{ role: 'user', content: 'hello' }],
      },
    ]);
  });

  it('uses the default AI settings snapshot outside the browser when no AI settings store is provided', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const responder = await createDefaultPetChatAiResponder({
      credentialStore: createMemoryAiCredentialStore({
        'openai-compatible': 'stored-compatible-key',
      }),
      runTextStream(request) {
        runnerRequests.push(request);
        return textDeltas('hello');
      },
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: 'hello' }] }));

    expect(runnerRequests).toEqual([
      {
        providerId: 'openai-compatible',
        modelId: 'openai/gpt-5.5',
        apiKey: 'stored-compatible-key',
        baseURL: 'https://api.wecodemaster.com/v1',
        messages: [{ role: 'user', content: 'hello' }],
      },
    ]);
  });
});

async function* collectableStream(events: readonly AiChatEvent[]): AsyncIterable<AiChatEvent> {
  for (const event of events) {
    yield event;
  }
}

async function* textDeltas(...deltas: string[]): AsyncIterable<string> {
  for (const delta of deltas) {
    yield delta;
  }
}
