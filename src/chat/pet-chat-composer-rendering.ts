import {
  formatChatAttachmentSize,
  type ChatImageAttachmentDraft,
} from './chat-attachment-draft';
import { escapeHtml } from './chat-html';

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
  getLabel,
  isOpen,
}: {
  id: string;
  options: readonly string[];
  currentValue: string;
  getLabel: (value: string) => string;
  isOpen: boolean;
}): string {
  return `
    <div id="${escapeHtml(id)}" class="pet-chat-composer__route-menu pet-context-menu" role="menu"${isOpen ? '' : ' hidden'}>
      <div class="pet-context-menu__group">
        ${options.map((value) => {
          const isSelected = value === currentValue;
          const dataAttribute = `data-chat-model-option="${escapeHtml(value)}"`;

          return `
            <button class="pet-context-menu__action pet-chat-composer__route-option" ${dataAttribute} type="button" role="menuitemradio" aria-checked="${isSelected ? 'true' : 'false'}">
              <span>${escapeHtml(getLabel(value))}</span>
              ${isSelected ? '<span aria-hidden="true">✓</span>' : ''}
            </button>
          `.trim();
        }).join('')}
      </div>
    </div>
  `.trim();
}
