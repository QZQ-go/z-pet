import {
	getAiChatMessageTextContent,
	type AiChatMessage,
	type AiChatMessagePart,
	type AiChatStreamMessage,
} from '../ai/ai-gateway';
import type { AiModelRouteModelMetadata } from '../ai/ai-model-routing';
import type { AiChatTracePayloadSummary } from './pet-chat-observability';
import { getCurrentMessageId, getVisibleMessages, type PetChatMessage, type PetChatSession } from './pet-chat-session-state';
import type { ConversationContextBudget, ConversationMessageAttachment } from './conversation-store';

export const MAX_AI_CONTEXT_MESSAGES = 40;
export const MAX_AI_CONTEXT_CHARS = 24_000;
export const MAX_KNOWN_AI_CONTEXT_CHARS = 48_000;

export function resolvePetChatContextChars(model?: AiModelRouteModelMetadata | null): number {
	const windowTokens = model?.contextWindowTokens;
	if (!windowTokens || !Number.isSafeInteger(windowTokens) || windowTokens < 1 || windowTokens > 0xffffffff) {
		return MAX_AI_CONTEXT_CHARS;
	}
	// Mirror Pi's automatic reply budget tiers when a route declares its window.
	const quarter = Math.max(1, Math.floor(windowTokens / 4));
	const tiers = windowTokens >= 400_000 ? [64_000, 32_000, 24_000, 16_000, 8_000] : [32_000, 24_000, 16_000, 8_000];
	const automaticReplyTokens = tiers.find((tier) => tier <= quarter) ?? quarter;
	const configured = model?.maxOutputTokens;
	const replyTokens = configured && Number.isSafeInteger(configured) && configured > 0 && configured <= Math.floor(windowTokens * 0.4)
		? configured
		: automaticReplyTokens;
	// Charge text at one token per UTF-16 code unit for mixed-language chat,
	// with headroom for message framing, tokenization variance and host context.
	const inputTokens = windowTokens - replyTokens;
	// Leave additional room for the native assistant's instructions and tool
	// definitions once there is enough input space for the fixed chat prompt.
	const hostContextReserve = Math.min(4_700, Math.floor(Math.max(0, inputTokens - 7_000) * 0.7));
	const overheadTokens = Math.min(10_000, Math.ceil(windowTokens / 8) + hostContextReserve);
	return Math.max(0, Math.min(MAX_KNOWN_AI_CONTEXT_CHARS, inputTokens - overheadTokens));
}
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
	/**
	 * ZP-2026-0159 D: how the current turn's image attachments reach the model.
	 * 'pixels' (default) keeps direct image parts for vision-capable routes;
	 * 'reference' replaces them with controlled zpet-attachment references so
	 * a text-only chat model can hand them to analyze_image instead.
	 */
	attachmentProjection?: 'pixels' | 'reference';
	/**
	 * Blocks such as the persona system prompt that must be retained whole.
	 * They are never sliced; together with the current turn they either fit the
	 * budget or the assembly reports `overLimit` so the caller can refuse to send.
	 */
	preserveMessageIndices?: readonly number[];
	/**
	 * Optional blocks such as routing metadata or recalled lore. They keep their
	 * whole boundary only when the retained blocks and the recent conversation
	 * leave room; otherwise they are dropped whole rather than sliced.
	 */
	optionalMessageIndices?: readonly number[];
}

export interface AiContextAssembly {
	contextBudget: ConversationContextBudget;
	messages: AiChatStreamMessage[];
	totalCharCount: number;
	maxChars: number;
	maxMessages: number;
	summaryIncluded: boolean;
	summaryCharCount: number;
	/** Required blocks and the current request exceed the hard budget. */
	overLimit: boolean;
	/** Optional blocks kept whole in this request. */
	optionalIncludedCount: number;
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
	const attachmentProjection = options.attachmentProjection ?? 'pixels';
	const projected = candidates.map((message) => createAiMessage(message, message.id === currentMessageId, attachmentProjection));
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
	if (messages.length === 0) {
		return {
			contextBudget: 'full',
			messages: [],
			totalCharCount: 0,
			maxChars,
			maxMessages,
			summaryIncluded: false,
			summaryCharCount: 0,
			overLimit: false,
			optionalIncludedCount: 0,
		};
	}

	const currentIndex = resolveCurrentMessageIndex(messages, options.currentMessageIndex);
	const requiredIndices = [
		...new Set([
			...(options.preserveMessageIndices ?? []).filter((index) => index >= 0 && index < messages.length),
			...(currentIndex >= 0 ? [currentIndex] : []),
		]),
	].sort((a, b) => a - b);
	const requiredSet = new Set(requiredIndices);
	const optionalIndices = [
		...new Set((options.optionalMessageIndices ?? []).filter((index) => index >= 0 && index < messages.length)),
	].filter((index) => !requiredSet.has(index)).sort((a, b) => a - b);
	const optionalSet = new Set(optionalIndices);

	const originalSizes = messages.map(getAiMessageSize);
	const originalTotal = originalSizes.reduce((sum, size) => sum + size, 0);
	const charOverflow = originalTotal > maxChars;
	const requiredChars = requiredIndices.reduce((sum, index) => sum + originalSizes[index], 0);

	// Required blocks (host rules, persona, an explicitly invoked guide) and the
	// current request are kept whole. A request that cannot carry them reports an
	// explicit over-limit result instead of being folded into a different
	// question; silent character slicing of these blocks is never acceptable.
	if (requiredChars > maxChars || requiredIndices.length > maxMessages) {
		return {
			contextBudget: 'over-limit',
			messages: requiredIndices.map((index) => messages[index]),
			totalCharCount: requiredChars,
			maxChars,
			maxMessages,
			summaryIncluded: false,
			summaryCharCount: 0,
			overLimit: true,
			optionalIncludedCount: 0,
		};
	}

	const dynamicIndices = messages
		.map((_, index) => index)
		.filter((index) => !requiredSet.has(index) && !optionalSet.has(index));
	const availableMessageSlots = Math.max(0, maxMessages - requiredIndices.length);
	const summaryWanted = charOverflow && dynamicIndices.length > 0 && summaryMaxChars > 0 && availableMessageSlots > 0;
	const summarySlot = summaryWanted ? 1 : 0;
	const recentSlotCount = Math.max(0, availableMessageSlots - summarySlot);

	// Reserve enough room for the temporary summary before selecting recent
	// history. This mirrors common agent compaction behavior: recent turns win,
	// while older turns remain available as a short factual reminder.
	const summaryBudget = summaryWanted
		? Math.min(summaryMaxChars, Math.max(0, maxChars - requiredChars))
		: 0;
	const recentCharBudget = Math.max(0, maxChars - requiredChars - summaryBudget);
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
	if (summary && recentChars + summaryCharCount < maxChars - requiredChars) {
		for (let cursor = dynamicIndices.length - 1; cursor >= 0 && selectedIndices.length < recentSlotCount; cursor -= 1) {
			const index = dynamicIndices[cursor];
			if (selected.has(index)) continue;
			const size = originalSizes[index];
			if (recentChars + size + summaryCharCount > maxChars - requiredChars) continue;
			selectedIndices.push(index);
			selected.add(index);
			recentChars += size;
		}
	}

	// Optional blocks join only after recent history claimed its room: in
	// ordinary chat the conversation outranks routing metadata and recalled lore,
	// and a block that no longer fits is dropped whole instead of being sliced.
	const includedOptionalIndices: number[] = [];
	let optionalChars = 0;
	for (const index of optionalIndices) {
		const size = originalSizes[index];
		const withinChars = requiredChars + recentChars + summaryCharCount + optionalChars + size <= maxChars;
		const withinMessages = requiredIndices.length + selectedIndices.length + (summary ? 1 : 0) + includedOptionalIndices.length + 1 <= maxMessages;
		if (!withinChars || !withinMessages) continue;
		includedOptionalIndices.push(index);
		optionalChars += size;
	}

	const orderedIndices = [...new Set([...requiredIndices, ...includedOptionalIndices, ...selectedIndices])].sort((a, b) => a - b);
	const result: AiChatStreamMessage[] = [];
	let insertedSummary = false;
	for (const index of orderedIndices) {
		const shouldInsertBeforeCurrent = summary && !insertedSummary && index === currentIndex;
		if (summary && !insertedSummary && (!requiredSet.has(index) || shouldInsertBeforeCurrent)) {
			result.push(summary);
			insertedSummary = true;
		}
		result.push(messages[index]);
	}
	if (summary && !insertedSummary) {
		result.push(summary);
		insertedSummary = true;
	}

	// Selection above already fits the budget. This guard only protects it if a
	// later change miscounts: it drops whole messages and never slices the
	// required blocks or the current request.
	const bounded = enforceFinalAiContextBudget(
		result,
		requiredIndices.map((index) => messages[index]),
		maxChars,
		maxMessages,
	);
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
		overLimit: false,
		optionalIncludedCount: includedOptionalIndices.filter((index) => bounded.includes(messages[index])).length,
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

/**
 * Last-resort guard for the hard budget. It drops whole messages, oldest
 * droppable first, and never slices a required block or the current request:
 * a truncated user request would silently change what the model is asked.
 */
function enforceFinalAiContextBudget(
	messages: readonly AiChatStreamMessage[],
	requiredMessages: readonly AiChatStreamMessage[],
	maxChars: number,
	maxMessages: number,
): AiChatStreamMessage[] {
	if (messages.length <= maxMessages && messages.reduce((sum, message) => sum + getAiMessageSize(message), 0) <= maxChars) {
		return [...messages];
	}
	const required = new Set(requiredMessages);
	const kept = [...messages];
	while (kept.length > 0) {
		if (kept.length <= maxMessages && kept.reduce((sum, message) => sum + getAiMessageSize(message), 0) <= maxChars) break;
		const droppable = kept.findIndex((message) => !required.has(message));
		if (droppable < 0) break;
		kept.splice(droppable, 1);
	}
	return kept;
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
		// Scope of these counts: the WebView's initial request. The Pi runtime
		// appends its own capability text, dynamic assistant context and tool
		// schemas, and later tool results are not part of this budget either.
		budgetScope: 'frontend-initial-request',
		userImagePartCount: imageParts.length,
		imageMediaTypes: imageParts.map((part) => part.mediaType),
		imageSizeBytes: imageParts.map((part) => part.sizeBytes),
		imageDimensions: imageParts.map((part) =>
			part.width && part.height ? `${part.width}x${part.height}` : 'unknown',
		),
		imageHasDataUrl: imageParts.map((part) => Boolean(part.dataUrl)),
	};
}

export function createAiMessage(
	message: PetChatMessage,
	includeImageParts: boolean,
	attachmentProjection: 'pixels' | 'reference' = 'pixels',
): AiChatStreamMessage {
	const role = message.role === 'user' ? 'user' : 'assistant';
	const imageParts = includeImageParts && role === 'user'
		? createAiImageParts(message.attachments)
		: [];

	if (attachmentProjection === 'reference') {
		// A stored reference does not need decoded pixels in the WebView.
		const referenceParts = includeImageParts && role === 'user'
			? createAiAttachmentReferenceParts(message.attachments)
			: [];
		if (referenceParts.length === 0) {
			return { role, content: message.text };
		}
		const referenceText = referenceParts
			.filter((part): part is Extract<AiChatMessagePart, { type: 'text' }> => part.type === 'text')
			.map((part) => part.text)
			.join('\n');
		const content = message.text.trim() ? `${message.text}\n${referenceText}` : referenceText;
		const parts: AiChatMessagePart[] = message.text.trim()
			? [{ type: 'text', text: message.text }, ...referenceParts]
			: referenceParts;
		return { role, content, parts };
	}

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

/**
 * ZP-2026-0159 D: bounded text references for image attachments on
 * text-only chat routes. Each attachment keeps its saved session identity;
 * the host resolves ownership before any read.
 */
export function createAiAttachmentReferenceParts(
	attachments: readonly ConversationMessageAttachment[] | undefined,
): AiChatMessagePart[] {
	if (!attachments || attachments.length === 0) {
		return [];
	}
	const references = attachments
		.filter((attachment) => attachment.kind === 'image' && attachment.sessionId && attachment.id)
		.map((attachment) => {
			const dimensions = attachment.width && attachment.height
				? `${attachment.width}x${attachment.height}`
				: 'unknown';
			return `[图片附件 ${attachment.displayName}（${dimensions}）: zpet-attachment:${attachment.sessionId}/${attachment.id}]`;
		});
	if (references.length === 0) {
		return [];
	}
	return [{
		type: 'text',
		text: `${references.join('\n')}\n当前聊天模型无法直接查看图片。需要图片内容时，用 analyze_image 工具读取对应 zpet-attachment 引用并回答。`,
	}];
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
