// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
	emitPetQuickTurnSettled,
	isPetQuickTurnSettledPayload,
	PET_QUICK_TURN_SETTLED_EVENT,
	PET_QUICK_TURN_SETTLED_ACK_EVENT,
	truncateQuickTurnSummary,
	type PetQuickTurnSettledPayload,
} from "./pet-quick-turn-events";
import type { UnlistenFn } from "@tauri-apps/api/event";

function createTransportHarness() {
	const emitted: Array<{ eventName: string; payload: unknown }> = [];
	const emit = vi.fn(async (eventName: string, payload: unknown) => {
		emitted.push({ eventName, payload });
	});
	const listen = vi.fn(async (_eventName: string, handler: (event: { payload: unknown }) => void) => {
		(handler as unknown as { __handler: unknown }).__handler = handler;
		return (() => undefined) as UnlistenFn;
	});
	return { emitted, emit, listen };
}

function samplePayload(overrides: Partial<PetQuickTurnSettledPayload> = {}): PetQuickTurnSettledPayload {
	return {
		sessionId: "session-1",
		userMessageId: "message-user",
		assistantMessageId: "message-assistant",
		outcome: "completed",
		suiteId: "suite-a",
		summaryText: "完成",
		settledAt: 1_000,
		...overrides,
	};
}

describe("pet-quick-turn-events", () => {
	it("truncates long summaries to the bounded limit", () => {
		expect(truncateQuickTurnSummary("长".repeat(200))).toHaveLength(121);
		expect(truncateQuickTurnSummary("  短  摘要 ")).toBe("短 摘要");
		expect(truncateQuickTurnSummary(undefined)).toBeUndefined();
	});

	it("emits the settled event with a bounded summary from the quick input window", async () => {
		const transport = createTransportHarness();
		await emitPetQuickTurnSettled(samplePayload({ summaryText: "很".repeat(300) }), {
			emit: transport.emit,
			listen: transport.listen,
			ackTimeoutMs: 0,
			now: () => new Date(0),
		});

		expect(transport.emitted).toHaveLength(1);
		const envelope = transport.emitted[0]!.payload as Record<string, unknown>;
		expect(transport.emitted[0]!.eventName).toBe(PET_QUICK_TURN_SETTLED_EVENT);
		expect(envelope["sourceWindow"]).toBe("pet-quick-input");
		expect(envelope["targetWindow"]).toBe("main");
		const payload = envelope["payload"] as PetQuickTurnSettledPayload;
		expect(payload.summaryText).toHaveLength(121);
		expect(payload.outcome).toBe("completed");
	});

	it("ack event name stays decoupled from the payload event name", () => {
		expect(PET_QUICK_TURN_SETTLED_ACK_EVENT).not.toBe(PET_QUICK_TURN_SETTLED_EVENT);
	});

	it("validates settled payloads defensively", () => {
		expect(isPetQuickTurnSettledPayload(samplePayload())).toBe(true);
		expect(isPetQuickTurnSettledPayload({ ...samplePayload(), outcome: "running" })).toBe(false);
		expect(isPetQuickTurnSettledPayload({ ...samplePayload(), sessionId: 42 })).toBe(false);
		expect(isPetQuickTurnSettledPayload(null)).toBe(false);
		expect(isPetQuickTurnSettledPayload("event")).toBe(false);
	});
});
