import type { PetDesktopReplyBubblePayload } from "../chat/pet-desktop-reply-bubble";

export function createPetOverlayDemoReplyPayload(
	now = Date.now(),
	suiteId?: string,
	sequence = 0,
): PetDesktopReplyBubblePayload {
	const replyId = `zpet-overlay-demo-${sequence}-${now}`;
	return {
		sessionId: "zpet-overlay-demo-session",
		userMessageId: `${replyId}-user`,
		assistantMessageId: `${replyId}-assistant`,
		outcome: "completed",
		suiteId,
		summaryText: "检查一，拖动角色到工作区边缘，确认按下点始终跟随抓取位置。检查二，等待三行回复气泡显示，再在气泡消失时继续拖动角色。检查三，松开后确认角色落点可保存，空白处点击和滚动仍交给下层窗口。",
		settledAt: now,
	};
}
