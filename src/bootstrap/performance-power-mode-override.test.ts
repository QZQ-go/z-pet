// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

import {
	readPerformancePowerModeOverride,
	sanitizePerformancePowerModeOverride,
} from "./performance-power-mode-override";

describe("performance power mode override bootstrap", () => {
	afterEach(() => {
		vi.resetAllMocks();
		vi.unstubAllGlobals();
	});

	it("sanitizes supported override values", () => {
		expect(sanitizePerformancePowerModeOverride("low-power")).toBe(
			"low-power",
		);
		expect(sanitizePerformancePowerModeOverride("default")).toBeUndefined();
		expect(sanitizePerformancePowerModeOverride(null)).toBeUndefined();
	});

	it("reads the low-power override from the Tauri command", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		invokeMock.mockResolvedValue("low-power");

		await expect(readPerformancePowerModeOverride()).resolves.toBe(
			"low-power",
		);
		expect(invokeMock).toHaveBeenCalledWith(
			"read_performance_power_mode_override",
		);
	});

	it("ignores unknown Tauri command values", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		invokeMock.mockResolvedValue("default");

		await expect(readPerformancePowerModeOverride()).resolves.toBeUndefined();
	});

	it("does not invoke the Tauri command outside Tauri", async () => {
		await expect(readPerformancePowerModeOverride()).resolves.toBeUndefined();
		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("ignores Tauri command failures", async () => {
		vi.stubGlobal("__TAURI_INTERNALS__", {});
		invokeMock.mockRejectedValue(new Error("unavailable"));

		await expect(readPerformancePowerModeOverride()).resolves.toBeUndefined();
	});
});
