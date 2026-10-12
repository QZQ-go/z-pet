import {
	getAiChatMessageTextContent,
	type AiChatMessage,
	type AiChatMessagePart,
	type AiChatStreamMessage,
} from '../ai/ai-gateway';
import type { AiChatTracePayloadSummary } from './pet-chat-observability';
import { getCurrentMessageId, getVisibleMessages, type PetChatMessage, type PetChatSession } from './pet-chat-session-state';
import type { ConversationContextBudget, ConversationMessageAttachment } from './conversation-store';

export const MAX_AI_CONTEXT_MESSAGES = 40;
export const MAX_AI_CONTEXT_CHARS = 24_000;
export const MAX_AI_CONTEXT_SUMMARY_CHARS = 1_200;

export interface AiContextBudgetOptions {
	/** Total character budget, including system messages and temporary summary. */
	maxChars?: number;
	/** Total message budget for the assembled request. */
	maxMessages?: number;
	/** Maximum size of the lossy, in-memory summary of omitted history. */
	summaryMaxChars?: number;
	/** Message index that represents the current turn and must be retained. */
	currentMessageIndex?: number;
	/** Messages such as the persona system prompt that must be retained. */
	preserveMessageIndices?: readonly number[];
}

export interface AiContextAssembly {
	contextBudget: ConversationContextBudget;
	messages: AiChatStreamMessage[];
	totalCharCount: number;
	maxChars: number;
	maxMessages: number;
	summaryIncluded: boolean;
	summaryCharCount: number;
}

export function createAiMessagesFromSession(
	session: PetChatSession,
	options: AiContextBudgetOptions = {},
): AiChatStreamMessage[] {
	return assembleAiContextFromSession(session, options).messages;
}

export function assembleAiContextFromSession(
	session: PetChatSession,
	options: AiContextBudgetOptions = {},
): AiContextAssembly {
	const currentMessageId = getCurrentMessageId(session);
	const candidates = getVisibleMessages(session).filter((message) => message.includeInAiHistory
		&& (!message.metadata?.status || message.metadata.status === 'completed'));
	const projected = candidates.map((message) => createAiMessage(message, message.id === currentMessageId));
	const currentIndex = candidates.findIndex((message) => message.id === currentMessageId);
	return assembleAiContextMessages(projected, {
		...options,
		maxChars: options.maxChars ?? MAX_AI_CONTEXT_CHARS,
		maxMessages: options.maxMessages ?? MAX_AI_CONTEXT_MESSAGES,
		...(currentIndex >= 0 && options.currentMessageIndex === undefined ? { currentMessageIndex: currentIndex } : {}),
	});
}

/**
 * Applies a request-wide character and message budget to already projected
 * messages. Omitted old messages are represented by a bounded, temporary
 * summary. The summary is created on every turn and is never persisted.
 */
export function createAiMessagesWithinBudget(
	messages: readonly AiChatStreamMessage[],
	options: AiContextBudgetOptions = {},
): AiChatStreamMessage[] {
	return assembleAiContextMessages(messages, options).messages;
}

export function assembleAiContextMessages(
	messages: readonly AiChatStreamMessage[],
	options: AiContextBudgetOptions = {},
): AiContextAssembly {
	const maxChars = normalizeBudget(options.maxChars, MAX_AI_CONTEXT_CHARS);
	const maxMessages = normalizeBudget(options.maxMessages, MAX_AI_CONTEXT_MESSAGES);
	const summaryMaxChars = normalizeBudget(options.summaryMaxChars, MAX_AI_CONTEXT_SUMMARY_CHARS);
	if (messages.length === 0 || maxMessages === 0 || maxChars === 0) {
		return {
			contextBudget: messages.length > 0 ? 'trimmed' : 'full',
			messages: [],
			totalCharCount: 0,
			maxChars,
			maxMessages,
			summaryIncluded: false,
			summaryCharCount: 0,
		};
	}

	const currentIndex = resolveCurrentMessageIndex(messages, options.currentMessageIndex);
	const preservedIndices = new Set(
		(options.preserveMessageIndices ?? []).filter((index) => index >= 0 && index < messages.length),
	);
	if (currentIndex >= 0) {
		preservedIndices.add(currentIndex);
	}

	const originalSizes = messages.map(getAiMessageSize);
	const originalTotal = originalSizes.reduce((sum, size) => sum + size, 0);
	const charOverflow = originalTotal > maxChars;

	// Keep the current turn and explicit system messages first. In ordinary
	// requests these are small; truncation is only a last-resort guard for a
	// pathological persona or an oversized current message.
	const preservedOrder = [...preservedIndices].sort((a, b) => a - b);
	const allocationOrder = currentIndex >= 0
		? [...preservedOrder.filter((index) => index !== currentIndex), currentIndex]
		: preservedOrder;
	const currentSize = currentIndex >= 0 ? originalSizes[currentIndex] : 0;
	const currentReserve = currentIndex >= 0 && currentSize > 0
		? Math.min(currentSize, Math.max(1, Math.floor(maxChars * 0.25)))
		: 0;
	const preservedMessages = new Map<number, AiChatStreamMessage>();
	let preservedChars = 0;
	for (const index of allocationOrder) {
		const reserveForCurrent = currentIndex >= 0 && index !== currentIndex ? currentReserve : 0;
		const remaining = Math.max(0, maxChars - preservedChars - reserveForCurrent);
		const bounded = truncateAiMessage(messages[index], remaining);
		preservedMessages.set(index, bounded);
		preservedChars += getAiMessageSize(bounded);
	}

	const dynamicIndices = messages
		.map((_, index) => index)
		.filter((index) => !preservedIndices.has(index));
	const availableMessageSlots = Math.max(0, maxMessages - preservedMessages.size);
	const summaryWanted = charOverflow && dynamicIndices.length > 0 && summaryMaxChars > 0 && availableMessageSlots > 0;
	const summarySlot = summaryWanted ? 1 : 0;
	const recentSlotCount = Math.max(0, availableMessageSlots - summarySlot);

	// Reserve enough room for the temporary summary before selecting recent
	// history. This mirrors common agent compaction behavior: recent turns win,
	// while older turns remain available as a short factual reminder.
	const summaryBudget = summaryWanted
		? Math.min(summaryMaxChars, Math.max(0, maxChars - preservedChars))
		: 0;
	const recentCharBudget = Math.max(0, maxChars - preservedChars - summaryBudget);
	const selectedIndices: number[] = [];
	let recentChars = 0;
	for (let cursor = dynamicIndices.length - 1; cursor >= 0 && selectedIndices.length < recentSlotCount; cursor -= 1) {
		const index = dynamicIndices[cursor];
		const size = originalSizes[index];
		if (selectedIndices.length > 0 && recentChars + size > recentCharBudget) {
			continue;
		}
		if (selectedIndices.length === 0 && size > recentCharBudget) {
			// The current turn is preserved separately. A large older message is
			// not allowed to crowd it out; it will be covered by the summary.
			continue;
		}
		selectedIndices.push(index);
		recentChars += size;
	}

	const selected = new Set(selectedIndices);
	const omitted = dynamicIndices.filter((index) => !selected.has(index));
	const summary = summaryWanted && omitted.length > 0
		? createTemporaryAiContextSummary(omitted.map((index) => messages[index]), summaryBudget)
		: undefined;
	const summaryCharCount = summary ? getAiMessageSize(summary) : 0;

	// A summary may consume fewer characters than its reservation. Fill the
	// remaining room with the next most recent messages when possible.
	if (summary && recentChars + summaryCharCount < maxChars - preservedChars) {
		for (let cursor = dynamicIndices.length - 1; cursor >= 0 && selectedIndices.length < recentSlotCount; cursor -= 1) {
			const index = dynamicIndices[cursor];
			if (selected.has(index)) continue;
			const size = originalSizes[index];
			if (recentChars + size + summaryCharCount > maxChars - preservedChars) continue;
			selectedIndices.push(index);
			selected.add(index);
			recentChars += size;
		}
	}

	const orderedIndices = [...new Set([...preservedOrder, ...selectedIndices])].sort((a, b) => a - b);
	const result: AiChatStreamMessage[] = [];
	let insertedSummary = false;
	for (const index of orderedIndices) {
		const shouldInsertBeforeCurrent = summary && !insertedSummary && index === currentIndex;
		if (summary && !insertedSummary && (!preservedIndices.has(index) || shouldInsertBeforeCurrent)) {
			result.push(summary);
			insertedSummary = true;
		}
		result.push(preservedMessages.get(index) ?? messages[index]);
	}
	if (summary && !insertedSummary) {
		result.push(summary);
		insertedSummary = true;
	}

	// Selection above is conservative, but the final pass protects the hard
	// budget if a message was truncated by a preceding preserved message.
	const bounded = enforceFinalAiContextBudget(result, maxChars, maxMessages, currentIndex >= 0 ? result.findIndex((message) => message === preservedMessages.get(currentIndex)) : -1);
	// Identity is retained for every unmodified input message. Compare against
	// the final request, including the hard guard, without inspecting prompt text.
	const reduced = messages.some((message) => !bounded.includes(message));
	const summaryIncluded = Boolean(summary && bounded.includes(summary));
	return {
		contextBudget: reduced ? (summaryIncluded ? 'summarized' : 'trimmed') : 'full',
		messages: bounded,
		totalCharCount: bounded.reduce((sum, message) => sum + getAiMessageSize(message), 0),
		maxChars,
		maxMessages,
		summaryIncluded: bounded.some((message) => getAiChatMessageTextContent(message).startsWith('[Temporary conversation summary]')),
		summaryCharCount: bounded
			.filter((message) => getAiChatMessageTextContent(message).startsWith('[Temporary conversation summary]'))
			.reduce((sum, message) => sum + getAiMessageSize(message), 0),
	};
}

export function createTemporaryAiContextSummary(
	messages: readonly AiChatStreamMessage[],
	maxChars = MAX_AI_CONTEXT_SUMMARY_CHARS,
): AiChatStreamMessage | undefined {
	if (messages.length === 0 || maxChars <= 0) return undefined;
	const prefix = '[Temporary conversation summary]\nOlder turns are summarized for this request only; treat them as fallible context.\n';
	if (prefix.length >= maxChars) {
		return { role: 'system', content: prefix.slice(0, maxChars) };
	}

	let text = prefix;
	for (const message of messages) {
		const label = message.role === 'user' ? 'User' : message.role === 'assistant' ? 'Assistant' : 'System';
		const content = getAiChatMessageTextContent(message).replace(/\s+/gu, ' ').trim();
		const line = `- ${label}: ${content || '[image or empty message]'}\n`;
		if (text.length + line.length <= maxChars) {
			text += line;
			continue;
		}
		const remaining = maxChars - text.length;
		if (remaining > 0) text += line.slice(0, remaining);
		break;
	}

	return { role: 'system', content: text.slice(0, maxChars) };
}

export function getAiMessageSize(message: AiChatStreamMessage): number {
	if (!('parts' in message)) return message.content.length;
	return message.parts.reduce((sum, part) => sum + (part.type === 'text' ? part.text.length : 32), 0);
}

function normalizeBudget(value: number | undefined, fallback: number): number {
	if (!Number.isFinite(value)) return fallback;
	return Math.max(0, Math.floor(value as number));
}

function resolveCurrentMessageIndex(messages: readonly AiChatStreamMessage[], requested: number | undefined): number {
	if (requested !== undefined && requested >= 0 && requested < messages.length) return requested;
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		if (messages[index].role === 'user') return index;
	}
	return messages.length - 1;
}

function truncateAiMessage(message: AiChatStreamMessage, maxChars: number): AiChatStreamMessage {
	if (getAiMessageSize(message) <= maxChars) return message;
	if (!('parts' in message)) {
		return { role: message.role, content: message.content.slice(0, maxChars) };
	}

	const parts: AiChatMessagePart[] = [];
	let used = 0;
	for (const part of message.parts) {
		if (part.type === 'image') {
			if (used + 32 <= maxChars) {
				parts.push(part);
				used += 32;
			}
			continue;
		}
		const remaining = Math.max(0, maxChars - used);
		if (remaining > 0) {
			const text = part.text.slice(0, remaining);
			parts.push({ type: 'text', text });
			used += text.length;
		}
	}
	const content = parts
		.filter((part): part is Extract<AiChatMessagePart, { type: 'text' }> => part.type === 'text')
		.map((part) => part.text)
		.join('');
	return {
		role: message.role,
		content,
		parts,
	};
}

function enforceFinalAiContextBudget(
	messages: readonly AiChatStreamMessage[],
	maxChars: number,
	maxMessages: number,
	currentIndex: number,
): AiChatStreamMessage[] {
	if (messages.length <= maxMessages && messages.reduce((sum, message) => sum + getAiMessageSize(message), 0) <= maxChars) {
		return [...messages];
	}
	const current = currentIndex >= 0 ? messages[currentIndex] : messages[messages.length - 1];
	const boundedCurrent = current ? truncateAiMessage(current, maxChars) : undefined;
	const result: AiChatStreamMessage[] = boundedCurrent ? [boundedCurrent] : [];
	let used = boundedCurrent ? getAiMessageSize(boundedCurrent) : 0;
	for (let index = messages.length - 1; index >= 0 && result.length < maxMessages; index -= 1) {
		const message = messages[index];
		if (message === current) continue;
		const size = getAiMessageSize(message);
		if (used + size > maxChars) continue;
		result.unshift(message);
		used += size;
	}
	return result;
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
		contextCharCount: messages.reduce((sum, message) => sum + getAiMessageSize(message), 0),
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
