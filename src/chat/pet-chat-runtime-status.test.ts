import { describe, expect, it } from "vitest";
import {
	getDemoModeRuntimeStatus,
	getEmotionRuntimeStatus,
	getErrorRuntimeStatus,
	getIdleRuntimeStatus,
	getPetActionIntentLabel,
	getPetActionRuntimeStatus,
	getStreamingRuntimeStatus,
	shouldResetRuntimeStatusAfterReply,
} from "./pet-chat-runtime-status";

describe("pet-chat-runtime-status", () => {
	it("describes idle runtime states from responder and route capability", () => {
		expect(getIdleRuntimeStatus({
			hasResponder: false,
			routeCapability: "pet-actions",
		})).toMatchObject({
			kind: "mock",
			label: "本地模拟",
		});

		expect(getIdleRuntimeStatus({
			hasResponder: true,
			routeCapability: "text-only",
		})).toMatchObject({
			kind: "text-only",
			label: "仅文本聊天",
		});

		expect(getIdleRuntimeStatus({
			hasResponder: true,
			routeCapability: "pet-actions",
		})).toMatchObject({
			kind: "connected",
			label: "AI 连接",
		});
	});

	it("describes failed, emotion, and action runtime events", () => {
		expect(getErrorRuntimeStatus("provider-unavailable")).toEqual({
			kind: "error",
			label: "连接需要处理",
			detail: "现在暂时连不上 AI 服务，稍后再试一次吧。",
		});
		expect(getEmotionRuntimeStatus("shy")).toEqual({
			kind: "emotion",
			label: "收到情绪建议",
			detail: "模型建议桌宠表现为害羞。",
		});

		const actionEvent = {
			type: "pet-action-suggested",
			conversationId: "session-1",
			intent: {
				schemaVersion: 1,
				conversationId: "session-1",
				suiteId: "suite-1",
				source: "llm-tool-call",
				reason: "assistant-reply",
				actionToken: "wave",
			},
		} as const;
		expect(getPetActionIntentLabel(actionEvent)).toBe("wave");
		expect(getPetActionRuntimeStatus(actionEvent)).toEqual({
			kind: "action",
			label: "收到动作建议",
			detail: "动作建议已交给聊天桌宠舞台处理：wave。",
		});
		expect(getPetActionRuntimeStatus({
			...actionEvent,
			intent: { ...actionEvent.intent, actionToken: 'free-activity' },
		})).toMatchObject({
			detail: expect.stringContaining('随机自由活动'),
		});
	});

	it("marks offline demo mode distinctly from mock preview and real connections", () => {
		expect(getIdleRuntimeStatus({
			hasResponder: false,
			routeCapability: "pet-actions",
			demoMode: true,
		})).toEqual(getDemoModeRuntimeStatus());
		expect(getDemoModeRuntimeStatus()).toMatchObject({
			kind: "demo",
			label: "演示模式",
		});
		expect(getDemoModeRuntimeStatus().detail).toContain("未连接真实模型");
		// 演示不是瞬态回复状态；完成后保持演示标记。
		expect(shouldResetRuntimeStatusAfterReply(getDemoModeRuntimeStatus())).toBe(false);
	});

	it("resets transient reply states only", () => {
		expect(shouldResetRuntimeStatusAfterReply(getStreamingRuntimeStatus())).toBe(true);
		expect(shouldResetRuntimeStatusAfterReply(getErrorRuntimeStatus("unknown"))).toBe(false);
		expect(shouldResetRuntimeStatusAfterReply(getEmotionRuntimeStatus("happy"))).toBe(false);
	});
});
