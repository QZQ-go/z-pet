import { escapeHtml } from "./chat-html";

export type PetChatLayoutVariant = "classic" | "rail-stage";

export type PetChatLayoutHistoryLoadStatus = "idle" | "loading" | "ready" | "failed";

export type PetChatSessionRowStatus = "handoff" | "running" | "failed" | "interrupted" | "unread";

/** What the collapsed sidebar's toggle shows while the list is out of view (ZP-2026-0225). */
export type PetChatSidebarToggleStatus = "handoff" | "running" | "unread";

export const PET_CHAT_SIDEBAR_TOGGLE_STATUS_ARIA: Record<PetChatSidebarToggleStatus, string> = {
  handoff: "展开对话栏（有对话待接手）",
  running: "展开对话栏（有进行中对话）",
  unread: "展开对话栏（有未读回复）",
};

export interface PetChatLayoutModel {
  variant?: PetChatLayoutVariant;
  isSidebarCollapsed: boolean;
  isCompanionPresenceFolded: boolean;
  historyLoadStatus: PetChatLayoutHistoryLoadStatus;
  historyTabStatus?: PetChatSessionRowStatus;
  isThinking: boolean;
  canStopCurrentReply?: boolean;
  shouldShowSessionSearch: boolean;
  /** The active independent conversation's title; the main chat shows the companion alone. */
  sessionTitle?: string;
  isMainChat?: boolean;
  sidebarToggleStatus?: PetChatSidebarToggleStatus;
  sessionSearchQuery: string;
  searchSummary: string | undefined;
  visibleSessionsHtml: string;
  searchDialogSessionsHtml: string;
  sessionEmptyText: string;
  searchDialogEmptyText: string;
  historySummary: string;
  companionName: string;
  assistantToolbarHtml?: string;
  assistantCapabilityHtml?: string;
  assistantActivityHtml?: string;
  shouldShowIntro: boolean;
  messagesHtml: string;
  typingMessageHtml: string;
  attachmentDraftsHtml: string;
  /** 当前草稿的附件问题文案；readiness 阻断期间由 layout 让位给阻断原因，数据本身不清空。 */
  attachmentNotice: string | undefined;
  draftText: string;
  /** 就绪原因文案；checking 与 blocked 都保留，供 textarea placeholder 与空态使用。 */
  readinessMessage?: string;
  /** 只有 readiness 阻断时才显示原因与恢复操作；检查中保持静默。 */
  isReadinessBlocked?: boolean;
  isReadinessRetryable?: boolean;
  configureAiLabel?: string;
  replacementModelLabel?: string;
  isConversationPersistenceUnavailable?: boolean;
  attachmentAccept: string;
  attachmentCount: number;
  attachmentMaxCount: number;
  canChooseResource?: boolean;
  modelMenuId: string;
  modelLabel: string;
  isModelSwitchDisabled: boolean;
  isModelMenuOpen: boolean;
  routingMenuHtml: string;
  companionStageShellHtml: string;
  sessionContextMenuHtml: string;
  companionContextMenuHtml: string;
  renameDialogHtml: string;
  deleteDialogHtml: string;
}

export function renderPetChatLayout(model: PetChatLayoutModel): string {
  switch (model.variant ?? "classic") {
    case "rail-stage":
      return renderRailStagePetChatLayout(model);
    case "classic":
      return renderClassicPetChatLayout(model);
  }
}

function renderHistoryControls(model: PetChatLayoutModel): string {
  return `
    <div class="pet-chat-sidebar__actions" data-chat-sidebar-actions aria-label="对话功能">
      <button class="pet-ui-sidebar-action pet-chat-sidebar__action pet-chat-sidebar__action--primary" data-chat-new-session type="button" aria-label="新建对话">
        <span class="pet-chat-sidebar__action-icon" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="M10 3.5v13M3.5 10h13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        </span>
        <span class="pet-chat-sidebar__action-label">新建对话</span>
      </button>
      <button class="pet-ui-sidebar-action pet-chat-sidebar__action" data-chat-search-toggle type="button" aria-expanded="${model.shouldShowSessionSearch ? "true" : "false"}" aria-label="搜索对话">
        <span class="pet-chat-sidebar__action-icon" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="18" height="18" focusable="false">
            <circle cx="9" cy="9" r="5.2" fill="none" stroke="currentColor" stroke-width="1.8"/>
            <path d="m12.8 12.8 3.2 3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="pet-chat-sidebar__action-label">搜索对话</span>
      </button>
    </div>
  `.trim();
}

export const HISTORY_TAB_STATUS_ARIA: Record<PetChatSessionRowStatus, string> = {
  handoff: "聊天记录（有对话待接手）",
  running: "聊天记录（有进行中对话）",
  failed: "聊天记录（有失败对话）",
  interrupted: "聊天记录（有已中断对话）",
  unread: "聊天记录（有未读回复）",
};

function renderRailTabs(isHistoryVisible: boolean, historyTabStatus?: PetChatSessionRowStatus): string {
  const showDot = !isHistoryVisible && Boolean(historyTabStatus);
  const historyAriaLabel = showDot && historyTabStatus ? ` aria-label="${HISTORY_TAB_STATUS_ARIA[historyTabStatus]}"` : "";
  const dotHtml = showDot && historyTabStatus
    ? `<span class="pet-chat-rail-tab__dot" data-chat-history-tab-status="${historyTabStatus}" aria-hidden="true"></span>`
    : "";
  return `
    <div class="pet-chat-rail-tabs" data-chat-rail-tabs role="tablist" aria-label="侧栏内容">
      <button class="pet-chat-rail-tab" id="pet-chat-rail-tab-stage" data-chat-rail-tab data-chat-companion-presence-toggle data-chat-companion-presence-target="stage" type="button" role="tab" aria-selected="${!isHistoryVisible}" aria-controls="pet-chat-rail-stage-panel" tabindex="${isHistoryVisible ? -1 : 0}"><span class="pet-chat-rail-tab__label">桌宠舞台</span></button>
      <button class="pet-chat-rail-tab" id="pet-chat-rail-tab-history" data-chat-rail-tab data-chat-companion-presence-toggle data-chat-companion-presence-target="history" type="button" role="tab" aria-selected="${isHistoryVisible}" aria-controls="pet-chat-history-section" tabindex="${isHistoryVisible ? 0 : -1}"${historyAriaLabel}><span class="pet-chat-rail-tab__label">聊天记录${dotHtml}</span></button>
    </div>
  `.trim();
}

function renderSessionSearchDialog(model: PetChatLayoutModel): string {
  if (!model.shouldShowSessionSearch) {
    return "";
  }

  return `
    <div class="pet-chat-session-search" data-chat-session-search-dialog>
      <div class="pet-chat-session-search__scrim" data-chat-session-search-close></div>
      <section class="pet-chat-session-search__panel" role="dialog" aria-modal="true" aria-labelledby="pet-chat-session-search-title">
        <label class="pet-chat-session-search__field" data-chat-session-search-panel>
          <span id="pet-chat-session-search-title">搜索对话</span>
          <input class="pet-chat-session-search__input pet-ui-search-input" data-chat-session-search type="text" value="${escapeHtml(model.sessionSearchQuery)}" placeholder="搜索对话或消息" autocomplete="off" />
        </label>
        <button class="pet-ui-icon-button pet-ui-icon-button--quiet pet-chat-session-search__close" data-chat-session-search-close type="button" aria-label="关闭搜索" title="关闭搜索">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="m5 5 10 10M15 5 5 15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        </button>
        <div class="pet-chat-session-search__meta">
          <p class="pet-chat-session-search__label">${model.sessionSearchQuery ? "搜索结果" : "近期对话"}</p>
          ${model.searchSummary ? `<p class="pet-chat-session-search__summary" data-chat-session-search-summary>${escapeHtml(model.searchSummary)}</p>` : ""}
        </div>
        <nav class="pet-chat-session-search__list" data-chat-session-search-list aria-label="搜索结果">
          ${model.searchDialogSessionsHtml || `<p class="pet-ui-compact-empty pet-chat-session-search__empty" data-chat-session-empty>${escapeHtml(model.searchDialogEmptyText)}</p>`}
        </nav>
      </section>
    </div>
  `.trim();
}

function renderHistorySection(model: PetChatLayoutModel, options: {
  isHidden?: boolean;
  isTabbed?: boolean;
} = {}): string {
  return `
    <section class="pet-chat-history__section" id="pet-chat-history-section" data-chat-history-section ${options.isTabbed ? 'role="tabpanel" aria-labelledby="pet-chat-rail-tab-history"' : 'aria-label="历史对话"'} aria-hidden="${options.isHidden ? "true" : "false"}"${options.isHidden ? " inert" : ""}>
      ${options.isTabbed ? "" : `
        <div class="pet-chat-history__header">
          <h2 class="pet-chat-history__title">聊天记录</h2>
        </div>
      `.trim()}
      <nav class="pet-chat-history__list" data-chat-session-list aria-label="最近会话">
        ${model.visibleSessionsHtml || `<p class="pet-ui-compact-empty pet-chat-history__empty" data-chat-session-empty>${escapeHtml(model.sessionEmptyText)}</p>`}
      </nav>
      ${model.historySummary ? `<p class="pet-chat-history__summary" data-chat-history-summary>${escapeHtml(model.historySummary)}</p>` : ""}
    </section>
  `.trim();
}

function renderChatWorkspace(model: PetChatLayoutModel): string {
  const toggleLabel = model.isSidebarCollapsed
    ? model.sidebarToggleStatus ? PET_CHAT_SIDEBAR_TOGGLE_STATUS_ARIA[model.sidebarToggleStatus] : "展开对话栏"
    : "折叠对话栏";
  const includesCompanionPresenceControl = (model.variant ?? "classic") === "classic";

  return `
    <section class="pet-chat-workspace" data-chat-workspace aria-label="与${escapeHtml(model.companionName)}聊天">
      <div class="pet-chat-workspace__heading">
      <header class="pet-chat-header" data-chat-header data-tauri-drag-region="false">
        <div class="pet-chat-window-controls pet-chat-titlebar-toolbar" data-chat-titlebar-toolbar data-chat-window-controls data-tauri-drag-region="false" aria-label="窗口工具">
          <button class="pet-ui-icon-button pet-ui-icon-button--quiet pet-chat-titlebar-toolbar__button pet-chat-titlebar-toolbar__toggle" data-chat-sidebar-toggle data-tauri-drag-region="false" type="button" aria-label="${toggleLabel}" title="${toggleLabel}" aria-expanded="${!model.isSidebarCollapsed}"${model.isSidebarCollapsed && model.sidebarToggleStatus ? ` data-chat-sidebar-toggle-status="${model.sidebarToggleStatus}"` : ""}>
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
              <rect x="3.5" y="4" width="13" height="12" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/>
              <path d="M8 4.6v10.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
            <span class="pet-chat-window-controls__label" aria-hidden="true">侧栏</span>
          </button>
          <button class="pet-ui-icon-button pet-ui-icon-button--quiet pet-chat-titlebar-toolbar__button" data-chat-titlebar-new-session title="新建对话" data-tauri-drag-region="false" type="button" aria-label="新建对话">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
              <path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
            <span class="pet-chat-window-controls__label" aria-hidden="true">新对话</span>
          </button>
        </div>
        ${includesCompanionPresenceControl ? `
        <div class="pet-chat-window-controls pet-chat-titlebar-toolbar pet-chat-titlebar-toolbar--presence" data-chat-presence-toolbar data-chat-window-controls data-tauri-drag-region="false" aria-label="桌宠舞台工具">
          <button class="pet-ui-icon-button pet-ui-icon-button--quiet pet-chat-titlebar-toolbar__button pet-chat-titlebar-toolbar__presence-toggle" data-chat-companion-presence-toggle data-tauri-drag-region="false" type="button" aria-label="${model.isCompanionPresenceFolded ? "展开桌宠舞台" : "折叠桌宠舞台"}">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
              <rect x="3.5" y="4" width="13" height="12" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/>
              <path d="M12 4.6v10.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
            <span class="pet-chat-window-controls__label" aria-hidden="true">舞台</span>
          </button>
        </div>` : ""}
        <h1 class="pet-chat-title" data-chat-companion-name title="${escapeHtml(model.companionName)}">${escapeHtml(model.companionName)}</h1>
        ${model.sessionTitle ? `<span class="pet-chat-work-title" data-chat-work-title title="${escapeHtml(model.sessionTitle)}">${escapeHtml(model.sessionTitle)}</span>` : ""}
      </header>
      ${model.assistantToolbarHtml ?? ''}
      </div>
      <section class="pet-chat-messages" data-chat-messages role="log" aria-label="聊天消息" aria-live="polite">
        ${model.shouldShowIntro && !model.readinessMessage ? '<div class="pet-chat-empty" data-chat-empty-note>今天想聊什么？</div>' : ""}
        ${model.messagesHtml}
        ${model.assistantActivityHtml ?? ''}
        ${model.typingMessageHtml}
      </section>
      <form class="pet-chat-composer" data-chat-composer data-chat-composer-busy="${model.isThinking ? "true" : "false"}">
        ${model.isMainChat ? '<button class="pet-ui-button pet-ui-button--ghost pet-chat-return-latest" type="button" data-chat-latest hidden>回到最新 ↓</button>' : ''}
        <div class="pet-ui-composer-surface pet-ui-composer-surface--subtle pet-chat-composer__surface" data-chat-composer-surface>
          ${model.isReadinessBlocked && model.readinessMessage ? `<div class="pet-chat-composer__readiness" data-chat-readiness role="status">
            <span>${escapeHtml(model.readinessMessage)}</span>
            ${model.replacementModelLabel ? `<button class="pet-ui-button" data-chat-replace-model type="button">${escapeHtml(model.replacementModelLabel)}</button>` : ''}
            ${model.configureAiLabel ? `<button class="pet-ui-button" data-chat-configure-ai type="button">${escapeHtml(model.configureAiLabel)}</button>` : ''}
            ${model.isReadinessRetryable ? '<button class="pet-ui-button pet-ui-button--ghost" data-chat-recheck-ai type="button">重试</button>' : ''}
          </div>` : ''}
          <label class="pet-chat-composer__label" for="pet-chat-input">输入消息</label>
          ${model.attachmentDraftsHtml}
          ${model.attachmentNotice && !model.isReadinessBlocked ? `<p class="pet-chat-composer__notice" data-chat-attachment-notice>${escapeHtml(model.attachmentNotice)}</p>` : ""}
          <textarea id="pet-chat-input" class="pet-ui-borderless-textarea pet-chat-input" data-chat-input rows="2" placeholder="${model.isConversationPersistenceUnavailable ? '输入草稿' : model.readinessMessage ? escapeHtml(model.readinessMessage) : '向当前桌宠说点什么'}">${escapeHtml(model.draftText)}</textarea>
          <input class="pet-chat-composer__file-input" data-chat-attachment-input type="file" accept="${escapeHtml(model.attachmentAccept)}" multiple tabindex="-1" aria-hidden="true" />
          <div class="pet-chat-composer__toolbar" data-chat-composer-toolbar>
            <div class="pet-chat-composer__tools">
              <div class="pet-chat-composer__attachment-picker">
              <button class="pet-ui-icon-button pet-chat-composer__icon-button" data-chat-attach type="button" aria-label="添加附件或资料" title="添加附件或资料" aria-haspopup="menu" aria-expanded="false" aria-controls="pet-chat-attachment-menu"${model.isThinking ? ' disabled' : ''}>
                <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                  <path d="M10 4.5v11M4.5 10h11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                </svg>
              </button>
              <div id="pet-chat-attachment-menu" class="pet-ui-menu pet-chat-composer__attachment-menu" data-chat-attachment-menu role="menu" aria-label="添加附件或资料" hidden>
                <button class="pet-ui-menu__item" data-chat-add-image role="menuitem" type="button">添加图片</button>
                ${model.assistantCapabilityHtml ?? ''}
                <button class="pet-ui-menu__item" data-assistant-choose="file" role="menuitem" type="button"${model.canChooseResource ? '' : ' disabled title="文件助理仅在桌面版可用"'}>选择文本文件</button>
                <button class="pet-ui-menu__item" data-assistant-choose="directory" role="menuitem" type="button"${model.canChooseResource ? '' : ' disabled title="文件助理仅在桌面版可用"'}>选择目录</button>
              </div>
              </div>
              ${model.attachmentCount > 0 ? `<span class="pet-chat-composer__attachment-count" data-chat-attachment-count>${model.attachmentCount} / ${model.attachmentMaxCount}</span>` : ""}
            </div>
            <div class="pet-chat-composer__routing" aria-label="当前聊天链路">
              <div class="pet-chat-composer__route-select">
                <button class="pet-ui-route-chip pet-ui-route-chip--quiet pet-chat-composer__route-chip" data-chat-model-switch data-chat-model-label type="button" aria-label="切换 AI 模型" title="${escapeHtml(model.modelLabel)}" aria-haspopup="dialog" aria-expanded="${model.isModelMenuOpen ? "true" : "false"}" aria-controls="${escapeHtml(model.modelMenuId)}"${model.isModelSwitchDisabled ? " disabled" : ""}>${escapeHtml(model.modelLabel)}</button>
                ${model.routingMenuHtml}
              </div>
              ${model.isThinking && model.canStopCurrentReply !== false
                ? `<button class="pet-ui-icon-button pet-ui-icon-button--solid pet-chat-send pet-chat-stop" data-chat-stop type="button" aria-label="停止回复" title="停止回复">
                <span class="pet-chat-stop__icon" aria-hidden="true"></span>
                <span class="pet-chat-send__label">停止</span>
              </button><button class="pet-chat-send__legacy-state" data-chat-send type="button" disabled aria-hidden="true" tabindex="-1">思考中</button>`
                : `<button class="pet-ui-icon-button pet-ui-icon-button--solid pet-chat-send" data-chat-send type="submit" disabled aria-label="发送消息">
                <svg class="pet-chat-send__icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                  <path d="M10 15.5V4.8M5.8 9l4.2-4.2L14.2 9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                <span class="pet-chat-send__label">发送</span>
              </button>`}
            </div>
          </div>
        </div>
      </form>
    </section>
  `.trim();
}

function renderSidebarResizeHandle(): string {
  return `
    <div class="pet-chat-sidebar-resizer" data-chat-sidebar-resizer role="separator" aria-orientation="vertical" aria-label="调整聊天记录栏宽度" tabindex="0" data-tauri-drag-region="false">
      <span class="pet-chat-sidebar-resizer__line" aria-hidden="true"></span>
    </div>
  `.trim();
}

function renderClassicPetChatLayout(model: PetChatLayoutModel): string {
  const variant = model.variant ?? "classic";

  return `
    <main class="pet-chat-shell" data-chat-layout-variant="${escapeHtml(variant)}" data-chat-sidebar-collapsed="${model.isSidebarCollapsed ? "true" : "false"}" data-chat-companion-presence-folded="${model.isCompanionPresenceFolded ? "true" : "false"}" data-chat-history-load-status="${model.historyLoadStatus}">
      <div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
      <aside class="pet-chat-history" data-chat-history-panel data-chat-sidebar aria-label="聊天记录" aria-hidden="${model.isSidebarCollapsed ? "true" : "false"}"${model.isSidebarCollapsed ? " inert" : ""}>
        ${renderHistoryControls(model)}
        ${renderHistorySection(model)}
      </aside>
      ${renderSidebarResizeHandle()}
      ${renderChatWorkspace(model)}
      ${model.companionStageShellHtml}
      ${model.sessionContextMenuHtml}
      ${model.companionContextMenuHtml}
    </main>
    ${renderSessionSearchDialog(model)}
    ${model.renameDialogHtml}
    ${model.deleteDialogHtml}
  `.trim();
}

function renderRailStagePetChatLayout(model: PetChatLayoutModel): string {
  const variant = model.variant ?? "rail-stage";
  const isHistoryVisible = model.isCompanionPresenceFolded;

  return `
    <main class="pet-chat-shell" data-chat-layout-variant="${escapeHtml(variant)}" data-chat-sidebar-collapsed="${model.isSidebarCollapsed ? "true" : "false"}" data-chat-companion-presence-folded="${model.isCompanionPresenceFolded ? "true" : "false"}" data-chat-rail-stage-view="${isHistoryVisible ? "history" : "stage"}" data-chat-history-load-status="${model.historyLoadStatus}">
      <div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
      <aside class="pet-chat-history" data-chat-history-panel data-chat-sidebar aria-label="聊天记录与桌宠舞台" aria-hidden="${model.isSidebarCollapsed ? "true" : "false"}"${model.isSidebarCollapsed ? " inert" : ""}>
        ${renderHistoryControls(model)}
        ${renderRailTabs(isHistoryVisible, model.historyTabStatus)}
        <div class="pet-chat-history__stage-panel" id="pet-chat-rail-stage-panel" data-chat-rail-stage-panel role="tabpanel" aria-labelledby="pet-chat-rail-tab-stage" aria-hidden="${isHistoryVisible ? "true" : "false"}"${isHistoryVisible ? " inert" : ""}>
          ${model.companionStageShellHtml}
        </div>
        ${renderHistorySection(model, { isHidden: !isHistoryVisible, isTabbed: true })}
      </aside>
      ${renderSidebarResizeHandle()}
      ${renderChatWorkspace(model)}
      ${model.sessionContextMenuHtml}
      ${model.companionContextMenuHtml}
    </main>
    ${renderSessionSearchDialog(model)}
    ${model.renameDialogHtml}
    ${model.deleteDialogHtml}
  `.trim();
}
