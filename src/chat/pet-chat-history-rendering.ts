import { escapeHtml } from './chat-html';
import { localDateOf } from './pet-chat-companion-timeline';
import { HISTORY_TAB_STATUS_ARIA, type PetChatSessionRowStatus } from './pet-chat-layout';
import type { PetChatContextMenuPosition } from './pet-chat-session-dialog-state';
import { renderMessageSearchPreview } from './pet-chat-session-search';
import { fromPersistedDate, getSessionTitle, type PetChatSession } from './pet-chat-session-state';

const SESSION_ROW_STATUS_LABELS: Record<PetChatSessionRowStatus, string> = {
	handoff: '待接手',
	running: '进行中',
	failed: '失败',
	interrupted: '已中断',
	unread: '已完成',
};

function conversationIcon(main: boolean): string {
	const path = main
		? '<path d="M12 20.5 3.8 12a5.5 5.5 0 0 1 7.8-7.7l.4.4.4-.4a5.5 5.5 0 0 1 7.8 7.7Z"/>'
		: '<path d="M21 11.5a8.5 8.5 0 0 1-8.7 8.5 10 10 0 0 1-4.1-.9L3 21l1.6-5.1A8.5 8.5 0 0 1 3 11.5a9 9 0 0 1 18 0Z"/>';
	return `<svg class="pet-chat-history__icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

export function renderSessionRow(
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

export function renderSessionContextMenu(session: PetChatSession | undefined, position: PetChatContextMenuPosition | undefined): string {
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

export function renderRenameDialog(session: PetChatSession | undefined, activeSessionId: string, renameDraft: string): string {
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

export function renderDeleteDialog(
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

export function syncHistoryRowStatuses(root: HTMLElement, statusForRow: (sessionId: string | undefined) => PetChatSessionRowStatus | undefined): void {
	const doc = root.ownerDocument;
	root.querySelectorAll<HTMLElement>('[data-chat-session-item]').forEach((item) => {
		const row = item.querySelector<HTMLElement>('[data-chat-session-row]');
		if (row?.dataset.chatSearchMessageId) return;
		const status = statusForRow(row?.dataset.chatSessionId);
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
}

export function syncHistoryTabStatus(root: HTMLElement, tabStatus: PetChatSessionRowStatus | undefined): void {
	const doc = root.ownerDocument;
	const historyTab = root.querySelector<HTMLButtonElement>('#pet-chat-rail-tab-history');
	if (historyTab) {
		const label = historyTab.querySelector<HTMLElement>('.pet-chat-rail-tab__label');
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
