import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import type { AiChatErrorKind, AiChatEvent, AiChatFailedEvent, AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiChatMessage, AiChatMessagePart, AiChatStreamMessage } from '../ai/ai-gateway';
import type { AiConnectionModel } from '../ai/ai-settings-store';
import { resolveAiModelRoute } from '../ai/ai-model-routing';
import { getAiProvider } from '../ai/ai-provider-registry';
import type { AiSettingsSnapshot, AiSettingsStore } from '../ai/ai-settings-store';
import { createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import {
  appendChatImageAttachmentDrafts,
  CHAT_IMAGE_ATTACHMENT_ACCEPT,
  CHAT_IMAGE_ATTACHMENT_MAX_COUNT,
  formatChatAttachmentSize,
  type ChatImageAttachmentDraft,
} from './chat-attachment-draft';
import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import type { AppendActionEventInput, AppendMessageAttachmentInput, ConversationMessage, ConversationMessageAttachment, ConversationMessageMetadata, ConversationSession, ConversationSessionTitleSource, ConversationStore, MessageSearchResult, SessionSummary } from './conversation-store';
import {
  createAiChatPresenceFeedbackRouterState,
  routeAiChatPresenceFeedbackEvent,
  type AiChatPresenceFeedbackSignal,
} from './pet-chat-presence-feedback-router';
import {
  createAiChatRoundTraceId,
  defaultAiChatTraceStore,
  type AiChatTracePayloadSummary,
  type AiChatTraceStore,
  type AppendAiChatTraceInput,
} from './pet-chat-observability';
import {
	mountPetChatCompanionStage,
	type PetChatCompanionStageController,
	type PetChatCompanionStageSnapshot,
} from './pet-chat-companion-stage';
import {
	createPetChatCompanionRuntimeBridge,
	type PetChatCompanionRuntimeBridge,
} from './pet-chat-companion-stage-runtime-bridge';
import {
	isPetChatCompanionStageRequestPayload,
	PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT,
	type PetChatHandoffEmit,
	type PetChatHandoffListen,
} from '../shell/pet-chat-handoff';
import {
	isPetPresenceCommandPayload,
	PET_PRESENCE_COMMAND_EVENT,
} from '../shell/pet-presence-command';
import { getPetContextMenuGroups, type PetContextMenuActionId } from '../pet-app/pet-context-menu-actions';
import { closePetChatWindow } from '../shell/pet-chat-window';
import { openPetConsoleWindow } from '../shell/pet-console-window';
import { openPetLabWindow } from '../shell/pet-lab-window';
import { createPetWindowController } from '../shell/pet-window';
import {
	tauriPetVisibilityReasonController,
	type PetVisibilityReasonController,
} from '../shell/pet-visibility-reason';
import { resolvePetFeedbackTarget } from '../runtime/pet-feedback-target';
import type { ConversationTitleGenerator } from './conversation-title-generator';
import { listen as tauriListen, type UnlistenFn } from '@tauri-apps/api/event';

type PetChatMessageRole = 'pet' | 'user';

interface PetChatMessage {
  id: string;
  role: PetChatMessageRole;
  text: string;
  includeInAiHistory: boolean;
  createdAt: number;
  parentId?: string;
  errorKind?: AiChatErrorKind;
  metadata?: ConversationMessageMetadata;
  attachments?: ConversationMessageAttachment[];
}

interface PetChatSession {
	id: string;
	title?: string;
	titleSource?: ConversationSessionTitleSource;
	titleGeneratedAt?: string;
	titleGenerationModelId?: string;
	titleGenerationErrorCode?: string;
	messages: PetChatMessage[];
	createdAt: number;
	updatedAt: number;
	currentMessageId?: string;
	previewText?: string;
	messageCount?: number;
	isHydrated?: boolean;
}

export type PetChatRouteCapability = 'pet-actions' | 'text-only';
type PetChatRoutingMenuKind = 'model';
type PetChatHistoryLoadStatus = 'idle' | 'loading' | 'ready' | 'failed';
type PetChatSessionSearchStatus = 'idle' | 'loading' | 'ready' | 'failed';

type PetChatRuntimeStatusKind =
  | 'connected'
  | 'mock'
  | 'text-only'
  | 'thinking'
  | 'streaming'
  | 'emotion'
  | 'action'
  | 'error';

interface PetChatRuntimeStatus {
  kind: PetChatRuntimeStatusKind;
  label: string;
  detail: string;
}

export interface PetChatResponderInput {
  messages: readonly AiChatStreamMessage[];
  conversationId?: string;
  messageId?: string;
  traceId?: string;
  appendTrace?: (input: AppendAiChatTraceInput) => void;
}

export type PetChatResponder = (input: PetChatResponderInput) => AsyncIterable<AiChatEvent>;
export type PetChatResponderFactory = (aiSettings: AiSettingsSnapshot) => Promise<PetChatResponder>;

export interface PetChatCompanionIdentity {
  name?: string;
  avatarSrc?: string;
}

export interface MountPetChatAppOptions {
  respond?: PetChatResponder;
  createResponder?: PetChatResponderFactory;
  aiSettingsStore?: AiSettingsStore;
  routeCapability?: PetChatRouteCapability;
  modelLabel?: string;
  companionIdentity?: PetChatCompanionIdentity;
  onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
  onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void;
  onPresenceFeedback?: (event: AiChatPresenceFeedbackSignal) => void;
  conversationStore?: ConversationStore;
  titleGenerator?: ConversationTitleGenerator;
  attachmentStorage?: ChatAttachmentStorageDriver;
	traceStore?: AiChatTraceStore;
	companionStageSnapshot?: PetChatCompanionStageSnapshot;
	companionStageEmit?: PetChatHandoffEmit;
	companionStageRequestListen?: PetChatHandoffListen;
	presenceCommandListen?: PetChatHandoffListen;
	visibilityReasonController?: PetVisibilityReasonController;
}

const SIMULATED_REPLY_DELAY_MS = 650;
const SIMULATED_REPLY = '我听到啦。等接上模型后，我就能更认真地陪你聊天了。';

const IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE = '当前模型还不能看图，图片会保留在草稿里；换成支持视觉的模型后再发送。';
const IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE = '图片保存失败，草稿还在；请稍后再试一次。';

const ERROR_MESSAGES: Record<AiChatErrorKind, string> = {
  'missing-credential': '需要先补充本机 AI 连接设置，然后我就能继续陪你聊天。',
  'invalid-credential': '当前 AI 连接设置没有通过验证，请检查后再试。',
  'provider-unavailable': '现在暂时连不上 AI 服务，稍后再试一次吧。',
  'model-unavailable': '当前模型暂时不可用，可以换一个模型后再试。',
  'rate-limited': 'AI 服务现在有点忙，请稍等一会儿再发消息。',
  'request-timeout': '这次 AI 回复等太久了，请稍后再试。',
  'unsupported-capability': '当前模型还不支持这类聊天请求。',
  unknown: 'AI 聊天遇到未知问题，请稍后再试。',
};

const EMOTION_LABELS: Record<AiPetEmotionSuggestedEvent['emotion'], string> = {
  happy: '开心',
  sad: '低落',
  shy: '害羞',
  confused: '困惑',
  sleepy: '困了',
  neutral: '平静',
};

interface ResolvedPetChatCompanionIdentity {
  name: string;
  avatarSrc: string;
}

function resolveCompanionIdentity(input: PetChatCompanionIdentity | undefined): ResolvedPetChatCompanionIdentity {
  const defaultPersona = createDefaultPetAiPersona();
  const name = input?.name?.trim() || defaultPersona.identity.name || '当前桌宠';
  const avatarSrc = input?.avatarSrc?.trim() || defaultPersona.identity.avatarSrc || '';

  return { name, avatarSrc };
}

function getPetActionIntentLabel(event: AiPetActionSuggestedEvent): string {
  return event.intent.actionToken ?? event.intent.emotion ?? event.intent.fallbackEmotion ?? '动作';
}

function isComposingInputText(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

function getIdleRuntimeStatus({
  respond,
  createResponder,
  routeCapability,
}: {
  respond: PetChatResponder | undefined;
  createResponder: PetChatResponderFactory | undefined;
  routeCapability: PetChatRouteCapability;
}): PetChatRuntimeStatus {
  if (!respond && !createResponder) {
    return {
      kind: 'mock',
      label: '本地模拟',
      detail: '当前没有连接模型；聊天窗口只展示本地交互预览。',
    };
  }

  if (routeCapability === 'text-only') {
    return {
      kind: 'text-only',
      label: '仅文本聊天',
      detail: '当前连接不会触发桌宠表情或动作；基础聊天仍可正常使用。',
    };
  }

  return {
    kind: 'connected',
    label: 'AI 连接',
    detail: '当前连接可回复文本，也可以建议桌宠动作。',
  };
}

function dedupeStrings(values: readonly string[]): string[] {
  return values.reduce<string[]>((deduped, value) => {
    const trimmed = value.trim();

    if (trimmed && !deduped.includes(trimmed)) {
      deduped.push(trimmed);
    }

    return deduped;
  }, []);
}

function resolveCurrentAiSettings(aiSettingsStore: AiSettingsStore | undefined): AiSettingsSnapshot | undefined {
  return aiSettingsStore?.getSnapshot();
}

function getRouteCapabilityFromSettings(aiSettings: AiSettingsSnapshot | undefined, fallback: PetChatRouteCapability): PetChatRouteCapability {
  if (!aiSettings) {
    return fallback;
  }

  const route = resolveAiModelRoute(aiSettings.providerId, aiSettings.modelId, aiSettings.apiFormat);

  return route.toolCalls ? 'pet-actions' : 'text-only';
}

function getModelSwitchOptions(aiSettingsStore: AiSettingsStore, currentSettings: AiSettingsSnapshot): string[] {
  const provider = getAiProvider(currentSettings.providerId);
  const recommendedByFormat = currentSettings.apiFormat
    ? provider.recommendedModelIdsByApiFormat?.[currentSettings.apiFormat] ?? []
    : provider.recommendedModelIdsByApiFormat?.[provider.defaultApiFormat] ?? [];

  return dedupeStrings([
    currentSettings.modelId,
    ...aiSettingsStore
      .getConfigurations()
      .filter((configuration) => configuration.providerId === currentSettings.providerId)
      .map((configuration) => configuration.modelId),
    ...recommendedByFormat,
    ...provider.recommendedModelIds,
  ]);
}

function getActiveConnectionModel(aiSettingsStore: AiSettingsStore | undefined, aiSettings: AiSettingsSnapshot | undefined): AiConnectionModel | undefined {
  if (!aiSettingsStore || !aiSettings) {
    return undefined;
  }

  const activeConfigurationId = aiSettingsStore.getActiveConfigurationId();
  const configurations = aiSettingsStore.getConfigurations();
  const activeConfiguration = activeConfigurationId
    ? configurations.find((configuration) => configuration.id === activeConfigurationId)
    : undefined;
  const configuration = activeConfiguration
    ?? configurations.find((candidate) => (
      candidate.providerId === aiSettings.providerId
      && candidate.modelId === aiSettings.modelId
      && candidate.apiFormat === aiSettings.apiFormat
    ));

  return configuration?.models.find((model) => model.enabled && model.id === aiSettings.modelId);
}

function getRouteVisionCapabilityFromSettings(aiSettingsStore: AiSettingsStore | undefined, aiSettings: AiSettingsSnapshot | undefined): boolean {
  if (!aiSettings) {
    return false;
  }

  const activeModel = getActiveConnectionModel(aiSettingsStore, aiSettings);
  return resolveAiModelRoute({
    providerId: aiSettings.providerId,
    modelId: aiSettings.modelId,
    apiFormat: aiSettings.apiFormat,
    model: activeModel,
  }).vision;
}

function getAttachmentErrorMessage(errors: readonly { message: string }[]): string | undefined {
  return errors[0]?.message;
}

function renderAttachmentDrafts(attachments: readonly ChatImageAttachmentDraft[]): string {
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

function renderRoutingMenu({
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

function renderCompanionStageStatus(connectionSummary: string): string {
	const parts = connectionSummary
		.split(/\s+·\s+/u)
		.map((part) => part.trim())
		.filter(Boolean);
	const primary = parts[0] ?? connectionSummary;
	const secondary = parts.slice(1).join(' · ');

	return `
		<div class="pet-chat-companion-stage__status-card" data-chat-companion-stage-summary aria-label="桌宠状态">
			<div class="pet-chat-companion-stage__status-row">
				<span class="pet-chat-companion-stage__status-label">连接</span>
				<span class="pet-chat-companion-stage__status-value">${escapeHtml(primary)}</span>
			</div>
			${secondary ? `
				<div class="pet-chat-companion-stage__status-row">
					<span class="pet-chat-companion-stage__status-label">能力</span>
					<span class="pet-chat-companion-stage__status-value">${escapeHtml(secondary)}</span>
				</div>
			`.trim() : ''}
		</div>
	`.trim();
}

function renderCompanionStageShell({
	isEnabled,
	isFolded,
	companionIdentity,
	companionName,
	connectionSummary,
}: {
  isEnabled: boolean;
	isFolded: boolean;
	companionIdentity: ResolvedPetChatCompanionIdentity;
	companionName: string;
	connectionSummary: string;
}): string {
  return `
    <aside class="pet-chat-companion-stage" data-chat-companion-stage data-chat-companion-stage-enabled="${isEnabled ? 'true' : 'false'}" data-chat-companion-stage-folded="${isFolded ? 'true' : 'false'}" aria-label="聊天桌宠舞台" aria-hidden="${isFolded ? 'true' : 'false'}"${isFolded ? ' inert' : ''}>
      <div class="pet-chat-companion-stage__top" data-chat-companion-stage-identity data-tauri-drag-region>
        <div class="pet-chat-companion-stage__identity">
          ${renderCompanionAvatar('pet-chat-companion-stage__avatar', companionIdentity)}
          <h2 class="pet-chat-companion-stage__name" data-chat-companion-stage-name>${escapeHtml(companionName)}</h2>
        </div>
        ${renderCompanionStageStatus(connectionSummary)}
      </div>
      <div class="pet-chat-companion-stage__runtime" data-chat-companion-stage-runtime></div>
      <div class="pet-chat-companion-stage__floor" aria-hidden="true"></div>
    </aside>
  `.trim();
}

function isAiChatErrorKind(value: string | undefined): value is AiChatErrorKind {
  return Boolean(value && value in ERROR_MESSAGES);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCodeBlock(code: string): string {
  const normalizedCode = code.replace(/\n$/, '');

  return `<div class="pet-chat-code-block"><button class="pet-ui-pill-action pet-chat-code-block__copy" data-chat-copy-code type="button" data-chat-copy-text="${escapeHtml(normalizedCode)}">复制代码</button><pre><code>${escapeHtml(normalizedCode)}</code></pre></div>`;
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

function getMessageActionLabel(message: PetChatMessage): string {
  if (message.role === 'user') {
    return '编辑消息';
  }

  if (message.errorKind) {
    return '重试';
  }

  return message.includeInAiHistory ? '重新生成' : '复制消息';
}

interface PetChatBranchState {
  branchIndex: number;
  branchCount: number;
}

interface PetChatContextMenuPosition {
	x: number;
	y: number;
}

function renderCompanionAvatar(className: string, companionIdentity: ResolvedPetChatCompanionIdentity): string {
  const escapedAvatarSrc = escapeHtml(companionIdentity.avatarSrc);
  const fallbackLabel = escapeHtml(companionIdentity.name.slice(0, 1) || '宠');

  return `
    <div class="${className}" aria-hidden="true" data-chat-companion-avatar>
      ${escapedAvatarSrc ? `<img src="${escapedAvatarSrc}" alt="" draggable="false" />` : ''}
      <span class="pet-chat-avatar__fallback">${fallbackLabel}</span>
    </div>
  `.trim();
}

function renderMessageAvatar(message: PetChatMessage, companionIdentity: ResolvedPetChatCompanionIdentity): string {
  if (message.role === 'user') {
    return '<div class="pet-chat-message__avatar pet-chat-message__avatar--user" aria-hidden="true">你</div>';
  }

  return renderCompanionAvatar('pet-chat-message__avatar pet-chat-message__avatar--pet', companionIdentity);
}

function renderMessage(message: PetChatMessage, companionIdentity: ResolvedPetChatCompanionIdentity, branchState?: PetChatBranchState): string {
  const escapedMessageId = escapeHtml(message.id);
  const actionButton = message.role === 'user'
    ? `<button class="pet-ui-pill-action pet-chat-message__action" data-chat-edit-message data-chat-message-id="${escapedMessageId}" type="button">编辑</button>`
    : message.errorKind
      ? `<button class="pet-ui-pill-action pet-chat-message__action" data-chat-retry-message data-chat-message-id="${escapedMessageId}" type="button">重试</button>`
      : message.includeInAiHistory
        ? `<button class="pet-ui-pill-action pet-chat-message__action" data-chat-regenerate-message data-chat-message-id="${escapedMessageId}" type="button">重新生成</button>`
        : '';

  return `
    <article class="pet-chat-message pet-chat-message--${message.role}${message.errorKind ? ' pet-chat-message--error' : ''}" data-chat-message="${message.role}" data-chat-message-id="${escapedMessageId}"${message.errorKind ? ` data-chat-message-error="${escapeHtml(message.errorKind)}"` : ''}>
      ${renderMessageAvatar(message, companionIdentity)}
      <div class="pet-chat-message__stack">
        <div class="pet-chat-message__bubble">
          ${renderMessageAttachments(message.attachments)}
          <div class="pet-chat-message__content">${renderMarkdownBlock(message.text)}</div>
        </div>
        <div class="pet-chat-message__actions" aria-label="${escapeHtml(getMessageActionLabel(message))}">
          <button class="pet-ui-pill-action pet-chat-message__action" data-chat-copy-message data-chat-message-id="${escapedMessageId}" type="button">复制</button>
          ${actionButton}
        </div>
        ${branchState && branchState.branchCount > 1 ? `
          <div class="pet-chat-message__branches" data-chat-branch-switcher data-chat-message-id="${escapedMessageId}">
            <button class="pet-ui-branch-button pet-chat-message__branch" data-chat-branch-previous data-chat-message-id="${escapedMessageId}" type="button"${branchState.branchIndex <= 0 ? ' disabled' : ''} aria-label="上一条分支">‹</button>
            <span>${branchState.branchIndex + 1} / ${branchState.branchCount}</span>
            <button class="pet-ui-branch-button pet-chat-message__branch" data-chat-branch-next data-chat-message-id="${escapedMessageId}" type="button"${branchState.branchIndex >= branchState.branchCount - 1 ? ' disabled' : ''} aria-label="下一条分支">›</button>
          </div>
        ` : ''}
      </div>
    </article>
  `.trim();
}

function createSequentialId(prefix: string, value: number): string {
  return `${prefix}-${value}`;
}

function readSequentialIdNumber(prefix: string, value: string): number | undefined {
  if (!value.startsWith(`${prefix}-`)) {
    return undefined;
  }

  const numericPart = Number(value.slice(prefix.length + 1));

  return Number.isInteger(numericPart) && numericPart > 0 ? numericPart : undefined;
}

function findNextSequentialId(prefix: string, values: readonly string[]): number {
  const highest = values.reduce((currentHighest, value) => {
    const numericPart = readSequentialIdNumber(prefix, value);

    return numericPart && numericPart > currentHighest ? numericPart : currentHighest;
  }, 0);

	return highest + 1;
}

function normalizeSessionTitleText(value: string): string {
	return value.trim().replace(/\s+/g, ' ');
}

function truncateSessionTitle(value: string, maxLength = 18): string {
	return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

function deriveFallbackSessionTitleFromFirstUserMessage(message: PetChatMessage): string {
	const text = normalizeSessionTitleText(message.text);
	if (text && text !== '请看看这张图片。') {
		return truncateSessionTitle(text);
	}

	if (message.attachments && message.attachments.length > 0) {
		return '图片对话';
	}

	return '未命名会话';
}

function getPersistedSessionTitle(session: PetChatSession): string {
	const customTitle = session.title?.trim();
	if (customTitle) {
		return customTitle;
	}

	const firstUserMessage = session.messages.find((message) => message.role === 'user');

	if (!firstUserMessage) {
    return '未命名会话';
  }

  return deriveFallbackSessionTitleFromFirstUserMessage(firstUserMessage);
}

function toPersistedDate(value: number): string {
  return new Date(value).toISOString();
}

function fromPersistedDate(value: string): number {
  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp) ? timestamp : Date.now();
}

function hydrateConversationSession(session: ConversationSession): PetChatSession {
	return {
		id: session.id,
		title: session.title,
		titleSource: session.titleSource,
		titleGeneratedAt: session.titleGeneratedAt,
		titleGenerationModelId: session.titleGenerationModelId,
		titleGenerationErrorCode: session.titleGenerationErrorCode,
		createdAt: fromPersistedDate(session.createdAt),
		updatedAt: fromPersistedDate(session.updatedAt),
		currentMessageId: session.currentMessageId,
		messageCount: session.messages.length,
		isHydrated: true,
		messages: session.messages.map((message) => ({
			id: message.id,
			role: message.role === 'user' ? 'user' : 'pet',
			text: message.content,
			includeInAiHistory: message.includeInAiHistory,
			createdAt: fromPersistedDate(message.createdAt),
			parentId: message.parentId,
			errorKind: isAiChatErrorKind(message.metadata?.errorCode) ? message.metadata.errorCode : undefined,
			metadata: message.metadata,
			attachments: message.attachments?.map((attachment) => ({ ...attachment })),
		})),
	};
}

function hydrateConversationSessionSummary(summary: SessionSummary): PetChatSession {
	const session: PetChatSession = {
		id: summary.id,
		title: summary.title,
		titleSource: summary.titleSource,
		titleGeneratedAt: summary.titleGeneratedAt,
		titleGenerationModelId: summary.titleGenerationModelId,
		titleGenerationErrorCode: summary.titleGenerationErrorCode,
		createdAt: fromPersistedDate(summary.createdAt),
		updatedAt: fromPersistedDate(summary.updatedAt),
		currentMessageId: summary.currentMessageId,
		messages: [],
		messageCount: summary.messageCount,
		isHydrated: summary.messageCount === 0,
	};

	if (summary.preview) {
		session.previewText = summary.preview;
	}

	return session;
}

function toConversationRole(message: PetChatMessage): ConversationMessage['role'] {
	return message.role === 'user' ? 'user' : 'assistant';
}

function createMessagePersistenceMetadata(
	message: PetChatMessage,
): ConversationMessageMetadata | undefined {
	const metadata: ConversationMessageMetadata = {
		...message.metadata,
	};

	if (message.errorKind) {
		metadata.errorCode = message.errorKind;
	}

	return Object.keys(metadata).length > 0 ? metadata : undefined;
}

function getSessionTitle(session: PetChatSession, activeSessionId: string): string {
	const customTitle = session.title?.trim();
	if (customTitle) {
		return customTitle;
	}

	const firstUserMessage = session.messages.find((message) => message.role === 'user');
	if (!firstUserMessage) {
		return session.id === activeSessionId ? '当前会话' : '未命名会话';
  }

  return deriveFallbackSessionTitleFromFirstUserMessage(firstUserMessage);
}

function getSessionPreview(session: PetChatSession): string {
  if (session.messages.length === 0 && session.previewText) {
    return `宠：${session.previewText.length > 24 ? `${session.previewText.slice(0, 24)}…` : session.previewText}`;
  }

  const latestMessage = session.messages[session.messages.length - 1];
  if (!latestMessage) {
    return '还没有消息';
  }

  const speaker = latestMessage.role === 'user' ? '你' : '宠';
  const text = latestMessage.text.length > 24 ? `${latestMessage.text.slice(0, 24)}…` : latestMessage.text;
  return `${speaker}：${text}`;
}

function normalizeSessionSearch(value: string): string {
	return value.trim().toLocaleLowerCase();
}

function getSessionSearchText(session: PetChatSession, activeSessionId: string): string {
	return [
		getSessionTitle(session, activeSessionId),
		getSessionPreview(session),
		session.previewText ?? '',
		...session.messages.map((message) => message.text),
	]
		.join('\n')
		.toLocaleLowerCase();
}

function renderSessionRow(
	session: PetChatSession,
	activeSessionId: string,
	openMenuSessionId: string | undefined,
	searchPreview?: string,
): string {
	const title = getSessionTitle(session, activeSessionId);
	const isActive = session.id === activeSessionId;
	const isMenuOpen = session.id === openMenuSessionId;
	const escapedSessionId = escapeHtml(session.id);
	const menuId = `pet-chat-session-menu-${escapedSessionId}`;
	const searchPreviewText = searchPreview
		? searchPreview.length > 28 ? `${searchPreview.slice(0, 28)}…` : searchPreview
		: undefined;

	return `
		<div class="pet-chat-history__item" data-chat-session-item data-chat-session-active="${isActive ? 'true' : 'false'}">
			<button class="pet-ui-sidebar-row pet-chat-history__row" data-chat-session-row data-chat-session-id="${escapedSessionId}" type="button" aria-haspopup="menu" aria-expanded="${isMenuOpen ? 'true' : 'false'}" aria-controls="${menuId}"${isActive ? ' aria-current="page"' : ''}>
				<span class="pet-chat-history__row-copy">
					<strong>${escapeHtml(title)}</strong>
					${searchPreviewText ? `<small data-chat-session-search-preview>搜：${escapeHtml(searchPreviewText)}</small>` : ''}
				</span>
			</button>
		</div>
  `.trim();
}

function renderSessionContextMenu(session: PetChatSession | undefined, position: PetChatContextMenuPosition | undefined): string {
	if (!session || !position) {
		return '';
	}

	const escapedSessionId = escapeHtml(session.id);
	const menuId = `pet-chat-session-menu-${escapedSessionId}`;
	const x = Math.round(position.x);
	const y = Math.round(position.y);

	return `
		<div id="${menuId}" class="pet-chat-history__menu pet-context-menu" data-chat-session-menu data-chat-session-id="${escapedSessionId}" role="menu" style="--pet-chat-history-menu-x: ${x}px; --pet-chat-history-menu-y: ${y}px;">
			<div class="pet-context-menu__group">
				<button class="pet-context-menu__action" data-chat-session-rename data-chat-session-id="${escapedSessionId}" type="button" role="menuitem">重命名</button>
				<div class="pet-context-menu__separator" role="separator"></div>
				<button class="pet-context-menu__action" data-chat-session-delete data-chat-session-id="${escapedSessionId}" data-destructive="true" type="button" role="menuitem">删除</button>
			</div>
		</div>
	`.trim();
}

function renderCompanionContextMenu(position: PetChatContextMenuPosition | undefined, isFolded: boolean): string {
	if (!position) {
		return '';
	}

	const x = Math.round(position.x);
	const y = Math.round(position.y);
	const groups = getPetContextMenuGroups('chatDocked', { chatPresenceFolded: isFolded });

	return `
		<div class="pet-chat-companion-menu pet-context-menu" data-chat-companion-menu role="menu" style="--pet-chat-history-menu-x: ${x}px; --pet-chat-history-menu-y: ${y}px;">
			${groups.map((group, index) => `
				${index > 0 ? '<div class="pet-context-menu__separator" role="separator"></div>' : ''}
				<div class="pet-context-menu__group${group.kind === 'danger' ? ' pet-context-menu__group--danger' : ''}" role="group" aria-label="${escapeHtml(group.label)}">
					${group.actions.map((action) => `<button class="pet-context-menu__action" data-chat-companion-action="${escapeHtml(action.id)}" ${action.destructive ? 'data-destructive="true" ' : ''}type="button" role="menuitem">${escapeHtml(action.label)}</button>`).join('')}
				</div>
			`.trim()).join('')}
		</div>
	`.trim();
}

function renderRenameDialog(session: PetChatSession | undefined, activeSessionId: string, renameDraft: string): string {
	if (!session) {
		return '';
	}

	const title = renameDraft || getSessionTitle(session, activeSessionId);

	return `
		<div class="pet-chat-dialog" data-chat-rename-dialog>
			<div class="pet-chat-dialog__scrim" data-chat-rename-cancel></div>
			<form class="pet-chat-dialog__panel" data-chat-rename-form role="dialog" aria-modal="true" aria-labelledby="pet-chat-rename-title">
				<div class="pet-chat-dialog__copy">
					<p class="pet-chat-dialog__eyebrow">RENAME</p>
					<h3 id="pet-chat-rename-title">重命名对话</h3>
					<p>给这段陪伴记录起一个更好找的名字，不会改动已有聊天消息。</p>
				</div>
				<label class="pet-chat-dialog__field">
					<span>对话名称</span>
					<input class="pet-chat-dialog__input" data-chat-rename-input name="title" value="${escapeHtml(title)}" maxlength="60" autocomplete="off" />
				</label>
				<div class="pet-chat-dialog__actions">
					<button class="pet-ui-button pet-chat-dialog__button" data-chat-rename-cancel type="button">取消</button>
					<button class="pet-ui-button pet-ui-button--primary pet-chat-dialog__button pet-chat-dialog__button--primary" data-chat-rename-save type="submit">保存</button>
				</div>
			</form>
		</div>
	`.trim();
}

function renderDeleteDialog(session: PetChatSession | undefined, activeSessionId: string): string {
	if (!session) {
		return '';
	}

	return `
		<div class="pet-chat-dialog" data-chat-delete-dialog>
			<div class="pet-chat-dialog__scrim" data-chat-delete-cancel></div>
			<section class="pet-chat-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="pet-chat-delete-title" tabindex="-1">
				<div class="pet-chat-dialog__copy">
					<p class="pet-chat-dialog__eyebrow">DELETE</p>
					<h3 id="pet-chat-delete-title">删除“${escapeHtml(getSessionTitle(session, activeSessionId))}”？</h3>
					<p>这会永久删除该对话的本地聊天记录。删除后会自动切换到最近一段对话；如果没有剩余对话，会创建一段新的空白对话。</p>
				</div>
				<div class="pet-chat-dialog__actions">
					<button class="pet-ui-button pet-chat-dialog__button" data-chat-delete-cancel type="button">取消</button>
					<button class="pet-ui-button pet-ui-button--danger pet-chat-dialog__button pet-chat-dialog__button--danger" data-chat-delete-confirm type="button">删除对话</button>
				</div>
			</section>
		</div>
	`.trim();
}

export function mountPetChatApp(root: HTMLElement, options: MountPetChatAppOptions = {}): void {
  let nextMessageId = 1;
  let nextSessionId = 1;
  let nextAttachmentId = 1;
	let thinkingSessionId: string | undefined;
	let openMenuSessionId: string | undefined;
	let openMenuPosition: PetChatContextMenuPosition | undefined;
	let renameSessionId: string | undefined;
	let renameDraft = '';
	let deleteSessionId: string | undefined;
	let activeSessionId = '';
  let draftText = '';
  let attachmentDrafts: ChatImageAttachmentDraft[] = [];
  let attachmentDraftNotice: string | undefined;
  let isSavingAttachments = false;
	let editingMessageId: string | undefined;
	let sessionSearchQuery = '';
	let isSidebarCollapsed = false;
	let isSessionSearchOpen = false;
	let sessionSearchStatus: PetChatSessionSearchStatus = 'idle';
	let sessionSearchRequestId = 0;
	let sessionSearchResults: MessageSearchResult[] = [];
	let companionStageController: PetChatCompanionStageController | null = null;
	let companionRuntimeBridge: PetChatCompanionRuntimeBridge | null = null;
	let companionStageMountKey = '';
	let companionStageHost: HTMLElement | null = null;
	let companionStageMountPromise: Promise<void> | null = null;
	let companionStageMountInFlightPromise: Promise<PetChatCompanionStageController | null> | null = null;
	let companionStageMountInFlightKey = '';
	let companionStageMountInFlightHost: HTMLElement | null = null;
	let companionStageRequestUnlisten: UnlistenFn | null = null;
	let companionStageRequestListenPromise: Promise<void> | null = null;
	let presenceCommandUnlisten: UnlistenFn | null = null;
	let presenceCommandListenPromise: Promise<void> | null = null;
	let isCompanionPresenceFolded = false;
	let openCompanionMenuPosition: PetChatContextMenuPosition | undefined;
  let openRoutingMenu: PetChatRoutingMenuKind | undefined;
  const respond = options.respond;
  const createResponder = options.createResponder;
  const aiSettingsStore = options.aiSettingsStore;
  const fallbackRouteCapability: PetChatRouteCapability = options.routeCapability ?? ((respond || createResponder) ? 'pet-actions' : 'text-only');
  const conversationStore = options.conversationStore;
  const titleGenerator = options.titleGenerator;
  const attachmentStorage = options.attachmentStorage;
  const traceStore = options.traceStore ?? defaultAiChatTraceStore;
	const visibilityReasonController =
		options.visibilityReasonController ?? tauriPetVisibilityReasonController;
  const companionIdentity = resolveCompanionIdentity(options.companionIdentity);
  let runtimeStatus: PetChatRuntimeStatus = getIdleRuntimeStatus({
    respond,
    createResponder,
    routeCapability: getActiveRouteCapability(),
  });
  const sessions: PetChatSession[] = [];
  let persistenceQueue: Promise<void> = Promise.resolve();
  let presenceFeedbackState = createAiChatPresenceFeedbackRouterState();
  let hasLocalConversationChanges = false;
  let historyLoadStatus: PetChatHistoryLoadStatus = conversationStore ? 'loading' : 'idle';
  const persistedSessionIds = new Set(sessions.map((session) => session.id));

  function queuePersist(operation: () => Promise<void>): void {
    if (!conversationStore) {
      return;
    }

    persistenceQueue = persistenceQueue
      .then(operation)
      .catch(() => {
        // Conversation persistence is recoverable. The in-memory chat state remains
        // authoritative for the current window even if the async backing store fails.
      });
  }

  function persistActiveSession(): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(() => store.setActiveSession({ sessionId: activeSessionId || undefined }));
  }

  function persistSessionCreated(session: PetChatSession): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(async () => {
      await store.createSession({
        id: session.id,
        title: getPersistedSessionTitle(session),
        titleSource: session.titleSource ?? 'default',
        createdAt: toPersistedDate(session.createdAt),
      });
      persistedSessionIds.add(session.id);
      await store.setActiveSession({ sessionId: session.id });
    });
  }

  function persistSessionRenamed(session: PetChatSession): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(() => store.renameSession({
      sessionId: session.id,
      title: getPersistedSessionTitle(session),
      updatedAt: toPersistedDate(session.updatedAt),
    }));
  }

  function persistSessionDeleted(deletedSessionId: string): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(async () => {
      await store.deleteSession({ sessionId: deletedSessionId });
      await attachmentStorage?.deleteSessionAttachments(deletedSessionId).catch(() => undefined);
      persistedSessionIds.delete(deletedSessionId);
      await store.setActiveSession({ sessionId: activeSessionId || undefined });
    });
  }

  function persistMessageAppended(session: PetChatSession, message: PetChatMessage): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(async () => {
      if (!persistedSessionIds.has(session.id)) {
        await store.createSession({
          id: session.id,
          title: getPersistedSessionTitle(session),
          titleSource: session.titleSource ?? 'default',
          createdAt: toPersistedDate(session.createdAt),
        });
        persistedSessionIds.add(session.id);
      }

      await store.appendMessage({
        id: message.id,
        sessionId: session.id,
        parentId: message.parentId,
        role: toConversationRole(message),
        content: message.text,
        includeInAiHistory: message.includeInAiHistory,
        createdAt: toPersistedDate(message.createdAt),
        metadata: createMessagePersistenceMetadata(message),
        attachments: message.attachments?.map(toAppendMessageAttachmentInput),
      });
    });
  }

  function persistSessionFallbackTitle(session: PetChatSession, expectedUpdatedAt: number): void {
    const store = conversationStore;
    if (!store || session.titleSource !== 'first-user-message') {
      return;
    }

    hasLocalConversationChanges = true;
    const title = getPersistedSessionTitle(session);
    queuePersist(async () => {
      if (!persistedSessionIds.has(session.id)) {
        await store.createSession({
          id: session.id,
          title,
          titleSource: 'first-user-message',
          createdAt: toPersistedDate(session.createdAt),
        });
        persistedSessionIds.add(session.id);
      }

      await store.updateSessionTitle({
        sessionId: session.id,
        title,
        titleSource: 'first-user-message',
        expectedTitleSources: ['default', 'first-user-message'],
        expectedUpdatedAt: toPersistedDate(expectedUpdatedAt),
        updatedAt: toPersistedDate(session.updatedAt),
      });
    });
  }

  function persistGeneratedSessionTitle({
    session,
    title,
    modelId,
    expectedUpdatedAt,
  }: {
    session: PetChatSession;
    title: string;
    modelId: string;
    expectedUpdatedAt: number;
  }): void {
    const store = conversationStore;
    if (!store || session.titleSource !== 'ai-generated') {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(async () => {
      const result = await store.updateSessionTitle({
        sessionId: session.id,
        title,
        titleSource: 'ai-generated',
        titleGeneratedAt: session.titleGeneratedAt,
        titleGenerationModelId: modelId,
        expectedTitleSources: ['first-user-message'],
        expectedUpdatedAt: toPersistedDate(expectedUpdatedAt),
        updatedAt: toPersistedDate(session.updatedAt),
      });

      if (!result.applied && result.session) {
        const currentSession = getSessionById(session.id);
        if (currentSession) {
          currentSession.title = result.session.title;
          currentSession.titleSource = result.session.titleSource;
          currentSession.titleGeneratedAt = result.session.titleGeneratedAt;
          currentSession.titleGenerationModelId = result.session.titleGenerationModelId;
          currentSession.titleGenerationErrorCode = result.session.titleGenerationErrorCode;
          currentSession.updatedAt = fromPersistedDate(result.session.updatedAt);
        }
      }
    });
  }

  function persistSessionTitleGenerationFailure({
    session,
    errorCode,
    modelId,
    expectedUpdatedAt,
  }: {
    session: PetChatSession;
    errorCode: string;
    modelId?: string;
    expectedUpdatedAt: number;
  }): void {
    const store = conversationStore;
    if (!store || session.titleSource !== 'first-user-message') {
      return;
    }

    hasLocalConversationChanges = true;
    const title = getPersistedSessionTitle(session);
    queuePersist(() => store.updateSessionTitle({
      sessionId: session.id,
      title,
      titleSource: 'first-user-message',
      titleGenerationErrorCode: errorCode,
      titleGenerationModelId: modelId,
      expectedTitleSources: ['first-user-message'],
      expectedUpdatedAt: toPersistedDate(expectedUpdatedAt),
      updatedAt: toPersistedDate(session.updatedAt),
    }).then(() => undefined));
  }

  function markSessionMessageAppended(session: PetChatSession): void {
    session.currentMessageId = session.messages[session.messages.length - 1]?.id;
    session.updatedAt = Date.now();
    session.messageCount = session.messages.length;
    session.previewText = session.messages[session.messages.length - 1]?.text;
    session.isHydrated = true;
  }

  function maybeApplyFirstUserMessageFallbackTitle(session: PetChatSession, message: PetChatMessage): void {
    if (message.role !== 'user' || session.titleSource !== 'default') {
      return;
    }

    const firstUserMessage = session.messages.find((candidate) => candidate.role === 'user');
    if (firstUserMessage?.id !== message.id) {
      return;
    }

    session.title = deriveFallbackSessionTitleFromFirstUserMessage(message);
    session.titleSource = 'first-user-message';
    session.titleGeneratedAt = undefined;
    session.titleGenerationModelId = undefined;
    session.titleGenerationErrorCode = undefined;
    persistSessionFallbackTitle(session, message.createdAt);
  }

  function getFirstUserMessage(session: PetChatSession): PetChatMessage | undefined {
    return session.messages.find((message) => message.role === 'user');
  }

  function canGenerateTitleForCompletedReply(session: PetChatSession, assistantMessage: PetChatMessage | undefined): boolean {
    return Boolean(
      titleGenerator
      && assistantMessage
      && session.titleSource === 'first-user-message'
      && getFirstUserMessage(session)
      && session.messages.filter((message) => message.role === 'user').length === 1
      && session.messages.filter((message) => message.role === 'pet' && message.includeInAiHistory && !message.errorKind).length === 1
    );
  }

  function runConversationTitleTask(sessionId: string, assistantMessageId: string): void {
    const generator = titleGenerator;
    const session = getSessionById(sessionId);
    const assistantMessage = session?.messages.find((message) => message.id === assistantMessageId);
    const userMessage = session ? getFirstUserMessage(session) : undefined;

    if (!generator || !session || !assistantMessage || !userMessage) {
      return;
    }

    const expectedUpdatedAt = session.updatedAt;
    const fallbackTitle = getPersistedSessionTitle(session);

    void generator({
      sessionId: session.id,
      fallbackTitle,
      userMessage: {
        role: 'user',
        text: userMessage.text,
        attachments: userMessage.attachments,
      },
      assistantMessage: {
        role: 'assistant',
        text: assistantMessage.text,
        attachments: assistantMessage.attachments,
      },
    }).then((result) => {
      const currentSession = getSessionById(sessionId);
      if (!currentSession || currentSession.titleSource !== 'first-user-message' || currentSession.updatedAt !== expectedUpdatedAt) {
        return;
      }

      if (result.status !== 'generated') {
        if (result.status === 'failed') {
          currentSession.titleGenerationErrorCode = result.errorCode;
          currentSession.titleGenerationModelId = result.modelId;
          persistSessionTitleGenerationFailure({
            session: currentSession,
            errorCode: result.errorCode,
            modelId: result.modelId,
            expectedUpdatedAt,
          });
        }
        return;
      }

      currentSession.title = result.title;
      currentSession.titleSource = 'ai-generated';
      currentSession.titleGeneratedAt = toPersistedDate(Date.now());
      currentSession.titleGenerationModelId = result.modelId;
      currentSession.titleGenerationErrorCode = undefined;
      currentSession.updatedAt = Date.now();
      persistGeneratedSessionTitle({
        session: currentSession,
        title: result.title,
        modelId: result.modelId,
        expectedUpdatedAt,
      });
      render();
    }).catch(() => {
      // Title generation is a background enhancement and must not disturb chat.
    });
  }

  function toAppendMessageAttachmentInput(attachment: ConversationMessageAttachment): AppendMessageAttachmentInput {
    return {
      id: attachment.id,
      kind: attachment.kind,
      mediaType: attachment.mediaType,
      displayName: attachment.displayName,
      sizeBytes: attachment.sizeBytes,
      width: attachment.width,
      height: attachment.height,
      storageRef: attachment.storageRef,
      createdAt: attachment.createdAt,
    };
  }

  async function createMessageAttachmentsFromDrafts(
    drafts: readonly ChatImageAttachmentDraft[],
    sessionId: string,
    messageId: string,
    createdAt: number,
  ): Promise<ConversationMessageAttachment[] | undefined> {
    if (drafts.length === 0) {
      return undefined;
    }

    const createdAtText = toPersistedDate(createdAt);
    const attachments: ConversationMessageAttachment[] = [];

    for (const draft of drafts) {
      const persisted = attachmentStorage
        ? await attachmentStorage.writeImageAttachment({
            sessionId,
            attachmentId: draft.id,
            mediaType: draft.mediaType,
            dataUrl: draft.dataUrl,
          })
        : undefined;

      attachments.push({
        id: draft.id,
        sessionId,
        messageId,
        kind: 'image',
        mediaType: draft.mediaType,
        displayName: draft.name.trim() || '未命名图片',
        sizeBytes: draft.sizeBytes,
        width: draft.width,
        height: draft.height,
        storageRef: persisted?.storageRef ?? draft.dataUrl,
        dataUrl: draft.dataUrl,
        aiDataUrl: draft.dataUrl,
        createdAt: createdAtText,
      });
    }

    return attachments;
  }

  function persistMessageContent(session: PetChatSession, message: PetChatMessage): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(() => store.updateMessageContent({
      sessionId: session.id,
      messageId: message.id,
      content: message.text,
      updatedAt: toPersistedDate(session.updatedAt),
      metadata: createMessagePersistenceMetadata(message),
    }).then(() => undefined));
  }

  function persistCurrentMessage(session: PetChatSession): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(() => store.setCurrentMessage({
      sessionId: session.id,
      messageId: getCurrentMessageId(session),
      updatedAt: toPersistedDate(session.updatedAt),
    }));
  }

  function persistActionEvent(input: AppendActionEventInput): void {
    const store = conversationStore;
    if (!store) {
      return;
    }

    hasLocalConversationChanges = true;
    queuePersist(async () => {
      const session = sessions.find((candidate) => candidate.id === input.sessionId);
      if (session && !persistedSessionIds.has(session.id)) {
        await store.createSession({
          id: session.id,
          title: getPersistedSessionTitle(session),
          createdAt: toPersistedDate(session.createdAt),
        });
        persistedSessionIds.add(session.id);
      }

      await store.appendActionEvent(input);
    });
  }

  function persistEmotionSuggestion(
    session: PetChatSession,
    event: AiPetEmotionSuggestedEvent,
    assistantMessage: PetChatMessage | undefined,
  ): void {
    persistActionEvent({
      sessionId: session.id,
      messageId: assistantMessage?.id,
      eventKind: 'pet-emotion-suggested',
      emotion: event.emotion,
      status: 'suggested',
      createdAt: toPersistedDate(Date.now()),
    });
  }

  function persistPetActionSuggestion(
    session: PetChatSession,
    event: AiPetActionSuggestedEvent,
    assistantMessage: PetChatMessage | undefined,
  ): void {
    persistActionEvent({
      sessionId: session.id,
      messageId: assistantMessage?.id,
      eventKind: 'pet-action-suggested',
      actionToken: event.intent.actionToken,
      emotion: event.intent.emotion ?? event.intent.fallbackEmotion,
      status: 'suggested',
      createdAt: toPersistedDate(Date.now()),
    });
  }

  function appendTrace(input: AppendAiChatTraceInput): void {
    try {
      traceStore.append(input);
    } catch {
      // Observability must never break chat or pet action delivery.
    }
  }

  function getEventMessageId(event: AiChatEvent): string | undefined {
    return 'messageId' in event ? event.messageId : undefined;
  }

  function summarizeChatLifecycleEvent(event: AiChatEvent): AiChatTracePayloadSummary {
    if (event.type === 'chat-started') {
      return {
        eventType: event.type,
        providerId: event.providerId,
        modelId: event.modelId,
        suiteId: event.suiteId,
      };
    }

    if (event.type === 'chat-text-delta') {
      return {
        eventType: event.type,
        deltaLength: event.delta.length,
      };
    }

    if (event.type === 'chat-failed') {
      return {
        eventType: event.type,
        errorKind: event.error,
        recoverable: event.recoverable,
        providerId: event.providerId ?? null,
        modelId: event.modelId ?? null,
        apiFormat: event.apiFormat ?? null,
      };
    }

    if (event.type === 'pet-emotion-suggested') {
      return {
        eventType: event.type,
        emotion: event.emotion,
        intensity: event.intensity,
        reason: event.reason,
      };
    }

    if (event.type === 'pet-action-suggested') {
      return {
        eventType: event.type,
        actionToken: event.intent.actionToken ?? null,
        emotion: event.intent.emotion ?? null,
        fallbackEmotion: event.intent.fallbackEmotion ?? null,
        intentSource: event.intent.source,
        intentReason: event.intent.reason,
      };
    }

    return {
      eventType: event.type,
    };
  }

  function traceChatLifecycleEvent(event: AiChatEvent): void {
    const messageId = getEventMessageId(event);
    appendTrace({
      traceId: createAiChatRoundTraceId(event.conversationId, messageId),
      step: 'chat-lifecycle',
      conversationId: event.conversationId,
      messageId,
      payloadSummary: summarizeChatLifecycleEvent(event),
      result: event.type === 'chat-failed' ? 'failed' : 'ok',
      reason: event.type === 'chat-failed' ? event.error : undefined,
    });
  }

  function routePresenceFeedback(event: AiChatEvent): void {
    const result = routeAiChatPresenceFeedbackEvent(event, presenceFeedbackState);
    presenceFeedbackState = result.state;
    const eventMessageId = getEventMessageId(event);
    const traceId = createAiChatRoundTraceId(event.conversationId, eventMessageId);

    if (result.signals.length === 0) {
      appendTrace({
        traceId,
        step: 'presence-routed',
        conversationId: event.conversationId,
        messageId: eventMessageId,
        payloadSummary: {
          eventType: event.type,
          signalCount: 0,
        },
        result: 'ignored',
        reason: 'no-presence-signal',
      });
    }

    for (const signal of result.signals) {
      appendTrace({
        traceId: createAiChatRoundTraceId(signal.conversationId, signal.messageId),
        step: 'presence-routed',
        conversationId: signal.conversationId,
        messageId: signal.messageId,
        payloadSummary: {
          eventType: event.type,
          signalType: signal.type,
          slot: signal.slot,
          reason: signal.type === 'presence-ended' ? signal.reason : null,
        },
        result: 'ok',
      });

      void dispatchPresenceFeedback(signal).catch((error) => {
				appendTrace({
					traceId: createAiChatRoundTraceId(signal.conversationId, signal.messageId),
					step: 'presence-routed',
					conversationId: signal.conversationId,
					messageId: signal.messageId,
					payloadSummary: {
						signalType: signal.type,
						slot: signal.slot,
					},
					result: 'failed',
					reason: error instanceof Error ? error.message : 'presence-feedback-callback-failed',
				});
			});
    }
  }

	async function dispatchPresenceFeedback(signal: AiChatPresenceFeedbackSignal): Promise<void> {
		await waitForCompanionStageMount();
		const result = await companionRuntimeBridge?.dispatchPresenceFeedback(signal);
		if (result === 'handled') {
			return;
		}

		options.onPresenceFeedback?.(signal);
	}

	async function dispatchPetActionSuggestion(event: AiPetActionSuggestedEvent): Promise<void> {
		await waitForCompanionStageMount();
		const result = await companionRuntimeBridge?.dispatchActionSuggested(event);
		if (result === 'handled') {
			return;
		}

		options.onPetActionSuggested?.(event);
	}

  function createLocalThinkingStartedEvent(session: PetChatSession): AiChatEvent {
    return {
      type: 'chat-started',
      conversationId: session.id,
      messageId: getCurrentMessageId(session) ?? session.id,
      suiteId: 'local-chat',
      providerId: 'local',
      modelId: 'local',
    };
  }

  function syncNextIdsFromSessions(): void {
    nextSessionId = findNextSequentialId('session', sessions.map((session) => session.id));
    nextMessageId = findNextSequentialId('message', sessions.flatMap((session) => session.messages.map((message) => message.id)));
  }

  function createMessageId(): string {
    const id = createSequentialId('message', nextMessageId);

    nextMessageId += 1;
    return id;
  }

  function createSessionId(): string {
    const id = createSequentialId('session', nextSessionId);

    nextSessionId += 1;
    return id;
  }

  function createAttachmentId(): string {
    const id = createSequentialId('attachment', nextAttachmentId);

    nextAttachmentId += 1;
    return id;
  }

  function getChildrenByParentId(messages: readonly PetChatMessage[]): Map<string, PetChatMessage[]> {
    const childrenByParentId = new Map<string, PetChatMessage[]>();

    for (const message of messages) {
      if (!message.parentId) {
        continue;
      }

      const siblings = childrenByParentId.get(message.parentId) ?? [];
      siblings.push(message);
      childrenByParentId.set(message.parentId, siblings);
    }

    for (const siblings of childrenByParentId.values()) {
      siblings.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
    }

    return childrenByParentId;
  }

  function getCurrentMessageId(session: PetChatSession): string | undefined {
    if (session.currentMessageId && session.messages.some((message) => message.id === session.currentMessageId)) {
      return session.currentMessageId;
    }

    return session.messages[session.messages.length - 1]?.id;
  }

  function getVisibleMessages(session: PetChatSession): PetChatMessage[] {
    const messageById = new Map(session.messages.map((message) => [message.id, message]));
    const currentMessageId = getCurrentMessageId(session);
    const chain: PetChatMessage[] = [];
    let currentMessage = currentMessageId ? messageById.get(currentMessageId) : undefined;
    const visitedIds = new Set<string>();

    while (currentMessage && !visitedIds.has(currentMessage.id)) {
      chain.push(currentMessage);
      visitedIds.add(currentMessage.id);
      currentMessage = currentMessage.parentId ? messageById.get(currentMessage.parentId) : undefined;
    }

    return chain.reverse();
  }

  function getBranchState(message: PetChatMessage, childrenByParentId: Map<string, PetChatMessage[]>): PetChatBranchState | undefined {
    const siblings = message.parentId
      ? childrenByParentId.get(message.parentId) ?? []
      : getActiveSession().messages
          .filter((candidate) => !candidate.parentId)
          .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));

    if (siblings.length <= 1) {
      return undefined;
    }

    const branchIndex = siblings.findIndex((candidate) => candidate.id === message.id);
    return branchIndex >= 0 ? { branchIndex, branchCount: siblings.length } : undefined;
  }

  function createSession(): PetChatSession {
    const now = Date.now();
    return {
      id: createSessionId(),
      titleSource: 'default',
      messages: [],
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      isHydrated: true,
    };
  }

  function replaceHydratedSessions(nextSessions: readonly PetChatSession[], nextActiveSessionId: string | undefined): void {
    sessions.splice(0, sessions.length, ...nextSessions);
    persistedSessionIds.clear();
    for (const session of nextSessions) {
      persistedSessionIds.add(session.id);
    }
    syncNextIdsFromSessions();

    const activeSession = nextActiveSessionId
      ? sessions.find((session) => session.id === nextActiveSessionId)
      : undefined;
    const initialSession = activeSession ?? sessions[0] ?? createSession();

    if (sessions.length === 0) {
      sessions.push(initialSession);
    }

    activeSessionId = initialSession.id;
  }

  async function resolveMessageAttachmentSrc(attachment: ConversationMessageAttachment): Promise<ConversationMessageAttachment> {
    if (attachment.dataUrl || !attachmentStorage) {
      return { ...attachment };
    }

    try {
      const dataUrl = await attachmentStorage.resolveAttachmentSrc(attachment.storageRef);
      return dataUrl ? { ...attachment, dataUrl } : { ...attachment };
    } catch {
      return { ...attachment };
    }
  }

  async function resolveSessionAttachmentSources(session: PetChatSession): Promise<PetChatSession> {
    if (!attachmentStorage) {
      return session;
    }

    const messages = await Promise.all(session.messages.map(async (message) => {
      if (!message.attachments || message.attachments.length === 0) {
        return message;
      }

      return {
        ...message,
        attachments: await Promise.all(message.attachments.map(resolveMessageAttachmentSrc)),
      };
    }));

    return { ...session, messages };
  }

  async function loadConversationSession(sessionId: string): Promise<PetChatSession | undefined> {
    const store = conversationStore;
    if (!store) {
      return undefined;
    }

    const session = await store.getSession({ sessionId });

    return session ? await resolveSessionAttachmentSources(hydrateConversationSession(session)) : undefined;
  }

  function replaceSession(session: PetChatSession): void {
    const sessionIndex = sessions.findIndex((candidate) => candidate.id === session.id);

    if (sessionIndex >= 0) {
      sessions[sessionIndex] = session;
    } else {
      sessions.push(session);
    }

    persistedSessionIds.add(session.id);
    syncNextIdsFromSessions();
  }

  async function hydrateSessionOnDemand(sessionId: string): Promise<boolean> {
    const session = getSessionById(sessionId);
    if (!conversationStore || !session || session.isHydrated) {
      return Boolean(session);
    }

    try {
      const hydratedSession = await loadConversationSession(sessionId);
      if (!hydratedSession) {
        return false;
      }

      replaceSession(hydratedSession);
      return true;
    } catch {
      historyLoadStatus = 'failed';
      return false;
    }
  }

  async function hydrateFromConversationStore(): Promise<void> {
    if (!conversationStore) {
      return;
    }

    try {
      const activeStoreSessionId = await conversationStore.getActiveSessionId();
      const summaries = await conversationStore.listSessions();
      const summarySessions = summaries.map(hydrateConversationSessionSummary);
      const activeSummarySession = activeStoreSessionId
        ? summarySessions.find((session) => session.id === activeStoreSessionId)
        : undefined;
      const initialSession = activeSummarySession ?? summarySessions[0];
      const activeHydratedSession = initialSession && initialSession.messageCount !== 0
        ? await loadConversationSession(initialSession.id)
        : initialSession;

      if (hasLocalConversationChanges) {
        historyLoadStatus = 'ready';
        render();
        return;
      }

      replaceHydratedSessions(summarySessions, activeStoreSessionId);
      if (activeHydratedSession) {
        replaceSession(activeHydratedSession);
      }
      historyLoadStatus = 'ready';
      render();
    } catch {
      // Loading history is recoverable; keep the blank in-memory session mounted.
      historyLoadStatus = 'failed';
      render();
    }
  }

  syncNextIdsFromSessions();

  const initialSession = sessions[0] ?? createSession();
  if (sessions.length === 0) {
    sessions.push(initialSession);
  }
  activeSessionId = initialSession.id;

	function getActiveSession(): PetChatSession {
    const session = sessions.find((candidate) => candidate.id === activeSessionId);
    if (!session) {
      throw new Error('Expected active chat session to exist');
    }

    return session;
  }

	function getSessionById(sessionId: string | undefined): PetChatSession | undefined {
		return sessionId ? sessions.find((candidate) => candidate.id === sessionId) : undefined;
	}

  function getActiveRouteCapability(): PetChatRouteCapability {
    if (options.routeCapability) {
      return options.routeCapability;
    }

    return getRouteCapabilityFromSettings(resolveCurrentAiSettings(aiSettingsStore), fallbackRouteCapability);
  }

  function getActiveRouteVisionCapability(): boolean {
    return getRouteVisionCapabilityFromSettings(aiSettingsStore, resolveCurrentAiSettings(aiSettingsStore));
  }

  function hasBlockingAttachmentCapabilityWarning(): boolean {
    return attachmentDrafts.length > 0 && !getActiveRouteVisionCapability();
  }

  function canSubmitDraft(inputText: string): boolean {
    return (
      !thinkingSessionId
      && !isSavingAttachments
      && (inputText.trim().length > 0 || attachmentDrafts.length > 0)
      && !hasBlockingAttachmentCapabilityWarning()
    );
  }

  function getOrderedSessions(): PetChatSession[] {
    return [...sessions].sort((left, right) => right.updatedAt - left.updatedAt);
  }

	function getVisibleOrderedSessions(): PetChatSession[] {
		const query = normalizeSessionSearch(sessionSearchQuery);
		const orderedSessions = getOrderedSessions();

		if (!query) {
			return orderedSessions;
		}

		const matchedSessionIds = new Set(
			sessionSearchResults
				.filter((result) => result.message.content.toLocaleLowerCase().includes(query))
				.map((result) => result.sessionId),
		);

		return orderedSessions.filter((session) => (
			getSessionSearchText(session, activeSessionId).includes(query)
			|| matchedSessionIds.has(session.id)
		));
	}

	function getSessionSearchPreview(session: PetChatSession): string | undefined {
		const query = normalizeSessionSearch(sessionSearchQuery);
		if (!query) {
			return undefined;
		}

		const searchResult = sessionSearchResults.find((result) => (
			result.sessionId === session.id
			&& result.message.content.toLocaleLowerCase().includes(query)
		));

		return searchResult?.message.content;
	}

	function getSessionSearchSummary(): string | undefined {
		const query = normalizeSessionSearch(sessionSearchQuery);
		if (!query || !conversationStore) {
			return undefined;
		}

		if (sessionSearchStatus === 'loading') {
			return '正在搜索本机消息…';
		}
		if (sessionSearchStatus === 'failed') {
			return '消息搜索暂不可用，已显示当前加载的会话匹配';
		}

		return sessionSearchResults.length > 0
			? `命中 ${sessionSearchResults.length} 条消息`
			: '没有更多消息命中';
	}

	function render(): void {
		const activeSession = getActiveSession();
    const currentAiSettings = resolveCurrentAiSettings(aiSettingsStore);
    const routeCapability = getActiveRouteCapability();
		const isThinking = thinkingSessionId === activeSession.id;
    const supportsVision = getActiveRouteVisionCapability();
    const attachmentNotice = attachmentDrafts.length > 0 && !supportsVision
      ? IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE
      : attachmentDraftNotice;
		const renameSession = getSessionById(renameSessionId);
		const deleteSession = getSessionById(deleteSessionId);
		const openMenuSession = getSessionById(openMenuSessionId);
		const orderedSessions = getOrderedSessions();
		const visibleSessions = getVisibleOrderedSessions();
		const activeMessages = getVisibleMessages(activeSession);
		const branchStateByMessageId = new Map(
			activeMessages.map((message) => [message.id, getBranchState(message, getChildrenByParentId(activeSession.messages))]),
		);
		const isAiConnected = Boolean(respond || createResponder);
		const routeCapabilityLabel = isAiConnected && routeCapability === 'pet-actions' ? '文本与 AI 动作' : '仅文本聊天';
		const connectionSummary = isAiConnected ? `AI Gateway 已连接 · ${routeCapabilityLabel}` : '本地模拟 · 仅文本聊天';
		const modelLabel = currentAiSettings?.modelId || options.modelLabel?.trim() || (isAiConnected ? '当前模型' : '预览模式');
    const modelOptions = currentAiSettings && aiSettingsStore
      ? getModelSwitchOptions(aiSettingsStore, currentAiSettings)
      : [];
    const isRoutingDisabled = Boolean(thinkingSessionId);
    const modelMenuId = 'pet-chat-model-menu';
		const companionName = companionIdentity.name;
		const shouldShowIntro = activeMessages.length === 0;
		const shouldShowSessionSearch = isSessionSearchOpen || Boolean(sessionSearchQuery);
		const historySummary = historyLoadStatus === 'loading'
			? '正在加载历史…'
			: historyLoadStatus === 'failed'
				? '历史加载失败，已开启临时会话'
				: `${visibleSessions.length} / ${orderedSessions.length} 段对话`;
		const searchSummary = getSessionSearchSummary();
		const companionStageSnapshot = options.companionStageSnapshot;
		const companionStageMountKeyNext = companionStageSnapshot
			? companionStageSnapshot.handoffId ?? 'static-companion-stage'
			: '';
		const preservedCompanionStageHost =
			companionStageSnapshot && companionStageHost && companionStageMountKey === companionStageMountKeyNext
				? companionStageHost
				: null;

		root.innerHTML = `
      <main class="pet-chat-shell" data-chat-sidebar-collapsed="${isSidebarCollapsed ? 'true' : 'false'}" data-chat-companion-presence-folded="${isCompanionPresenceFolded ? 'true' : 'false'}" data-chat-history-load-status="${historyLoadStatus}">
        <div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
        <div class="pet-chat-titlebar-toolbar" data-chat-titlebar-toolbar data-tauri-drag-region="false" aria-label="窗口工具">
          <button class="pet-ui-icon-button pet-chat-titlebar-toolbar__button pet-chat-titlebar-toolbar__toggle" data-chat-sidebar-toggle data-tauri-drag-region="false" type="button" aria-label="${isSidebarCollapsed ? '展开对话栏' : '折叠对话栏'}">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
              <rect x="3.5" y="4" width="13" height="12" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/>
              <path d="M8 4.6v10.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>
          <button class="pet-ui-icon-button pet-chat-titlebar-toolbar__button" data-chat-titlebar-new-session data-tauri-drag-region="false" type="button"${thinkingSessionId ? ' disabled' : ''} aria-label="新建对话">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
              <path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
        <div class="pet-chat-titlebar-toolbar pet-chat-titlebar-toolbar--presence" data-chat-presence-toolbar data-tauri-drag-region="false" aria-label="桌宠舞台工具">
          <button class="pet-ui-icon-button pet-chat-titlebar-toolbar__button pet-chat-titlebar-toolbar__presence-toggle" data-chat-companion-presence-toggle data-tauri-drag-region="false" type="button" aria-label="${isCompanionPresenceFolded ? '展开桌宠舞台' : '折叠桌宠舞台'}">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
              <rect x="3.5" y="4" width="13" height="12" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/>
              <path d="M12 4.6v10.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
        <aside class="pet-chat-history" data-chat-history-panel data-chat-sidebar aria-label="聊天记录" aria-hidden="${isSidebarCollapsed ? 'true' : 'false'}"${isSidebarCollapsed ? ' inert' : ''}>
          <div class="pet-chat-sidebar__top" data-chat-sidebar-brand data-tauri-drag-region>
            <div class="pet-chat-sidebar__brand" aria-label="z-pet">
              <span class="pet-chat-sidebar__logo" aria-hidden="true">Z</span>
              <span class="pet-chat-sidebar__brand-copy">
                <strong>z-pet</strong>
                <small>Chat</small>
              </span>
            </div>
          </div>
          <div class="pet-chat-sidebar__actions" data-chat-sidebar-actions aria-label="对话功能">
            <button class="pet-ui-sidebar-action pet-chat-sidebar__action pet-chat-sidebar__action--primary" data-chat-new-session type="button"${thinkingSessionId ? ' disabled' : ''} aria-label="新建对话">
              <span class="pet-chat-sidebar__action-icon" aria-hidden="true">+</span>
              <span class="pet-chat-sidebar__action-label">新建对话</span>
            </button>
            <button class="pet-ui-sidebar-action pet-chat-sidebar__action" data-chat-search-toggle type="button" aria-expanded="${shouldShowSessionSearch ? 'true' : 'false'}" aria-label="搜索对话">
              <span class="pet-chat-sidebar__action-icon" aria-hidden="true">
                <svg viewBox="0 0 20 20" width="18" height="18" focusable="false">
                  <circle cx="9" cy="9" r="5.2" fill="none" stroke="currentColor" stroke-width="1.8"/>
                  <path d="m12.8 12.8 3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                </svg>
              </span>
              <span class="pet-chat-sidebar__action-label">搜索对话</span>
            </button>
            ${shouldShowSessionSearch ? `
              <label class="pet-chat-history__search" data-chat-session-search-panel>
                <span>搜索会话</span>
                <input class="pet-ui-search-input" data-chat-session-search type="search" value="${escapeHtml(sessionSearchQuery)}" placeholder="搜索标题或消息" autocomplete="off" />
              </label>
              ${searchSummary ? `<p class="pet-chat-history__search-summary" data-chat-session-search-summary>${escapeHtml(searchSummary)}</p>` : ''}
            ` : ''}
          </div>
          <section class="pet-chat-history__section" data-chat-history-section aria-label="历史对话">
            <div class="pet-chat-history__header">
              <h2 class="pet-chat-history__title">聊天记录</h2>
            </div>
            <nav class="pet-chat-history__list" data-chat-session-list aria-label="最近会话">
              ${visibleSessions.length > 0 ? visibleSessions.map((session) => renderSessionRow(session, activeSessionId, openMenuSessionId, getSessionSearchPreview(session))).join('') : `<p class="pet-ui-compact-empty pet-chat-history__empty" data-chat-session-empty>${sessionSearchQuery ? '没有找到匹配的会话。' : '还没有更多会话。'}</p>`}
            </nav>
            <p class="pet-chat-history__summary" data-chat-history-summary>${escapeHtml(historySummary)}</p>
          </section>
        </aside>
        <section class="pet-chat-workspace" data-chat-workspace>
          <header class="pet-chat-header" data-chat-header data-chat-header-identity-visible="${!companionStageSnapshot || isCompanionPresenceFolded ? 'true' : 'false'}" data-tauri-drag-region>
            <div class="pet-chat-header__identity">
              ${renderCompanionAvatar('pet-chat-header__avatar', companionIdentity)}
              <div>
                <h1 class="pet-chat-title" data-chat-companion-name>${escapeHtml(companionName)}</h1>
                <p class="pet-chat-header__summary" data-chat-header-summary>${connectionSummary}</p>
              </div>
            </div>
          </header>
          <section class="pet-chat-messages" data-chat-messages role="log" aria-label="聊天消息" aria-live="polite">
            ${shouldShowIntro ? '<div class="pet-chat-empty" data-chat-empty-note>今天想聊什么？</div>' : ''}
            ${activeMessages.map((message) => renderMessage(message, companionIdentity, branchStateByMessageId.get(message.id))).join('')}
            ${isThinking ? `<article class="pet-chat-message pet-chat-message--pet" data-chat-typing>${renderCompanionAvatar('pet-chat-message__avatar pet-chat-message__avatar--pet', companionIdentity)}<div class="pet-chat-message__bubble pet-chat-message__bubble--typing">正在想怎么回答…</div></article>` : ''}
          </section>
          <form class="pet-chat-composer" data-chat-composer data-chat-composer-busy="${isThinking ? 'true' : 'false'}">
            <div class="pet-ui-composer-surface pet-chat-composer__surface" data-chat-composer-surface>
              <label class="pet-chat-composer__label" for="pet-chat-input">输入消息</label>
              ${renderAttachmentDrafts(attachmentDrafts)}
              ${attachmentNotice ? `<p class="pet-chat-composer__notice" data-chat-attachment-notice>${escapeHtml(attachmentNotice)}</p>` : ''}
              <textarea id="pet-chat-input" class="pet-ui-borderless-textarea pet-chat-input" data-chat-input rows="3" placeholder="可向当前桌宠说任何事。输入 @ 提及设置或状态">${escapeHtml(draftText)}</textarea>
              <input class="pet-chat-composer__file-input" data-chat-attachment-input type="file" accept="${CHAT_IMAGE_ATTACHMENT_ACCEPT}" multiple tabindex="-1" aria-hidden="true" />
              <div class="pet-chat-composer__toolbar" data-chat-composer-toolbar>
                <div class="pet-chat-composer__tools">
                  <button class="pet-ui-icon-button pet-chat-composer__icon-button" data-chat-attach type="button" aria-label="添加图片附件" title="添加图片附件">
                    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                      <path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                    </svg>
                  </button>
                  ${attachmentDrafts.length > 0 ? `<span class="pet-chat-composer__attachment-count" data-chat-attachment-count>${attachmentDrafts.length} / ${CHAT_IMAGE_ATTACHMENT_MAX_COUNT}</span>` : ''}
                </div>
                <div class="pet-chat-composer__routing" aria-label="当前聊天链路">
                  <div class="pet-chat-composer__route-select">
                    <button class="pet-ui-route-chip pet-chat-composer__route-chip" data-chat-model-switch data-chat-model-label type="button" aria-label="切换 AI 模型" aria-haspopup="menu" aria-expanded="${openRoutingMenu === 'model' ? 'true' : 'false'}" aria-controls="${modelMenuId}"${!aiSettingsStore || modelOptions.length <= 1 || isRoutingDisabled ? ' disabled' : ''}>${escapeHtml(modelLabel)}</button>
                    ${renderRoutingMenu({
                      id: modelMenuId,
                      options: modelOptions,
                      currentValue: currentAiSettings?.modelId ?? '',
                      getLabel: (modelId) => modelId,
                      isOpen: openRoutingMenu === 'model',
                    })}
                  </div>
                  <button class="pet-ui-icon-button pet-chat-send" data-chat-send type="submit" disabled aria-label="${isThinking ? '正在思考' : '发送消息'}">
                    <svg class="pet-chat-send__icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                      <path d="M10 15.5V4.8M5.8 9l4.2-4.2L14.2 9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                    <span class="pet-chat-send__label">${isThinking ? '思考中' : '发送'}</span>
                  </button>
                </div>
              </div>
            </div>
          </form>
        </section>
				${renderCompanionStageShell({
          isEnabled: Boolean(companionStageSnapshot),
					isFolded: isCompanionPresenceFolded,
					companionIdentity,
					companionName,
					connectionSummary,
        })}
				${renderSessionContextMenu(openMenuSession, openMenuPosition)}
				${renderCompanionContextMenu(openCompanionMenuPosition, isCompanionPresenceFolded)}
		</main>
		${renderRenameDialog(renameSession, activeSessionId, renameDraft)}
		${renderDeleteDialog(deleteSession, activeSessionId)}
		`.trim();

		if (preservedCompanionStageHost) {
			const nextCompanionStageHost = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
			preservedCompanionStageHost.className = 'pet-chat-companion-stage';
			preservedCompanionStageHost.dataset.chatCompanionStage = '';
			preservedCompanionStageHost.dataset.chatCompanionStageEnabled = 'true';
			preservedCompanionStageHost.dataset.chatCompanionStageFolded = isCompanionPresenceFolded ? 'true' : 'false';
			delete preservedCompanionStageHost.dataset.chatCompanionMenuOpen;
			preservedCompanionStageHost.setAttribute('aria-label', '聊天桌宠舞台');
			preservedCompanionStageHost.setAttribute('aria-hidden', isCompanionPresenceFolded ? 'true' : 'false');
			if (isCompanionPresenceFolded) {
				preservedCompanionStageHost.setAttribute('inert', '');
			} else {
				preservedCompanionStageHost.removeAttribute('inert');
			}
			const preservedIdentity = preservedCompanionStageHost.querySelector('[data-chat-companion-stage-identity]');
			const nextIdentity = nextCompanionStageHost?.querySelector('[data-chat-companion-stage-identity]');
			if (preservedIdentity && nextIdentity) {
				preservedIdentity.replaceWith(nextIdentity);
			}
			nextCompanionStageHost?.replaceWith(preservedCompanionStageHost);
		}

		bindHistory();
		bindDialogs();
		bindMessageActions();
		bindComposer();
		bindCompanionPresenceInteractions();
		bindTransientMenuDismiss();
		ensurePresenceCommandListener();
		companionStageMountPromise = syncCompanionStage(companionStageSnapshot, companionStageMountKeyNext);
		scrollMessagesToLatest();
	}

	async function waitForCompanionStageMount(): Promise<void> {
		try {
			await companionStageMountPromise;
		} catch {
			// Mount failures are reflected on the stage host and should not break chat routing fallback.
		}
	}

	async function syncCompanionStage(
		snapshot: PetChatCompanionStageSnapshot | undefined,
		mountKey: string,
	): Promise<void> {
		const host = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		const runtimeHost = host?.querySelector<HTMLElement>('[data-chat-companion-stage-runtime]') ?? null;

		if (!host || !runtimeHost || !snapshot) {
			companionStageMountInFlightPromise = null;
			companionStageMountInFlightKey = '';
			companionStageMountInFlightHost = null;
			companionStageController?.destroy();
			companionStageController = null;
			companionRuntimeBridge = null;
			companionStageMountKey = '';
			companionStageHost = null;
			return;
		}

		if (companionStageController && companionStageMountKey === mountKey && companionStageHost === host) {
			return;
		}

		if (
			companionStageMountInFlightPromise
			&& companionStageMountInFlightKey === mountKey
			&& companionStageMountInFlightHost === host
		) {
			return;
		}

		companionStageController?.destroy();
		companionStageController = null;
		companionRuntimeBridge = null;
		companionStageHost = host;
		companionStageMountKey = mountKey;
		const mountPromise = mountPetChatCompanionStage(runtimeHost, {
			snapshot,
			emit: options.companionStageEmit,
		});
		companionStageMountInFlightPromise = mountPromise;
		companionStageMountInFlightKey = mountKey;
		companionStageMountInFlightHost = host;
		const mountedController = await mountPromise;

		if (companionStageMountInFlightPromise !== mountPromise) {
			mountedController?.destroy();
			return;
		}

		host.dataset.companionStageStatus = runtimeHost.dataset.companionStageStatus ?? (mountedController ? 'ready' : 'failed');
		if (runtimeHost.dataset.companionStageAppearanceSlots) {
			host.dataset.companionStageAppearanceSlots = runtimeHost.dataset.companionStageAppearanceSlots;
		} else {
			delete host.dataset.companionStageAppearanceSlots;
		}
		companionStageMountInFlightPromise = null;
		companionStageMountInFlightKey = '';
		companionStageMountInFlightHost = null;
		companionStageController = mountedController;
		companionRuntimeBridge = companionStageController
			? createPetChatCompanionRuntimeBridge({
					getAvailableActionTokens: () => companionStageController?.getAvailableActionTokens() ?? [],
					getTriggerBindings: () => {
						const triggerBindings = companionStageController?.getTriggerBindings();
						if (!triggerBindings) {
							throw new Error('companion-stage-trigger-bindings-unavailable');
						}
						return triggerBindings;
					},
					dispatchRuntimeCommand(command) {
						if (!companionStageController) {
							throw new Error('companion-stage-runtime-unavailable');
						}
						return companionStageController.runtime.dispatch(command);
					},
					traceStore,
				})
			: null;
	}

	function ensureCompanionStageRequestListener(): void {
		if (!options.companionStageSnapshot || companionStageRequestUnlisten || companionStageRequestListenPromise) {
			return;
		}

		const listen = options.companionStageRequestListen ?? tauriListen;
		companionStageRequestListenPromise = listen(PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT, (event) => {
			if (!isPetChatCompanionStageRequestPayload(event.payload)) {
				return;
			}

			const { handoffId } = event.payload;
			void waitForCompanionStageMount()
				.then(() => companionStageController?.emitReady(handoffId))
				.catch(() => {});
		})
			.then((unlisten) => {
				companionStageRequestUnlisten = unlisten;
			})
			.catch(() => {});
	}

	function ensurePresenceCommandListener(): void {
		if (!options.companionStageSnapshot || presenceCommandUnlisten || presenceCommandListenPromise) {
			return;
		}

		const listen = options.presenceCommandListen ?? tauriListen;
		presenceCommandListenPromise = listen(PET_PRESENCE_COMMAND_EVENT, (event) => {
			if (!isPetPresenceCommandPayload(event.payload)) {
				return;
			}

			const nextFolded = event.payload.command === 'hide';
			if (isCompanionPresenceFolded === nextFolded) {
				return;
			}

			isCompanionPresenceFolded = nextFolded;
			syncCompanionPresenceFoldedState();
		})
			.then((unlisten) => {
				presenceCommandUnlisten = unlisten;
			})
			.catch(() => {});
	}

	function syncSidebarCollapsedState(): void {
		const shell = root.querySelector<HTMLElement>('[data-chat-sidebar-collapsed]');
		const sidebarToggles = root.querySelectorAll<HTMLButtonElement>('[data-chat-sidebar-toggle]');
		const historyPanel = root.querySelector<HTMLElement>('[data-chat-history-panel]');

		shell?.setAttribute('data-chat-sidebar-collapsed', isSidebarCollapsed ? 'true' : 'false');
		sidebarToggles.forEach((sidebarToggle) => {
			sidebarToggle.setAttribute('aria-label', isSidebarCollapsed ? '展开对话栏' : '折叠对话栏');
		});
		historyPanel?.setAttribute('aria-hidden', isSidebarCollapsed ? 'true' : 'false');
		if (isSidebarCollapsed) {
			historyPanel?.setAttribute('inert', '');
		} else {
			historyPanel?.removeAttribute('inert');
		}
	}

	function syncCompanionPresenceFoldedState(): void {
		const shell = root.querySelector<HTMLElement>('[data-chat-companion-presence-folded]');
		const stage = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		const header = root.querySelector<HTMLElement>('[data-chat-header]');
		const toggles = root.querySelectorAll<HTMLButtonElement>('[data-chat-companion-presence-toggle]');
		const isHeaderIdentityVisible = !options.companionStageSnapshot || isCompanionPresenceFolded;

		shell?.setAttribute('data-chat-companion-presence-folded', isCompanionPresenceFolded ? 'true' : 'false');
		header?.setAttribute('data-chat-header-identity-visible', isHeaderIdentityVisible ? 'true' : 'false');
		stage?.setAttribute('data-chat-companion-stage-folded', isCompanionPresenceFolded ? 'true' : 'false');
		stage?.setAttribute('aria-hidden', isCompanionPresenceFolded ? 'true' : 'false');
		if (isCompanionPresenceFolded) {
			stage?.setAttribute('inert', '');
		} else {
			stage?.removeAttribute('inert');
		}
		toggles.forEach((toggle) => {
			toggle.setAttribute('aria-label', isCompanionPresenceFolded ? '展开桌宠舞台' : '折叠桌宠舞台');
		});
		root.querySelector('[data-chat-companion-menu]')?.remove();
	}

	function closeConversationManagement(): void {
		openMenuSessionId = undefined;
		openMenuPosition = undefined;
		openCompanionMenuPosition = undefined;
    openRoutingMenu = undefined;
		renameSessionId = undefined;
		renameDraft = '';
		deleteSessionId = undefined;
		editingMessageId = undefined;
	}

	function closeTransientMenus(): boolean {
		if (!openMenuSessionId && !openRoutingMenu && !openCompanionMenuPosition) {
			return false;
		}

		openMenuSessionId = undefined;
		openMenuPosition = undefined;
		openCompanionMenuPosition = undefined;
		openRoutingMenu = undefined;
		return true;
	}

	async function dispatchCompanionMenuAction(actionId: PetContextMenuActionId): Promise<void> {
		openCompanionMenuPosition = undefined;
		switch (actionId) {
			case 'close-chat':
				await closePetChatWindow();
				return;
			case 'open-lab':
				await openPetLabWindow();
				render();
				return;
			case 'open-settings':
				await openPetConsoleWindow();
				render();
				return;
			case 'hide-pet':
				isCompanionPresenceFolded = true;
				syncCompanionPresenceFoldedState();
				await visibilityReasonController.writeReason('hidden-by-user').catch(() => undefined);
				return;
			case 'show-pet':
				isCompanionPresenceFolded = false;
				syncCompanionPresenceFoldedState();
				await visibilityReasonController.markHiddenByChatHandoff().catch(() => undefined);
				return;
			case 'close-window':
				await createPetWindowController().closeWindow();
				return;
			case 'open-chat':
			case 'resize':
				return;
		}
	}

	function dispatchCompanionTouch(event: MouseEvent, card: HTMLElement): void {
		if (!options.companionStageSnapshot || !companionRuntimeBridge || isCompanionPresenceFolded) {
			return;
		}

		const session = getSessionById(activeSessionId);
		const messageId = session ? getCurrentMessageId(session) : undefined;
		const triggerToken = resolvePetFeedbackTarget({
			cardRect: card.getBoundingClientRect(),
			clientY: event.clientY,
			dividerPercent: options.companionStageSnapshot.preferences.dividerPercent,
		});

		void companionRuntimeBridge.dispatchUserTouch({
			type: 'user-touch',
			triggerToken,
			sourceWindow: 'pet-chat',
			targetPresence: 'chatDocked',
			conversationId: activeSessionId || undefined,
			messageId,
		});
	}

	function bindCompanionPresenceInteractions(): void {
		const stage = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		stage?.addEventListener('click', (event) => {
			if (event.defaultPrevented || event.button !== 0) {
				return;
			}

			const card = stage.querySelector<HTMLElement>('.pet-card');
			if (!card) {
				return;
			}

			const cardRect = card.getBoundingClientRect();
			const isInsideCard =
				event.clientX >= cardRect.left &&
				event.clientX <= cardRect.right &&
				event.clientY >= cardRect.top &&
				event.clientY <= cardRect.bottom;
			if (isInsideCard) {
				dispatchCompanionTouch(event, card);
			}
		});

		stage?.addEventListener('contextmenu', (event) => {
			if (!options.companionStageSnapshot) {
				return;
			}

			event.preventDefault();
			openCompanionMenuPosition = {
				x: event.clientX,
				y: event.clientY,
			};
			openMenuSessionId = undefined;
			openMenuPosition = undefined;
			openRoutingMenu = undefined;
			render();
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-companion-action]').forEach((button) => {
			button.addEventListener('click', () => {
				const actionId = button.dataset.chatCompanionAction as PetContextMenuActionId | undefined;
				if (actionId) {
					void dispatchCompanionMenuAction(actionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-companion-presence-toggle]').forEach((button) => {
			button.addEventListener('click', () => {
				void dispatchCompanionMenuAction(isCompanionPresenceFolded ? 'show-pet' : 'hide-pet');
			});
		});
	}

	function bindTransientMenuDismiss(): void {
		const shell = root.querySelector<HTMLElement>('.pet-chat-shell');
		if (!shell) {
			return;
		}

		const dismissFromPointerTarget = (target: EventTarget | null): void => {
			if (!openMenuSessionId && !openRoutingMenu && !openCompanionMenuPosition) {
				return;
			}

			if (
				target instanceof Element &&
				(target.closest('.pet-context-menu') ||
					target.closest('[data-chat-model-switch]'))
			) {
				return;
			}

			if (closeTransientMenus()) {
				render();
			}
		};

		shell.addEventListener('mousedown', (event) => {
			dismissFromPointerTarget(event.target);
		});

		shell.addEventListener('click', (event) => {
			dismissFromPointerTarget(event.target);
		});

		shell.addEventListener('wheel', () => {
			if (closeTransientMenus()) {
				render();
			}
		});

		shell.addEventListener('keydown', (event) => {
			if (event.key !== 'Escape') {
				return;
			}

			if (closeTransientMenus()) {
				event.preventDefault();
				render();
			}
		});
	}

	function openRenameDialog(sessionId: string): void {
		const session = getSessionById(sessionId);
		if (!session || thinkingSessionId) {
			return;
		}

		openMenuSessionId = undefined;
		openMenuPosition = undefined;
		renameSessionId = session.id;
		renameDraft = getSessionTitle(session, activeSessionId);
		deleteSessionId = undefined;
		render();
		const input = root.querySelector<HTMLInputElement>('[data-chat-rename-input]');
		input?.focus();
		input?.select();
	}

	function openDeleteDialog(sessionId: string): void {
		const session = getSessionById(sessionId);
		if (!session || thinkingSessionId) {
			return;
		}

		openMenuSessionId = undefined;
		openMenuPosition = undefined;
		renameSessionId = undefined;
		renameDraft = '';
		deleteSessionId = session.id;
		render();
		root.querySelector<HTMLElement>('[data-chat-delete-dialog] [role="dialog"]')?.focus();
	}

	function saveRenamedSession(input: HTMLInputElement): void {
		const session = getSessionById(renameSessionId);
		const title = input.value.trim();
		if (!session || !title) {
			input.focus();
			return;
		}

		session.title = title;
		session.titleSource = 'user-renamed';
		session.titleGeneratedAt = undefined;
		session.titleGenerationModelId = undefined;
		session.titleGenerationErrorCode = undefined;
		session.updatedAt = Date.now();
		closeConversationManagement();
		persistSessionRenamed(session);
		render();
	}

	function deletePendingSession(): void {
		const session = getSessionById(deleteSessionId);
		if (!session) {
			closeConversationManagement();
			render();
			return;
		}

		const wasActiveSession = session.id === activeSessionId;
		const remainingSessions = sessions.filter((candidate) => candidate.id !== session.id);
		sessions.splice(0, sessions.length, ...remainingSessions);

		if (wasActiveSession) {
			if (sessions.length === 0) {
				const nextSession = createSession();
				sessions.push(nextSession);
				activeSessionId = nextSession.id;
				persistSessionCreated(nextSession);
			} else {
				activeSessionId = getOrderedSessions()[0]?.id ?? sessions[0]?.id ?? '';
			}
		}

		if (wasActiveSession) {
			draftText = '';
      attachmentDrafts = [];
      attachmentDraftNotice = undefined;
      resetRuntimeStatus();
		}
		closeConversationManagement();
		persistSessionDeleted(session.id);
		const activeSession = getSessionById(activeSessionId);
		if (conversationStore && activeSession && !activeSession.isHydrated) {
			historyLoadStatus = 'loading';
			render();
			void hydrateSessionOnDemand(activeSession.id).then((loaded) => {
				historyLoadStatus = loaded ? 'ready' : 'failed';
				render();
			});
			return;
		}
		render();
	}

	function queueSessionSearch(): void {
		const store = conversationStore;
		const query = normalizeSessionSearch(sessionSearchQuery);
		sessionSearchRequestId += 1;
		const requestId = sessionSearchRequestId;
		sessionSearchResults = [];

		if (!store || !query) {
			sessionSearchStatus = 'idle';
			return;
		}

		sessionSearchStatus = 'loading';
		void store.searchMessages({ query, limit: 40 }).then((results) => {
			if (requestId !== sessionSearchRequestId) {
				return;
			}

			sessionSearchResults = results;
			sessionSearchStatus = 'ready';
			render();
		}).catch(() => {
			if (requestId !== sessionSearchRequestId) {
				return;
			}

			sessionSearchResults = [];
			sessionSearchStatus = 'failed';
			render();
		});
	}

	function bindHistory(): void {
		root.querySelectorAll<HTMLButtonElement>('[data-chat-sidebar-toggle]').forEach((sidebarToggle) => {
			sidebarToggle.addEventListener('click', (event) => {
			isSidebarCollapsed = !isSidebarCollapsed;
			syncSidebarCollapsedState();
			if (event.detail > 0) {
				(event.currentTarget as HTMLButtonElement).blur();
			}
		});
		});

		const searchToggle = root.querySelector<HTMLButtonElement>('[data-chat-search-toggle]');
		searchToggle?.addEventListener('click', () => {
			if (isSidebarCollapsed) {
				isSidebarCollapsed = false;
			}

			isSessionSearchOpen = sessionSearchQuery ? true : !isSessionSearchOpen;
			render();
			root.querySelector<HTMLInputElement>('[data-chat-session-search]')?.focus();
		});

		const searchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
		searchInput?.addEventListener('input', () => {
			sessionSearchQuery = searchInput.value;
			isSessionSearchOpen = true;
			queueSessionSearch();
			render();
			const nextSearchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
			nextSearchInput?.focus();
			const cursorPosition = nextSearchInput?.value.length ?? 0;
			nextSearchInput?.setSelectionRange(cursorPosition, cursorPosition);
		});

		const startNewSession = (): void => {
      if (thinkingSessionId) {
        return;
      }

      const session = createSession();
      sessions.push(session);
      activeSessionId = session.id;
			draftText = '';
      attachmentDrafts = [];
      attachmentDraftNotice = undefined;
			sessionSearchQuery = '';
			isSessionSearchOpen = false;
			openMenuSessionId = undefined;
			openMenuPosition = undefined;
      resetRuntimeStatus();
			persistSessionCreated(session);
			render();
		};

		root.querySelector<HTMLButtonElement>('[data-chat-new-session]')?.addEventListener('click', startNewSession);
		root.querySelector<HTMLButtonElement>('[data-chat-titlebar-new-session]')?.addEventListener('click', startNewSession);

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-rename]').forEach((button) => {
			button.addEventListener('click', () => {
				const sessionId = button.dataset.chatSessionId;
				if (sessionId) {
					openRenameDialog(sessionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-delete]').forEach((button) => {
			button.addEventListener('click', () => {
				const sessionId = button.dataset.chatSessionId;
				if (sessionId) {
					openDeleteDialog(sessionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-row]').forEach((row) => {
			row.addEventListener('contextmenu', (event) => {
				event.preventDefault();
				const sessionId = row.dataset.chatSessionId;
				if (!sessionId || thinkingSessionId) {
					return;
				}

				openMenuSessionId = sessionId;
				openMenuPosition = {
					x: event.clientX,
					y: event.clientY,
				};
				openRoutingMenu = undefined;
				renameSessionId = undefined;
				deleteSessionId = undefined;
				render();
			});

			row.addEventListener('click', () => {
        const sessionId = row.dataset.chatSessionId;
        if (!sessionId || sessionId === activeSessionId) {
          return;
        }

			activeSessionId = sessionId;
			draftText = '';
        attachmentDrafts = [];
        attachmentDraftNotice = undefined;
			openMenuSessionId = undefined;
			openMenuPosition = undefined;
      resetRuntimeStatus();
			persistActiveSession();
			const session = getSessionById(sessionId);
			if (conversationStore && session && !session.isHydrated) {
				historyLoadStatus = 'loading';
				render();
				void hydrateSessionOnDemand(sessionId).then((loaded) => {
					historyLoadStatus = loaded ? 'ready' : 'failed';
					render();
				});
				return;
			}

			render();
		});
	});
	}

  function toggleRoutingMenu(menu: PetChatRoutingMenuKind): void {
    if (!aiSettingsStore || thinkingSessionId) {
      return;
    }

    const currentSettings = aiSettingsStore.getSnapshot();
    const optionCount = getModelSwitchOptions(aiSettingsStore, currentSettings).length;

    if (optionCount <= 1) {
      return;
    }

    openRoutingMenu = openRoutingMenu === menu ? undefined : menu;
    if (openRoutingMenu) {
      openMenuSessionId = undefined;
      openMenuPosition = undefined;
    }
    render();
  }

  function selectModel(modelId: string | undefined): void {
    if (!aiSettingsStore || thinkingSessionId || !modelId) {
      return;
    }

    const currentSettings = aiSettingsStore.getSnapshot();
    const modelOptions = getModelSwitchOptions(aiSettingsStore, currentSettings);
    const nextModelId = modelOptions.find((candidate) => candidate === modelId);

    if (!nextModelId) {
      return;
    }

    aiSettingsStore.setSnapshot({
      ...currentSettings,
      modelId: nextModelId,
    });
    openRoutingMenu = undefined;
    resetRuntimeStatus();
    render();
  }

	function bindDialogs(): void {
		root.querySelectorAll<HTMLElement>('[data-chat-rename-cancel], [data-chat-delete-cancel]').forEach((control) => {
			control.addEventListener('click', () => {
				closeConversationManagement();
				render();
			});
		});

		const renameForm = root.querySelector<HTMLFormElement>('[data-chat-rename-form]');
		renameForm?.addEventListener('submit', (event) => {
			event.preventDefault();
			const input = root.querySelector<HTMLInputElement>('[data-chat-rename-input]');
			if (input) {
				saveRenamedSession(input);
			}
		});
		renameForm?.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeConversationManagement();
				render();
			}
		});

		root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')?.addEventListener('click', () => {
			deletePendingSession();
		});

		root.querySelector<HTMLElement>('[data-chat-delete-dialog] [role="dialog"]')?.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeConversationManagement();
				render();
			}
		});
	}

  function scrollMessagesToLatest(): void {
    const messagesElement = root.querySelector<HTMLElement>('[data-chat-messages]');
    if (!messagesElement) {
      return;
    }

    messagesElement.scrollTop = messagesElement.scrollHeight;
  }

  function queueSimulatedReply(sessionId: string): void {
    window.setTimeout(() => {
      const session = sessions.find((candidate) => candidate.id === sessionId);
      if (!session) {
        return;
      }

      thinkingSessionId = undefined;
      const completedEvent: AiChatEvent = {
        type: 'chat-completed',
        conversationId: session.id,
        messageId: getCurrentMessageId(session) ?? session.id,
      };
      traceChatLifecycleEvent(completedEvent);
      routePresenceFeedback(completedEvent);
      resetRuntimeStatus();
      const message: PetChatMessage = {
        id: createMessageId(),
        role: 'pet',
        text: SIMULATED_REPLY,
        includeInAiHistory: true,
        createdAt: Date.now(),
        parentId: getCurrentMessageId(session),
      };
      session.messages.push(message);
      markSessionMessageAppended(session);
      persistMessageAppended(session, message);
      render();
    }, SIMULATED_REPLY_DELAY_MS);
  }

  function toAiMessages(session: PetChatSession): AiChatStreamMessage[] {
    const currentMessageId = getCurrentMessageId(session);

    return getVisibleMessages(session)
      .filter((message) => message.includeInAiHistory)
      .map((message) => toAiMessage(message, message.id === currentMessageId));
  }

  function summarizeAiRequestAssembly(messages: readonly AiChatStreamMessage[]): AiChatTracePayloadSummary {
    const imageParts = messages.flatMap((message) => {
      if (!('parts' in message) || !Array.isArray(message.parts) || message.role !== 'user') {
        return [];
      }

      return message.parts.filter((part): part is Extract<AiChatMessagePart, { type: 'image' }> =>
        part.type === 'image',
      );
    });

    return {
      visibleMessageCount: messages.length,
      userImagePartCount: imageParts.length,
      imageMediaTypes: imageParts.map((part) => part.mediaType),
      imageSizeBytes: imageParts.map((part) => part.sizeBytes),
      imageDimensions: imageParts.map((part) =>
        part.width && part.height ? `${part.width}x${part.height}` : 'unknown',
      ),
      imageHasDataUrl: imageParts.map((part) => Boolean(part.dataUrl)),
    };
  }

  function toAiMessage(message: PetChatMessage, includeImageParts: boolean): AiChatStreamMessage {
    const role = message.role === 'user' ? 'user' : 'assistant';
    const imageParts = includeImageParts && role === 'user'
      ? toAiImageParts(message.attachments)
      : [];

    if (imageParts.length === 0) {
      return {
        role,
        content: message.text,
      };
    }

    const parts: AiChatMessagePart[] = message.text.trim()
      ? [{ type: 'text', text: message.text }, ...imageParts]
      : imageParts;
    const aiMessage: AiChatMessage = {
      role,
      content: message.text,
      parts,
    };

    return aiMessage;
  }

  function toAiImageParts(attachments: readonly ConversationMessageAttachment[] | undefined): AiChatMessagePart[] {
    if (!attachments || attachments.length === 0) {
      return [];
    }

    return attachments
      .filter((attachment) => attachment.kind === 'image' && attachment.aiDataUrl)
      .map((attachment) => ({
        type: 'image' as const,
        attachmentId: attachment.id,
        mediaType: attachment.mediaType,
        name: attachment.displayName,
        sizeBytes: attachment.sizeBytes,
        width: attachment.width,
        height: attachment.height,
        dataUrl: attachment.aiDataUrl,
      }));
  }

  function pushAssistantMessage(session: PetChatSession, text: string, includeInAiHistory = true): PetChatMessage {
    const message: PetChatMessage = {
      id: createMessageId(),
      role: 'pet',
      text,
      includeInAiHistory,
      createdAt: Date.now(),
      parentId: getCurrentMessageId(session),
    };

    session.messages.push(message);
    markSessionMessageAppended(session);
    return message;
  }

  function createAiFailureMessageMetadata(event: AiChatFailedEvent): ConversationMessageMetadata {
    const metadata: ConversationMessageMetadata = {
      errorCode: event.error,
    };
    const diagnosticSummary = event.diagnosticSummary;

    if (event.providerId) {
      metadata.providerId = event.providerId;
    }
    if (event.modelId) {
      metadata.modelId = event.modelId;
    }
    if (event.apiFormat) {
      metadata.apiFormat = event.apiFormat;
    }
    if (diagnosticSummary) {
      metadata.providerId = diagnosticSummary.providerId;
      metadata.modelId = diagnosticSummary.modelId;
      metadata.errorCode = diagnosticSummary.errorKind;
      metadata.failureStage = diagnosticSummary.failureStage;

      if (diagnosticSummary.apiFormat) {
        metadata.apiFormat = diagnosticSummary.apiFormat;
      }
      if (diagnosticSummary.endpointKind) {
        metadata.endpointKind = diagnosticSummary.endpointKind;
      }
      if (diagnosticSummary.baseURLOrigin) {
        metadata.baseURLOrigin = diagnosticSummary.baseURLOrigin;
      }
      if (diagnosticSummary.credentialSource) {
        metadata.credentialSource = diagnosticSummary.credentialSource;
      }
      if (diagnosticSummary.statusCode !== undefined) {
        metadata.statusCode = diagnosticSummary.statusCode;
      }
    }

    return metadata;
  }

  function pushAssistantErrorMessage(session: PetChatSession, event: AiChatFailedEvent): PetChatMessage {
    const errorKind = event.error;
    const message = pushAssistantMessage(session, ERROR_MESSAGES[errorKind], false);
    message.errorKind = errorKind;
    message.metadata = createAiFailureMessageMetadata(event);
    return message;
  }

  function findMessageIndex(session: PetChatSession, messageId: string | undefined): number {
    return messageId ? session.messages.findIndex((message) => message.id === messageId) : -1;
  }

  function setCurrentBranchFromMessage(session: PetChatSession, messageId: string): void {
    const childrenByParentId = getChildrenByParentId(session.messages);
    let currentMessageId = messageId;

    while (true) {
      const children = childrenByParentId.get(currentMessageId) ?? [];
      if (children.length === 0) {
        break;
      }

      currentMessageId = children[children.length - 1]?.id ?? currentMessageId;
    }

    session.currentMessageId = currentMessageId;
    session.updatedAt = Date.now();
    session.previewText = session.messages.find((message) => message.id === currentMessageId)?.text ?? session.previewText;
    session.messageCount = session.messages.length;
  }

  function switchSiblingBranch(messageId: string, direction: -1 | 1): void {
    if (thinkingSessionId) {
      return;
    }

    const session = getActiveSession();
    const message = session.messages.find((candidate) => candidate.id === messageId);
    if (!message) {
      return;
    }

    const siblings = message.parentId
      ? getChildrenByParentId(session.messages).get(message.parentId) ?? []
      : session.messages
          .filter((candidate) => !candidate.parentId)
          .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
    const currentIndex = siblings.findIndex((candidate) => candidate.id === message.id);
    const nextSibling = siblings[currentIndex + direction];
    if (!nextSibling) {
      return;
    }

    setCurrentBranchFromMessage(session, nextSibling.id);
    persistCurrentMessage(session);
    render();
  }

  function copyTextToClipboard(text: string): void {
    const clipboard = navigator.clipboard;
    if (!clipboard?.writeText) {
      return;
    }

    void clipboard.writeText(text);
  }

  function resetRuntimeStatus(): void {
    runtimeStatus = getIdleRuntimeStatus({
      respond,
      createResponder,
      routeCapability: getActiveRouteCapability(),
    });
  }

  function startReplyForSession(session: PetChatSession): void {
    thinkingSessionId = session.id;
    runtimeStatus = {
      kind: 'thinking',
      label: '正在思考',
      detail: '当前桌宠已经收到消息，正在等模型回应。',
    };
    render();
    const localThinkingEvent = createLocalThinkingStartedEvent(session);
    traceChatLifecycleEvent(localThinkingEvent);
    routePresenceFeedback(localThinkingEvent);

    if (respond || createResponder) {
      void queueAiReply(session.id);
      return;
    }

    queueSimulatedReply(session.id);
  }

  function retryFromMessage(messageId: string): void {
    if (thinkingSessionId) {
      return;
    }

    const session = getActiveSession();
    const index = findMessageIndex(session, messageId);
    if (index < 0) {
      return;
    }

    const message = session.messages[index];
    if (!message || message.role !== 'pet') {
      return;
    }

    session.currentMessageId = message.parentId;
    session.updatedAt = Date.now();
    persistCurrentMessage(session);
    startReplyForSession(session);
  }

  function regenerateFromMessage(messageId: string): void {
    if (thinkingSessionId) {
      return;
    }

    const session = getActiveSession();
    const index = findMessageIndex(session, messageId);
    if (index < 0) {
      return;
    }

    const message = session.messages[index];
    if (!message || message.role !== 'pet' || message.errorKind) {
      return;
    }

    session.currentMessageId = message.parentId;
    session.updatedAt = Date.now();
    persistCurrentMessage(session);
    startReplyForSession(session);
  }

  function startEditingMessage(messageId: string): void {
    if (thinkingSessionId) {
      return;
    }

    const session = getActiveSession();
    const message = session.messages.find((candidate) => candidate.id === messageId);
    if (!message || message.role !== 'user') {
      return;
    }

    editingMessageId = message.id;
    draftText = message.text;
    attachmentDrafts = [];
    attachmentDraftNotice = undefined;
    render();
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }

  function bindMessageActions(): void {
    root.querySelectorAll<HTMLButtonElement>('[data-chat-copy-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const session = getActiveSession();
        const message = session.messages.find((candidate) => candidate.id === button.dataset.chatMessageId);
        if (message) {
          copyTextToClipboard(message.text);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-copy-code]').forEach((button) => {
      button.addEventListener('click', () => {
        copyTextToClipboard(button.dataset.chatCopyText ?? '');
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-edit-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          startEditingMessage(messageId);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-regenerate-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          regenerateFromMessage(messageId);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-retry-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          retryFromMessage(messageId);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-branch-previous]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          switchSiblingBranch(messageId, -1);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-branch-next]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          switchSiblingBranch(messageId, 1);
        }
      });
    });
  }

  async function queueAiReply(sessionId: string): Promise<void> {
    if (!respond && !createResponder) {
      return;
    }

    const session = sessions.find((candidate) => candidate.id === sessionId);
    if (!session) {
      return;
    }

    let assistantMessage: PetChatMessage | undefined;

    try {
      const aiSettings = resolveCurrentAiSettings(aiSettingsStore);
      const activeRespond = createResponder && aiSettings
        ? await createResponder(aiSettings)
        : respond;

      if (!activeRespond) {
        throw new Error('AI responder is not available');
      }

      const messageId = getCurrentMessageId(session) ?? session.id;
      const traceId = createAiChatRoundTraceId(session.id, messageId);
      const aiMessages = toAiMessages(session);
      appendTrace({
        traceId,
        step: 'request-assembly',
        conversationId: session.id,
        messageId,
        payloadSummary: summarizeAiRequestAssembly(aiMessages),
        result: 'ok',
      });

      for await (const event of activeRespond({
        messages: aiMessages,
        conversationId: session.id,
        messageId,
        traceId,
        appendTrace,
      })) {
        traceChatLifecycleEvent(event);
        routePresenceFeedback(event);

        if (event.type === 'chat-started') {
          runtimeStatus = {
            kind: 'thinking',
            label: '正在思考',
            detail: '模型已开始处理这条消息。',
          };
          render();
          continue;
        }

        if (event.type === 'chat-text-delta') {
          runtimeStatus = {
            kind: 'streaming',
            label: '正在回复',
            detail: '文字回复正在流式到达，桌宠会保持轻量忙碌状态。',
          };
          const isFirstDelta = !assistantMessage;
          assistantMessage ??= pushAssistantMessage(session, '');
          assistantMessage.text += event.delta;
          session.updatedAt = Date.now();
          if (isFirstDelta) {
            persistMessageAppended(session, assistantMessage);
          } else {
            persistMessageContent(session, assistantMessage);
          }
          render();
          continue;
        }

        if (event.type === 'chat-failed') {
          thinkingSessionId = undefined;
          runtimeStatus = {
            kind: 'error',
            label: '连接需要处理',
            detail: ERROR_MESSAGES[event.error],
          };
          const errorMessage = pushAssistantErrorMessage(session, event);
          persistMessageAppended(session, errorMessage);
          render();
          return;
        }

        if (event.type === 'pet-emotion-suggested') {
          runtimeStatus = {
            kind: 'emotion',
            label: '收到情绪建议',
            detail: `模型建议桌宠表现为${EMOTION_LABELS[event.emotion]}。`,
          };
          persistEmotionSuggestion(session, event, assistantMessage);
          options.onPetEmotionSuggested?.(event);
          render();
          continue;
        }

        if (event.type === 'pet-action-suggested') {
          runtimeStatus = {
            kind: 'action',
            label: '收到动作建议',
            detail: `动作建议已交给聊天桌宠舞台处理：${getPetActionIntentLabel(event)}。`,
          };
          persistPetActionSuggestion(session, event, assistantMessage);
          void dispatchPetActionSuggestion(event);
          render();
          continue;
        }

        if (event.type === 'chat-completed') {
          thinkingSessionId = undefined;
          if (assistantMessage && canGenerateTitleForCompletedReply(session, assistantMessage)) {
            runConversationTitleTask(session.id, assistantMessage.id);
          }
          if (runtimeStatus.kind === 'thinking' || runtimeStatus.kind === 'streaming') {
            resetRuntimeStatus();
          }
          render();
          return;
        }
      }
    } catch {
      const failedEvent: AiChatEvent = {
        type: 'chat-failed',
        conversationId: session.id,
        messageId: getCurrentMessageId(session),
        error: 'provider-unavailable',
        recoverable: true,
      };
      traceChatLifecycleEvent(failedEvent);
      routePresenceFeedback(failedEvent);
      runtimeStatus = {
        kind: 'error',
        label: '连接需要处理',
        detail: ERROR_MESSAGES['provider-unavailable'],
      };
      const errorMessage = pushAssistantErrorMessage(session, failedEvent);
      persistMessageAppended(session, errorMessage);
    }

    thinkingSessionId = undefined;
    if (runtimeStatus.kind === 'thinking' || runtimeStatus.kind === 'streaming') {
      resetRuntimeStatus();
    }
    render();
  }

  async function submitMessage(input: HTMLTextAreaElement): Promise<void> {
    const text = input.value.trim();
    if (!canSubmitDraft(input.value)) {
      if (hasBlockingAttachmentCapabilityWarning()) {
        attachmentDraftNotice = IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE;
        render();
      }
      return;
    }
    const messageText = text || '请看看这张图片。';
    draftText = input.value;

    const session = getActiveSession();
    if (editingMessageId) {
      const messageIndex = findMessageIndex(session, editingMessageId);
      const message = session.messages[messageIndex];
      if (!message || message.role !== 'user') {
        editingMessageId = undefined;
        draftText = messageText;
        render();
        return;
      }

      const editedMessage: PetChatMessage = {
        id: createMessageId(),
        role: 'user',
        text: messageText,
        includeInAiHistory: true,
        createdAt: Date.now(),
        parentId: message.parentId,
      };
      if (attachmentDrafts.length > 0) {
        try {
          isSavingAttachments = true;
          render();
          editedMessage.attachments = await createMessageAttachmentsFromDrafts(attachmentDrafts, session.id, editedMessage.id, editedMessage.createdAt);
        } catch {
          isSavingAttachments = false;
          attachmentDraftNotice = IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE;
          render();
          return;
        }
      }
      session.messages.push(editedMessage);
      markSessionMessageAppended(session);
      persistMessageAppended(session, editedMessage);
      maybeApplyFirstUserMessageFallbackTitle(session, editedMessage);
      editingMessageId = undefined;
      draftText = '';
      attachmentDrafts = [];
      attachmentDraftNotice = undefined;
      isSavingAttachments = false;
      input.value = '';
      root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
      startReplyForSession(session);
      return;
    }

    const message: PetChatMessage = {
      id: createMessageId(),
      role: 'user',
      text: messageText,
      includeInAiHistory: true,
      createdAt: Date.now(),
      parentId: getCurrentMessageId(session),
    };
    if (attachmentDrafts.length > 0) {
      try {
        isSavingAttachments = true;
        render();
        message.attachments = await createMessageAttachmentsFromDrafts(attachmentDrafts, session.id, message.id, message.createdAt);
      } catch {
        isSavingAttachments = false;
        attachmentDraftNotice = IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE;
        render();
        return;
      }
    }
    session.messages.push(message);
    markSessionMessageAppended(session);
    persistMessageAppended(session, message);
    maybeApplyFirstUserMessageFallbackTitle(session, message);
    draftText = '';
    attachmentDrafts = [];
    attachmentDraftNotice = undefined;
    isSavingAttachments = false;
    input.value = '';
    root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
    startReplyForSession(session);
  }

  function bindComposer(): void {
    const form = root.querySelector<HTMLFormElement>('[data-chat-composer]');
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');
    const attach = root.querySelector<HTMLButtonElement>('[data-chat-attach]');
    const attachmentInput = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]');

    if (!form || !input || !send) {
      return;
    }

    const composerInput = input;
    const composerSend = send;
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.addEventListener('click', (event) => {
      (event.currentTarget as HTMLButtonElement).blur();
      toggleRoutingMenu('model');
    });
    root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]').forEach((button) => {
      button.addEventListener('click', () => {
        selectModel(button.dataset.chatModelOption);
      });
    });

    function syncSendState(): void {
      draftText = composerInput.value;
      composerSend.disabled = !canSubmitDraft(composerInput.value);
    }

    attach?.addEventListener('click', () => {
      if (thinkingSessionId) {
        return;
      }

      attach.blur();
      attachmentInput?.click();
    });
    attachmentInput?.addEventListener('change', () => {
      const files = Array.from(attachmentInput.files ?? []);
      attachmentInput.value = '';
      if (files.length === 0) {
        return;
      }

      draftText = composerInput.value;
      attachmentDraftNotice = undefined;
      void appendChatImageAttachmentDrafts({
        existingAttachments: attachmentDrafts,
        files,
        createId: createAttachmentId,
      }).then((result) => {
        attachmentDrafts = [...attachmentDrafts, ...result.attachments];
        attachmentDraftNotice = getAttachmentErrorMessage(result.errors);
        render();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-chat-remove-attachment]').forEach((button) => {
      button.addEventListener('click', () => {
        const attachmentId = button.dataset.chatAttachmentId;
        if (!attachmentId || thinkingSessionId) {
          return;
        }

        draftText = composerInput.value;
        attachmentDrafts = attachmentDrafts.filter((attachment) => attachment.id !== attachmentId);
        attachmentDraftNotice = undefined;
        render();
      });
    });
    input.addEventListener('input', syncSendState);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || isComposingInputText(event)) {
        return;
      }

      event.preventDefault();
      void submitMessage(composerInput);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void submitMessage(composerInput);
    });
    send.addEventListener('click', () => {
      void submitMessage(composerInput);
    });
    syncSendState();
  }

	ensureCompanionStageRequestListener();
  render();
  void hydrateFromConversationStore();
}
