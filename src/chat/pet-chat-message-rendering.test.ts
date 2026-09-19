// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderMessage, type PetChatRenderableMessage } from './pet-chat-message-rendering';

const identity = { name: '小Z', avatarSrc: '' };
const userMessage: PetChatRenderableMessage = {
  id: 'question-1',
  role: 'user',
  text: '原来的问题',
  includeInAiHistory: true,
};

function render(message: PetChatRenderableMessage, options?: Parameters<typeof renderMessage>[2]): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = renderMessage(message, identity, options);
  return container;
}

describe('linear conversation message actions', () => {
  it.each([
    [userMessage, 'data-chat-edit-message'],
    [{ ...userMessage, id: 'reply-1', role: 'pet' as const }, 'data-chat-regenerate-message'],
    [{ ...userMessage, id: 'error-1', role: 'pet' as const, errorKind: 'provider-unavailable' as const }, 'data-chat-retry-message'],
  ])('allows an explicit fork while protecting archived messages from mutation', (message, mutationAttribute) => {
    const container = render(message, { readOnly: true });

    expect(container.querySelector<HTMLButtonElement>(`[${mutationAttribute}]`)?.disabled).toBe(true);
    const fork = container.querySelector<HTMLButtonElement>('[data-chat-fork-message]')!;
    expect(fork.disabled).toBe(false);
    expect(fork.getAttribute('aria-label')).toBe('从这里创建分支');
    expect(fork.dataset.chatMessageId).toBe(message.id);
    expect(container.querySelector<HTMLButtonElement>('[data-chat-copy-message]')?.disabled).toBe(false);
    expect(container.querySelector('[data-chat-branch-switcher]')).toBeNull();
  });

  it('keeps copy available while conversation changes are busy', () => {
    const container = render(userMessage, { busy: true });

    expect(container.querySelector<HTMLButtonElement>('[data-chat-edit-message]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('[data-chat-fork-message]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('[data-chat-copy-message]')?.disabled).toBe(false);
  });

  it('does not offer a fork from an introductory message outside conversation history', () => {
    const container = render({ ...userMessage, role: 'pet', includeInAiHistory: false });

    expect(container.querySelector('[data-chat-fork-message]')).toBeNull();
  });

  it('explains tail replacement in the editor and offers preserving the original conversation first', () => {
    const container = render(userMessage, {
      editing: {
        messageId: userMessage.id,
        text: '改后的问题 <img src=x onerror=alert(1)>',
        submitting: false,
        followingCount: 3,
        hasWork: true,
      },
    });

    expect(container.querySelector('textarea')?.value).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.pet-chat-message-editor__effect')?.textContent).toContain('移除后续 3 条消息');
    expect(container.querySelector('.pet-chat-message-editor__effect')?.textContent).toContain('已执行的操作不会撤销');
    expect(container.querySelector<HTMLButtonElement>('[data-chat-edit-fork]')?.disabled).toBe(false);
    expect(container.querySelector('[data-chat-edit-save]')?.textContent).toBe('重新发送');
    expect(container.querySelector('[data-chat-message-editor]')?.getAttribute('aria-label')).toBe('编辑消息');
  });

  it('prevents duplicate edit or fork actions during persistence while keeping the draft visible', () => {
    const container = render(userMessage, {
      editing: { messageId: userMessage.id, text: '正在提交的草稿', submitting: true },
    });

    expect(container.querySelector('textarea')?.value).toBe('正在提交的草稿');
    expect(container.querySelector('textarea')?.disabled).toBe(true);
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('[data-chat-message-editor] button')).every((button) => button.disabled)).toBe(true);
  });

  it('cannot reveal an active editor for a read-only conversation', () => {
    const container = render(userMessage, {
      readOnly: true,
      editing: { messageId: userMessage.id, text: '意外保留的草稿', submitting: false },
    });

    expect(container.querySelector('[data-chat-message-editor]')).toBeNull();
    expect(container.textContent).toContain('原来的问题');
    expect(container.querySelector<HTMLButtonElement>('[data-chat-fork-message]')?.disabled).toBe(false);
  });
});
