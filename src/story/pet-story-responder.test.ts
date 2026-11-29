import { describe, expect, it, vi } from 'vitest';
import type { AiTextStreamRequest, AiTextStreamRunner } from '../ai/ai-gateway';
import { createMemoryAiCredentialStore } from '../ai/ai-credential-store';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createPetStoryResponder } from './pet-story-responder';

describe('story request isolation', () => {
  it('preserves the native credential boundary without passing a key to the runner', async () => {
    const requests: AiTextStreamRequest[] = [];
    const memoryClient = { read: vi.fn(async () => { throw Error('story must not read private memory'); }), write: vi.fn(), undo: vi.fn() };
    const runner: AiTextStreamRunner = async function* (request) { requests.push(request); yield '准备好了。'; };
    runner.usesNativeCredentialBoundary = true;
    const respond = await createPetStoryResponder({
      suiteId: 'my-pet',
      memoryClient,
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai-compatible', modelId: 'gpt-4o-mini', apiFormat: 'openai-chat-completions', baseURL: 'https://native.example/v1' }),
      credentialStore: createMemoryAiCredentialStore(),
      runTextStream: runner,
    });
    const events = [];
    for await (const event of respond({ messages: [{ role: 'user', content: '你好' }] })) events.push(event);
    expect(events[events.length - 1]?.type).toBe('chat-completed');
    expect(memoryClient.read).not.toHaveBeenCalled();
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toHaveProperty('apiKey');
    expect(requests[0]).not.toHaveProperty('suiteId');
    expect(requests[0].disablePetActionTools).toBe(true);
  });

  it.each(['planner', 'world'] as const)('suppresses companion persona only for %s requests', async (purpose) => {
    const requests: AiTextStreamRequest[] = [];
    const respond = await createPetStoryResponder({
      purpose,
      suiteId: 'my-pet',
      aiPersona: { schemaVersion: 1, identity: { name: 'PRIVATE_PERSONA_SENTINEL' }, soul: { personality: "元气" }, speechStyle: { tone: '轻快' } },
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' }),
      credentialStore: createMemoryAiCredentialStore({ openai: 'test-key' }),
      async *runTextStream(request) { requests.push(request); yield '完成'; },
    });
    const messages = [{ role: 'system' as const, content: '独立的阶段指令' }, { role: 'user' as const, content: '看看周围' }];
    for await (const _event of respond({ messages })) { /* collect complete stream */ }
    expect(requests[0].messages).toEqual(messages);
    expect(JSON.stringify(requests[0].messages)).not.toContain('PRIVATE_PERSONA_SENTINEL');
    expect(requests[0]).not.toHaveProperty('suiteId');
  });

  it('keeps event identity but strips the native file-tool prerequisite and disables model action tools', async () => {
    const requests: AiTextStreamRequest[] = [];
    const respond = await createPetStoryResponder({
      suiteId: 'my-pet',
      aiPersona: { schemaVersion: 1, identity: { name: '小Z' }, soul: { personality: "元气" }, speechStyle: { tone: '轻快' } },
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' }),
      credentialStore: createMemoryAiCredentialStore({ openai: 'test-key' }),
      async *runTextStream(request) { requests.push(request); yield '我们一起看看这张故事提醒。'; },
    });
    const events = [];
    for await (const event of respond({ conversationId: 'story-1', messageId: 'turn-1', messages: [{ role: 'user', content: '打开故事中的提醒' }] })) events.push(event);
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toHaveProperty('suiteId');
    expect(requests[0].disablePetActionTools).toBe(true);
    expect(requests[0].messages[0].content).toContain('determine the requested outcome');
    expect(requests[0].messages[1].content).toContain('Name: 小Z');
    expect(events[0]).toMatchObject({ type: 'chat-started', suiteId: 'my-pet', conversationId: 'story-1' });
    expect(events[events.length - 1]).toMatchObject({ type: 'chat-completed' });
  });
});
