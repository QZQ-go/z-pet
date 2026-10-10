import { describe, expect, it } from "vitest";
import {
	createPetChatConnectionIntent,
	isPetChatConnectionIntent,
	parsePetChatConnectionIntent,
	parsePetChatConnectionIntentFromUrl,
	parsePetChatConnectionIntentResult,
} from "./pet-chat-connection-intent";

describe("pet chat connection intent", () => {
	it("keeps connection identity and stable intent identity across a cold-start URL", () => {
		const intent = createPetChatConnectionIntent("account-b", "intent-b");
		expect(parsePetChatConnectionIntentFromUrl(
			"https://chat.local/?connectionIntentId=intent-b&configurationId=account-b",
		)).toEqual(intent);
	});

	it("normalizes payload identifiers and drops unrelated sensitive data", () => {
		expect(parsePetChatConnectionIntent({
			intentId: "  intent-b ",
			configurationId: " account-b ",
			apiKey: "not-part-of-the-contract",
		})).toEqual({ intentId: "intent-b", configurationId: "account-b" });
	});

	it("rejects incomplete, invalid and unbounded boundary payloads", () => {
		for (const payload of [
			undefined,
			null,
			"account-b",
			{ intentId: "", configurationId: "account-b" },
			{ intentId: "intent-b", configurationId: "  " },
			{ intentId: "intent-b", configurationId: "b".repeat(8_193) },
			{ intentId: "b".repeat(129), configurationId: "account-b" },
		]) {
			expect(isPetChatConnectionIntent(payload)).toBe(false);
			expect(parsePetChatConnectionIntent(payload)).toBeUndefined();
		}
		expect(parsePetChatConnectionIntentFromUrl("https://chat.local/?configurationId=account-b")).toBeUndefined();
	});

	it("validates result statuses and complete selections", () => {
		expect(parsePetChatConnectionIntentResult({
			intentId: "intent-b",
			status: "applied",
			selection: { configurationId: "account-b", modelId: "model-b" },
		})).toEqual({
			intentId: "intent-b",
			status: "applied",
			selection: { configurationId: "account-b", modelId: "model-b" },
		});
		expect(parsePetChatConnectionIntentResult({ intentId: "intent-b", status: "pending" })).toBeUndefined();
		expect(parsePetChatConnectionIntentResult({
			intentId: "intent-b",
			status: "applied",
			selection: { configurationId: "account-b" },
		})).toBeUndefined();
	});
});
