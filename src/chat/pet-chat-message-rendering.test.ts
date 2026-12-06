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
  const reply = { ...userMessage, id: 'reply-1', role: 'pet' as const };

  it('allows a completed reply to be forked while protecting read-only messages from mutation', () => {
    const message = { ...reply, metadata: { status: 'completed' as const } };
    const container = render(message, { readOnly: true });

    expect(container.querySelector<HTMLButtonElement>('[data-chat-regenerate-message]')?.disabled).toBe(true);
    const fork = container.querySelector<HTMLButtonElement>('[data-chat-fork-message]')!;
    expect(fork.disabled).toBe(false);
    expect(fork.getAttribute('aria-label')).toBe('从这里创建分支');
    expect(fork.dataset.chatMessageId).toBe(message.id);
    expect(container.querySelector<HTMLButtonElement>('[data-chat-copy-message]')?.disabled).toBe(false);
    expect(container.querySelector('[data-chat-branch-switcher]')).toBeNull();
  });

  it('keeps copy available while conversation changes are busy', () => {
    const container = render(reply, { busy: true });

    expect(container.querySelector<HTMLButtonElement>('[data-chat-regenerate-message]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('[data-chat-fork-message]')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('[data-chat-copy-message]')?.disabled).toBe(false);
  });

  it.each([
    userMessage,
    { ...reply, includeInAiHistory: false },
    { ...reply, errorKind: 'provider-unavailable' },
    { ...reply, metadata: { status: 'streaming' } },
    { ...reply, metadata: { status: 'failed' } },
    { ...reply, metadata: { status: 'cancelled' } },
    { ...reply, metadata: { status: 'interrupted' } },
  ] satisfies PetChatRenderableMessage[])('limits the fork action to completed pet replies (%o)', (message) => {
    expect(render(message).querySelector('[data-chat-fork-message]')).toBeNull();
  });

  it('explains tail replacement in the editor and offers cancel and resend', () => {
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
    expect(container.querySelector('[data-chat-edit-fork]')).toBeNull();
    expect(container.querySelector<HTMLButtonElement>('[data-chat-edit-cancel]')?.disabled).toBe(false);
    expect(container.querySelector('[data-chat-edit-save]')?.textContent).toBe('重新发送');
    expect(container.querySelector('[data-chat-message-editor]')?.getAttribute('aria-label')).toBe('编辑消息');
  });

  it('prevents duplicate edit actions during persistence while keeping the draft visible', () => {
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
    expect(container.querySelector('[data-chat-fork-message]')).toBeNull();
  });
});
