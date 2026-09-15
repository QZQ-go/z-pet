import { describe, expect, it } from 'vitest';
import type { AiTextStreamRequest } from '../ai/ai-gateway';
import { createMemoryAiCredentialStore } from '../ai/ai-credential-store';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createPetStoryResponder } from './pet-story-responder';

describe('story request isolation', () => {
  it('keeps event identity but strips the native file-tool prerequisite and disables model action tools', async () => {
    const requests: AiTextStreamRequest[] = [];
    const respond = await createPetStoryResponder({
      suiteId: 'my-pet',
      aiPersona: { schemaVersion: 1, identity: { name: '小Z' }, soul: { coreTraits: ['元气'] }, speechStyle: { tone: '轻快' } },
      aiSettingsStore: createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o-mini' }),
      credentialStore: createMemoryAiCredentialStore({ openai: 'test-key' }),
      async *runTextStream(request) { requests.push(request); yield '我们一起看看这张故事提醒。'; },
    });
    const events = [];
    for await (const event of respond({ conversationId: 'story-1', messageId: 'turn-1', messages: [{ role: 'user', content: '打开故事中的提醒' }] })) events.push(event);
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toHaveProperty('suiteId');
    expect(requests[0].disablePetActionTools).toBe(true);
    expect(requests[0].messages[0].content).toContain('Name: 小Z');
    expect(events[0]).toMatchObject({ type: 'chat-started', suiteId: 'my-pet', conversationId: 'story-1' });
    expect(events[events.length - 1]).toMatchObject({ type: 'chat-completed' });
  });
});
