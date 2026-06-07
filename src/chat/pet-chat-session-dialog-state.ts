export interface PetChatContextMenuPosition {
	x: number;
	y: number;
}

export interface PetChatSessionDialogStateSnapshot {
	openMenuSessionId?: string;
	openMenuPosition?: PetChatContextMenuPosition;
	renameSessionId?: string;
	renameDraft: string;
	deleteSessionId?: string;
}

export interface PetChatSessionDialogStateController {
	readonly openMenuSessionId: string | undefined;
	readonly openMenuPosition: PetChatContextMenuPosition | undefined;
	readonly renameSessionId: string | undefined;
	readonly renameDraft: string;
	readonly deleteSessionId: string | undefined;
	readonly hasOpenMenu: boolean;
	getSnapshot(): PetChatSessionDialogStateSnapshot;
	openMenu(sessionId: string, position: PetChatContextMenuPosition): void;
	openRenameDialog(sessionId: string, draft: string): void;
	openDeleteDialog(sessionId: string): void;
	closeMenu(): void;
	closeAll(): void;
}

export function createPetChatSessionDialogStateController(): PetChatSessionDialogStateController {
	let openMenuSessionId: string | undefined;
	let openMenuPosition: PetChatContextMenuPosition | undefined;
	let renameSessionId: string | undefined;
	let renameDraft = '';
	let deleteSessionId: string | undefined;

	function closeMenu(): void {
		openMenuSessionId = undefined;
		openMenuPosition = undefined;
	}

	function closeDialogs(): void {
		renameSessionId = undefined;
		renameDraft = '';
		deleteSessionId = undefined;
	}

	return {
		get openMenuSessionId() {
			return openMenuSessionId;
		},

		get openMenuPosition() {
			return openMenuPosition;
		},

		get renameSessionId() {
			return renameSessionId;
		},

		get renameDraft() {
			return renameDraft;
		},

		get deleteSessionId() {
			return deleteSessionId;
		},

		get hasOpenMenu() {
			return Boolean(openMenuSessionId);
		},

		getSnapshot() {
			return {
				openMenuSessionId,
				openMenuPosition,
				renameSessionId,
				renameDraft,
				deleteSessionId,
			};
		},

		openMenu(sessionId, position) {
			openMenuSessionId = sessionId;
			openMenuPosition = position;
			closeDialogs();
		},

		openRenameDialog(sessionId, draft) {
			closeMenu();
			renameSessionId = sessionId;
			renameDraft = draft;
			deleteSessionId = undefined;
		},

		openDeleteDialog(sessionId) {
			closeMenu();
			renameSessionId = undefined;
			renameDraft = '';
			deleteSessionId = sessionId;
		},

		closeMenu,

		closeAll() {
			closeMenu();
			closeDialogs();
		},
	};
}
