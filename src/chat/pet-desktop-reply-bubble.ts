/**
 * ZP-2026-0076 Wave 3: desktop reply bubble controller.
 *
 * Pure state machine for the transient desktop reply bubble. It consumes
 * already-settled turns (never live streams), dedups by stable message
 * identity, keeps a bounded readable summary, expires automatically and
 * remembers nothing across restarts — the chat history stays the only
 * durable record. The main window owns visual placement and hit testing.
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
	suiteId: string | undefined;
	settledAt: number;
	expiresAt: number;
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
	onOpenChat?: (target: { sessionId: string; messageId: string | undefined }) => void;
}

export interface PetDesktopReplyBubbleController {
	/** Returns the bubble when the settled event produced a new one, otherwise undefined (duplicate). */
	offer(payload: PetDesktopReplyBubblePayload, origin?: PetDesktopReplyBubbleOrigin): PetDesktopReplyBubble | undefined;
	dismiss(): void;
	openActive(): void;
	getActive(): PetDesktopReplyBubble | undefined;
	dispose(): void;
}

function bubbleKey(payload: PetDesktopReplyBubblePayload): string {
	const messageId = payload.assistantMessageId ?? `${payload.userMessageId}:${payload.outcome}`;
	return `${payload.sessionId}\u0000${messageId}`;
}

/**
 * Strip common Markdown structure so the bubble stays a readable one-liner:
 * code fences, inline code, images, links, headings and list markers.
 */
export function summarizeReplyBubbleText(raw: string | undefined): string | undefined {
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
	return normalized.length > PET_REPLY_BUBBLE_SUMMARY_MAX_LENGTH
		? `${normalized.slice(0, PET_REPLY_BUBBLE_SUMMARY_MAX_LENGTH)}…`
		: normalized;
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
		active = undefined;
		onBubbleDismissed?.(bubble, reason);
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

		const summary = summarizeReplyBubbleText(payload.summaryText);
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
			summary: summary ?? '',
			suiteId: payload.suiteId,
			settledAt: payload.settledAt,
			expiresAt: payload.settledAt + resolveTtlMs(),
			origin,
		};
		active = bubble;

		const remainingMs = Math.max(0, bubble.expiresAt - now());
		clearExpiry();
		expiryHandle = scheduleTimeout(() => {
			expiryHandle = undefined;
			dismissActive('expired');
		}, remainingMs);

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
		openActive() {
			const bubble = active;
			if (!bubble) return;
			onOpenChat?.({ sessionId: bubble.sessionId, messageId: bubble.assistantMessageId ?? bubble.userMessageId });
		},
		getActive: () => active,
		dispose() {
			dismissActive('disposed');
			disposed = true;
		},
	};
}
