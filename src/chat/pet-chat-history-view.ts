import { bindComposingTextInput, restoreTextInputSelection } from '../text-input';
import type { PetChatSessionDialogStateController } from './pet-chat-session-dialog-state';
import { findSessionRowForFocus, type PetChatSessionManagementController } from './pet-chat-session-management-controller';
import type { PetChatSessionSearchController } from './pet-chat-session-search';

export function focusHistorySearchInput(root: HTMLElement, cursorPosition?: number | null): void {
	const input = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
	input?.focus();
	const nextCursorPosition = cursorPosition ?? input?.value.length ?? 0;
	input?.setSelectionRange(nextCursorPosition, nextCursorPosition);
}

/** The menu takes focus on open so arrows and Escape reach it. */
function focusSessionMenuFirstItem(root: HTMLElement): void {
	root.querySelector<HTMLButtonElement>('[data-chat-session-menu] [role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
}

export function focusHistorySessionRow(root: HTMLElement, sessionId: string | undefined): void {
	findSessionRowForFocus(root, sessionId)?.focus({ preventScroll: true });
}

function bindSessionMenuKeyboard(root: HTMLElement, closeMenu: () => void, render: () => void): void {
	const menu = root.querySelector<HTMLElement>('[data-chat-session-menu]');
	if (!menu) return;
	const sessionId = menu.dataset.chatSessionId;

	menu.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' || event.key === 'Tab') {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
			}
			closeMenu();
			render();
			// Tab keeps its default focus movement from the restored row.
			focusHistorySessionRow(root, sessionId);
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

export function bindPetChatHistoryView({
	root, signal, sessionSearch, sessionDialogState, sessionManagement, startNewSession, render, toggleSidebar,
	closeRoutingMenu, startSearchComposition, endSearchComposition, commitSearchQuery, dismissSessionSearch, selectHistoryRow,
}: {
	root: HTMLElement;
	signal?: AbortSignal;
	sessionSearch: PetChatSessionSearchController;
	sessionDialogState: PetChatSessionDialogStateController;
	sessionManagement: Pick<PetChatSessionManagementController, 'openRenameDialog' | 'openDeleteDialog'>;
	startNewSession: () => void;
	render: () => void;
	toggleSidebar: () => void;
	closeRoutingMenu: () => void;
	startSearchComposition: () => void;
	endSearchComposition: () => void;
	commitSearchQuery: (query: string) => void;
	dismissSessionSearch: () => void;
	selectHistoryRow: (input: { sessionId?: string; messageId?: string; closeSearchDialog: boolean }) => void;
}): void {
	root.querySelectorAll<HTMLButtonElement>('[data-chat-sidebar-toggle]').forEach((sidebarToggle) => {
		sidebarToggle.addEventListener('click', (event) => {
			toggleSidebar();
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
		closeRoutingMenu();
		render();
		focusHistorySearchInput(root);
		root.querySelector<HTMLInputElement>('[data-chat-session-search]')?.select();
	});

	const searchInput = root.querySelector<HTMLInputElement>('[data-chat-session-search]');
	if (searchInput) {
		bindComposingTextInput(searchInput, {
			signal,
			onCompositionStart: startSearchComposition,
			onCompositionEnd: endSearchComposition,
			onCommit: (input, selection) => {
				commitSearchQuery(input.value);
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
			closeRoutingMenu();
			render();
			focusSessionMenuFirstItem(root);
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
			closeRoutingMenu();
			render();
			focusSessionMenuFirstItem(root);
		});

		row.addEventListener('click', () => {
			selectHistoryRow({
				sessionId: row.dataset.chatSessionId,
				messageId: row.dataset.chatSearchMessageId,
				closeSearchDialog: Boolean(row.closest('[data-chat-session-search-dialog]')),
			});
		});
	});

	bindSessionMenuKeyboard(root, sessionDialogState.closeMenu, render);
}
