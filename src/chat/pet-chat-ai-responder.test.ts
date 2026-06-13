import { describe, expect, it } from 'vitest';

import type { AiChatEvent } from '../ai/ai-chat-events';
import { createMemoryAiCredentialStore } from '../ai/ai-credential-store';
import type { AiTextStreamRunner } from '../ai/ai-gateway';
import type { AiGatewayService, AiGatewayServiceTextChatInput } from '../ai/ai-gateway-service';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createDefaultPetChatAiResponder, createPetChatAiResponder } from './pet-chat-ai-responder';
import { savePetPreferences } from '../state/pet-preferences';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';

function createStorageStub(): Storage {
  const map = new Map<string, string>();

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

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
    expect(requests[0]).toMatchObject({
      conversationId: 'conversation-1',
      messageId: 'reply-1',
      suiteId: 'current-suite',
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
    });
    expect(requests[0]?.messages[0]).toMatchObject({ role: 'system' });
    expect(requests[0]?.messages[0]?.content).toContain('You are the current desktop pet in z-pet');
    expect(requests[0]?.messages[0]?.content).toContain('When the user asks you to play or show a pet action');
    expect(requests[0]?.messages[0]?.content).toContain('Do not say you cannot control the desktop pet');
    expect(requests[0]?.messages[1]).toEqual({ role: 'user', content: '早上好' });
  });

  it('reuses local chat lifecycle ids when the mounted chat app provides them', async () => {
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
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'current-suite',
      createId: () => 'generated-id',
    });

    await collectEvents(responder({
      conversationId: 'session-1',
      messageId: 'message-1',
      messages: [
        { role: 'user', content: '先想一下' },
      ],
    }));

    expect(requests[0]).toMatchObject({
      conversationId: 'session-1',
      messageId: 'message-1',
    });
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

  it('prepends suite persona as a system message before chat history', async () => {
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
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'current-suite',
      aiPersona: {
        schemaVersion: 1,
        identity: { name: '小火花', species: '猫' },
        soul: { coreTraits: ['温柔', '黏人'] },
        speechStyle: { tone: '元气但不吵' },
      },
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: '早上好' }] }));

    expect(requests[0]?.messages).toHaveLength(2);
    expect(requests[0]?.messages[0]).toMatchObject({ role: 'system' });
    expect(requests[0]?.messages[0]?.content).toContain('Name: 小火花');
    expect(requests[0]?.messages[0]?.content).toContain('Core traits: 温柔, 黏人');
    expect(requests[0]?.messages[1]).toEqual({ role: 'user', content: '早上好' });
  });

  it('prepends only the app capability prompt for an empty suite persona', async () => {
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
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'current-suite',
      aiPersona: {
        schemaVersion: 1,
        identity: { name: '' },
        soul: { coreTraits: [] },
        speechStyle: { tone: '' },
      },
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: '早上好' }] }));

    expect(requests[0]?.messages[0]).toMatchObject({ role: 'system' });
    expect(requests[0]?.messages[0]?.content).toContain('When the user asks you to play or show a pet action');
    expect(requests[0]?.messages[0]?.content).not.toContain('--- BEGIN DESCRIPTIVE PET PERSONA DATA ---');
    expect(requests[0]?.messages[1]).toEqual({ role: 'user', content: '早上好' });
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
      expect.objectContaining({
        providerId: 'openai-compatible',
        modelId: 'local-model',
        apiKey: 'stored-compatible-key',
        baseURL: 'http://localhost:11434/v1',
        messages: [
          expect.objectContaining({ role: 'system' }),
          { role: 'user', content: 'hello' },
        ],
      }),
    ]);
  });

  it('loads active suite persona for the default responder when preference storage is provided', async () => {
    const storage = createStorageStub();
    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 50,
      aiPersona: {
        schemaVersion: 1,
        identity: { name: '小火花' },
        soul: { coreTraits: ['温柔'] },
        speechStyle: { tone: '元气' },
      },
      suiteLibrary: {
        activeSuiteId: 'default-suite',
        suites: [
          {
            id: 'default-suite',
            name: '猫娘小Z',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
            aiPersona: {
              schemaVersion: 1,
              identity: { name: '小火花' },
              soul: { coreTraits: ['温柔'] },
              speechStyle: { tone: '元气' },
            },
          },
        ],
      },
      localAppState: {
        petScale: 1,
        galleryItems: [],
        gallerySystemItemNames: {},
        dividerPercent: 50,
      },
    });
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const responder = await createDefaultPetChatAiResponder({
      petPreferencesStorage: storage,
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

    expect(runnerRequests[0]?.messages[0]).toMatchObject({ role: 'system' });
    expect(runnerRequests[0]?.messages[0]?.content).toContain('Name: 小火花');
    expect(runnerRequests[0]?.messages[1]).toEqual({ role: 'user', content: 'hello' });
  });

  it('does not synthesize a responder persona when the active user suite has no explicit persona', async () => {
    const storage = createStorageStub();
    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      createdActionGroups: [],
      galleryItems: [],
      gallerySystemItemNames: {},
      dividerPercent: 50,
      suiteLibrary: {
        activeSuiteId: 'firefly-suite',
        suites: [
          {
            id: 'firefly-suite',
            name: 'Q版流萤',
            provenance: { type: 'user' },
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
            galleryItems: [],
          },
        ],
      },
      localAppState: {
        petScale: 1,
        galleryItems: [],
        gallerySystemItemNames: {},
        dividerPercent: 50,
      },
    });
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const responder = await createDefaultPetChatAiResponder({
      petPreferencesStorage: storage,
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

    expect(runnerRequests[0]?.messages[0]?.content).toContain('You are the current desktop pet');
    expect(runnerRequests[0]?.messages[0]?.content).not.toContain('Name: Q版流萤');
    expect(runnerRequests[0]?.messages[0]?.content).not.toContain('猫娘小Z');
  });

  it('uses the default AI settings snapshot outside the browser when no AI settings store is provided', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const responder = await createDefaultPetChatAiResponder({
      credentialStore: createMemoryAiCredentialStore({
        openai: 'stored-openai-key',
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
      expect.objectContaining({
        providerId: 'openai',
        modelId: 'gpt-4o-mini',
        apiKey: 'stored-openai-key',
        messages: [
          expect.objectContaining({ role: 'system' }),
          { role: 'user', content: 'hello' },
        ],
      }),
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
