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
	resetCurrentDraft: () => void;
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
	resetCurrentDraft,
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

	function saveRenamedSession(input: HTMLInputElement): void {
		const session = getSessionById(sessionDialogState.renameSessionId);
		if (!session || !renameSession(session, input.value)) {
			input.focus();
			return;
		}

		closeConversationManagement();
		persistence.persistSessionRenamed(session);
		render();
	}

	function deletePendingSession(): void {
		const result = deleteSessionAndResolveActive(sessions, {
			deletedSessionId: sessionDialogState.deleteSessionId,
			activeSessionId: getActiveSessionId(),
			createSession,
		});
		if (!result) {
			closeConversationManagement();
			render();
			return;
		}

		setActiveSessionId(result.activeSessionId);
		if (result.createdSession) {
			persistence.persistSessionCreated(result.createdSession);
		}

		if (result.wasActiveSession) {
			resetCurrentDraft();
			resetRuntimeStatus();
		}
		closeConversationManagement();
		persistence.persistSessionDeleted(result.deletedSession.id, result.activeSessionId || undefined);
		onDeletedActiveSessionResolved(result.activeSessionId);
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

	return {
		bindDialogs,
		openDeleteDialog,
		openRenameDialog,
	};
}
