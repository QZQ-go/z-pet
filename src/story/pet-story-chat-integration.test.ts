// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { mountPetChatApp, type PetChatAppController } from '../chat/pet-chat-app';

let app: PetChatAppController | undefined;
afterEach(() => { app?.dispose(); document.body.innerHTML = ''; });

describe('story in the companion chat workspace', () => {
  it('preserves the daily composer and mounts a separate story composer, then closes on suite change', () => {
    const root = document.createElement('div'); document.body.append(root);
    const data = new Map<string, string>();
    app = mountPetChatApp(root, {
      companionIdentity: { name: '猫娘小Z', suiteId: 'suite-a' },
      createStoryResponder: async () => async function* () {},
      storyStorage: { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } },
    });
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
    input.value = '日常聊天草稿'; input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-chat-open-story]')!.click();
    expect(root.querySelector('[data-chat-input]')).toBeNull();
    expect(root.querySelector('[data-assistant-resources]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-story-book="legacy"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-story-action="start"]')!.click();
    expect(root.querySelector('[data-story-field="draft"]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('[data-story-action="exit"]')!.click();
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!.value).toBe('日常聊天草稿');
    expect(root.querySelector('[data-chat-messages]')!.textContent).not.toContain('纸星');
    root.querySelector<HTMLButtonElement>('[data-chat-open-story]')!.click();
    app.setCompanionIdentity({ name: '另一只桌宠', suiteId: 'suite-b' });
    expect(root.querySelector('[data-chat-story]')).toBeNull();
    expect([...data.keys()]).toEqual(['z-pet.story.v1.suite-a']);
  });
});
