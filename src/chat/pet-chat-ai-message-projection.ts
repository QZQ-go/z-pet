import type { AiChatMessage, AiChatMessagePart, AiChatStreamMessage } from '../ai/ai-gateway';
import type { AiChatTracePayloadSummary } from './pet-chat-observability';
import { getCurrentMessageId, getVisibleMessages, type PetChatMessage, type PetChatSession } from './pet-chat-session-state';
import type { ConversationMessageAttachment } from './conversation-store';

export const MAX_AI_CONTEXT_MESSAGES = 40;
export const MAX_AI_CONTEXT_CHARS = 24_000;

export function createAiMessagesFromSession(session: PetChatSession): AiChatStreamMessage[] {
	const currentMessageId = getCurrentMessageId(session);
	const candidates = getVisibleMessages(session).filter((message) => message.includeInAiHistory);
	const projected = candidates.map((message) => createAiMessage(message, message.id === currentMessageId));

	if (projected.length <= MAX_AI_CONTEXT_MESSAGES && projected.reduce((sum, message) => sum + getMessageSize(message), 0) <= MAX_AI_CONTEXT_CHARS) {
		return projected;
	}

	const selectedIndices: number[] = [];
	let chars = 0;
	for (let index = projected.length - 1; index >= 0 && selectedIndices.length < MAX_AI_CONTEXT_MESSAGES; index -= 1) {
		const message = projected[index];
		const size = getMessageSize(message);
		if (selectedIndices.length > 0 && chars + size > MAX_AI_CONTEXT_CHARS) continue;
		selectedIndices.push(index);
		chars += size;
	}
	const currentIndex = candidates.findIndex((message) => message.id === currentMessageId);
	if (currentIndex >= 0 && !selectedIndices.includes(currentIndex)) {
		selectedIndices.push(currentIndex);
		if (selectedIndices.length > MAX_AI_CONTEXT_MESSAGES) {
			const oldest = selectedIndices.findIndex((index) => index !== currentIndex);
			if (oldest >= 0) selectedIndices.splice(oldest, 1);
		}
	}
	const selected = new Set(selectedIndices);
	return projected.filter((_, index) => selected.has(index));
}

function getMessageSize(message: AiChatStreamMessage): number {
	if (!('parts' in message)) return message.content.length;
	return message.parts.reduce((sum, part) => sum + (part.type === 'text' ? part.text.length : 32), 0);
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
		contextCharCount: messages.reduce((sum, message) => sum + getMessageSize(message), 0),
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
