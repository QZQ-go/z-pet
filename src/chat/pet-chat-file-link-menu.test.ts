// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPetChatFileLinkMenu, type PetChatFileLinkMenuHandle } from './pet-chat-file-link-menu';

const menus: PetChatFileLinkMenuHandle[] = [];

afterEach(() => {
  menus.splice(0).forEach((menu) => menu.close());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('pet chat file link menu', () => {
  it('opens, reveals, and copies the decoded local path', async () => {
    const path = '/Users/demo/Project/pet/report final.pdf';
    const onOpen = vi.fn();
    const onReveal = vi.fn();
    const copyText = vi.fn(async () => undefined);
    const handle = openPetChatFileLinkMenu({
      ownerDocument: document,
      x: 80,
      y: 60,
      path,
      onOpen,
      onReveal,
      copyText,
    });
    menus.push(handle);

    const items = [...document.querySelectorAll<HTMLButtonElement>('.pet-chat-file-link-menu [role="menuitem"]')];
    expect(items.map((item) => item.textContent)).toEqual([
      '打开文件',
      '在文件管理器中定位',
      '复制文件路径',
    ]);
    expect(document.activeElement).toBe(items[0]);

    items[0]!.click();
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(path);
    expect(document.querySelector('.pet-chat-file-link-menu')).toBeNull();

    const revealMenu = openPetChatFileLinkMenu({ ownerDocument: document, x: 80, y: 60, path, onOpen, onReveal, copyText });
    menus.push(revealMenu);
    document.querySelector<HTMLButtonElement>('.pet-chat-file-link-menu [role="menuitem"]:nth-child(2)')!.click();
    expect(onReveal).toHaveBeenCalledExactlyOnceWith(path);

    const copyMenu = openPetChatFileLinkMenu({ ownerDocument: document, x: 80, y: 60, path, onOpen, onReveal, copyText });
    menus.push(copyMenu);
    document.querySelector<HTMLButtonElement>('.pet-chat-file-link-menu [role="menuitem"]:nth-child(3)')!.click();
    await vi.waitFor(() => expect(copyText).toHaveBeenCalledExactlyOnceWith(path, document));
    await vi.waitFor(() => expect(document.querySelector('.pet-chat-file-link-menu')).toBeNull());
  });

  it.each([
    ['MacIntel', '在 Finder 中定位'],
    ['Win32', '在文件资源管理器中定位'],
  ])('labels the reveal action for the %s desktop', (platform, label) => {
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    vi.stubGlobal('navigator', { platform });
    menus.push(openPetChatFileLinkMenu({
      ownerDocument: document,
      x: 20,
      y: 20,
      path: '/local/package.zpet',
      onOpen: vi.fn(),
      onReveal: vi.fn(),
    }));

    expect(document.querySelector('[data-chat-file-reveal]')?.textContent).toBe(label);
  });

  it('closes with Escape and returns focus to the source link', () => {
    const link = document.createElement('a');
    link.href = '#';
    document.body.append(link);
    link.focus();
    const handle = openPetChatFileLinkMenu({
      ownerDocument: document,
      x: 20,
      y: 20,
      path: '/local/report.pdf',
      returnFocusTo: link,
      onOpen: vi.fn(),
      onReveal: vi.fn(),
    });
    menus.push(handle);

    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    expect(document.querySelector('.pet-chat-file-link-menu')).toBeNull();
    expect(document.activeElement).toBe(link);
  });
});
