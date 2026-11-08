import { writeClipboardText } from './pet-chat-message-actions';

/**
 * 消息区文本右键菜单。
 *
 * WebView 的原生 context menu 会带出 Look Up / Translate / Inspect Element 这类
 * 浏览器项，和聊天窗口的桌面应用身份不符。消息区自己接管 right click，只提供
 * 阅读时真正需要的「复制」与「全选本条消息」，其余窗口 chrome 保持原样。
 *
 * 菜单是命令式节点：打开与关闭都不经过整页 render，避免重建消息 DOM 时把用户
 * 刚选好的文本选区冲掉。复制使用打开瞬间的文本快照，不依赖实时选区。
 */

export interface PetChatTextMenuHandle {
  element: HTMLElement;
  close(): void;
}

export interface OpenPetChatTextMenuOptions {
  ownerDocument: Document;
  /** 指针位置（client 坐标），菜单会收敛到视口内。 */
  x: number;
  y: number;
  /** 打开瞬间的选区文本快照。 */
  selectionText: string;
  /** 右键落点所在的消息正文，用于「全选本条消息」；不在消息正文上时为 null。 */
  messageContent: HTMLElement | null;
  copyText?: (text: string) => Promise<void>;
  onClose?: () => void;
}

const VIEWPORT_MARGIN = 8;
/** 指针与菜单左上角的最小距离，避免指针停在首项上形成默认 hover。 */
const POINTER_OFFSET = 2;

/** 选中一条消息正文的全部文本；返回是否真的产生了非空选区。 */
export function selectElementText(element: HTMLElement): boolean {
  const selection = element.ownerDocument.getSelection();
  if (!selection) return false;
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
  return selection.toString().trim().length > 0;
}

export function openPetChatTextMenu(options: OpenPetChatTextMenuOptions): PetChatTextMenuHandle | undefined {
  const ownerDocument = options.ownerDocument;
  const view = ownerDocument.defaultView;
  const selectionText = options.selectionText;
  const hasSelection = selectionText.trim().length > 0;
  if (!hasSelection && !options.messageContent) return undefined;

  const menu = ownerDocument.createElement('div');
  menu.className = 'pet-ui-menu pet-chat-text-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '文本操作');
  menu.tabIndex = -1;
  menu.dataset.chatTextMenu = '';

  let closed = false;
  const bindings = new AbortController();
  const { signal } = bindings;
  const close = (): void => {
    if (closed) return;
    closed = true;
    bindings.abort();
    menu.remove();
    options.onClose?.();
  };

  const copyButton = ownerDocument.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'pet-ui-menu__item';
  copyButton.setAttribute('role', 'menuitem');
  copyButton.dataset.chatTextMenuCopy = '';
  copyButton.textContent = '复制';
  copyButton.disabled = !hasSelection;
  menu.append(copyButton);

  const selectAllButton = ownerDocument.createElement('button');
  if (options.messageContent) {
    selectAllButton.type = 'button';
    selectAllButton.className = 'pet-ui-menu__item';
    selectAllButton.setAttribute('role', 'menuitem');
    selectAllButton.dataset.chatTextMenuSelectAll = '';
    selectAllButton.textContent = '全选本条消息';
    menu.append(selectAllButton);
  }

  // Clicking the menu must not clear the message selection the user just made.
  menu.addEventListener('mousedown', (event) => {
    event.preventDefault();
  }, { signal });

  const copySelection = async (): Promise<void> => {
    if (!hasSelection || copyButton.disabled) return;
    copyButton.disabled = true;
    const copyText = options.copyText ?? ((text: string) => writeClipboardText(text, ownerDocument));
    try {
      await copyText(selectionText);
      close();
    } catch {
      if (closed) return;
      copyButton.disabled = false;
      copyButton.textContent = '复制失败';
    }
  };

  copyButton.addEventListener('click', () => { void copySelection(); }, { signal });
  selectAllButton.addEventListener('click', () => {
    // 流式增量更新可能已经替换掉这段正文；节点脱离文档时不做无意义的选择。
    if (options.messageContent?.isConnected) selectElementText(options.messageContent);
    close();
  }, { signal });

  const enabledItems = (): HTMLButtonElement[] =>
    [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];

  // 菜单不抢焦点：焦点变化会让 WKWebView 清掉消息里的选区高亮。键盘导航改由
  // document capture 监听接管，菜单打开后按方向键再进入菜单项。
  ownerDocument.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'Tab') {
      close();
      return;
    }

    const items = enabledItems();
    if (items.length === 0) return;
    const index = items.indexOf(ownerDocument.activeElement as HTMLButtonElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = index < 0 ? 0 : (index + 1) % items.length; break;
      case 'ArrowUp': next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    items[next]?.focus({ preventScroll: true });
  }, { capture: true, signal });

  ownerDocument.addEventListener('mousedown', (event) => {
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
  // 菜单左上角略微避开指针，避免一打开就让首项吃到一个「默认 hover」。
  const left = Math.max(VIEWPORT_MARGIN, Math.min(options.x + POINTER_OFFSET, viewportWidth - menu.offsetWidth - VIEWPORT_MARGIN));
  const top = Math.max(VIEWPORT_MARGIN, Math.min(options.y + POINTER_OFFSET, viewportHeight - menu.offsetHeight - VIEWPORT_MARGIN));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  return { element: menu, close };
}
