import { describe, expect, test } from "vitest";
import { assertIpcPolicyResult } from "./run-ipc-policy-e2e.mjs";

describe("native IPC E2E evidence gate", () => {
	test("rejects a success marker with missing windows, denials or native handoff evidence", () => {
		expect(() => assertIpcPolicyResult({ status: "ipc-policy-passed", labels: [], checks: [] })).toThrow("every formal");
		expect(() => assertIpcPolicyResult({ status: "ipc-policy-failed", error: "untrusted exit succeeded" })).toThrow("Native fixture failed");
		const labels = ["pet-console", "pet-quick-input", "pet-story", "pet-gallery-preview", "pet-lab", "pet-resize-editor", "pet-assistant-space", "pet-chat", "ipc-e2e-untrusted"];
		expect(() => assertIpcPolicyResult({ status: "ipc-policy-passed", labels, checks: [{ id: "main:window-show", ok: true }] })).toThrow("Required native check missing");
		expect(() => assertIpcPolicyResult({ status: "ipc-policy-passed", labels, checks: [{ id: "unknown:exit-denied", ok: false }] })).toThrow("failed checks");
	});
});
