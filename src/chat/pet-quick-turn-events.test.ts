// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
	emitPetChatTurnSettled,
	emitPetQuickTurnSettled,
	isPetChatTurnSettledPayload,
	isPetQuickTurnSettledPayload,
	listenToPetChatTurnSettled,
	PET_CHAT_TURN_SETTLED_ACK_EVENT,
	PET_CHAT_TURN_SETTLED_EVENT,
	PET_QUICK_TURN_SETTLED_EVENT,
	PET_QUICK_TURN_SETTLED_ACK_EVENT,
	truncateQuickTurnSummary,
	type PetChatTurnSettledPayload,
	type PetQuickTurnSettledPayload,
} from "./pet-quick-turn-events";
import type { UnlistenFn } from "@tauri-apps/api/event";

/** A settled full chat turn: the same projection, restricted to a successful outcome. */
function chatPayload(overrides: Partial<PetQuickTurnSettledPayload> = {}): PetChatTurnSettledPayload {
	return { ...samplePayload(overrides), outcome: "completed" };
}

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

/** The handler most recently registered through the harness, matching the transport's own registration order. */
function registeredHandler(transport: ReturnType<typeof createTransportHarness>) {
	const calls = transport.listen.mock.calls;
	const handler = calls[calls.length - 1]?.[1] as ((event: { payload: unknown }) => void) | undefined;
	if (!handler) throw new Error("no listener registered");
	return handler;
}

function createAck(transportId: string) {
	return {
		kind: "pet-chat-action-transport-ack",
		version: 1,
		eventName: PET_CHAT_TURN_SETTLED_EVENT,
		transportId,
		sourceWindow: "main",
		targetWindow: "pet-chat",
		status: "received",
		receivedAt: new Date(0).toISOString(),
	};
}

describe("pet full chat turn settled event (ZP-2026-0194)", () => {
	it("emits from the full chat window to the main window with a bounded summary", async () => {
		const transport = createTransportHarness();
		await emitPetChatTurnSettled({ ...samplePayload(), outcome: "completed" }, {
			emit: transport.emit,
			listen: transport.listen,
			ackTimeoutMs: 0,
			now: () => new Date(0),
		});

		expect(transport.emitted).toHaveLength(1);
		expect(transport.emitted[0]!.eventName).toBe(PET_CHAT_TURN_SETTLED_EVENT);
		const envelope = transport.emitted[0]!.payload as Record<string, unknown>;
		expect(envelope["sourceWindow"]).toBe("pet-chat");
		expect(envelope["targetWindow"]).toBe("main");
		expect((envelope["payload"] as PetChatTurnSettledPayload).summaryText).toBe("完成");
		expect(PET_CHAT_TURN_SETTLED_EVENT).not.toBe(PET_QUICK_TURN_SETTLED_EVENT);
	});

	it("delivers once more when the ack is lost and accepts the retry's ack", async () => {
		const transport = createTransportHarness();
		const deliveries: string[] = [];
		const emit = vi.fn(async (eventName: string, payload: unknown) => {
			if (eventName === PET_CHAT_TURN_SETTLED_ACK_EVENT) return;
			const transportId = (payload as { transportId: string }).transportId;
			deliveries.push(transportId);
			if (deliveries.length === 2) registeredHandler(transport)({ payload: createAck(transportId) });
		});

		const result = await emitPetChatTurnSettled(chatPayload(), {
			emit,
			listen: transport.listen,
			ackTimeoutMs: 5,
			createTransportId: (() => {
				let sequence = 0;
				return () => `turn-${++sequence}`;
			})(),
		});

		expect(deliveries).toEqual(["turn-1", "turn-2"]);
		expect(result.ack?.status).toBe("received");
	});

	it("gives up after one retry and never retries a relay rejection", async () => {
		const transport = createTransportHarness();
		const emit = vi.fn(async (eventName: string) => {
			if (eventName === PET_CHAT_TURN_SETTLED_ACK_EVENT) return;
			throw new Error("relay-source-not-allowed");
		});
		await expect(emitPetChatTurnSettled(chatPayload(), { emit, listen: transport.listen, ackTimeoutMs: 5 }))
			.rejects.toThrow("relay-source-not-allowed");
		expect(emit).toHaveBeenCalledTimes(1);

		const silent = vi.fn(async () => undefined);
		await expect(emitPetChatTurnSettled(chatPayload(), { emit: silent, listen: transport.listen, ackTimeoutMs: 5 }))
			.rejects.toThrow("transport-ack-timeout");
		expect(silent).toHaveBeenCalledTimes(2);
	});

	it("accepts the event only from the full chat window and acks back to it", async () => {
		const transport = createTransportHarness();
		const handler = vi.fn();
		await listenToPetChatTurnSettled(handler, {
			emit: transport.emit,
			listen: transport.listen,
			now: () => new Date(0),
		});
		const envelope = (sourceWindow: string, transportId: string) => ({
			kind: "pet-chat-action-transport",
			version: 1,
			eventName: PET_CHAT_TURN_SETTLED_EVENT,
			transportId,
			sourceWindow,
			targetWindow: "main",
			createdAt: new Date(0).toISOString(),
			payload: samplePayload(),
		});

		registeredHandler(transport)({ payload: envelope("pet-quick-input", "forged") });
		registeredHandler(transport)({ payload: envelope("pet-chat", "turn-1") });

		expect(handler).toHaveBeenCalledOnce();
		expect(handler).toHaveBeenCalledWith(samplePayload());
		const acks = transport.emitted.filter((entry) => entry.eventName === PET_CHAT_TURN_SETTLED_ACK_EVENT);
		expect(acks).toHaveLength(1);
		expect(acks[0]!.payload).toMatchObject({ transportId: "turn-1", sourceWindow: "main", targetWindow: "pet-chat", status: "received" });
	});

	it("validates only completed full chat turns", () => {
		expect(isPetChatTurnSettledPayload(samplePayload())).toBe(true);
		expect(isPetChatTurnSettledPayload(samplePayload({ outcome: "failed" }))).toBe(false);
		expect(isPetChatTurnSettledPayload(samplePayload({ outcome: "cancelled" }))).toBe(false);
		expect(isPetChatTurnSettledPayload({ ...samplePayload(), summaryText: 42 })).toBe(false);
		expect(isPetChatTurnSettledPayload(null)).toBe(false);
	});
});
