// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createMemoryConversationStore } from './conversation-memory-store';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder, type MountPetChatAppOptions } from './pet-chat-app';

const controllers: PetChatAppController[] = [];
afterEach(() => {
  controllers.splice(0).forEach((controller) => controller.dispose());
  document.body.replaceChildren();
});

async function setup(options: MountPetChatAppOptions = {}, withAttachment = false) {
  const root = document.createElement('div');
  document.body.append(root);
  const date = '2026-09-18T10:00:00.000Z';
  const conversationStore = createMemoryConversationStore({ activeSessionId: 'session', sessions: [{
    id: 'session', title: '测试对话', titleSource: 'user-renamed', createdAt: date, updatedAt: date,
    currentMessageId: 'reply', messages: [{
      id: 'question', sessionId: 'session', role: 'user', content: '旧问题', includeInAiHistory: true, createdAt: date,
      attachments: withAttachment ? [{ id: 'image', sessionId: 'session', messageId: 'question', kind: 'image',
        mediaType: 'image/png', displayName: 'image.png', sizeBytes: 1, storageRef: 'data:image/png;base64,YQ==', createdAt: date }] : undefined,
    }, { id: 'reply', sessionId: 'session', role: 'assistant', content: '旧回复', parentId: 'question', includeInAiHistory: true, createdAt: date }],
  }] });
  const respond = vi.fn<PetChatResponder>(async function*(input) {
    yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: '新回复' };
    yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
  });
  controllers.push(mountPetChatApp(root, { conversationStore, respond, ...options }));
  await vi.waitFor(() => expect(root.querySelector('[data-chat-edit-message]')).not.toBeNull());
  return { root, respond, conversationStore };
}

function type(root: HTMLElement, selector: string, text: string) {
  const input = root.querySelector<HTMLTextAreaElement>(selector)!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input;
}
function edit(root: HTMLElement) {
  root.querySelector<HTMLButtonElement>('[data-chat-edit-message]')!.click();
  return root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')!;
}

describe('inline message editing', () => {
  it('resends the original text when the user leaves the edit unchanged', async () => {
    const { root, respond, conversationStore } = await setup();
    edit(root);

    root.querySelector<HTMLButtonElement>('[data-chat-edit-save]')!.click();

    await vi.waitFor(() => expect(respond).toHaveBeenCalledOnce());
    const session = (await conversationStore.getSession({ sessionId: 'session' }))!;
    expect(session.messages.map((message) => message.content)).toEqual(['旧问题', '新回复']);
    expect(session.messages[0]!.id).not.toBe('question');
    expect(respond.mock.calls[0]![0].messages).toEqual([{ role: 'user', content: '旧问题' }]);
  });

  it('keeps the composer draft and scroll, restores focus on cancel, and discards only the edit draft', async () => {
    const { root, respond, conversationStore } = await setup();
    type(root, '[data-chat-input]', '未发送的草稿');
    root.querySelector<HTMLElement>('[data-chat-messages]')!.scrollTop = 35;
    const input = edit(root);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(input.value.length);
    expect(root.querySelector<HTMLElement>('[data-chat-messages]')!.scrollTop).toBe(35);
    type(root, '[data-chat-edit-input]', '临时修改');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')!.disabled).toBe(true);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('[data-chat-edit-input]')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('[data-chat-edit-message]'));
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!.value).toBe('未发送的草稿');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')!.disabled).toBe(false);
    expect((await conversationStore.getSession({ sessionId: 'session' }))!.messages).toHaveLength(2);
    expect(respond).not.toHaveBeenCalled();
    expect(edit(root).value).toBe('旧问题');
  });

  it('rejects empty edits and IME confirmation, lets Enter add lines, and saves once with Ctrl+Enter', async () => {
    const { root, respond } = await setup();
    edit(root);
    const input = type(root, '[data-chat-edit-input]', '   ');
    expect(root.querySelector<HTMLButtonElement>('[data-chat-edit-save]')!.disabled).toBe(true);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(respond).not.toHaveBeenCalled();
    type(root, '[data-chat-edit-input]', '新问题\n第二行');
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('[data-chat-edit-input]')).toBe(input);
    input.dispatchEvent(new CompositionEvent('compositionend'));
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    input.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(respond).not.toHaveBeenCalled();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
    expect(root.querySelector('[data-chat-edit-input]')).toBeNull();
    expect(root.querySelector('[data-chat-messages]')!.textContent).toContain('新问题');
  });

  it('retains the image with new record IDs when an edit replaces the original question and reply', async () => {
    const aiSettingsStore = createMemoryAiSettingsStore({ activeConfigurationId: 'vision', configurations: [{ id: 'vision', providerId: 'openai-compatible', baseURL: 'http://localhost:11434/v1', apiFormat: 'openai-responses', modelId: 'gpt-4o', models: [{ id: 'gpt-4o', label: 'GPT-4o', enabled: true, supportsVision: true }] }] });
    const { root, respond, conversationStore } = await setup({ aiSettingsStore }, true);
    const beforeEditing = (await conversationStore.getSession({ sessionId: 'session' }))!;
    const originalQuestion = beforeEditing.messages[0]!;
    const original = originalQuestion.attachments![0]!;
    edit(root);
    type(root, '[data-chat-edit-input]', '新图片问题');
    root.querySelector<HTMLButtonElement>('[data-chat-edit-save]')!.click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledOnce());
    const session = (await conversationStore.getSession({ sessionId: 'session' }))!;
    const edited = session.messages.find((message) => message.content === '新图片问题')!;
    expect(edited.attachments![0]).toMatchObject({ messageId: edited.id, storageRef: original.storageRef });
    expect(edited.id).not.toBe(originalQuestion.id);
    expect(edited.attachments![0]!.id).not.toBe(original.id);
    expect(original.id).toBe('image');
    expect(session.messages.some((message) => message.id === originalQuestion.id || message.id === 'reply')).toBe(false);
    expect(root.querySelector('[data-chat-branch-switcher]')).toBeNull();
  });

  it('preserves the old image response when the selected model cannot regenerate images', async () => {
    const aiSettingsStore = createMemoryAiSettingsStore({ activeConfigurationId: 'text', configurations: [{ id: 'text', providerId: 'openai-compatible', baseURL: 'http://localhost:11434/v1', apiFormat: 'openai-responses', modelId: 'text-model', models: [{ id: 'text-model', enabled: true, supportsVision: false }] }] });
    const { root, respond, conversationStore } = await setup({ aiSettingsStore }, true);
    root.querySelector<HTMLButtonElement>('[data-chat-regenerate-message]')!.click();
    await vi.waitFor(() => expect(root.textContent).toContain('当前模型还不能看图，原对话已保留'));
    expect((await conversationStore.getSession({ sessionId: 'session' }))!.messages.map(message => message.content)).toEqual(['旧问题', '旧回复']);
    expect(respond).not.toHaveBeenCalled();
  });

  it('keeps the inline draft when credentials fail preflight and allows retry', async () => {
    const readCredentialStatus = vi.fn(async () => 'available' as const);
    const aiSettingsStore = createMemoryAiSettingsStore({ providerId: 'openai', modelId: 'gpt-4o' });
    const { root, respond } = await setup({ aiSettingsStore, readCredentialStatus });
    await vi.waitFor(() => expect(root.querySelector('[data-chat-readiness]')).toBeNull());
    edit(root);
    type(root, '[data-chat-edit-input]', '等待重试的编辑');
    readCredentialStatus.mockRejectedValueOnce(new Error('unavailable'));
    root.querySelector<HTMLButtonElement>('[data-chat-edit-save]')!.click();
    await vi.waitFor(() => expect(root.querySelector('[data-chat-message-editor] [role="alert"]')).not.toBeNull());
    expect(root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')!.value).toBe('等待重试的编辑');
    expect(respond).not.toHaveBeenCalled();
    root.querySelector<HTMLButtonElement>('[data-chat-edit-save]')!.click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledOnce());
  });

  it('abandons the old edit when starting a new conversation', async () => {
    const { root, respond } = await setup();
    edit(root);
    type(root, '[data-chat-edit-input]', '不能带入新会话');
    root.querySelector<HTMLButtonElement>('[data-chat-new-session]')!.click();
    expect(root.querySelector('[data-chat-edit-input]')).toBeNull();
    type(root, '[data-chat-input]', '新会话的问题');
    root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
    await vi.waitFor(() => expect(respond).toHaveBeenCalledOnce());
    expect(respond.mock.calls[0]![0].messages).toEqual([{ role: 'user', content: '新会话的问题' }]);
  });
});
