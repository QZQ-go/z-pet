// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance, openAiPanel } from "./test-helpers";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

describe("AI credential storage notice panel", () => {
	afterEach(() => {
		invokeMock.mockReset();
		vi.unstubAllGlobals();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	async function mountPanel(): Promise<{ root: HTMLElement; cleanup: () => void }> {
		const root = document.createElement("div");
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
			aiSettingsStore: createMemoryAiSettingsStore(),
			aiCredentialStore: createMemoryAiCredentialStore(),
		});
		return { root, cleanup };
	}

	function storageNotice(root: HTMLElement): string | null {
		return root.querySelector("[data-ai-credential-storage-notice-text]")?.textContent ?? null;
	}

	it("loads browser storage policy on the default model page and after a redraw", async () => {
		const { root, cleanup } = await mountPanel();
		try {
			openAiPanel(root, "models");
			const moreSettings = root.querySelector<HTMLDetailsElement>("[data-ai-more-settings]")!;
			expect(moreSettings.open).toBe(false);
			moreSettings.querySelector("summary")?.click();
			expect(moreSettings.open).toBe(true);
			await vi.waitFor(() => expect(storageNotice(root)).toContain("浏览器沙箱"));
			expect(invokeMock).not.toHaveBeenCalled();

			root.querySelector<HTMLButtonElement>("[data-ai-manage-services]")?.click();
			root.querySelector<HTMLButtonElement>("[data-ai-services-close]")?.click();
			root.querySelector<HTMLDetailsElement>("[data-ai-more-settings]")!.open = true;
			await vi.waitFor(() => expect(storageNotice(root)).toContain("浏览器沙箱"));
		} finally {
			cleanup();
		}
	});

	it("reads native storage health from the default model page", async () => {
		const { root, cleanup } = await mountPanel();
		try {
			invokeMock.mockResolvedValue({
				platform: "macos", policy: "unix-user-file-0600",
				risk_notice: "unix-user-file-shared-user-risk",
				directory_private: true, file_private: true,
			});
			vi.stubGlobal("__TAURI_INTERNALS__", {});
			openAiPanel(root, "models");
			root.querySelector<HTMLDetailsElement>("[data-ai-more-settings]")!.open = true;
			await vi.waitFor(() => expect(storageNotice(root)).toContain("目录 0700 / 文件 0600"));
			expect(invokeMock).toHaveBeenCalledWith("ai_get_credential_storage_health", undefined);
			expect(storageNotice(root)).not.toContain("正在读取");
		} finally {
			cleanup();
		}
	});

	it("shows a terminal failure message when native storage health fails", async () => {
		const { root, cleanup } = await mountPanel();
		try {
			invokeMock.mockRejectedValue(new Error("storage health unavailable"));
			vi.stubGlobal("__TAURI_INTERNALS__", {});
			openAiPanel(root, "models");
			root.querySelector<HTMLDetailsElement>("[data-ai-more-settings]")!.open = true;
			await vi.waitFor(() => expect(storageNotice(root)).toContain("暂时无法读取本机存储策略"));
			expect(storageNotice(root)).not.toContain("正在读取");
		} finally {
			cleanup();
		}
	});
});
