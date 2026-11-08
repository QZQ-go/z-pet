import {
	deleteSessionAndResolveActive,
	renameSession,
} from './pet-chat-session-actions';
import type { PetChatSessionDialogStateController } from './pet-chat-session-dialog-state';
import {
	getSessionTitle,
	type PetChatSession,
} from './pet-chat-session-state';

export interface PetChatSessionManagementPersistence {
	persistActiveSession(sessionId: string | undefined): void;
	persistSessionCreated(session: PetChatSession): void;
	persistSessionDeleted(deletedSessionId: string, nextActiveSessionId: string | undefined): void;
	persistSessionRenamed(session: PetChatSession): void;
}

export interface PetChatSessionManagementController {
	bindDialogs(): void;
	openDeleteDialog(sessionId: string): void;
	openRenameDialog(sessionId: string): void;
}

/**
 * Session ids can come from persisted / imported data and contain
 * selector-breaking characters, so rows are matched via dataset reads. When
 * the search dialog is open its row wins; rows behind an inert panel are
 * skipped because real browsers refuse to focus them.
 */
export function findSessionRowForFocus(root: HTMLElement, sessionId: string | undefined): HTMLButtonElement | undefined {
	if (!sessionId) return undefined;
	const rows = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-session-row]'))
		.filter((row) => row.dataset.chatSessionId === sessionId && !row.closest('[inert]'));
	const searchDialog = root.querySelector('[data-chat-session-search-dialog]');
	return (searchDialog && rows.find((row) => searchDialog.contains(row))) ?? rows[0];
}

export interface CreatePetChatSessionManagementControllerOptions {
	root: HTMLElement;
	sessionDialogState: PetChatSessionDialogStateController;
	sessions: PetChatSession[];
	getActiveSessionId: () => string;
	setActiveSessionId: (sessionId: string) => void;
	getIsThinking: () => boolean;
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
	createSession: () => PetChatSession;
	closeConversationManagement: () => void;
	render: () => void;
	clearSessionDraft: (sessionId: string) => void;
	resetRuntimeStatus: () => void;
	onDeletedActiveSessionResolved: (activeSessionId: string) => void;
	persistence: PetChatSessionManagementPersistence;
}

export function createPetChatSessionManagementController({
	root,
	sessionDialogState,
	sessions,
	getActiveSessionId,
	setActiveSessionId,
	getIsThinking,
	getSessionById,
	createSession,
	closeConversationManagement,
	render,
	clearSessionDraft,
	resetRuntimeStatus,
	onDeletedActiveSessionResolved,
	persistence,
}: CreatePetChatSessionManagementControllerOptions): PetChatSessionManagementController {
	function openRenameDialog(sessionId: string): void {
		const session = getSessionById(sessionId);
		if (!session || getIsThinking()) {
			return;
		}

		sessionDialogState.openRenameDialog(session.id, getSessionTitle(session, getActiveSessionId()));
		render();
		const input = root.querySelector<HTMLInputElement>('[data-chat-rename-input]');
		input?.focus();
		input?.select();
	}

	function openDeleteDialog(sessionId: string): void {
		const session = getSessionById(sessionId);
		if (!session || getIsThinking()) {
			return;
		}

		sessionDialogState.openDeleteDialog(session.id);
		render();
		root.querySelector<HTMLElement>('[data-chat-delete-dialog] [role="dialog"]')?.focus();
	}

	/** Close returns focus to the originating row, re-queried after render. */
	function closeDialogsAndRestoreFocus(): void {
		const returnSessionId = sessionDialogState.renameSessionId ?? sessionDialogState.deleteSessionId;
		closeConversationManagement();
		render();
		if (!returnSessionId) return;
		findSessionRowForFocus(root, returnSessionId)?.focus();
	}

	function saveRenamedSession(input: HTMLInputElement): void {
		const session = getSessionById(sessionDialogState.renameSessionId);
		if (!session || !renameSession(session, input.value)) {
			input.focus();
			return;
		}

		persistence.persistSessionRenamed(session);
		closeDialogsAndRestoreFocus();
	}

	function deletePendingSession(): void {
		const result = deleteSessionAndResolveActive(sessions, {
			deletedSessionId: sessionDialogState.deleteSessionId,
			activeSessionId: getActiveSessionId(),
			createSession,
		});
		if (!result) {
			closeDialogsAndRestoreFocus();
			return;
		}

		setActiveSessionId(result.activeSessionId);
		if (result.createdSession) {
			persistence.persistSessionCreated(result.createdSession);
		}

		clearSessionDraft(result.deletedSession.id);
		if (result.wasActiveSession) {
			resetRuntimeStatus();
		}
		const returnSessionId = sessionDialogState.deleteSessionId;
		closeConversationManagement();
		persistence.persistSessionDeleted(result.deletedSession.id, result.activeSessionId || undefined);
		onDeletedActiveSessionResolved(result.activeSessionId);
		// The deleted row is gone; fall back to the resolved active row.
		const row = findSessionRowForFocus(root, returnSessionId)
			?? findSessionRowForFocus(root, result.activeSessionId);
		row?.focus();
	}

	function bindDialogs(): void {
		root.querySelectorAll<HTMLElement>('[data-chat-rename-cancel], [data-chat-delete-cancel]').forEach((control) => {
			control.addEventListener('click', () => {
				closeDialogsAndRestoreFocus();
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
				closeDialogsAndRestoreFocus();
			}
		});

		root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')?.addEventListener('click', () => {
			deletePendingSession();
		});

		root.querySelector<HTMLElement>('[data-chat-delete-dialog] [role="dialog"]')?.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeDialogsAndRestoreFocus();
			}
		});
	}

	return {
		bindDialogs,
		openDeleteDialog,
		openRenameDialog,
	};
}
