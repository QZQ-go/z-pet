// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { resolvePetResizeStrategy } from "./resize-strategy";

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

describe("pet resize strategy", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
	});

	it("uses the isolated resize editor only for Windows Tauri runtime", () => {
		enableTauriRuntime();
		mockNavigatorPlatform({
			platform: "Win32",
			userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		});

		expect(resolvePetResizeStrategy()).toBe("windows-resize-editor");
	});

	it("keeps macOS Tauri runtime on main-window corner handles", () => {
		enableTauriRuntime();
		mockNavigatorPlatform({
			platform: "MacIntel",
			userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
		});

		expect(resolvePetResizeStrategy()).toBe("main-window-corner-handles");
	});

	it("keeps browser-only Windows user agents on the main-window strategy", () => {
		mockNavigatorPlatform({
			platform: "Win32",
			userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
		});

		expect(resolvePetResizeStrategy()).toBe("main-window-corner-handles");
	});
});

