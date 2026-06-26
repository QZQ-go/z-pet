// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
	isLinuxTauriRuntime,
	isMacOSTauriRuntime,
	isTauriRuntime,
	isWindowsTauriRuntime,
	resolvePlatformOs,
	resolveRuntimePerformancePowerModeOverride,
} from "./runtime-environment";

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

describe("runtime environment platform detection", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
		delete (window as Window & { __TAURI__?: unknown }).__TAURI__;
	});

	describe("isTauriRuntime", () => {
		it("returns true when __TAURI_INTERNALS__ is present", () => {
			enableTauriRuntime();

			expect(isTauriRuntime()).toBe(true);
		});

		it("returns true when __TAURI__ is present", () => {
			Object.defineProperty(window, "__TAURI__", {
				configurable: true,
				value: {},
			});

			expect(isTauriRuntime()).toBe(true);
		});

		it("returns false in a plain browser environment", () => {
			expect(isTauriRuntime()).toBe(false);
		});
	});

	describe("platform-specific Tauri runtime detection", () => {
		it("detects Windows via userAgent", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "Win32",
				userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
			});

			expect(isWindowsTauriRuntime()).toBe(true);
			expect(isMacOSTauriRuntime()).toBe(false);
			expect(isLinuxTauriRuntime()).toBe(false);
		});

		it("detects Windows via navigator.platform", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "Win32",
				userAgent: "",
			});

			expect(isWindowsTauriRuntime()).toBe(true);
		});

		it("detects macOS via userAgent", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "MacIntel",
				userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
			});

			expect(isMacOSTauriRuntime()).toBe(true);
			expect(isWindowsTauriRuntime()).toBe(false);
			expect(isLinuxTauriRuntime()).toBe(false);
		});

		it("detects macOS via navigator.platform", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "MacIntel",
				userAgent: "",
			});

			expect(isMacOSTauriRuntime()).toBe(true);
		});

		it("detects Linux via userAgent", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "Linux x86_64",
				userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
			});

			expect(isLinuxTauriRuntime()).toBe(true);
			expect(isWindowsTauriRuntime()).toBe(false);
			expect(isMacOSTauriRuntime()).toBe(false);
		});

		it("detects Linux via navigator.platform", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "Linux x86_64",
				userAgent: "",
			});

			expect(isLinuxTauriRuntime()).toBe(true);
		});

		it("returns false for every platform-specific check when not in a Tauri runtime", () => {
			mockNavigatorPlatform({
				platform: "Win32",
				userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
			});

			expect(isWindowsTauriRuntime()).toBe(false);
			expect(isMacOSTauriRuntime()).toBe(false);
			expect(isLinuxTauriRuntime()).toBe(false);
		});

		it("falls back to browser when the Tauri runtime is present but the platform is unknown", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "",
				userAgent: "",
			});

			expect(isWindowsTauriRuntime()).toBe(false);
			expect(isMacOSTauriRuntime()).toBe(false);
			expect(isLinuxTauriRuntime()).toBe(false);
		});
	});

	describe("resolvePlatformOs", () => {
		it("returns 'browser' in a plain browser environment", () => {
			mockNavigatorPlatform({
				platform: "Win32",
				userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
			});

			expect(resolvePlatformOs()).toBe("browser");
		});

		it("returns 'windows' for a Windows Tauri runtime", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "Win32",
				userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
			});

			expect(resolvePlatformOs()).toBe("windows");
		});

		it("returns 'mac' for a macOS Tauri runtime", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "MacIntel",
				userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
			});

			expect(resolvePlatformOs()).toBe("mac");
		});

		it("returns 'linux' for a Linux Tauri runtime", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "Linux x86_64",
				userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
			});

			expect(resolvePlatformOs()).toBe("linux");
		});

		it("returns 'browser' when the Tauri runtime is present but the platform is unknown", () => {
			enableTauriRuntime();
			mockNavigatorPlatform({
				platform: "",
				userAgent: "",
			});

			expect(resolvePlatformOs()).toBe("browser");
		});
	});

	describe("resolveRuntimePerformancePowerModeOverride", () => {
		it("reads the low-power override from Tauri main window query params", () => {
			enableTauriRuntime();

			expect(
				resolveRuntimePerformancePowerModeOverride({
					href: "tauri://localhost/index.html?zpetPerformancePowerMode=low-power",
				}),
			).toBe("low-power");
		});

		it("ignores the low-power override outside Tauri", () => {
			expect(
				resolveRuntimePerformancePowerModeOverride({
					href: "http://localhost:1420/?zpetPerformancePowerMode=low-power",
				}),
			).toBeUndefined();
		});

		it("ignores unknown override values", () => {
			enableTauriRuntime();

			expect(
				resolveRuntimePerformancePowerModeOverride({
					href: "tauri://localhost/index.html?zpetPerformancePowerMode=default",
				}),
			).toBeUndefined();
		});
	});
});
