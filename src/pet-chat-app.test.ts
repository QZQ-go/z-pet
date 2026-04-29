// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountPetChatApp } from './pet-chat-app';

describe('pet-chat-app', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the frontend-only chat shell with an initial pet message', () => {
    const root = document.createElement('div');

    mountPetChatApp(root);

    expect(root.querySelector('.pet-chat-shell')).not.toBeNull();
    expect(root.querySelector('[data-chat-status]')?.textContent).toContain('本地模拟');
    expect(root.querySelector('[data-chat-empty-note]')?.textContent).toContain('当前还没有连接模型');
    expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(1);
    expect(root.textContent).toContain('你好呀，我在这里。');
  });

  it('keeps send disabled for blank input and enables it for text', () => {
    const root = document.createElement('div');
    mountPetChatApp(root);

    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!input || !send) {
      throw new Error('Expected chat composer controls to mount');
    }

    expect(send.disabled).toBe(true);
    input.value = '   ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(send.disabled).toBe(true);
    input.value = '今天一起工作吗？';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(send.disabled).toBe(false);
  });

  it('adds a user message, typing state, and simulated pet reply', async () => {
    const root = document.createElement('div');
    mountPetChatApp(root);

    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!input || !send) {
      throw new Error('Expected chat composer controls to mount');
    }

    input.value = '今天一起工作吗？';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    send.click();

    expect(input.value).toBe('');
    expect(send.disabled).toBe(true);
    expect(root.textContent).toContain('今天一起工作吗？');
    expect(root.querySelector('[data-chat-typing]')?.textContent).toContain('正在想怎么回答');

    await vi.advanceTimersByTimeAsync(650);

    expect(root.querySelector('[data-chat-typing]')).toBeNull();
    expect(root.textContent).toContain('我听到啦。等接上模型后，我就能更认真地陪你聊天了。');
  });

  it('sends with Enter and preserves newlines with Shift+Enter', () => {
    const root = document.createElement('div');
    mountPetChatApp(root);

    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    if (!input) {
      throw new Error('Expected chat input to mount');
    }

    input.value = '第一行';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    expect(root.querySelectorAll('[data-chat-message]')).toHaveLength(1);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(root.textContent).toContain('第一行');
  });
});
