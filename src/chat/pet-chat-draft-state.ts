import type { ChatImageAttachmentDraft } from './chat-attachment-draft';

export interface PetChatDraftState {
	text: string;
	attachments: ChatImageAttachmentDraft[];
	notice?: string;
}

export interface PetChatDraftStateStore {
	read(sessionId: string): PetChatDraftState;
	setText(sessionId: string, text: string): void;
	setAttachments(sessionId: string, attachments: readonly ChatImageAttachmentDraft[]): void;
	setNotice(sessionId: string, notice: string | undefined): void;
	clear(sessionId: string): void;
	delete(sessionId: string): void;
	copyIfMissing(fromSessionId: string, toSessionId: string): void;
}

function emptyDraft(): PetChatDraftState {
	return { text: '', attachments: [] };
}

export function createPetChatDraftStateStore(): PetChatDraftStateStore {
	const drafts = new Map<string, PetChatDraftState>();

	function ensure(sessionId: string): PetChatDraftState {
		let draft = drafts.get(sessionId);
		if (!draft) {
			draft = emptyDraft();
			drafts.set(sessionId, draft);
		}
		return draft;
	}

	return {
		read(sessionId) {
			return ensure(sessionId);
		},

		setText(sessionId, text) {
			ensure(sessionId).text = text;
		},

		setAttachments(sessionId, attachments) {
			ensure(sessionId).attachments = [...attachments];
		},

		setNotice(sessionId, notice) {
			const draft = ensure(sessionId);
			if (notice === undefined) delete draft.notice;
			else draft.notice = notice;
		},

		clear(sessionId) {
			drafts.set(sessionId, emptyDraft());
		},

		delete(sessionId) {
			drafts.delete(sessionId);
		},

		copyIfMissing(fromSessionId, toSessionId) {
			if (drafts.has(toSessionId)) return;
			const source = drafts.get(fromSessionId);
			if (!source) return;
			drafts.set(toSessionId, {
				text: source.text,
				attachments: [...source.attachments],
				notice: source.notice,
			});
		},
	};
}
