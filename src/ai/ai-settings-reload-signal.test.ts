import { describe, expect, it, vi } from "vitest";

import {
	AI_SETTINGS_RELOAD_REQUEST_EVENT,
	listenForAiSettingsReloadRequests,
	type AiSettingsReloadListener,
} from "./ai-settings-reload-signal";

function createListeningHarness() {
	let handler: (() => void) | undefined;
	const stop = vi.fn();
	const listen: AiSettingsReloadListener = async (event, nextHandler) => {
		expect(event).toBe(AI_SETTINGS_RELOAD_REQUEST_EVENT);
		handler = nextHandler;
		return stop;
	};

	return { listen, stop, emit: () => handler?.() };
}

describe("AI settings reload signal (ZP-2026-0139)", () => {
	it("keeps the event name in sync with the Rust single-instance flag handler", () => {
		// 契约：src-tauri/src/platform/single_instance.rs 广播同名事件。
		expect(AI_SETTINGS_RELOAD_REQUEST_EVENT).toBe("ai-settings-reload-requested");
	});

	it("refreshes the store when the running instance receives a reload request", async () => {
		const refresh = vi.fn(async () => undefined);
		const harness = createListeningHarness();

		const unsubscribe = await listenForAiSettingsReloadRequests({ refresh }, { listen: harness.listen });
		harness.emit();

		await vi.waitFor(() => {
			expect(refresh).toHaveBeenCalledTimes(1);
		});

		unsubscribe();
		expect(harness.stop).toHaveBeenCalledTimes(1);
	});

	it("reports a failed refresh without rejecting the caller", async () => {
		const onError = vi.fn();
		const harness = createListeningHarness();
		await listenForAiSettingsReloadRequests(
			{ refresh: async () => { throw new Error("canonical unavailable"); } },
			{ listen: harness.listen, onError },
		);

		harness.emit();

		await vi.waitFor(() => {
			expect(onError).toHaveBeenCalledTimes(1);
		});
	});

	it("stays quiet when the event bus is unavailable", async () => {
		const onError = vi.fn();
		const unsubscribe = await listenForAiSettingsReloadRequests(
			{ refresh: async () => undefined },
			{
				listen: async () => {
					throw new Error("no event bus");
				},
				onError,
			},
		);

		expect(onError).toHaveBeenCalledTimes(1);
		expect(unsubscribe()).toBeUndefined();
	});
});
