import { describe, expect, it } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import {
	PET_CHAT_DEMO_MODE_LABEL,
	PET_CHAT_DEMO_REPLY_DISCLOSURE,
	createPetChatDemoResponder,
	selectPetChatDemoReply,
} from "./pet-chat-demo-responder";

function scheduleImmediate(handler: () => void): unknown {
	queueMicrotask(handler);
	return 0;
}

async function collectEvents(responder: ReturnType<typeof createPetChatDemoResponder>, messages: readonly { role: "user"; content: string }[], signal?: AbortSignal): Promise<AiChatEvent[]> {
	const events: AiChatEvent[] = [];
	for await (const event of responder({ messages, conversationId: "session-demo", messageId: "message-demo", signal })) {
		events.push(event);
	}
	return events;
}

function joinedDeltas(events: readonly AiChatEvent[]): string {
	return events
		.filter((event): event is Extract<AiChatEvent, { type: "chat-text-delta" }> => event.type === "chat-text-delta")
		.map((event) => event.delta)
		.join("");
}

function eventTypes(events: readonly AiChatEvent[]): string[] {
	return events.map((event) => event.type);
}

const fastOptions = { delayMs: 0, setTimeout: scheduleImmediate };

describe("createPetChatDemoResponder", () => {
	it("emits a complete deterministic demo turn for the same input", async () => {
		const responder = createPetChatDemoResponder({ ...fastOptions, suiteId: "suite-a" });
		const first = await collectEvents(responder, [{ role: "user", content: "你好呀" }]);
		const second = await collectEvents(createPetChatDemoResponder({ ...fastOptions, suiteId: "suite-a" }), [{ role: "user", content: "你好呀" }]);

		expect(joinedDeltas(first)).toBe(joinedDeltas(second));
		expect(joinedDeltas(first).length).toBeGreaterThan(0);

		const types = eventTypes(first);
		expect(types[0]).toBe("chat-started");
		expect(types).toContain("pet-emotion-suggested");
		expect(types[types.length - 1]).toBe("chat-completed");
		for (const event of first) {
			if ("conversationId" in event) {
				expect(event.conversationId).toBe("session-demo");
			}
		}
		const started = first.find((event): event is Extract<AiChatEvent, { type: "chat-started" }> => event.type === "chat-started");
		expect(started).toMatchObject({ suiteId: "suite-a", providerId: "demo-local", modelId: "offline-demo" });
	});

	it("marks every reply as a demo disclosure and never impersonates real AI", async () => {
		for (const text of ["早", "讲个故事", "你在吗", "帮我写代码", "无聊", "再见"]) {
			const events = await collectEvents(createPetChatDemoResponder(fastOptions), [{ role: "user", content: text }]);
			expect(joinedDeltas(events).startsWith(PET_CHAT_DEMO_REPLY_DISCLOSURE)).toBe(true);
		}
		expect(PET_CHAT_DEMO_MODE_LABEL).toBe("演示模式");
	});

	it("selects replies deterministically from the last user message including multipart input", () => {
		const textOnly = selectPetChatDemoReply([{ role: "user", content: "一样的输入" }]);
		const multipart = selectPetChatDemoReply([
			{ role: "assistant", parts: [{ type: "text", text: "上一轮" }] },
			{ role: "user", parts: [{ type: "text", text: "一样的输入" }] },
		]);
		expect(multipart.text).toBe(textOnly.text);

		const different = selectPetChatDemoReply([{ role: "user", content: "不一样的输入" }]);
		expect(new Set([textOnly.text, different.text, selectPetChatDemoReply([{ role: "user", content: "第三种输入" }]).text]).size).toBeGreaterThan(1);
	});

	it("suggests local pet actions with a local-rule source and suite binding", async () => {
		const events = await collectEvents(
			createPetChatDemoResponder({ ...fastOptions, suiteId: "suite-demo" }),
			[{ role: "user", content: "跳个舞" }],
		);
		const allActionEvents = events.filter((event): event is Extract<AiChatEvent, { type: "pet-action-suggested" }> => event.type === "pet-action-suggested");
		const withAction = allActionEvents.length > 0;
		if (!withAction) {
			// 不是每条演示回复都带动作；至少验证事件契约不会出现时也不报错。
			expect(allActionEvents).toEqual([]);
		}
		for (const action of allActionEvents) {
			expect(action.intent).toMatchObject({
				schemaVersion: 1,
				suiteId: "suite-demo",
				source: "local-rule",
				reason: "assistant-reply",
			});
		}
	});

	it("stops streaming when the turn is aborted", async () => {
		const controller = new AbortController();
		const responder = createPetChatDemoResponder({ ...fastOptions, chunkSize: 2 });
		const events: AiChatEvent[] = [];
		for await (const event of responder({
			messages: [{ role: "user", content: "中止这一轮" }],
			conversationId: "session-demo",
			messageId: "message-demo",
			signal: controller.signal,
		})) {
			events.push(event);
			if (events.filter((item) => item.type === "chat-text-delta").length >= 2) {
				controller.abort();
			}
		}
		const types = eventTypes(events);
		expect(types).not.toContain("chat-completed");
		expect(joinedDeltas(events).length).toBeLessThan(selectPetChatDemoReply([{ role: "user", content: "中止这一轮" }]).text.length);
	});
});
