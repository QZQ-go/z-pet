import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiPetActionSuggestedEvent } from "../ai/ai-chat-events";
import { createAiChatTraceStore } from "./pet-chat-observability";
import type { AiChatPresenceFeedbackSignal } from "./pet-chat-presence-feedback-router";
import { createPetChatCompanionRuntimeBridge } from "./pet-chat-companion-stage-runtime-bridge";
import { PET_CHAT_THINKING_MIN_VISIBLE_MS } from "./pet-chat-thinking-presence-visibility";
import type { PetRuntimeTriggerBindings } from "../runtime/pet-runtime-contract";

function createTriggerBindings(): PetRuntimeTriggerBindings {
	return {
		"pet-click.head": null,
		"pet-click.body": null,
		"context-menu.feedback": null,
		"scheduler.free-activity": null,
		"ai.action.expression": {
			actionGroupId: "expression-group",
			actionToken: "expression",
		},
		"ai.action.expression-singing": null,
		"ai.action.expression-crying": null,
		"ai.action.expression-angry": null,
		"ai.action.expression-happy": null,
		"ai.action.expression-sleepy": null,
		"ai.action.expression-smug": null,
		"ai.action.expression-confused": null,
		"ai.expression.happy": null,
		"ai.expression.shy": null,
		"ai.presence.thinking": {
			actionGroupId: "thinking-group",
			actionToken: "feedback-thinking",
		},
		"ai.presence.working": {
			actionGroupId: "working-group",
			actionToken: "working",
		},
	};
}

function createTraceStore() {
	let traceEventId = 0;
	return createAiChatTraceStore({
		createId: () => `trace-event-${++traceEventId}`,
		now: () => new Date("2026-06-02T00:00:00.000Z"),
	});
}

describe("pet-chat-companion-stage-runtime-bridge", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("dispatches thinking presence directly to the embedded runtime", async () => {
		const traceStore = createTraceStore();
		const dispatchRuntimeCommand = vi.fn(async () => ({
			status: "accepted" as const,
			mode: "feedback-thinking" as const,
			actionToken: "feedback-thinking" as const,
			actionGroupId: "thinking-group",
			snapshot: {
				mode: "feedback-thinking" as const,
				visualSlot: "feedback-thinking" as const,
				actionToken: "feedback-thinking" as const,
				actionGroupId: "thinking-group",
				assetKey: "feedback-thinking",
				assetSrcKind: "system" as const,
				updatedAt: "2026-06-02T00:00:00.000Z",
			},
		}));
		const bridge = createPetChatCompanionRuntimeBridge({
			getAvailableActionTokens: () => ["feedback-thinking"],
			getTriggerBindings: createTriggerBindings,
			dispatchRuntimeCommand,
			traceStore,
		});
		const signal: AiChatPresenceFeedbackSignal = {
			type: "presence-started",
			slot: "thinking",
			conversationId: "conversation-1",
			messageId: "reply-1",
		};

		await expect(bridge.dispatchPresenceFeedback(signal)).resolves.toBe("handled");

		expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
			presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
			type: "play-action-group",
			actionGroupId: "thinking-group",
			actionToken: "feedback-thinking",
		});
		expect(traceStore.listRecent()).toEqual([
			expect.objectContaining({
				sourceWindow: "chat",
				step: "adapter-dispatch",
				result: "ok",
				payloadSummary: expect.objectContaining({
					targetWindow: "pet-chat",
					status: "accepted",
				}),
			}),
			expect.objectContaining({
				sourceWindow: "chat",
				step: "runtime-command",
				result: "ok",
				payloadSummary: expect.objectContaining({
					targetWindow: "pet-chat",
					actionToken: "feedback-thinking",
				}),
			}),
		]);
	});

	it("consumes a disabled stage presence without falling back to another surface", async () => {
		const dispatchRuntimeCommand = vi.fn();
		const bridge = createPetChatCompanionRuntimeBridge({
			getAvailableActionTokens: () => ["feedback-thinking"],
			getTriggerBindings: () => ({
				...createTriggerBindings(),
				"ai.presence.thinking": null,
			}),
			dispatchRuntimeCommand,
		});

		await expect(bridge.dispatchPresenceFeedback({
			type: "presence-started",
			slot: "thinking",
			conversationId: "conversation-1",
			messageId: "reply-1",
		})).resolves.toBe("handled");
		expect(dispatchRuntimeCommand).not.toHaveBeenCalled();
	});

	it("keeps runtime presence leases separate for retried turns", async () => {
		const dispatchRuntimeCommand = vi.fn(async () => ({
			status: "accepted" as const,
			mode: "idle" as const,
			actionToken: "feedback-thinking" as const,
			actionGroupId: "thinking-group",
			snapshot: {
				mode: "idle" as const,
				visualSlot: "idle" as const,
				assetKey: "idle",
				assetSrcKind: "system" as const,
				updatedAt: "2026-06-02T00:00:00.000Z",
			},
		}));
		const bridge = createPetChatCompanionRuntimeBridge({
			getAvailableActionTokens: () => ["feedback-thinking"],
			getTriggerBindings: createTriggerBindings,
			dispatchRuntimeCommand,
		});
		const start: AiChatPresenceFeedbackSignal = {
			type: "presence-started",
			slot: "thinking",
			conversationId: "conversation-1",
			messageId: "reply-1",
			turnId: "turn-2",
		};

		await bridge.dispatchPresenceFeedback(start);
		await bridge.dispatchPresenceFeedback({ ...start, type: "presence-ended", reason: "cancelled" });

		expect(dispatchRuntimeCommand).toHaveBeenNthCalledWith(1, expect.objectContaining({
			presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "turn-2", "thinking"]),
		}));
		expect(dispatchRuntimeCommand).toHaveBeenNthCalledWith(2, expect.objectContaining({
			presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "turn-2", "thinking"]),
		}));
	});

	it("keeps accepted thinking presence visible for a minimum duration before stopping", async () => {
		vi.useFakeTimers();
		const dispatchRuntimeCommand = vi.fn(async (command) => {
			if (command.type === "play-action-group") {
				return {
					status: "accepted" as const,
					mode: "feedback-thinking" as const,
					actionToken: "feedback-thinking" as const,
					actionGroupId: "thinking-group",
					snapshot: {
						mode: "feedback-thinking" as const,
						visualSlot: "feedback-thinking" as const,
						actionToken: "feedback-thinking" as const,
						actionGroupId: "thinking-group",
						assetKey: "feedback-thinking",
						assetSrcKind: "system" as const,
						updatedAt: "2026-06-02T00:00:00.000Z",
					},
				};
			}

			return {
				status: "accepted" as const,
				mode: "idle" as const,
				actionToken: "feedback-thinking" as const,
				actionGroupId: "thinking-group",
				snapshot: {
					mode: "idle" as const,
					visualSlot: "idle" as const,
					assetKey: "idle",
					assetSrcKind: "system" as const,
					updatedAt: "2026-06-02T00:00:00.000Z",
				},
			};
		});
		const bridge = createPetChatCompanionRuntimeBridge({
			getAvailableActionTokens: () => ["feedback-thinking"],
			getTriggerBindings: createTriggerBindings,
			dispatchRuntimeCommand,
		});

		await expect(bridge.dispatchPresenceFeedback({
			type: "presence-started",
			slot: "thinking",
			conversationId: "conversation-1",
			messageId: "reply-1",
		})).resolves.toBe("handled");
		await vi.advanceTimersByTimeAsync(100);
		await expect(bridge.dispatchPresenceFeedback({
			type: "presence-ended",
			slot: "thinking",
			conversationId: "conversation-1",
			messageId: "reply-1",
			reason: "first-text-delta",
		})).resolves.toBe("handled");

		expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(PET_CHAT_THINKING_MIN_VISIBLE_MS - 101);
		expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(dispatchRuntimeCommand).toHaveBeenCalledTimes(2);
		expect(dispatchRuntimeCommand).toHaveBeenLastCalledWith({
			presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
			type: "stop-action-group",
			actionGroupId: "thinking-group",
			actionToken: "feedback-thinking",
		});
	});

	it("stops thinking presence directly in the embedded runtime", async () => {
		const traceStore = createTraceStore();
		const dispatchRuntimeCommand = vi.fn(async () => ({
			status: "accepted" as const,
			mode: "idle" as const,
			actionToken: "feedback-thinking" as const,
			actionGroupId: "thinking-group",
			snapshot: {
				mode: "idle" as const,
				visualSlot: "idle" as const,
				assetKey: "idle",
				assetSrcKind: "system" as const,
				updatedAt: "2026-06-02T00:00:00.000Z",
			},
		}));
		const bridge = createPetChatCompanionRuntimeBridge({
			getAvailableActionTokens: () => ["feedback-thinking"],
			getTriggerBindings: createTriggerBindings,
			dispatchRuntimeCommand,
			traceStore,
		});
		const signal: AiChatPresenceFeedbackSignal = {
			type: "presence-ended",
			slot: "thinking",
			conversationId: "conversation-1",
			messageId: "reply-1",
			reason: "first-text-delta",
		};

		await expect(bridge.dispatchPresenceFeedback(signal)).resolves.toBe("handled");

		expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
			presenceLeaseId: JSON.stringify(["conversation-1", "reply-1", "thinking"]),
			type: "stop-action-group",
			actionGroupId: "thinking-group",
			actionToken: "feedback-thinking",
		});
		expect(traceStore.listRecent()).toEqual([
			expect.objectContaining({
				sourceWindow: "chat",
				step: "adapter-dispatch",
				result: "ok",
				payloadSummary: expect.objectContaining({
					targetWindow: "pet-chat",
					status: "accepted",
				}),
			}),
			expect.objectContaining({
				sourceWindow: "chat",
				step: "runtime-command",
				result: "ok",
				payloadSummary: expect.objectContaining({
					targetWindow: "pet-chat",
					mode: "idle",
					actionToken: "feedback-thinking",
				}),
			}),
		]);
	});

	it("dispatches action suggestions directly to the embedded runtime", async () => {
		const dispatchRuntimeCommand = vi.fn(async () => ({
			status: "accepted" as const,
			mode: "expression" as const,
			actionToken: "expression" as const,
			snapshot: {
				mode: "expression" as const,
				visualSlot: "expression" as const,
				actionToken: "expression" as const,
				assetKey: "expression",
				assetSrcKind: "system" as const,
				updatedAt: "2026-06-02T00:00:00.000Z",
			},
		}));
		const bridge = createPetChatCompanionRuntimeBridge({
			getAvailableActionTokens: () => ["expression"],
			getTriggerBindings: createTriggerBindings,
			dispatchRuntimeCommand,
		});
		const event: AiPetActionSuggestedEvent = {
			type: "pet-action-suggested",
			conversationId: "conversation-1",
			intent: {
				schemaVersion: 1,
				conversationId: "conversation-1",
				suiteId: "suite-1",
				source: "classifier",
				reason: "assistant-reply",
				actionToken: "expression",
				confidence: 0.8,
			},
		};

		await expect(bridge.dispatchActionSuggested(event)).resolves.toBe("handled");

		expect(dispatchRuntimeCommand).toHaveBeenCalledWith({
			type: "play-action-group",
			actionGroupId: "expression-group",
			actionToken: "expression",
		});
	});
});
