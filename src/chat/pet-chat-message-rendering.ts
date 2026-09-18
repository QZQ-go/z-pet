import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import type { AiChatErrorKind } from '../ai/ai-chat-events';
import { formatChatAttachmentSize } from './chat-attachment-draft';
import { escapeHtml } from './chat-html';
import { renderMessageAction } from './pet-chat-message-actions';
import type { ConversationMessageAttachment, ConversationMessageMetadata } from './conversation-store';

export type PetChatRenderableMessageRole = 'pet' | 'user';

export interface PetChatRenderableMessage {
  id: string;
  role: PetChatRenderableMessageRole;
  text: string;
  includeInAiHistory: boolean;
  errorKind?: AiChatErrorKind;
  metadata?: ConversationMessageMetadata;
  attachments?: ConversationMessageAttachment[];
}

export interface ResolvedPetChatCompanionIdentity {
  name: string;
  avatarSrc: string;
  suiteId?: string;
}

export interface PetChatBranchState {
  branchIndex: number;
  branchCount: number;
}

function renderMessageAttachments(attachments: readonly ConversationMessageAttachment[] | undefined): string {
  if (!attachments || attachments.length === 0) {
    return '';
  }

  return `
    <div class="pet-chat-message__attachments" data-chat-message-attachments aria-label="图片附件">
      ${attachments.map((attachment) => {
        const imageSrc = attachment.dataUrl || attachment.storageRef;
        const dimensions = attachment.width && attachment.height
          ? ` · ${attachment.width}×${attachment.height}`
          : '';

        return `
          <figure class="pet-chat-message-attachment" data-chat-message-attachment-id="${escapeHtml(attachment.id)}">
            <img class="pet-chat-message-attachment__image" src="${escapeHtml(imageSrc)}" alt="${escapeHtml(attachment.displayName)}" draggable="false" />
            <figcaption class="pet-chat-message-attachment__caption">${escapeHtml(attachment.displayName)} · ${escapeHtml(formatChatAttachmentSize(attachment.sizeBytes))}${dimensions}</figcaption>
          </figure>
        `.trim();
      }).join('')}
    </div>
  `.trim();
}

function renderCodeBlock(code: string): string {
  const normalizedCode = code.replace(/\n$/, '');

  return `<div class="pet-chat-code-block"><div class="pet-chat-code-block__copy">${renderMessageAction('复制代码', 'copy', `data-chat-copy-code data-chat-copy-text="${escapeHtml(normalizedCode)}"`)}</div><pre><code>${escapeHtml(normalizedCode)}</code></pre></div>`;
}

function isSafeChatLink(url: string): boolean {
  if (url.startsWith('#') || url.startsWith('/')) {
    return true;
  }

  try {
    const parsedUrl = new URL(url);

    return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'mailto:';
  } catch {
    return false;
  }
}

const chatMarkdown = new MarkdownIt({
  html: false,
  linkify: false,
  typographer: false,
  breaks: true,
});

chatMarkdown.disable(['image']);
chatMarkdown.validateLink = isSafeChatLink;

chatMarkdown.renderer.rules.fence = (tokens: Token[], idx: number) => renderCodeBlock(tokens[idx]?.content ?? '');
chatMarkdown.renderer.rules.code_block = (tokens: Token[], idx: number) => renderCodeBlock(tokens[idx]?.content ?? '');

const defaultLinkOpenRenderer = chatMarkdown.renderer.rules.link_open;

chatMarkdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noreferrer');
  }

  return defaultLinkOpenRenderer
    ? defaultLinkOpenRenderer(tokens, idx, options, env, self)
    : self.renderToken(tokens, idx, options);
};

function renderMarkdownBlock(text: string): string {
  return chatMarkdown.render(text);
}

export interface PetChatMessageEditingState {
  messageId: string;
  text: string;
  submitting: boolean;
  notice?: string;
}

function renderMessageEditor(editing: PetChatMessageEditingState): string {
  return `<form class="pet-chat-message-editor" data-chat-message-editor aria-label="编辑消息">
    <textarea data-chat-edit-input aria-label="编辑消息内容" rows="3"${editing.submitting ? ' disabled' : ''}>${escapeHtml(editing.text)}</textarea>
    ${editing.notice ? `<p class="pet-chat-message-editor__notice" role="alert">${escapeHtml(editing.notice)}</p>` : ''}
    <div class="pet-chat-message-editor__footer">
      <span class="pet-chat-message-editor__hint">Esc 取消 · ⌘ / Ctrl + Enter 保存</span>
      <div class="pet-chat-message-editor__buttons">
        <button class="pet-ui-pill-action" type="button" data-chat-edit-cancel${editing.submitting ? ' disabled' : ''}>取消</button>
        <button class="pet-ui-pill-action pet-chat-message-editor__save" type="button" data-chat-edit-save${editing.submitting || !editing.text.trim() ? ' disabled' : ''}>${editing.submitting ? '正在保存…' : '保存并重新生成'}</button>
      </div>
    </div>
  </form>`;
}

export function renderCompanionAvatar(className: string, companionIdentity: ResolvedPetChatCompanionIdentity): string {
  const escapedAvatarSrc = escapeHtml(companionIdentity.avatarSrc);
  const fallbackLabel = escapeHtml(companionIdentity.name.slice(0, 1) || '宠');

  return `
    <div class="${className}" aria-hidden="true" data-chat-companion-avatar>
      ${escapedAvatarSrc ? `<img src="${escapedAvatarSrc}" alt="" draggable="false" />` : ''}
      <span class="pet-chat-avatar__fallback">${fallbackLabel}</span>
    </div>
  `.trim();
}

function renderMessageAvatar(message: PetChatRenderableMessage, companionIdentity: ResolvedPetChatCompanionIdentity): string {
  if (message.role === 'user') {
    return '<div class="pet-chat-message__avatar pet-chat-message__avatar--user" aria-hidden="true">你</div>';
  }

  return renderCompanionAvatar('pet-chat-message__avatar pet-chat-message__avatar--pet', companionIdentity);
}

export function renderMessage(
  message: PetChatRenderableMessage,
  companionIdentity: ResolvedPetChatCompanionIdentity,
  branchState?: PetChatBranchState,
  options: { editing?: PetChatMessageEditingState; busy?: boolean } = {},
): string {
  const escapedMessageId = escapeHtml(message.id);
  const editing = options.editing?.messageId === message.id ? options.editing : undefined;
  const attributes = `data-chat-message-id="${escapedMessageId}"`;
  const actionButton = message.role === 'user'
    ? renderMessageAction('编辑消息', 'edit', `data-chat-edit-message ${attributes}`, options.busy)
    : message.errorKind
      ? renderMessageAction('重试', 'retry', `data-chat-retry-message ${attributes}`, options.busy)
      : message.includeInAiHistory
        ? renderMessageAction('重新生成', 'retry', `data-chat-regenerate-message ${attributes}`, options.busy)
        : '';

  return `
    <article class="pet-chat-message pet-chat-message--${message.role}${message.errorKind ? ' pet-chat-message--error' : ''}${editing ? ' pet-chat-message--editing' : ''}" data-chat-message="${message.role}" data-chat-message-id="${escapedMessageId}"${message.errorKind ? ` data-chat-message-error="${escapeHtml(message.errorKind)}"` : ''}>
      ${renderMessageAvatar(message, companionIdentity)}
      <div class="pet-chat-message__stack">
        <div class="pet-chat-message__bubble">
          ${renderMessageAttachments(message.attachments)}
          ${editing ? renderMessageEditor(editing) : `<div class="pet-chat-message__content">${renderMarkdownBlock(message.text)}</div>`}
        </div>
        ${editing ? '' : `<div class="pet-chat-message__actions" role="group" aria-label="消息操作">
          ${renderMessageAction('复制消息', 'copy', `data-chat-copy-message ${attributes}`)}
          ${actionButton}
        </div>`}
        ${branchState && branchState.branchCount > 1 ? `
          <div class="pet-chat-message__branches" data-chat-branch-switcher data-chat-message-id="${escapedMessageId}">
            <button class="pet-ui-branch-button pet-chat-message__branch" data-chat-branch-previous data-chat-message-id="${escapedMessageId}" type="button"${options.busy || branchState.branchIndex <= 0 ? ' disabled' : ''} aria-label="上一条分支">‹</button>
            <span>${branchState.branchIndex + 1} / ${branchState.branchCount}</span>
            <button class="pet-ui-branch-button pet-chat-message__branch" data-chat-branch-next data-chat-message-id="${escapedMessageId}" type="button"${options.busy || branchState.branchIndex >= branchState.branchCount - 1 ? ' disabled' : ''} aria-label="下一条分支">›</button>
          </div>
        ` : ''}
      </div>
    </article>
  `.trim();
}
