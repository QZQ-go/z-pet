import { bindChatModelMenu } from './pet-chat-composer-rendering';

function isComposingInputText(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

export function closeChatAttachmentMenu(root: HTMLElement, restoreFocus = false): boolean {
  const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]');
  if (!menu || menu.hidden) return false;
  menu.hidden = true;
  const trigger = root.querySelector<HTMLButtonElement>('[data-chat-attach]');
  trigger?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger?.focus();
  return true;
}

export function bindPetChatComposerView({
  root, isReadOnly, stopCurrentReply, configureAi, replaceModel, recheckAi, toggleModelMenu, selectModel,
  syncDraftText, canSubmitDraft, clearEmptyDraftModel, isAttachmentMenuBlocked, prepareAttachmentMenu,
  canChooseResource, chooseResource, isAttachmentInputBlocked, addAttachments, removeAttachment,
  syncMessageActionControls, submit,
}: {
  root: HTMLElement;
  isReadOnly: () => boolean;
  stopCurrentReply: () => void;
  configureAi: () => void;
  replaceModel: () => void;
  recheckAi: () => void;
  toggleModelMenu: () => void;
  selectModel: (key: string) => void;
  syncDraftText: (text: string) => void;
  canSubmitDraft: (text: string) => boolean;
  clearEmptyDraftModel: (text: string) => void;
  isAttachmentMenuBlocked: () => boolean;
  prepareAttachmentMenu: () => void;
  canChooseResource: () => boolean;
  chooseResource: (kind: 'file' | 'directory') => void | Promise<void>;
  isAttachmentInputBlocked: () => boolean;
  addAttachments: (text: string, files: File[]) => void;
  removeAttachment: (attachmentId: string | undefined, text: string) => void;
  syncMessageActionControls: () => void;
  submit: (input: HTMLTextAreaElement) => void | Promise<void>;
}): void {
  const form = root.querySelector<HTMLFormElement>('[data-chat-composer]');
  const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
  const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');
  const stop = root.querySelector<HTMLButtonElement>('[data-chat-stop]');
  const attach = root.querySelector<HTMLButtonElement>('[data-chat-attach]');
  const attachmentInput = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]');

  if (!form || !input) {
    return;
  }

  /**
   * composer 随内容增高；高度上下限由 CSS 的 min/max-height 约束。
   * 这样共享 primitive 可以关掉原生 resize 拖柄，不在右下角画浏览器自带的斜线。
   * 增高会压缩消息区：用户原本贴着底部时，同步把消息区滚到新的底部，别把最新一条顶出视口。
   */
  const syncComposerHeight = (followBottom: boolean): void => {
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
    const stickToBottom = Boolean(
      followBottom
      && messages
      && messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 48,
    );
    input.style.height = "auto";
    const contentHeight = input.scrollHeight;
    if (contentHeight > 0) input.style.height = `${contentHeight}px`;
    if (messages && stickToBottom) messages.scrollTop = messages.scrollHeight;
  };
  syncComposerHeight(false);
  input.readOnly = isReadOnly();
  if (attach) attach.disabled = isReadOnly();
  stop?.addEventListener('click', stopCurrentReply);
  root.querySelector('[data-chat-configure-ai]')?.addEventListener('click', configureAi);
  root.querySelector('[data-chat-replace-model]')?.addEventListener('click', replaceModel);
  root.querySelector('[data-chat-recheck-ai]')?.addEventListener('click', recheckAi);
  root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.addEventListener('click', (event) => {
    (event.currentTarget as HTMLButtonElement).blur();
    toggleModelMenu();
  });
  bindChatModelMenu(root, selectModel);

  const syncSendState = (): void => {
    syncDraftText(input.value);
    if (send) send.disabled = !canSubmitDraft(input.value);
  };

  function openAttachmentMenu(last = false): void {
    if (isAttachmentMenuBlocked()) return;
    prepareAttachmentMenu();
    const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]');
    if (!menu) return;
    menu.querySelectorAll<HTMLButtonElement>('[data-assistant-choose]').forEach((button) => {
      button.disabled = !canChooseResource();
    });
    menu.hidden = false;
    root.querySelector('[data-chat-attach]')?.setAttribute('aria-expanded', 'true');
    const items = menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    items[last ? items.length - 1 : 0]?.focus();
  }
  attach?.addEventListener('click', () => {
    if (!closeChatAttachmentMenu(root, true)) openAttachmentMenu();
  });
  attach?.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    openAttachmentMenu(event.key === 'ArrowUp');
  });
  const attachmentMenu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]');
  attachmentMenu?.addEventListener('wheel', (event) => event.stopPropagation());
  attachmentMenu?.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') { closeChatAttachmentMenu(root, true); return; }
    const items = [...attachmentMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
    const index = items.indexOf(root.ownerDocument.activeElement as HTMLButtonElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = (index + 1) % items.length; break;
      case 'ArrowUp': next = (index - 1 + items.length) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    items[next]?.focus();
  });
  root.querySelector('[data-chat-add-image]')?.addEventListener('click', () => {
    closeChatAttachmentMenu(root, true);
    attachmentInput?.click();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-assistant-choose]').forEach((button) => {
    button.addEventListener('click', () => {
      closeChatAttachmentMenu(root, true);
      void chooseResource(button.dataset.assistantChoose === 'file' ? 'file' : 'directory');
    });
  });
  attachmentInput?.addEventListener('change', () => {
    if (isAttachmentInputBlocked()) return;
    const files = Array.from(attachmentInput.files ?? []);
    attachmentInput.value = '';
    if (files.length) addAttachments(input.value, files);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-chat-remove-attachment]').forEach((button) => {
    button.addEventListener('click', () => removeAttachment(button.dataset.chatAttachmentId, input.value));
  });
  syncMessageActionControls();
  input.addEventListener('input', () => {
    syncSendState();
    clearEmptyDraftModel(input.value);
    syncComposerHeight(true);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || isComposingInputText(event)) return;
    event.preventDefault();
    void submit(input);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit(input);
  });
  send?.addEventListener('click', () => { void submit(input); });
  syncSendState();
}
