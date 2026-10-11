import {
  formatChatAttachmentSize,
  type ChatImageAttachmentDraft,
} from './chat-attachment-draft';
import { escapeHtml } from './chat-html';
import type { ChatModelOption } from './pet-chat-ai-routing-state';

export function renderAttachmentDrafts(attachments: readonly ChatImageAttachmentDraft[]): string {
  if (attachments.length === 0) {
    return '';
  }

  return `
    <div class="pet-chat-attachments" data-chat-attachment-drafts aria-label="待发送图片">
      ${attachments.map((attachment) => `
        <figure class="pet-chat-attachment-chip" data-chat-attachment-id="${escapeHtml(attachment.id)}">
          <img class="pet-chat-attachment-chip__image" src="${escapeHtml(attachment.dataUrl)}" alt="" draggable="false" />
          <figcaption class="pet-chat-attachment-chip__copy">
            <span>${escapeHtml(attachment.name)}</span>
            <small>${escapeHtml(formatChatAttachmentSize(attachment.sizeBytes))}${attachment.width && attachment.height ? ` · ${attachment.width}×${attachment.height}` : ''}</small>
          </figcaption>
          <button class="pet-ui-icon-button pet-chat-attachment-chip__remove" data-chat-remove-attachment data-chat-attachment-id="${escapeHtml(attachment.id)}" type="button" aria-label="移除 ${escapeHtml(attachment.name)}">
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false">
              <path d="m6 6 8 8M14 6l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </button>
        </figure>
      `).join('')}
    </div>
  `.trim();
}

export function renderRoutingMenu({
  id,
  options,
  currentValue,
  isOpen,
}: {
  id: string;
  options: readonly ChatModelOption[];
  currentValue: string;
  isOpen: boolean;
}): string {
  const groups = new Map<string, ChatModelOption[]>();
  for (const option of options) groups.set(option.configurationId, [...(groups.get(option.configurationId) ?? []), option]);
  return `
    <div id="${escapeHtml(id)}" class="pet-chat-composer__route-menu pet-ui-menu" role="dialog" aria-label="选择聊天模型"${isOpen ? '' : ' hidden'}>
      <input class="pet-ui-search-input pet-chat-composer__model-search" type="search" data-chat-model-search aria-label="搜索模型或连接" placeholder="搜索模型或连接" autocomplete="off" />
      <div class="pet-chat-composer__model-list" role="menu" aria-label="聊天模型">
        ${[...groups.values()].map((group) => `
          <div class="pet-chat-composer__model-group" data-chat-model-group role="group" aria-label="${escapeHtml(group[0].connectionName)}">
            <div class="pet-chat-composer__model-group-label">${escapeHtml(group[0].connectionName)}</div>
            ${group.map((option) => `
              <button class="pet-ui-menu__item pet-chat-composer__route-option" data-chat-model-option="${escapeHtml(option.key)}" data-chat-model-search-text="${escapeHtml([option.connectionName, option.label, option.modelId].join(' ').toLocaleLowerCase())}" type="button" role="menuitemradio" aria-checked="${option.key === currentValue}">
                <span title="${escapeHtml(option.modelId)}">${escapeHtml(option.label)}${option.label !== option.modelId ? `<small>${escapeHtml(option.modelId)}</small>` : ''}</span>
                <span class="pet-chat-composer__route-option-check" aria-hidden="true">${option.key === currentValue ? '✓' : ''}</span>
              </button>
            `).join('')}
          </div>
        `).join('')}
      </div>
      <p class="pet-chat-composer__model-empty" data-chat-model-empty hidden>没有匹配的模型</p>
    </div>
  `.trim();
}

export function bindChatModelMenu(root: HTMLElement, onSelect: (key: string) => void): void {
  const menu = root.querySelector<HTMLElement>('.pet-chat-composer__route-menu');
  const search = menu?.querySelector<HTMLInputElement>('[data-chat-model-search]');
  if (!menu || !search) return;
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]')];
  buttons.forEach((button) => button.addEventListener('click', () => onSelect(button.dataset.chatModelOption!)));
  search.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase();
    buttons.forEach((button) => { button.hidden = !button.dataset.chatModelSearchText?.includes(query); });
    menu.querySelectorAll<HTMLElement>('[data-chat-model-group]').forEach((group) => {
      group.hidden = !group.querySelector('[data-chat-model-option]:not([hidden])');
    });
    menu.querySelector<HTMLElement>('[data-chat-model-empty]')!.hidden = buttons.some((button) => !button.hidden);
  });
  menu.addEventListener('wheel', (event) => event.stopPropagation());
  menu.addEventListener('keydown', (event) => {
    const visible = buttons.filter((button) => !button.hidden);
    const index = visible.indexOf(root.ownerDocument.activeElement as HTMLButtonElement);
    let target: HTMLButtonElement | HTMLInputElement | undefined;
    if (event.key === 'ArrowDown') target = visible[(index + 1) % visible.length];
    if (event.key === 'ArrowUp') target = index <= 0 ? search : visible[index - 1];
    if (event.target !== search && event.key === 'Home') target = visible[0];
    if (event.target !== search && event.key === 'End') target = visible[visible.length - 1];
    if (event.target === search && event.key === 'Enter') target = visible[0];
    if (target) { event.preventDefault(); target.focus(); }
  });
}
