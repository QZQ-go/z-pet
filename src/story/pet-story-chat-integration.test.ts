// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
const { openStory } = vi.hoisted(() => ({ openStory: vi.fn(async () => {}) }));
vi.mock('../shell/pet-story-window', () => ({ openPetStoryWindow: openStory }));
// ZP-2026-0099：默认封存；本文件继续以启用态验证聊天 → 异闻簿的接线契约（重启时必须仍然成立）。
vi.mock('./pet-story-feature', () => ({ PET_STORY_FEATURE_ENABLED: true }));
import { createDefaultPetAppearanceConfig } from '../asset-store/pet-appearance';
import { loadPetPreferences } from '../state/pet-preferences';
import { mountPetChatApp, type PetChatAppController } from '../chat/pet-chat-app';

let app: PetChatAppController | undefined;
afterEach(() => { app?.dispose(); document.body.innerHTML = ''; vi.clearAllMocks(); });

function createStoryStageAppearance() {
  return createDefaultPetAppearanceConfig({
    idle: '/pet-idle.webp',
    working: '/pet-working.webp',
    'rest-phone': '/pet-rest-phone.webp',
    'rest-tiptoe': '/pet-rest-tiptoe.webp',
    'rest-popsicle': '/pet-rest-popsicle.webp',
    'rest-looking': '/pet-rest-looking.webp',
    'feedback-head-pat': '/pet-feedback-head-pat.webp',
    'feedback-shy': '/pet-feedback-shy.webp',
    'feedback-phone-call': '/pet-feedback-phone-call.webp',
  });
}

function openStoryFromCompanionMenu(root: HTMLElement): void {
  const stage = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
  if (!stage) {
    throw new Error('Expected companion stage to mount');
  }
  stage.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 720, clientY: 180 }));
  const action = root.querySelector<HTMLButtonElement>('[data-chat-companion-action="open-story"]');
  if (!action) {
    throw new Error('Expected open-story action in the docked companion menu');
  }
  action.click();
}

describe('independent story entry', () => {
  it('allows opening stories from the docked menu during an active chat request without aborting it', async () => {
    const root = document.createElement('div'); document.body.append(root);
    let release!: () => void;
    let signal: AbortSignal | undefined;
    app = mountPetChatApp(root, {
      companionIdentity: { name: '猫娘小Z', suiteId: 'suite-a' },
      companionStageSnapshot: {
        appearance: createStoryStageAppearance(),
        preferences: loadPetPreferences({ getItem: () => null }),
      },
      companionStageEmit: async () => undefined,
      respond: async function* (request) {
        signal = request.signal;
        const ids = { conversationId: request.conversationId!, messageId: request.messageId! };
        yield { type: 'chat-started', ...ids, suiteId: 'suite-a', providerId: 'mock', modelId: 'mock' };
        await new Promise<void>((resolve) => { release = resolve; });
        yield { type: 'chat-text-delta', ...ids, delta: '日常聊天仍在正常回复。' };
        yield { type: 'chat-completed', ...ids };
      },
    });
    await vi.waitFor(() => expect(root.querySelector('[data-chat-companion-stage]')?.getAttribute('data-companion-stage-status')).toBe('ready'));
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '你好'; input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    openStoryFromCompanionMenu(root);
    expect(openStory).toHaveBeenCalledOnce();
    expect(signal?.aborted).toBe(false);
    release();
    await vi.waitFor(() => expect(root.textContent).toContain('日常聊天仍在正常回复。'));
  });

  it('opens the story window from the docked menu without replacing daily chat or an in-chat entry', async () => {
    const root = document.createElement('div'); document.body.append(root);
    app = mountPetChatApp(root, {
      companionIdentity: { name: '猫娘小Z', suiteId: 'suite-a' },
      companionStageSnapshot: {
        appearance: createStoryStageAppearance(),
        preferences: loadPetPreferences({ getItem: () => null }),
      },
      companionStageEmit: async () => undefined,
    });
    await vi.waitFor(() => expect(root.querySelector('[data-chat-companion-stage]')?.getAttribute('data-companion-stage-status')).toBe('ready'));
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '日常聊天草稿'; input.dispatchEvent(new Event('input', { bubbles: true }));
    openStoryFromCompanionMenu(root);
    expect(openStory).toHaveBeenCalledOnce();
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!.value).toBe('日常聊天草稿');
    expect(root.querySelector('[data-chat-story]')).toBeNull();
    expect(root.querySelector('[data-chat-open-story]')).toBeNull();
    app.setCompanionIdentity({ name: '另一只桌宠', suiteId: 'suite-b' });
    expect(root.querySelector('[data-chat-story]')).toBeNull();
    expect(root.querySelector('[data-chat-open-story]')).toBeNull();
  });
});
