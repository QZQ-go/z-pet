// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetPreferences, PetThemePreference } from "../state/pet-preferences-types";
import { mountE2ePreferencesView } from "./e2e-preferences-view";

// ZP-2026-0097：e2e-preferences view 的最小契约测试。
// 隔离 E2E 编排（ops/run-preferences-e2e.mjs）依赖本 view 的
// ZPET_E2E_RESULT 摘要字段与 action 语义；这里用假 bootstrap / invoke
// 固定 read、set-theme 与 cross-window（主窗口 + pet-chat 二级窗口
// observe 角色）契约，不启动真实 Tauri 运行时。

const THEME_OBSERVE_READY_EVENT = "z-pet://e2e/preferences-theme-observe-ready";
const THEME_OBSERVE_DONE_EVENT = "z-pet://e2e/preferences-theme-observe-done";

const {
	invokeMock,
	bootstrapMock,
	listenMock,
	emitMock,
	emitToMainWindowMock,
	webviewWindowConstructorMock,
	webviewWindowCloseMock,
} = vi.hoisted(() => ({
	invokeMock: vi.fn(),
	bootstrapMock: vi.fn(),
	listenMock: vi.fn(),
	emitMock: vi.fn(),
	emitToMainWindowMock: vi.fn(),
	webviewWindowConstructorMock: vi.fn(),
	webviewWindowCloseMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ emit: emitMock, emitTo: emitToMainWindowMock, listen: listenMock }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
	WebviewWindow: class MockWebviewWindow {
		constructor(label: string, options: unknown) {
			webviewWindowConstructorMock(label, options);
		}

		once(event: string, handler: (payload?: unknown) => void): this {
			if (event === "tauri://created") {
				handler();
			}
			return this;
		}

		async close(): Promise<void> {
			webviewWindowCloseMock();
		}

	},
}));
vi.mock("../state/pet-preferences-bootstrap", () => ({
	bootstrapPetPreferences: bootstrapMock,
}));

function createHarness(initialTheme: PetThemePreference) {
	let snapshot = { ...createDefaultPetPreferences(), themePreference: initialTheme };
	let revision = 7;
	const setThemePreference = vi.fn(async (theme: PetThemePreference) => {
		snapshot = { ...snapshot, themePreference: theme };
		revision += 1;
		return { status: "committed" as const, snapshot };
	});
	const setDividerPercent = vi.fn(async (dividerPercent: number) => {
		snapshot = { ...snapshot, dividerPercent };
		revision += 1;
		return { status: "committed" as const, snapshot };
	});
	const operations = { setThemePreference, setDividerPercent } as unknown as PetPreferencesOperations;
	const service = {
		getSnapshot: () => snapshot,
		getRevision: () => revision,
	} as unknown as PetPreferencesRepositoryService;
	return { service, operations, setThemePreference, setDividerPercent };
}

/** observe 角色用的最小 service：真实 subscribe 语义 + mountPetTheme 契约。 */
function createObservingHarness(initialTheme: PetThemePreference) {
	let snapshot: PetPreferences = { ...createDefaultPetPreferences(), themePreference: initialTheme };
	let revision = 7;
	const listeners = new Set<(next: PetPreferences) => void>();
	const service = {
		getSnapshot: () => snapshot,
		getRevision: () => revision,
		subscribe(listener: (next: PetPreferences) => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	} as unknown as PetPreferencesRepositoryService;
	return {
		service,
		async publishFromOtherWindow(next: PetPreferences, nextRevision: number) {
			snapshot = next;
			revision = nextRevision;
			for (const listener of [...listeners]) {
				listener(next);
			}
		},
	};
}

async function mountView(query: string, harness = createHarness("light")): Promise<HTMLElement> {
	window.history.replaceState({}, "", `/?view=e2e-preferences&${query}`);
	bootstrapMock.mockResolvedValue({
		status: "ready",
		repositoryKind: "test-fake",
		service: harness.service,
		operations: (harness as { operations?: PetPreferencesOperations }).operations ?? {},
	});
	const root = document.createElement("div");
	document.body.append(root);
	await mountE2ePreferencesView(root);
	return root;
}

function reportedSummaries(): Record<string, unknown>[] {
	return invokeMock.mock.calls
		.filter(([command]) => command === "e2e_report_result")
		.map(([, args]) => JSON.parse((args as { payload: string }).payload));
}

beforeEach(() => {
	invokeMock.mockReset();
	invokeMock.mockResolvedValue(undefined);
	emitMock.mockReset();
	emitToMainWindowMock.mockReset();
	webviewWindowConstructorMock.mockReset();
	webviewWindowCloseMock.mockReset();
	listenMock.mockReset();
	listenMock.mockImplementation(async () => () => undefined);
});

afterEach(() => {
	bootstrapMock.mockReset();
	document.body.replaceChildren();
	delete document.documentElement.dataset.petTheme;
	window.history.replaceState({}, "", "/");
});

describe("mountE2ePreferencesView", () => {
	it("read reports the low-sensitivity summary including themePreference", async () => {
		const root = await mountView("action=read", createHarness("dark"));

		expect(reportedSummaries()).toEqual([{
			status: "ready",
			revision: 7,
			suiteCount: 1,
			activeSuiteId: "default-suite",
			dividerPercent: 50,
			themePreference: "dark",
		}]);
		expect(root.dataset.e2ePreferencesStatus).toBe("ready");
	});

	it("reports bootstrap failure without pretending a ready snapshot exists", async () => {
		window.history.replaceState({}, "", "/?view=e2e-preferences&action=read");
		bootstrapMock.mockResolvedValue({
			status: "storage-failure",
			repositoryKind: "tauri-store",
		});
		const root = document.createElement("div");
		document.body.append(root);

		await mountE2ePreferencesView(root);

		expect(reportedSummaries()).toEqual([{
			status: "bootstrap-storage-failure",
			revision: null,
			suiteCount: null,
			activeSuiteId: null,
			dividerPercent: null,
			themePreference: null,
		}]);
		expect(root.dataset.e2ePreferencesStatus).toBe("bootstrap-storage-failure");
	});

	it("set-divider reports the confirmed snapshot and theme without regressing it", async () => {
		const harness = createHarness("dark");
		const root = await mountView("action=set-divider&value=62", harness);

		expect(harness.setDividerPercent).toHaveBeenCalledWith(62);
		expect(reportedSummaries()).toEqual([{
			status: "write-committed",
			revision: 8,
			suiteCount: 1,
			activeSuiteId: "default-suite",
			dividerPercent: 62,
			themePreference: "dark",
			operation: "set-divider",
		}]);
		expect(root.dataset.e2ePreferencesStatus).toBe("write-committed");
	});

	it.each([
		{ from: "light", to: "dark" },
		{ from: "dark", to: "light" },
	] as const)("set-theme commits a $from → $to write and reports the confirmed snapshot", async ({ from, to }) => {
		const harness = createHarness(from);
		const root = await mountView(`action=set-theme&value=${to}`, harness);

		expect(harness.setThemePreference).toHaveBeenCalledTimes(1);
		expect(harness.setThemePreference).toHaveBeenCalledWith(to);
		expect(reportedSummaries()).toEqual([{
			status: "write-committed",
			revision: 8,
			suiteCount: 1,
			activeSuiteId: "default-suite",
			dividerPercent: 50,
			themePreference: to,
			operation: "set-theme",
		}]);
		expect(root.dataset.e2ePreferencesStatus).toBe("write-committed");
	});

	it("set-theme with an invalid value reports without submitting", async () => {
		const harness = createHarness("light");
		const root = await mountView("action=set-theme&value=blue", harness);

		expect(harness.setThemePreference).not.toHaveBeenCalled();
		expect(reportedSummaries()).toEqual([expect.objectContaining({
			status: "invalid-theme-value",
			revision: 7,
			themePreference: "light",
			operation: "set-theme",
		})]);
		expect(root.dataset.e2ePreferencesStatus).toBe("invalid-theme-value");
	});
});

describe("mountE2ePreferencesView cross-window theme propagation (ZP-2026-0097)", () => {
	function eventHandlers(): Map<string, (event: { payload: unknown }) => void> {
		const handlers = new Map<string, (event: { payload: unknown }) => void>();
		for (const [event, handler] of listenMock.mock.calls as unknown as Array<[string, (event: { payload: unknown }) => void]>) {
			handlers.set(event, handler);
		}
		return handlers;
	}

	function deliver(event: string, payload: unknown): void {
		eventHandlers().get(event)?.({ payload });
	}

	it("main role flips the theme and asserts the secondary window observes the propagation", async () => {
		const harness = createHarness("light");
		window.history.replaceState({}, "", "/?view=e2e-preferences&action=cross-window");
		bootstrapMock.mockResolvedValue({
			status: "ready",
			repositoryKind: "test-fake",
			service: harness.service,
			operations: harness.operations,
		});
		const root = document.createElement("div");
		document.body.append(root);
		const viewPromise = mountE2ePreferencesView(root);

		await vi.waitFor(() => {
			expect(webviewWindowConstructorMock).toHaveBeenCalledWith(
				"pet-chat",
				expect.objectContaining({ focus: false }),
			);
		});
		const secondaryUrl = new URL((webviewWindowConstructorMock.mock.calls[0] as unknown as [string, { url: string }])[1].url);
		expect(secondaryUrl.searchParams.get("view")).toBe("e2e-preferences");
		expect(secondaryUrl.searchParams.get("action")).toBe("observe");
		expect(secondaryUrl.searchParams.get("role")).toBe("theme");

		await vi.waitFor(() => {
			expect(eventHandlers().has(THEME_OBSERVE_READY_EVENT)).toBe(true);
		});
		deliver(THEME_OBSERVE_READY_EVENT, {
			role: "theme",
			domTheme: "light",
			themePreference: "light",
			revision: 7,
			dividerPercent: 50,
			documentBackground: "rgba(0, 0, 0, 0)",
			bodyBackground: "rgba(0, 0, 0, 0)",
			appBackground: "rgba(0, 0, 0, 0)",
			colorScheme: "light",
		});

		await vi.waitFor(() => {
			expect(harness.setThemePreference).toHaveBeenCalledWith("dark");
			expect(eventHandlers().has(THEME_OBSERVE_DONE_EVENT)).toBe(true);
		});
		deliver(THEME_OBSERVE_DONE_EVENT, {
			role: "theme",
			domTheme: "dark",
			themePreference: "dark",
			revision: 8,
			dividerPercent: 50,
			documentBackground: "rgba(0, 0, 0, 0)",
			bodyBackground: "rgba(0, 0, 0, 0)",
			appBackground: "rgba(0, 0, 0, 0)",
			colorScheme: "dark",
		});

		await viewPromise;

		expect(webviewWindowCloseMock).toHaveBeenCalled();
		expect(reportedSummaries()).toEqual([expect.objectContaining({
			status: "cross-window-ok",
			revision: 8,
			themePreference: "dark",
			operation: "cross-window",
			facts: { initialTheme: "light", targetTheme: "dark" },
		})]);
		const summary = reportedSummaries()[0] as { checks: Array<{ id: string; ok: boolean }> };
		expect(summary.checks.length).toBeGreaterThanOrEqual(18);
		expect(summary.checks.every((check) => check.ok)).toBe(true);
		expect(root.dataset.e2ePreferencesStatus).toBe("cross-window-ok");
	});

	it("main role reports cross-window-failed when the secondary DOM theme never catches up", async () => {
		const harness = createHarness("dark");
		window.history.replaceState({}, "", "/?view=e2e-preferences&action=cross-window");
		bootstrapMock.mockResolvedValue({
			status: "ready",
			repositoryKind: "test-fake",
			service: harness.service,
			operations: harness.operations,
		});
		const root = document.createElement("div");
		document.body.append(root);
		const viewPromise = mountE2ePreferencesView(root);

		await vi.waitFor(() => {
			expect(eventHandlers().has(THEME_OBSERVE_READY_EVENT)).toBe(true);
		});
		deliver(THEME_OBSERVE_READY_EVENT, {
			role: "theme",
			domTheme: "dark",
			themePreference: "dark",
			revision: 7,
			dividerPercent: 50,
			documentBackground: "rgba(0, 0, 0, 0)",
			bodyBackground: "rgba(0, 0, 0, 0)",
			appBackground: "rgb(255, 255, 255)",
			colorScheme: "dark",
		});
		await vi.waitFor(() => {
			expect(harness.setThemePreference).toHaveBeenCalledWith("light");
		});
		deliver(THEME_OBSERVE_DONE_EVENT, {
			role: "theme",
			domTheme: "dark",
			themePreference: "dark",
			revision: 7,
			dividerPercent: 50,
			documentBackground: "rgba(0, 0, 0, 0)",
			bodyBackground: "rgba(0, 0, 0, 0)",
			appBackground: "rgb(255, 255, 255)",
			colorScheme: "dark",
		});

		await viewPromise;

		const summary = reportedSummaries()[0] as {
			status: string;
			checks: Array<{ id: string; ok: boolean }>;
		};
		expect(summary.status).toBe("cross-window-failed");
		expect(summary.checks.find((check) => check.id === "cross-window:secondary-propagated-dom-theme")?.ok).toBe(false);
		expect(summary.checks.find((check) => check.id === "cross-window:secondary-propagated-surface:app-transparent")?.ok).toBe(false);
		expect(root.dataset.e2ePreferencesStatus).toBe("cross-window-failed");
	});

	it("observe role mounts the production theme helper and reports the propagated theme", async () => {
		const harness = createObservingHarness("light");
		window.history.replaceState({}, "", "/?view=e2e-preferences&action=observe&role=theme");
		bootstrapMock.mockResolvedValue({
			status: "ready",
			repositoryKind: "test-fake",
			service: harness.service,
			operations: {},
		});
		const root = document.createElement("div");
		document.body.append(root);
		void mountE2ePreferencesView(root);

		await vi.waitFor(() => {
			expect(emitToMainWindowMock).toHaveBeenCalledWith(
				"main",
				THEME_OBSERVE_READY_EVENT,
				expect.objectContaining({
					role: "theme",
					domTheme: "light",
					themePreference: "light",
					revision: 7,
					dividerPercent: 50,
				}),
			);
		});
		// 生产 mountPetTheme 已把初始快照应用到根 data-pet-theme。
		expect(document.documentElement.dataset.petTheme).toBe("light");

		await harness.publishFromOtherWindow(
			{ ...createDefaultPetPreferences(), themePreference: "dark" },
			8,
		);

		await vi.waitFor(() => {
			expect(emitToMainWindowMock).toHaveBeenCalledWith(
				"main",
				THEME_OBSERVE_DONE_EVENT,
				expect.objectContaining({
					role: "theme",
					domTheme: "dark",
					themePreference: "dark",
					revision: 8,
					dividerPercent: 50,
				}),
			);
		});
		expect(document.documentElement.dataset.petTheme).toBe("dark");
		await vi.waitFor(() => {
			expect(root.dataset.e2ePreferencesStatus).toBe("observe-done");
		});
		const doneEventCount = () => emitToMainWindowMock.mock.calls.filter(([, event]) => event === THEME_OBSERVE_DONE_EVENT).length;
		expect(doneEventCount()).toBe(1);
		await harness.publishFromOtherWindow(
			{ ...createDefaultPetPreferences(), themePreference: "light" },
			9,
		);
		expect(doneEventCount()).toBe(1);
		expect(document.documentElement.dataset.petTheme).toBe("dark");
	});

	it("observe role reports a bootstrap failure back to the main window", async () => {
		window.history.replaceState({}, "", "/?view=e2e-preferences&action=observe&role=theme");
		bootstrapMock.mockResolvedValue({
			status: "storage-failure",
			repositoryKind: "tauri-store",
		});
		const root = document.createElement("div");
		document.body.append(root);
		await mountE2ePreferencesView(root);

		expect(emitToMainWindowMock).toHaveBeenCalledWith(
			"main",
			THEME_OBSERVE_DONE_EVENT,
			expect.objectContaining({ role: "theme", error: "bootstrap-storage-failure" }),
		);
		expect(root.dataset.e2ePreferencesStatus).toBe("observe-bootstrap-storage-failure");
	});
});
