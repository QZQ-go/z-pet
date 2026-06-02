import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { ConversationImageAttachmentMediaType } from './conversation-store';

export type ChatAttachmentWriteInput = {
	sessionId: string;
	attachmentId: string;
	mediaType: ConversationImageAttachmentMediaType;
	dataUrl: string;
};

export type ChatAttachmentWriteResult = {
	storageRef: string;
	filePath?: string;
	src?: string;
};

export type ChatAttachmentStorageDriver = {
	writeImageAttachment(input: ChatAttachmentWriteInput): Promise<ChatAttachmentWriteResult>;
	resolveAttachmentSrc(storageRef: string): Promise<string | undefined>;
	deleteSessionAttachments(sessionId: string): Promise<void>;
};

export function createTauriChatAttachmentStorageDriver(): ChatAttachmentStorageDriver {
	return {
		async writeImageAttachment(input) {
			const result = await invoke<{ storageRef: string; filePath: string }>('chat_write_image_attachment_file', { input });

			return {
				...result,
				src: convertFileSrc(result.filePath),
			};
		},
		async resolveAttachmentSrc(storageRef) {
			const filePath = await invoke<string>('chat_resolve_attachment_file_path', { storageRef });
			return convertFileSrc(filePath);
		},
		deleteSessionAttachments(sessionId) {
			return invoke<void>('chat_delete_session_attachment_files', { sessionId });
		},
	};
}
