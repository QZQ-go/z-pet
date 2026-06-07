import type { AiChatMessage, AiChatMessagePart, AiChatStreamMessage } from '../ai/ai-gateway';
import type { AiChatTracePayloadSummary } from './pet-chat-observability';
import { getCurrentMessageId, getVisibleMessages, type PetChatMessage, type PetChatSession } from './pet-chat-session-state';
import type { ConversationMessageAttachment } from './conversation-store';

export function createAiMessagesFromSession(session: PetChatSession): AiChatStreamMessage[] {
	const currentMessageId = getCurrentMessageId(session);

	return getVisibleMessages(session)
		.filter((message) => message.includeInAiHistory)
		.map((message) => createAiMessage(message, message.id === currentMessageId));
}

export function summarizeAiRequestAssembly(messages: readonly AiChatStreamMessage[]): AiChatTracePayloadSummary {
	const imageParts = messages.flatMap((message) => {
		if (!('parts' in message) || !Array.isArray(message.parts) || message.role !== 'user') {
			return [];
		}

		return message.parts.filter((part): part is Extract<AiChatMessagePart, { type: 'image' }> =>
			part.type === 'image',
		);
	});

	return {
		visibleMessageCount: messages.length,
		userImagePartCount: imageParts.length,
		imageMediaTypes: imageParts.map((part) => part.mediaType),
		imageSizeBytes: imageParts.map((part) => part.sizeBytes),
		imageDimensions: imageParts.map((part) =>
			part.width && part.height ? `${part.width}x${part.height}` : 'unknown',
		),
		imageHasDataUrl: imageParts.map((part) => Boolean(part.dataUrl)),
	};
}

export function createAiMessage(message: PetChatMessage, includeImageParts: boolean): AiChatStreamMessage {
	const role = message.role === 'user' ? 'user' : 'assistant';
	const imageParts = includeImageParts && role === 'user'
		? createAiImageParts(message.attachments)
		: [];

	if (imageParts.length === 0) {
		return {
			role,
			content: message.text,
		};
	}

	const parts: AiChatMessagePart[] = message.text.trim()
		? [{ type: 'text', text: message.text }, ...imageParts]
		: imageParts;
	const aiMessage: AiChatMessage = {
		role,
		content: message.text,
		parts,
	};

	return aiMessage;
}

export function createAiImageParts(attachments: readonly ConversationMessageAttachment[] | undefined): AiChatMessagePart[] {
	if (!attachments || attachments.length === 0) {
		return [];
	}

	return attachments
		.filter((attachment) => attachment.kind === 'image' && attachment.aiDataUrl)
		.map((attachment) => ({
			type: 'image' as const,
			attachmentId: attachment.id,
			mediaType: attachment.mediaType,
			name: attachment.displayName,
			sizeBytes: attachment.sizeBytes,
			width: attachment.width,
			height: attachment.height,
			dataUrl: attachment.aiDataUrl,
		}));
}
