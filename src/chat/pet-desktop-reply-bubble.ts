/// <reference lib="es2022.intl" />
/**
 * ZP-2026-0076 Wave 3: desktop reply bubble controller.
 *
 * Pure state machine for the transient desktop reply bubble. It consumes
 * already-settled turns (never live streams), dedups by stable message
 * identity, expires single previews and
 * remembers nothing across restarts — the chat history stays the only
 * durable record. Quick speech ends after its last measured segment.
 */
export const PET_REPLY_BUBBLE_TTL_MS = 5_000;
export const PET_REPLY_BUBBLE_SHOWN_HISTORY_LIMIT = 32;
const PET_REPLY_BUBBLE_SUMMARY_MAX_LENGTH = 120;

/** Which window settled the turn; the host keeps quick reply expression pairing to quick turns only (ZP-2026-0194). */
export type PetDesktopReplyBubbleOrigin = 'quick-input' | 'full-chat';

type PetReplyOutcome = 'completed' | 'failed' | 'cancelled';

export interface PetDesktopReplyBubblePayload {
	sessionId: string;
	userMessageId: string;
	assistantMessageId: string | undefined;
	outcome: PetReplyOutcome;
	suiteId: string | undefined;
	summaryText: string | undefined;
	replyTruncated?: boolean;
	settledAt: number;
}

const OUTCOME_STATUS_LABELS: Record<PetReplyOutcome, string> = {
	completed: '回复',
	failed: '没答上来',
	cancelled: '已停下',
};

export interface PetDesktopReplyBubble {
	sessionId: string;
	userMessageId: string;
	assistantMessageId: string | undefined;
	outcome: PetReplyOutcome;
	statusLabel: string;
	summary: string;
	truncated?: boolean;
	suiteId: string | undefined;
	settledAt: number;
	/** Single previews expire on a deadline. Speech has a separate, pausable clock. */
	expiresAt?: number;
	speech?: { text: string; durationMs: number };
	origin: PetDesktopReplyBubbleOrigin;
}

export interface CreatePetDesktopReplyBubbleControllerOptions {
	ttlMs?: number;
	getTtlMs?: () => number;
	shownHistoryLimit?: number;
	now?: () => number;
	setTimeout?: (handler: () => void, timeout: number) => unknown;
	clearTimeout?: (handle: unknown) => void;
	onBubbleShown?: (bubble: PetDesktopReplyBubble) => void;
	onBubbleReplaced?: (bubble: PetDesktopReplyBubble) => void;
	onBubbleDismissed?: (bubble: PetDesktopReplyBubble, reason: 'expired' | 'dismissed' | 'superseded' | 'disposed') => void;
	onOpenChat?: (target: { suiteId?: string; sessionId: string; messageId: string | undefined }) => void;
}

export interface PetDesktopReplyBubbleController {
	/** Returns the bubble when the settled event produced a new one, otherwise undefined (duplicate). */
	offer(payload: PetDesktopReplyBubblePayload, origin?: PetDesktopReplyBubbleOrigin): PetDesktopReplyBubble | undefined;
	dismiss(): void;
	setReading(reading: boolean): void;
	openActive(): void;
	getActive(): PetDesktopReplyBubble | undefined;
	dispose(): void;
}

function bubbleKey(payload: PetDesktopReplyBubblePayload): string {
	const messageId = payload.assistantMessageId ?? `${payload.userMessageId}:${payload.outcome}`;
	return `${payload.suiteId}\u0000${payload.sessionId}\u0000${messageId}`;
}

/**
 * Strip common Markdown structure so the bubble stays a readable one-liner:
 * code fences, inline code, images, links, headings and list markers.
 */
function replyPreview(raw: string | undefined) {
	if (!raw) {
		return undefined;
	}
	const normalized = raw
		.replace(/```[\s\S]*?```/g, '（代码）')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/!\[[^\]]*\]\([^)]*\)/g, '（图片）')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/^\s*[-*+]\s+/gm, '')
		.replace(/^\s*>\s?/gm, '')
		.replace(/\*\*([^*]+)\*\*/g, '$1')
		.replace(/\*([^*]+)\*/g, '$1')
		.replace(/\s+/g, ' ')
		.trim();
	if (!normalized) return undefined;
	const segments = new Intl.Segmenter().segment(normalized);
	let count = 0;
	for (const { index } of segments) {
		if (++count > PET_REPLY_BUBBLE_SUMMARY_MAX_LENGTH) {
			return { summary: normalized.slice(0, index) + '…', truncated: true };
		}
	}
	return { summary: normalized, truncated: false };
}

export function summarizeReplyBubbleText(raw: string | undefined): string | undefined {
	return replyPreview(raw)?.summary;
}

export function createPetDesktopReplyBubbleController({
	ttlMs = PET_REPLY_BUBBLE_TTL_MS,
	getTtlMs,
	shownHistoryLimit = PET_REPLY_BUBBLE_SHOWN_HISTORY_LIMIT,
	now = Date.now,
	setTimeout: scheduleTimeout = (handler, timeout) => window.setTimeout(handler, timeout),
	clearTimeout: cancelTimeout = (handle) => window.clearTimeout(handle as ReturnType<typeof setTimeout>),
	onBubbleShown,
	onBubbleReplaced,
	onBubbleDismissed,
	onOpenChat,
}: CreatePetDesktopReplyBubbleControllerOptions = {}): PetDesktopReplyBubbleController {
	const shownKeys: string[] = [];
	let active: PetDesktopReplyBubble | undefined;
	let expiryHandle: unknown;
	let pausedAt: number | undefined;
	let disposed = false;

	function clearExpiry(): void {
		if (expiryHandle !== undefined) {
			cancelTimeout(expiryHandle);
			expiryHandle = undefined;
		}
	}

	function dismissActive(reason: Parameters<NonNullable<CreatePetDesktopReplyBubbleControllerOptions['onBubbleDismissed']>>[1]): void {
		const bubble = active;
		if (!bubble) return;
		clearExpiry();
		pausedAt = undefined;
		active = undefined;
		onBubbleDismissed?.(bubble, reason);
	}

	function scheduleExpiry(bubble: PetDesktopReplyBubble): void {
		if (bubble.expiresAt === undefined) return;
		expiryHandle = scheduleTimeout(() => {
			if (active !== bubble || pausedAt !== undefined) return;
			expiryHandle = undefined;
			dismissActive('expired');
		}, Math.max(0, bubble.expiresAt - now()));
	}

	function offer(payload: PetDesktopReplyBubblePayload, origin: PetDesktopReplyBubbleOrigin = 'quick-input'): PetDesktopReplyBubble | undefined {
		if (disposed || !isFinite(payload.settledAt)) {
			return undefined;
		}

		const key = bubbleKey(payload);
		if (shownKeys.includes(key)) {
			// Multi-window duplicate delivery must never replay a bubble.
			return undefined;
		}
		shownKeys.push(key);
		if (shownKeys.length > shownHistoryLimit) {
			shownKeys.splice(0, shownKeys.length - shownHistoryLimit);
		}

		const durationMs = resolveTtlMs();
		const speech = origin === 'quick-input' && payload.outcome === 'completed'
			? { text: payload.summaryText ?? '', durationMs }
			: undefined;
		const preview = !speech && payload.outcome === 'completed' ? replyPreview(payload.summaryText) : undefined;
		const hadActive = Boolean(active);
		if (active) {
			dismissActive('superseded');
		}

		const bubble: PetDesktopReplyBubble = {
			sessionId: payload.sessionId,
			userMessageId: payload.userMessageId,
			assistantMessageId: payload.assistantMessageId,
			outcome: payload.outcome,
			statusLabel: OUTCOME_STATUS_LABELS[payload.outcome],
			summary: preview?.summary ?? '',
			truncated: payload.replyTruncated || preview?.truncated || false,
			suiteId: payload.suiteId,
			settledAt: payload.settledAt,
			...(speech ? { speech } : { expiresAt: payload.settledAt + durationMs }),
			origin,
		};
		active = bubble;

		scheduleExpiry(bubble);

		if (hadActive) {
			onBubbleReplaced?.(bubble);
		} else {
			onBubbleShown?.(bubble);
		}
		return bubble;
	}

	function resolveTtlMs(): number {
		const candidate = getTtlMs?.() ?? ttlMs;
		return Number.isFinite(candidate) && candidate >= 0
			? candidate
			: PET_REPLY_BUBBLE_TTL_MS;
	}

	return {
		offer,
		dismiss: () => dismissActive('dismissed'),
		setReading(reading) {
			if (active?.expiresAt === undefined || reading === (pausedAt !== undefined)) return;
			if (pausedAt === undefined) {
				pausedAt = now();
				clearExpiry();
			} else {
				active.expiresAt += Math.max(0, now() - pausedAt);
				pausedAt = undefined;
				scheduleExpiry(active);
			}
		},
		openActive() {
			const bubble = active;
			if (!bubble) return;
			onOpenChat?.({ suiteId: bubble.suiteId, sessionId: bubble.sessionId, messageId: bubble.assistantMessageId ?? bubble.userMessageId });
		},
		getActive: () => active,
		dispose() {
			dismissActive('disposed');
			disposed = true;
		},
	};
}
