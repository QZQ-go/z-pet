import { describe, expect, it, vi } from 'vitest';

import type { AiChatEvent } from '../ai/ai-chat-events';
import { createMemoryAiCredentialStore } from '../ai/ai-credential-store';
import { AiTextStreamError, type AiChatStreamMessage, type AiTextStreamRunner } from '../ai/ai-gateway';
import type { AiGatewayService, AiGatewayServiceTextChatInput } from '../ai/ai-gateway-service';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createDefaultPetChatAiResponder, createPetChatAiResponder, createPetChatAiTurnAssembler } from './pet-chat-ai-responder';
import { getAiMessageSize, MAX_AI_CONTEXT_CHARS, MAX_AI_CONTEXT_MESSAGES, resolvePetChatContextChars } from './pet-chat-ai-message-projection';
import { createCompanionMemoryPrompt } from '../assistant/companion-memory';
import { PET_SKILL_LIMITS } from '../skills/pet-skill-contract';
import { createPetAiPersonaSystemPrompt } from '../ai/pet-ai-persona';
import { createAgentExecutionPrompt } from '../ai/agent-execution-prompt';
import { loadPetPreferences, savePetPreferences } from '../state/pet-preferences';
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

/** The request carries one system message per retained block; the model sees them joined. */
function systemPromptText(messages: readonly AiChatStreamMessage[]): string {
  return messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
}

describe('pet chat AI responder', () => {
  it('reads fresh host memory at each send boundary and skips internal requests', async () => {
    const requests: Parameters<AiTextStreamRunner>[0][] = [];
    const makeMemory = (content: string) => ({ suiteId: 'pet-a', content, revision: 2, lastChangeId: 'c2', used: content.length, limit: 4000, canUndo: true, initialized: true });
    const memoryClient = { read: vi.fn(async () => makeMemory('偏好茶')), write: vi.fn(), undo: vi.fn() };
    const options = {
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'local-model' }),
      credentialStore: createMemoryAiCredentialStore({ 'openai-compatible': 'key' }),
      suiteId: 'pet-a', memoryClient,
      runTextStream(request: Parameters<AiTextStreamRunner>[0]) { requests.push(request); return textDeltas('ok'); },
    } as const;
    const first = await createDefaultPetChatAiResponder(options);
    memoryClient.read.mockResolvedValue(makeMemory('改为咖啡'));
    await collectEvents(first({ messages: [{ role: 'user', content: '喜欢什么' }] }));
    expect(systemPromptText(requests[0].messages)).toContain('偏好茶');
    const second = await createDefaultPetChatAiResponder(options);
    await collectEvents(second({ messages: [{ role: 'user', content: '新会话喜欢什么' }] }));
    expect(systemPromptText(requests[1].messages)).toContain('改为咖啡');
    expect(systemPromptText(requests[1].messages)).not.toContain('偏好茶');
    expect(systemPromptText(requests[1].messages)).toContain('Without a memory write tool, explain that you cannot save lasting changes on this route.');
    expect(requests[1].messages[0]?.content).toBe(createAgentExecutionPrompt());
    expect(memoryClient.write).not.toHaveBeenCalled();
    expect(memoryClient.undo).not.toHaveBeenCalled();
    await createDefaultPetChatAiResponder({ ...options, suppressPersona: true });
    expect(memoryClient.read).toHaveBeenCalledTimes(2);
    memoryClient.read.mockRejectedValue(new Error('disk'));
    await expect(createDefaultPetChatAiResponder(options)).rejects.toThrow('私人记忆读取失败');
    expect(requests).toHaveLength(2);
    memoryClient.read.mockResolvedValue({ ...makeMemory('其他宠'), suiteId: 'pet-b' });
    await expect(createDefaultPetChatAiResponder(options)).rejects.toThrow('归属不匹配');
  });

  it('projects one user message with attachments for Pi and excludes the old summary', () => {
    const persona = { schemaVersion: 1 as const, identity: { name: '晨星' }, soul: { personality: '' }, speechStyle: { tone: '' } };
    const assemble = createPetChatAiTurnAssembler({ suiteId: 'pet-a', aiPersona: persona });
    persona.identity.name = '晚星';
    const currentMessage: AiChatStreamMessage = {
      role: 'user', content: '请看看附件', parts: [
        { type: 'text', text: '请看看附件' },
        { type: 'image', attachmentId: 'image-1', mediaType: 'image/png', name: 'pet.png', sizeBytes: 4, dataUrl: 'data:image/png;base64,dGVzdA==' },
      ],
    };
    const messages: AiChatStreamMessage[] = [
      { role: 'system', content: '历史摘要哨兵' },
      { role: 'user', content: '旧问题' },
      { role: 'assistant', content: '旧回复' },
      currentMessage,
    ];
    const context = assemble({ conversationId: 'session-1', messageId: 'user-2', messages }, 'pi');
    expect(context.status).toBe('ready');
    if (context.status !== 'ready') throw new Error('Expected a ready turn');
    expect(context.currentMessage).toEqual(currentMessage);
    expect(context.messages).toEqual([...context.systemBlocks, currentMessage]);
    expect(systemPromptText(context.systemBlocks)).toContain('Name: 晨星');
    expect(systemPromptText(context.systemBlocks)).not.toContain('历史摘要哨兵');
    expect(systemPromptText(context.systemBlocks)).not.toContain('晚星');
    expect(assemble({ conversationId: 'session-1', messageId: 'user-2',
      messages: [{ role: 'user', content: '长'.repeat(24000) }],
    }, 'pi')).toEqual({ status: 'over-limit' });
  });

  it('removes tool and suite dispatch from non-persona requests', async () => {
    const runTextStream = vi.fn<AiTextStreamRunner>(() => textDeltas('ok'));
    const respond = await createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'local-model' }),
      credentialStore: createMemoryAiCredentialStore({ 'openai-compatible': 'key' }),
      suiteId: 'pet-a', suppressPersona: true, runTextStream,
      imageAnalysisRoute: { providerId: 'openai', modelId: 'vision' },
    });
    await collectEvents(respond({ messages: [{ role: 'user', content: 'internal' }] }));
    expect(runTextStream).toHaveBeenCalledTimes(1);
    const request = runTextStream.mock.calls[0][0];
    expect(request).toMatchObject({ disablePetActionTools: true, messages: [{ role: 'user', content: 'internal' }] });
    expect(request).not.toHaveProperty('suiteId');
    expect(request).not.toHaveProperty('imageAnalysisRoute');
  });

  it('retains maximum memory as a separate required block and refuses an oversized current request', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const service: AiGatewayService = { streamTextChat(input) { requests.push(input); return collectableStream([]); }, testConnection() { throw Error('unused'); } };
    const content = '🍵'.repeat(4000);
    const responder = createPetChatAiResponder({ service, providerId: 'openai', modelId: 'test', suiteId: 'a', aiPersona: { schemaVersion: 1, identity: { name: '测试' }, soul: { personality: '' }, speechStyle: { tone: '' }, memorySummary: '旧摘要不注入' }, memorySnapshot: { suiteId: 'a', content, revision: 1, lastChangeId: 'c1', used: 4000, limit: 4000, canUndo: false, initialized: true } });
    await collectEvents(responder({ messages: [{ role: 'user', content: '你好' }] }));
    expect(requests[0].messages.find((message) => message.content?.includes('BEGIN PRIVATE MEMORY'))?.content).toContain(content);
    expect(systemPromptText(requests[0].messages)).not.toContain('旧摘要不注入');
    const events = await collectEvents(responder({ messages: [{ role: 'user', content: '长'.repeat(20000) }] }));
    expect(events[0]).toMatchObject({ type: 'chat-failed', error: 'context-over-limit' });
    expect(requests).toHaveLength(1);
  });

  it('counts persona and skill context in the total request budget while retaining the latest user turn', async () => {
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
        identity: { name: '小火花' },
        soul: { personality: "温柔" },
        speechStyle: { tone: '轻快' },
      },
      createId: (() => {
        const ids = ['conversation-1', 'reply-1', 'turn-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    const history: AiChatStreamMessage[] = Array.from({ length: 45 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
      content: `历史消息 ${index} ${'背景'.repeat(700)}`,
    }));
    history.push({ role: 'user', content: '当前问题必须保留' });
    await collectEvents(responder({ messages: history }));

    const messages = requests[0]?.messages ?? [];
    const totalChars = messages.reduce((sum, message) => sum + getAiMessageSize(message), 0);
    expect(totalChars).toBeLessThanOrEqual(MAX_AI_CONTEXT_CHARS);
    expect(messages.length).toBeLessThanOrEqual(MAX_AI_CONTEXT_MESSAGES);
    expect(messages[messages.length - 1]).toEqual({ role: 'user', content: '当前问题必须保留' });
    expect(messages.some((message) => typeof message.content === 'string' && message.content.startsWith('[Temporary conversation summary]'))).toBe(true);
  });

  it('uses the captured conversation account even when another account is the global default', async () => {    const settings = createMemoryAiSettingsStore();
    const first = settings.saveConfiguration({ providerId: 'openai-compatible', serviceName: 'First', modelId: 'shared', baseURL: 'https://first.example/v1' });
    const selected = settings.saveConfiguration({ providerId: 'openai-compatible', servicePresetId: 'custom-openai-compatible', serviceName: 'Selected', modelId: 'shared', baseURL: 'https://selected.example/v1' });
    settings.setDefaultChatModel({ configurationId: first.id, modelId: 'shared' });
    const requests: Parameters<AiTextStreamRunner>[0][] = [];
    const responder = await createDefaultPetChatAiResponder({
      aiSettings: selected,
      aiSettingsStore: settings,
      credentialStore: createMemoryAiCredentialStore({ [first.credentialRef]: 'first-key', [selected.credentialRef]: 'selected-key' }),
      runTextStream(request) { requests.push(request); return textDeltas('收到'); },
    });
    await collectEvents(responder({ messages: [{ role: 'user', content: '你好' }] }));
    expect(requests).toEqual([expect.objectContaining({ baseURL: selected.baseURL, modelId: 'shared', servicePresetId: 'custom-openai-compatible' })]);
    expect(requests[0].apiKey).toBeUndefined();
  });

  it('keeps persona, branch history, image parts and trace through the gateway adapter', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const appendTrace = vi.fn();
    const history: AiChatStreamMessage[] = [
      { role: 'user', content: '记住这段上下文' },
      { role: 'assistant', content: '记住了' },
      { role: 'user', content: '看图片', parts: [
        { type: 'text', text: '看图片' },
        { type: 'image', attachmentId: 'image-1', mediaType: 'image/png', name: 'pet.png', sizeBytes: 4, dataUrl: 'data:image/png;base64,dGVzdA==' },
      ] },
    ];
    const responder = await createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'gpt-4o-mini', apiFormat: 'openai-responses' }),
      credentialStore: createMemoryAiCredentialStore({ 'openai-compatible': 'test-key' }),
      suiteId: 'suite-1',
      model: { id: 'gpt-4o-mini', enabled: true, source: 'manual', supportsVision: true },
      aiPersona: { schemaVersion: 1, identity: { name: '小火花' }, soul: { personality: "温柔" }, speechStyle: { tone: '轻快' } },
      runTextStream(request) { runnerRequests.push(request); return textDeltas('看到了'); },
    });
    const events = await collectEvents(responder({
      conversationId: 'session-1', messageId: 'user-3', traceId: 'trace-1', appendTrace, messages: history,
    }));

    expect(events.map((event) => event.type)).toEqual(['chat-started', 'chat-text-delta', 'chat-completed']);
    expect(runnerRequests).toHaveLength(1);
    expect(systemPromptText(runnerRequests[0].messages)).toContain('Name: 小火花');
    expect(runnerRequests[0].messages.slice(2)).toEqual(history);
    expect(runnerRequests[0].trace).toMatchObject({ traceId: 'trace-1', conversationId: 'session-1', messageId: 'user-3', appendTrace });
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({ step: 'runner-dispatch', result: 'ok' }));
  });

  it('resolves the image-understanding purpose into a frozen analysis route snapshot (ZP-2026-0159 C)', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const settings = createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'text-model', apiFormat: 'openai-chat-completions' });
    const chatConfiguration = settings.getConfigurations()[0];
    const vision = settings.saveConfiguration({
      providerId: 'openai',
      serviceName: 'Vision',
      modelId: 'gpt-vision',
      models: [
        { id: 'gpt-vision', enabled: true, source: 'manual' as const, supportsVision: true },
      ],
    });
    settings.setImageUnderstandingModel({ configurationId: vision.id, modelId: 'gpt-vision' });
    const responder = await createDefaultPetChatAiResponder({
      aiSettingsStore: settings,
      credentialStore: createMemoryAiCredentialStore({ [chatConfiguration.credentialRef]: 'chat-key', [vision.credentialRef]: 'vision-key' }),
      runTextStream(request) { runnerRequests.push(request); return textDeltas('分析完成'); },
    });
    await collectEvents(responder({ messages: [{ role: 'user', content: '这张图里是什么' }] }));
    expect(runnerRequests).toHaveLength(1);
    expect(runnerRequests[0].imageAnalysisRoute).toEqual({
      providerId: 'openai',
      modelId: 'gpt-vision',
      credentialRef: vision.credentialRef,
      credentialPolicy: 'required',
    });
  });

  it('leaves the analysis route unconfigured when no image-understanding purpose is saved', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const responder = await createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'gpt-4o-mini' }),
      credentialStore: createMemoryAiCredentialStore({ 'openai-compatible': 'test-key' }),
      runTextStream(request) { runnerRequests.push(request); return textDeltas('好的'); },
    });
    await collectEvents(responder({ messages: [{ role: 'user', content: '你好' }] }));
    expect(runnerRequests).toHaveLength(1);
    expect(runnerRequests[0].imageAnalysisRoute).toBeUndefined();
  });

  it('preserves native failure diagnostics through the default responder', async () => {
    const diagnostic = { providerId: 'openai', modelId: 'gpt-4o-mini', errorKind: 'rate-limited' as const, failureStage: 'chat-request' as const, statusCode: 429 };
    const responder = await createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' }),
      credentialStore: createMemoryAiCredentialStore({ openai: 'test-key' }),
      runTextStream() { throw new AiTextStreamError('rate-limited', 'native-runner', diagnostic); },
    });
    const events = await collectEvents(responder({ conversationId: 'session-1', messageId: 'user-1', messages: [{ role: 'user', content: 'hello' }] }));
    expect(events.map((event) => event.type)).toEqual(['chat-started', 'chat-failed']);
    expect(events[1]).toMatchObject({ conversationId: 'session-1', messageId: 'user-1', error: 'rate-limited', diagnosticSummary: diagnostic });
  });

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
            turnId: 'turn-ui-test',
            delta: '你好呀',
          },
          { type: 'chat-completed', conversationId: input.conversationId, messageId: input.messageId, turnId: 'turn-ui-test' },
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
      turnId: 'turn-ui-test',
      messages: [
        { role: 'user', content: '早上好' },
      ],
    }))).resolves.toEqual([
      {
        type: 'chat-text-delta',
        conversationId: 'conversation-1',
        messageId: 'reply-1',
        turnId: 'turn-ui-test',
        delta: '你好呀',
      },
      { type: 'chat-completed', conversationId: 'conversation-1', messageId: 'reply-1', turnId: 'turn-ui-test' },
    ]);
    expect(requests[0]).toMatchObject({
      conversationId: 'conversation-1',
      messageId: 'reply-1',
      suiteId: 'current-suite',
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
    });
    expect(requests[0]?.messages[0]).toMatchObject({ role: 'system' });
    expect(systemPromptText(requests[0].messages)).toContain('You are the current desktop pet in z-pet');
    expect(systemPromptText(requests[0].messages)).toContain('When the user asks you to play or show a pet action');
    expect(systemPromptText(requests[0].messages)).toContain('Do not say you cannot control the desktop pet');
    expect(requests[0]?.messages[2]).toEqual({ role: 'user', content: '早上好' });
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
        identity: { name: '小火花', shortDescription: '猫' },
        soul: { personality: "温柔\n黏人" },
        speechStyle: { tone: '元气但不吵' },
      },
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: '早上好' }] }));

    expect(requests[0]?.messages).toHaveLength(3);
    const personaPrompt = requests[0]?.messages[1]?.content ?? '';
    expect(requests[0]?.messages[0]?.content).toBe(createAgentExecutionPrompt());
    expect(requests[0]?.messages[0]).toMatchObject({ role: 'system' });
    expect(requests[0]?.messages[1]).toMatchObject({ role: 'system' });
    expect(personaPrompt).toContain('Name: 小火花');
    expect(personaPrompt).toContain('Personality:\n温柔\n黏人');
    expect(personaPrompt).not.toContain('Core traits:');
    expect(personaPrompt).toContain("respond to the user's current intent and emotional tone first");
    expect(personaPrompt.indexOf("respond to the user's current intent and emotional tone first"))
      .toBeLessThan(personaPrompt.indexOf('--- BEGIN DESCRIPTIVE PET PERSONA DATA ---'));
    expect(requests[0]?.messages[2]).toEqual({ role: 'user', content: '早上好' });
  });

  it('appends matched lore excerpts to the system prompt and traces knowledge recall', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const appendTrace = vi.fn();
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
      suiteId: 'suite-firefly',
      aiPersona: {
        schemaVersion: 1,
        identity: { name: '小火花' },
        soul: { personality: "温柔" },
        speechStyle: { tone: '轻快' },
      },
      knowledgeSkill: {
        schemaVersion: 1,
        kind: 'lore',
        text: '# 星穹列车\n\n流萤在星穹列车上担任见习队员。\n\n# 乌尔比安\n\n乌尔比安是灯塔的守望者。',
        source: '作者手记',
      },
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(responder({
      conversationId: 'session-1',
      messageId: 'message-1',
      traceId: 'trace-1',
      appendTrace,
      messages: [
        { role: 'user', content: '流萤你以前在星穹列车上做什么？' },
      ],
    }));

    const lorePrompt = systemPromptText(requests[0].messages);
    expect(requests[0]?.messages[0]).toMatchObject({ role: 'system' });
    expect(lorePrompt).toContain('Name: 小火花');
    expect(lorePrompt).toContain('--- BEGIN SUITE CHARACTER KNOWLEDGE (read-only lore excerpts) ---');
    expect(lorePrompt).toContain('[excerpt 1 — 星穹列车]');
    expect(lorePrompt).toContain('见习队员');
    expect(lorePrompt).not.toContain('乌尔比安');
    expect(requests[0]?.messages[requests[0].messages.length - 1]).toEqual({ role: 'user', content: '流萤你以前在星穹列车上做什么？' });
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'knowledge-recall',
      result: 'ok',
      traceId: 'trace-1',
      payloadSummary: expect.objectContaining({ totalChunks: 2, injectedChars: expect.any(Number) }),
    }));
  });

  it('skips lore injection when nothing matches and never consults it for suppressed persona requests', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const appendTrace = vi.fn();
    const service: AiGatewayService = {
      streamTextChat(input) {
        requests.push(input);
        return collectableStream([]);
      },
      testConnection() {
        throw new Error('testConnection should not be used by chat responder tests');
      },
    };
    const knowledgeSkill = {
      schemaVersion: 1,
      kind: 'lore',
      text: '# 星穹列车\n\n流萤在星穹列车上担任见习队员。',
    } as const;
    const createResponder = (suppressPersona?: boolean) => createPetChatAiResponder({
      service,
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'suite-firefly',
      knowledgeSkill,
      ...(suppressPersona ? { suppressPersona } : {}),
      createId: (() => {
        const ids = ['conversation-1', 'reply-1'];
        let index = 0;
        return () => ids[index++] ?? 'extra-id';
      })(),
    });

    await collectEvents(createResponder()({
      messages: [{ role: 'user', content: '今天天气怎么样' }],
    }));
    expect(systemPromptText(requests[0].messages)).not.toContain('SUITE CHARACTER KNOWLEDGE');

    await collectEvents(createResponder(true)({
      messages: [{ role: 'user', content: '流萤在星穹列车上做什么？' }],
    }));
    expect(requests[1]?.messages[0]?.role).toBe('user');
    expect(appendTrace).not.toHaveBeenCalled();
  });

  it('keeps a responder on its captured lore snapshot across suite switches', async () => {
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
      suiteId: 'suite-a',
      knowledgeSkill: {
        schemaVersion: 1,
        kind: 'lore',
        text: '# 套组A专属\n\n只有套组A的档案提到荧光海。',
      },
      createId: () => 'fixed-id',
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: '荧光海是什么？' }] }));

    expect(systemPromptText(requests[0].messages)).toContain('套组A专属');
  });

  it('prepends only the app capability prompt for an empty suite persona', async () => {    const requests: AiGatewayServiceTextChatInput[] = [];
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
        soul: { personality: "" },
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
    expect(systemPromptText(requests[0].messages)).toContain('When the user asks you to play or show a pet action');
    expect(systemPromptText(requests[0].messages)).toContain("respond to the user's current intent and emotional tone first");
    expect(systemPromptText(requests[0].messages)).not.toContain('--- BEGIN DESCRIPTIVE PET PERSONA DATA ---');
    expect(requests[0]?.messages[2]).toEqual({ role: 'user', content: '早上好' });
  });

  it('does not inject pet conversation rules into suppressPersona requests', async () => {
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
      suiteId: 'internal-request',
      aiPersona: {
        schemaVersion: 1,
        identity: { name: 'Example pet' },
        soul: { personality: "Example trait" },
        speechStyle: { tone: 'Example tone' },
      },
      suppressPersona: true,
      createId: () => 'fixed-id',
    });

    await collectEvents(responder({ messages: [{ role: 'user', content: 'Summarize this title.' }] }));

    expect(requests[0]?.messages).toEqual([{ role: 'user', content: 'Summarize this title.' }]);
    expect(requests[0]?.messages.some((message) => message.content?.includes('current intent and emotional tone'))).toBe(false);
    expect(requests[0]?.messages.some((message) => message.content?.includes('Example trait'))).toBe(false);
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
        baseURL: 'http://localhost:11434/v1',
        messages: [
          expect.objectContaining({ role: 'system' }),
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
        soul: { personality: "温柔" },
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
              soul: { personality: "温柔" },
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
      petPreferencesSnapshot: loadPetPreferences(storage),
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
    expect(systemPromptText(runnerRequests[0].messages)).toContain('Name: 小火花');
    expect(runnerRequests[0]?.messages[2]).toEqual({ role: 'user', content: 'hello' });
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
      petPreferencesSnapshot: loadPetPreferences(storage),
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

    expect(systemPromptText(runnerRequests[0].messages)).toContain('You are the current desktop pet');
    expect(systemPromptText(runnerRequests[0].messages)).not.toContain('Name: Q版流萤');
    expect(systemPromptText(runnerRequests[0].messages)).not.toContain('猫娘小Z');
  });

  it('loads the active suite knowledge skill for the default responder from preference storage', async () => {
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
            knowledgeSkill: {
              schemaVersion: 1,
              kind: 'lore',
              text: '# 星穹列车\n\n流萤在星穹列车上担任见习队员。',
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
      petPreferencesSnapshot: loadPetPreferences(storage),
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

    await collectEvents(responder({ messages: [{ role: 'user', content: '流萤在星穹列车上做什么？' }] }));

    const suitePrompt = systemPromptText(runnerRequests[0].messages);
    expect(suitePrompt).toContain('--- BEGIN SUITE CHARACTER KNOWLEDGE (read-only lore excerpts) ---');
    expect(suitePrompt).toContain('见习队员');
  });

  it('rejects absent configuration even when a provider credential exists', async () => {
    const runTextStream = vi.fn();
    await expect(createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore(),
      credentialStore: createMemoryAiCredentialStore({ openai: 'stored-key' }),
      runTextStream,
    })).rejects.toThrow('not configured');
    expect(runTextStream).not.toHaveBeenCalled();
  });

  it('injects visible skill metadata and loads explicit $name bodies with traces', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const appendTrace = vi.fn();
    const responder = await createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'local-model' }),
      credentialStore: createMemoryAiCredentialStore({ 'openai-compatible': 'key' }),
      suiteId: 'suite-1',
      skillsSnapshot: {
        format: 'z-pet-skills-chat-snapshot',
        version: 1,
        skills: [
          {
            skillId: 'import/example-image-gen',
            name: 'example-image-gen',
            description: 'Generate images locally.',
            fingerprint: 'a'.repeat(64),
            body: 'Image generation workflow body.',
            bodyTruncated: false,
          },
          {
            skillId: 'global:agents/notes',
            name: 'notes',
            description: 'Note helpers.',
            fingerprint: 'b'.repeat(64),
            body: 'Notes body.',
            bodyTruncated: false,
          },
        ],
      },
      runTextStream(request) { runnerRequests.push(request); return textDeltas('ok'); },
    });

    await collectEvents(responder({
      conversationId: 'session-1', messageId: 'user-1', traceId: 'trace-1', appendTrace,
      messages: [{ role: 'user', content: '用 $example-image-gen 帮我出图' }],
    }));

    const systemPrompt = systemPromptText(runnerRequests[0].messages);
    // Metadata lists all visible skills.
    expect(systemPrompt).toContain('BEGIN Z-PET SKILL INDEX');
    expect(systemPrompt).toContain('- global:agents/notes: Note helpers.');
    expect(systemPrompt).toContain('- import/example-image-gen: Generate images locally.');
    // Explicit invocation loads the body inside declared boundaries.
    expect(systemPrompt).toContain('BEGIN Z-PET SKILL GUIDE');
    expect(systemPrompt).toContain('Image generation workflow body.');
    expect(systemPrompt).not.toContain('Notes body.');
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'skill-metadata',
      result: 'ok',
      payloadSummary: expect.objectContaining({ skillCount: 2 }),
    }));
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'skill-load',
      result: 'ok',
      payloadSummary: expect.objectContaining({
        skillId: 'import/example-image-gen',
        fingerprint: 'a'.repeat(64),
        sourceKind: 'import',
        loaded: true,
        truncated: false,
      }),
    }));
  });

  it.each([
    { modelWindow: 128_000, maxOutput: 8_000 },
    { modelWindow: 12_000, maxOutput: 2_000 },
    { modelWindow: 9_000, maxOutput: 2_000 },
  ])('budgets the index and complete question with long history on a $modelWindow token route', async ({
    modelWindow, maxOutput,
  }) => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const appendTrace = vi.fn();
    const model = {
      id: 'local-model', enabled: true, source: 'manual' as const,
      contextWindowTokens: modelWindow, maxOutputTokens: maxOutput,
    };
    const skills = Array.from({ length: 64 }, (_unused, index) => {
      const name = `workflow-${index.toString().padStart(2, '0')}-${'x'.repeat(48)}`;
      return {
        skillId: `global:agents/${name}`, name, fingerprint: 'a'.repeat(64),
        description: index === 0 ? `${'guide '.repeat(28)}TAIL_RECOGNITION` : 'Ordinary synthetic workflow.',
      };
    });
    const responder = await createDefaultPetChatAiResponder({
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: model.id }),
      credentialStore: createMemoryAiCredentialStore({ 'openai-compatible': 'key' }),
      model,
      skillsSnapshot: { format: 'z-pet-skills-chat-snapshot', version: 1, snapshotId: 'snapshot-13', skills },
      runTextStream(request) { runnerRequests.push(request); return textDeltas('ok'); },
    });
    const history: AiChatStreamMessage[] = Array.from({ length: 36 }, (_unused, index) => ({
      role: index % 2 ? 'assistant' : 'user',
      content: `History ${index} ${'history'.repeat(150)}`,
    }));
    const question = { role: 'user' as const, content: '请完整保留这条问题。' };
    await collectEvents(responder({ messages: [...history, question], appendTrace }));

    const [{ messages, skillsSnapshotId }] = runnerRequests;
    expect(skillsSnapshotId).toBe('snapshot-13');
    expect(messages[messages.length - 1]).toEqual(question);
    expect(messages.length).toBeLessThanOrEqual(MAX_AI_CONTEXT_MESSAGES);
    const chars = messages.reduce((sum, message) => sum + getAiMessageSize(message), 0);
    expect(chars).toBeLessThanOrEqual(resolvePetChatContextChars(model));
    expect(chars + maxOutput).toBeLessThan(modelWindow);
    const prompt = systemPromptText(messages);
    expect(prompt).toContain('END Z-PET SKILL INDEX');
    const injectedCount = (prompt.match(/^- global:agents\/workflow-/gmu) ?? []).length;
    expect(injectedCount).toBeGreaterThan(0);
    if (modelWindow >= 128_000) {
      expect(injectedCount).toBe(64);
      expect(chars).toBeGreaterThan(MAX_AI_CONTEXT_CHARS);
      expect(prompt).toContain('TAIL_RECOGNITION');
    } else {
      expect(injectedCount).toBeLessThan(64);
      expect(prompt).toContain(`[${64 - injectedCount} entries omitted from this index]`);
    }
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'skill-metadata',
      payloadSummary: expect.objectContaining({ injectedCount, truncatedCount: 64 - injectedCount }),
    }));
  });

  it('never consults skills for suppressPersona requests or without a snapshot', async () => {
    const runnerRequests: Parameters<AiTextStreamRunner>[0][] = [];
    const appendTrace = vi.fn();
    const options = {
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'local-model' }),
      credentialStore: createMemoryAiCredentialStore({ 'openai-compatible': 'key' }),
      runTextStream(request: Parameters<AiTextStreamRunner>[0]) { runnerRequests.push(request); return textDeltas('ok'); },
    } as const;
    const snapshot = {
      format: 'z-pet-skills-chat-snapshot' as const,
      version: 1 as const,
      skills: [{
        skillId: 'global:agents/notes', name: 'notes', description: 'Note helpers.',
        fingerprint: 'b'.repeat(64), body: 'Notes body.', bodyTruncated: false,
      }],
    };
    const suppressed = await createDefaultPetChatAiResponder({
      ...options,
      skillsSnapshot: snapshot,
      suppressPersona: true,
    });
    await collectEvents(suppressed({
      conversationId: 's', messageId: 'm', traceId: 't', appendTrace,
      messages: [{ role: 'user', content: '用 $notes 记录' }],
    }));
    expect(runnerRequests[0].messages[0].role).toBe('user');
    expect(appendTrace).not.toHaveBeenCalledWith(expect.objectContaining({ step: 'skill-load' }));

    runnerRequests.length = 0;
    const withoutSnapshot = await createDefaultPetChatAiResponder(options);
    await collectEvents(withoutSnapshot({
      conversationId: 's', messageId: 'm', traceId: 't', appendTrace,
      messages: [{ role: 'user', content: '用 $notes 记录' }],
    }));
    expect(runnerRequests[0].messages[0].content).not.toContain('Z-PET SKILL INDEX');
  });

  it('keeps maximum Unicode memory, persona, lore, index and an explicit guide whole with a long request', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const appendTrace = vi.fn();
    const service: AiGatewayService = {
      streamTextChat(input) {
        requests.push(input);
        return collectableStream([]);
      },
      testConnection() {
        throw new Error('testConnection should not be used by chat responder tests');
      },
    };
    const persona = {
      schemaVersion: 1 as const,
      identity: { name: '小火花', shortDescription: '短说明' },
      soul: { personality: "温柔", relationshipToUser: '朋友' },
      speechStyle: { tone: '轻快', exampleLines: ['你好。'] },
      memorySummary: '退休旧摘要不应进入任何块',
    };
    const memorySnapshot = { suiteId: 'suite-1', content: '🍵'.repeat(4_000), revision: 7,
      lastChangeId: 'memory-r7', used: 4_000, limit: 4_000, canUndo: true, initialized: true };
    // Large routing metadata and a guide that fits its own limit: every block
    // must still reach the model with closed boundaries.
    const skills = Array.from({ length: 12 }, (_unused, index) => ({
      skillId: `global:agents/workflow-${index}`,
      name: `workflow-${index}`,
      description: `Workflow ${index} `.padEnd(PET_SKILL_LIMITS.metadataDescriptionMaxChars, 'w'),
      fingerprint: 'a'.repeat(64),
      body: index === 7 ? 'B'.repeat(1_200) : 'Short body.',
      bodyTruncated: false,
    }));
    const responder = createPetChatAiResponder({
      service,
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'suite-1',
      aiPersona: persona,
      memorySnapshot,
      knowledgeSkill: { schemaVersion: 1, kind: 'lore', text: '# 星穹列车\n\n流萤在星穹列车上担任见习队员。' },
      skillsSnapshot: { format: 'z-pet-skills-chat-snapshot', version: 1, skills },
      createId: () => 'fixed-id',
    });
    const history: AiChatStreamMessage[] = Array.from({ length: 24 }, (_unused, index) => ({
      role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
      content: `历史 ${index} ${'背景'.repeat(12)}`,
    }));
    history.push({ role: 'user', content: `$workflow-7 流萤在星穹列车上做什么？${'保留当前请求'.repeat(500)}` });

    await collectEvents(responder({
      conversationId: 'c', messageId: 'm', traceId: 't', appendTrace, messages: history,
    }));

    const messages = requests[0].messages;
    expect(messages.reduce((sum, message) => sum + getAiMessageSize(message), 0)).toBeLessThanOrEqual(MAX_AI_CONTEXT_CHARS);
    expect(messages.length).toBeLessThanOrEqual(MAX_AI_CONTEXT_MESSAGES);
    const prompt = systemPromptText(messages);
    expect(messages.find((message) => message.content?.includes('BEGIN PRIVATE MEMORY'))?.content)
      .toContain(`--- BEGIN PRIVATE MEMORY (revision ${memorySnapshot.revision}) ---\n${memorySnapshot.content}\n--- END PRIVATE MEMORY ---`);
    expect(prompt).not.toContain('退休旧摘要不应进入任何块');
    expect(prompt).toContain('--- BEGIN DESCRIPTIVE PET PERSONA DATA ---');
    expect(prompt).toContain('--- END DESCRIPTIVE PET PERSONA DATA ---');
    expect(prompt).toContain('--- BEGIN SUITE CHARACTER KNOWLEDGE (read-only lore excerpts) ---');
    expect(prompt).toContain('--- END SUITE CHARACTER KNOWLEDGE ---');
    expect(prompt).toContain('BEGIN Z-PET SKILL INDEX');
    expect(prompt).toContain('END Z-PET SKILL INDEX');
    expect(prompt).toContain('BEGIN Z-PET SKILL GUIDE');
    expect(prompt).toContain('END Z-PET SKILL GUIDE');
    expect(prompt).toContain('小火花');
    expect(prompt).toContain('短说明');
    expect(prompt).toContain('流萤在星穹列车上担任见习队员。');
    expect(prompt).toContain('B'.repeat(1_200));
    expect(prompt).not.toContain('continue with skills_load(');
    for (const skill of skills) expect(prompt).toContain(skill.name);
    // The current request survives byte-for-byte.
    expect(messages[messages.length - 1]).toEqual(history[history.length - 1]);
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'skill-load',
      result: 'ok',
      payloadSummary: expect.objectContaining({ loaded: true, truncated: false }),
    }));
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'knowledge-recall',
      payloadSummary: expect.objectContaining({ injected: true }),
    }));
    const oversizedCurrent = `$workflow-7 流萤在星穹列车上做什么？${'长'.repeat(20_000)}`;
    // This current message fits by itself; required persona + full memory cannot
    // coexist with it. Optional lore/index and an explicit guide cannot hide that.
    expect(oversizedCurrent.length).toBeLessThan(MAX_AI_CONTEXT_CHARS);
    const rejected = await collectEvents(responder({
      messages: [{ role: 'user', content: oversizedCurrent }],
    }));
    expect(rejected[0]).toMatchObject({ type: 'chat-failed', error: 'context-over-limit' });
    expect(requests).toHaveLength(1);
  });

  it('keeps maximum memory and a long request while shortening an explicit guide and dropping optional blocks first', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const appendTrace = vi.fn();
    const service: AiGatewayService = {
      streamTextChat(input) {
        requests.push(input);
        return collectableStream([]);
      },
      testConnection() {
        throw new Error('testConnection should not be used by chat responder tests');
      },
    };
    const persona = {
      schemaVersion: 1 as const,
      identity: { name: '小火花' },
      soul: { personality: "温柔" },
      speechStyle: { tone: '轻快' },
    };
    const memorySnapshot = { suiteId: 'suite-1', content: '🍵'.repeat(4_000), revision: 8,
      lastChangeId: 'memory-r8', used: 4_000, limit: 4_000, canUndo: true, initialized: true };
    const skills = [
      {
        skillId: 'global:agents/workflow-7', name: 'workflow-7', description: 'Workflow seven.',
        fingerprint: 'a'.repeat(64), body: 'B'.repeat(PET_SKILL_LIMITS.bodyContextMaxChars + 2_000), bodyTruncated: false,
      },
      {
        skillId: 'global:agents/other', name: 'other', description: 'Other workflow.',
        fingerprint: 'b'.repeat(64), body: 'Other body.', bodyTruncated: false,
      },
    ];
    const responder = createPetChatAiResponder({
      service,
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'suite-1',
      aiPersona: persona,
      memorySnapshot,
      knowledgeSkill: { schemaVersion: 1, kind: 'lore', text: '# 星穹列车\n\n流萤在星穹列车上担任见习队员。' },
      skillsSnapshot: { format: 'z-pet-skills-chat-snapshot', version: 1, skills },
      createId: () => 'fixed-id',
    });
    const personaChars = createPetAiPersonaSystemPrompt(persona).length;
    // Leave the guide less than its own limit so the request budget binds first.
    const currentChars = MAX_AI_CONTEXT_CHARS - personaChars - createCompanionMemoryPrompt(memorySnapshot).length - 6_000;
    expect(currentChars).toBeGreaterThan(2_000);
    const query = '$workflow-7 流萤在星穹列车上做什么？';
    const current = `${query}${'x'.repeat(currentChars - query.length)}`;
    const history: AiChatStreamMessage[] = [
      { role: 'user', content: '早前的问题' },
      { role: 'assistant', content: '早前的回复' },
      { role: 'user', content: current },
    ];

    await collectEvents(responder({
      conversationId: 'c', messageId: 'm', traceId: 't', appendTrace, messages: history,
    }));

    const messages = requests[0].messages;
    expect(messages.reduce((sum, message) => sum + getAiMessageSize(message), 0)).toBeLessThanOrEqual(MAX_AI_CONTEXT_CHARS);
    const prompt = systemPromptText(messages);
    expect(messages.find((message) => message.content?.includes('BEGIN PRIVATE MEMORY'))?.content)
      .toContain(`--- BEGIN PRIVATE MEMORY (revision ${memorySnapshot.revision}) ---\n${memorySnapshot.content}\n--- END PRIVATE MEMORY ---`);
    // The explicit guide is present, closed and visibly shortened for the request.
    expect(prompt).toContain('END Z-PET SKILL GUIDE');
    expect(prompt).toContain('continue with skills_load(');
    expect(prompt).not.toContain('END Z-PET SKILL INDEX');
    expect(prompt).not.toContain('SUITE CHARACTER KNOWLEDGE');
    expect(messages[messages.length - 1]).toEqual(history[history.length - 1]);
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'skill-load',
      payloadSummary: expect.objectContaining({ loaded: true, truncated: true, budgetLimited: true }),
    }));
    // The dropped optional blocks are reported as skipped, never as injected.
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'skill-metadata',
      result: 'skipped',
      reason: 'context-budget',
      payloadSummary: expect.objectContaining({ injected: false }),
    }));
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'knowledge-recall',
      result: 'skipped',
      reason: 'context-budget',
    }));
  });

  it('refuses the turn with an explicit over-limit result instead of shortening the request', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const reportBudget = vi.fn();
    const appendTrace = vi.fn();
    const responder = createPetChatAiResponder({
      service: {
        streamTextChat(input) {
          requests.push(input);
          return collectableStream([]);
        },
        testConnection() {
          throw new Error('testConnection should not be used by chat responder tests');
        },
      },
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'suite-1',
      createId: () => 'fixed-id',
    });

    const events = await collectEvents(responder({
      conversationId: 'c', messageId: 'm', traceId: 't', appendTrace, onContextBudget: reportBudget,
      messages: [{ role: 'user', content: 'x'.repeat(MAX_AI_CONTEXT_CHARS + 1) }],
    }));

    expect(requests).toHaveLength(0);
    expect(events).toEqual([
      { type: 'chat-failed', conversationId: 'c', messageId: 'm', error: 'context-over-limit', recoverable: true },
    ]);
    expect(reportBudget).toHaveBeenCalledWith('over-limit');
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'request-assembly',
      result: 'rejected',
      reason: 'context-budget',
    }));
  });

  it('reports a missing guide as skipped when the persona leaves no room for it', async () => {
    const requests: AiGatewayServiceTextChatInput[] = [];
    const appendTrace = vi.fn();
    const responder = createPetChatAiResponder({
      service: {
        streamTextChat(input) {
          requests.push(input);
          return collectableStream([]);
        },
        testConnection() {
          throw new Error('testConnection should not be used by chat responder tests');
        },
      },
      providerId: 'openai',
      modelId: 'gpt-4o-mini',
      suiteId: 'suite-1',
      aiPersona: {
        schemaVersion: 1,
        identity: { name: '小火花' },
        soul: { personality: "温柔" },
        speechStyle: { tone: '轻快' },
      },
      skillsSnapshot: {
        format: 'z-pet-skills-chat-snapshot', version: 1,
        skills: [{
          skillId: 'global:agents/workflow-7', name: 'workflow-7', description: 'Workflow seven.',
          fingerprint: 'a'.repeat(64), body: 'Body.', bodyTruncated: false,
        }],
      },
      createId: () => 'fixed-id',
    });
    const personaChars = createPetAiPersonaSystemPrompt({
      schemaVersion: 1, identity: { name: '小火花' }, soul: { personality: "温柔" }, speechStyle: { tone: '轻快' },
    }).length;

    const events = await collectEvents(responder({
      conversationId: 'c', messageId: 'm', traceId: 't', appendTrace,
      messages: [{ role: 'user', content: `$workflow-7 ${'x'.repeat(MAX_AI_CONTEXT_CHARS - personaChars - 10)}` }],
    }));

    expect(requests).toHaveLength(0);
    expect(events[0]).toEqual({ type: 'chat-failed', conversationId: 'c', messageId: 'm', error: 'context-over-limit', recoverable: true });
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'skill-load',
      result: 'skipped',
      reason: 'context-budget',
      payloadSummary: expect.objectContaining({ loaded: false, budgetLimited: false }),
    }));
    expect(appendTrace).toHaveBeenCalledWith(expect.objectContaining({
      step: 'request-assembly',
      result: 'rejected',
      reason: 'skill-guide-budget',
    }));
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
