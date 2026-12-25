import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import type { AiChatErrorKind } from '../ai/ai-chat-events';
import { formatChatAttachmentSize } from './chat-attachment-draft';
import { escapeHtml } from './chat-html';
import { renderMessageAction } from './pet-chat-message-actions';
import type { ConversationMessageAttachment, ConversationMessageMetadata } from './conversation-store';
import { isRecoverableChatMessage } from './pet-chat-recovery';
import { getPetChatErrorMessage } from './pet-chat-runtime-status';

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

function renderMessageTerminalStatus(metadata: ConversationMessageMetadata | undefined): string {
  if (metadata?.status === 'cancelled') return '<p class="pet-chat-message__status" role="status">已停止</p>';
  if (metadata?.status === 'failed') return '<p class="pet-chat-message__status" role="status">本轮失败</p>';
  if (metadata?.status === 'interrupted') {
    const label = metadata.interruptionReason === 'suite-switch' ? '本轮中断（切换桌宠）' : '本轮中断';
    return `<p class="pet-chat-message__status" role="status">${label}</p>`;
  }
  return '';
}

export interface ResolvedPetChatCompanionIdentity {
  name: string;
  avatarSrc: string;
  suiteId?: string;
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

export function resolvePetChatLocalFileLink(url: string): string | undefined {
  if (!/^file:\/\//i.test(url)) return undefined;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'file:' || (parsed.hostname && parsed.hostname !== 'localhost') || parsed.search || parsed.hash) {
      return undefined;
    }

    let path = decodeURIComponent(parsed.pathname);
    if (/^\/[a-zA-Z]:\//.test(path)) path = path.slice(1);
    return path.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(path) ? path : undefined;
  } catch {
    return undefined;
  }
}

function isSafeChatLink(url: string): boolean {
  if (resolvePetChatLocalFileLink(url)) return true;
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
    const href = token.attrGet('href') ?? '';
    const localFilePath = resolvePetChatLocalFileLink(href);
    const renderLocalFileLinks = Boolean((env as { renderLocalFileLinks?: boolean } | undefined)?.renderLocalFileLinks);
    if (localFilePath) {
      token.attrSet('href', '#');
      token.attrSet('title', localFilePath);
      if (renderLocalFileLinks) {
        token.attrSet('class', 'pet-chat-message__file-link');
        token.attrSet('data-chat-file-link', localFilePath);
      } else {
        token.attrSet('aria-disabled', 'true');
        token.attrSet('tabindex', '-1');
        token.attrSet('data-chat-disabled-file-link', '');
      }
    } else {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noreferrer');
    }
  }

  return defaultLinkOpenRenderer
    ? defaultLinkOpenRenderer(tokens, idx, options, env, self)
    : self.renderToken(tokens, idx, options);
};

export function renderPetChatMessageContent(text: string, options: { renderLocalFileLinks?: boolean } = {}): string {
  return chatMarkdown.render(text, options);
}

export interface PetChatMessageEditingState {
  messageId: string;
  text: string;
  submitting: boolean;
  notice?: string;
  followingCount?: number;
  hasWork?: boolean;
}

function renderMessageEditor(editing: PetChatMessageEditingState): string {
  const followingCount = Math.max(0, Math.floor(editing.followingCount ?? 0));
  const effect = followingCount > 1
    ? `重新发送将替换这条消息，并移除后续 ${followingCount} 条消息。`
    : followingCount === 1
      ? '重新发送将替换这条消息和后续回复。'
      : '重新发送将替换这条消息。';
  return `<form class="pet-chat-message-editor" data-chat-message-editor aria-label="编辑消息">
    <textarea data-chat-edit-input aria-label="编辑消息内容" rows="3"${editing.submitting ? ' disabled' : ''}>${escapeHtml(editing.text)}</textarea>
    <p class="pet-chat-message-editor__effect">${effect}${editing.hasWork ? ' 已执行的操作不会撤销。' : ''}</p>
    ${editing.notice ? `<p class="pet-chat-message-editor__notice" role="alert">${escapeHtml(editing.notice)}</p>` : ''}
    <div class="pet-chat-message-editor__footer">
      <span class="pet-chat-message-editor__hint">Esc 取消 · ⌘ / Ctrl + Enter 重发</span>
      <div class="pet-chat-message-editor__buttons">
        <button class="pet-ui-pill-action" type="button" data-chat-edit-cancel${editing.submitting ? ' disabled' : ''}>取消</button>
        <button class="pet-ui-pill-action pet-chat-message-editor__save" type="button" data-chat-edit-save${editing.submitting || !editing.text.trim() ? ' disabled' : ''}>${editing.submitting ? '正在保存…' : '重新发送'}</button>
      </div>
    </div>
  </form>`;
}

export function canForkChatReply(message: PetChatRenderableMessage): boolean {
  return message.role === 'pet' && message.includeInAiHistory && !message.errorKind
    && (message.metadata?.status === undefined || message.metadata.status === 'completed');
}

export function renderMessage(
  message: PetChatRenderableMessage,
  companionIdentity: ResolvedPetChatCompanionIdentity,
  options: { editing?: PetChatMessageEditingState; busy?: boolean; readOnly?: boolean; hideRewrite?: boolean; canRetry?: boolean; canFork?: boolean; canRegenerate?: boolean; afterBubbleHtml?: string } = {},
): string {
  if (message.metadata?.status === 'streaming' && !message.text.trim()) return '';
  const escapedMessageId = escapeHtml(message.id);
  const editing = !options.readOnly && options.editing?.messageId === message.id ? options.editing : undefined;
  const attributes = `data-chat-message-id="${escapedMessageId}"`;
  const mutationDisabled = options.busy || options.readOnly;
  const actionButton = options.hideRewrite ? '' : message.role === 'user'
    ? renderMessageAction('编辑消息', 'edit', `data-chat-edit-message ${attributes}`, mutationDisabled)
    : isRecoverableChatMessage(message)
      ? renderMessageAction('重试', 'retry', `data-chat-retry-message ${attributes}`, mutationDisabled || options.canRetry === false)
      : message.includeInAiHistory
        ? renderMessageAction('重新生成', 'retry', `data-chat-regenerate-message ${attributes}`, mutationDisabled || options.canRegenerate === false)
        : '';

  return `
    <article class="pet-chat-message pet-chat-message--${message.role}${message.errorKind ? ' pet-chat-message--error' : ''}${editing ? ' pet-chat-message--editing' : ''}" data-chat-message="${message.role}" data-chat-message-id="${escapedMessageId}" aria-label="${message.role === 'user' ? '你的消息' : `${escapeHtml(companionIdentity.name)}的消息`}"${message.errorKind ? ` data-chat-message-error="${escapeHtml(message.errorKind)}"` : ''}>
      <div class="pet-chat-message__stack">
        <div class="pet-chat-message__bubble pet-speech-bubble" data-pet-speech-bubble-side="${message.role === 'user' ? 'right' : 'left'}">
          ${renderMessageAttachments(message.attachments)}
        ${editing ? renderMessageEditor(editing) : `<div class="pet-chat-message__content">${renderPetChatMessageContent(message.text || (message.errorKind ? getPetChatErrorMessage(message.errorKind) : ''), { renderLocalFileLinks: message.role === 'pet' && message.metadata?.status !== 'streaming' })}</div>${renderMessageTerminalStatus(message.metadata)}`}
        </div>
        ${editing ? '' : options.afterBubbleHtml ?? ''}
        ${editing ? '' : `<div class="pet-chat-message__actions" role="group" aria-label="消息操作">
          ${renderMessageAction('复制消息', 'copy', `data-chat-copy-message ${attributes}`)}
          ${actionButton}
          ${canForkChatReply(message) && options.canFork !== false ? renderMessageAction('从这里创建分支', 'fork', `data-chat-fork-message ${attributes}`, options.busy) : ''}
        </div>`}
      </div>
    </article>
  `.trim();
}
