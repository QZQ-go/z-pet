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
	getDeleteState(): { sessionId: string | undefined; busy: boolean; error: string | undefined };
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
	isSessionBusy: (sessionId: string) => boolean;
	canManageSessions?: () => boolean;
	prepareDelete?: (sessionId: string) => (() => Promise<void>) | undefined;
	stopSession: (sessionId: string) => Promise<void>;
	getSessionById: (sessionId: string | undefined) => PetChatSession | undefined;
	createSession: () => PetChatSession;
	closeConversationManagement: () => void;
	render: () => void;
	clearSessionDraft: (sessionId: string) => void;
	resetRuntimeStatus: () => void;
	onSessionDeleted?: (sessionId: string) => void;
	onDeletedActiveSessionResolved: (activeSessionId: string) => void;
	persistence: PetChatSessionManagementPersistence;
}

export function createPetChatSessionManagementController({
	root,
	sessionDialogState,
	sessions,
	getActiveSessionId,
	setActiveSessionId,
	isSessionBusy,
	canManageSessions,
	prepareDelete,
	stopSession,
	getSessionById,
	createSession,
	closeConversationManagement,
	render,
	clearSessionDraft,
	resetRuntimeStatus,
	onSessionDeleted,
	onDeletedActiveSessionResolved,
	persistence,
}: CreatePetChatSessionManagementControllerOptions): PetChatSessionManagementController {
	let deletingSessionId: string | undefined;
	let deleteError: string | undefined;
	let deleteAttempt = 0;
	let deleteAtHost: (() => Promise<void>) | undefined;

	function openRenameDialog(sessionId: string): void {
		const session = getSessionById(sessionId);
		if (!session || session.companionDay || deletingSessionId || (canManageSessions && !canManageSessions())) {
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
		if (!session || deletingSessionId || (canManageSessions && !canManageSessions())) {
			return;
		}

		deleteError = undefined;
		deleteAtHost = prepareDelete?.(session.id);
		sessionDialogState.openDeleteDialog(session.id);
		render();
		root.querySelector<HTMLElement>('[data-chat-delete-dialog] [role="dialog"]')?.focus();
	}

	/** Close returns focus to the originating row, re-queried after render. */
	function closeDialogsAndRestoreFocus(): void {
		if (deletingSessionId) return;
		deleteError = undefined;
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

	function finalizeSessionDelete(deletedSessionId: string, deletedAtHost = false): void {
		const result = deleteSessionAndResolveActive(sessions, {
			deletedSessionId,
			activeSessionId: getActiveSessionId(),
			createSession,
		});
		if (!result) {
			deletingSessionId = undefined;
			closeDialogsAndRestoreFocus();
			return;
		}

		setActiveSessionId(result.activeSessionId);
		if (result.createdSession && !result.deletedSession.companionDay) {
			persistence.persistSessionCreated(result.createdSession);
		}

		clearSessionDraft(result.deletedSession.id);
		onSessionDeleted?.(result.deletedSession.id);
		if (result.wasActiveSession) {
			resetRuntimeStatus();
		}
		const returnSessionId = sessionDialogState.deleteSessionId;
		deletingSessionId = undefined;
		deleteError = undefined;
		closeConversationManagement();
		if (deletedAtHost) {
			if (!result.deletedSession.companionDay) persistence.persistActiveSession(result.activeSessionId || undefined);
		}
		else persistence.persistSessionDeleted(result.deletedSession.id, result.activeSessionId || undefined);
		onDeletedActiveSessionResolved(result.activeSessionId);
		// The deleted row is gone; fall back to the resolved active row.
		const row = findSessionRowForFocus(root, returnSessionId)
			?? findSessionRowForFocus(root, result.activeSessionId);
		row?.focus();
	}

	async function deletePendingSession(): Promise<void> {
		const deletedSessionId = sessionDialogState.deleteSessionId;
		if (!deletedSessionId || deletingSessionId) return;
		if (!getSessionById(deletedSessionId)) {
			closeDialogsAndRestoreFocus();
			return;
		}

		const deleteHostedSession = deleteAtHost;
		if (!deleteHostedSession && !isSessionBusy(deletedSessionId)) {
			finalizeSessionDelete(deletedSessionId);
			return;
		}

		const attempt = ++deleteAttempt;
		deletingSessionId = deletedSessionId;
		deleteError = undefined;
		render();
		try {
			if (deleteHostedSession) await deleteHostedSession();
			else await stopSession(deletedSessionId);
		} catch {
			if (attempt !== deleteAttempt || sessionDialogState.deleteSessionId !== deletedSessionId) {
				if (attempt === deleteAttempt) deletingSessionId = undefined;
				return;
			}
			deletingSessionId = undefined;
			deleteAtHost = prepareDelete?.(deletedSessionId);
			deleteError = '该对话中的工作尚未确认停止。对话和记录均已保留，请重试。';
			render();
			root.querySelector<HTMLButtonElement>('[data-chat-delete-confirm]')?.focus();
			return;
		}
		if (attempt !== deleteAttempt || sessionDialogState.deleteSessionId !== deletedSessionId) {
				if (attempt === deleteAttempt) deletingSessionId = undefined;
				return;
			}
		finalizeSessionDelete(deletedSessionId, Boolean(deleteHostedSession));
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
			void deletePendingSession();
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
		getDeleteState: () => ({
			sessionId: sessionDialogState.deleteSessionId,
			busy: deletingSessionId !== undefined,
			error: deleteError,
		}),
	};
}
