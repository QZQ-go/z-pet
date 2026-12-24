// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	PET_RESIZE_STRATEGY_OVERRIDE_STORAGE_KEY,
	resolvePetResizeStrategy,
} from "./resize-strategy";

function enableTauriRuntime(): void {
	Object.defineProperty(window, "__TAURI_INTERNALS__", {
		configurable: true,
		value: {},
	});
}

function mockNavigatorPlatform({
	platform,
	userAgent,
}: {
	platform: string;
	userAgent: string;
}): void {
	vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
	vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
}

function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

describe("pet resize strategy", () => {
	beforeEach(() => {
		vi.stubGlobal("localStorage", createStorageStub());
	});

	afterEach(() => {
		window.localStorage.clear();
		window.history.replaceState(null, "", "/");
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
	});

	it("keeps overlay editing in the main window even with a stored small-window override", () => {
		enableTauriRuntime();
		vi.stubGlobal("__zpetPetWindowMode", "single-display-overlay");
		window.localStorage.setItem(PET_RESIZE_STRATEGY_OVERRIDE_STORAGE_KEY, "slider");
		expect(resolvePetResizeStrategy()).toBe("overlay-corner-handles");
	});

	it("uses the isolated resize editor for the Windows small window", () => {
		enableTauriRuntime();
		mockNavigatorPlatform({
			platform: "Win32",
			userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		});

		expect(resolvePetResizeStrategy()).toBe("isolated-resize-editor");
	});

	it("uses the isolated resize editor for the macOS small window", () => {
		enableTauriRuntime();
		mockNavigatorPlatform({
			platform: "MacIntel",
			userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
		});

		expect(resolvePetResizeStrategy()).toBe("isolated-resize-editor");
	});

	it("keeps browser-only Windows user agents on the corner-handle experiment", () => {
		mockNavigatorPlatform({
			platform: "Win32",
			userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		});

		expect(resolvePetResizeStrategy()).toBe("main-window-corner-handles-experiment");
	});

	it("allows a query override to re-enable the main-window corner-handle experiment", () => {
		enableTauriRuntime();
		mockNavigatorPlatform({
			platform: "MacIntel",
			userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
		});
		window.history.replaceState(
			null,
			"",
			"/?resizeStrategy=main-window-corner-handles-experiment",
		);

		expect(resolvePetResizeStrategy()).toBe("main-window-corner-handles-experiment");
	});

	it("accepts the legacy corner-handle strategy name as an experiment override", () => {
		enableTauriRuntime();
		window.localStorage.setItem(
			PET_RESIZE_STRATEGY_OVERRIDE_STORAGE_KEY,
			"main-window-corner-handles",
		);

		expect(resolvePetResizeStrategy()).toBe("main-window-corner-handles-experiment");
	});

	it("accepts the legacy Windows editor strategy name as the isolated editor override", () => {
		window.localStorage.setItem(
			PET_RESIZE_STRATEGY_OVERRIDE_STORAGE_KEY,
			"windows-resize-editor",
		);

		expect(resolvePetResizeStrategy()).toBe("isolated-resize-editor");
	});
});
