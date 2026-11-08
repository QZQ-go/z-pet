// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPetChatTextMenu, selectElementText } from './pet-chat-text-menu';

function mountMessageContent(text: string): HTMLElement {
  const article = document.createElement('article');
  article.className = 'pet-chat-message pet-chat-message--pet';
  const content = document.createElement('div');
  content.className = 'pet-chat-message__content';
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  content.append(paragraph);
  article.append(content);
  document.body.append(article);
  return content;
}

function openMenu(overrides: Partial<Parameters<typeof openPetChatTextMenu>[0]> = {}) {
  const content = mountMessageContent('这条消息可以局部复制');
  const copyText = vi.fn(async () => undefined);
  const handle = openPetChatTextMenu({
    ownerDocument: document,
    x: 40,
    y: 60,
    selectionText: '局部复制',
    messageContent: content,
    copyText,
    ...overrides,
  });
  return { handle, content, copyText };
}

afterEach(() => {
  document.body.innerHTML = '';
  document.getSelection()?.removeAllRanges();
});

describe('chat text context menu', () => {
  it('renders copy and select-all items without moving focus or preselecting an item', () => {
    const focusBefore = document.activeElement;
    const { handle } = openMenu();
    const menu = document.querySelector<HTMLElement>('[data-chat-text-menu]');
    expect(menu).not.toBeNull();
    expect(menu?.getAttribute('role')).toBe('menu');
    expect(menu?.querySelector('[data-chat-text-menu-copy]')?.textContent).toBe('复制');
    expect(menu?.querySelector('[data-chat-text-menu-select-all]')?.textContent).toBe('全选本条消息');
    // 打开菜单不夺焦：焦点变化会让 WKWebView 清掉消息选区的高亮。
    expect(document.activeElement).toBe(focusBefore);
    // 菜单左上角避开指针，避免首项直接吃到 hover。
    expect(menu?.style.left).toBe('42px');
    expect(menu?.style.top).toBe('62px');
    handle?.close();
  });

  it('enters the items with arrow keys while focus stays where it was', () => {
    const { handle } = openMenu();
    const menu = document.querySelector<HTMLElement>('[data-chat-text-menu]')!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(items[0]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(items[items.length - 1]);
    handle?.close();
  });

  it('disables copy without a selection and hides select-all outside a message', () => {
    const { handle } = openMenu({ selectionText: '   ', messageContent: null });
    expect(handle).toBeUndefined();
    expect(document.querySelector('[data-chat-text-menu]')).toBeNull();

    const content = mountMessageContent('只有全选');
    const noSelection = openPetChatTextMenu({
      ownerDocument: document,
      x: 10,
      y: 10,
      selectionText: '   ',
      messageContent: content,
      copyText: vi.fn(async () => undefined),
    });
    const menu = document.querySelector<HTMLElement>('[data-chat-text-menu]');
    expect(menu?.querySelector<HTMLButtonElement>('[data-chat-text-menu-copy]')?.disabled).toBe(true);
    expect(menu?.querySelector('[data-chat-text-menu-select-all]')).not.toBeNull();
    noSelection?.close();
  });

  it('copies the selection snapshot and closes without touching message text', async () => {
    const { copyText, handle } = openMenu();
    const menu = document.querySelector<HTMLElement>('[data-chat-text-menu]');
    menu?.querySelector<HTMLButtonElement>('[data-chat-text-menu-copy]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(copyText).toHaveBeenCalledWith('局部复制');
    expect(document.querySelector('[data-chat-text-menu]')).toBeNull();
    expect(handle?.element.isConnected).toBe(false);
  });

  it('keeps the menu open and reports failure when copying rejects', async () => {
    const { handle } = openMenu({ copyText: vi.fn(async () => { throw new Error('denied'); }) });
    const copy = document.querySelector<HTMLButtonElement>('[data-chat-text-menu-copy]');
    copy?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector('[data-chat-text-menu]')).not.toBeNull();
    expect(copy?.textContent).toBe('复制失败');
    expect(copy?.disabled).toBe(false);
    handle?.close();
  });

  it('selects the whole message text before closing', () => {
    const { handle } = openMenu();
    document.querySelector<HTMLButtonElement>('[data-chat-text-menu-select-all]')?.click();
    expect(document.getSelection()?.toString()).toBe('这条消息可以局部复制');
    expect(document.querySelector('[data-chat-text-menu]')).toBeNull();
    expect(handle?.element.isConnected).toBe(false);
  });

  it('closes on Escape and outside pointer presses but not on menu presses', () => {
    const { handle } = openMenu();
    const copy = document.querySelector<HTMLButtonElement>('[data-chat-text-menu-copy]');
    const insidePress = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    copy?.dispatchEvent(insidePress);
    expect(insidePress.defaultPrevented).toBe(true);
    expect(document.querySelector('[data-chat-text-menu]')).not.toBeNull();

    handle?.close();
    expect(document.querySelector('[data-chat-text-menu]')).toBeNull();

    const second = openMenu();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(document.querySelector('[data-chat-text-menu]')).toBeNull();

    const third = openMenu();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(document.querySelector('[data-chat-text-menu]')).toBeNull();
    expect(second.handle?.element.isConnected).toBe(false);
    expect(third.handle?.element.isConnected).toBe(false);
  });

  it('selects only real text content', () => {
    const content = mountMessageContent('可读文本');
    expect(selectElementText(content)).toBe(true);
    expect(document.getSelection()?.toString()).toBe('可读文本');

    const empty = document.createElement('div');
    document.body.append(empty);
    expect(selectElementText(empty)).toBe(false);
  });
});
