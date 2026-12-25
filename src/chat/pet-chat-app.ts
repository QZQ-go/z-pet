import { inspectAiModelPoolReadiness, resolveAiChatReadiness, resolveAiModelPoolReadiness, type AiCredentialStatus, type AiCredentialStatusReader, type AiChatReadiness, type AiModelPoolReadiness } from '../ai/ai-chat-readiness';
import { AI_SETTINGS_KEY } from '../ai/ai-settings-store';
import type { AiChatEvent, AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiModelSelection, AiSettingsSnapshot, AiSettingsStore } from '../ai/ai-settings-store';
import { createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import { createEmojiEmotionPetActionIntent, extractEmojiEmotionSignal } from '../ai/emoji-emotion-router';
import {
  appendChatImageAttachmentDrafts,
  CHAT_IMAGE_ATTACHMENT_ACCEPT,
  CHAT_IMAGE_ATTACHMENT_MAX_COUNT,
} from './chat-attachment-draft';
import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import type { ConversationMessageAttachment, ConversationSessionStore } from './conversation-store';
import type { AiChatPresenceFeedbackSignal } from './pet-chat-presence-feedback-router';
import type { AiChatTraceStore } from './pet-chat-observability';
import {
	createPetChatExecutionOwner,
	type PetChatExecutionOwner,
} from './pet-chat-execution-owner';
import type { PetChatCompanionStageSnapshot } from './pet-chat-companion-stage';
import {
	createPetChatCompanionStageLifecycleController,
} from './pet-chat-companion-stage-lifecycle';
import type {
	PetChatHandoffEmit,
	PetChatHandoffListen,
} from '../shell/pet-chat-handoff';
import { getPetContextMenuGroups, type PetContextMenuActionId } from '../pet-app/pet-context-menu-actions';
import { closePetChatWindow } from '../shell/pet-chat-window';
import { openPetConsoleWindow } from '../shell/pet-console-window';
import { createPetWindowController } from '../shell/pet-window';
import {
	tauriPetVisibilityReasonController,
	type PetVisibilityReasonController,
} from '../shell/pet-visibility-reason';
import { resolvePetFeedbackTarget } from '../runtime/pet-feedback-target';
import type { PetPreferences } from '../state/pet-preferences';
import type { PetStageViewportLayout } from '../runtime/pet-stage-viewport';
import {
	DEFAULT_PET_CHAT_STAGE_PROFILE,
	sanitizePetChatStageProfile,
	type PetChatStageProfile,
} from '../state/pet-chat-stage-profile';
import type { PetPreferencesOperations } from '../state/pet-preferences-service-operations';
import type { PetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import type { InstalledAssetRegistry } from '../asset-store/pet-asset-registry';
import type { ConversationTitleGenerator } from './conversation-title-generator';
import { escapeHtml } from './chat-html';
import { createMessageCopyFeedback, writeClipboardText } from './pet-chat-message-actions';
import { openPetChatTextMenu, type PetChatTextMenuHandle } from './pet-chat-text-menu';
import { openPetChatFileLinkMenu, type PetChatFileLinkMenuHandle } from './pet-chat-file-link-menu';
import { getChatRecoveryTarget, isRecoverableChatMessage } from './pet-chat-recovery';
import { isAssistantDesktopAvailable, type AssistantClient } from '../assistant/assistant-client';
import type { PetAssistantSpaceIdentity } from '../shell/pet-assistant-space-window';
import { openPetStoryWindow } from '../shell/pet-story-window';
import {
	renderAttachmentDrafts,
	renderRoutingMenu,
	bindChatModelMenu,
} from './pet-chat-composer-rendering';
import {
	HISTORY_TAB_STATUS_ARIA, PET_CHAT_SIDEBAR_TOGGLE_STATUS_ARIA, renderPetChatLayout, type PetChatLayoutVariant, type PetChatSessionRowStatus,
	type PetChatSidebarToggleStatus,
} from './pet-chat-layout';
import { renderPetChatLayoutInto } from './pet-chat-layout-dom';
import { getLatestContextBudgetMessage, renderContextBudgetFeedback } from './pet-chat-context-budget-feedback';
import { resolvePetChatLayoutVariant } from './pet-chat-layout-variant';
import { createPetChatSidebarResizeController } from './pet-chat-sidebar-resize';
import {
	canForkChatReply,
	renderMessage,
	renderPetChatMessageContent,
	type PetChatMessageEditingState,
	type ResolvedPetChatCompanionIdentity,
} from './pet-chat-message-rendering';
import {
	deriveFallbackSessionTitleFromFirstUserMessage,
	getCurrentMessageId,
	getSessionTitle,
	getVisibleMessages,
	hydrateConversationSession,
	fromPersistedDate,
	hydrateConversationSessionSummary,
	markSessionMessageAppended,
	getPersistedSessionTitle,
	type PetChatHistoryLoadStatus,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';
import type { PetChatDraftState } from './pet-chat-draft-state';
import { createPetChatSessionSearchController, renderMessageSearchPreview } from './pet-chat-session-search';
import {
	getEditableUserMessage,
	resolveNewSession,
} from './pet-chat-session-actions';
import {
	createPetChatSessionDialogStateController,
	type PetChatContextMenuPosition,
} from './pet-chat-session-dialog-state';
import { createPetChatSessionManagementController, findSessionRowForFocus } from './pet-chat-session-management-controller';
import { createMessageAttachmentsFromDrafts } from './pet-chat-attachment-flow';
import {
	getIdleRuntimeStatus,
	getStreamingRuntimeStatus,
	getSubmittedThinkingRuntimeStatus,
	type PetChatRouteCapability,
	type PetChatRuntimeStatus,
} from './pet-chat-runtime-status';
import type {
	PetChatResponder,
	PetChatResponderFactory,
	PetChatResponderTurnContext,
} from './pet-chat-reply-controller';
import { PET_CHAT_DEMO_MODE_LABEL } from './pet-chat-demo-responder';
import { applyFirstUserMessageFallbackTitle, canGenerateTitleForCompletedReply } from './pet-chat-title-task';
import { createLocalThinkingStartedEvent } from './pet-chat-lifecycle-events';
import {
	getModelSwitchOptions,
	getChatModelKey,
	getRouteCapabilityFromSettings,
	getRouteVisionCapabilityFromSettings,
	resolveCurrentAiSettings,
} from './pet-chat-ai-routing-state';
import {
	createPetChatConnectionIntent,
	type PetChatConnectionIntent,
	type PetChatConnectionIntentResult,
	type PetChatConnectionSelection,
} from './pet-chat-connection-intent';
import { bindComposingTextInput, captureTextInputSelection, restoreTextInputSelection } from '../text-input';
import {
	isHostedTurnActive,
	RECEIPT_PENDING,
	createVisibleInterruptedTurnContext,
	type HostedChatClient,
	type HostedChatSnapshot,
	type HostedTurn,
} from './hosted-chat';
import {
	COMPANION_MESSAGES_PER_PAGE as messagePageSize, firstVisibleMessage, localDateOf, prependPage,
	renderDatedTimeline, restoreVisibleMessage,
} from './pet-chat-companion-timeline';
import { resolveCompanionForSend, companionSubmission } from './companion-chat';
import type { CompanionTarget } from './hosted-chat';
import { createAiMessage } from './pet-chat-ai-message-projection';
import { hostedReplyText } from './pet-chat-hosted-work-events';
import { hostedStageTurnId, isHostedStageTurn, projectHostedChatSession } from './pet-chat-hosted-turns';

export type { PetChatRouteCapability } from './pet-chat-runtime-status';
export { createPetChatExecutionOwner, type PetChatExecutionOwner } from './pet-chat-execution-owner';
type PetChatRoutingMenuKind = 'model';

export type {
	PetChatResponder,
	PetChatResponderFactory,
	PetChatResponderInput,
} from './pet-chat-reply-controller';

export interface PetChatCompanionIdentity {
  name?: string;
  avatarSrc?: string;
  suiteId?: string;
}

export interface PetChatLocateTarget {
  suiteId?: string;
  sessionId: string;
  messageId?: string;
}

export interface MountPetChatAppOptions {
  executionMode?: 'hosted' | 'local';
  hostedChat?: HostedChatClient;
  assistantClient?: AssistantClient;
  onOpenAssistantSpace?: (identity: PetAssistantSpaceIdentity) => Promise<void>;
  respond?: PetChatResponder;
  createResponder?: PetChatResponderFactory;
  captureResponderContext?: (suiteId: string | undefined, settings: AiSettingsSnapshot, query: string) => PetChatResponderTurnContext;
  aiSettingsStore?: AiSettingsStore;
  requireAiConfiguration?: boolean;
  /** ZP-2026-0086：离线演示模式——本地确定性回复，明确标记非真实 AI；不进入真实会话存储。 */
  demoMode?: boolean;
  /** ZP-2026-0086：挂载时恢复的输入框草稿（演示/恢复重建时保留用户输入）。 */
  initialDraftText?: string;
  /** Window-lifetime composer draft snapshot used when the chat surface remounts. */
  initialDraftState?: PetChatDraftState & { sessionId?: string };
  /** ZP-2026-0084：AI 持久化 degraded 时提供，readiness 显示存储不可用而非“尚未配置”。 */
  aiPersistenceFailure?: {
    reason: 'timeout' | 'load-failed';
    /** 重试加载 AI 持久化（由 bootstrap 层提供 remount）；缺省回退 readiness 刷新。 */
    retry?: () => void;
  };
  conversationPersistenceFailure?: { retry: () => void };
  readCredentialStatus?: AiCredentialStatusReader;
  routeCapability?: PetChatRouteCapability;
  modelLabel?: string;
  companionIdentity?: PetChatCompanionIdentity;
  onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
  onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void | Promise<void>;
  onPresenceFeedback?: (event: AiChatPresenceFeedbackSignal) => void | Promise<void>;
  conversationStore?: ConversationSessionStore;
  titleGenerator?: ConversationTitleGenerator;
  attachmentStorage?: ChatAttachmentStorageDriver;
  layoutVariant?: PetChatLayoutVariant;
  traceStore?: AiChatTraceStore;
  /** Switch to this session / message after the initial history hydration. */
  initialFocusTarget?: PetChatLocateTarget;
  /** Explicit connection entry intent, applied after history hydration. */
  initialConnectionIntent?: PetChatConnectionIntent;
  initialConnectionIntentResult?: PetChatConnectionIntentResult;
  onConnectionIntentResult?: (result: PetChatConnectionIntentResult, intent: PetChatConnectionIntent) => void;
  onRetryConnectionIntent?: (intent: PetChatConnectionIntent) => void;
	companionStageSnapshot?: PetChatCompanionStageSnapshot;
	/** Full operations enable the host-executed application tools (ZP-2026-0073). */
	petPreferencesOperations?: PetPreferencesOperations;
	petPreferencesRepositoryService?: PetPreferencesRepositoryService;
	installedAssetRegistry?: InstalledAssetRegistry;
	companionStageEmit?: PetChatHandoffEmit;
	companionStageRequestListen?: PetChatHandoffListen;
	presenceCommandListen?: PetChatHandoffListen;
	visibilityReasonController?: PetVisibilityReasonController;
	/** Optional view-independent execution owner preserved across controller remounts (ZP-2026-0193). */
	executionOwner?: PetChatExecutionOwner;
}

export interface PetChatAppController {
  openCompanion?(options?: { focus?: boolean; selectModel?: boolean }): Promise<void>;
  setWindowHidden(hidden: boolean): void;
  setCompanionStagePreferences(preferences: PetPreferences): void;
  setCompanionIdentity(companionIdentity: PetChatCompanionIdentity): void;
  cancelReply(): void;
  /** Switch to a session and bring a message into view (quick input bubble entry). */
  locateMessage(target: PetChatLocateTarget): Promise<void>;
  /** Read the active conversation's in-memory composer draft for remounts. */
  getDraftText(): string;
  getDraftState(): PetChatDraftState & { sessionId: string };
  /** Apply an explicit connection-scoped chat entry. */
  applyConnectionIntent(intent: PetChatConnectionIntent): Promise<PetChatConnectionIntentResult>;
  isConnectionIntentBusy(): boolean;
  dispose(options?: { preserveExecution?: boolean }): void;
}

const IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE = '当前模型还不能看图，图片会保留在草稿里；换成支持视觉的模型或配置图像理解模型后再发送。';
const IMAGE_ATTACHMENT_DELEGATED_MESSAGE = '当前模型不直接看图；附件将交给已配置的图像理解模型分析。';
const IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE = '图片保存失败，草稿还在；请稍后再试一次。';
const HOSTED_READ_REPLIES_KEY = 'zpet.hosted-chat.read-replies';
const HOSTED_FORK_REQUEST_KEY = 'zpet.hosted-chat.fork-request';
/** The host lists turns only for the canonical active suite; see rereadHistoryAfterSuiteChange. */
const ACTIVE_SUITE_MISMATCH = 'active-suite-mismatch';
const HOSTED_READ_REPLIES_LIMIT = 128;
const connectionIntentStoreOwners = new WeakMap<ConversationSessionStore, object>();

const COMPANION_MENU_ID = 'pet-chat-companion-menu';
/** Gap between the stage menu button and the menu it opens. */
const COMPANION_MENU_TRIGGER_GAP = 6;

interface PetChatCompanionMenuState extends PetChatContextMenuPosition {
	/**
	 * Set when the menu came from the stage menu button. The menu then
	 * right-aligns to the button instead of the raw pointer position.
	 */
	trigger?: { right: number; bottom: number };
}

function resolveCompanionIdentity(input: PetChatCompanionIdentity | undefined): ResolvedPetChatCompanionIdentity {
  const defaultPersona = createDefaultPetAiPersona();
  if (!input) {
    return {
      name: defaultPersona.identity.name || '当前桌宠',
      avatarSrc: '',
    };
  }

  const name = input.name?.trim() || defaultPersona.identity.name || '当前桌宠';
  const avatarSrc = input.avatarSrc?.trim() ?? '';

  return { name, avatarSrc, suiteId: input.suiteId?.trim() || undefined };
}

function isComposingInputText(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

function getAttachmentErrorMessage(errors: readonly { message: string }[]): string | undefined {
  return errors[0]?.message;
}

function renderCompanionStageShell({
  isEnabled,
  isFolded,
}: {
  isEnabled: boolean;
  isFolded: boolean;
}): string {
  return `
    <aside class="pet-chat-companion-stage" data-chat-companion-stage data-chat-companion-stage-enabled="${isEnabled ? 'true' : 'false'}" data-chat-companion-stage-folded="${isFolded ? 'true' : 'false'}" data-chat-companion-stage-mode="full" aria-label="聊天桌宠舞台" aria-hidden="${isFolded ? 'true' : 'false'}"${isFolded ? ' inert' : ''}>
      <div class="pet-chat-companion-stage__runtime" data-chat-companion-stage-runtime></div>
      <div class="pet-chat-companion-stage__floor" aria-hidden="true"></div>
      ${isEnabled ? renderCompanionStageMenuButton() : ''}
    </aside>
  `.trim();
}

/** 齿轮与交互蓝图命令入口同形；默认浅色由 chat.css 的按钮规则压住。 */
const COMPANION_STAGE_MENU_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>';

/** Always-visible entry to the shared chat-docked pet menu. */
function renderCompanionStageMenuButton(): string {
  return `
    <button class="pet-ui-button pet-ui-menu-trigger pet-chat-companion-stage__menu-trigger" data-chat-companion-menu-button type="button" aria-label="桌宠菜单" title="桌宠菜单" aria-haspopup="menu" aria-expanded="false">${COMPANION_STAGE_MENU_ICON}</button>
  `.trim();
}

const SESSION_ROW_STATUS_LABELS: Record<PetChatSessionRowStatus, string> = {
	handoff: '待接手',
	running: '进行中',
	failed: '失败',
	interrupted: '已中断',
	unread: '已完成',
};

const SESSION_ROW_STATUS_PRIORITY: Record<PetChatSessionRowStatus, number> = {
	handoff: 5,
	running: 4,
	failed: 3,
	interrupted: 2,
	unread: 1,
};

function conversationIcon(main: boolean): string {
	const path = main
		? '<path d="M12 20.5 3.8 12a5.5 5.5 0 0 1 7.8-7.7l.4.4.4-.4a5.5 5.5 0 0 1 7.8 7.7Z"/>'
		: '<path d="M21 11.5a8.5 8.5 0 0 1-8.7 8.5 10 10 0 0 1-4.1-.9L3 21l1.6-5.1A8.5 8.5 0 0 1 3 11.5a9 9 0 0 1 18 0Z"/>';
	return `<svg class="pet-chat-history__icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

function renderSessionRow(
	session: PetChatSession,
	activeSessionId: string,
	openMenuSessionId: string | undefined,
	status?: PetChatSessionRowStatus,
	search?: { query: string; preview?: string; message?: { id: string; createdAt: string; content: string } },
): string {
	const title = getSessionTitle(session, activeSessionId);
	const isActive = session.id === activeSessionId;
	const isMenuOpen = session.id === openMenuSessionId;
	const escapedSessionId = escapeHtml(session.id);
	const menuId = `pet-chat-session-menu-${escapedSessionId}`;
	const match = search?.message;
	const preview = match?.content ?? search?.preview;
	const matchAttr = match ? ` data-chat-search-message-id="${escapeHtml(match.id)}"` : '';
	const date = match ? localDateOf(fromPersistedDate(match.createdAt)) : undefined;
	const statusAttr = status ? ` data-chat-session-status="${status}"` : '';
	const statusBadgeHtml = status
		? `<span class="pet-chat-history__status" data-chat-session-status-badge="${status}">${SESSION_ROW_STATUS_LABELS[status]}</span>`
		: '';

	return `
		<div class="pet-chat-history__item" data-chat-session-item data-chat-session-active="${isActive ? 'true' : 'false'}"${statusAttr}>
			<button class="pet-ui-sidebar-row pet-ui-sidebar-row--quiet pet-chat-history__row" data-chat-session-row data-chat-session-id="${escapedSessionId}"${matchAttr} type="button" aria-haspopup="menu" aria-expanded="${isMenuOpen ? 'true' : 'false'}" aria-controls="${menuId}"${isActive && !match ? ' aria-current="page"' : ''}>
				${conversationIcon(Boolean(session.companionDay))}
				<span class="pet-chat-history__row-copy">
					<strong title="${escapeHtml(title)}">${escapeHtml(title)}</strong>
					${date ? `<time datetime="${date}">${date}</time>` : ''}
					${preview && search ? `<small data-chat-session-search-preview>${renderMessageSearchPreview(preview, search.query)}</small>` : ''}
				</span>
				${statusBadgeHtml}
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
		<div id="${menuId}" class="pet-chat-history__menu pet-ui-menu" data-chat-session-menu data-chat-session-id="${escapedSessionId}" role="menu" style="--pet-chat-history-menu-x: ${x}px; --pet-chat-history-menu-y: ${y}px;">
			${session.companionDay ? '' : `<button class="pet-ui-menu__item" data-chat-session-rename data-chat-session-id="${escapedSessionId}" type="button" role="menuitem">重命名</button>`}
			<button class="pet-ui-menu__item pet-ui-menu__item--danger" data-chat-session-delete data-chat-session-id="${escapedSessionId}" data-destructive="true" type="button" role="menuitem">${session.companionDay ? '删除主聊天记录' : '删除'}</button>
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
		<div id="${COMPANION_MENU_ID}" class="pet-chat-companion-menu pet-context-menu" data-chat-companion-menu role="menu" style="--pet-chat-history-menu-x: ${x}px; --pet-chat-history-menu-y: ${y}px;">
			${groups.map((group, index) => `
				${index > 0 ? '<div class="pet-context-menu__separator" role="separator"></div>' : ''}
				<div class="pet-context-menu__group${group.kind === 'danger' ? ' pet-context-menu__group--danger' : ''}" role="group" aria-label="${escapeHtml(group.label)}">
					${group.actions.map((action) => `<button class="pet-context-menu__action" data-chat-companion-action="${escapeHtml(action.id)}" ${action.destructive ? 'data-destructive="true" ' : ''}type="button" role="menuitem">${escapeHtml(action.label)}</button>`).join('')}
				</div>
			`.trim()).join('')}
		</div>
	`.trim();
}

function resolveCompanionStageProfile(snapshot: PetChatCompanionStageSnapshot | undefined): PetChatStageProfile | undefined {
	const library = snapshot?.preferences.suiteLibrary;
	const suite = library?.suites.find((candidate) => candidate.id === library.activeSuiteId) ?? library?.suites[0];
	return suite?.chatStage;
}

function renderCompanionStageAdjustmentPanel(
	profile: PetChatStageProfile,
	isSaving: boolean,
	notice?: string,
): string {
	return `
		<section class="pet-chat-stage-adjustment" data-chat-stage-adjustment role="dialog" aria-label="调整聊天舞台">
			<header class="pet-chat-stage-adjustment__header">
				<strong>调整聊天舞台</strong>
				<span>当前套组</span>
			</header>
			<label class="pet-chat-stage-adjustment__scale">
				<span>大小 <output data-chat-stage-scale-output aria-live="polite">${Math.round(profile.scaleMultiplier * 100)}%</output></span>
				<input data-chat-stage-scale type="range" min="0.5" max="2" step="0.01" value="${profile.scaleMultiplier}" aria-label="聊天舞台大小" aria-describedby="chat-stage-scale-range">
			</label>
			<p class="pet-chat-stage-adjustment__hint" id="chat-stage-scale-range"></p>
			<p class="pet-chat-stage-adjustment__hint">拖动桌宠调整位置 · 方向键微调</p>
			<div class="pet-chat-stage-adjustment__actions">
				<button class="pet-resize-action" data-chat-stage-recommend type="button" disabled aria-describedby="chat-stage-recommendation-hint">预览推荐位置</button>
				<span class="pet-chat-stage-adjustment__hint" id="chat-stage-recommendation-hint"></span>
			</div>
			<div class="pet-chat-stage-adjustment__actions">
				<button class="pet-resize-action pet-chat-stage-adjustment__reset" data-chat-stage-reset type="button"${isSaving ? ' disabled' : ''}>恢复默认</button>
				<span class="pet-chat-stage-adjustment__spacer"></span>
				<button class="pet-resize-action pet-chat-stage-adjustment__save" data-chat-stage-save type="button"${isSaving ? ' disabled' : ''}>${isSaving ? '保存中…' : '保存'}</button>
				<span aria-hidden="true">|</span>
				<button class="pet-resize-action pet-chat-stage-adjustment__cancel" data-chat-stage-cancel type="button"${isSaving ? ' disabled' : ''}>取消</button>
			</div>
			<p class="pet-chat-stage-adjustment__status" data-chat-stage-adjustment-status aria-live="polite">${notice ? escapeHtml(notice) : ''}</p>
		</section>
	`.trim();
}

function renderRenameDialog(session: PetChatSession | undefined, activeSessionId: string, renameDraft: string): string {
	if (!session) {
		return '';
	}

	const title = renameDraft || getSessionTitle(session, activeSessionId);

	return `
		<div class="pet-ui-modal" data-chat-rename-dialog>
			<div class="pet-ui-modal__scrim" data-chat-rename-cancel></div>
			<form class="pet-ui-dialog" data-chat-rename-form role="dialog" aria-modal="true" aria-labelledby="pet-chat-rename-title">
				<div class="pet-ui-dialog__copy">
					<h3 id="pet-chat-rename-title" class="pet-ui-dialog__title">重命名对话</h3>
					<p class="pet-ui-dialog__body">修改名称不会影响聊天记录。</p>
				</div>
				<label class="pet-ui-compact-field" for="pet-chat-rename-input">
					<span>对话名称</span>
					<input id="pet-chat-rename-input" class="pet-ui-text-input" data-chat-rename-input name="title" value="${escapeHtml(title)}" maxlength="60" autocomplete="off" />
				</label>
				<div class="pet-ui-dialog__actions pet-ui-dialog__actions--comfortable">
					<button class="pet-ui-button pet-ui-button--ghost" data-chat-rename-cancel type="button">取消</button>
					<button class="pet-ui-button pet-ui-button--primary" data-chat-rename-save type="submit">保存</button>
				</div>
			</form>
		</div>
	`.trim();
}

function renderDeleteDialog(
	session: PetChatSession | undefined,
	activeSessionId: string,
	options: { isBusy: boolean; isStopping: boolean; error?: string } = { isBusy: false, isStopping: false },
): string {
	if (!session) {
		return '';
	}

	const showActiveWarning = options.isBusy || options.isStopping || Boolean(options.error);
	const bodyText = session.companionDay
		? `${showActiveWarning ? '将先停止当前回复，再' : '将'}永久删除所有日期的主聊天消息和工具记录，无法撤销。模型选择和私人记忆会保留，已执行的操作不会撤销。下次发送时会开始新的主聊天。`
		: showActiveWarning
		? '该对话仍有正在进行的操作。确认后将先停止该对话的当前轮次，再永久删除本地聊天记录；其他对话不受影响，已经完成的文件或命令操作不会撤销。'
		: '这会永久删除该对话的本地聊天记录。删除后会自动切换到最近一段对话；如果没有剩余对话，会创建一段新的空白对话。';
	const confirmLabel = options.isStopping
		? '正在停止并删除…'
		: options.error
			? '重试停止并删除'
			: showActiveWarning
				? session.companionDay ? '停止并删除记录' : '停止并删除对话'
				: session.companionDay ? '删除全部记录' : '删除对话';
	const disabledAttr = options.isStopping ? ' disabled' : '';

	return `
		<div class="pet-ui-modal" data-chat-delete-dialog${options.isStopping ? ' data-chat-delete-busy="true"' : ''}>
			<div class="pet-ui-modal__scrim" data-chat-delete-cancel></div>
			<section class="pet-ui-dialog" role="dialog" aria-modal="true" aria-labelledby="pet-chat-delete-title" tabindex="-1">
				<div class="pet-ui-dialog__copy">
					<h3 id="pet-chat-delete-title" class="pet-ui-dialog__title">${session.companionDay ? '删除全部主聊天记录？' : `删除“${escapeHtml(getSessionTitle(session, activeSessionId))}”？`}</h3>
					<p class="pet-ui-dialog__body">${bodyText}</p>
					${options.error ? `<p class="pet-ui-dialog__error" data-chat-delete-error role="alert">${escapeHtml(options.error)}</p>` : ''}
				</div>
				<div class="pet-ui-dialog__actions pet-ui-dialog__actions--comfortable">
					<button class="pet-ui-button pet-ui-button--ghost" data-chat-delete-cancel type="button"${disabledAttr}>取消</button>
					<button class="pet-ui-button pet-ui-button--danger" data-chat-delete-confirm type="button"${disabledAttr}>${confirmLabel}</button>
				</div>
			</section>
		</div>
	`.trim();
}

export function mountPetChatApp(root: HTMLElement, options: MountPetChatAppOptions = {}): PetChatAppController {
	type ChatOperationIdentity = Readonly<{ suiteId?: string; sessionId: string; generation: number }>;
	type SuiteHistoryIdentity = Readonly<{ suiteId?: string; generation: number }>;
	const hostedChat = options.hostedChat;
	const dual = Boolean(hostedChat?.resolveCompanion && options.conversationStore && !options.demoMode);
	// The suite's main chat is one conversation (ZP-2026-0225); a session with
	// `companionDay` is that chat, and the host alone decides which ID it has.
	let companionTarget: CompanionTarget | undefined;
	let navigationRevision = 0;
	let lastWorkId: string | undefined;
	let loadingEarlier = false;
	const readingPositions = new Map<string, number>();
	let sidebarScrollTop = 0;
	const draftKeys = new Map<string, string>();

	const usesHostedChat = options.executionMode === 'hosted' || Boolean(hostedChat);
	const connectionIntentStoreOwner = {};
	if (options.conversationStore) connectionIntentStoreOwners.set(options.conversationStore, connectionIntentStoreOwner);
	let companionIdentity = resolveCompanionIdentity(options.companionIdentity);
	const executionOwner = options.executionOwner ?? createPetChatExecutionOwner({
		executionMode: usesHostedChat ? 'hosted' : 'local',
		assistantClient: options.assistantClient,
		onOpenAssistantSpace: options.onOpenAssistantSpace,
		aiSettingsStore: options.aiSettingsStore,
		companionIdentity: { suiteId: companionIdentity.suiteId, name: companionIdentity.name },
		onPetEmotionSuggested: options.onPetEmotionSuggested,
		onPetActionSuggested: options.onPetActionSuggested,
		onPresenceFeedback: options.onPresenceFeedback,
		conversationStore: options.conversationStore,
		titleGenerator: options.titleGenerator,
		attachmentStorage: options.attachmentStorage,
		traceStore: options.traceStore,
		petPreferencesOperations: options.petPreferencesOperations,
		petPreferencesRepositoryService: options.petPreferencesRepositoryService,
		installedAssetRegistry: options.installedAssetRegistry,
	});
	const sessionRuntimeStatuses = executionOwner.sessionRuntimeStatuses;
	const unreadCompletedSessions = executionOwner.unreadCompletedSessions;
	const sessionTerminalStatuses = executionOwner.sessionTerminalStatuses;
	const assistantConversationStatuses = executionOwner.assistantConversationStatuses;
	let isRendering = false;
	const sessionDialogState = createPetChatSessionDialogStateController();
	let activeSessionId = executionOwner.getActiveSessionId();
	const sessions = executionOwner.sessions;
	const draftState = executionOwner.draftState;
	function draftKey(sessionId: string): string {
		return draftKeys.get(sessionId) ?? sessionId;
	}
	function registerDay(row: PetChatSession): void {
		if (row.companionDay) draftKeys.set(row.id, `companion-draft:${row.suiteId}`);
	}
	for (const row of sessions) registerDay(row);
	const workRequests = executionOwner.workRequests;
	const failedPersistenceSessions = executionOwner.failedPersistenceSessions;
	const traceStore = executionOwner.traceStore;
	const persistence = executionOwner.getPersistence();
	const replyController = executionOwner.replyController;
	const assistant = executionOwner.assistant;
	const feedbackPresentations = executionOwner.feedbackPresentations;
  let operationGeneration = 0;
  let suiteHistoryGeneration = 0;
  let submissionOperationOwner: object | undefined;
  let submissionCheckOwner: object | undefined;
  let historyMutationOwner: object | undefined;
  let attachmentSavingOwner: object | undefined;
  let isSavingAttachments = false;
  let isReadingAttachmentDrafts = false;
	const attachmentDraftReadRevisions = new Map<string, number>();
	const attachmentDraftReadPendingSessions = new Set<string>();
  const attachmentDraftReadSessionAliases = new Map<string, string>();
  let historyMutation = false;
  let historyNotice: string | undefined;
  const dismissedContextBudgets = new Set<string>();
  const expandedContextBudgets = new Set<string>();
	let pendingConnectionIntent: {
		intent: PetChatConnectionIntent;
		phase: 'preparing' | 'selecting' | 'committing';
	} | undefined;
	let connectionIntentRevision = 0;
	const connectionIntentResults = new Map<string, PetChatConnectionIntentResult>();
	let initialConnectionIntentApplied = Boolean(options.initialConnectionIntentResult && options.initialConnectionIntentResult.status !== 'needs-model');
	let connectionIntentFailure = options.initialConnectionIntentResult?.status === 'unavailable' ? options.initialConnectionIntentResult : undefined;
	let connectionIntentNotice = options.initialConnectionIntentResult?.status === 'busy' ? options.initialConnectionIntentResult : undefined;
	const connectionIntentPromises = new Map<string, Promise<PetChatConnectionIntentResult>>();
	const connectionIntentInputs = new Map<string, PetChatConnectionIntent>();
	let historyHydrationPromise: Promise<void>;
	if (options.initialConnectionIntent) {
		connectionIntentInputs.set(options.initialConnectionIntent.intentId, options.initialConnectionIntent);
		if (initialConnectionIntentApplied && options.initialConnectionIntentResult) connectionIntentResults.set(options.initialConnectionIntent.intentId, options.initialConnectionIntentResult);
	}
  let pendingRegeneration: string | undefined;
	let messageEditing: PetChatMessageEditingState | undefined;
  const messageCopyFeedback = createMessageCopyFeedback();
	let isSidebarCollapsed = false;
	let sidebarWidth: number | undefined;
	let isCompanionPresenceFolded = false;
	let openCompanionMenu: PetChatCompanionMenuState | undefined;
	let isChatStageAdjusting = false;
	let isChatStageSaving = false;
	let chatStageAdjustmentNotice: string | undefined;
	let chatStageEditingSuiteId: string | undefined;
	let chatStageEditGeneration = 0;
	let chatStageSavedProfile = resolveCompanionStageProfile(options.companionStageSnapshot);
	let chatStageDraftProfile = chatStageSavedProfile;
	let chatStageDrag: {
		startX: number;
		startY: number;
		layout: PetStageViewportLayout;
		moved: boolean;
	} | undefined;
	let suppressCompanionClick = false;
  let openRoutingMenu: PetChatRoutingMenuKind | undefined;
  const respond = usesHostedChat ? undefined : options.respond;
  const createResponder = usesHostedChat ? undefined : options.createResponder;
  const layoutVariant = options.layoutVariant ?? resolvePetChatLayoutVariant();
  const aiSettingsStore = options.aiSettingsStore;
  const requiresConfiguration = options.requireAiConfiguration ?? Boolean(aiSettingsStore);
  const isDemoMode = options.demoMode === true;
  let credentialStatus: AiCredentialStatus | 'checking' = options.readCredentialStatus ? 'checking' : 'available';
  let credentialSettingsKey = '';
  let readinessRevision = 0;
  let readinessDisposed = false;
  let isCheckingSubmission = false;
  let settingsRefreshFailed = false;
  let renderedReadinessKey = '';

	function isConnectionIntentPending(): boolean {
		return Boolean(pendingConnectionIntent) || Boolean(options.initialConnectionIntent && !initialConnectionIntentApplied);
	}

	function captureChatOperationIdentity(sessionId = activeSessionId): ChatOperationIdentity {
		return { suiteId: companionIdentity.suiteId, sessionId, generation: operationGeneration };
	}

	function isCurrentChatOperation(identity: ChatOperationIdentity): boolean {
		return !readinessDisposed
			&& identity.generation === operationGeneration
			&& identity.sessionId === activeSessionId
			&& identity.suiteId === companionIdentity.suiteId;
	}

	function invalidateChatOperationIdentity(): void {
		operationGeneration += 1;
		const submissionOwner = submissionOperationOwner;
		submissionOperationOwner = undefined;
		submissionCheckOwner = undefined;
		isCheckingSubmission = false;
		if (historyMutationOwner) {
			historyMutationOwner = undefined;
			historyMutation = false;
		}
		if (submissionOwner && attachmentSavingOwner === submissionOwner) {
			attachmentSavingOwner = undefined;
			isSavingAttachments = false;
		}
	}

	function finishSubmissionOperation(owner: object): void {
		if (submissionOperationOwner !== owner) return;
		submissionOperationOwner = undefined;
		if (historyMutationOwner === owner) {
			historyMutationOwner = undefined;
			historyMutation = false;
		}
		if (attachmentSavingOwner === owner) {
			attachmentSavingOwner = undefined;
			isSavingAttachments = false;
		}
	}

	function finishHistoryMutationOperation(owner: object): boolean {
		if (historyMutationOwner !== owner) return false;
		historyMutationOwner = undefined;
		historyMutation = false;
		return true;
	}

	function captureSuiteHistoryIdentity(): SuiteHistoryIdentity {
		return { suiteId: companionIdentity.suiteId, generation: suiteHistoryGeneration };
	}

	function isCurrentSuiteHistoryIdentity(identity: SuiteHistoryIdentity): boolean {
		return !readinessDisposed
			&& identity.generation === suiteHistoryGeneration
			&& identity.suiteId === companionIdentity.suiteId;
	}

  let poolDefaultSelection: AiModelSelection | undefined;
  let poolDefaultSettingsKey = '';
  let poolDefaultReadiness: AiChatReadiness = { status: 'checking', message: '正在检查 AI 配置…' };

  function getPoolSettingsKey(): string {
    return JSON.stringify([
      aiSettingsStore?.getModelPoolOrder() ?? [],
      aiSettingsStore?.getConfigurations().map(({ id, models, providerId, baseURL, credentialRef, authPolicy, servicePresetId }) =>
        [id, providerId, baseURL, credentialRef, authPolicy, servicePresetId, models]),
    ]);
  }

  function isUnboundEmptySession(session: PetChatSession): boolean {
    if (session.companionDay) return !companionTarget?.modelSelection && !draftState.getModelSelection(draftKey(session.id));
    return !session.modelSelection && !draftState.getModelSelection(draftKey(session.id)) && !hasSessionContent(session)
      && !isSessionThinking(session.id) && !hostedLatest.has(session.id);
  }

  function getSessionModelSelection(session: PetChatSession): AiModelSelection | null | undefined {
    const draftSelection = draftState.getModelSelection(draftKey(session.id));
    if (draftSelection) return draftSelection;
    if (session.companionDay) {
      if (companionTarget?.modelSelection) return companionTarget.modelSelection;
      return poolDefaultSettingsKey === getPoolSettingsKey() && poolDefaultReadiness.status === 'ready' ? poolDefaultSelection : null;
    }
    if (session.modelSelection) return session.modelSelection;
    if (hasSessionContent(session)) return undefined;
    if (isSessionThinking(session.id) || hostedLatest.has(session.id)) return undefined;
    const poolKey = getPoolSettingsKey();
    return poolDefaultSettingsKey === poolKey && poolDefaultReadiness.status === 'ready' ? poolDefaultSelection : null;
  }

  function getCurrentAiSettings() {
    const session = getSessionById(activeSessionId);
    return resolveCurrentAiSettings(aiSettingsStore, session ? getSessionModelSelection(session) : undefined);
  }

  function settingsKey(): string {
    const settings = getCurrentAiSettings();
    if (!settings) return '';
    const model = settings.models?.find((candidate) => candidate.id === settings.modelId);
    return JSON.stringify([
      settings.id, settings.providerId, settings.servicePresetId, settings.modelId,
      settings.apiFormat, settings.baseURL, settings.authPolicy, settings.credentialRef, model,
    ]);
  }

  function captureDraftModelSelection(sessionId: string): void {
    const session = getSessionById(sessionId);
    if (!session || (!session.companionDay && session.modelSelection) || draftState.getModelSelection(draftKey(sessionId))) return;
    const selection = getSessionModelSelection(session);
    if (selection) draftState.setModelSelection(draftKey(sessionId), selection);
  }

  function applyPoolReadiness(result: AiModelPoolReadiness, poolKey: string): void {
    const { readiness, configuration } = result;
    poolDefaultSettingsKey = poolKey;
    poolDefaultReadiness = readiness;
    poolDefaultSelection = readiness.status === 'ready' && configuration
      ? { configurationId: configuration.id, modelId: configuration.modelId }
      : undefined;
    const session = getSessionById(activeSessionId);
    if (session && isUnboundEmptySession(session) && poolDefaultSelection) {
      credentialSettingsKey = settingsKey();
      credentialStatus = 'available';
      if (draftState.hasContent(draftKey(session.id))) draftState.setModelSelection(draftKey(session.id), poolDefaultSelection);
    }
  }

  function readinessRenderKey(): string {
    return JSON.stringify([settingsKey(), getReadiness(), poolDefaultSelection, poolDefaultReadiness, aiSettingsStore?.getConfigurations().map((item) => [item.id, item.serviceName, item.models]), aiSettingsStore?.getImageUnderstandingModel() ?? null]);
  }

  function renderReadinessChange(): void {
    if (renderedReadinessKey !== readinessRenderKey()) render();
  }

  function getReplacementModel(readiness: AiChatReadiness) {
    const session = getSessionById(activeSessionId);
    const selection = session && getSessionModelSelection(session);
    if (readiness.status !== 'blocked' || !selection || !poolDefaultSelection || !aiSettingsStore
      || poolDefaultSettingsKey !== getPoolSettingsKey() || getChatModelKey(selection) === getChatModelKey(poolDefaultSelection)
      || readiness.retryable || historyMutation || isSessionThinking() || isConnectionIntentPending()) return undefined;
    const options = getModelSwitchOptions(aiSettingsStore);
    return options.find((candidate) => candidate.key === getChatModelKey(poolDefaultSelection!));
  }

  function getAiSetupReadiness(readiness: AiChatReadiness): AiChatReadiness {
    if (readiness.reason || readiness.retryable) return readiness;
    const session = getSessionById(activeSessionId);
    if (session && getSessionModelSelection(session) && poolDefaultSettingsKey === getPoolSettingsKey()
      && poolDefaultReadiness.status === 'blocked') return poolDefaultReadiness;
    return readiness;
  }

  function getReadiness(): AiChatReadiness {
    if (options.conversationPersistenceFailure) {
      return { status: 'blocked', message: '聊天记录存储暂不可用，发送已暂停；草稿已保留，请重试。', retryable: true };
    }
    if (!requiresConfiguration) return { status: 'ready', message: '' }; // Explicitly injected/demo surface.
    if (options.aiPersistenceFailure) {
      // 存储级降级优先于“尚未配置”：不能把读取失败误报成配置缺失。
      return {
        status: 'blocked',
        message: options.aiPersistenceFailure.reason === 'timeout'
          ? 'AI 配置存储加载超时，正在后台继续读取；也可稍后重试。'
          : 'AI 配置存储暂不可用，无法读取本机设置与凭据；请重试或检查本机存储权限。',
        retryable: true,
      };
    }
    if (settingsRefreshFailed) return { status: 'blocked', message: '暂时无法读取 AI 配置，请重试', retryable: true };
    const settings = getCurrentAiSettings();
    const activeSession = getSessionById(activeSessionId);
    const storedSelection = activeSession?.companionDay ? companionTarget?.modelSelection : activeSession?.modelSelection;
    const draftSelection = activeSession && draftState.getModelSelection(draftKey(activeSession.id));
    if (storedSelection && draftSelection && getChatModelKey(storedSelection) !== getChatModelKey(draftSelection)) {
      return { status: 'blocked', message: '此会话已在其他窗口使用另一模型，请重新选择。草稿已保留。' };
    }
    if (aiSettingsStore && activeSession && isUnboundEmptySession(activeSession)) {
      if (poolDefaultSettingsKey !== getPoolSettingsKey()) return { status: 'checking', message: '正在检查 AI 配置…' };
      if (poolDefaultReadiness.status === 'ready' && usesHostedChat && !hostedChat) {
        return { status: 'blocked', message: '聊天服务暂不可用，发送已暂停。' };
      }
      return poolDefaultReadiness;
    }
    if (!settings && activeSession && getSessionModelSelection(activeSession)) {
      const readiness: AiChatReadiness = { status: 'blocked', message: '此会话的模型已不可用，请重新选择' };
      return getAiSetupReadiness(readiness);
    }
    if (!settings) {
      const configurations = aiSettingsStore?.getConfigurations() ?? [];
      if (configurations.length > 0) {
        const hasEnabledModel = configurations.some((configuration) => configuration.models.some((model) => model.enabled));
        return { status: 'blocked', message: hasEnabledModel ? '请选择聊天模型' : '请在 AI 设置中添加或启用模型' };
      }
    }
    const status = options.readCredentialStatus && settingsKey() !== credentialSettingsKey
      ? 'checking' : credentialStatus;
    const readiness = resolveAiChatReadiness(settings, status);
    return readiness.status === 'ready' && usesHostedChat && !hostedChat
      ? { status: 'blocked', message: '聊天服务暂不可用，发送已暂停。' }
      : readiness;
  }

  async function refreshReadiness(refreshStore = false): Promise<void> {
    const revision = ++readinessRevision;
    if (refreshStore) {
      try {
        await aiSettingsStore?.refresh?.();
        settingsRefreshFailed = false;
      } catch {
        settingsRefreshFailed = true;
      }
    }
    if (readinessDisposed || revision !== readinessRevision) return;
    const activeSession = getSessionById(activeSessionId);
    const poolKey = getPoolSettingsKey();
    const isCurrent = () => !readinessDisposed && revision === readinessRevision && poolKey === getPoolSettingsKey();
    const needsPoolDefault = Boolean(activeSession && isUnboundEmptySession(activeSession));
    if (aiSettingsStore && poolDefaultSettingsKey !== poolKey) {
      applyPoolReadiness(inspectAiModelPoolReadiness(aiSettingsStore, options.readCredentialStatus ? undefined : () => 'available'), poolKey);
      renderReadinessChange();
    }
    if (needsPoolDefault && aiSettingsStore && options.readCredentialStatus) {
      const poolResult = await resolveAiModelPoolReadiness(aiSettingsStore, options.readCredentialStatus, isCurrent);
      if (!poolResult || !isCurrent()) return;
      applyPoolReadiness(poolResult, poolKey);
    }
    const settings = getCurrentAiSettings();
    assistant.setRoute(settings ? {
      providerId: settings.providerId, modelId: settings.modelId, apiFormat: settings.apiFormat, baseURL: settings.baseURL,
    } : undefined, refreshStore);
    const nextSettingsKey = settingsKey();
    if (credentialSettingsKey !== nextSettingsKey) {
      credentialStatus = options.readCredentialStatus ? 'checking' : 'available';
      if (!pendingConnectionIntent) openRoutingMenu = undefined;
    }
    credentialSettingsKey = nextSettingsKey;
    renderReadinessChange();
    if (!needsPoolDefault && settings && options.readCredentialStatus && resolveAiChatReadiness(settings, 'checking').status === 'checking') {
      let nextStatus: AiCredentialStatus;
      try { nextStatus = await options.readCredentialStatus(settings); }
      catch { nextStatus = 'unavailable'; }
      if (!isCurrent()) return;
      credentialStatus = nextStatus;
    }
    if (!isCurrent()) return;
    const selection = activeSession && getSessionModelSelection(activeSession);
    if (!needsPoolDefault && aiSettingsStore && selection && getReadiness().status === 'blocked') {
      const result = await resolveAiModelPoolReadiness(aiSettingsStore, options.readCredentialStatus, isCurrent);
      if (!result || !isCurrent()) return;
      applyPoolReadiness(result, poolKey);
    }
    renderReadinessChange();
  }

  async function prepareChatSubmission(): Promise<boolean> {
		if (isSessionThinking() || isCheckingSubmission || readinessDisposed || isConnectionIntentPending() || connectionIntentFailure) return false;
    const operationOwner = {};
    submissionCheckOwner = operationOwner;
    isCheckingSubmission = true;
    try {
      if (requiresConfiguration) await refreshReadiness(true);
		return getReadiness().status === 'ready' && !isSessionThinking() && !readinessDisposed && !isConnectionIntentPending() && !connectionIntentFailure;
    } finally {
		if (submissionCheckOwner === operationOwner) {
			submissionCheckOwner = undefined;
			isCheckingSubmission = false;
		}
    }
  }
  const fallbackRouteCapability: PetChatRouteCapability = options.routeCapability ?? ((respond || createResponder || hostedChat) ? 'pet-actions' : 'text-only');
  const conversationStore = options.conversationStore;
  const hostedLatest = new Map<string, HostedTurn>();
  const hostedHistory = new Map<string, HostedTurn[]>();
  const pendingHostedCompactionWrites = new Map<string, Set<string>>();
  const hostedConversationTurns = new Map<string, readonly HostedTurn[]>();
  executionOwner.setHostedTurnReader((sessionId) => hostedConversationTurns.get(sessionId));
  const hostedReadReplies = new Set<string>();
  let hostedForkCreationEnabled = false;
  let unsubscribeHosted: (() => void) | undefined;
  const titleGenerator = options.titleGenerator;
  const attachmentStorage = options.attachmentStorage;
	const visibilityReasonController =
		options.visibilityReasonController ?? tauriPetVisibilityReasonController;
  let runtimeStatus: PetChatRuntimeStatus = sessionRuntimeStatuses.get(activeSessionId) ?? getIdleRuntimeStatus({
    hasResponder: Boolean(respond || createResponder || hostedChat),
    routeCapability: getActiveRouteCapability(),
    demoMode: isDemoMode,
  });
  let historyLoadStatus: PetChatHistoryLoadStatus = conversationStore
    ? (executionOwner.getHasHydratedHistory() || executionOwner.hasActiveExecutions() ? 'ready' : 'loading')
    : 'idle';
  const dirtyQuickHistory = new Set<string>();
  let quickHistoryRefreshScheduled = false;
  let quickHistoryRefreshInFlight = false;
	let isSessionSearchComposing = false;
	let pendingSessionSearchRender = false;
	const requestSessionSearchRender = (): void => {
		if (isSessionSearchComposing) {
			pendingSessionSearchRender = true;
			return;
		}
		render();
	};
	// Search covers the main chat and the independent conversations alike.
	const sessionSearch = createPetChatSessionSearchController({
		conversationStore,
		getSuiteId: () => companionIdentity.suiteId,
		getSuiteGeneration: () => suiteHistoryGeneration,
		onResultsChanged: requestSessionSearchRender,
	});
	const companionStageLifecycle = createPetChatCompanionStageLifecycleController({
		root,
		traceStore,
		emit: options.companionStageEmit,
		stageRequestListen: options.companionStageRequestListen,
		presenceCommandListen: options.presenceCommandListen,
		getIsPresenceFolded: () => isCompanionPresenceFolded,
		onLayoutChange: syncCompanionStageAdjustmentPanel,
		onPresenceFoldedChange(nextFolded) {
			isCompanionPresenceFolded = nextFolded;
			syncCompanionPresenceFoldedState();
		},
	});

	function displayedChatStageDraft(): PetChatStageProfile {
		return chatStageDraftProfile ?? {
			...DEFAULT_PET_CHAT_STAGE_PROFILE,
			offsetY: companionStageLifecycle.getRecommendedOffsetY() ?? 0,
		};
	}

	function setChatStageDraft(next: Partial<PetChatStageProfile>): void {
		if (isChatStageSaving) return;
		const sanitized = sanitizePetChatStageProfile({
			...displayedChatStageDraft(),
			...next,
			schemaVersion: 1,
		});
		if (!sanitized) return;
		chatStageDraftProfile = sanitized;
		companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
		syncCompanionStageAdjustmentPanel();
	}

	function syncCompanionStageAdjustmentPanel(): void {
		const stage = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		if (!stage) return;
		stage.dataset.chatCompanionStageAdjusting = isChatStageAdjusting ? 'true' : 'false';
		stage.tabIndex = 0;
		let panel = root.querySelector<HTMLElement>('[data-chat-stage-adjustment]');
		if (!isChatStageAdjusting) {
			panel?.remove();
			return;
		}
		const draft = displayedChatStageDraft();
		if (!panel) {
			root.querySelector('.pet-chat-shell')?.insertAdjacentHTML('beforeend', renderCompanionStageAdjustmentPanel(
				draft,
				isChatStageSaving,
				chatStageAdjustmentNotice,
			));
			panel = root.querySelector<HTMLElement>('[data-chat-stage-adjustment]');
		}
		const scale = panel?.querySelector<HTMLInputElement>('[data-chat-stage-scale]');
		const output = panel?.querySelector<HTMLOutputElement>('[data-chat-stage-scale-output]');
		if (scale) {
			scale.value = String(draft.scaleMultiplier);
			scale.disabled = isChatStageSaving;
		}
		const fit = companionStageLifecycle.getLayout()?.profileFit;
		const sizeRange = panel?.querySelector<HTMLElement>('#chat-stage-scale-range');
		if (sizeRange && fit) {
			const min = Math.round(Math.min(2, Math.max(0.5, fit.minMultiplier)) * 100);
			const max = Math.round(Math.min(2, Math.max(0.5, fit.maxMultiplier)) * 100);
			sizeRange.textContent = `当前有效范围 ${min}%–${max}%`;
		} else if (sizeRange) {
			sizeRange.textContent = '';
		}
		if (output) {
			const requested = Math.round(draft.scaleMultiplier * 100);
			const effective = fit ? Math.round(fit.effectiveMultiplier * 100) : requested;
			const reason = fit?.limit === 'width' ? '宽度已用满'
				: fit?.limit === 'height' ? '高度已用满'
				: fit?.limit === 'visibility' ? '已达可见下限' : '';
			const multiplier = requested === effective ? `${requested}%` : `请求 ${requested}% · 实际 ${effective}%`;
			const feedback = [multiplier, reason].filter(Boolean).join(' · ');
			if (output.value !== feedback) output.value = feedback;
		}
		companionStageLifecycle.prepareRecommendation();
		const recommendation = companionStageLifecycle.getRecommendedOffsetY();
		const recommend = panel?.querySelector<HTMLButtonElement>('[data-chat-stage-recommend]');
		const recommendationHint = panel?.querySelector<HTMLElement>('#chat-stage-recommendation-hint');
		const atRecommendation = recommendation !== undefined && Math.abs(recommendation - draft.offsetY) < 0.0001;
		if (recommend) recommend.disabled = isChatStageSaving || recommendation === undefined;
		if (recommendationHint) recommendationHint.textContent = recommendation === undefined
			? '当前暂无推荐' : atRecommendation ? '已在推荐位置' : '';
		const status = panel?.querySelector<HTMLElement>('[data-chat-stage-adjustment-status]');
		if (status) status.textContent = chatStageAdjustmentNotice ?? '';
		panel?.querySelectorAll<HTMLButtonElement>('[data-chat-stage-reset], [data-chat-stage-cancel], [data-chat-stage-save]').forEach((button) => {
			button.disabled = isChatStageSaving;
		});
		const save = panel?.querySelector<HTMLButtonElement>('[data-chat-stage-save]');
		if (save) save.textContent = isChatStageSaving ? '保存中…' : '保存';
	}

	function beginChatStageAdjustment(): void {
		const snapshot = options.companionStageSnapshot;
		if (!snapshot || isChatStageSaving) return;
		chatStageEditGeneration += 1;
		isCompanionPresenceFolded = false;
		const suiteId = snapshot?.preferences.suiteLibrary.activeSuiteId;
		chatStageEditingSuiteId = suiteId;
		chatStageSavedProfile = resolveCompanionStageProfile(snapshot);
		chatStageDraftProfile = chatStageSavedProfile;
		chatStageAdjustmentNotice = undefined;
		isChatStageSaving = false;
		isChatStageAdjusting = true;
		openCompanionMenu = undefined;
		companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
		render();
		queueMicrotask(() => root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')?.focus());
	}

	function cancelChatStageAdjustment(): void {
		if (!isChatStageAdjusting || isChatStageSaving) return;
		chatStageDraftProfile = chatStageSavedProfile;
		companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
		isChatStageAdjusting = false;
		chatStageAdjustmentNotice = undefined;
		chatStageEditingSuiteId = undefined;
		chatStageDrag = undefined;
		render();
		root.querySelector<HTMLElement>('[data-chat-companion-stage]')?.focus({ preventScroll: true });
	}

	function resetChatStageAdjustment(): void {
		if (isChatStageSaving) return;
		chatStageDraftProfile = undefined;
		companionStageLifecycle.setChatStageProfile(undefined);
		syncCompanionStageAdjustmentPanel();
	}

	async function saveChatStageAdjustment(): Promise<void> {
		if (!isChatStageAdjusting || isChatStageSaving) return;
		const operation = options.petPreferencesOperations?.setActiveSuiteChatStage;
		if (!operation) {
			chatStageAdjustmentNotice = '当前聊天窗口暂不支持保存';
			syncCompanionStageAdjustmentPanel();
			return;
		}
		isChatStageSaving = true;
		const editGeneration = chatStageEditGeneration;
		const editingSuiteId = chatStageEditingSuiteId;
		chatStageAdjustmentNotice = '正在保存…';
		syncCompanionStageAdjustmentPanel();
		try {
			const outcome = await operation(chatStageDraftProfile, editingSuiteId);
			if (editGeneration !== chatStageEditGeneration || readinessDisposed) return;
			if (outcome.status === 'committed' || outcome.status === 'unchanged') {
				if (options.companionStageSnapshot) options.companionStageSnapshot.preferences = outcome.snapshot;
				chatStageSavedProfile = resolveCompanionStageProfile(options.companionStageSnapshot);
				chatStageDraftProfile = chatStageSavedProfile;
				isChatStageAdjusting = false;
				chatStageAdjustmentNotice = undefined;
				chatStageEditingSuiteId = undefined;
				companionStageLifecycle.setChatStageProfile(chatStageSavedProfile);
				render();
				root.querySelector<HTMLElement>('[data-chat-companion-stage]')?.focus({ preventScroll: true });
			} else {
				chatStageAdjustmentNotice = outcome.status === 'conflict'
					? '套组已更新，请取消后重新调整'
					: '保存失败，请重试';
			}
		} catch {
			if (editGeneration !== chatStageEditGeneration || readinessDisposed) return;
			chatStageAdjustmentNotice = '保存失败，请重试';
		} finally {
			if (editGeneration === chatStageEditGeneration) {
				isChatStageSaving = false;
				if (isChatStageAdjusting) syncCompanionStageAdjustmentPanel();
			}
		}
	}

	function moveChatStage(layout: PetStageViewportLayout, dx: number | undefined, dy: number | undefined): void {
		const { availableRect: available, visualRect: visual } = layout;
		if (available.width <= 0 || available.height <= 0) return;
		const next: Partial<PetChatStageProfile> = {};
		if (dx !== undefined) {
			const x = Math.min(Math.max(visual.x + dx, available.x), available.x + available.width - visual.width);
			next.offsetX = (x - (available.x + (available.width - visual.width) / 2)) / available.width;
		}
		if (dy !== undefined) {
			const y = Math.min(Math.max(visual.y + dy, available.y), available.y + available.height - visual.height);
			next.offsetY = (y - (available.y + available.height - visual.height)) / available.height;
		}
		setChatStageDraft(next);
	}
	const sidebarResize = createPetChatSidebarResizeController({
		root,
		getIsCollapsed: () => isSidebarCollapsed,
		getWidth: () => sidebarWidth,
		setWidth: (width) => {
			sidebarWidth = width;
		},
		closeTransientMenus,
	});
		const sessionManagement = createPetChatSessionManagementController({
			root,
			sessionDialogState,
			sessions,
			getActiveSessionId: () => activeSessionId,
			setActiveSessionId: (sessionId) => {
				switchActiveSession(sessionId);
			},
			isSessionBusy: (sessionId) => isSessionThinking(sessionId) || assistant.hasActiveTaskForConversation(sessionId),
			canManageSessions: () => !historyMutation,
			prepareDelete: (sessionId) => {
				const suiteId = getSessionById(sessionId)?.suiteId;
				if (!hostedChat || !suiteId) return undefined;
				const turn = hostedLatest.get(sessionId);
				const confirmedAttemptId = isHostedTurnActive(turn) ? turn.target.attemptId : undefined;
				return () => hostedChat.delete(suiteId, sessionId, confirmedAttemptId);
			},
			stopSession: async (sessionId) => {
				await assistant.confirmStopForConversation(sessionId);
				replyController?.cancelReply(sessionId, 'user-stop');
				feedbackPresentations.get(sessionId)?.interrupt('cancelled');
			},
			getSessionById,
			createSession: () => {
				// Deleting the active main chat needs a temporary main row while
				// the host resolves its new candidate, never an independent draft.
				const next = createSession();
				if (draftKeys.has(activeSessionId) && companionTarget) {
					next.companionDay = companionTarget.companionDay;
					registerDay(next);
				}
				return next;
			},
			closeConversationManagement,
			render,
			clearSessionDraft: (sessionId) => {
				if (!draftKeys.has(sessionId)) deleteSessionDraft(sessionId);
			},
			resetRuntimeStatus,
			onSessionDeleted: (sessionId) => {
				executionOwner.cleanupSessionState(sessionId);
				hostedLatest.delete(sessionId);
				hostedHistoryReads.delete(sessionId);
				hostedHistory.delete(sessionId);
				hostedConversationTurns.delete(sessionId);
				readingPositions.delete(sessionId);
				sessionSearch.refreshForCurrentScope();
				if (draftKeys.delete(sessionId)) void refreshCompanionTarget();
			},
			onDeletedActiveSessionResolved: (nextActiveSessionId) => {
			const activeSession = getSessionById(nextActiveSessionId);
			if (conversationStore && activeSession && !activeSession.isHydrated) {
				historyLoadStatus = 'loading';
				render();
				void hydrateSessionOnDemand(activeSession.id).then((loaded) => {
					if (readinessDisposed) return;
					// Check before render: replacing another focused control also drops focus to body.
					const shouldRestoreRow = activeSessionId === nextActiveSessionId
						&& root.ownerDocument.activeElement === findSessionRowForFocus(root, nextActiveSessionId);
					historyLoadStatus = loaded ? 'ready' : 'failed';
					render();
					if (shouldRestoreRow) focusSessionRow(nextActiveSessionId);
				});
				return;
			}
			render();
		},
		persistence,
	});

  function maybeApplyFirstUserMessageFallbackTitle(session: PetChatSession, message: PetChatMessage): void {
    if (applyFirstUserMessageFallbackTitle(session, message)) {
      persistence.persistSessionFallbackTitle(session, message.createdAt);
    }
  }

  function traceChatLifecycleEvent(event: AiChatEvent): void {
    executionOwner.traceChatLifecycleEvent(event);
  }

  function syncFeedbackPresentationSurfaces(): void {
    executionOwner.syncFeedbackPresentationSurfaces();
  }

  function feedbackPresentationFor(sessionId: string) {
    return executionOwner.feedbackPresentationFor(sessionId);
  }

  function routePresenceFeedback(event: AiChatEvent): void {
    executionOwner.routePresenceFeedback(event);
  }

	async function dispatchPresenceFeedback(signal: AiChatPresenceFeedbackSignal): Promise<void> {
		await companionStageLifecycle.waitForMount();
		const result = await companionStageLifecycle.getRuntimeBridge()?.dispatchPresenceFeedback(signal);
		if (result === 'handled') {
			return;
		}
		if (!isHostedStageTurn(signal.turnId)) await options.onPresenceFeedback?.(signal);
	}

	async function dispatchPetActionSuggestion(event: AiPetActionSuggestedEvent): Promise<void> {
		await companionStageLifecycle.waitForMount();
		const result = await companionStageLifecycle.getRuntimeBridge()?.dispatchActionSuggested(event);
		if (result === 'handled') {
			return;
		}

		if (!isHostedStageTurn(event.turnId)) await options.onPetActionSuggested?.(event);
	}

  function createMessageId(): string {
    // History is loaded lazily: unseen sessions and other windows can already
    // own sequential IDs. New records must not depend on the loaded subset.
    return `message-${crypto.randomUUID()}`;
  }

  function createSessionId(): string {
    return `session-${crypto.randomUUID()}`;
  }

  function createAttachmentId(): string {
    return `attachment-${crypto.randomUUID()}`;
  }

  function currentDraft(): PetChatDraftState {
    return draftState.read(draftKey(activeSessionId));
  }

  function captureCurrentDraftText(): void {
    if (!activeSessionId) return;
    const renderedId = root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId;
    if (renderedId && renderedId !== activeSessionId) return;
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    if (input) draftState.setText(draftKey(activeSessionId), input.value);
  }

  function syncActiveAttachmentReadState(): void {
    isReadingAttachmentDrafts = attachmentDraftReadPendingSessions.has(activeSessionId);
  }

  function invalidateAttachmentDraftReads(sessionId: string): void {
    attachmentDraftReadRevisions.set(sessionId, (attachmentDraftReadRevisions.get(sessionId) ?? 0) + 1);
    attachmentDraftReadPendingSessions.delete(sessionId);
    syncActiveAttachmentReadState();
  }

  function resolveAttachmentDraftReadSession(sessionId: string): string {
    return attachmentDraftReadSessionAliases.get(sessionId) ?? sessionId;
  }

  function switchActiveSession(sessionId: string): void {
    if (!sessionId || sessionId === activeSessionId) return;
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
    if (dual && messages?.dataset.conversationId === activeSessionId) {
      if (messages.scrollHeight - messages.scrollTop - messages.clientHeight > 48) readingPositions.set(activeSessionId, messages.scrollTop);
      else readingPositions.delete(activeSessionId);
    }
    invalidateChatOperationIdentity();
    captureCurrentDraftText();
    activeSessionId = sessionId;
    executionOwner.setActiveSessionId(sessionId);
    if (dual) {
      // Independent conversations remember their last-used position; the main
      // chat has a fixed row at the top of the sidebar.
      const row = getSessionById(sessionId);
      if (row && !row.companionDay) lastWorkId = sessionId;
    } else unreadCompletedSessions.delete(sessionId);
    syncHostedUnread();
		runtimeStatus = sessionRuntimeStatuses.get(sessionId) ?? getIdleRuntimeStatusForSession(sessionId);
    syncActiveAttachmentReadState();
    syncFeedbackPresentationSurfaces();
  }

  function clearSessionDraft(sessionId: string): void {
    draftState.clear(draftKey(sessionId));
    invalidateAttachmentDraftReads(sessionId);
  }

  function deleteSessionDraft(sessionId: string): void {
    draftState.delete(draftKey(sessionId));
    invalidateAttachmentDraftReads(sessionId);
  }

  function createSession(): PetChatSession {
    const now = Date.now();
    return {
      id: createSessionId(),
      suiteId: companionIdentity.suiteId,
      titleSource: 'default',
      messages: [],
      linearHistory: true,
      historyRevision: 0,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      isHydrated: true,
    };
  }

  function hasSessionContent(session: PetChatSession): boolean {
    return session.messages.length > 0
      || (session.messageCount ?? 0) > 0
      || Boolean(session.previewText?.trim());
  }

  function isSessionUsableForCurrentSuite(session: PetChatSession): boolean {
    return !hasSessionContent(session) || session.suiteId === companionIdentity.suiteId;
  }

  /**
   * Sessions of other suites are filtered out of the sidebar, and this guard
   * keeps them from ever becoming the context for a new message even when a
   * stale reference re-enters (late turn, direct locate). Legacy sessions
   * without a suite id are treated the same way once they contain history,
   * and so is a conversation the retired window path wrote: the host has no
   * Pi history for it, so the message goes to a conversation the host owns.
   */
  function ensureCurrentSuiteSession(session: PetChatSession): PetChatSession {
    if (!hasSessionContent(session)) {
      if (session.suiteId !== companionIdentity.suiteId) {
        session.suiteId = companionIdentity.suiteId;
        persistence.persistSessionCreated(session);
      }
      return session;
    }

    if (session.suiteId === companionIdentity.suiteId && !isLegacyConversation(session)) {
      return session;
    }

    const nextSession = createSession();
    if (session.modelSelection) nextSession.modelSelection = { ...session.modelSelection };
    sessions.push(nextSession);
    switchActiveSession(nextSession.id);
    persistence.persistSessionCreated(nextSession);
    persistence.persistActiveSession(activeSessionId);
    resetRuntimeStatus();
    return nextSession;
  }

  function replaceHydratedSessions(nextSessions: readonly PetChatSession[], nextActiveSessionId: string | undefined): void {
    const previousActiveSessionId = activeSessionId;
    const nextActiveId = nextActiveSessionId && nextSessions.some((session) => session.id === nextActiveSessionId)
      ? nextActiveSessionId
      : nextSessions[0]?.id;
    if (nextActiveId && nextActiveId !== previousActiveSessionId) invalidateChatOperationIdentity();
    captureCurrentDraftText();
    sessions.splice(0, sessions.length, ...nextSessions);
    persistence.replacePersistedSessionIds(nextSessions.map((session) => session.id));

    const activeSession = nextActiveSessionId
      ? sessions.find((session) => session.id === nextActiveSessionId)
      : undefined;
    const initialSession = activeSession ?? sessions[0] ?? createSession();

    if (!sessions.some((session) => session.id === initialSession.id)) {
      sessions.push(initialSession);
    }

    if (previousActiveSessionId && previousActiveSessionId !== initialSession.id) {
      draftState.copyIfMissing(previousActiveSessionId, initialSession.id);
      attachmentDraftReadSessionAliases.set(previousActiveSessionId, initialSession.id);
      const pendingRead = attachmentDraftReadPendingSessions.delete(previousActiveSessionId);
      if (pendingRead) attachmentDraftReadPendingSessions.add(initialSession.id);
      const previousReadRevision = attachmentDraftReadRevisions.get(previousActiveSessionId);
      if (previousReadRevision !== undefined) {
        attachmentDraftReadRevisions.delete(previousActiveSessionId);
        attachmentDraftReadRevisions.set(initialSession.id, previousReadRevision);
      }
    }
    activeSessionId = initialSession.id;
    executionOwner.setActiveSessionId(initialSession.id);
    syncActiveAttachmentReadState();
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

  async function loadConversationSession(sessionId: string, beforeSequence?: number): Promise<PetChatSession | undefined> {
    const store = conversationStore;
    if (!store) {
      return undefined;
    }

    const identity = captureSuiteHistoryIdentity();
    const cached = getSessionById(sessionId);
    const paged = dual && (!cached || cached.companionDay);
    let session = await store.getSession({ sessionId, ...(paged ? { messageLimit: messagePageSize, beforeSequence } : {}) });
    if (!session || (session.suiteId && session.suiteId !== identity.suiteId) || !isCurrentSuiteHistoryIdentity(identity)) return undefined;
    if (!session.companionDay && paged && session.messages.length === messagePageSize) {
      session = await store.getSession({ sessionId });
      if (!session || (session.suiteId && session.suiteId !== identity.suiteId)) return undefined;
    }
    const attemptIds = session.companionDay ? session.messages.filter((row) => row.role === 'assistant').map((row) => row.id) : undefined;
    const snapshot = hostedChat && identity.suiteId && attemptIds?.length !== 0
      ? await (attemptIds ? hostedChat.list(identity.suiteId, sessionId, attemptIds) : hostedChat.list(identity.suiteId, sessionId))
      : undefined;
    const hosted = snapshot && attemptIds ? { ...snapshot, turns: snapshot.turns.filter((turn) => attemptIds.includes(turn.target.attemptId)) } : snapshot;
    if (hosted && isCurrentSuiteHistoryIdentity(identity)) {
      const prior = hostedHistory.get(sessionId) ?? [];
      const turns = beforeSequence !== undefined ? [...hosted.turns, ...prior] : hosted.turns;
      hostedHistory.set(sessionId, turns);
      mergeHostedTurns(sessionId);
      hostedForkCreationEnabled = hosted.forkCreationEnabled;
    }
    const tail = session.messages[session.messages.length - 1];
    const liveReplyId = tail && assistant.hasActiveTaskForConversation(sessionId) ? tail.id : undefined;
    const hydrated = hydrateConversationSession(session, liveReplyId);
    const projected = projectHostedChatSession(hydrated, hosted?.turns ?? []);
    if (session.companionDay && hosted?.turns.length) {
      // A page can end in the middle of a turn. Keep the index's order and
      // real tail id, even when the last visible user has no reply on this page.
      const byId = new Map(projected.messages.map((message) => [message.id, message]));
      projected.messages = hydrated.messages.map((message) => byId.get(message.id) ?? message);
      projected.currentMessageId = session.currentMessageId;
    }
    const pendingCompactionMessages = new Set<string>();
    for (const compactionTurn of hosted?.turns.filter((turn) => turn.contextCompaction === true) ?? []) {
      const compactedUser = projected.messages.find((message) => message.id === compactionTurn.messageId && message.role === 'user');
      const persistedCompactedUser = session.messages.find((message) => message.id === compactionTurn.messageId && message.role === 'user');
      if (compactedUser && persistedCompactedUser?.metadata?.contextBudget !== 'summarized') {
        compactedUser.metadata = { ...compactedUser.metadata, contextBudget: 'summarized' };
        if (persistedCompactedUser) pendingCompactionMessages.add(compactedUser.id);
      }
    }
    if (pendingCompactionMessages.size > 0) {
      const pending = pendingHostedCompactionWrites.get(sessionId) ?? new Set<string>();
      for (const messageId of pendingCompactionMessages) pending.add(messageId);
      pendingHostedCompactionWrites.set(sessionId, pending);
    }
    const firstUser = projected.messages.find((message) => message.role === 'user');
    if (!projected.companionDay && hosted?.turns.length && firstUser) applyFirstUserMessageFallbackTitle(projected, firstUser);
    return resolveSessionAttachmentSources(projected);
  }

  function syncHostedUnread(): void {
    if (!hostedChat || historyLoadStatus !== 'ready') return;
    for (const [sessionId, turn] of hostedLatest) {
      if (turn.state !== 'succeeded' || turn.projectionPending || turn.completedAtMs == null) continue;
      const readKey = JSON.stringify([turn.target.suiteId, sessionId, turn.target.attemptId]);
      if (sessionId === activeSessionId && !executionOwner.getIsWindowHidden() && (!dual || isReplyVisible(turn))) {
        unreadCompletedSessions.delete(sessionId);
        if (hostedReadReplies.has(readKey)) continue;
        hostedReadReplies.add(readKey);
        if (hostedReadReplies.size > HOSTED_READ_REPLIES_LIMIT) {
          const oldest = hostedReadReplies.values().next().value;
          if (oldest !== undefined) hostedReadReplies.delete(oldest);
        }
        try {
          root.ownerDocument.defaultView?.localStorage.setItem(HOSTED_READ_REPLIES_KEY, JSON.stringify([...hostedReadReplies]));
        } catch { /* The in-memory receipt still covers this window. */ }
      } else if (!hostedReadReplies.has(readKey)) {
        unreadCompletedSessions.add(sessionId);
      }
    }
  }

  /**
   * What the view shows for one conversation: the history read, with the
   * newest attempt replaced by whatever the latest snapshot says. A snapshot
   * only carries the latest attempt, including the work process it records.
   */
  function mergeHostedTurns(sessionId: string): void {
    const latest = hostedLatest.get(sessionId);
    const history = hostedHistory.get(sessionId) ?? [];
    if (!latest) {
      if (hostedConversationTurns.has(sessionId)) hostedConversationTurns.set(sessionId, history);
      return;
    }
    hostedConversationTurns.set(sessionId, [...history.filter((turn) => turn.target.attemptId !== latest.target.attemptId), latest]);
  }

  /**
   * Pi owns compaction, while the chat history owns the user-facing marker.
   * Persist only the enum already used by the context feedback surface. The
   * low-sensitive compaction facts stay in the hosted turn projection and are
   * never copied into the model prompt or a durable message body.
   */
  function persistHostedContextCompaction(sessionId: string, turn: HostedTurn | undefined): boolean {
    if (turn?.contextCompaction !== true) return false;
    const session = getSessionById(sessionId);
    const message = session?.messages.find((candidate) => candidate.id === turn.messageId && candidate.role === 'user');
    if (!session || !message || message.metadata?.contextBudget === 'summarized') return false;
    message.metadata = { ...message.metadata, contextBudget: 'summarized' };
    persistence.persistMessageContent(session, message, { immediate: true });
    if (sessionId === activeSessionId) syncContextBudgetFeedback();
    return true;
  }

  function applyHostedSnapshot(snapshot: HostedChatSnapshot): void {
    if (readinessDisposed || snapshot.suiteId !== companionIdentity.suiteId) return;
    const previousTurns = new Map(hostedLatest);
    hostedLatest.clear();
    for (const turn of snapshot.turns) hostedLatest.set(turn.target.conversationId, turn);
    for (const sessionId of new Set([...previousTurns.keys(), ...hostedLatest.keys()])) mergeHostedTurns(sessionId);
    executionOwner.setHostedTurns([...hostedLatest.values()]);
    let rerender = hostedForkCreationEnabled !== snapshot.forkCreationEnabled;
    hostedForkCreationEnabled = snapshot.forkCreationEnabled;
    let refreshAssistant = false;
    // A step changes when it is named, answered by an operation, or given its result.
    const workEventsKey = (turn: HostedTurn | undefined) => (turn?.events ?? [])
      .map((event) => event.kind === 'tool'
        ? `${event.seq}:${event.name ?? ''}:${event.operationId ?? ''}:${event.outcome ?? ''}:${event.error}`
        : `${event.seq}:${event.text.length}`)
      .join('|');
    for (const sessionId of new Set([...previousTurns.keys(), ...hostedLatest.keys()])) {
      const previous = previousTurns.get(sessionId);
      const next = hostedLatest.get(sessionId);
      const compactionPersisted = persistHostedContextCompaction(sessionId, next);
      const wasActive = isHostedTurnActive(previous);
      const active = isHostedTurnActive(next);
      if (dual && next && !previous && !getSessionById(sessionId) && historyLoadStatus === 'ready' && !next.companionDay) {
        void mergeMissingSuiteSessionsFromStore(captureSuiteHistoryIdentity());
      }
      const previousAttemptId = previous?.target.attemptId;
      const newAttempt = next?.target.attemptId !== previousAttemptId;
      if (wasActive && (!active || newAttempt)) {
        const identity = { conversationId: sessionId, messageId: previous.messageId,
          turnId: hostedStageTurnId(previous.target.attemptId) };
        const didComplete = next?.state === 'succeeded' && !newAttempt;
        if (didComplete && !next.projectionPending && !next.desktopVisibleAtCompletion && sessionId === activeSessionId
          && !executionOwner.getIsWindowHidden()) {
          const emotion = extractEmojiEmotionSignal(next.reply ?? '');
          const source = { conversationId: sessionId, suiteId: snapshot.suiteId };
          const intent = next.reaction ? { ...next.reaction, ...source, schemaVersion: 1 as const,
            source: 'llm-tool-call' as const, reason: 'assistant-reply' as const }
            : emotion ? createEmojiEmotionPetActionIntent(emotion, source) : undefined;
          if (intent) executionOwner.routePresenceFeedback({ type: 'pet-action-suggested', ...identity, intent });
        }
        executionOwner.routePresenceFeedback({
          type: didComplete ? 'chat-completed' : 'chat-cancelled',
          ...identity,
        });
      }
      if (active) {
        const identity = { conversationId: sessionId, messageId: next.messageId, turnId: hostedStageTurnId(next.target.attemptId) };
        if (!wasActive || newAttempt) {
          executionOwner.routePresenceFeedback({ type: 'chat-started', ...identity, suiteId: snapshot.suiteId, providerId: '', modelId: '' });
        }
        if (next.worked && (!previous?.worked || newAttempt)) {
          executionOwner.routePresenceFeedback({ type: 'chat-execution-started', ...identity,
            executionId: next.target.attemptId, category: 'work' });
        }
      }
      const current = getSessionById(sessionId);
      const reply = current?.messages.find((message) => message.id === next?.target.attemptId);
      // The reply text before a tool call belongs to the work process; the bubble shows what came after.
      const text = next && (active ? hostedReplyText(next, reply?.text) : next.reply);
      if (active && current && reply && typeof text === 'string' && reply.text !== text) {
        reply.text = text;
        if (sessionId === activeSessionId) scheduleStreamingMessageRender(current, reply);
      }
      if (next?.taskId !== previous?.taskId || next?.hostRequestId !== previous?.hostRequestId) refreshAssistant = true;
      // A recorded reply fragment or tool step, or what a step learned, changes what sits before the reply.
      if (next?.requiresChatWindow !== previous?.requiresChatWindow || next?.hostRequestId !== previous?.hostRequestId) rerender = true;
      if (workEventsKey(next) !== workEventsKey(previous)) {
        rerender = true;
        refreshAssistant = true;
      }
      const compactionChanged = next?.contextCompaction === true && previous?.contextCompaction !== true;
      if (newAttempt || next?.state !== previous?.state || next?.taskId !== previous?.taskId || next?.projectionPending !== previous?.projectionPending || compactionChanged || compactionPersisted) {
        rerender = true;
        queueHostedHistoryRead(sessionId);
      }
      if (sessionId === activeSessionId && (wasActive || active)) {
        runtimeStatus = active
          ? (next.liveReply?.length ? getStreamingRuntimeStatus() : getSubmittedThinkingRuntimeStatus())
          : getIdleRuntimeStatusForSession(sessionId);
        sessionRuntimeStatuses.set(sessionId, runtimeStatus);
      }
    }
    if (rerender && historyLoadStatus === 'ready') renderHostedUpdate();
    if (refreshAssistant) void assistant.refresh();
  }

  const hostedHistoryReads = new Map<string, symbol>();
  function renderHostedUpdate(): void {
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
    render({ preserveMessageScroll: Boolean(messages && messages.scrollHeight - messages.scrollTop - messages.clientHeight > 48) });
  }

  function queueHostedHistoryRead(sessionId: string): void {
    const turn = hostedLatest.get(sessionId);
    // Initial snapshots carry one terminal per conversation. Hydration reads the selected page itself.
    if (dual && historyLoadStatus === 'loading') return;
    if (dual && !turn?.companionDay && sessionId !== activeSessionId && !getSessionById(sessionId)?.isHydrated) return;
    if (dual && turn?.companionDay && sessionId !== activeSessionId) {
      // A main-chat turn that started elsewhere (quick input) surfaces when the
      // user is not reading another conversation.
      const active = getActiveSession();
      if (turn.origin === 'pet-quick-input' && !turn.projectionPending
        && !historyMutation && !messageEditing && !isReadingHistory()
        && active.companionDay) {
        void openCompanion();
      } else if (!getSessionById(sessionId) && !turn.projectionPending && historyLoadStatus === 'ready') {
        sessions.push({ ...createSession(), id: sessionId, companionDay: turn.companionDay, isHydrated: false, messageCount: 1 });
        registerDay(sessions[sessions.length - 1]);
      }
      return;
    }
    if (dual && !turn && getSessionById(sessionId)?.companionDay) return;
    const scope = captureSuiteHistoryIdentity();
    const read = Symbol();
    hostedHistoryReads.set(sessionId, read);
    void historyHydrationPromise.then(async () => {
      if (hostedHistoryReads.get(sessionId) !== read || !isCurrentSuiteHistoryIdentity(scope)) return;
      const next = await loadConversationSession(sessionId);
      if (!next || hostedHistoryReads.get(sessionId) !== read || !isCurrentSuiteHistoryIdentity(scope)) return;
      const latest = hostedLatest.get(sessionId);
      const reply = next.messages.find((message) => message.id === latest?.target.attemptId);
      if (reply && latest && isHostedTurnActive(latest)) reply.text = hostedReplyText(latest, reply.text);
      const current = getSessionById(sessionId);
      // Earlier pages the reader already opened stay above the refreshed tail.
      const preserveEarlier = current?.companionDay && current.messages.length >= messagePageSize
        && current.messages.some((message) => message.id === next.messages[0]?.id);
      if (preserveEarlier && current) {
        const index = current.messages.findIndex((message) => message.id === next.messages[0]?.id);
        replaceSession(prependPage({ ...current, messages: current.messages.slice(0, index) }, next));
      } else replaceSession(next);
      renderHostedUpdate();
      startHostedTitleTask(sessionId);
    }).catch(() => {
      // The next version or explicit history reload can retry the read.
    }).finally(() => {
      if (hostedHistoryReads.get(sessionId) === read) hostedHistoryReads.delete(sessionId);
    });
  }

  const hostedFallbackTitleWrites = new Map<string, Promise<void>>();
  const hostedTitleTasks = new Set<string>();

  /**
   * The host projects a new conversation without a title. Titles remain a
   * window concern, so the first user message is stored as the fallback
   * title before any generated title can replace it.
   */
  function persistHostedFallbackTitle(session: PetChatSession, message: PetChatMessage): void {
    // The host projects the message later, so a new conversation is still empty here.
    if (session.companionDay || !conversationStore || session.titleSource !== 'default' || session.messages.some((candidate) => candidate.role === 'user')) return;
    session.title = deriveFallbackSessionTitleFromFirstUserMessage(message);
    session.titleSource = 'first-user-message';
    const write = conversationStore.updateSessionTitle({
      sessionId: session.id,
      title: getPersistedSessionTitle(session),
      titleSource: 'first-user-message',
      expectedTitleSources: ['default'],
    }).then((result) => {
      const current = getSessionById(session.id);
      if (result.applied === false && result.session && current) {
        current.title = result.session.title;
        current.titleSource = result.session.titleSource;
        current.updatedAt = fromPersistedDate(result.session.updatedAt);
        render();
      }
    });
    hostedFallbackTitleWrites.set(session.id, write);
    void write.catch(() => {
      // Later reads show the stored title; the next hosted attempt retries nothing.
    });
  }

  /**
   * A finished first reply is titled the way the window path titles one. A
   * reply that finished while no window watched is caught when its history
   * is read. Each conversation gets one task per window, and a generation
   * that failed is not repeated.
   */
  function startHostedTitleTask(sessionId: string): void {
    if (!hostedChat || hostedTitleTasks.has(sessionId)) return;
    const session = getSessionById(sessionId);
    const latest = latestHostedTurn(sessionId);
    if (!session || session.companionDay || !titleGenerator || session.titleGenerationErrorCode
      || latest?.state !== 'succeeded' || latest.projectionPending) return;
    const reply = session.messages.find((message) => message.id === latest.target.attemptId);
    if (!reply || !canGenerateTitleForCompletedReply(session, reply, true)) return;
    hostedTitleTasks.add(sessionId);
    const scope = captureSuiteHistoryIdentity();
    void (hostedFallbackTitleWrites.get(sessionId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        // The fallback write moved the stored update time, and the generated
        // title is only stored against the row as it is now.
        const fresh = conversationStore ? await loadConversationSession(sessionId) : undefined;
        if (!fresh || !isCurrentSuiteHistoryIdentity(scope)) return;
        replaceSession(fresh);
        executionOwner.runConversationTitleTask(sessionId, reply.id);
      });
  }

  function subscribeToHostedChat(): void {
    unsubscribeHosted?.();
    const identity = captureSuiteHistoryIdentity();
    unsubscribeHosted = identity.suiteId ? hostedChat?.subscribe(identity.suiteId, (snapshot) => {
      if (isCurrentSuiteHistoryIdentity(identity)) applyHostedSnapshot(snapshot);
    }) : undefined;
  }

  function replaceSession(session: PetChatSession): void {
    registerDay(session);
    const sessionIndex = sessions.findIndex((candidate) => candidate.id === session.id);

    if (sessionIndex >= 0) {
      sessions[sessionIndex] = session;
    } else {
      sessions.push(session);
    }

    persistence.markSessionPersisted(session.id);
    const pendingCompactionMessages = pendingHostedCompactionWrites.get(session.id);
    if (pendingCompactionMessages) {
      pendingHostedCompactionWrites.delete(session.id);
      for (const messageId of pendingCompactionMessages) {
        const message = session.messages.find((candidate) => candidate.id === messageId && candidate.role === 'user');
        if (message?.metadata?.contextBudget === 'summarized') {
          persistence.persistMessageContent(session, message, { immediate: true });
        }
      }
    }
  }

  async function hydrateSessionOnDemand(sessionId: string): Promise<boolean> {
    const identity = captureSuiteHistoryIdentity();
    const session = getSessionById(sessionId);
    if (!conversationStore || !session || session.isHydrated) {
      return Boolean(session);
    }

    try {
      const hydratedSession = await loadConversationSession(sessionId);
      // A suite switch made this read stale; the status belongs to the suite that follows.
      if (!isCurrentSuiteHistoryIdentity(identity)) return true;
      if (!hydratedSession) {
        return false;
      }
      if (hydratedSession.suiteId !== undefined && hydratedSession.suiteId !== identity.suiteId) return false;

      replaceSession(hydratedSession);
      startHostedTitleTask(sessionId);
      return true;
    } catch (error) {
      if (!isCurrentSuiteHistoryIdentity(identity)) return true;
      if (error === ACTIVE_SUITE_MISMATCH) {
        void rereadHistoryAfterSuiteChange();
        // The reread sets the final status once the suite identity has caught up.
        return true;
      }
      historyLoadStatus = 'failed';
      return false;
    }
  }

  /**
   * The host lists turns only for the canonical active suite. A pet switch committed by
   * another window reaches the host before this window's identity updates, so a history
   * read that is in flight fails with ACTIVE_SUITE_MISMATCH. Canonical preferences are
   * reloaded and history is read again under the identity that follows; a read that still
   * mismatches is reported as a failure.
   */
  async function rereadHistoryAfterSuiteChange(): Promise<void> {
    const before = captureSuiteHistoryIdentity();
    try {
      await options.petPreferencesRepositoryService?.reload();
    } catch {
      // The identity stays as it is; the check below reports the failure.
    }
    // Identity subscribers are told during the reload; a turn of the event loop also covers
    // a window that applies it asynchronously.
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    if (readinessDisposed) return;
    if (isCurrentSuiteHistoryIdentity(before)) {
      historyLoadStatus = 'failed';
      render();
      return;
    }
    await hydrateFromConversationStore();
  }

  async function loadSessionSummaries(identity: SuiteHistoryIdentity) {
    const summaries = [];
    const suiteId = identity.suiteId;
    for (let offset = 0; conversationStore; offset += 100) {
      if (!isCurrentSuiteHistoryIdentity(identity)) return undefined;
      const page = await conversationStore.listSessions({ limit: 100, offset, ...(suiteId ? { suiteId } : {}) });
      if (!isCurrentSuiteHistoryIdentity(identity)) return undefined;
      summaries.push(...page.filter((summary) => !suiteId || summary.suiteId === undefined || summary.suiteId === suiteId));
      if (page.length < 100) break;
    }
    return summaries;
  }

  /**
   * Suite switches keep the already-filtered sidebar and only append persisted
   * sessions of the new suite that are missing from memory. Sessions already
   * in memory keep their local drafts and unsaved state.
   */
  async function mergeMissingSuiteSessionsFromStore(identity: SuiteHistoryIdentity): Promise<void> {
    if (!conversationStore || !isCurrentSuiteHistoryIdentity(identity)) return;
    try {
      const summaries = await loadSessionSummaries(identity);
      if (!summaries || !isCurrentSuiteHistoryIdentity(identity)) return;
      let added = false;
      for (const summary of summaries) {
        if (!sessions.some((session) => session.id === summary.id)) {
          sessions.push(hydrateConversationSessionSummary(summary));
          added = true;
        }
      }
      if (added) render();
    } catch {
      // Reading history is recoverable; the filtered sidebar stays until reload.
    }
  }

  function canRefreshQuickHistory(sessionId: string): boolean {
    return Boolean(conversationStore) && !readinessDisposed && !executionOwner.getIsWindowHidden()
      && historyLoadStatus === 'ready' && !historyMutation && !isCheckingSubmission && !isSavingAttachments
      && !executionOwner.isSessionThinking(sessionId)
      && !failedPersistenceSessions.has(sessionId) && !failedPersistenceSessions.has(undefined);
  }

  function scheduleQuickHistoryRefresh(): void {
    if (!dirtyQuickHistory.size || quickHistoryRefreshScheduled || quickHistoryRefreshInFlight) return;
    quickHistoryRefreshScheduled = true;
    queueMicrotask(() => {
      quickHistoryRefreshScheduled = false;
      const sessionId = [...dirtyQuickHistory].find((id) => canRefreshQuickHistory(id)
        && (id === activeSessionId || !getSessionById(id)));
      if (!sessionId) return;
      quickHistoryRefreshInFlight = true;
      dirtyQuickHistory.delete(sessionId);
      void reloadQuickHistorySession(sessionId).finally(() => {
        quickHistoryRefreshInFlight = false;
        scheduleQuickHistoryRefresh();
      });
    });
  }

  async function reloadQuickHistorySession(sessionId: string): Promise<void> {
    const identity = captureSuiteHistoryIdentity();
    try {
      await persistence.flush(sessionId);
      if (!isCurrentSuiteHistoryIdentity(identity)) return;
      if (!canRefreshQuickHistory(sessionId)) {
        dirtyQuickHistory.add(sessionId);
        return;
      }
      const currentSession = getSessionById(sessionId);
      const currentUpdatedAt = currentSession?.updatedAt;
      const currentModelSelection = currentSession?.modelSelection;
      const operation = captureChatOperationIdentity();
      const session = await loadConversationSession(sessionId);
      if (!isCurrentSuiteHistoryIdentity(identity) || !session
        || (identity.suiteId && session.suiteId && session.suiteId !== identity.suiteId)) return;
      if (!canRefreshQuickHistory(sessionId) || !isCurrentChatOperation(operation)
        || getSessionById(sessionId) !== currentSession || currentSession?.updatedAt !== currentUpdatedAt
        || currentSession?.modelSelection !== currentModelSelection) {
        dirtyQuickHistory.add(sessionId);
        return;
      }
      if (currentSession?.isHydrated && currentSession.updatedAt === session.updatedAt
        && currentSession.currentMessageId === session.currentMessageId
        && currentSession.messages.length === session.messages.length
        && JSON.stringify(currentSession.messages) === JSON.stringify(session.messages)) return;
      replaceSession(session);
      render({ preserveMessageScroll: Boolean(currentSession && session.messages.length === currentSession.messages.length) });
    } catch {
      // A missed refresh can be retried on the next change or window reveal.
    }
  }

  /**
   * Hydration that a suite switch made stale is finished under the identity that replaced it.
   * History that already loaded is left alone: the switch only merges the new suite's rows.
   */
  async function settleHistoryAfterSuiteChange(): Promise<void> {
    if (readinessDisposed || executionOwner.getHasHydratedHistory()) return;
    await hydrateFromConversationStore();
  }

	// The selected row is a reading position. Only the host resolves a companion send.
	function activeCompanionTurn() {
		return [...hostedLatest.values()].find((turn) => turn.companionDay && isHostedTurnActive(turn));
	}

	/** What the collapsed sidebar's toggle shows while the list is out of view. */
	function sidebarToggleStatus(): PetChatSidebarToggleStatus | undefined {
		const priority: Record<PetChatSidebarToggleStatus, number> = { handoff: 3, running: 2, unread: 1 };
		let status: PetChatSidebarToggleStatus | undefined;
		const raise = (next: PetChatSidebarToggleStatus) => {
			if (!status || priority[next] > priority[status]) status = next;
		};
		for (const [sessionId, turn] of hostedLatest) {
			if (sessionId === activeSessionId) continue;
			if ((turn.requiresChatWindow || turn.hostRequestId) && isHostedTurnActive(turn)) raise('handoff');
			else if (isHostedTurnActive(turn) || isSessionThinking(sessionId)) raise('running');
			else if (unreadCompletedSessions.has(sessionId)) raise('unread');
		}
		for (const sessionId of unreadCompletedSessions) if (sessionId !== activeSessionId) raise('unread');
		return status;
	}

	/** Collapsed: the most urgent status hidden inside the sidebar; expanded: the plain fold control. */
	function syncSidebarToggleStatusInDom(): void {
		const status = isSidebarCollapsed ? sidebarToggleStatus() : undefined;
		const label = status ? PET_CHAT_SIDEBAR_TOGGLE_STATUS_ARIA[status] : (isSidebarCollapsed ? '展开对话栏' : '折叠对话栏');
		root.querySelectorAll<HTMLButtonElement>('[data-chat-sidebar-toggle]').forEach((toggle) => {
			if (status) toggle.dataset.chatSidebarToggleStatus = status;
			else delete toggle.dataset.chatSidebarToggleStatus;
			toggle.setAttribute('aria-label', label);
			toggle.setAttribute('aria-expanded', String(!isSidebarCollapsed));
			toggle.title = label;
		});
	}

	function isReplyVisible(turn: HostedTurn) {
		const scroller = root.querySelector<HTMLElement>('[data-chat-messages]');
		const row = findRenderedMessage(turn.target.attemptId);
		if (!scroller || scroller.dataset.conversationId !== turn.target.conversationId || !row) return false;
		const message = row.getBoundingClientRect();
		const viewport = scroller.getBoundingClientRect();
		return !viewport.height || (message.bottom > viewport.top && message.top < viewport.bottom);
	}

	function isReadingHistory(): boolean {
		const el = root.querySelector<HTMLElement>('[data-chat-messages]');
		return Boolean(el && el.scrollHeight - el.scrollTop - el.clientHeight > 48);
	}

	/** The main chat the host has bound, when it has records to show. */
	function mainChatId(): string | undefined {
		return companionTarget?.exists ? companionTarget.conversationId
			: sessions.find((row) => row.companionDay && hasSessionContent(row))?.id;
	}

	/** The sidebar's fixed first row: the bound main chat, or the blank one a send would create. */
	function mainChatRow(): PetChatSession | undefined {
		const bound = sessions.filter((row) => row.companionDay);
		const target = companionTarget;
		if (!target) return bound[0];
		return bound.find((row) => row.id === target.conversationId)
			?? { ...createSession(), id: target.conversationId, companionDay: target.companionDay, isHydrated: false };
	}

	function rememberView(): void {
		if (!dual || historyLoadStatus !== 'ready' || !companionIdentity.suiteId) return;
		try {
			root.ownerDocument.defaultView?.sessionStorage.setItem(`zpet.chat.view:${companionIdentity.suiteId}`,
				JSON.stringify({ sessionId: activeSessionId, anchor: isReadingHistory() ? firstVisibleMessage(root)?.id : undefined }));
		} catch { /* A disabled session store only loses the reload position. */ }
	}

	function savedView(suiteId: string): { sessionId?: string; anchor?: string } {
		if (options.initialConnectionIntent || options.initialFocusTarget || suiteHistoryGeneration) return {};
		try {
			const view = JSON.parse(root.ownerDocument.defaultView?.sessionStorage.getItem(`zpet.chat.view:${suiteId}`) ?? '{}');
			return typeof view.sessionId === 'string'
				? { sessionId: view.sessionId, anchor: typeof view.anchor === 'string' ? view.anchor : undefined }
				: {};
		} catch { return {}; }
	}

	function emptyMainChat(target: CompanionTarget): PetChatSession {
		return { ...createSession(), id: target.conversationId, companionDay: target.companionDay };
	}

	async function hydrateDualHistory(identity: SuiteHistoryIdentity): Promise<void> {
		const { suiteId } = identity;
		if (!suiteId || !conversationStore || !hostedChat?.resolveCompanion) throw new Error('missing-suite');
		const view = savedView(suiteId);
		const [target, work, selected] = await Promise.all([
			hostedChat.resolveCompanion(suiteId), loadSessionSummaries(identity), conversationStore.getActiveSessionId(suiteId),
		]);
		if (!isCurrentSuiteHistoryIdentity(identity) || !work) return;
		if (target.suiteId !== suiteId) throw new Error('active-suite-mismatch');
		// One main chat per suite: only the row the host bound counts as it.
		const rows = work.filter((row) => row.suiteId === suiteId && (!row.companionDay || row.id === target.conversationId))
			.map(hydrateConversationSessionSummary);
		lastWorkId = (rows.find((row) => !row.companionDay && row.id === selected) ?? rows.find((row) => !row.companionDay))?.id;
		// The remembered conversation wins; otherwise the main chat opens.
		const initialId = rows.find((row) => row.id === view.sessionId)?.id ?? (target.exists ? target.conversationId : undefined);
		const initial = initialId ? await loadConversationSession(initialId) : undefined;
		if (!isCurrentSuiteHistoryIdentity(identity)) return;
		if (initialId && !initial) throw new Error('missing-session');
		const current = initial ?? emptyMainChat(target);
		companionTarget = target;
		captureCurrentDraftText();
		const previous = activeSessionId;
		sessions.splice(0, sessions.length, ...rows.filter((row) => row.id !== current.id), current);
		for (const row of sessions) registerDay(row);
		persistence.replacePersistedSessionIds(rows.map((row) => row.id));
		if (!suiteHistoryGeneration && !executionOwner.getHasHydratedHistory()) {
			draftState.copyIfMissing(draftKey(previous), draftKey(current.id));
			attachmentDraftReadSessionAliases.set(previous, current.id);
			if (attachmentDraftReadPendingSessions.delete(previous)) attachmentDraftReadPendingSessions.add(current.id);
			const pending = attachmentDraftReadRevisions.get(previous);
			if (pending !== undefined) attachmentDraftReadRevisions.set(current.id, pending);
		}
		switchActiveSession(current.id);
		executionOwner.setHasHydratedHistory(true);
		historyLoadStatus = 'ready';
		render();
		if (view.anchor) findRenderedMessage(view.anchor)?.scrollIntoView?.({ block: 'start' });
		startHostedTitleTask(current.id);
	}

	async function navigate(input: {
		focus?: boolean; selectModel?: boolean; latest?: boolean; locate?: PetChatLocateTarget; select?: string;
	} = {}): Promise<void> {
		const revision = ++navigationRevision;
		const scope = captureSuiteHistoryIdentity();
		const current = () => revision === navigationRevision && isCurrentSuiteHistoryIdentity(scope);
		if (input.focus && !getActiveSession().companionDay) root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.blur();
		await historyHydrationPromise;
		if (!current() || !scope.suiteId || !hostedChat?.resolveCompanion) return;
		if (historyMutation || isConnectionIntentPending() || messageEditing || sessionManagement.getDeleteState().busy) {
			root.querySelector<HTMLElement>('[data-chat-input]')?.blur();
			historyNotice = '请先完成当前操作，再切换聊天。';
			render({ preserveMessageScroll: true });
			return;
		}
		const { locate } = input;
		try {
			if (locate?.suiteId && locate.suiteId !== scope.suiteId) throw new Error('wrong-suite');
			const target = await hostedChat.resolveCompanion(scope.suiteId);
			if (!current()) return;
			if (!target || target.suiteId !== scope.suiteId) throw new Error('wrong-suite');
			const selectMain = input.select && input.select === companionTarget?.conversationId;
			if (target.modelVersion >= (companionTarget?.modelVersion ?? 0)) companionTarget = target;
			// Selecting the fixed row can open a blank main chat. Explicit message
			// targets must always resolve to their original persisted conversation.
			const id = locate?.sessionId ?? (input.latest || selectMain ? (target.exists ? target.conversationId : undefined) : input.select);
			const cached = id ? getSessionById(id) : undefined;
			let next = cached;
			const restorePage = input.select && id && cached?.isHydrated && readingPositions.has(id);
			if (id && !restorePage && (!cached?.isHydrated || hasSessionContent(cached) || !input.select || selectMain)) {
				next = await loadConversationSession(id);
				if (!current()) return;
				if (!next || (next.suiteId && next.suiteId !== scope.suiteId)) {
					throw new Error('missing-session');
				} else if (locate?.messageId && !next.messages.some((message) => message.id === locate.messageId)) {
					const sequence = sessionSearch.results.find((result) => result.sessionId === id && result.message.id === locate.messageId)?.message.sequence;
					let cursor = sequence !== undefined ? sequence + 12 : next.messages[0]?.sequence;
					while (next.companionDay && cursor && cursor > 0) {
						const page = await loadConversationSession(id, cursor);
						if (!current()) return;
						if (!page?.messages.length) break;
						if (page.messages.some((message) => message.id === locate.messageId)) { next = page; break; }
						const first = page.messages[0]?.sequence;
						if (first === undefined || first >= cursor || sequence !== undefined) break;
						cursor = first;
					}
					if (!next.messages.some((message) => message.id === locate.messageId)) throw new Error('missing-message');
				}
				if (next) replaceSession(next);
			}
			if (!next) {
				next = emptyMainChat(target);
				registerDay(next);
				if (!getSessionById(next.id)) sessions.push(next);
			}
			if (!current()) return;
			sessionSearch.close();
			closeConversationManagement();
			openRoutingMenu = undefined;
			historyNotice = undefined;
			pendingRegeneration = undefined;
			historyLoadStatus = 'ready';
			switchActiveSession(next.id);
			if (next.companionDay) {
				for (const stale of sessions.filter((row) => row.companionDay && row.id !== next.id && !hasSessionContent(row))) {
					sessions.splice(sessions.indexOf(stale), 1);
					draftKeys.delete(stale.id);
				}
			}
			if (!next.companionDay && next.suiteId === scope.suiteId) persistence.persistActiveSession(next.id);
			if (compactNavigation) isSidebarCollapsed = true;
			render();
			const position = readingPositions.get(next.id);
			const scroller = root.querySelector<HTMLElement>('[data-chat-messages]');
			if (locate?.messageId) {
				const message = findRenderedMessage(locate.messageId);
				if (message) {
					message.scrollIntoView?.({ block: 'center', behavior: 'instant' });
					message.setAttribute('data-chat-located', '');
					message.tabIndex = -1;
					message.focus({ preventScroll: true });
				}
			} else if (scroller && position !== undefined && input.select) scroller.scrollTop = position;
			else scrollMessagesToLatest();
			if (input.selectModel) toggleRoutingMenu('model');
			else if (input.focus) root.querySelector<HTMLElement>('[data-chat-input]')?.focus({ preventScroll: true });
			syncReadingState();
		} catch {
			if (!current()) return;
			historyNotice = locate ? '这条消息已不可用，可能已删除或切换了桌宠。' : '暂时无法切换聊天，请稍后再试。';
			root.querySelector<HTMLElement>('[data-chat-input]')?.blur();
			render({ preserveMessageScroll: true });
		}
	}

	async function openCompanion(input?: { focus?: boolean; selectModel?: boolean }): Promise<void> {
		if (dual) return navigate({ ...input, latest: true });
		if (input?.focus) root.querySelector<HTMLElement>('[data-chat-input]')?.focus();
	}

	/** The main chat loads one page at a time; this opens the page above the reader. */
	async function showEarlier(): Promise<void> {
		if (loadingEarlier) return;
		const active = getActiveSession();
		const cursor = active.messages[0]?.sequence;
		if (!active.companionDay || cursor === undefined || cursor <= 0) return;
		loadingEarlier = true;
		const revision = navigationRevision;
		const operation = captureChatOperationIdentity();
		const current = () => revision === navigationRevision && isCurrentChatOperation(operation);
		try {
			const anchor = firstVisibleMessage(root);
			const prefix = await loadConversationSession(active.id, cursor);
			if (!current()) return;
			if (prefix) replaceSession(prependPage(prefix, getSessionById(active.id) ?? active));
			render({ preserveMessageScroll: true });
			restoreVisibleMessage(root, anchor);
		} catch {
			if (!current()) return;
			historyNotice = '更早的聊天记录加载失败，请重试。';
			render({ preserveMessageScroll: true });
		} finally { loadingEarlier = false; }
	}

	function hasEarlierPages(active: PetChatSession): boolean {
		return Boolean(active.companionDay) && (active.messages[0]?.sequence ?? 0) > 0;
	}

	function renderEarlier(active: PetChatSession): string {
		return hasEarlierPages(active) ? '<button type="button" class="pet-ui-pill-action pet-chat-earlier" data-chat-earlier>查看更早的消息</button>' : '';
	}

	function syncReadingState() {
		if (!dual || readinessDisposed) return;
		const latest = root.querySelector<HTMLButtonElement>('[data-chat-latest]');
		const current = getActiveSession();
		if (latest) latest.hidden = !isReadingHistory() && (current.id === mainChatId() || !mainChatId())
			&& (!current.currentMessageId || current.currentMessageId === current.messages[current.messages.length - 1]?.id);
		const unread = unreadCompletedSessions.size;
		syncHostedUnread();
		if (unread !== unreadCompletedSessions.size) syncSessionRowStatusesInDom();
		rememberView();
	}

	function bindDualControls(): void {
		root.querySelector('[data-chat-latest]')?.addEventListener('click', () => void openCompanion());
		root.querySelector('[data-chat-earlier]')?.addEventListener('click', () => void showEarlier());
		const list = root.querySelector<HTMLElement>('[data-chat-session-list]');
		if (list) {
			list.scrollTop = sidebarScrollTop;
			list.addEventListener('scroll', () => { sidebarScrollTop = list.scrollTop; });
		}
		const scroller = root.querySelector<HTMLElement>('[data-chat-messages]');
		scroller?.addEventListener('scroll', () => {
			if (!scroller.isConnected) return;
			syncReadingState();
			if (scroller.scrollTop <= 3 && scroller.scrollHeight > scroller.clientHeight && scroller.querySelector('[data-chat-earlier]')) void showEarlier();
		});
	}

  async function hydrateFromConversationStore(): Promise<void> {
    if (!conversationStore) {
      return;
    }

    const identity = captureSuiteHistoryIdentity();
    if (!dual && (executionOwner.getHasHydratedHistory() || executionOwner.hasActiveExecutions())) {
      historyLoadStatus = 'ready';
      render({ preserveMessageScroll: true });
      await mergeMissingSuiteSessionsFromStore(identity);
      return;
    }
    try {
      if (dual) {
        await hydrateDualHistory(identity);
        return;
      }
      const activeStoreSessionId = await conversationStore.getActiveSessionId();
      if (!isCurrentSuiteHistoryIdentity(identity)) return settleHistoryAfterSuiteChange();
      const summaries = await loadSessionSummaries(identity);
      if (!summaries || !isCurrentSuiteHistoryIdentity(identity)) return settleHistoryAfterSuiteChange();
      const summarySessions = summaries.map(hydrateConversationSessionSummary);
      const activeSummarySession = activeStoreSessionId
        ? summarySessions.find((session) => session.id === activeStoreSessionId)
        : undefined;
      // Unassigned sessions can be viewed; sending applies the current suite boundary.
      const preferredSession = activeSummarySession && (
        activeSummarySession.suiteId === undefined
        || isSessionUsableForCurrentSuite(activeSummarySession)
      )
        ? activeSummarySession
        : summarySessions.find((session) => isSessionUsableForCurrentSuite(session));
      const initialSession = preferredSession;
      const activeHydratedSession = initialSession && initialSession.messageCount !== 0
        ? await loadConversationSession(initialSession.id)
        : initialSession;
      if (!isCurrentSuiteHistoryIdentity(identity)) return settleHistoryAfterSuiteChange();

      if (persistence.hasLocalConversationChanges || executionOwner.hasActiveExecutions()) {
        executionOwner.setHasHydratedHistory(true);
        historyLoadStatus = 'ready';
        render();
        return;
      }

      const needsFreshSession = !initialSession;
      replaceHydratedSessions(summarySessions, initialSession?.id);
      if (needsFreshSession) {
        const freshSession = getActiveSession();
        persistence.persistSessionCreated(freshSession);
        persistence.persistActiveSession(activeSessionId);
        await persistence.flush();
        if (!isCurrentSuiteHistoryIdentity(identity)) return settleHistoryAfterSuiteChange();
      }
      if (activeHydratedSession) {
        replaceSession(activeHydratedSession);
        startHostedTitleTask(activeSessionId);
      }
      executionOwner.setHasHydratedHistory(true);
      historyLoadStatus = 'ready';
      render();
    } catch (error) {
      if (!isCurrentSuiteHistoryIdentity(identity)) return settleHistoryAfterSuiteChange();
      if (error === ACTIVE_SUITE_MISMATCH) return rereadHistoryAfterSuiteChange();
      // Loading history is recoverable; keep the blank in-memory session mounted.
      historyLoadStatus = 'failed';
      render();
    }
  }

  const existingActive = activeSessionId ? sessions.find((candidate) => candidate.id === activeSessionId) : undefined;
  const initialSession = existingActive ?? sessions[0] ?? createSession();
  if (sessions.length === 0) {
    sessions.push(initialSession);
  }
  activeSessionId = initialSession.id;
  executionOwner.setActiveSessionId(activeSessionId);
	if (options.initialDraftState) {
		const seedSessionId = options.initialDraftState.sessionId ?? activeSessionId;
		draftState.setText(draftKey(seedSessionId), options.initialDraftState.text);
		draftState.setAttachments(draftKey(seedSessionId), options.initialDraftState.attachments);
		draftState.setModelSelection(draftKey(seedSessionId), options.initialDraftState.modelSelection);
		draftState.setNotice(draftKey(seedSessionId), options.initialDraftState.notice);
		if (seedSessionId !== activeSessionId) draftState.copyIfMissing(seedSessionId, activeSessionId);
	} else if (options.initialDraftText !== undefined) {
		draftState.setText(draftKey(activeSessionId), options.initialDraftText);
	}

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

	function recordConnectionIntentResult(result: PetChatConnectionIntentResult): PetChatConnectionIntentResult {
		const previous = connectionIntentResults.get(result.intentId);
		const explicitRecovery = result.status === 'cancelled' && (previous?.status === 'busy' || previous?.status === 'unavailable');
		if (previous && previous.status !== 'needs-model' && !explicitRecovery) return previous;
		connectionIntentResults.set(result.intentId, result);
		const intent = connectionIntentInputs.get(result.intentId);
		if (intent) options.onConnectionIntentResult?.(result, intent);
		return result;
	}

	function getConnectionIntentBusyMessage(includePersistenceWrites = true): string | undefined {
		if (isSessionThinking() || isCheckingSubmission || isSavingAttachments || isReadingAttachmentDrafts || historyMutation || (includePersistenceWrites && persistence.hasPendingWrites)) {
			return '当前对话正在生成、检查或保存，请完成后重新点击连接入口；本次切换未执行。';
		}
		if ((root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value ?? currentDraft().text).length > 0 || currentDraft().attachments.length > 0 || messageEditing) {
			return '原对话有未发送内容或正在编辑的消息，请先处理后重试；输入和对话已保留。';
		}
		return undefined;
	}

	function revealConnectionIntentNotice(): void {
		const notices = [...root.querySelectorAll<HTMLElement>('[data-chat-connection-intent-notice]')];
		const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
		const previousBehavior = messages?.style.scrollBehavior;
		if (messages) messages.style.scrollBehavior = 'auto';
		notices[notices.length - 1]?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
		if (messages) {
			if (previousBehavior) messages.style.scrollBehavior = previousBehavior;
			else messages.style.removeProperty('scroll-behavior');
		}
	}

	function finishConnectionIntent(
		intent: PetChatConnectionIntent,
		result: Omit<PetChatConnectionIntentResult, 'intentId'>,
	): PetChatConnectionIntentResult {
		const completed = recordConnectionIntentResult({ intentId: intent.intentId, ...result });
		if (pendingConnectionIntent?.intent.intentId === intent.intentId) {
			pendingConnectionIntent = undefined;
			openRoutingMenu = undefined;
			if (result.status === 'busy') connectionIntentNotice = completed;
			else if (connectionIntentNotice?.intentId === intent.intentId) connectionIntentNotice = undefined;
			connectionIntentFailure = result.status === 'unavailable' ? completed : undefined;
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			root.querySelector<HTMLTextAreaElement>(messageEditing ? '[data-chat-edit-input]' : '[data-chat-input]')?.focus({ preventScroll: true });
		}
		return completed;
	}

	function cancelConnectionIntent(): void {
		const result = connectionIntentFailure ?? connectionIntentNotice;
		const intent = pendingConnectionIntent?.intent ?? (result && connectionIntentInputs.get(result.intentId));
		if (pendingConnectionIntent?.phase === 'committing') return;
		connectionIntentRevision += 1;
		if (intent) recordConnectionIntentResult({ intentId: intent.intentId, status: 'cancelled' });
		pendingConnectionIntent = undefined;
		connectionIntentFailure = undefined;
		connectionIntentNotice = undefined;
		openRoutingMenu = undefined;
		render({ preserveMessageScroll: true });
		root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.focus({ preventScroll: true });
	}

	function getConnectionModelOptions(configurationId: string) {
		return aiSettingsStore ? getModelSwitchOptions(aiSettingsStore).filter((option) => option.configurationId === configurationId) : [];
	}

	function requestConnectionIntentRetry(): boolean {
		const result = connectionIntentFailure ?? connectionIntentNotice;
		const intent = result && connectionIntentInputs.get(result.intentId);
		if (!intent) return false;
		const retry = createPetChatConnectionIntent(intent.configurationId, undefined, intent.modelId);
		if (options.onRetryConnectionIntent) options.onRetryConnectionIntent(retry);
		else void applyConnectionIntent(retry);
		return true;
	}

	async function commitConnectionIntent(
		intent: PetChatConnectionIntent,
		selection: PetChatConnectionSelection,
		revision: number,
	): Promise<PetChatConnectionIntentResult> {
		selection = { configurationId: selection.configurationId, modelId: selection.modelId };
		const isCurrent = () => !readinessDisposed && revision === connectionIntentRevision && pendingConnectionIntent?.intent.intentId === intent.intentId;
		if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
		const busyMessage = getConnectionIntentBusyMessage();
		if (busyMessage) return finishConnectionIntent(intent, { status: 'busy', message: busyMessage });
		if (selection.configurationId !== intent.configurationId
			|| (intent.modelId !== undefined && selection.modelId !== intent.modelId)
			|| !getConnectionModelOptions(intent.configurationId).some((option) => option.modelId === selection.modelId)) {
			return finishConnectionIntent(intent, { status: 'unavailable', message: '此连接或模型已不可用，请管理模型后重新点击连接入口。' });
		}
		const previousSessionId = activeSessionId;
		const previousWorkId = getActiveSession().companionDay ? lastWorkId : previousSessionId;
		const previousLastUsedModel = aiSettingsStore?.getLastUsedModel() ?? null;
		const currentSession = getActiveSession();
		const canReuse = !currentSession.companionDay && currentSession.suiteId === companionIdentity.suiteId
			&& currentSession.isHydrated !== false && !hasSessionContent(currentSession)
			&& currentSession.modelSelection?.configurationId === selection.configurationId
			&& currentSession.modelSelection.modelId === selection.modelId;
		const nextSession = canReuse ? currentSession : createSession();
		nextSession.modelSelection = { ...selection };
		pendingConnectionIntent!.phase = 'committing';
		render({ preserveMessageScroll: true });
		let lastUsedChanged = false;
		let activeChanged = false;
		try {
			await persistence.flush();
			if (!isCurrent()) throw new Error('Connection intent superseded');
			await persistence.ensureSessionPersisted(nextSession);
			if (!isCurrent()) throw new Error('Connection intent superseded');
			if (getConnectionIntentBusyMessage(false)) throw new Error('Conversation changed during intent');
			if (!getConnectionModelOptions(intent.configurationId).some((option) => option.modelId === selection.modelId)) throw new Error('Connection model became unavailable');
			aiSettingsStore!.setLastUsedModel(selection);
			lastUsedChanged = true;
			await aiSettingsStore?.flush?.();
			if (!isCurrent()) throw new Error('Connection intent superseded');
			if (getConnectionIntentBusyMessage(false)) throw new Error('Conversation changed during intent');
			if (!getConnectionModelOptions(intent.configurationId).some((option) => option.modelId === selection.modelId)) throw new Error('Connection model became unavailable');
			await conversationStore?.setActiveSession({ sessionId: nextSession.id });
			activeChanged = true;
			if (!isCurrent()) throw new Error('Connection intent superseded');
			if (!sessions.some((session) => session.id === nextSession.id)) sessions.push(nextSession);
			switchActiveSession(nextSession.id);
			historyNotice = undefined;
			pendingRegeneration = undefined;
			closeSessionSearchDialog({ clearQuery: true });
			sessionDialogState.closeAll();
			resetRuntimeStatus();
			const result = finishConnectionIntent(intent, { status: 'applied', selection: { ...selection } });
			void refreshReadiness();
			return result;
		} catch {
			let canonicalActiveSessionId: string | undefined;
			try { canonicalActiveSessionId = await conversationStore?.getActiveSessionId(dual ? companionIdentity.suiteId : undefined); } catch { /* Do not overwrite a selection whose ownership cannot be confirmed. */ }
			// A remount can adopt the store while an older request is still settling.
			const isStoreOwner = !conversationStore || connectionIntentStoreOwners.get(conversationStore) === connectionIntentStoreOwner;
			const ownsCanonicalSelection = isStoreOwner && (!conversationStore || canonicalActiveSessionId === nextSession.id || (!activeChanged && canonicalActiveSessionId === previousWorkId));
			if (lastUsedChanged && ownsCanonicalSelection && getChatModelKey(aiSettingsStore!.getLastUsedModel() ?? { configurationId: '', modelId: '' }) === getChatModelKey(selection)) {
				try { aiSettingsStore?.setLastUsedModel(previousLastUsedModel); await aiSettingsStore?.flush?.(); } catch { /* Keep the explicit entry blocked until retry. */ }
			}
			if (activeChanged && activeSessionId === previousSessionId && ownsCanonicalSelection) {
				try { await conversationStore?.setActiveSession({ sessionId: previousWorkId, ...(dual ? { suiteId: companionIdentity.suiteId } : {}) }); } catch { /* The current window still retains its original conversation. */ }
			}
			if (!canReuse && (canonicalActiveSessionId !== nextSession.id || isStoreOwner)) {
				try { await conversationStore?.deleteSession({ sessionId: nextSession.id }); } catch { /* An unsent empty session may remain, but is never activated here. */ }
			}
			return isCurrent()
				? finishConnectionIntent(intent, { status: 'unavailable', message: '此连接的会话未能保存，发送已暂停；原对话已保留，请重试或返回原对话。' })
				: recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
		}
	}

	function applyConnectionIntent(intent: PetChatConnectionIntent): Promise<PetChatConnectionIntentResult> {
		const prior = connectionIntentResults.get(intent.intentId);
		if (prior) return Promise.resolve(prior);
		const existingPromise = connectionIntentPromises.get(intent.intentId);
		if (existingPromise) return existingPromise;
		connectionIntentInputs.set(intent.intentId, { ...intent });
		const waitingForHistory = historyLoadStatus === 'loading';
		const busyMessage = getConnectionIntentBusyMessage(!waitingForHistory);
		if (busyMessage || pendingConnectionIntent?.phase === 'committing') {
			const result = recordConnectionIntentResult({ intentId: intent.intentId, status: 'busy', message: busyMessage ?? '连接会话正在保存，请完成后重新点击；本次切换未执行。' });
			connectionIntentNotice = result;
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			root.querySelector<HTMLTextAreaElement>(messageEditing ? '[data-chat-edit-input]' : '[data-chat-input]')?.focus({ preventScroll: true });
			return Promise.resolve(result);
		}
		if (pendingConnectionIntent) recordConnectionIntentResult({ intentId: pendingConnectionIntent.intent.intentId, status: 'superseded' });
		const revision = ++connectionIntentRevision;
		pendingConnectionIntent = { intent: { ...intent }, phase: 'preparing' };
		connectionIntentFailure = undefined;
		connectionIntentNotice = undefined;
		openRoutingMenu = undefined;
		render({ preserveMessageScroll: true });
		revealConnectionIntentNotice();
		const run = async (): Promise<PetChatConnectionIntentResult> => {
			await historyHydrationPromise;
			const isCurrent = () => !readinessDisposed && revision === connectionIntentRevision && pendingConnectionIntent?.intent.intentId === intent.intentId;
			if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
			if (waitingForHistory) {
				try { await persistence.flush(); }
				catch { return finishConnectionIntent(intent, { status: 'unavailable', message: '聊天记录尚未保存，无法切换此连接；请恢复存储后重试。' }); }
				if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
			}
			if (!aiSettingsStore || options.aiPersistenceFailure || options.conversationPersistenceFailure || historyLoadStatus === 'failed' || isDemoMode) {
				return finishConnectionIntent(intent, { status: 'unavailable', message: '配置或聊天记录存储暂不可用，无法应用此连接；请恢复存储后重试。' });
			}
			try { await aiSettingsStore.refresh?.(); settingsRefreshFailed = false; }
			catch { return isCurrent() ? finishConnectionIntent(intent, { status: 'unavailable', message: '暂时无法读取此连接的 AI 配置，请重试或返回原对话。' }) : recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' }); }
			if (!isCurrent()) return recordConnectionIntentResult({ intentId: intent.intentId, status: 'superseded' });
			const busy = getConnectionIntentBusyMessage();
			if (busy) return finishConnectionIntent(intent, { status: 'busy', message: busy });
			const modelOptions = getConnectionModelOptions(intent.configurationId);
			if (intent.modelId !== undefined) {
				const model = modelOptions.find((option) => option.modelId === intent.modelId);
				return model
					? commitConnectionIntent(intent, model, revision)
					: finishConnectionIntent(intent, { status: 'unavailable', message: '指定模型已删除或未启用，请管理模型后重试或返回原对话。' });
			}
			if (modelOptions.length === 0) return finishConnectionIntent(intent, { status: 'unavailable', message: '此连接已删除或没有启用的模型，请管理模型后重新点击连接入口。' });
			if (modelOptions.length === 1) return commitConnectionIntent(intent, modelOptions[0], revision);
			pendingConnectionIntent!.phase = 'selecting';
			openRoutingMenu = 'model';
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			root.querySelector<HTMLInputElement>('[data-chat-model-search]')?.focus({ preventScroll: true });
			return recordConnectionIntentResult({ intentId: intent.intentId, status: 'needs-model', message: '请选择此连接的聊天模型。' });
		};
		const promise = run().finally(() => connectionIntentPromises.delete(intent.intentId));
		connectionIntentPromises.set(intent.intentId, promise);
		return promise;
	}

	function renderHistoryNotice(session: PetChatSession): string {
		const notices: string[] = [];
		if (pendingConnectionIntent) {
			const message = pendingConnectionIntent.phase === 'selecting' ? '请选择此连接的聊天模型，或取消返回原对话。' : '正在准备此连接的聊天会话…';
			notices.push(`<div class="pet-chat-history-notice" data-chat-connection-intent-notice role="status">${escapeHtml(message)}${pendingConnectionIntent.phase !== 'committing' ? '<div class="pet-chat-history-notice__actions"><button class="pet-ui-pill-action" data-chat-connection-intent-cancel type="button">返回原对话</button></div>' : ''}</div>`);
		}
		for (const result of [connectionIntentFailure, connectionIntentNotice]) {
			if (!result?.message) continue;
			notices.push(`<div class="pet-chat-history-notice" data-chat-connection-intent-notice role="status">${escapeHtml(result.message)}${!pendingConnectionIntent ? '<div class="pet-chat-history-notice__actions"><button class="pet-ui-pill-action" data-chat-connection-intent-retry type="button">重试连接入口</button><button class="pet-ui-pill-action" data-chat-connection-intent-cancel type="button">返回原对话</button></div>' : ''}</div>`);
		}
	    if (failedPersistenceSessions.has(activeSessionId) || failedPersistenceSessions.has(undefined)) notices.push('<div class="pet-chat-history-notice" role="alert">部分消息尚未保存，请保留当前窗口；重新加载只恢复已保存记录。<button class="pet-ui-pill-action" type="button" data-chat-history-retry-write>重试保存</button><button class="pet-ui-pill-action" type="button" data-chat-history-reload>重新加载已保存记录</button></div>');
    if (historyLoadStatus === 'failed') notices.push('<div class="pet-chat-history-notice" role="alert">历史暂时无法读取，原记录已保留。<button class="pet-ui-pill-action" type="button" data-chat-history-reload>重新加载</button></div>');
    if (session.forkedFrom) notices.push('<div class="pet-chat-history-notice" role="status">分支对话 · 已保留此前的上下文</div>');
    if (isLegacyConversation(session)) notices.push('<div class="pet-chat-history-notice" role="status" data-chat-legacy-conversation>旧版本会话 · 仅可查看，发送消息会新建会话</div>');
    if (historyNotice) notices.push(`<div class="pet-chat-history-notice" role="status">${escapeHtml(historyNotice)}<button class="pet-ui-pill-action" data-chat-history-dismiss type="button" aria-label="关闭对话提示">知道了</button><button class="pet-ui-pill-action" type="button" data-chat-history-reload>重新加载</button></div>`);
    return notices.join('');
  }

  function contextBudgetStateKey(sessionId: string, messageId: string): string {
    return `${sessionId}/${messageId}`;
  }

  function contextBudgetFeedbackOptions(session: PetChatSession, message: PetChatMessage): { dismissed: boolean; expanded: boolean } {
    const key = contextBudgetStateKey(session.id, message.id);
    return { dismissed: dismissedContextBudgets.has(key), expanded: expandedContextBudgets.has(key) };
  }

  /**
   * 插槽签名只在"该轮是最近有效用户轮次且实际发生裁剪或摘要"时非空。
   * 比较签名而不是重写整段 HTML，展开 / 忽略和流式回复都保持同一提示节点。
   */
  function contextBudgetSignature(session: PetChatSession, message: PetChatMessage): string {
    const budget = message.metadata?.contextBudget;
    if (!budget || budget === 'full') return '';
    // An older search page can end on a previous compaction. Only the
    // current turn should surface the one-time feedback.
    if (session.companionDay && session.currentMessageId !== getCurrentMessageId(session)) return '';
    if (getLatestContextBudgetMessage(session)?.id !== message.id) return '';
    const key = contextBudgetStateKey(session.id, message.id);
    return `${budget}:${dismissedContextBudgets.has(key) ? 'dismissed' : 'shown'}:${expandedContextBudgets.has(key) ? 'expanded' : 'collapsed'}`;
  }

  function contextBudgetSlotHtml(session: PetChatSession, message: PetChatMessage): string {
    const signature = contextBudgetSignature(session, message);
    const html = signature ? renderContextBudgetFeedback(message, contextBudgetFeedbackOptions(session, message)) : '';
    return `<div class="pet-chat-context-budget-slot" data-chat-context-budget-slot="${escapeHtml(message.id)}" data-chat-context-budget-signature="${signature}">${html}</div>`;
  }

  const boundContextBudgetControls = new WeakSet<Element>();

  function bindContextBudgetSlot(slot: HTMLElement): void {
    const key = contextBudgetStateKey(getActiveSession().id, slot.dataset.chatContextBudgetSlot ?? '');
    const details = slot.querySelector<HTMLDetailsElement>('[data-chat-context-budget-details]');
    if (details && !boundContextBudgetControls.has(details)) {
      boundContextBudgetControls.add(details);
      details.addEventListener('toggle', () => {
        if (details.open) expandedContextBudgets.add(key);
        else expandedContextBudgets.delete(key);
      });
      details.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !details.open) return;
        event.preventDefault();
        event.stopPropagation();
        details.open = false;
        details.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
      });
    }
    const dismiss = slot.querySelector<HTMLButtonElement>('[data-chat-context-budget-dismiss]');
    if (dismiss && !boundContextBudgetControls.has(dismiss)) {
      boundContextBudgetControls.add(dismiss);
      dismiss.addEventListener('click', () => {
        dismissedContextBudgets.add(key);
        expandedContextBudgets.delete(key);
        syncContextBudgetFeedback();
        root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.focus({ preventScroll: true });
      });
    }
  }

  function bindContextBudgetFeedback(): void {
    root.querySelectorAll<HTMLElement>('[data-chat-context-budget-slot]').forEach((slot) => bindContextBudgetSlot(slot));
  }

  /** 只更新对应轮次的插槽：贴底时继续跟随最新消息，回看历史时保留可见阅读锚点。 */
  function syncContextBudgetFeedback(): void {
    const session = getActiveSession();
    const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
    const scrollTop = messages?.scrollTop ?? 0;
    const shouldFollow = Boolean(messages && messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 48);
    let changed = false;
    root.querySelectorAll<HTMLElement>('[data-chat-context-budget-slot]').forEach((slot) => {
      const messageId = slot.dataset.chatContextBudgetSlot ?? '';
      const message = session.messages.find((candidate) => candidate.id === messageId && candidate.role === 'user');
      const signature = message ? contextBudgetSignature(session, message) : '';
      if (slot.dataset.chatContextBudgetSignature === signature) return;
      slot.dataset.chatContextBudgetSignature = signature;
      slot.innerHTML = message && signature ? renderContextBudgetFeedback(message, contextBudgetFeedbackOptions(session, message)) : '';
      bindContextBudgetSlot(slot);
      changed = true;
    });
    if (!changed || !messages) return;
    messages.style.scrollBehavior = 'auto';
    messages.scrollTop = shouldFollow ? messages.scrollHeight : scrollTop;
    messages.style.removeProperty('scroll-behavior');
  }

  function renderRegenerationNotice(messageId: string): string {
    if (pendingRegeneration !== messageId) return '';
    const messages = getActiveSession().messages;
    const recovery = getChatRecoveryTarget(getActiveSession(), messageId);
    const count = messages.length - messages.findIndex((message) => message.id === messageId) - 1;
    const effect = recovery
      ? `重试会移除后续 ${recovery.followingCount} 条消息，保留本轮未完成回复。`
      : `重新生成会移除这条回复和之后的 ${count} 条消息。`;
    return `<div class="pet-chat-history-notice" role="region" aria-label="重新生成确认">${effect}已执行的操作不会撤销。<div class="pet-chat-history-notice__actions"><button class="pet-ui-pill-action" data-chat-regenerate-cancel type="button">取消</button><button class="pet-ui-pill-action" data-chat-regenerate-confirm type="button"${historyMutation ? ' disabled' : ''}>${recovery ? '重试' : '重新生成'}</button></div></div>`;
  }

  function getActiveRouteCapability(): PetChatRouteCapability {
    if (options.routeCapability) {
      return options.routeCapability;
    }

    return getRouteCapabilityFromSettings(getCurrentAiSettings(), fallbackRouteCapability);
  }

  function getActiveRouteVisionCapability(): boolean {
    return getRouteVisionCapabilityFromSettings(aiSettingsStore, getCurrentAiSettings());
  }

  // ZP-2026-0159 D: a configured image-understanding purpose keeps text-only
  // chat models usable with attachments; they send as controlled references.
  function imageAnalysisRouteReady(): boolean {
    return Boolean(aiSettingsStore?.getImageUnderstandingModel());
  }

  function hasBlockingAttachmentCapabilityWarning(): boolean {
		return currentDraft().attachments.length > 0 && !getActiveRouteVisionCapability() && !imageAnalysisRouteReady();
  }

  function canSubmitDraft(inputText: string): boolean {
    return (
      getReadiness().status === 'ready'
      && (!getActiveSession().companionDay || Boolean(companionTarget && historyLoadStatus === 'ready' && !activeCompanionTurn()))
      && !isConnectionIntentPending()
      && !connectionIntentFailure
      && !isCheckingSubmission
      && !isSessionThinking()
      && !messageEditing
      && !isSavingAttachments
      && !isReadingAttachmentDrafts
      && !historyMutation
      // The conversation mounted first is a blank placeholder until the stored sessions
      // arrive. A send addressed to it is dropped when hydration replaces the session list.
      && historyLoadStatus !== 'loading'
		&& (inputText.trim().length > 0 || currentDraft().attachments.length > 0)
      && !hasBlockingAttachmentCapabilityWarning()
    );
  }

  function getOrderedSessions(): PetChatSession[] {
    // The main chat keeps the first row; independent conversations follow by update time.
    const main = mainChatRow();
    const others = sessions.filter((row) => !row.companionDay && row !== main).sort((left, right) => right.updatedAt - left.updatedAt);
    return main ? [main, ...others] : others;
  }

	function focusSessionSearchInput(cursorPosition?: number | null): void {
		const input = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
		input?.focus();
		const nextCursorPosition = cursorPosition ?? input?.value.length ?? 0;
		input?.setSelectionRange(nextCursorPosition, nextCursorPosition);
	}

  let persistentLayoutBindings: AbortController | undefined;
	/** 消息区右键菜单是命令式节点，跨 render 存活会指向旧消息，渲染前先关掉。 */
	let openTextMenu: PetChatTextMenuHandle | undefined;
	let openFileLinkMenu: PetChatFileLinkMenuHandle | undefined;
	let pendingStreamingMessage: { session: PetChatSession; message: PetChatMessage } | undefined;
	let streamingRenderTimer: unknown;

	function findRenderedMessage(messageId: string): HTMLElement | undefined {
		return [...root.querySelectorAll<HTMLElement>('[data-chat-message-id]')]
			.find((element) => element.dataset.chatMessageId === messageId);
	}

	function renderStreamingMessageNow(session: PetChatSession, message: PetChatMessage): void {
		if (session.id !== activeSessionId) return;
		const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
		if (!messages || messages.dataset.conversationId !== session.id) {
			render();
			return;
		}
		const shouldFollow = messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 48;
		const renderedMessage = findRenderedMessage(message.id);
		if (renderedMessage) {
			const content = renderedMessage.querySelector<HTMLElement>('.pet-chat-message__content');
			if (!content) {
				render();
				return;
			}
			content.innerHTML = renderPetChatMessageContent(message.text, { renderLocalFileLinks: message.role === 'pet' && message.metadata?.status !== 'streaming' });
			bindCodeCopyActions(content);
		} else {
			const template = root.ownerDocument.createElement('template');
			template.innerHTML = renderMessage(message, companionIdentity, { busy: true });
			const nextMessage = template.content.firstElementChild as HTMLElement | null;
			if (!nextMessage) return;
			const typing = messages.querySelector('[data-chat-typing]');
			if (typing) typing.replaceWith(nextMessage);
			else messages.append(nextMessage);
			bindMessageActions(nextMessage);
		}
		if (shouldFollow) scrollMessagesToLatest();
	}

	function cancelScheduledStreamingRender(sessionId?: string): void {
		if (sessionId && pendingStreamingMessage?.session.id !== sessionId) return;
		if (streamingRenderTimer !== undefined) {
			const view = root.ownerDocument.defaultView;
			if (view) view.clearTimeout(streamingRenderTimer as number);
			else globalThis.clearTimeout(streamingRenderTimer as ReturnType<typeof setTimeout>);
			streamingRenderTimer = undefined;
		}
		pendingStreamingMessage = undefined;
	}

	function scheduleStreamingMessageRender(session: PetChatSession, message: PetChatMessage): void {
		pendingStreamingMessage = { session, message };
		if (!findRenderedMessage(message.id)) {
			pendingStreamingMessage = undefined;
			renderStreamingMessageNow(session, message);
			return;
		}
		if (streamingRenderTimer !== undefined) return;
		const view = root.ownerDocument.defaultView;
		const renderLatest = () => {
			streamingRenderTimer = undefined;
			const pending = pendingStreamingMessage;
			pendingStreamingMessage = undefined;
			if (pending) renderStreamingMessageNow(pending.session, pending.message);
		};
		streamingRenderTimer = view ? view.setTimeout(renderLatest, 32) : globalThis.setTimeout(renderLatest, 32);
	}

	function resolveSessionRowStatus(session: PetChatSession): PetChatSessionRowStatus | undefined {
		const hosted = hostedLatest.get(session.id);
		if (isHostedTurnActive(hosted)) return hosted.requiresChatWindow || hosted.hostRequestId ? 'handoff' : 'running';
		const assistantStatus = assistantConversationStatuses.get(session.id);
		if (isSessionThinking(session.id) || assistantStatus === 'running') {
			return 'running';
		}
		const recordedTerminal = sessionTerminalStatuses.get(session.id);
		if (recordedTerminal) {
			return recordedTerminal;
		}
		const visible = getVisibleMessages(session);
		const latest = visible[visible.length - 1];
		if (latest?.role === 'pet') {
			if (latest.metadata?.status === 'failed') return 'failed';
			if (latest.metadata?.status === 'interrupted') return 'interrupted';
		}
		if (unreadCompletedSessions.has(session.id)) {
			return 'unread';
		}
		return undefined;
	}

	function resolveHistoryTabStatus(visibleSessions: readonly PetChatSession[]): PetChatSessionRowStatus | undefined {
		let best: PetChatSessionRowStatus | undefined;
		for (const session of visibleSessions) {
			if (session.id === activeSessionId) continue;
			const status = resolveSessionRowStatus(session);
			if (!status) continue;
			if (!best || SESSION_ROW_STATUS_PRIORITY[status] > SESSION_ROW_STATUS_PRIORITY[best]) {
				best = status;
			}
		}
		return best;
	}

	function syncSessionRowStatusesInDom(): void {
		const doc = root.ownerDocument;
		root.querySelectorAll<HTMLElement>('[data-chat-session-item]').forEach((item) => {
			const row = item.querySelector<HTMLElement>('[data-chat-session-row]');
			if (row?.dataset.chatSearchMessageId) return;
			const session = getSessionById(row?.dataset.chatSessionId);
			const status = session ? resolveSessionRowStatus(session) : undefined;
			if (status) {
				item.dataset.chatSessionStatus = status;
				let badge = row?.querySelector<HTMLElement>('[data-chat-session-status-badge]');
				if (row && !badge) {
					badge = doc.createElement('span');
					badge.className = 'pet-chat-history__status';
					row.append(badge);
				}
				if (badge) {
					badge.dataset.chatSessionStatusBadge = status;
					badge.textContent = SESSION_ROW_STATUS_LABELS[status];
				}
			} else {
				delete item.dataset.chatSessionStatus;
				row?.querySelector('[data-chat-session-status-badge]')?.remove();
			}
		});
		// A collapsed sidebar shows its most urgent status on the titlebar toggle.
		syncSidebarToggleStatusInDom();
		const historyTab = root.querySelector<HTMLButtonElement>('#pet-chat-rail-tab-history');
		if (historyTab) {
			const label = historyTab.querySelector<HTMLElement>('.pet-chat-rail-tab__label');
			const tabStatus = !isCompanionPresenceFolded ? resolveHistoryTabStatus(getOrderedSessions()) : undefined;
			const existingDot = label?.querySelector<HTMLElement>('[data-chat-history-tab-status]');
			if (tabStatus && label) {
				const dot = existingDot ?? doc.createElement('span');
				dot.className = 'pet-chat-rail-tab__dot';
				dot.dataset.chatHistoryTabStatus = tabStatus;
				dot.setAttribute('aria-hidden', 'true');
				if (!existingDot) label.append(dot);
				historyTab.setAttribute('aria-label', HISTORY_TAB_STATUS_ARIA[tabStatus]);
			} else {
				existingDot?.remove();
				historyTab.removeAttribute('aria-label');
			}
		}
	}

	function render(renderOptions: { preserveMessageScroll?: boolean } = {}): void {
    if (readinessDisposed) return;
    syncHostedUnread();
    scheduleQuickHistoryRefresh();
    isRendering = true;
    try {
    openTextMenu?.close();
		openFileLinkMenu?.close();
    const previousMessages = root.querySelector<HTMLElement>('[data-chat-messages]');
    if (previousMessages?.dataset.conversationId === activeSessionId) captureCurrentDraftText();
    const previousMessageScroll = previousMessages?.scrollTop ?? 0;
    const assistantFocus = (root.ownerDocument.activeElement as HTMLElement | null)?.dataset.assistantFocus;
    let preserveMessageScroll = renderOptions.preserveMessageScroll || Boolean(messageEditing || assistantFocus);
    const previousEditor = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]');
    const editorWasFocused = previousEditor && root.ownerDocument.activeElement === previousEditor;
    const editorSelection = previousEditor ? [previousEditor.selectionStart, previousEditor.selectionEnd] as const : undefined;
    renderedReadinessKey = readinessRenderKey();
		const previousActiveElement = root.ownerDocument.activeElement;
    const previousBudgetFocus = previousActiveElement instanceof HTMLElement && previousActiveElement.closest('[data-chat-context-budget-slot]')
      ? previousActiveElement.matches('[data-chat-context-budget-dismiss]') ? '[data-chat-context-budget-dismiss]' : '[data-chat-context-budget-summary]'
      : undefined;
		const previousComposerInput = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
		const composerWasFocused = previousActiveElement === previousComposerInput;
		const composerSelection = previousComposerInput
			? [previousComposerInput.selectionStart, previousComposerInput.selectionEnd] as const
			: undefined;
		const shouldRestoreSessionSearchFocus = Boolean(
			previousActiveElement instanceof HTMLElement
			&& previousActiveElement.closest('[data-chat-session-search-dialog]'),
		);
		const previousSearchSelection =
			previousActiveElement instanceof HTMLInputElement
			&& previousActiveElement.matches('[data-chat-session-search]')
				? captureTextInputSelection(previousActiveElement)
				: undefined;
		const activeSession = getActiveSession();

		const sessionDialogSnapshot = sessionDialogState.getSnapshot();
    const readiness = getReadiness();
    const replacement = getReplacementModel(readiness);
    const setupLabel = replacement ? undefined
      : readiness.reason === 'empty-pool' ? '添加模型'
      : readiness.reason === 'disabled' ? '启用模型'
      : readiness.reason === 'missing-key' ? '填写 API Key'
      : readiness.reason === 'missing-address' ? '填写 API 地址'
      : !readiness.retryable && !replacement && !aiSettingsStore ? '配置 AI' : undefined;
		const isThinking = isSessionThinking(activeSession.id) || Boolean(activeSession.companionDay && activeCompanionTurn());
    const supportsVision = getActiveRouteVisionCapability();
    const draft = currentDraft();
    const attachmentNotice = draft.attachments.length > 0 && !supportsVision
      ? imageAnalysisRouteReady() ? IMAGE_ATTACHMENT_DELEGATED_MESSAGE : IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE
		: draft.notice;
		const renameSession = getSessionById(sessionDialogSnapshot.renameSessionId);
		const deleteSession = getSessionById(sessionDialogSnapshot.deleteSessionId);
		const openMenuSession = getSessionById(sessionDialogSnapshot.openMenuSessionId);
		const orderedSessions = getOrderedSessions();
		const shouldShowSessionSearch = sessionSearch.isOpen || (!dual && Boolean(sessionSearch.query));
		const searchDialogSessions = shouldShowSessionSearch ? sessionSearch.getOrderedSessions({
			orderedSessions,
			activeSessionId,
		}) : [];
		if (shouldShowSessionSearch && dual && sessionSearch.query) {
			for (const result of sessionSearch.results) {
				if (!searchDialogSessions.some((row) => row.id === result.sessionId)) searchDialogSessions.push({
					id: result.sessionId, companionDay: result.companionDay, title: result.sessionTitle, messages: [],
					createdAt: 0, updatedAt: 0, isHydrated: false,
				});
			}
		}
		const searchDialogSessionsHtml = searchDialogSessions.map((session) => {
			const hits = dual ? sessionSearch.results.filter((result) => result.sessionId === session.id) : [];
			const query = sessionSearch.query;
			if (!hits.length) return renderSessionRow(session, activeSessionId, sessionDialogSnapshot.openMenuSessionId,
				resolveSessionRowStatus(session), { query, preview: sessionSearch.getPreview(session) });
			return hits.map(({ message }) => renderSessionRow(session, activeSessionId, sessionDialogSnapshot.openMenuSessionId,
				undefined, { query, message })).join('');
		}).join('');
		const activeMessages = getVisibleMessages(activeSession);
    const sameVisibleUsers = JSON.stringify(activeMessages.filter((message) => message.role === 'user').map((message) => message.id))
      === JSON.stringify([...root.querySelectorAll<HTMLElement>('article[data-chat-message="user"]')].map((element) => element.dataset.chatMessageId));
    if (previousMessages?.dataset.conversationId === activeSession.id && (sameVisibleUsers || Boolean(activeSession.companionDay))
      && previousMessages.scrollHeight - previousMessages.scrollTop - previousMessages.clientHeight > 48) preserveMessageScroll = true;
    assistant.rememberDisclosures();
    const hosted = usesHostedChat;
    // The window path wrote this history, so the host has nothing to edit,
    // retry, regenerate or fork from.
    const legacyConversation = isLegacyConversation(activeSession);
    const latestAttempt = latestHostedTurn(activeSession.id);
    const hostedForkPoints = hosted ? hostedForkAttemptIds(activeSession.id) : undefined;
    assistant.setConversation(activeSession.id, activeMessages, hosted);
		const isAiConnected = Boolean(respond || createResponder || hostedChat);
		const allModelOptions = aiSettingsStore ? getModelSwitchOptions(aiSettingsStore) : [];
		const intentConfigurationId = pendingConnectionIntent?.intent.configurationId;
		const modelOptions = intentConfigurationId ? allModelOptions.filter((option) => option.configurationId === intentConfigurationId) : allModelOptions;
		const displaySelection = getSessionModelSelection(activeSession);
		const currentModelKey = displaySelection ? getChatModelKey(displaySelection) : '';
    const needsReplacementAccount = replacement && (displaySelection?.modelId === replacement.modelId
      || allModelOptions.some((candidate) => candidate.key !== replacement.key && candidate.label === replacement.label));
		const selectedModel = allModelOptions.find((option) => option.key === currentModelKey);
    // ZP-2026-0134：演示与浏览器本地模拟身份优先于已选模型、会话选择和宿主标签。
    const modelLabel = isDemoMode
      ? `${PET_CHAT_DEMO_MODE_LABEL} · 本地离线`
      : !isAiConnected && !requiresConfiguration
        ? '本地模拟 · 未连接 AI'
		: selectedModel ? `${selectedModel.label} · ${selectedModel.connectionName}` : displaySelection?.modelId || (requiresConfiguration ? '选择模型' : options.modelLabel?.trim() || '当前模型');
		const isRoutingDisabled = historyMutation || isSessionThinking() || historyLoadStatus === 'loading' || pendingConnectionIntent?.phase === 'committing' || pendingConnectionIntent?.phase === 'preparing';
    const modelMenuId = 'pet-chat-model-menu';
		const companionName = companionIdentity.name;
		const shouldShowIntro = activeMessages.length === 0;
		const historySummary = historyLoadStatus === 'loading'
			? '正在加载历史…'
			: historyLoadStatus === 'failed'
				? '历史加载失败，可重试；原记录已保留'
				: dual ? '' : `${orderedSessions.length} / ${orderedSessions.length} 段对话`;
		const searchSummary = sessionSearch.getSummary();
		const companionStageSnapshot = options.companionStageSnapshot;
		const companionStageMountKeyNext = companionStageLifecycle.getMountKey(companionStageSnapshot);
		const preservedCompanionStageHost =
			companionStageLifecycle.getPreservedHost(companionStageSnapshot, companionStageMountKeyNext);

				// The main chat rewrites only its tail: the latest user message edits and the
				// latest attempt retries; earlier messages stay readable where they are.
				const hideMainChatRewrites = activeSession.companionDay && activeSession.currentMessageId !== getCurrentMessageId(activeSession);
				const renderTimelineRow = (message: PetChatMessage): string => {
					const rendered = renderMessage(message, companionIdentity, {
						editing: messageEditing,
						readOnly: legacyConversation,
						hideRewrite: Boolean(activeSession.companionDay && (hideMainChatRewrites ||
							message.id !== (message.role === 'user' ? latestAttempt?.messageId : latestAttempt?.target.attemptId))),
						canRetry: hosted ? message.id === latestAttempt?.target.attemptId : Boolean(getChatRecoveryTarget(activeSession, message.id)),
						canFork: !activeSession.companionDay && (!hosted || (hostedForkCreationEnabled && hostedForkPoints?.has(message.id) === true)),
						canRegenerate: !hosted || message.id === latestAttempt?.target.attemptId,
						busy: Boolean(isSessionThinking() || messageEditing || isCheckingSubmission || historyMutation || pendingConnectionIntent),
					});
					// A recorded work process precedes the reply it belongs to, in arrival order.
					const work = message.role === 'pet' ? assistant.beforeMessageHtml(message.id) : '';
					const userSuffix = message.role === 'user' ? contextBudgetSlotHtml(activeSession, message) + assistant.activityHtml(message.id) : '';
					return work + rendered + userSuffix + renderRegenerationNotice(message.id);
				};
				const layoutHtml = renderPetChatLayout({
					variant: layoutVariant,
					sessionTitle: activeSession.companionDay ? undefined : hasSessionContent(activeSession) || activeSession.titleSource === 'user-renamed'
						? getSessionTitle(activeSession, activeSessionId) : dual && historyLoadStatus === 'ready' ? '新对话' : undefined,
					isMainChat: Boolean(activeSession.companionDay),
					sidebarToggleStatus: isSidebarCollapsed ? sidebarToggleStatus() : undefined,
					isSidebarCollapsed,
					isCompanionPresenceFolded,
					historyLoadStatus,
					historyTabStatus: resolveHistoryTabStatus(orderedSessions),
					isThinking,
					canStopCurrentReply: Boolean(activeSession.companionDay && activeCompanionTurn()) || executionOwner.isSessionThinking(activeSession.id) || isHostedTurnActive(hostedLatest.get(activeSession.id)),
					shouldShowSessionSearch,
					sessionSearchQuery: sessionSearch.query,
					searchSummary,
					visibleSessionsHtml: orderedSessions.map((session) => renderSessionRow(session, activeSessionId, sessionDialogSnapshot.openMenuSessionId, resolveSessionRowStatus(session))).join(''),
					searchDialogSessionsHtml,
				sessionEmptyText: '还没有更多会话。',
				searchDialogEmptyText: sessionSearch.query ? '没有找到匹配的会话。' : '还没有更多会话。',
				historySummary,
				companionName,
				assistantToolbarHtml: assistant.toolbarHtml(),
        assistantCapabilityHtml: assistant.capabilityHtml(),
				assistantActivityHtml: assistant.activityHtml(),
				shouldShowIntro,
				messagesHtml: renderHistoryNotice(activeSession) + renderEarlier(activeSession)
					+ (activeSession.companionDay ? renderDatedTimeline(activeMessages, renderTimelineRow) : activeMessages.map(renderTimelineRow).join('')),
				typingMessageHtml: isThinking
					? `<article class="pet-chat-message pet-chat-message--pet" data-chat-typing aria-label="${escapeHtml(companionName)}正在回复"><div class="pet-chat-message__bubble pet-chat-message__bubble--typing pet-speech-bubble" data-pet-speech-bubble-side="left">${assistant.getStatus() === 'running' ? '正在处理你的任务…' : '正在想怎么回答…'}</div></article>`
					: '',
				readinessMessage: readiness.status === 'ready' ? undefined : readiness.message,
				isReadinessBlocked: readiness.status === 'blocked',
				isReadinessRetryable: readiness.retryable,
        configureAiLabel: setupLabel,
        replacementModelLabel: replacement
          ? `改用 ${replacement.label}${needsReplacementAccount ? ` · ${replacement.connectionName}` : ''}`
          : undefined,
				isConversationPersistenceUnavailable: Boolean(options.conversationPersistenceFailure),
				attachmentDraftsHtml: renderAttachmentDrafts(draft.attachments),
				attachmentNotice,
				draftText: draft.text,
				attachmentAccept: CHAT_IMAGE_ATTACHMENT_ACCEPT,
				attachmentCount: draft.attachments.length,
				attachmentMaxCount: CHAT_IMAGE_ATTACHMENT_MAX_COUNT,
				canChooseResource: assistant.canChooseResource(),
				modelMenuId,
				modelLabel,
				isModelSwitchDisabled: !aiSettingsStore || modelOptions.length === 0 || isRoutingDisabled,
				isModelMenuOpen: openRoutingMenu === 'model',
				routingMenuHtml: renderRoutingMenu({
					id: modelMenuId,
					options: modelOptions,
					currentValue: currentModelKey,
					isOpen: openRoutingMenu === 'model',
				}),
				companionStageShellHtml: renderCompanionStageShell({
					isEnabled: Boolean(companionStageSnapshot),
					isFolded: isCompanionPresenceFolded,
				}),
				sessionContextMenuHtml: renderSessionContextMenu(openMenuSession, sessionDialogSnapshot.openMenuPosition),
				companionContextMenuHtml: renderCompanionContextMenu(openCompanionMenu, isCompanionPresenceFolded),
					renameDialogHtml: renderRenameDialog(renameSession, activeSessionId, sessionDialogSnapshot.renameDraft),
					deleteDialogHtml: renderDeleteDialog(deleteSession, activeSessionId, (() => {
						const deleteState = sessionManagement.getDeleteState();
						return {
							isBusy: Boolean(deleteSession && (isSessionThinking(deleteSession.id) || assistant.hasActiveTaskForConversation(deleteSession.id))),
							isStopping: deleteState.busy,
							error: deleteState.error,
						};
					})()),
				});

		renderPetChatLayoutInto(root, layoutHtml, preservedCompanionStageHost);
		if (preservedCompanionStageHost && root.contains(preservedCompanionStageHost)) {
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
		}

		syncCompanionStageAdjustmentPanel();

		persistentLayoutBindings?.abort();
    persistentLayoutBindings = new AbortController();
		if (dual) bindDualControls();
		bindHistory();
		sessionManagement.bindDialogs();
		bindMessageActions();
		bindComposer();
    bindContextBudgetFeedback();
    if (previousBudgetFocus) root.querySelector<HTMLElement>(previousBudgetFocus)?.focus({ preventScroll: true });
		if (composerWasFocused && composerSelection) {
			const composer = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
			composer?.focus({ preventScroll: true });
			composer?.setSelectionRange(
				Math.min(composerSelection[0], composer.value.length),
				Math.min(composerSelection[1], composer.value.length),
			);
		}
    if (!readinessDisposed && (settingsKey() !== credentialSettingsKey || (aiSettingsStore && poolDefaultSettingsKey !== getPoolSettingsKey()))) {
      const revision = readinessRevision;
      queueMicrotask(() => { if (!readinessDisposed && revision === readinessRevision) void refreshReadiness(); });
    }
    assistant.bind(root);
    const nextMessages = root.querySelector<HTMLElement>('[data-chat-messages]');
    if (nextMessages) nextMessages.dataset.conversationId = activeSession.id;
    if (assistantFocus) [...root.querySelectorAll<HTMLElement>('[data-assistant-focus]')]
      .find((element) => element.dataset.assistantFocus === assistantFocus)?.focus({ preventScroll: true });
		sidebarResize.sync();
		sidebarResize.bind();
		bindCompanionPresenceInteractions();
		bindTransientMenuDismiss();
		bindTextContextMenu();
		companionStageLifecycle.ensurePresenceCommandListener(companionStageSnapshot);
		void companionStageLifecycle.sync(companionStageSnapshot, companionStageMountKeyNext);
		if (shouldShowSessionSearch && shouldRestoreSessionSearchFocus) {
			const nextSearchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
			if (nextSearchInput && previousSearchSelection) {
				restoreTextInputSelection(nextSearchInput, previousSearchSelection);
			} else {
				focusSessionSearchInput();
			}
		}
    if (preserveMessageScroll) {
      const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
      if (messages) {
        messages.style.scrollBehavior = 'auto';
        messages.scrollTop = previousMessageScroll;
        messages.style.removeProperty('scroll-behavior');
      }
      if (editorWasFocused && editorSelection) {
        const editor = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]');
        editor?.focus({ preventScroll: true });
        editor?.setSelectionRange(...editorSelection);
      }
			} else {
				scrollMessagesToLatest();
			}
      syncReadingState();
			if (pendingConnectionIntent || connectionIntentFailure || connectionIntentNotice) revealConnectionIntentNotice();
		} finally {
			isRendering = false;
		}
		}

	function syncSidebarCollapsedState(): void {
		if (isSidebarCollapsed) cancelChatStageAdjustment();
		const shell = root.querySelector<HTMLElement>('[data-chat-sidebar-collapsed]');
		const sidebarToggles = root.querySelectorAll<HTMLButtonElement>('[data-chat-sidebar-toggle]');
		const historyPanel = root.querySelector<HTMLElement>('[data-chat-history-panel]');

		shell?.setAttribute('data-chat-sidebar-collapsed', isSidebarCollapsed ? 'true' : 'false');
		syncSidebarToggleStatusInDom();
		historyPanel?.setAttribute('aria-hidden', isSidebarCollapsed ? 'true' : 'false');
		if (isSidebarCollapsed) {
			if (historyPanel?.contains(root.ownerDocument.activeElement)) sidebarToggles[0]?.focus();
			historyPanel?.setAttribute('inert', '');
		} else {
			historyPanel?.removeAttribute('inert');
		}
		sidebarResize.sync();
	}

	function syncCompanionPresenceFoldedState(): void {
		if (isCompanionPresenceFolded) cancelChatStageAdjustment();
		// Folding removes the stage menu from the DOM. Clear its source state too
		// so the trigger cannot keep an expanded visual state with no menu target.
		if (isCompanionPresenceFolded) {
			openCompanionMenu = undefined;
		}
		const shell = root.querySelector<HTMLElement>('[data-chat-companion-presence-folded]');
		const stage = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		const railStagePanel = root.querySelector<HTMLElement>('[data-chat-rail-stage-panel]');
		const historySection = root.querySelector<HTMLElement>('[data-chat-history-section]');
		const toggles = root.querySelectorAll<HTMLButtonElement>('[data-chat-companion-presence-toggle]');
		const isRailStageLayout = layoutVariant === 'rail-stage';
		const toggleAriaLabel = isCompanionPresenceFolded ? '展开桌宠舞台' : '折叠桌宠舞台';
		const activeRailStageView = isCompanionPresenceFolded ? 'history' : 'stage';

		shell?.setAttribute('data-chat-companion-presence-folded', isCompanionPresenceFolded ? 'true' : 'false');
		if (isRailStageLayout) {
			shell?.setAttribute('data-chat-rail-stage-view', activeRailStageView);
		}
		stage?.setAttribute('data-chat-companion-stage-folded', isCompanionPresenceFolded ? 'true' : 'false');
		stage?.setAttribute('aria-hidden', isCompanionPresenceFolded ? 'true' : 'false');
		railStagePanel?.setAttribute('aria-hidden', isCompanionPresenceFolded ? 'true' : 'false');
		historySection?.setAttribute('aria-hidden', isRailStageLayout && !isCompanionPresenceFolded ? 'true' : 'false');
		if (isCompanionPresenceFolded) {
			stage?.setAttribute('inert', '');
			railStagePanel?.setAttribute('inert', '');
			historySection?.removeAttribute('inert');
		} else {
			stage?.removeAttribute('inert');
			railStagePanel?.removeAttribute('inert');
			if (isRailStageLayout) {
				historySection?.setAttribute('inert', '');
			} else {
				historySection?.removeAttribute('inert');
			}
		}
		toggles.forEach((toggle) => {
			if (isRailStageLayout) {
				const target = toggle.dataset.chatCompanionPresenceTarget;
				const isSelected = target === activeRailStageView;
				toggle.setAttribute('aria-selected', String(isSelected));
				toggle.tabIndex = isSelected ? 0 : -1;
				return;
			}

			toggle.setAttribute('aria-label', toggleAriaLabel);
		});
		root.querySelector('[data-chat-companion-menu]')?.remove();
		if (isCompanionPresenceFolded) {
			const menuButton = root.querySelector<HTMLButtonElement>('[data-chat-companion-menu-button]');
			menuButton?.setAttribute('aria-expanded', 'false');
			menuButton?.removeAttribute('aria-controls');
		}
			if (!isCompanionPresenceFolded && isRailStageLayout) {
				companionStageLifecycle.refreshLayout();
			}
			syncSessionRowStatusesInDom();
		}

	function closeConversationManagement(): void {
		sessionDialogState.closeAll();
		openCompanionMenu = undefined;
    openRoutingMenu = undefined;
		messageEditing = undefined;
	}

	function closeSessionSearchDialog(options: {
		clearQuery?: boolean;
	} = {}): void {
		sessionSearch.close(dual ? { clearQuery: false } : options);
	}

	function dismissSessionSearch(): void {
		closeSessionSearchDialog({ clearQuery: true });
		render();
		root.querySelector<HTMLButtonElement>(isSidebarCollapsed ? '[data-chat-sidebar-toggle]' : '[data-chat-search-toggle]')
			?.focus({ preventScroll: true });
	}

	function closeTransientMenus(): boolean {
		if (pendingConnectionIntent?.phase === 'selecting' && openRoutingMenu) {
			cancelConnectionIntent();
			return true;
		}
		const closedAttachmentMenu = closeAttachmentMenu();
		if (!sessionDialogState.hasOpenMenu && !openRoutingMenu && !openCompanionMenu) {
			return closedAttachmentMenu;
		}

		sessionDialogState.closeMenu();
		openCompanionMenu = undefined;
		openRoutingMenu = undefined;
		return true;
	}

	async function dispatchCompanionMenuAction(actionId: PetContextMenuActionId): Promise<void> {
		openCompanionMenu = undefined;
		switch (actionId) {
			case 'close-chat':
				render({ preserveMessageScroll: true });
				await closePetChatWindow();
				return;
			case 'open-story':
				render();
				await openPetStoryWindow();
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
			case 'adjust-chat-stage':
				beginChatStageAdjustment();
				return;
			case 'open-chat':
			case 'resize':
				return;
		}
	}

	function dispatchCompanionTouch(event: MouseEvent, card: HTMLElement): void {
		if (!options.companionStageSnapshot || !companionStageLifecycle.getRuntimeBridge() || isCompanionPresenceFolded) {
			return;
		}

		const session = getSessionById(activeSessionId);
		const messageId = session ? getCurrentMessageId(session) : undefined;
		const triggerToken = resolvePetFeedbackTarget({
			cardRect: card.getBoundingClientRect(),
			clientY: event.clientY,
			dividerPercent: options.companionStageSnapshot.preferences.dividerPercent,
		});

		void companionStageLifecycle.getRuntimeBridge()?.dispatchUserTouch({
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
			if (event.target instanceof Element && event.target.closest('[data-chat-companion-menu-button]')) {
				// The stage menu trigger is a control, not pet surface: the pet card
				// can sit under it, so only skip the tap here and let the button's own
				// click handler run. The drag flag still applies to this click.
				suppressCompanionClick = false;
				return;
			}

			if (event.defaultPrevented || event.button !== 0 || isChatStageAdjusting || suppressCompanionClick) {
				suppressCompanionClick = false;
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
		}, { signal: persistentLayoutBindings?.signal });

		stage?.addEventListener('contextmenu', (event) => {
			if (isChatStageAdjusting) {
				event.preventDefault();
				return;
			}
			if (!options.companionStageSnapshot) {
				return;
			}

			event.preventDefault();
			openCompanionMenu = {
				x: event.clientX,
				y: event.clientY,
			};
			sessionDialogState.closeMenu();
			openRoutingMenu = undefined;
			render();
		}, { signal: persistentLayoutBindings?.signal });

		stage?.addEventListener('pointerdown', (event) => {
			if (!isChatStageAdjusting || isChatStageSaving || event.button !== 0 || (event.target instanceof Element && event.target.closest('[data-chat-stage-adjustment]'))) {
				return;
			}
			const card = stage.querySelector<HTMLElement>('.pet-card');
			const cardRect = card?.getBoundingClientRect();
			if (!cardRect || event.clientX < cardRect.left || event.clientX > cardRect.right || event.clientY < cardRect.top || event.clientY > cardRect.bottom) {
				return;
			}
			const layout = companionStageLifecycle.getLayout();
			if (!layout) return;
			chatStageDrag = {
				startX: event.clientX,
				startY: event.clientY,
				layout,
				moved: false,
			};
			stage.setPointerCapture?.(event.pointerId);
			stage.focus({ preventScroll: true });
			event.preventDefault();
		}, { signal: persistentLayoutBindings?.signal });

		stage?.addEventListener('pointermove', (event) => {
			if (!chatStageDrag) return;
			const dx = event.clientX - chatStageDrag.startX;
			const dy = event.clientY - chatStageDrag.startY;
			if (Math.abs(dx) > 2 || Math.abs(dy) > 2) chatStageDrag.moved = true;
			moveChatStage(chatStageDrag.layout, dx, dy);
			event.preventDefault();
		}, { signal: persistentLayoutBindings?.signal });

		const finishStageDrag = (event: PointerEvent) => {
			if (!chatStageDrag) return;
			const didMove = chatStageDrag.moved;
			chatStageDrag = undefined;
			if (didMove) suppressCompanionClick = true;
			try { stage?.releasePointerCapture?.(event.pointerId); } catch { /* pointer capture may already be released */ }
		};
		stage?.addEventListener('pointerup', finishStageDrag, { signal: persistentLayoutBindings?.signal });
		stage?.addEventListener('pointercancel', finishStageDrag, { signal: persistentLayoutBindings?.signal });
		stage?.addEventListener('keydown', (event) => {
			if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
				event.preventDefault();
				const rect = stage.getBoundingClientRect();
				stage.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.x + rect.width / 2, clientY: rect.y + 20 }));
				root.querySelector<HTMLElement>('[data-chat-companion-action]')?.focus();
				return;
			}
			if (!isChatStageAdjusting || isChatStageSaving || (event.target instanceof Element && event.target.closest('[data-chat-stage-adjustment]'))) return;
			const layout = companionStageLifecycle.getLayout();
			if (!layout || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
			event.preventDefault();
			const step = event.shiftKey ? 20 : 4;
			moveChatStage(layout, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : undefined,
				event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : undefined);
		}, { signal: persistentLayoutBindings?.signal });

		root.querySelector<HTMLInputElement>('[data-chat-stage-scale]')?.addEventListener('input', (event) => {
			setChatStageDraft({ scaleMultiplier: Number((event.currentTarget as HTMLInputElement).value) });
		}, { signal: persistentLayoutBindings?.signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-recommend]')?.addEventListener('click', () => {
			const offsetY = companionStageLifecycle.getRecommendedOffsetY();
			if (chatStageDraftProfile && offsetY !== undefined) setChatStageDraft({ offsetY });
		}, { signal: persistentLayoutBindings?.signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-reset]')?.addEventListener('click', resetChatStageAdjustment, { signal: persistentLayoutBindings?.signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-cancel]')?.addEventListener('click', cancelChatStageAdjustment, { signal: persistentLayoutBindings?.signal });
		root.querySelector<HTMLButtonElement>('[data-chat-stage-save]')?.addEventListener('click', () => { void saveChatStageAdjustment(); }, { signal: persistentLayoutBindings?.signal });

		const companionMenu = root.querySelector<HTMLElement>('[data-chat-companion-menu]');
		if (companionMenu && openCompanionMenu) {
			const { width, height } = companionMenu.getBoundingClientRect();
			const trigger = openCompanionMenu.trigger;
			const desiredLeft = trigger ? trigger.right - width : openCompanionMenu.x;
			const desiredTop = trigger ? trigger.bottom + COMPANION_MENU_TRIGGER_GAP : openCompanionMenu.y;
			companionMenu.style.left = `${Math.max(8, Math.min(desiredLeft, window.innerWidth - width - 8))}px`;
			companionMenu.style.top = `${Math.max(8, Math.min(desiredTop, window.innerHeight - height - 8))}px`;
		}

		const companionMenuButton = root.querySelector<HTMLButtonElement>('[data-chat-companion-menu-button]');
		if (companionMenuButton) {
			// The pet context menu shares its actions with this button, but it
			// does not expand the button's anchored menu or activate its styling.
			const isButtonMenuOpen = Boolean(openCompanionMenu?.trigger);
			companionMenuButton.setAttribute('aria-expanded', isButtonMenuOpen ? 'true' : 'false');
			if (isButtonMenuOpen) {
				companionMenuButton.setAttribute('aria-controls', COMPANION_MENU_ID);
			} else {
				companionMenuButton.removeAttribute('aria-controls');
			}
			companionMenuButton.addEventListener('click', () => {
				if (isChatStageAdjusting) {
					return;
				}

				if (openCompanionMenu?.trigger) {
					openCompanionMenu = undefined;
					render();
					return;
				}

				const rect = companionMenuButton.getBoundingClientRect();
				openCompanionMenu = {
					// Fallback for the first paint; the measured menu width
					// right-aligns it to the button right after this render.
					x: rect.right,
					y: rect.bottom,
					trigger: { right: rect.right, bottom: rect.bottom },
				};
				sessionDialogState.closeMenu();
				openRoutingMenu = undefined;
				render();
				root.querySelector<HTMLButtonElement>('[data-chat-companion-action]')?.focus({ preventScroll: true });
			}, { signal: persistentLayoutBindings?.signal });
		}

		const companionActions = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-companion-action]'));
		companionActions.forEach((button, index) => {
			button.addEventListener('keydown', (event) => {
				if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
				event.preventDefault();
				companionActions[(index + (event.key === 'ArrowDown' ? 1 : companionActions.length - 1)) % companionActions.length]?.focus();
			});
			button.addEventListener('click', () => {
				const actionId = button.dataset.chatCompanionAction as PetContextMenuActionId | undefined;
				if (actionId) {
					void dispatchCompanionMenuAction(actionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-companion-presence-toggle]').forEach((button) => {
			button.addEventListener('click', () => {
				const targetView = button.dataset.chatCompanionPresenceTarget;
				if (targetView === 'stage') {
					if (isCompanionPresenceFolded) {
						void dispatchCompanionMenuAction('show-pet');
					}
					return;
				}

				if (targetView === 'history') {
					if (!isCompanionPresenceFolded) {
						void dispatchCompanionMenuAction('hide-pet');
					}
					return;
				}

				void dispatchCompanionMenuAction(isCompanionPresenceFolded ? 'show-pet' : 'hide-pet');
			});
		});

		const railTabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-rail-tab]'));
		railTabs.forEach((tab, index) => {
			tab.addEventListener('keydown', (event) => {
				let nextIndex: number;
				switch (event.key) {
					case 'ArrowRight': nextIndex = (index + 1) % railTabs.length; break;
					case 'ArrowLeft': nextIndex = (index - 1 + railTabs.length) % railTabs.length; break;
					case 'Home': nextIndex = 0; break;
					case 'End': nextIndex = railTabs.length - 1; break;
					default: return;
				}
				event.preventDefault();
				railTabs[nextIndex].focus();
				railTabs[nextIndex].click();
			});
		});
	}

	function bindTransientMenuDismiss(): void {
		const shell = root.querySelector<HTMLElement>('.pet-chat-shell');
		if (!shell) {
			return;
		}

		const dismissFromPointerTarget = (target: EventTarget | null): void => {
			if (target instanceof Element && target.closest('.pet-chat-composer__attachment-picker')) return;
			closeAttachmentMenu();
			if (!sessionDialogState.hasOpenMenu && !openRoutingMenu && !openCompanionMenu) {
				return;
			}

			if (
				target instanceof Element &&
				(target.closest('.pet-context-menu, .pet-ui-menu') ||
					// The stage button toggles the menu itself; dismissing here
					// would close and immediately reopen it.
					target.closest('[data-chat-companion-menu-button]') ||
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
		}, { signal: persistentLayoutBindings?.signal });

		shell.addEventListener('click', (event) => {
			dismissFromPointerTarget(event.target);
		}, { signal: persistentLayoutBindings?.signal });

		shell.addEventListener('wheel', () => {
			if (closeTransientMenus()) {
				render();
			}
		}, { signal: persistentLayoutBindings?.signal });

		shell.addEventListener('keydown', (event) => {
			if (event.key !== 'Escape') {
				return;
			}
			if (isChatStageAdjusting) {
				event.preventDefault();
				event.stopPropagation();
				cancelChatStageAdjustment();
				return;
			}

			if (closeAttachmentMenu(true)) {
				event.preventDefault();
				return;
			}
			const wasModelMenuOpen = Boolean(openRoutingMenu);
			const wasCompanionMenuOpen = Boolean(openCompanionMenu);
			const companionMenuOpenedByButton = Boolean(openCompanionMenu?.trigger);
			const openMenuSessionId = root.querySelector<HTMLElement>('[data-chat-session-menu]')?.dataset.chatSessionId;
			if (closeTransientMenus()) {
				event.preventDefault();
				render();
				if (wasModelMenuOpen) root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.focus();
				else if (openMenuSessionId) focusSessionRow(openMenuSessionId);
				else if (wasCompanionMenuOpen) {
					root.querySelector<HTMLElement>(companionMenuOpenedByButton
						? '[data-chat-companion-menu-button]'
						: '[data-chat-companion-stage]')?.focus({ preventScroll: true });
				}
			}
		}, { signal: persistentLayoutBindings?.signal });
	}

	/**
	 * 消息区的 right click 由应用自己的紧凑菜单承接，避免 WebView 原生菜单带出
	 * Look Up / Translate / Inspect Element 这类浏览器项。会话行、桌宠舞台等区域
	 * 已在各自目标上 preventDefault 并渲染自己的菜单，这里用 defaultPrevented 让位；
	 * 输入框继续保留原生菜单，右键粘贴仍是可靠路径。
	 */
	function bindTextContextMenu(): void {
		const shell = root.querySelector<HTMLElement>('.pet-chat-shell');
		if (!shell) return;
		const fileLinkFromTarget = (target: EventTarget | null): HTMLAnchorElement | undefined =>
			target instanceof Element ? target.closest<HTMLAnchorElement>('a[data-chat-file-link]') ?? undefined : undefined;
		const openFileLinkMenuAt = (link: HTMLAnchorElement, x: number, y: number): void => {
			const path = link.dataset.chatFileLink;
			if (!path) return;
			openTextMenu?.close();
			openFileLinkMenu?.close();
			let handle: PetChatFileLinkMenuHandle | undefined;
			handle = openPetChatFileLinkMenu({
				ownerDocument: root.ownerDocument,
				x,
				y,
				path,
				returnFocusTo: link,
				onOpen: (filePath) => assistant.openChatFileLink(filePath),
				onReveal: (filePath) => assistant.revealChatFileLink(filePath),
				copyText: writeClipboardText,
				onClose: () => { if (openFileLinkMenu === handle) openFileLinkMenu = undefined; },
			});
			openFileLinkMenu = handle;
		};

		shell.addEventListener('click', (event) => {
			if (event.target instanceof Element && event.target.closest('a[data-chat-disabled-file-link]')) {
				event.preventDefault();
				return;
			}
			const link = fileLinkFromTarget(event.target);
			if (!link) return;
			event.preventDefault();
			if (link.dataset.chatFileLink) void assistant.openChatFileLink(link.dataset.chatFileLink);
		}, { signal: persistentLayoutBindings?.signal });
		shell.addEventListener('auxclick', (event) => {
			if (fileLinkFromTarget(event.target)) event.preventDefault();
		}, { signal: persistentLayoutBindings?.signal });

		// WKWebView 的右键 mousedown 默认会清掉消息里已经选好的文字，高亮在菜单出现
		// 前就消失。只在真的有选区时阻止默认，保住用户刚选中的段落；菜单仍由随后的
		// contextmenu 事件打开。
		shell.addEventListener('mousedown', (event) => {
			if (event.button !== 2) return;
			const target = event.target;
			if (!(target instanceof Element) || !target.closest('[data-chat-messages]')) return;
			if (!(root.ownerDocument.getSelection()?.toString().trim())) return;
			event.preventDefault();
		}, { signal: persistentLayoutBindings?.signal });

		shell.addEventListener('contextmenu', (event) => {
			if (event.defaultPrevented) return;
			const target = event.target;
			if (!(target instanceof Element) || !target.closest('[data-chat-messages]')) return;
			const fileLink = fileLinkFromTarget(target);
			if (fileLink) {
				openFileLinkMenuAt(fileLink, event.clientX, event.clientY);
				event.preventDefault();
				return;
			}

			openTextMenu?.close();
			openFileLinkMenu?.close();
			let handle: PetChatTextMenuHandle | undefined;
			handle = openPetChatTextMenu({
				ownerDocument: root.ownerDocument,
				x: event.clientX,
				y: event.clientY,
				selectionText: root.ownerDocument.getSelection()?.toString() ?? '',
				messageContent: target.closest<HTMLElement>('.pet-chat-message__content'),
				onClose: () => { if (openTextMenu === handle) openTextMenu = undefined; },
			});
			openTextMenu = handle;
			// 消息区里即使没有可复制内容，也不退回 WebView 原生浏览器菜单。
			event.preventDefault();
		}, { signal: persistentLayoutBindings?.signal });

		shell.addEventListener('keydown', (event) => {
			if (!((event as KeyboardEvent).shiftKey && event.key === 'F10') && event.key !== 'ContextMenu') return;
			const link = fileLinkFromTarget(event.target);
			if (!link) return;
			event.preventDefault();
			event.stopPropagation();
			const bounds = link.getBoundingClientRect();
			openFileLinkMenuAt(link, bounds.left, bounds.bottom);
		}, { signal: persistentLayoutBindings?.signal });
	}

	function activateSession(sessionId: string, options: {
		closeSearchDialog?: boolean;
	} = {}): Promise<void> {
		if (historyMutation || isConnectionIntentPending()) return Promise.resolve();
		if (!sessionId || sessionId === activeSessionId) {
			if (options.closeSearchDialog) {
				closeSessionSearchDialog({ clearQuery: true });
				render();
			}
			return Promise.resolve();
		}
		switchActiveSession(sessionId);
    historyNotice = undefined;
    pendingRegeneration = undefined;
    messageEditing = undefined;
		sessionDialogState.closeMenu();
		if (options.closeSearchDialog) {
			closeSessionSearchDialog({ clearQuery: true });
		}
		persistence.persistActiveSession(activeSessionId || undefined);
		const session = getSessionById(sessionId);
		if (conversationStore && session && !session.isHydrated) {
			historyLoadStatus = 'loading';
			render();
			return hydrateSessionOnDemand(sessionId).then((loaded) => {
				historyLoadStatus = loaded ? 'ready' : 'failed';
				render();
			});
		}

		render();
		return Promise.resolve();
	}

	/**
	 * Quick input entry point (ZP-2026-0076): bring an already persisted
	 * session / message into view without creating turns or duplicating work.
	 */
	async function locateMessage(target: PetChatLocateTarget): Promise<void> {
		if (readinessDisposed || !target.sessionId) return;
		if (dual) return navigate({ locate: target });
		const existing = getSessionById(target.sessionId);
		// Quick input can create a conversation or append to a cached one
		// while the full chat is hidden.
		if ((!existing || (existing.isHydrated && target.messageId
			&& !existing.messages.some((message) => message.id === target.messageId)))
			&& conversationStore && !isSessionThinking() && !historyMutation && !persistence.hasPendingWrites) {
			const identity = captureSuiteHistoryIdentity();
			const operation = captureChatOperationIdentity();
			const session = await loadConversationSession(target.sessionId).catch(() => undefined);
			if (!isCurrentSuiteHistoryIdentity(identity) || !isCurrentChatOperation(operation)
				|| isSessionThinking() || historyMutation || persistence.hasPendingWrites || !session
				|| (session.suiteId !== undefined && session.suiteId !== identity.suiteId)) return;
			replaceSession(session);
			if (target.sessionId === activeSessionId) render({ preserveMessageScroll: true });
		}
		if (!getSessionById(target.sessionId)) return;
		if (target.sessionId !== activeSessionId) {
			await activateSession(target.sessionId, { closeSearchDialog: true });
		}
		if (readinessDisposed) return;
		if (!target.messageId) {
			scrollMessagesToLatest();
			return;
		}
		findRenderedMessage(target.messageId)?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
	}

	function bindHistory(): void {
		root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-cancel]')?.addEventListener('click', cancelConnectionIntent);
		root.querySelector<HTMLButtonElement>('[data-chat-connection-intent-retry]')?.addEventListener('click', () => {
			requestConnectionIntentRetry();
		});
    root.querySelector<HTMLButtonElement>('[data-chat-history-dismiss]')?.addEventListener('click', () => { historyNotice = undefined; render({ preserveMessageScroll: true }); });
	    root.querySelector<HTMLButtonElement>('[data-chat-history-retry-write]')?.addEventListener('click', async () => {
	      if (historyMutation || isSessionThinking()) return;
	      historyMutation = true;
	      try {
	        const recoveredSessionIds = await persistence.retryFailedWrites();
	        for (const sessionId of recoveredSessionIds) failedPersistenceSessions.delete(sessionId);
	        historyNotice = '消息已保存。';
	      } catch {
	        historyNotice = '保存仍未完成，请稍后重试。';
	      } finally {
	        historyMutation = false;
	        render({ preserveMessageScroll: true });
	      }
	    });
    root.querySelectorAll<HTMLButtonElement>('[data-chat-history-reload]').forEach((button) => button.addEventListener('click', async () => {
      if (historyMutation || isSessionThinking()) return;
      const historyIdentity = captureSuiteHistoryIdentity();
      const sessionId = activeSessionId;
      const mutationOwner = {};
      historyMutationOwner = mutationOwner;
      historyMutation = true;
      try {
        await persistence.flush().catch(() => undefined);
        if (!isCurrentSuiteHistoryIdentity(historyIdentity) || activeSessionId !== sessionId) return;
        if (historyLoadStatus === 'failed' && (dual || !persistence.hasLocalConversationChanges)) { await hydrateFromConversationStore(); return; }
        const session = await loadConversationSession(sessionId);
        if (!isCurrentSuiteHistoryIdentity(historyIdentity) || activeSessionId !== sessionId) return;
		if (session && messageEditing && !session.messages.some((message) => message.id === messageEditing?.messageId)) {
			draftState.setText(draftKey(activeSessionId), messageEditing.text);
			messageEditing = undefined;
		}
        if (session) {
	      persistence.discardFailedWrites(session.id);
	      persistence.discardFailedWrites(undefined);
	      replaceSession(session); historyLoadStatus = 'ready'; historyNotice = undefined;
	      failedPersistenceSessions.delete(session.id); failedPersistenceSessions.delete(undefined);
	    }
        else { historyNotice = '这段对话已不可用，请新建对话。'; }
      } catch {
		if (isCurrentSuiteHistoryIdentity(historyIdentity) && activeSessionId === sessionId) historyNotice = '历史仍然无法读取，请稍后重试。';
	  }
      finally {
	        if (historyMutationOwner === mutationOwner) {
	          historyMutationOwner = undefined;
	          historyMutation = false;
	          if (isCurrentSuiteHistoryIdentity(historyIdentity) && activeSessionId === sessionId) render({ preserveMessageScroll: true });
	        }
      }
    }));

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
			sessionSearch.open();
			if (sessionSearch.query) sessionSearch.refreshForCurrentScope();
			sessionDialogState.closeMenu();
			openRoutingMenu = undefined;
			render();
			focusSessionSearchInput();
			root.querySelector<HTMLInputElement>('[data-chat-session-search]')?.select();
		});

		const searchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
		if (searchInput) {
			bindComposingTextInput(searchInput, {
				signal: persistentLayoutBindings?.signal,
				onCompositionStart: () => {
					isSessionSearchComposing = true;
				},
				onCompositionEnd: () => {
					isSessionSearchComposing = false;
					if (pendingSessionSearchRender) {
						pendingSessionSearchRender = false;
						render();
					}
				},
				onCommit: (input, selection) => {
					pendingSessionSearchRender = false;
					sessionSearch.commitQuery(input.value);
					render();
					const nextSearchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
					if (nextSearchInput) restoreTextInputSelection(nextSearchInput, selection);
				},
			});
		}
		root.querySelectorAll<HTMLElement>('[data-chat-session-search-close]').forEach((control) => {
			control.addEventListener('click', dismissSessionSearch);
		});
		const searchDialog = root.querySelector<HTMLElement>('[data-chat-session-search-dialog]');
		searchDialog?.addEventListener('keydown', (event) => {
			if (event.key !== 'Tab' || !searchInput) return;
			const rows = searchDialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
			const last = rows[rows.length - 1] ?? searchInput;
			if (event.target === (event.shiftKey ? searchInput : last)) {
				event.preventDefault();
				(event.shiftKey ? last : searchInput).focus();
			}
		});

		const startNewSession = (): void => {
			if (historyMutation || isConnectionIntentPending()) return;
      navigationRevision += 1;
      captureCurrentDraftText();
			historyNotice = undefined;
			pendingRegeneration = undefined;

			const { session, created } = resolveNewSession(sessions, createSession, (candidate) =>
        !candidate.companionDay && isUnboundEmptySession(candidate) && !draftState.hasContent(draftKey(candidate.id))
        && !attachmentDraftReadPendingSessions.has(candidate.id)
        && !(candidate.id === activeSessionId && (submissionOperationOwner || submissionCheckOwner)),
      );
			switchActiveSession(session.id);
			messageEditing = undefined;
			if (created) clearSessionDraft(session.id);
			if (compactNavigation) isSidebarCollapsed = true;
			closeSessionSearchDialog({ clearQuery: true });
			sessionDialogState.closeMenu();
			resetRuntimeStatus();
			if (created) {
				persistence.persistSessionCreated(session);
			} else {
				persistence.persistActiveSession(activeSessionId || undefined);
			}
			render();
			root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.focus({ preventScroll: true });
		};

		root.querySelector<HTMLButtonElement>('[data-chat-new-session]')?.addEventListener('click', startNewSession);
		root.querySelector<HTMLButtonElement>('[data-chat-titlebar-new-session]')?.addEventListener('click', startNewSession);

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-rename]').forEach((button) => {
			button.addEventListener('click', () => {
				const sessionId = button.dataset.chatSessionId;
				if (sessionId) {
					sessionManagement.openRenameDialog(sessionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-delete]').forEach((button) => {
			button.addEventListener('click', () => {
				const sessionId = button.dataset.chatSessionId;
				if (sessionId) {
					sessionManagement.openDeleteDialog(sessionId);
				}
			});
		});

		root.querySelectorAll<HTMLButtonElement>('[data-chat-session-row]').forEach((row) => {
			row.addEventListener('contextmenu', (event) => {
				event.preventDefault();
				const sessionId = row.dataset.chatSessionId;
				if (!sessionId) {
					return;
				}

				sessionDialogState.openMenu(sessionId, {
					x: event.clientX,
					y: event.clientY,
				});
				openRoutingMenu = undefined;
				render();
				focusSessionMenuFirstItem();
			});

			row.addEventListener('keydown', (event) => {
				if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) {
					return;
				}
				const sessionId = row.dataset.chatSessionId;
				if (!sessionId) {
					return;
				}

				event.preventDefault();
				const rect = row.getBoundingClientRect();
				sessionDialogState.openMenu(sessionId, {
					x: rect.right - 8,
					y: rect.top + rect.height / 2,
				});
				openRoutingMenu = undefined;
				render();
				focusSessionMenuFirstItem();
			});

			row.addEventListener('click', () => {
				const sessionId = row.dataset.chatSessionId;
				if (dual && sessionId) {
					const messageId = row.dataset.chatSearchMessageId;
					void navigate(messageId ? { locate: { sessionId, messageId } } : { select: sessionId });
					return;
				}
				activateSession(sessionId ?? '', {
					closeSearchDialog: Boolean(row.closest('[data-chat-session-search-dialog]')),
				});
		});
	});

		bindSessionMenuKeyboard();
	}

	/** The menu takes focus on open so arrows and Escape reach it. */
	function focusSessionMenuFirstItem(): void {
		root.querySelector<HTMLButtonElement>('[data-chat-session-menu] [role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
	}

	function focusSessionRow(sessionId: string | undefined): void {
		findSessionRowForFocus(root, sessionId)?.focus({ preventScroll: true });
	}

	function bindSessionMenuKeyboard(): void {
		const menu = root.querySelector<HTMLElement>('[data-chat-session-menu]');
		if (!menu) return;
		const sessionId = menu.dataset.chatSessionId;

		menu.addEventListener('keydown', (event) => {
			if (event.key === 'Escape' || event.key === 'Tab') {
				if (event.key === 'Escape') {
					event.preventDefault();
					event.stopPropagation();
				}
				sessionDialogState.closeMenu();
				render();
				// Tab keeps its default focus movement from the restored row.
				focusSessionRow(sessionId);
				return;
			}

			const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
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
			items[next]?.focus({ preventScroll: true });
		});
	}

	// 具名回调：dispose/pagehide 时由 handlePageHide 解除 document 捕获监听，
	// 否则闭包（root/render/session 搜索状态）会随 document 长期保留。
	function handleDocumentSessionSearchEscape(event: KeyboardEvent): void {
		if (!root.isConnected) {
			return;
		}

		if (event.key !== 'Escape' || (!sessionSearch.isOpen && !sessionSearch.query)) {
			return;
		}

		if (!root.querySelector('[data-chat-session-search-dialog]')) {
			return;
		}

		// The row menu and session dialogs sit above the search dialog in
		// the interaction stack; their own handlers consume Escape first.
		if (root.querySelector('[data-chat-session-menu], [data-chat-rename-dialog], [data-chat-delete-dialog]')) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		dismissSessionSearch();
	}

	function bindDocumentSessionSearchEscape(): void {
		root.ownerDocument.addEventListener('keydown', handleDocumentSessionSearchEscape, { capture: true });
	}

  function toggleRoutingMenu(menu: PetChatRoutingMenuKind): void {
    if (!aiSettingsStore || isSessionThinking() || historyLoadStatus === 'loading') return;
		if (pendingConnectionIntent) {
			if (pendingConnectionIntent.phase === 'selecting') cancelConnectionIntent();
			return;
		}
    if (getModelSwitchOptions(aiSettingsStore).length === 0) return;
    openRoutingMenu = openRoutingMenu === menu ? undefined : menu;
    if (openRoutingMenu) sessionDialogState.closeMenu();
    render();
    if (openRoutingMenu) root.querySelector<HTMLInputElement>('[data-chat-model-search]')?.focus();
  }

  async function refreshCompanionTarget() {
    const scope = captureSuiteHistoryIdentity();
    const previous = companionTarget;
    if (!scope.suiteId || !previous || !hostedChat?.resolveCompanion) return;
    try {
      const current = await hostedChat.resolveCompanion(scope.suiteId);
      if (!isCurrentSuiteHistoryIdentity(scope) || previous !== companionTarget || current.suiteId !== scope.suiteId) return;
      companionTarget = current;
      const active = getActiveSession();
      // An unbound main chat on screen may address a candidate the host has since replaced.
      if (!current.exists && active.companionDay && active.id !== current.conversationId && !hasSessionContent(active)) {
        void openCompanion();
        return;
      }
      if (current.modelVersion !== previous.modelVersion || current.exists !== previous.exists
        || current.conversationId !== previous.conversationId) {
        render({ preserveMessageScroll: true });
        if (active.companionDay) void refreshReadiness();
      }
    } catch { /* Revalidation on submit fails closed. */ }
  }

  async function saveCompanionModel(selection: AiModelSelection) {
    if (historyMutation || !companionTarget || !hostedChat?.setCompanionModel) return;
    const operation = captureChatOperationIdentity();
    const owner = {};
    historyMutation = true;
    historyMutationOwner = owner;
    openRoutingMenu = undefined;
    render({ preserveMessageScroll: true });
    try {
      const target = await hostedChat.setCompanionModel(companionTarget.suiteId, selection, companionTarget.modelVersion);
      if (!isCurrentChatOperation(operation) || target.suiteId !== operation.suiteId) return;
      companionTarget = target;
      const key = draftKey(activeSessionId);
      draftState.setModelSelection(key, draftState.hasContent(key) ? selection : undefined);
      historyNotice = undefined;
    } catch {
      if (!isCurrentChatOperation(operation)) return;
      historyNotice = '陪伴模型未保存，请确认后重新选择。草稿已保留。';
      await refreshCompanionTarget();
    } finally {
      if (finishHistoryMutationOperation(owner) && isCurrentChatOperation(operation)) {
        void refreshReadiness();
        render({ preserveMessageScroll: true });
        root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.focus();
      }
    }
  }

  function selectModel(key: string): void {
    if (!aiSettingsStore || isSessionThinking()) return;
    const option = getModelSwitchOptions(aiSettingsStore).find((candidate) => candidate.key === key);
    if (!option) {
      if (pendingConnectionIntent?.phase === 'selecting') finishConnectionIntent(pendingConnectionIntent.intent, { status: 'unavailable', message: '此连接或模型已不可用，请管理模型后重新点击连接入口。' });
      return;
    }
		if (pendingConnectionIntent) {
			if (pendingConnectionIntent.phase !== 'selecting' || option.configurationId !== pendingConnectionIntent.intent.configurationId) return;
			const { intent } = pendingConnectionIntent;
			const revision = connectionIntentRevision;
			pendingConnectionIntent.phase = 'preparing';
			openRoutingMenu = undefined;
			render({ preserveMessageScroll: true });
			revealConnectionIntentNotice();
			void (async () => {
				try { await aiSettingsStore.refresh?.(); settingsRefreshFailed = false; }
				catch {
					if (revision === connectionIntentRevision && !readinessDisposed) finishConnectionIntent(intent, { status: 'unavailable', message: '暂时无法读取此连接的 AI 配置，请重试或返回原对话。' });
					return;
				}
				if (revision !== connectionIntentRevision || readinessDisposed) return;
				await commitConnectionIntent(intent, option, revision);
			})();
			return;
		}
		if (connectionIntentFailure || connectionIntentNotice) cancelConnectionIntent();
		const session = getActiveSession();
    if (getActiveSession().companionDay) {
      void saveCompanionModel({ configurationId: option.configurationId, modelId: option.modelId });
      return;
    }
    session.modelSelection = { configurationId: option.configurationId, modelId: option.modelId };
    draftState.setModelSelection(draftKey(session.id), undefined);
    openRoutingMenu = undefined;
    persistence.persistSessionModel(session);
    aiSettingsStore.setLastUsedModel(session.modelSelection);
    resetRuntimeStatus();
    void refreshReadiness();
    render();
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.focus();
  }

  function scrollMessagesToLatest(): void {
    const messagesElement = root.querySelector<HTMLElement>('[data-chat-messages]');
    if (!messagesElement) {
      return;
    }

    // A full render replaces the scroller; settle before the next delta/render reads its position.
    messagesElement.style.scrollBehavior = 'auto';
    messagesElement.scrollTop = messagesElement.scrollHeight;
    messagesElement.style.removeProperty('scroll-behavior');
  }

	function getIdleRuntimeStatusForSession(sessionId: string): PetChatRuntimeStatus {
		const settings = resolveCurrentAiSettings(aiSettingsStore, getSessionById(sessionId)?.modelSelection);
		return getIdleRuntimeStatus({
      hasResponder: Boolean(respond || createResponder || hostedChat),
			routeCapability: options.routeCapability ?? getRouteCapabilityFromSettings(settings, fallbackRouteCapability),
      demoMode: isDemoMode,
    });
  }

	function resetRuntimeStatus(sessionId = activeSessionId): PetChatRuntimeStatus {
		const status = getIdleRuntimeStatusForSession(sessionId);
		sessionRuntimeStatuses.set(sessionId, status);
		if (sessionId === activeSessionId) runtimeStatus = status;
		return status;
	}

	function isSessionThinking(sessionId = activeSessionId): boolean {
		if (hostedLatest.has(sessionId)) return isHostedTurnActive(hostedLatest.get(sessionId));
		const messages = getSessionById(sessionId)?.messages;
		return executionOwner.isSessionThinking(sessionId)
			|| Boolean(messages?.[messages.length - 1]?.metadata?.status === 'streaming');
	}

	function setSessionThinking(sessionId: string, isThinking: boolean): void {
		executionOwner.setSessionThinking(sessionId, isThinking);
	}

  function captureResponderContext(session: PetChatSession, query: string): PetChatResponderTurnContext | undefined {
    const settings = getCurrentAiSettings();
    return settings ? options.captureResponderContext?.(session.suiteId ?? companionIdentity.suiteId, settings, query) : undefined;
  }

  function isLegacyConversation(session: PetChatSession): boolean {
    // A summary that is not loaded yet cannot tell the two kinds of history apart.
    return Boolean(!session.companionDay && usesHostedChat && session.isHydrated && hasSessionContent(session)
      && !hostedLatest.has(session.id) && !hostedHistory.get(session.id)?.length);
  }

  function latestHostedTurn(sessionId: string): HostedTurn | undefined {
    const history = hostedHistory.get(sessionId);
    return hostedLatest.get(sessionId) ?? history?.[history.length - 1];
  }

  function hostedForkAttemptIds(sessionId: string): Set<string> {
    const ids = new Set((hostedHistory.get(sessionId) ?? [])
      .filter((turn) => turn.state === 'succeeded' && !turn.projectionPending)
      .map((turn) => turn.target.attemptId));
    const latest = latestHostedTurn(sessionId);
    if (latest) {
      if (latest.state === 'succeeded' && !latest.projectionPending) ids.add(latest.target.attemptId);
      else ids.delete(latest.target.attemptId);
    }
    return ids;
  }

  async function submitHostedChat(
    session: PetChatSession,
    message: PetChatMessage,
    context: PetChatResponderTurnContext | undefined,
    mutation: { retryAttemptId?: string; editsMessageId?: string; firstModelSelection?: AiModelSelection } = {},
    resolvedTarget?: CompanionTarget,
  ): Promise<void> {
    if (!hostedChat || !session.suiteId || context?.suiteId !== session.suiteId || !context.prepareHosted) {
      throw new Error('hosted-chat-context-unavailable');
    }
    const attachments = message.attachments?.map(({ id, kind, mediaType, displayName, sizeBytes, width, height, storageRef }) =>
      ({ id, kind, mediaType, displayName, sizeBytes, width, height, storageRef }));
    const operation = captureChatOperationIdentity(session.id);
    const submittedSettings = settingsKey();
    const selection = getSessionModelSelection(session);
    let mainTarget = resolvedTarget;
    if (session.companionDay) {
      if (!selection || !companionTarget) throw new Error('companion-target-changed');
      if (!mainTarget) {
        mainTarget = await resolveCompanionForSend(hostedChat, companionTarget, selection);
        if (mainTarget.conversationId !== session.id) throw new Error('companion-target-changed');
      }
    }
    const conversationId = mainTarget?.conversationId ?? session.id;
    const submissionId = mutation.retryAttemptId ? createMessageId() : message.id;
    const previousTurn = mutation.retryAttemptId || mutation.editsMessageId
      ? undefined
      : latestHostedTurn(conversationId);
    const continuationContext = createVisibleInterruptedTurnContext(previousTurn);
    const request = await context.prepareHosted({
      conversationId,
      messageId: submissionId,
      messages: [createAiMessage(message, true, context.attachmentProjection)],
    }, message.text, continuationContext);
    if (!mainTarget) {
      await persistence.ensureSessionPersisted(session);
      await persistence.flush(session.id);
    }
    if (!isCurrentChatOperation(operation) || submittedSettings !== settingsKey()
      || (mainTarget && (mainTarget.modelVersion !== companionTarget?.modelVersion || getReadiness().status !== 'ready'))) {
      throw new Error('hosted-chat-submission-superseded');
    }
    const result = await hostedChat.submit({
      ...(mainTarget && selection ? companionSubmission(mainTarget, selection) : { suiteId: session.suiteId, conversationId }),
      submissionId,
      message: mutation.retryAttemptId ? undefined : message.text,
      ...mutation,
      attachmentRecords: mutation.retryAttemptId ? undefined : attachments,
    }, request);
    if (result.status === 'busy') throw new Error('hosted-conversation-busy');
  }

  function stopCurrentReply(): void {
    const sessionId = getActiveSession().companionDay ? activeCompanionTurn()?.target.conversationId ?? activeSessionId : activeSessionId;
    const turn = hostedLatest.get(sessionId);
    if (hostedChat && isHostedTurnActive(turn)) {
      void hostedChat.stop(turn.target).catch(() => {
        if (readinessDisposed || (sessionId !== activeSessionId && !getActiveSession().companionDay)) return;
        historyNotice = '尚未确认停止本轮，请重试。';
        render({ preserveMessageScroll: true });
      });
      return;
    }
    replyController?.cancelReply(sessionId);
    void assistant.stopActiveForConversation(sessionId);
    feedbackPresentationFor(sessionId).interrupt('cancelled');
  }

  function startLocalReply(
    session: PetChatSession,
    userMessageId = getCurrentMessageId(session),
    turnContext?: PetChatResponderTurnContext,
  ): void {
    if (!replyController || readinessDisposed || !getSessionById(session.id) || activeSessionId !== session.id
      || (!turnContext && getReadiness().status !== 'ready')) { render(); return; }
    historyNotice = undefined;
    pendingRegeneration = undefined;
    unreadCompletedSessions.delete(session.id);
    sessionTerminalStatuses.delete(session.id);
    const userId = userMessageId;
    if (userId) {
      workRequests.delete(`${session.id}/${userId}`);
      assistant.beginAttempt(userId);
    }
		setSessionThinking(session.id, true);
    runtimeStatus = getSubmittedThinkingRuntimeStatus();
    sessionRuntimeStatuses.set(session.id, runtimeStatus);
    render();
    const turnId = `turn-${crypto.randomUUID()}`;
    const localThinkingEvent = createLocalThinkingStartedEvent({ ...session, currentMessageId: userId }, turnId);
    traceChatLifecycleEvent(localThinkingEvent);
    routePresenceFeedback(localThinkingEvent);

    if (respond || createResponder) {
      void replyController.queueAiReply(session.id, turnId, userId, turnContext);
    } else {
      replyController.queueSimulatedReply(session.id, turnId, userId);
    }
    // A refused run must never leave behind an orphan thinking/Stop state.
		if (!replyController.hasActiveReply(session.id, turnId) && isSessionThinking(session.id)) {
			setSessionThinking(session.id, false);
      resetRuntimeStatus();
      render();
    }

  }

  async function retryFromMessage(messageId: string, confirmed = false): Promise<void> {
    if (messageEditing || historyMutation || isSessionThinking() || isCheckingSubmission || isConnectionIntentPending() || connectionIntentFailure) return;
    const session = getActiveSession();
    const operationIdentity = captureChatOperationIdentity(session.id);
    const index = session.messages.findIndex((message) => message.id === messageId && message.role === 'pet');
    if (index < 0 || !isSessionUsableForCurrentSuite(session)) return;
    const recovery = getChatRecoveryTarget(session, messageId);
    const hosted = usesHostedChat;
    const hostedAttempt = latestHostedTurn(session.id);
    if (hosted && hostedAttempt?.target.attemptId !== messageId) return;
    if (!hosted && isRecoverableChatMessage(session.messages[index]) && !recovery) return;
    if (!hosted && (recovery ? recovery.followingCount > 0 : index < session.messages.length - 1) && !confirmed) {
      pendingRegeneration = messageId;
      render({ preserveMessageScroll: true });
      root.querySelector<HTMLButtonElement>('[data-chat-regenerate-confirm]')?.focus({ preventScroll: true });
      return;
    }
    const submittedSettings = settingsKey();
    if (!await prepareChatSubmission() || !isCurrentChatOperation(operationIdentity)
      || activeSessionId !== session.id || getActiveSession() !== session || historyMutation || isSessionThinking() || submittedSettings !== settingsKey()) return;
    if ((recovery?.userMessage ?? session.messages[index - 1])?.attachments?.length && !getActiveRouteVisionCapability() && !imageAnalysisRouteReady()) {
      historyNotice = '当前模型还不能看图，原对话已保留；请换成支持视觉的模型或配置图像理解模型后重试。';
      render({ preserveMessageScroll: true });
      return;
    }
    const userMessage = hosted
      ? session.messages.find((message) => message.id === hostedAttempt?.messageId)
      : (recovery?.userMessage ?? session.messages[index - 1]);
    const turnContext = captureResponderContext(session, userMessage?.text ?? '');
    const operationOwner = {};
    historyMutationOwner = operationOwner;
    historyMutation = true;
    historyNotice = undefined;
    render({ preserveMessageScroll: true });
    try {
      if (hosted) {
        if (!userMessage) return;
        await submitHostedChat(session, userMessage, turnContext, { retryAttemptId: messageId });
        if (isCurrentChatOperation(operationIdentity)) pendingRegeneration = undefined;
        return;
      }
      let next = session;
      if (!recovery || recovery.followingMessageId) {
        const replaced = await persistence.replaceTail(session, recovery?.followingMessageId ?? messageId);
        if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
        next = await resolveSessionAttachmentSources(replaced);
        if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
        replaceSession(next);
      } else {
        await persistence.flush(session.id);
        if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
      }
      pendingRegeneration = undefined;
      if (isCurrentChatOperation(operationIdentity) && activeSessionId === session.id) startLocalReply(next, recovery?.userMessage.id, turnContext);
    } catch (error) {
      if (isCurrentChatOperation(operationIdentity) && historyMutationOwner === operationOwner) {
        historyNotice = error instanceof Error && error.message === RECEIPT_PENDING ? RECEIPT_PENDING : '暂时无法更新这段对话，原记录已保留。请重试；若其他窗口修改了对话，请重新加载。';
      }
    } finally {
      if (finishHistoryMutationOperation(operationOwner) && isCurrentChatOperation(operationIdentity)) {
        render({ preserveMessageScroll: Boolean(historyNotice) });
      }
    }
  }

  async function regenerateFromMessage(messageId: string): Promise<void> {
    await retryFromMessage(messageId);
  }

  async function forkFromMessage(messageId: string): Promise<void> {
    if (messageEditing || historyMutation || isSessionThinking() || isCheckingSubmission || isConnectionIntentPending()) return;
    const session = getActiveSession();
    const message = session.messages.find((candidate) => candidate.id === messageId);
    if (!message || !canForkChatReply(message)) return;
    const hosted = usesHostedChat;
    if (hosted && (!hostedForkCreationEnabled || !hostedForkAttemptIds(session.id).has(messageId))) return;
    const operationIdentity = captureChatOperationIdentity(session.id);
    const operationOwner = {};
    historyMutationOwner = operationOwner;
    historyMutation = true;
    historyNotice = undefined;
    render({ preserveMessageScroll: true });
    let switchedToBranch = false;
    try {
      let next: PetChatSession | undefined;
      let acknowledge: (() => void) | undefined;
      if (hosted) {
        if (!hostedChat || !session.suiteId) throw new Error('hosted-chat-context-unavailable');
        await persistence.flush(session.id);
        if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
        const storage = root.ownerDocument.defaultView?.localStorage;
        if (!storage) throw new Error('hosted-fork-storage-unavailable');
        const key = `${HOSTED_FORK_REQUEST_KEY}:${JSON.stringify([session.suiteId, session.id, messageId])}`;
        const requestId = storage.getItem(key) ?? crypto.randomUUID();
        storage.setItem(key, requestId);
        const forked = await hostedChat.fork({ suiteId: session.suiteId, sessionId: session.id, attemptId: messageId, requestId });
        if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
        next = await loadConversationSession(forked.id);
        acknowledge = () => {
          if (storage.getItem(key) === requestId) storage.removeItem(key);
        };
      } else {
        const forked = await persistence.forkSession(session, messageId);
        if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
        next = await resolveSessionAttachmentSources(forked);
      }
      if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
      if (!next) throw new Error('forked-session-unavailable');
      replaceSession(next);
      switchActiveSession(next.id);
      switchedToBranch = true;
      persistence.persistActiveSession(next.id);
      pendingRegeneration = undefined;
      clearSessionDraft(next.id);
      resetRuntimeStatus();
      historyNotice = '已创建独立分支，可以从这里继续。';
      if (acknowledge) void persistence.flush(next.id).then(acknowledge).catch(() => {});
    } catch {
      if (isCurrentChatOperation(operationIdentity) && historyMutationOwner === operationOwner) {
        historyNotice = '创建分支失败，原对话和草稿已保留，请重试。';
      }
    } finally {
      const released = finishHistoryMutationOperation(operationOwner);
      if (!readinessDisposed && (released || switchedToBranch)) {
        render({ preserveMessageScroll: !switchedToBranch });
        if (switchedToBranch) {
          root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.focus();
        }
      }
    }
  }

  function startEditingMessage(messageId: string): void {
    if (isSessionThinking() || messageEditing || isCheckingSubmission || historyMutation || isConnectionIntentPending()) return;
    if (isLegacyConversation(getActiveSession())) return;
    const message = getEditableUserMessage(getActiveSession(), messageId);
    if (!message) return;
    const messages = getActiveSession().messages;
    const index = messages.findIndex((candidate) => candidate.id === messageId);
    messageEditing = { messageId, text: message.text, submitting: false,
      followingCount: messages.length - index - 1,
      hasWork: messages.slice(index).some((candidate) => candidate.role === 'user' && assistant.hasWork(candidate.id)),
    };
    historyNotice = undefined;
    render({ preserveMessageScroll: true });
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]');
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(input.value.length, input.value.length);
    input?.scrollIntoView?.({ block: 'nearest' });
  }

  function cancelMessageEditing(): void {
    if (!messageEditing || messageEditing.submitting) return;
    const messageId = messageEditing.messageId;
    messageEditing = undefined;
    render({ preserveMessageScroll: true });
    Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-edit-message]'))
      .find((button) => button.dataset.chatMessageId === messageId)?.focus({ preventScroll: true });
  }

  async function saveMessageEditing(): Promise<void> {
    const editing = messageEditing;
    if (!editing || editing.submitting || !editing.text.trim() || isSessionThinking() || historyMutation || isConnectionIntentPending() || connectionIntentFailure) return;
    const session = getActiveSession();
    const operationIdentity = captureChatOperationIdentity(session.id);
    const message = isLegacyConversation(session) ? undefined : getEditableUserMessage(session, editing.messageId);
    if (!message) return;
    editing.submitting = true;
    editing.notice = undefined;
    const submittedSettings = settingsKey();
    render();
    const ready = await prepareChatSubmission();
    if (messageEditing !== editing || !isCurrentChatOperation(operationIdentity) || activeSessionId !== session.id || readinessDisposed) return;
    if (!ready || submittedSettings !== settingsKey() || (message.attachments?.length && !getActiveRouteVisionCapability() && !imageAnalysisRouteReady())) {
      editing.submitting = false;
      editing.notice = !ready ? getReadiness().message || '暂时无法发送，请重试' : submittedSettings !== settingsKey()
        ? '模型配置已变化，请重新保存' : IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE;
      render();
      root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')?.focus({ preventScroll: true });
      return;
    }
    const editedMessage: PetChatMessage = {
      id: createMessageId(), role: 'user', text: editing.text.trim(),
      includeInAiHistory: true, createdAt: Date.now(), parentId: message.parentId,
    };
    editedMessage.attachments = message.attachments?.map((attachment) => ({
      ...attachment, id: createAttachmentId(), messageId: editedMessage.id,
      createdAt: new Date(editedMessage.createdAt).toISOString(),
    }));
    const turnContext = captureResponderContext(session, editedMessage.text);
    const operationOwner = {};
    historyMutationOwner = operationOwner;
    historyMutation = true;
    try {
      if (usesHostedChat) {
        await submitHostedChat(session, editedMessage, turnContext, { editsMessageId: message.id });
        if (isCurrentChatOperation(operationIdentity)) messageEditing = undefined;
        return;
      }
      const replaced = await persistence.replaceTail(session, message.id, editedMessage);
      if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
      const next = await resolveSessionAttachmentSources(replaced);
      if (!isCurrentChatOperation(operationIdentity) || historyMutationOwner !== operationOwner) return;
      replaceSession(next);
      messageEditing = undefined;
      maybeApplyFirstUserMessageFallbackTitle(next, next.messages[next.messages.length - 1]!);
      if (isCurrentChatOperation(operationIdentity) && activeSessionId === session.id) startLocalReply(next, undefined, turnContext);
    } catch (error) {
      if (isCurrentChatOperation(operationIdentity) && historyMutationOwner === operationOwner) {
        editing.submitting = false;
        editing.notice = error instanceof Error && error.message === RECEIPT_PENDING ? RECEIPT_PENDING : '保存失败，原对话和编辑内容已保留。请重试；若对话已在其他窗口变更，请重新加载。';
      }
    } finally {
      if (finishHistoryMutationOperation(operationOwner) && isCurrentChatOperation(operationIdentity)) {
        render({ preserveMessageScroll: Boolean(messageEditing) });
        if (messageEditing) root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')?.focus({ preventScroll: true });
      }
    }
  }

  function bindMessageEditor(): void {
    const form = root.querySelector<HTMLFormElement>('[data-chat-message-editor]');
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]');
    if (!form || !input) return;
    const resize = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(240, Math.max(72, input.scrollHeight))}px`;
    };
    resize();
    let composing = false;
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    input.addEventListener('input', () => {
      if (!messageEditing) return;
      messageEditing.text = input.value;
      const save = form.querySelector<HTMLButtonElement>('[data-chat-edit-save]');
      if (save) save.disabled = messageEditing.submitting || !input.value.trim();
      resize();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!composing) void saveMessageEditing();
    });
    form.addEventListener('keydown', (event) => {
      if (composing || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelMessageEditing();
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        void saveMessageEditing();
      }
    });
    form.querySelector('[data-chat-edit-cancel]')?.addEventListener('click', cancelMessageEditing);
    form.querySelector('[data-chat-edit-save]')?.addEventListener('click', () => {
      if (!composing) void saveMessageEditing();
    });
  }

  function bindCodeCopyActions(scope: ParentNode = root): void {
		scope.querySelectorAll<HTMLButtonElement>('[data-chat-copy-code]').forEach((button) => {
			button.addEventListener('click', () => {
				void messageCopyFeedback.copy(button, button.dataset.chatCopyText ?? '');
			});
		});
	}

  function bindMessageActions(scope: ParentNode = root): void {
    if (scope === root) bindMessageEditor();
    scope.querySelectorAll<HTMLButtonElement>('[data-chat-copy-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const session = getActiveSession();
        const message = session.messages.find((candidate) => candidate.id === button.dataset.chatMessageId);
        if (message) {
          void messageCopyFeedback.copy(button, message.text);
        }
      });
    });

    bindCodeCopyActions(scope);

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-edit-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          startEditingMessage(messageId);
        }
      });
    });

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-regenerate-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          regenerateFromMessage(messageId);
        }
      });
    });

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-retry-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          retryFromMessage(messageId);
        }
      });
    });

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-fork-message]').forEach((button) => {
      button.addEventListener('click', () => { if (button.dataset.chatMessageId) void forkFromMessage(button.dataset.chatMessageId); });
    });
		scope.querySelector<HTMLButtonElement>('[data-chat-regenerate-confirm]')?.addEventListener('click', () => {
      if (pendingRegeneration) void retryFromMessage(pendingRegeneration, true);
    });
		scope.querySelector<HTMLButtonElement>('[data-chat-regenerate-cancel]')?.addEventListener('click', () => {
      const id = pendingRegeneration;
      pendingRegeneration = undefined;
      render({ preserveMessageScroll: true });
      Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-regenerate-message], [data-chat-retry-message]'))
        .find((button) => button.dataset.chatMessageId === id)?.focus({ preventScroll: true });
    });
  }

  async function submitMessage(input: HTMLTextAreaElement): Promise<void> {
    const text = input.value.trim();
    if (!canSubmitDraft(input.value)) {
      if (hasBlockingAttachmentCapabilityWarning()) {
			draftState.setNotice(draftKey(activeSessionId), IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE);
        render();
      }
      return;
    }
    const initialIdentity = captureChatOperationIdentity();
    const submittedSessionId = initialIdentity.sessionId;
    const submittedSession = getSessionById(submittedSessionId);
    if (!submittedSession) return;
    const submittedDraft = input.value;
    const submittedAttachments = currentDraft().attachments;
    const submittedNotice = currentDraft().notice;
    const displayedSettings = settingsKey();
    if (options.readCredentialStatus || aiSettingsStore?.refresh) {
      const prepared = await prepareChatSubmission();
      if (!isCurrentChatOperation(initialIdentity)) return;
      if (!prepared || displayedSettings !== settingsKey()) { render(); return; }
    } else if (getReadiness().status !== 'ready') { render(); return; }
	if (!isCurrentChatOperation(initialIdentity)
		|| currentDraft().text !== submittedDraft
		|| currentDraft().attachments !== submittedAttachments) {
		render();
		return;
	}
    // The preflight may render the composer again. Preserve the submitted draft.
    const messageText = text || '请看看这张图片。';

    const submittedSettings = settingsKey();
    const resolvedSettings = getCurrentAiSettings();
    const actualSelection = resolvedSettings ? { configurationId: resolvedSettings.id, modelId: resolvedSettings.modelId } : undefined;
    const session = ensureCurrentSuiteSession(submittedSession);
	if (!getSessionById(session.id) || activeSessionId !== session.id) return;
	const operationIdentity = captureChatOperationIdentity(session.id);
	if (!isCurrentChatOperation(operationIdentity)) return;
	if (session.id !== submittedSessionId) {
		draftState.setText(draftKey(session.id), submittedDraft);
		draftState.setAttachments(draftKey(session.id), submittedAttachments);
		draftState.setNotice(draftKey(session.id), submittedNotice);
		draftState.setModelSelection(draftKey(session.id), actualSelection);
	}
	const operationOwner = {};
	submissionOperationOwner = operationOwner;
	const sessionDraft = draftState.read(draftKey(session.id));
	draftState.setText(draftKey(session.id), input.value);
	const sessionAttachments = sessionDraft.attachments;
    const hosted = usesHostedChat;
    if (hosted || conversationStore) {
      historyMutation = true;
      historyMutationOwner = operationOwner;
      historyNotice = undefined;
      render({ preserveMessageScroll: true });
      try {
        const recoveredSessionIds = await persistence.retryFailedWrites(session.id);
        for (const sessionId of recoveredSessionIds) failedPersistenceSessions.delete(sessionId);
      } catch {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) {
          historyNotice = '消息尚未保存，请重试。草稿已保留。';
          render({ preserveMessageScroll: true });
        }
        return;
      }
      if (!isCurrentChatOperation(operationIdentity)
        || currentDraft().text !== submittedDraft
        || currentDraft().attachments !== sessionAttachments
        || submittedSettings !== settingsKey()) {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) render({ preserveMessageScroll: true });
        return;
      }
    }
    let mainTarget: CompanionTarget | undefined;
    if (session.companionDay) {
      try {
        if (!hostedChat || !companionTarget || !actualSelection) throw new Error('companion-target-changed');
        mainTarget = await resolveCompanionForSend(hostedChat, companionTarget, actualSelection);
        if (mainTarget.activeTarget) throw new Error('hosted-conversation-busy');
      } catch {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) {
          historyNotice = '陪伴记录、模型或忙碌状态已变化，草稿已保留。请确认后再发送。';
          await refreshCompanionTarget();
          if (isCurrentChatOperation(operationIdentity)) render({ preserveMessageScroll: true });
        }
        return;
      }
      if (!isCurrentChatOperation(operationIdentity) || currentDraft().text !== submittedDraft
        || currentDraft().attachments !== sessionAttachments || submittedSettings !== settingsKey()) {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) render({ preserveMessageScroll: true });
        return;
      }
    }
    const message: PetChatMessage = {
      id: createMessageId(),
      role: 'user',
      text: messageText,
      includeInAiHistory: true,
      createdAt: Date.now(),
      parentId: getCurrentMessageId(session),
    };
	if (sessionAttachments.length > 0) {
      try {
        isSavingAttachments = true;
        attachmentSavingOwner = operationOwner;
        render();
        message.attachments = await createMessageAttachmentsFromDrafts({
			drafts: sessionAttachments,
			sessionId: mainTarget?.conversationId ?? session.id,
			messageId: message.id,
			createdAt: message.createdAt,
			attachmentStorage,
		});
		if (!isCurrentChatOperation(operationIdentity)
			|| draftState.read(draftKey(session.id)).attachments !== sessionAttachments) {
			finishSubmissionOperation(operationOwner);
			return;
		}
      } catch {
		if (!isCurrentChatOperation(operationIdentity)) {
			finishSubmissionOperation(operationOwner);
			return;
		}
		finishSubmissionOperation(operationOwner);
		draftState.setNotice(draftKey(session.id), IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE);
        render();
        return;
      }
    }
	if (!isCurrentChatOperation(operationIdentity)
		|| draftState.read(draftKey(session.id)).attachments !== sessionAttachments
		|| getReadiness().status !== 'ready'
		|| submittedSettings !== settingsKey()) {
	      finishSubmissionOperation(operationOwner);
	      return;
    }
    const turnContext = captureResponderContext(session, message.text);
    if (hosted) {
      try {
        if (mainTarget && actualSelection && hostedChat) {
          try {
            await submitHostedChat(session, message, turnContext, {}, mainTarget);
          } catch (error) {
            // Only this explicit rejection proves that the host did not accept the
            // turn. An unbound main chat whose candidate the host has replaced
            // (never one with records) is readdressed once under the same identity.
            if (!String(error).includes('companion-target-changed') || !isCurrentChatOperation(operationIdentity)) throw error;
            const next = await resolveCompanionForSend(hostedChat, mainTarget, actualSelection);
            if (next.exists || next.activeTarget || !isCurrentChatOperation(operationIdentity)) throw error;
            message.attachments = await createMessageAttachmentsFromDrafts({
              drafts: sessionAttachments, sessionId: next.conversationId, messageId: message.id,
              createdAt: message.createdAt, attachmentStorage,
            });
            if (!isCurrentChatOperation(operationIdentity) || currentDraft().text !== submittedDraft
              || currentDraft().attachments !== sessionAttachments || submittedSettings !== settingsKey()) throw error;
            await submitHostedChat(session, message, captureResponderContext(session, message.text), {}, next);
          }
        } else {
          await submitHostedChat(session, message, turnContext, {
            ...(!session.modelSelection && actualSelection ? { firstModelSelection: actualSelection } : {}),
          });
          persistHostedFallbackTitle(session, message);
        }
      } catch (error) {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) {
          if (mainTarget) void refreshCompanionTarget();
          historyNotice = error instanceof Error && error.message === RECEIPT_PENDING ? RECEIPT_PENDING : '消息尚未受理，草稿已保留。请检查当前轮次或重试。';
          render({ preserveMessageScroll: true });
        }
        return;
      }
    }
    if (conversationStore && !hosted) {
      try {
        await persistence.appendUserMessage(session, message);
      } catch {
	        finishSubmissionOperation(operationOwner);
	        if (isCurrentChatOperation(operationIdentity)) {
	          historyNotice = '消息尚未保存，请重试。若其他窗口更新了对话，请重新加载后发送；草稿已保留。';
	          render();
	        }
        return;
      }
    }
    if (!hosted) {
      session.messages.push(message);
      markSessionMessageAppended(session);
      maybeApplyFirstUserMessageFallbackTitle(session, message);
    }
    if (!mainTarget && !session.modelSelection && actualSelection) {
      session.modelSelection = { ...actualSelection };
      if (!hosted) persistence.persistSessionModel(session);
    }
	finishSubmissionOperation(operationOwner);
	if (readinessDisposed) return;
	const currentSessionDraft = draftState.read(draftKey(session.id));
	if (currentSessionDraft.text === submittedDraft
		&& currentSessionDraft.attachments.length === sessionAttachments.length
		&& currentSessionDraft.attachments.every((attachment, index) => attachment === sessionAttachments[index])) {
		clearSessionDraft(session.id);
		if (isCurrentChatOperation(operationIdentity)) {
			const activeComposer = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
			if (activeComposer) activeComposer.value = '';
		}
	}
	if (!isCurrentChatOperation(operationIdentity)) return;
    if (hosted) {
      if (mainTarget) {
        await openCompanion();
        return;
      }
      render();
      scrollMessagesToLatest();
      return;
    }
	root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
	startLocalReply(session, message.id, turnContext);
  }

  function closeAttachmentMenu(restoreFocus = false): boolean {
    const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]');
    if (!menu || menu.hidden) return false;
    menu.hidden = true;
    const trigger = root.querySelector<HTMLButtonElement>('[data-chat-attach]');
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus();
    return true;
  }

  function bindComposer(): void {
    const form = root.querySelector<HTMLFormElement>('[data-chat-composer]');
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');
    const stop = root.querySelector<HTMLButtonElement>('[data-chat-stop]');
    const attach = root.querySelector<HTMLButtonElement>('[data-chat-attach]');
    const attachmentInput = root.querySelector<HTMLInputElement>('[data-chat-attachment-input]');

    if (!form || !input) {
      return;
    }

    const composerInput = input;
    const composerSend = send;
    /**
     * composer 随内容增高；高度上下限由 CSS 的 min/max-height 约束。
     * 这样共享 primitive 可以关掉原生 resize 拖柄，不在右下角画浏览器自带的斜线。
     * 增高会压缩消息区：用户原本贴着底部时，同步把消息区滚到新的底部，别把最新一条顶出视口。
     */
    function syncComposerHeight(followBottom: boolean): void {
      const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
      const stickToBottom = Boolean(
        followBottom
        && messages
        && messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 48,
      );
      composerInput.style.height = "auto";
      const contentHeight = composerInput.scrollHeight;
      if (contentHeight > 0) composerInput.style.height = `${contentHeight}px`;
      if (messages && stickToBottom) messages.scrollTop = messages.scrollHeight;
    }
    syncComposerHeight(false);
    composerInput.readOnly = isConnectionIntentPending();
    if (attach) attach.disabled = isConnectionIntentPending();
    stop?.addEventListener('click', stopCurrentReply);
    root.querySelector<HTMLButtonElement>('[data-chat-configure-ai]')?.addEventListener('click', () => {
      const { reason, configurationId } = getReadiness();
      if (configurationId && (reason === 'missing-key' || reason === 'missing-address')) {
        void openPetConsoleWindow({ section: 'ai', aiSetup: 'edit-service', aiConfigurationId: configurationId });
      } else if (reason === 'disabled') {
        void openPetConsoleWindow({ section: 'ai' });
      } else {
        void openPetConsoleWindow({ section: 'ai', aiSetup: aiSettingsStore ? 'add-model' : 'first-run' });
      }
    });
    root.querySelector<HTMLButtonElement>('[data-chat-replace-model]')?.addEventListener('click', () => {
      const replacement = getReplacementModel(getReadiness());
      if (replacement) selectModel(replacement.key);
    });
    root.querySelector<HTMLButtonElement>('[data-chat-recheck-ai]')?.addEventListener('click', () => {
      if (options.conversationPersistenceFailure) {
        options.conversationPersistenceFailure.retry();
        return;
      }
      if (options.aiPersistenceFailure?.retry) {
        options.aiPersistenceFailure.retry();
        return;
      }
			if (connectionIntentFailure && requestConnectionIntentRetry()) return;
			void refreshReadiness(true);
    });
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.addEventListener('click', (event) => {
      (event.currentTarget as HTMLButtonElement).blur();
      toggleRoutingMenu('model');
    });
    bindChatModelMenu(root, selectModel);

    function syncSendState(): void {
      draftState.setText(draftKey(activeSessionId), composerInput.value);
      if (composerInput.value.trim() || currentDraft().attachments.length) captureDraftModelSelection(activeSessionId);
      if (composerSend) composerSend.disabled = !canSubmitDraft(composerInput.value);
    }

    function openAttachmentMenu(last = false): void {
      if (isSessionThinking() || isConnectionIntentPending()) return;
      if (closeTransientMenus()) render();
      const menu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]');
      if (!menu) return;
      menu.querySelectorAll<HTMLButtonElement>('[data-assistant-choose]').forEach((button) => {
        button.disabled = !assistant.canChooseResource();
      });
      menu.hidden = false;
      root.querySelector('[data-chat-attach]')?.setAttribute('aria-expanded', 'true');
      const items = menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
      items[last ? items.length - 1 : 0]?.focus();
    }
    attach?.addEventListener('click', () => {
      if (!closeAttachmentMenu(true)) openAttachmentMenu();
    });
    attach?.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      openAttachmentMenu(event.key === 'ArrowUp');
    });
    const attachmentMenu = root.querySelector<HTMLElement>('[data-chat-attachment-menu]');
    attachmentMenu?.addEventListener('wheel', (event) => event.stopPropagation());
    attachmentMenu?.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') { closeAttachmentMenu(true); return; }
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
      closeAttachmentMenu(true);
      attachmentInput?.click();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-assistant-choose]').forEach((button) => {
      button.addEventListener('click', () => {
        closeAttachmentMenu(true);
        void assistant.chooseResource(button.dataset.assistantChoose === 'file' ? 'file' : 'directory');
      });
    });
    attachmentInput?.addEventListener('change', () => {
      if (isConnectionIntentPending() || isSavingAttachments) return;
      const files = Array.from(attachmentInput.files ?? []);
      attachmentInput.value = '';
      if (files.length === 0) {
        return;
      }

      draftState.setText(draftKey(activeSessionId), composerInput.value);
      captureDraftModelSelection(activeSessionId);
      draftState.setNotice(draftKey(activeSessionId), undefined);
      const attachmentSessionId = activeSessionId;
      const readRevision = (attachmentDraftReadRevisions.get(attachmentSessionId) ?? 0) + 1;
      attachmentDraftReadRevisions.set(attachmentSessionId, readRevision);
      attachmentDraftReadPendingSessions.add(attachmentSessionId);
      syncActiveAttachmentReadState();
      const existingAttachments = currentDraft().attachments;
      void appendChatImageAttachmentDrafts({
        existingAttachments,
        files,
        createId: createAttachmentId,
      }).then((result) => {
        const targetSessionId = resolveAttachmentDraftReadSession(attachmentSessionId);
        if (readinessDisposed || readRevision !== attachmentDraftReadRevisions.get(targetSessionId)) return;
        if (!sessions.some((session) => session.id === targetSessionId)) return;
        const baseAttachments = draftState.read(draftKey(targetSessionId)).attachments;
        draftState.setAttachments(draftKey(targetSessionId), [...baseAttachments, ...result.attachments]);
        draftState.setNotice(draftKey(targetSessionId), getAttachmentErrorMessage(result.errors));
        render();
      }).finally(() => {
        const targetSessionId = resolveAttachmentDraftReadSession(attachmentSessionId);
        if (readRevision !== attachmentDraftReadRevisions.get(targetSessionId)) return;
        attachmentDraftReadPendingSessions.delete(targetSessionId);
        attachmentDraftReadSessionAliases.delete(attachmentSessionId);
        syncActiveAttachmentReadState();
        if (!readinessDisposed) render();
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-chat-remove-attachment]').forEach((button) => {
      button.addEventListener('click', () => {
        const attachmentId = button.dataset.chatAttachmentId;
        if (!attachmentId || isSessionThinking() || isSavingAttachments) {
          return;
        }

        draftState.setText(draftKey(activeSessionId), composerInput.value);
        draftState.setAttachments(draftKey(activeSessionId), currentDraft().attachments.filter((attachment) => attachment.id !== attachmentId));
        draftState.setNotice(draftKey(activeSessionId), undefined);
        if (!draftState.hasContent(draftKey(activeSessionId))) draftState.setModelSelection(draftKey(activeSessionId), undefined);
        render();
      });
    });
		root.querySelectorAll<HTMLButtonElement>('[data-chat-retry-message], [data-chat-regenerate-message]').forEach((button) => {
			// The rendered state repeats here because readiness and busy state change between renders.
			const session = getActiveSession();
			const hostedAttemptId = usesHostedChat ? latestHostedTurn(session.id)?.target.attemptId : undefined;
			button.disabled = getReadiness().status !== 'ready' || Boolean(isSessionThinking() || messageEditing || historyMutation || isCheckingSubmission || isConnectionIntentPending() || connectionIntentFailure)
				|| isLegacyConversation(session) || (hostedAttemptId !== undefined && button.dataset.chatMessageId !== hostedAttemptId)
				|| (button.hasAttribute('data-chat-retry-message') && !getChatRecoveryTarget(session, button.dataset.chatMessageId ?? ''));
    });
    input.addEventListener('input', () => {
      syncSendState();
      if (!composerInput.value.trim() && !currentDraft().attachments.length && !isReadingAttachmentDrafts
        && draftState.getModelSelection(draftKey(activeSessionId))) {
        draftState.setModelSelection(draftKey(activeSessionId), undefined);
        renderReadinessChange();
      }
      syncComposerHeight(true);
    });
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
    send?.addEventListener('click', () => {
      void submitMessage(composerInput);
    });
    syncSendState();
  }

	bindDocumentSessionSearchEscape();
	companionStageLifecycle.ensureStageRequestListener(options.companionStageSnapshot);
  const handleSettingsChange = () => {
    if (pendingConnectionIntent?.phase === 'selecting' && getConnectionModelOptions(pendingConnectionIntent.intent.configurationId).length === 0) {
      finishConnectionIntent(pendingConnectionIntent.intent, { status: 'unavailable', message: '此连接已删除或没有启用的模型，请管理模型后重新点击连接入口。' });
    }
		void refreshReadiness();
  };
  const unsubscribeSettings = aiSettingsStore?.subscribe?.(handleSettingsChange);
  const handleFocus = () => {
    void refreshReadiness(true);
    if (dual) void refreshCompanionTarget();
  };
  const handleStorage = (event: StorageEvent) => {
    if (event.key === AI_SETTINGS_KEY || event.key === null) void refreshReadiness();
  };
  const chatWindow = root.ownerDocument.defaultView;
  let compactNavigation = false;
  let sidebarCollapsedBeforeCompact = false;
  const handleViewportChange = () => {
    const nextCompact = Boolean(layoutVariant === 'rail-stage' && chatWindow && chatWindow.innerWidth <= 720 && chatWindow.innerHeight <= 560);
    if (nextCompact === compactNavigation) return;
    compactNavigation = nextCompact;
    if (nextCompact) {
      sidebarCollapsedBeforeCompact = isSidebarCollapsed;
      isSidebarCollapsed = true;
    } else {
      isSidebarCollapsed = sidebarCollapsedBeforeCompact;
    }
    syncSidebarCollapsedState();
  };
  const dismissCompactNavigation = (event: Event) => {
    if (event.defaultPrevented || isChatStageAdjusting) return;
    if (!compactNavigation || isSidebarCollapsed) return;
    if (event.type === 'pointerdown' && event.target instanceof Element && event.target.closest('[data-chat-sidebar-toggle]')) return;
    if (event instanceof KeyboardEvent ? event.key !== 'Escape' : !(event.target instanceof Element && event.target.closest('[data-chat-workspace]'))) return;
    isSidebarCollapsed = true;
    syncSidebarCollapsedState();
  };
  chatWindow?.addEventListener('resize', handleViewportChange);
  root.addEventListener('pointerdown', dismissCompactNavigation);
  root.addEventListener('keydown', dismissCompactNavigation);
  chatWindow?.addEventListener('focus', handleFocus);
  chatWindow?.addEventListener('storage', handleStorage);
  const executionViewToken = executionOwner.attachView({
    getRespond: () => respond,
    getCreateResponder: () => createResponder,
    getAiSettings: () => getCurrentAiSettings(),
    resolveAttachmentProjection: (aiSettings) => {
      if (!aiSettingsStore) return 'pixels';
      const model = aiSettings.models?.find((candidate) => candidate.id === aiSettings.modelId);
      if (model?.supportsVision) return 'pixels';
      return aiSettingsStore.getImageUnderstandingModel() ? 'reference' : 'pixels';
    },
    getTitleGenerator: () => titleGenerator,
    getIdleRuntimeStatusForSession,
    getCompanionSuiteId: () => companionIdentity.suiteId,
    render: (renderOpts) => {
      if (!readinessDisposed) render(renderOpts);
    },
    renderStreamingMessage: scheduleStreamingMessageRender,
    cancelScheduledStreamingRender,
    syncContextBudgetFeedback: (sessionId) => {
      if (!readinessDisposed && activeSessionId === sessionId) syncContextBudgetFeedback();
    },
    syncSessionRowStatusesInDom: () => {
      if (!isRendering && !readinessDisposed) syncSessionRowStatusesInDom();
    },
    onRuntimeStatusUpdated: (sessionId, status) => {
      if (sessionId === activeSessionId) runtimeStatus = status;
    },
    onWriteFailure: () => {
      if (!readinessDisposed) render({ preserveMessageScroll: true });
    },
    dispatchStagePresence: dispatchPresenceFeedback,
    dispatchStageAction: dispatchPetActionSuggestion,
    onAssistantStatusChange: (status) => {
      if (readinessDisposed) return;
      const typing = root.querySelector('[data-chat-typing] .pet-chat-message__bubble');
      if (typing) typing.textContent = status === 'running' ? '正在处理你的任务…' : '正在想怎么回答…';
    },
    onAssistantResourceSelected: (path) => {
      if (readinessDisposed) return;
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      const draft = currentDraft();
      const currentText = input?.value ?? draft.text;
      const text = `${currentText}${currentText.trim() ? '\n' : ''}${path}`;
      draftState.setText(draftKey(activeSessionId), text);
      if (input) {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
    },
  });

  function teardownView(): void {
    unsubscribeHosted?.();
    companionStageLifecycle.dispose();
    persistentLayoutBindings?.abort();
    openTextMenu?.close();
    openFileLinkMenu?.close();
    cancelScheduledStreamingRender();
    readinessDisposed = true;
    invalidateChatOperationIdentity();
    connectionIntentRevision += 1;
    readinessRevision += 1;
    unsubscribeSettings?.();
    chatWindow?.removeEventListener('focus', handleFocus);
    chatWindow?.removeEventListener('storage', handleStorage);
    chatWindow?.removeEventListener('resize', handleViewportChange);
    root.removeEventListener('pointerdown', dismissCompactNavigation);
    root.removeEventListener('keydown', dismissCompactNavigation);
    root.ownerDocument.removeEventListener('keydown', handleDocumentSessionSearchEscape, { capture: true });
    messageCopyFeedback.dispose();
  }

  const handlePageHide = () => {
    teardownView();
    executionOwner.dispose();
  };
  if (hostedChat) {
    try {
      const saved: unknown = JSON.parse(chatWindow?.localStorage.getItem(HOSTED_READ_REPLIES_KEY) ?? '[]');
      if (Array.isArray(saved)) for (const key of saved.slice(-HOSTED_READ_REPLIES_LIMIT)) {
        if (typeof key === 'string') hostedReadReplies.add(key);
      }
    } catch { /* A missing read receipt can be rebuilt from the live snapshot. */ }
  }
  root.ownerDocument.defaultView?.addEventListener('pagehide', handlePageHide, { once: true });
  render();
  handleViewportChange();
  void assistant.refresh();
  void refreshReadiness();
	historyHydrationPromise = hydrateFromConversationStore();
	subscribeToHostedChat();
	if (connectionIntentFailure || connectionIntentNotice) void historyHydrationPromise.then(revealConnectionIntentNotice);
	if (options.initialConnectionIntent && !initialConnectionIntentApplied) {
		initialConnectionIntentApplied = true;
		void applyConnectionIntent(options.initialConnectionIntent);
	} else if (options.initialFocusTarget) {
		if (dual) void locateMessage(options.initialFocusTarget);
        else void historyHydrationPromise.then(() => locateMessage(options.initialFocusTarget!));
	}

  return {
    setWindowHidden(hidden) {
      const wasHidden = executionOwner.getIsWindowHidden();
      executionOwner.setWindowHidden(hidden);
      if (!hidden) syncHostedUnread();
      if (!hidden && historyLoadStatus === 'ready') {
        if (wasHidden && !isDemoMode) {
          if (dual) void refreshCompanionTarget();
          if (!dual || hasSessionContent(getActiveSession())) dirtyQuickHistory.add(activeSessionId);
          scheduleQuickHistoryRefresh();
        }
        void mergeMissingSuiteSessionsFromStore(captureSuiteHistoryIdentity());
      }
    },
    setCompanionStagePreferences(preferences) {
      const snapshot = options.companionStageSnapshot;
      if (!snapshot || readinessDisposed) return;
      const suiteChanged = snapshot.preferences.suiteLibrary.activeSuiteId !== preferences.suiteLibrary.activeSuiteId;
      snapshot.preferences = preferences;
      chatStageSavedProfile = resolveCompanionStageProfile(snapshot);
      if (suiteChanged) {
        chatStageEditGeneration += 1;
        isChatStageAdjusting = false;
        isChatStageSaving = false;
        chatStageDrag = undefined;
        chatStageEditingSuiteId = undefined;
      }
      if (!isChatStageAdjusting) {
        chatStageDraftProfile = chatStageSavedProfile;
        companionStageLifecycle.setChatStageProfile(chatStageDraftProfile);
      }
      render();
      void snapshot.refreshInstalledAssetRegistry?.().then((changed) => {
        if (changed && !readinessDisposed) render();
      }).catch(() => {});
    },
    setCompanionIdentity(nextCompanionIdentity) {
      const nextIdentity = resolveCompanionIdentity(nextCompanionIdentity);
      const suiteChanged = nextIdentity.suiteId !== companionIdentity.suiteId;
      if (suiteChanged) {
				messageEditing = undefined;
				pendingRegeneration = undefined;
				if (pendingConnectionIntent) recordConnectionIntentResult({ intentId: pendingConnectionIntent.intent.intentId, status: 'superseded' });
				connectionIntentRevision += 1;
				pendingConnectionIntent = undefined;
				connectionIntentFailure = undefined;
				connectionIntentNotice = undefined;
			if (!isAssistantDesktopAvailable()) {
				replyController?.cancelReply(undefined, 'suite-switch');
				void assistant.stopActive();
			}
			executionOwner.resetForSuiteSwitch();
        hostedLatest.clear();
        hostedHistory.clear();
        hostedConversationTurns.clear();
        hostedHistoryReads.clear();
        dirtyQuickHistory.clear();
        suiteHistoryGeneration += 1;
        invalidateChatOperationIdentity();
        companionIdentity = nextIdentity;
        subscribeToHostedChat();
        if (dual) {
          navigationRevision += 1;
          companionTarget = undefined;
          lastWorkId = undefined;
          sidebarScrollTop = 0;
          readingPositions.clear();
          sessionSearch.close({ clearQuery: true });
          sessionDialogState.closeAll();
          historyLoadStatus = 'loading';
          const blank = createSession();
          sessions.splice(0, sessions.length, blank);
          switchActiveSession(blank.id);
          assistant.setIdentity({ suiteId: companionIdentity.suiteId, name: companionIdentity.name });
          historyHydrationPromise = hydrateFromConversationStore();
          render();
          return;
        }
        sessionSearch.refreshForCurrentScope();
        // The sidebar keeps only the new suite's sessions (legacy unassigned
        // sessions stay visible); other suites' records return with their pet.
        const visibleSessions = sessions.filter((session) => session.suiteId === undefined || session.suiteId === companionIdentity.suiteId);
        sessions.splice(0, sessions.length, ...visibleSessions);
        const activeSession = getSessionById(activeSessionId);
        if (activeSession && !hasSessionContent(activeSession) && !activeSession.suiteId) {
          activeSession.suiteId = companionIdentity.suiteId;
          persistence.persistSessionCreated(activeSession);
        } else {
          const nextSession = createSession();
          sessions.push(nextSession);
          switchActiveSession(nextSession.id);
          persistence.persistSessionCreated(nextSession);
          persistence.persistActiveSession(activeSessionId);
        }
        // The in-memory filter above only hides stale rows; pull the new
        // suite's persisted sessions into the sidebar without a window reopen.
        // A full hydrate is intentionally avoided: hasLocalConversationChanges
        // is sticky after this switch's own queued writes, and replacing the
        // whole list could discard unsaved local state.
        const historyIdentity = captureSuiteHistoryIdentity();
        void persistence.flush().catch(() => undefined).then(() => mergeMissingSuiteSessionsFromStore(historyIdentity));
      } else {
        companionIdentity = nextIdentity;
      }
      assistant.setIdentity({ suiteId: companionIdentity.suiteId, name: companionIdentity.name });
      render();
    },
    cancelReply() {
		stopCurrentReply();
    },
    locateMessage,
    openCompanion,
    applyConnectionIntent,
    isConnectionIntentBusy() {
      return Boolean(getConnectionIntentBusyMessage()) || pendingConnectionIntent?.phase === 'committing';
    },
    getDraftText() {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (input) draftState.setText(draftKey(activeSessionId), input.value);
      return currentDraft().text;
    },
    getDraftState() {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      if (input) draftState.setText(draftKey(activeSessionId), input.value);
      const draft = currentDraft();
      return {
        sessionId: activeSessionId,
        text: draft.text,
        attachments: [...draft.attachments],
        ...(draft.modelSelection ? { modelSelection: { ...draft.modelSelection } } : {}),
        notice: draft.notice,
      };
    },
    dispose(disposeOptions) {
      root.ownerDocument.defaultView?.removeEventListener('pagehide', handlePageHide);
      teardownView();
      if (disposeOptions?.preserveExecution) {
        executionOwner.detachView(executionViewToken);
      } else {
        executionOwner.dispose();
      }
    },
  };
}
