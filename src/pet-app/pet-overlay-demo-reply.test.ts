import { describe, expect, it } from "vitest";
import { createPetOverlayDemoReplyPayload } from "./pet-overlay-demo-reply";

describe("pet overlay demo reply", () => {
	it("creates a repeatable settled reply for the real desktop bubble surface", () => {
		const first = createPetOverlayDemoReplyPayload(1_800_000_000_000, "suite-a", 1);
		const second = createPetOverlayDemoReplyPayload(1_800_000_000_000, "suite-a", 2);
		expect(first).toEqual({
			sessionId: "zpet-overlay-demo-session",
			userMessageId: "zpet-overlay-demo-1-1800000000000-user",
			assistantMessageId: "zpet-overlay-demo-1-1800000000000-assistant",
			outcome: "completed",
			suiteId: "suite-a",
			summaryText: expect.stringContaining("检查一，拖动角色到工作区边缘"),
			settledAt: 1_800_000_000_000,
		});
		expect(second.userMessageId).not.toBe(first.userMessageId);
		expect(second.assistantMessageId).not.toBe(first.assistantMessageId);
	});
});
