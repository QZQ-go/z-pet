import { describe, expect, it } from "vitest";

import fixtures from "../../contracts/diagnostics-redaction-fixtures.v1.json";
import { createLocalDiagnosticStore } from "./local-diagnostics";
import type { LocalDiagnosticPayload } from "./local-diagnostics";

// The store applies the full renderer-side redaction pipeline; routing the
// shared fixtures through it keeps TS and Rust asserting the same contract.
function sanitizeThroughStore(input: {
	message: string;
	payload?: LocalDiagnosticPayload;
}): { message: string; payloadJson: string } {
	const store = createLocalDiagnosticStore({
		createId: () => "fixture-event",
		now: () => new Date("2026-11-03T00:00:00.000Z"),
	});
	const event = store.append({
		source: "renderer",
		surface: "console",
		category: "redaction-fixture",
		severity: "warn",
		message: input.message,
		payload: input.payload,
	});

	return {
		message: event.message,
		payloadJson: JSON.stringify(event.payload ?? {}),
	};
}

describe("shared diagnostics redaction fixtures (TS)", () => {
	for (const testCase of fixtures.textCases) {
		it(`text: ${testCase.id}`, () => {
			const { message } = sanitizeThroughStore({ message: testCase.text });

			for (const forbidden of testCase.mustNotContain) {
				expect(message).not.toContain(forbidden);
			}
			for (const required of testCase.mustContain ?? []) {
				expect(message).toContain(required);
			}
			if (typeof testCase.maxUtf16Units === "number") {
				expect(message.length).toBeLessThanOrEqual(testCase.maxUtf16Units);
				// Truncation must never split surrogate pairs.
				expect(() => encodeURIComponent(message)).not.toThrow();
			}
		});
	}

	for (const testCase of fixtures.scalarPayloadCases) {
		it(`scalar payload: ${testCase.id}`, () => {
			const payload = testCase.payload as unknown as LocalDiagnosticPayload;
			const { payloadJson } = sanitizeThroughStore({
				message: "payload fixture",
				payload,
			});

			for (const forbidden of testCase.mustNotContain) {
				expect(payloadJson).not.toContain(forbidden);
			}
			for (const required of testCase.mustContain ?? []) {
				expect(payloadJson).toContain(required);
			}
		});
	}
});
