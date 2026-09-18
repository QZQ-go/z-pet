import { resolveAiChatReadiness, type AiCredentialStatus, type AiCredentialStatusReader, type AiChatReadiness } from '../ai/ai-chat-readiness';
import { AI_SETTINGS_KEY } from '../ai/ai-settings-store';
import type { AiChatEvent, AiPetActionSuggestedEvent, AiPetEmotionSuggestedEvent } from '../ai/ai-chat-events';
import type { AiSettingsStore } from '../ai/ai-settings-store';
import { createPetChatFeedbackPresentation } from './pet-chat-feedback-presentation';
import { createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import {
  appendChatImageAttachmentDrafts,
  CHAT_IMAGE_ATTACHMENT_ACCEPT,
  CHAT_IMAGE_ATTACHMENT_MAX_COUNT,
  type ChatImageAttachmentDraft,
} from './chat-attachment-draft';
import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import type { ConversationMessageAttachment, ConversationStore } from './conversation-store';
import {
  createAiChatPresenceFeedbackRouterState,
  routeAiChatPresenceFeedbackEvent,
  type AiChatPresenceFeedbackSignal,
} from './pet-chat-presence-feedback-router';
import {
	defaultAiChatTraceStore,
	type AiChatTraceStore,
	type AppendAiChatTraceInput,
} from './pet-chat-observability';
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
import type { ConversationTitleGenerator } from './conversation-title-generator';
import { escapeHtml } from './chat-html';
import { createMessageCopyFeedback } from './pet-chat-message-actions';
import { createTauriAssistantClient, isAssistantDesktopAvailable, type AssistantClient } from '../assistant/assistant-client';
import { openPetAssistantSpaceWindow, type PetAssistantSpaceIdentity } from '../shell/pet-assistant-space-window';
import { createPetChatAssistantController } from './pet-chat-assistant-controller';
import { openPetStoryWindow } from '../shell/pet-story-window';
import {
	renderAttachmentDrafts,
	renderRoutingMenu,
	bindChatModelMenu,
} from './pet-chat-composer-rendering';
import { renderPetChatLayout, type PetChatLayoutVariant } from './pet-chat-layout';
import { resolvePetChatLayoutVariant } from './pet-chat-layout-variant';
import { createPetChatSidebarResizeController } from './pet-chat-sidebar-resize';
import {
	renderCompanionAvatar,
	renderMessage,
	type PetChatBranchState,
	type PetChatMessageEditingState,
	type ResolvedPetChatCompanionIdentity,
} from './pet-chat-message-rendering';
import {
	getChildrenByParentId,
	getCurrentMessageId,
	getSessionTitle,
	getVisibleMessages,
	hydrateConversationSession,
	hydrateConversationSessionSummary,
	markSessionMessageAppended,
	type PetChatHistoryLoadStatus,
	type PetChatMessage,
	type PetChatSession,
} from './pet-chat-session-state';
import { createPetChatPersistenceController } from './pet-chat-persistence-controller';
import { createPetChatSessionSearchController } from './pet-chat-session-search';
import {
	getEditableUserMessage,
	prepareSessionRegenerateFromMessage,
	prepareSessionRetryFromMessage,
	resolveNewSession,
	switchSessionSiblingBranch,
	type PetChatBranchDirection,
} from './pet-chat-session-actions';
import {
	createPetChatSessionDialogStateController,
	type PetChatContextMenuPosition,
} from './pet-chat-session-dialog-state';
import { createPetChatSessionManagementController } from './pet-chat-session-management-controller';
import { createMessageAttachmentsFromDrafts } from './pet-chat-attachment-flow';
import {
	getIdleRuntimeStatus,
	getSubmittedThinkingRuntimeStatus,
	type PetChatRouteCapability,
	type PetChatRuntimeStatus,
} from './pet-chat-runtime-status';
import {
	createPetChatReplyController,
	type PetChatReplyControllerEffect,
	type PetChatResponder,
	type PetChatResponderFactory,
} from './pet-chat-reply-controller';
import {
	applyFirstUserMessageFallbackTitle,
	queueConversationTitleTask,
} from './pet-chat-title-task';
import {
	createChatLifecycleTraceInput,
	createLocalThinkingStartedEvent,
	createPresenceFeedbackFailedTraceInput,
	createPresenceFeedbackIgnoredTraceInput,
	createPresenceFeedbackSignalTraceInput,
} from './pet-chat-lifecycle-events';
import {
	getModelSwitchOptions,
	getChatModelKey,
	getInitialChatModelSelection,
	getRouteCapabilityFromSettings,
	getRouteVisionCapabilityFromSettings,
	resolveCurrentAiSettings,
} from './pet-chat-ai-routing-state';
import {
	persistEmotionSuggestionActionEvent,
	persistPetActionSuggestionActionEvent,
} from './pet-chat-action-event-persistence';

export type { PetChatRouteCapability } from './pet-chat-runtime-status';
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

export interface MountPetChatAppOptions {
  assistantClient?: AssistantClient;
  onOpenAssistantSpace?: (identity: PetAssistantSpaceIdentity) => Promise<void>;
  respond?: PetChatResponder;
  createResponder?: PetChatResponderFactory;
  aiSettingsStore?: AiSettingsStore;
  requireAiConfiguration?: boolean;
  readCredentialStatus?: AiCredentialStatusReader;
  routeCapability?: PetChatRouteCapability;
  modelLabel?: string;
  companionIdentity?: PetChatCompanionIdentity;
  onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
  onPetActionSuggested?: (event: AiPetActionSuggestedEvent) => void | Promise<void>;
  onPresenceFeedback?: (event: AiChatPresenceFeedbackSignal) => void | Promise<void>;
  conversationStore?: ConversationStore;
  titleGenerator?: ConversationTitleGenerator;
  attachmentStorage?: ChatAttachmentStorageDriver;
  layoutVariant?: PetChatLayoutVariant;
  traceStore?: AiChatTraceStore;
  companionStageSnapshot?: PetChatCompanionStageSnapshot;
	companionStageEmit?: PetChatHandoffEmit;
	companionStageRequestListen?: PetChatHandoffListen;
	presenceCommandListen?: PetChatHandoffListen;
	visibilityReasonController?: PetVisibilityReasonController;
}

export interface PetChatAppController {
  setCompanionIdentity(companionIdentity: PetChatCompanionIdentity): void;
  cancelReply(): void;
  dispose(): void;
}

const IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE = '当前模型还不能看图，图片会保留在草稿里；换成支持视觉的模型后再发送。';
const IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE = '图片保存失败，草稿还在；请稍后再试一次。';

function resolveCompanionIdentity(input: PetChatCompanionIdentity | undefined): ResolvedPetChatCompanionIdentity {
  const defaultPersona = createDefaultPetAiPersona();
  if (!input) {
    return {
      name: defaultPersona.identity.name || '当前桌宠',
      avatarSrc: defaultPersona.identity.avatarSrc || '',
    };
  }

  const name = input.name?.trim() || defaultPersona.identity.name || '当前桌宠';
  const avatarSrc = input.avatarSrc?.trim() ?? '';

  return { name, avatarSrc, suiteId: input.suiteId?.trim() || undefined };
}

function isComposingInputText(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

function isComposingInputEvent(event: Event): boolean {
	return 'isComposing' in event && Boolean((event as InputEvent).isComposing);
}

function getAttachmentErrorMessage(errors: readonly { message: string }[]): string | undefined {
  return errors[0]?.message;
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
	shouldShowIdentitySummary,
	companionIdentity,
	companionName,
	connectionSummary,
}: {
  isEnabled: boolean;
	isFolded: boolean;
	shouldShowIdentitySummary: boolean;
	companionIdentity: ResolvedPetChatCompanionIdentity;
	companionName: string;
	connectionSummary: string;
}): string {
  return `
	    <aside class="pet-chat-companion-stage" data-chat-companion-stage data-chat-companion-stage-enabled="${isEnabled ? 'true' : 'false'}" data-chat-companion-stage-folded="${isFolded ? 'true' : 'false'}" data-chat-companion-stage-mode="full" aria-label="聊天桌宠舞台" aria-hidden="${isFolded ? 'true' : 'false'}"${isFolded ? ' inert' : ''}>
      ${shouldShowIdentitySummary ? `
        <div class="pet-chat-companion-stage__top" data-chat-companion-stage-identity data-tauri-drag-region>
          <div class="pet-chat-companion-stage__identity">
            ${renderCompanionAvatar('pet-chat-companion-stage__avatar', companionIdentity)}
            <h2 class="pet-chat-companion-stage__name" data-chat-companion-stage-name>${escapeHtml(companionName)}</h2>
          </div>
          ${renderCompanionStageStatus(connectionSummary)}
        </div>
      ` : ''}
      <div class="pet-chat-companion-stage__runtime" data-chat-companion-stage-runtime></div>
      <div class="pet-chat-companion-stage__floor" aria-hidden="true"></div>
    </aside>
  `.trim();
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

export function mountPetChatApp(root: HTMLElement, options: MountPetChatAppOptions = {}): PetChatAppController {
	let thinkingSessionId: string | undefined;
	const sessionDialogState = createPetChatSessionDialogStateController();
	let activeSessionId = '';
  const sessions: PetChatSession[] = [];
  let draftText = '';
  let attachmentDrafts: ChatImageAttachmentDraft[] = [];
  let attachmentDraftNotice: string | undefined;
  let isSavingAttachments = false;
	let messageEditing: PetChatMessageEditingState | undefined;
  const messageCopyFeedback = createMessageCopyFeedback();
	let isSidebarCollapsed = false;
	let sidebarWidth: number | undefined;
	let isCompanionPresenceFolded = false;
	let openCompanionMenuPosition: PetChatContextMenuPosition | undefined;
  let openRoutingMenu: PetChatRoutingMenuKind | undefined;
  const respond = options.respond;
  const createResponder = options.createResponder;
  const layoutVariant = options.layoutVariant ?? resolvePetChatLayoutVariant();
  const aiSettingsStore = options.aiSettingsStore;
  const requiresConfiguration = options.requireAiConfiguration ?? Boolean(aiSettingsStore);
  let credentialStatus: AiCredentialStatus | 'checking' = options.readCredentialStatus ? 'checking' : 'available';
  let credentialSettingsKey = '';
  let readinessRevision = 0;
  let readinessDisposed = false;
  let isCheckingSubmission = false;
  let settingsRefreshFailed = false;
  let renderedReadinessKey = '';

  function getCurrentAiSettings() {
    return resolveCurrentAiSettings(aiSettingsStore, getSessionById(activeSessionId)?.modelSelection);
  }

  function settingsKey(): string {
    const settings = getCurrentAiSettings();
    if (!settings) return '';
    const { connectionTest: _test, ...routeSettings } = settings;
    return JSON.stringify(routeSettings);
  }

  function initializeSessionModel(session: PetChatSession): void {
    if (session.modelSelection || !aiSettingsStore) return;
    const selection = getInitialChatModelSelection(aiSettingsStore);
    if (!selection) return;
    session.modelSelection = selection;
    persistence.persistSessionModel(session);
  }

  function readinessRenderKey(): string {
    return JSON.stringify([settingsKey(), getReadiness(), aiSettingsStore?.getConfigurations().map((item) => [item.id, item.serviceName, item.models])]);
  }

  function renderReadinessChange(): void {
    if (renderedReadinessKey !== readinessRenderKey()) render();
  }

  function getReadiness(): AiChatReadiness {
    if (!requiresConfiguration) return { status: 'ready', message: '' }; // Explicitly injected/demo surface.
    if (settingsRefreshFailed) return { status: 'blocked', message: '暂时无法读取 AI 配置，请重试', retryable: true };
    const settings = getCurrentAiSettings();
    if (!settings && getSessionById(activeSessionId)?.modelSelection) return { status: 'blocked', message: '此会话的模型已不可用，请重新选择' };
    if (!settings && aiSettingsStore?.getConfigurations().length) return { status: 'blocked', message: '请选择聊天模型' };
    const status = options.readCredentialStatus && settingsKey() !== credentialSettingsKey
      ? 'checking' : credentialStatus;
    return resolveAiChatReadiness(settings, status);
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
    const settings = getCurrentAiSettings();
    assistant.setRoute(settings ? {
      providerId: settings.providerId, modelId: settings.modelId, apiFormat: settings.apiFormat, baseURL: settings.baseURL,
    } : undefined, refreshStore);
    const nextSettingsKey = settingsKey();
    if (credentialSettingsKey !== nextSettingsKey) {
      credentialStatus = options.readCredentialStatus ? 'checking' : 'available';
      openRoutingMenu = undefined;
    }
    credentialSettingsKey = nextSettingsKey;
    renderReadinessChange();
    if (settings && options.readCredentialStatus && resolveAiChatReadiness(settings, 'checking').status === 'checking') {
      let nextStatus: AiCredentialStatus;
      try { nextStatus = await options.readCredentialStatus(settings); }
      catch { nextStatus = 'unavailable'; }
      if (readinessDisposed || revision !== readinessRevision) return;
      credentialStatus = nextStatus;
    }
    if (readinessDisposed || revision !== readinessRevision) return;
    renderReadinessChange();
  }

  async function prepareChatSubmission(): Promise<boolean> {
    if (thinkingSessionId || isCheckingSubmission || readinessDisposed) return false;
    isCheckingSubmission = true;
    try {
      if (requiresConfiguration) await refreshReadiness(true);
      return getReadiness().status === 'ready' && !thinkingSessionId && !readinessDisposed;
    } finally {
      isCheckingSubmission = false;
    }
  }
  const fallbackRouteCapability: PetChatRouteCapability = options.routeCapability ?? ((respond || createResponder) ? 'pet-actions' : 'text-only');
  const conversationStore = options.conversationStore;
  const titleGenerator = options.titleGenerator;
  const attachmentStorage = options.attachmentStorage;
  const traceStore = options.traceStore ?? defaultAiChatTraceStore;
	const visibilityReasonController =
		options.visibilityReasonController ?? tauriPetVisibilityReasonController;
  let companionIdentity = resolveCompanionIdentity(options.companionIdentity);
  let runtimeStatus: PetChatRuntimeStatus = getIdleRuntimeStatus({
    hasResponder: Boolean(respond || createResponder),
    routeCapability: getActiveRouteCapability(),
  });
  let presenceFeedbackState = createAiChatPresenceFeedbackRouterState();
  let historyLoadStatus: PetChatHistoryLoadStatus = conversationStore ? 'loading' : 'idle';
  const persistence = createPetChatPersistenceController({
    conversationStore,
    attachmentStorage,
    getSessionById,
  });
  const actionEventPersistence = {
    conversationStore,
    persistence,
    getSessionById,
  };
  const replyController = createPetChatReplyController({
    respond,
    createResponder,
    getAiSettings: () => getCurrentAiSettings(),
    getSessionById,
    createMessageId,
    getRuntimeStatus: () => runtimeStatus,
    setRuntimeStatus: (status) => {
      runtimeStatus = status;
    },
    setThinkingSessionId: (sessionId) => {
      thinkingSessionId = sessionId;
    },
    hasTitleGenerator: () => Boolean(titleGenerator),
    resetRuntimeStatus: () => getIdleRuntimeStatus({
      hasResponder: Boolean(respond || createResponder),
      routeCapability: getActiveRouteCapability(),
    }),
    traceChatLifecycleEvent,
    routePresenceFeedback,
    appendTrace,
    applyEffects: applyReplyControllerEffects,
    render,
  });
  const assistant = createPetChatAssistantController({
    client: options.assistantClient ?? (isAssistantDesktopAvailable() ? createTauriAssistantClient() : undefined),
    suiteId: companionIdentity.suiteId,
    companionName: companionIdentity.name,
    onOpenSpace: options.onOpenAssistantSpace ?? openPetAssistantSpaceWindow,
    onStopReply: () => { replyController.cancelReply(); feedbackPresentation.interrupt('cancelled'); },
    onResourceSelected: (path) => {
      const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
      draftText = `${input?.value ?? draftText}${(input?.value ?? draftText).trim() ? '\n' : ''}${path}`;
      if (input) {
        input.value = draftText;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
    },
    onStatusChange: (status) => {
      const typing = root.querySelector('[data-chat-typing] .pet-chat-message__bubble');
      if (typing) typing.textContent = status === 'waiting-approval' ? '正在等你授权…' : status === 'running' ? '正在处理你的任务…' : '正在想怎么回答…';
      const round = presenceFeedbackState.activeRound;
      feedbackPresentation.setApprovalWaiting(status === 'waiting-approval' && Boolean(round), round?.activePresence ? {
        type: 'presence-started', slot: round.activePresence, conversationId: round.conversationId, messageId: round.messageId,
      } : undefined);
    },
  });
	const sessionSearch = createPetChatSessionSearchController({
		conversationStore,
		onResultsChanged: render,
	});
	const companionStageLifecycle = createPetChatCompanionStageLifecycleController({
		root,
		traceStore,
		emit: options.companionStageEmit,
		stageRequestListen: options.companionStageRequestListen,
		presenceCommandListen: options.presenceCommandListen,
		getIsPresenceFolded: () => isCompanionPresenceFolded,
		onPresenceFoldedChange(nextFolded) {
			isCompanionPresenceFolded = nextFolded;
			syncCompanionPresenceFoldedState();
		},
	});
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
			activeSessionId = sessionId;
		},
		getIsThinking: () => Boolean(thinkingSessionId),
		getSessionById,
		createSession,
		closeConversationManagement,
		render,
		resetCurrentDraft: () => {
			draftText = '';
			attachmentDrafts = [];
			attachmentDraftNotice = undefined;
		},
		resetRuntimeStatus,
		onDeletedActiveSessionResolved: (nextActiveSessionId) => {
			const activeSession = getSessionById(nextActiveSessionId);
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
		},
		persistence,
	});

  function maybeApplyFirstUserMessageFallbackTitle(session: PetChatSession, message: PetChatMessage): void {
    if (applyFirstUserMessageFallbackTitle(session, message)) {
      persistence.persistSessionFallbackTitle(session, message.createdAt);
    }
  }

  function runConversationTitleTask(sessionId: string, assistantMessageId: string): void {
    queueConversationTitleTask({
      sessionId,
      assistantMessageId,
      titleGenerator,
      getSessionById,
      persistGeneratedTitle: (input) => {
        persistence.persistGeneratedSessionTitle(input);
      },
      persistTitleGenerationFailure: (input) => {
        persistence.persistSessionTitleGenerationFailure(input);
      },
      onTitleChanged: render,
    });
  }

  function appendTrace(input: AppendAiChatTraceInput): void {
    try {
      traceStore.append(input);
    } catch {
      // Observability must never break chat or pet action delivery.
    }
  }

  function traceChatLifecycleEvent(event: AiChatEvent): void {
    appendTrace(createChatLifecycleTraceInput(event));
  }

  const feedbackPresentation = createPetChatFeedbackPresentation({
    dispatchPresence: dispatchPresenceFeedback,
    dispatchAction: dispatchPetActionSuggestion,
    onPresenceError: (signal, error) => appendTrace(createPresenceFeedbackFailedTraceInput(signal, error)),
    onActionError: () => {}, // The action adapter records dispatch failures.
  });

  function routePresenceFeedback(event: AiChatEvent): void {
    if (event.type === 'chat-started' || event.type === 'chat-completed' || event.type === 'chat-cancelled' || event.type === 'chat-failed') {
      feedbackPresentation.setApprovalWaiting(false);
    }
    const result = routeAiChatPresenceFeedbackEvent(event, presenceFeedbackState);
    if (result.state !== presenceFeedbackState) {
      if (event.type === 'chat-started') feedbackPresentation.interrupt('superseded');
      if (event.type === 'chat-failed') feedbackPresentation.interrupt('failed');
      if (event.type === 'chat-cancelled') feedbackPresentation.interrupt('cancelled');
    }
    presenceFeedbackState = result.state;

    if (result.signals.length === 0) {
      appendTrace(createPresenceFeedbackIgnoredTraceInput(event));
    }

    for (const signal of result.signals) {
      appendTrace(createPresenceFeedbackSignalTraceInput(event, signal));

      feedbackPresentation.enqueuePresence(signal);
    }

    for (const actionSuggestion of result.actionSuggestions) {
      feedbackPresentation.enqueueAction(actionSuggestion);
    }
  }

	async function dispatchPresenceFeedback(signal: AiChatPresenceFeedbackSignal): Promise<void> {
		await companionStageLifecycle.waitForMount();
		const result = await companionStageLifecycle.getRuntimeBridge()?.dispatchPresenceFeedback(signal);
		if (result === 'handled') {
			return;
		}

		await options.onPresenceFeedback?.(signal);
	}

	async function dispatchPetActionSuggestion(event: AiPetActionSuggestedEvent): Promise<void> {
		await companionStageLifecycle.waitForMount();
		const result = await companionStageLifecycle.getRuntimeBridge()?.dispatchActionSuggested(event);
		if (result === 'handled') {
			return;
		}

		await options.onPetActionSuggested?.(event);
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
      suiteId: companionIdentity.suiteId,
      titleSource: 'default',
      modelSelection: getInitialChatModelSelection(aiSettingsStore),
      messages: [],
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
   * A historical session remains browseable after a suite switch, but it must
   * never become the context for a new message. Legacy sessions without a
   * suite id are treated the same way once they contain history.
   */
  function ensureCurrentSuiteSession(session: PetChatSession): PetChatSession {
    if (!hasSessionContent(session)) {
      if (session.suiteId !== companionIdentity.suiteId) {
        session.suiteId = companionIdentity.suiteId;
        persistence.persistSessionCreated(session);
      }
      return session;
    }

    if (session.suiteId === companionIdentity.suiteId) {
      return session;
    }

    const nextSession = createSession();
    if (session.modelSelection) nextSession.modelSelection = { ...session.modelSelection };
    sessions.push(nextSession);
    activeSessionId = nextSession.id;
    persistence.persistSessionCreated(nextSession);
    persistence.persistActiveSession(activeSessionId);
    resetRuntimeStatus();
    return nextSession;
  }

  function replaceHydratedSessions(nextSessions: readonly PetChatSession[], nextActiveSessionId: string | undefined): void {
    sessions.splice(0, sessions.length, ...nextSessions);
    persistence.replacePersistedSessionIds(nextSessions.map((session) => session.id));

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

    persistence.markSessionPersisted(session.id);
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
      // Keep an untagged legacy session visible on startup for migration and
      // browsing. The send boundary will fork it before using its history.
      const preferredSession = activeSummarySession && (
        activeSummarySession.suiteId === undefined
        || isSessionUsableForCurrentSuite(activeSummarySession)
      )
        ? activeSummarySession
        : summarySessions.find(isSessionUsableForCurrentSuite);
      const initialSession = preferredSession;
      const activeHydratedSession = initialSession && initialSession.messageCount !== 0
        ? await loadConversationSession(initialSession.id)
        : initialSession;

      if (persistence.hasLocalConversationChanges) {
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
      }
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

    return getRouteCapabilityFromSettings(getCurrentAiSettings(), fallbackRouteCapability);
  }

  function getActiveRouteVisionCapability(): boolean {
    return getRouteVisionCapabilityFromSettings(aiSettingsStore, getCurrentAiSettings());
  }

  function hasBlockingAttachmentCapabilityWarning(): boolean {
    return attachmentDrafts.length > 0 && !getActiveRouteVisionCapability();
  }

  function canSubmitDraft(inputText: string): boolean {
    return (
      getReadiness().status === 'ready'
      && !isCheckingSubmission
      && !thinkingSessionId
      && !messageEditing
      && !isSavingAttachments
      && (inputText.trim().length > 0 || attachmentDrafts.length > 0)
      && !hasBlockingAttachmentCapabilityWarning()
    );
  }

  function getOrderedSessions(): PetChatSession[] {
    return [...sessions].sort((left, right) => right.updatedAt - left.updatedAt);
  }

	function getVisibleOrderedSessions(): PetChatSession[] {
		return getOrderedSessions();
	}

	function focusSessionSearchInput(cursorPosition?: number | null): void {
		const input = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
		input?.focus();
		const nextCursorPosition = cursorPosition ?? input?.value.length ?? 0;
		input?.setSelectionRange(nextCursorPosition, nextCursorPosition);
	}

	function render(renderOptions: { preserveMessageScroll?: boolean } = {}): void {
    const previousMessageScroll = root.querySelector<HTMLElement>('[data-chat-messages]')?.scrollTop ?? 0;
    const preserveMessageScroll = renderOptions.preserveMessageScroll || Boolean(messageEditing);
    const previousEditor = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]');
    const editorWasFocused = previousEditor && root.ownerDocument.activeElement === previousEditor;
    const editorSelection = previousEditor ? [previousEditor.selectionStart, previousEditor.selectionEnd] as const : undefined;
    initializeSessionModel(getActiveSession());
    renderedReadinessKey = readinessRenderKey();
		const previousActiveElement = root.ownerDocument.activeElement;
		const shouldRestoreSessionSearchFocus = Boolean(
			previousActiveElement instanceof HTMLElement
			&& previousActiveElement.closest('[data-chat-session-search-dialog]'),
		);
		const previousSearchCursorPosition =
			previousActiveElement instanceof HTMLInputElement
			&& previousActiveElement.matches('[data-chat-session-search]')
				? previousActiveElement.selectionStart
				: undefined;
		const activeSession = getActiveSession();
		assistant.setConversation(activeSession.id);
		const sessionDialogSnapshot = sessionDialogState.getSnapshot();
    const readiness = getReadiness();
    const routeCapability = getActiveRouteCapability();
		const isThinking = thinkingSessionId === activeSession.id;
    const supportsVision = getActiveRouteVisionCapability();
    const attachmentNotice = attachmentDrafts.length > 0 && !supportsVision
      ? IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE
      : attachmentDraftNotice;
		const renameSession = getSessionById(sessionDialogSnapshot.renameSessionId);
		const deleteSession = getSessionById(sessionDialogSnapshot.deleteSessionId);
		const openMenuSession = getSessionById(sessionDialogSnapshot.openMenuSessionId);
		const orderedSessions = getOrderedSessions();
		const visibleSessions = getVisibleOrderedSessions();
		const searchDialogSessions = sessionSearch.getOrderedSessions({
			orderedSessions,
			activeSessionId,
		});
		const activeMessages = getVisibleMessages(activeSession);
		const branchStateByMessageId = new Map(
			activeMessages.map((message) => [message.id, getBranchState(message, getChildrenByParentId(activeSession.messages))]),
		);
		const isAiConnected = Boolean(respond || createResponder);
		const routeCapabilityLabel = isAiConnected && routeCapability === 'pet-actions' ? '文本与 AI 动作' : '仅文本聊天';
		const connectionSummary = readiness.status !== 'ready' ? readiness.message : isAiConnected ? `AI 已配置 · ${routeCapabilityLabel}` : '本地模拟 · 仅文本聊天';
    const modelOptions = aiSettingsStore ? getModelSwitchOptions(aiSettingsStore) : [];
    const currentModelKey = activeSession.modelSelection ? getChatModelKey(activeSession.modelSelection) : '';
    const selectedModel = modelOptions.find((option) => option.key === currentModelKey);
    const modelLabel = selectedModel ? `${selectedModel.label} · ${selectedModel.connectionName}` : activeSession.modelSelection?.modelId || (requiresConfiguration ? '选择模型' : options.modelLabel?.trim() || (isAiConnected ? '当前模型' : '预览模式'));
    const isRoutingDisabled = Boolean(thinkingSessionId) || historyLoadStatus === 'loading';
    const modelMenuId = 'pet-chat-model-menu';
		const companionName = companionIdentity.name;
		const shouldShowIntro = activeMessages.length === 0;
		const shouldShowSessionSearch = sessionSearch.isOpen || Boolean(sessionSearch.query);
		const historySummary = historyLoadStatus === 'loading'
			? '正在加载历史…'
			: historyLoadStatus === 'failed'
				? '历史加载失败，已开启临时会话'
				: `${visibleSessions.length} / ${orderedSessions.length} 段对话`;
		const searchSummary = sessionSearch.getSummary();
		const companionStageSnapshot = options.companionStageSnapshot;
		const companionStageMountKeyNext = companionStageLifecycle.getMountKey(companionStageSnapshot);
		const preservedCompanionStageHost =
			companionStageLifecycle.getPreservedHost(companionStageSnapshot, companionStageMountKeyNext);

			root.innerHTML = renderPetChatLayout({
				variant: layoutVariant,
				isSidebarCollapsed,
				isCompanionPresenceFolded,
				historyLoadStatus,
				isThinking,
				shouldShowSessionSearch,
				sessionSearchQuery: sessionSearch.query,
				searchSummary,
				visibleSessionsHtml: visibleSessions.map((session) => renderSessionRow(session, activeSessionId, sessionDialogSnapshot.openMenuSessionId)).join(''),
				searchDialogSessionsHtml: searchDialogSessions.map((session) => renderSessionRow(session, activeSessionId, sessionDialogSnapshot.openMenuSessionId, sessionSearch.getPreview(session))).join(''),
				sessionEmptyText: '还没有更多会话。',
				searchDialogEmptyText: sessionSearch.query ? '没有找到匹配的会话。' : '还没有更多会话。',
				historySummary,
				isHeaderIdentityVisible: layoutVariant === 'rail-stage' || !companionStageSnapshot || isCompanionPresenceFolded,
				companionAvatarHtml: renderCompanionAvatar('pet-chat-header__avatar', companionIdentity),
				companionName,
				connectionSummary,
				assistantToolbarHtml: assistant.toolbarHtml(),
        assistantCapabilityHtml: assistant.capabilityHtml(),
				assistantActivityHtml: assistant.activityHtml(),
				assistantPermissionHtml: assistant.permissionHtml(),
				shouldShowIntro,
				messagesHtml: activeMessages.map((message) => renderMessage(message, companionIdentity, branchStateByMessageId.get(message.id), { editing: messageEditing, busy: Boolean(thinkingSessionId || messageEditing || isCheckingSubmission) })).join(''),
				typingMessageHtml: isThinking
					? `<article class="pet-chat-message pet-chat-message--pet" data-chat-typing>${renderCompanionAvatar('pet-chat-message__avatar pet-chat-message__avatar--pet', companionIdentity)}<div class="pet-chat-message__bubble pet-chat-message__bubble--typing">${assistant.getStatus() === 'waiting-approval' ? '正在等你授权…' : assistant.getStatus() === 'running' ? '正在处理你的任务…' : '正在想怎么回答…'}</div></article>`
					: '',
				readinessMessage: readiness.status === 'ready' ? undefined : readiness.message,
				isReadinessChecking: readiness.status === 'checking',
				isReadinessRetryable: readiness.retryable,
				attachmentDraftsHtml: renderAttachmentDrafts(attachmentDrafts),
				attachmentNotice,
				draftText,
				attachmentAccept: CHAT_IMAGE_ATTACHMENT_ACCEPT,
				attachmentCount: attachmentDrafts.length,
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
					shouldShowIdentitySummary: layoutVariant !== 'rail-stage',
					companionIdentity,
					companionName,
					connectionSummary,
				}),
				sessionContextMenuHtml: renderSessionContextMenu(openMenuSession, sessionDialogSnapshot.openMenuPosition),
				companionContextMenuHtml: renderCompanionContextMenu(openCompanionMenuPosition, isCompanionPresenceFolded),
				renameDialogHtml: renderRenameDialog(renameSession, activeSessionId, sessionDialogSnapshot.renameDraft),
				deleteDialogHtml: renderDeleteDialog(deleteSession, activeSessionId),
			});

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
			} else if (preservedIdentity && !nextIdentity) {
				preservedIdentity.remove();
			}
			nextCompanionStageHost?.replaceWith(preservedCompanionStageHost);
		}

		bindHistory();
		sessionManagement.bindDialogs();
		bindMessageActions();
		bindComposer();
    if (!readinessDisposed && settingsKey() !== credentialSettingsKey) {
      queueMicrotask(() => { if (!readinessDisposed && settingsKey() !== credentialSettingsKey) void refreshReadiness(); });
    }
    assistant.bind(root);
		sidebarResize.sync();
		sidebarResize.bind();
		bindCompanionPresenceInteractions();
		bindTransientMenuDismiss();
		companionStageLifecycle.ensurePresenceCommandListener(companionStageSnapshot);
		void companionStageLifecycle.sync(companionStageSnapshot, companionStageMountKeyNext);
		if (shouldShowSessionSearch && shouldRestoreSessionSearchFocus) {
			focusSessionSearchInput(previousSearchCursorPosition);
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
		sidebarResize.sync();
	}

	function syncCompanionPresenceFoldedState(): void {
		const shell = root.querySelector<HTMLElement>('[data-chat-companion-presence-folded]');
		const stage = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		const railStagePanel = root.querySelector<HTMLElement>('[data-chat-rail-stage-panel]');
		const historySection = root.querySelector<HTMLElement>('[data-chat-history-section]');
		const header = root.querySelector<HTMLElement>('[data-chat-header]');
		const toggles = root.querySelectorAll<HTMLButtonElement>('[data-chat-companion-presence-toggle]');
		const isRailStageLayout = layoutVariant === 'rail-stage';
		const isHeaderIdentityVisible = isRailStageLayout || !options.companionStageSnapshot || isCompanionPresenceFolded;
		const toggleAriaLabel = isCompanionPresenceFolded ? '展开桌宠舞台' : '折叠桌宠舞台';
		const activeRailStageView = isCompanionPresenceFolded ? 'history' : 'stage';

		shell?.setAttribute('data-chat-companion-presence-folded', isCompanionPresenceFolded ? 'true' : 'false');
		if (isRailStageLayout) {
			shell?.setAttribute('data-chat-rail-stage-view', activeRailStageView);
		}
		header?.setAttribute('data-chat-header-identity-visible', isHeaderIdentityVisible ? 'true' : 'false');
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
	}

	function closeConversationManagement(): void {
		sessionDialogState.closeAll();
		openCompanionMenuPosition = undefined;
    openRoutingMenu = undefined;
		messageEditing = undefined;
	}

	function closeSessionSearchDialog(options: {
		clearQuery?: boolean;
	} = {}): void {
		sessionSearch.close(options);
	}

	function closeTransientMenus(): boolean {
		const closedAttachmentMenu = closeAttachmentMenu();
		if (!sessionDialogState.hasOpenMenu && !openRoutingMenu && !openCompanionMenuPosition) {
			return closedAttachmentMenu;
		}

		sessionDialogState.closeMenu();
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
			sessionDialogState.closeMenu();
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
			if (!sessionDialogState.hasOpenMenu && !openRoutingMenu && !openCompanionMenuPosition) {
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

			if (closeAttachmentMenu(true)) {
				event.preventDefault();
				return;
			}
			const wasModelMenuOpen = Boolean(openRoutingMenu);
			if (closeTransientMenus()) {
				event.preventDefault();
				render();
        if (wasModelMenuOpen) root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.focus();
			}
		});
	}

	function activateSession(sessionId: string, options: {
		closeSearchDialog?: boolean;
	} = {}): void {
		if (!sessionId || sessionId === activeSessionId) {
			if (options.closeSearchDialog) {
				closeSessionSearchDialog({ clearQuery: true });
				render();
			}
			return;
		}

		activeSessionId = sessionId;
    messageEditing = undefined;
		draftText = '';
		attachmentDrafts = [];
		attachmentDraftNotice = undefined;
		sessionDialogState.closeMenu();
		if (options.closeSearchDialog) {
			closeSessionSearchDialog({ clearQuery: true });
		}
		resetRuntimeStatus();
		persistence.persistActiveSession(activeSessionId || undefined);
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
			sessionSearch.open();
			sessionDialogState.closeMenu();
			openRoutingMenu = undefined;
			render();
			focusSessionSearchInput();
		});

		const searchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
		let isSessionSearchComposing = false;
		const commitSessionSearchInput = (input: HTMLInputElement): void => {
			sessionSearch.commitQuery(input.value);
			render();
			focusSessionSearchInput();
		};
		searchInput?.addEventListener('compositionstart', () => {
			isSessionSearchComposing = true;
		});
		searchInput?.addEventListener('compositionend', () => {
			isSessionSearchComposing = false;
			commitSessionSearchInput(searchInput);
		});
		searchInput?.addEventListener('input', (event) => {
			if (isSessionSearchComposing || isComposingInputEvent(event)) {
				return;
			}

			commitSessionSearchInput(searchInput);
		});
		root.querySelector<HTMLElement>('[data-chat-session-search-close]')?.addEventListener('click', () => {
			closeSessionSearchDialog({ clearQuery: true });
			render();
		});
		root.querySelector<HTMLElement>('[data-chat-session-search-dialog]')?.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeSessionSearchDialog({ clearQuery: true });
				render();
			}
		}, { capture: true });

		const startNewSession = (): void => {
      if (thinkingSessionId) {
        return;
      }

      const { session, created } = resolveNewSession(sessions, createSession);
      activeSessionId = session.id;
      messageEditing = undefined;
			draftText = '';
      attachmentDrafts = [];
      attachmentDraftNotice = undefined;
			closeSessionSearchDialog({ clearQuery: true });
			sessionDialogState.closeMenu();
      resetRuntimeStatus();
			if (created) {
				persistence.persistSessionCreated(session);
			} else {
				persistence.persistActiveSession(activeSessionId || undefined);
			}
			render();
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
				if (!sessionId || thinkingSessionId) {
					return;
				}

				sessionDialogState.openMenu(sessionId, {
					x: event.clientX,
					y: event.clientY,
				});
				openRoutingMenu = undefined;
				render();
			});

			row.addEventListener('click', () => {
				const sessionId = row.dataset.chatSessionId;
				activateSession(sessionId ?? '', {
					closeSearchDialog: Boolean(row.closest('[data-chat-session-search-dialog]')),
				});
		});
	});
	}

	function bindDocumentSessionSearchEscape(): void {
		root.ownerDocument.addEventListener('keydown', (event) => {
			if (!root.isConnected) {
				return;
			}

			if (event.key !== 'Escape' || (!sessionSearch.isOpen && !sessionSearch.query)) {
				return;
			}

			if (!root.querySelector('[data-chat-session-search-dialog]')) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			closeSessionSearchDialog({ clearQuery: true });
			render();
		}, { capture: true });
	}

  function toggleRoutingMenu(menu: PetChatRoutingMenuKind): void {
    if (!aiSettingsStore || thinkingSessionId || historyLoadStatus === 'loading') return;
    if (getModelSwitchOptions(aiSettingsStore).length === 0) return;
    openRoutingMenu = openRoutingMenu === menu ? undefined : menu;
    if (openRoutingMenu) sessionDialogState.closeMenu();
    render();
    if (openRoutingMenu) root.querySelector<HTMLInputElement>('[data-chat-model-search]')?.focus();
  }

  function selectModel(key: string): void {
    if (!aiSettingsStore || thinkingSessionId) return;
    const option = getModelSwitchOptions(aiSettingsStore).find((candidate) => candidate.key === key);
    if (!option) return;
    const session = getActiveSession();
    session.modelSelection = { configurationId: option.configurationId, modelId: option.modelId };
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

    messagesElement.scrollTop = messagesElement.scrollHeight;
  }

  function switchSiblingBranch(messageId: string, direction: PetChatBranchDirection): void {
    if (thinkingSessionId || messageEditing) {
      return;
    }

    const session = getActiveSession();
    if (!switchSessionSiblingBranch(session, messageId, direction)) {
      return;
    }

    persistence.persistCurrentMessage(session);
    render();
  }

  function resetRuntimeStatus(): void {
    runtimeStatus = getIdleRuntimeStatus({
      hasResponder: Boolean(respond || createResponder),
      routeCapability: getActiveRouteCapability(),
    });
  }

  function startReplyForSession(session: PetChatSession): void {
    if (getReadiness().status !== 'ready') { render(); return; }
    thinkingSessionId = session.id;
    runtimeStatus = getSubmittedThinkingRuntimeStatus();
    render();
    const localThinkingEvent = createLocalThinkingStartedEvent(session);
    traceChatLifecycleEvent(localThinkingEvent);
    routePresenceFeedback(localThinkingEvent);

    if (respond || createResponder) {
      void replyController.queueAiReply(session.id);
      return;
    }

    replyController.queueSimulatedReply(session.id);
  }

  async function retryFromMessage(messageId: string): Promise<void> {
    if (messageEditing) return;
    if (!await prepareChatSubmission()) {
      return;
    }

    const session = getActiveSession();
    if (!prepareSessionRetryFromMessage(session, messageId)) {
      return;
    }

    persistence.persistCurrentMessage(session);
    startReplyForSession(session);
  }

  async function regenerateFromMessage(messageId: string): Promise<void> {
    if (messageEditing) return;
    if (!await prepareChatSubmission()) {
      return;
    }

    const session = ensureCurrentSuiteSession(getActiveSession());
    if (!prepareSessionRegenerateFromMessage(session, messageId)) {
      return;
    }

    persistence.persistCurrentMessage(session);
    startReplyForSession(session);
  }

  function startEditingMessage(messageId: string): void {
    if (thinkingSessionId || messageEditing || isCheckingSubmission) return;
    const message = getEditableUserMessage(getActiveSession(), messageId);
    if (!message) return;
    messageEditing = { messageId, text: message.text, submitting: false };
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
    if (!editing || editing.submitting || !editing.text.trim() || thinkingSessionId) return;
    const session = getActiveSession();
    const message = getEditableUserMessage(session, editing.messageId);
    if (!message) return;
    editing.submitting = true;
    editing.notice = undefined;
    const submittedSettings = settingsKey();
    render();
    const ready = await prepareChatSubmission();
    if (messageEditing !== editing || activeSessionId !== session.id || readinessDisposed) return;
    if (!ready || submittedSettings !== settingsKey() || (message.attachments?.length && !getActiveRouteVisionCapability())) {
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
    // Attachment records belong to the new branch; their stored image can be shared.
    editedMessage.attachments = message.attachments?.map((attachment) => ({
      ...attachment, id: createAttachmentId(), messageId: editedMessage.id,
      createdAt: new Date(editedMessage.createdAt).toISOString(),
    }));
    session.messages.push(editedMessage);
    markSessionMessageAppended(session);
    persistence.persistMessageAppended(session, editedMessage);
    maybeApplyFirstUserMessageFallbackTitle(session, editedMessage);
    messageEditing = undefined;
    startReplyForSession(session);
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

  function bindMessageActions(): void {
    bindMessageEditor();
    root.querySelectorAll<HTMLButtonElement>('[data-chat-copy-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const session = getActiveSession();
        const message = session.messages.find((candidate) => candidate.id === button.dataset.chatMessageId);
        if (message) {
          void messageCopyFeedback.copy(button, message.text);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-chat-copy-code]').forEach((button) => {
      button.addEventListener('click', () => {
        void messageCopyFeedback.copy(button, button.dataset.chatCopyText ?? '');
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

  function applyReplyControllerEffects(
    session: PetChatSession,
    effects: readonly PetChatReplyControllerEffect[],
  ): void {
    for (const effect of effects) {
      if (effect.type === 'append-message') {
        persistence.persistMessageAppended(session, effect.message);
        continue;
      }

      if (effect.type === 'update-message-content') {
        persistence.persistMessageContent(session, effect.message);
        continue;
      }

      if (effect.type === 'persist-emotion-suggestion') {
        persistEmotionSuggestionActionEvent(actionEventPersistence, {
          session,
          event: effect.event,
          assistantMessage: effect.assistantMessage,
        });
        continue;
      }

      if (effect.type === 'notify-emotion-suggestion') {
        options.onPetEmotionSuggested?.(effect.event);
        continue;
      }

      if (effect.type === 'persist-action-suggestion') {
        persistPetActionSuggestionActionEvent(actionEventPersistence, {
          session,
          event: effect.event,
          assistantMessage: effect.assistantMessage,
        });
        continue;
      }

      runConversationTitleTask(effect.sessionId, effect.assistantMessageId);
    }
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
    const submittedSessionId = activeSessionId;
    const submittedDraft = input.value;
    const submittedAttachments = attachmentDrafts;
    if (options.readCredentialStatus || aiSettingsStore?.refresh) {
      if (!await prepareChatSubmission()) { render(); return; }
    } else if (getReadiness().status !== 'ready') { render(); return; }
    if (activeSessionId !== submittedSessionId || draftText !== submittedDraft || attachmentDrafts !== submittedAttachments) { render(); return; }
    // The preflight may render the composer again. Preserve the submitted draft.
    const messageText = text || '请看看这张图片。';
    draftText = input.value;

    const submittedSettings = settingsKey();
    const session = ensureCurrentSuiteSession(getActiveSession());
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
        message.attachments = await createMessageAttachmentsFromDrafts({
					drafts: attachmentDrafts,
					sessionId: session.id,
					messageId: message.id,
					createdAt: message.createdAt,
					attachmentStorage,
				});
      } catch {
        isSavingAttachments = false;
        attachmentDraftNotice = IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE;
        render();
        return;
      }
    }
    if (getReadiness().status !== 'ready' || submittedSettings !== settingsKey()) {
      isSavingAttachments = false; render(); return;
    }
    session.messages.push(message);
    markSessionMessageAppended(session);
    persistence.persistMessageAppended(session, message);
    maybeApplyFirstUserMessageFallbackTitle(session, message);
    draftText = '';
    attachmentDrafts = [];
    attachmentDraftNotice = undefined;
    isSavingAttachments = false;
    input.value = '';
    root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
    startReplyForSession(session);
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
    stop?.addEventListener('click', () => {
      replyController.cancelReply();
      void assistant.stopActive();
    });
    root.querySelector<HTMLButtonElement>('[data-chat-configure-ai]')?.addEventListener('click', () => {
      void openPetConsoleWindow({ section: 'ai' });
    });
    root.querySelector<HTMLButtonElement>('[data-chat-recheck-ai]')?.addEventListener('click', () => {
      void refreshReadiness(true);
    });
    root.querySelector<HTMLButtonElement>('[data-chat-model-switch]')?.addEventListener('click', (event) => {
      (event.currentTarget as HTMLButtonElement).blur();
      toggleRoutingMenu('model');
    });
    bindChatModelMenu(root, selectModel);

    function syncSendState(): void {
      draftText = composerInput.value;
      if (composerSend) composerSend.disabled = !canSubmitDraft(composerInput.value);
    }

    function openAttachmentMenu(last = false): void {
      if (thinkingSessionId) return;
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
    root.querySelectorAll<HTMLButtonElement>('[data-chat-retry-message], [data-chat-regenerate-message]').forEach((button) => {
      button.disabled = getReadiness().status !== 'ready' || Boolean(thinkingSessionId);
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
    send?.addEventListener('click', () => {
      void submitMessage(composerInput);
    });
    syncSendState();
  }

	bindDocumentSessionSearchEscape();
	companionStageLifecycle.ensureStageRequestListener(options.companionStageSnapshot);
  const handleSettingsChange = () => { void refreshReadiness(); };
  const unsubscribeSettings = aiSettingsStore?.subscribe?.(handleSettingsChange);
  const handleFocus = () => { void refreshReadiness(true); };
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
    if (!compactNavigation || isSidebarCollapsed) return;
    if (event instanceof KeyboardEvent ? event.key !== 'Escape' : !(event.target instanceof Element && event.target.closest('[data-chat-workspace]'))) return;
    isSidebarCollapsed = true;
    syncSidebarCollapsedState();
  };
  chatWindow?.addEventListener('resize', handleViewportChange);
  root.addEventListener('pointerdown', dismissCompactNavigation);
  root.addEventListener('keydown', dismissCompactNavigation);
  chatWindow?.addEventListener('focus', handleFocus);
  chatWindow?.addEventListener('storage', handleStorage);
  const handlePageHide = () => {
    readinessDisposed = true;
    readinessRevision += 1;
    unsubscribeSettings?.();
    chatWindow?.removeEventListener('focus', handleFocus);
    chatWindow?.removeEventListener('storage', handleStorage);
    chatWindow?.removeEventListener('resize', handleViewportChange);
    root.removeEventListener('pointerdown', dismissCompactNavigation);
    root.removeEventListener('keydown', dismissCompactNavigation);
    messageCopyFeedback.dispose();
    replyController.dispose();
    assistant.dispose();
    feedbackPresentation.dispose();
  };
  root.ownerDocument.defaultView?.addEventListener('pagehide', handlePageHide, { once: true });
  render();
  handleViewportChange();
  void assistant.refresh();
  void refreshReadiness();
  void hydrateFromConversationStore();

  return {
    setCompanionIdentity(nextCompanionIdentity) {
      const nextIdentity = resolveCompanionIdentity(nextCompanionIdentity);
      const suiteChanged = nextIdentity.suiteId !== companionIdentity.suiteId;
      if (suiteChanged) {
        replyController.cancelReply();
        feedbackPresentation.interrupt('superseded');
        companionIdentity = nextIdentity;
        const activeSession = getSessionById(activeSessionId);
        if (activeSession && !hasSessionContent(activeSession) && !activeSession.suiteId) {
          activeSession.suiteId = companionIdentity.suiteId;
          persistence.persistSessionCreated(activeSession);
        } else {
          const nextSession = createSession();
          sessions.push(nextSession);
          activeSessionId = nextSession.id;
          persistence.persistSessionCreated(nextSession);
          persistence.persistActiveSession(activeSessionId);
        }
      } else {
        companionIdentity = nextIdentity;
      }
      assistant.setIdentity({ suiteId: companionIdentity.suiteId, name: companionIdentity.name });
      render();
    },
    cancelReply() {
      replyController.cancelReply();
      void assistant.stopActive();
      feedbackPresentation.interrupt('cancelled');
    },
    dispose() {
      handlePageHide();
      root.ownerDocument.defaultView?.removeEventListener('pagehide', handlePageHide);
    },
  };
}
