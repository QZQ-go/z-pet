import { resolvePlatformOs } from '../shell/runtime-environment';
import { writeClipboardText } from './pet-chat-message-actions';

export interface PetChatFileLinkMenuHandle {
  close(): void;
}

export interface OpenPetChatFileLinkMenuOptions {
  ownerDocument: Document;
  x: number;
  y: number;
  path: string;
  returnFocusTo?: HTMLElement;
  onOpen: (path: string) => void | Promise<void>;
  onReveal: (path: string) => void | Promise<void>;
  copyText?: (text: string, ownerDocument: Document) => Promise<void>;
  onClose?: () => void;
}

const VIEWPORT_MARGIN = 8;
const POINTER_OFFSET = 2;

export function chatFileRevealLabel(): string {
  const os = resolvePlatformOs();
  if (os === 'mac') return '在 Finder 中定位';
  if (os === 'windows') return '在文件资源管理器中定位';
  return '在文件管理器中定位';
}

export function openPetChatFileLinkMenu(options: OpenPetChatFileLinkMenuOptions): PetChatFileLinkMenuHandle {
  const ownerDocument = options.ownerDocument;
  const view = ownerDocument.defaultView;
  const menu = ownerDocument.createElement('div');
  menu.className = 'pet-ui-menu pet-chat-file-link-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '文件链接操作');
  menu.tabIndex = -1;

  const bindings = new AbortController();
  const { signal } = bindings;
  let closed = false;
  const close = (restoreFocus = false): void => {
    if (closed) return;
    closed = true;
    bindings.abort();
    menu.remove();
    if (restoreFocus && options.returnFocusTo?.isConnected) options.returnFocusTo.focus({ preventScroll: true });
    options.onClose?.();
  };

  const addItem = (label: string, action: () => void | Promise<void>, closeOnClick = true): HTMLButtonElement => {
    const button = ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'pet-ui-menu__item';
    button.setAttribute('role', 'menuitem');
    button.textContent = label;
    button.addEventListener('click', () => {
      if (closeOnClick) close();
      void action();
    }, { signal });
    menu.append(button);
    return button;
  };

  addItem('打开文件', () => options.onOpen(options.path));
  const revealButton = addItem(chatFileRevealLabel(), () => options.onReveal(options.path));
  revealButton.dataset.chatFileReveal = '';
  const copyButton = addItem('复制文件路径', async () => {
    copyButton.disabled = true;
    try {
      const copyText = options.copyText ?? writeClipboardText;
      await copyText(options.path, ownerDocument);
      close();
    } catch {
      if (closed) return;
      copyButton.disabled = false;
      copyButton.textContent = '复制失败';
    }
  }, false);

  menu.addEventListener('mousedown', (event) => {
    event.preventDefault();
  }, { signal });

  const enabledItems = (): HTMLButtonElement[] =>
    [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];

  ownerDocument.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close();
      return;
    }

    const items = enabledItems();
    const index = items.indexOf(ownerDocument.activeElement as HTMLButtonElement);
    let next: number | undefined;
    if (event.key === 'ArrowDown') next = index < 0 ? 0 : (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next === undefined || items.length === 0) return;
    event.preventDefault();
    items[next]?.focus({ preventScroll: true });
  }, { capture: true, signal });

  ownerDocument.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && menu.contains(event.target)) return;
    close();
  }, { capture: true, signal });
  ownerDocument.addEventListener('contextmenu', (event) => {
    if (event.target instanceof Node && menu.contains(event.target)) return;
    close();
  }, { capture: true, signal });
  ownerDocument.addEventListener('wheel', () => close(), { capture: true, signal });
  ownerDocument.addEventListener('scroll', () => close(), { capture: true, signal });
  view?.addEventListener('blur', () => close(), { signal });
  view?.addEventListener('resize', () => close(), { signal });

  ownerDocument.body.append(menu);
  const viewportWidth = view?.innerWidth ?? 0;
  const viewportHeight = view?.innerHeight ?? 0;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(options.x + POINTER_OFFSET, viewportWidth - menu.offsetWidth - VIEWPORT_MARGIN));
  const top = Math.max(VIEWPORT_MARGIN, Math.min(options.y + POINTER_OFFSET, viewportHeight - menu.offsetHeight - VIEWPORT_MARGIN));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  enabledItems()[0]?.focus({ preventScroll: true });

  return { close: () => close() };
}
