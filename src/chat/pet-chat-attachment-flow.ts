import type { ChatImageAttachmentDraft } from './chat-attachment-draft';
import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import type { ConversationMessageAttachment } from './conversation-store';
import { toPersistedDate } from './pet-chat-session-state';

export interface CreateMessageAttachmentsFromDraftsInput {
	drafts: readonly ChatImageAttachmentDraft[];
	sessionId: string;
	messageId: string;
	createdAt: number;
	attachmentStorage?: ChatAttachmentStorageDriver;
}

export async function createMessageAttachmentsFromDrafts({
	drafts,
	sessionId,
	messageId,
	createdAt,
	attachmentStorage,
}: CreateMessageAttachmentsFromDraftsInput): Promise<ConversationMessageAttachment[] | undefined> {
	if (drafts.length === 0) {
		return undefined;
	}

	const createdAtText = toPersistedDate(createdAt);
	const attachments: ConversationMessageAttachment[] = [];

	for (const draft of drafts) {
		const persisted = attachmentStorage
			? await attachmentStorage.writeImageAttachment({
					sessionId,
					attachmentId: draft.id,
					mediaType: draft.mediaType,
					dataUrl: draft.dataUrl,
				})
			: undefined;

		attachments.push({
			id: draft.id,
			sessionId,
			messageId,
			kind: 'image',
			mediaType: draft.mediaType,
			displayName: draft.name.trim() || '未命名图片',
			sizeBytes: draft.sizeBytes,
			width: draft.width,
			height: draft.height,
			storageRef: persisted?.storageRef ?? draft.dataUrl,
			dataUrl: draft.dataUrl,
			aiDataUrl: draft.dataUrl,
			createdAt: createdAtText,
		});
	}

	return attachments;
}
