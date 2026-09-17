// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
const { openStory } = vi.hoisted(() => ({ openStory: vi.fn(async () => {}) }));
vi.mock('../shell/pet-story-window', () => ({ openPetStoryWindow: openStory }));
import { mountPetChatApp, type PetChatAppController } from '../chat/pet-chat-app';

let app: PetChatAppController | undefined;
afterEach(() => { app?.dispose(); document.body.innerHTML = ''; vi.clearAllMocks(); });

describe('independent story entry', () => {
  it('allows opening stories during an active chat request without aborting it', async () => {
    const root = document.createElement('div'); document.body.append(root);
    let release!: () => void;
    let signal: AbortSignal | undefined;
    app = mountPetChatApp(root, {
      companionIdentity: { name: '猫娘小Z', suiteId: 'suite-a' },
      respond: async function* (request) {
        signal = request.signal;
        const ids = { conversationId: request.conversationId!, messageId: request.messageId! };
        yield { type: 'chat-started', ...ids, suiteId: 'suite-a', providerId: 'mock', modelId: 'mock' };
        await new Promise<void>((resolve) => { release = resolve; });
        yield { type: 'chat-text-delta', ...ids, delta: '日常聊天仍在正常回复。' };
        yield { type: 'chat-completed', ...ids };
      },
    });
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '你好'; input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const entry = root.querySelector<HTMLButtonElement>('[data-chat-open-story]')!;
    expect(entry.disabled).toBe(false); entry.click();
    expect(openStory).toHaveBeenCalledOnce();
    expect(signal?.aborted).toBe(false);
    release();
    await vi.waitFor(() => expect(root.textContent).toContain('日常聊天仍在正常回复。'));
  });

  it('opens the story window without replacing daily chat or saving a story there', () => {
    const root = document.createElement('div'); document.body.append(root);
    app = mountPetChatApp(root, {
      companionIdentity: { name: '猫娘小Z', suiteId: 'suite-a' },
    });
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '日常聊天草稿'; input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-open-story]')!.click();
    expect(openStory).toHaveBeenCalledOnce();
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!.value).toBe('日常聊天草稿');
    expect(root.querySelector('[data-chat-story]')).toBeNull();
    app.setCompanionIdentity({ name: '另一只桌宠', suiteId: 'suite-b' });
    expect(root.querySelector('[data-chat-story]')).toBeNull();
    expect(root.querySelector('[data-chat-open-story]')).toBeNull();
  });
});
