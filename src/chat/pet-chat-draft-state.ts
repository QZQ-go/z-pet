import type { ChatImageAttachmentDraft } from './chat-attachment-draft';
import type { AiModelSelection } from '../ai/ai-settings-store';

export interface PetChatDraftState {
	text: string;
	attachments: ChatImageAttachmentDraft[];
	modelSelection?: AiModelSelection;
	notice?: string;
}

export interface PetChatDraftStateStore {
	read(sessionId: string): PetChatDraftState;
	hasContent(sessionId: string): boolean;
	getModelSelection(sessionId: string): AiModelSelection | undefined;
	setText(sessionId: string, text: string): void;
	setModelSelection(sessionId: string, selection: AiModelSelection | undefined): void;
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

		hasContent(sessionId) {
		const draft = drafts.get(sessionId);
		return Boolean(draft && (draft.text.trim() || draft.attachments.length || draft.notice));
		},

		getModelSelection(sessionId) {
			return drafts.get(sessionId)?.modelSelection;
		},

		setModelSelection(sessionId, selection) {
		const draft = ensure(sessionId);
		if (selection) draft.modelSelection = { ...selection };
		else delete draft.modelSelection;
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
				...(source.modelSelection ? { modelSelection: { ...source.modelSelection } } : {}),
				notice: source.notice,
			});
		},
	};
}
