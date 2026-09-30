// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import type { PetThemePreference } from "../state/pet-preferences-types";
import { mountE2ePreferencesView } from "./e2e-preferences-view";

// ZP-2026-0097：e2e-preferences view 的最小契约测试。
// 隔离 E2E 编排（ops/run-preferences-e2e.mjs）依赖本 view 的
// ZPET_E2E_RESULT 摘要字段与 action 语义；这里用假 bootstrap / invoke
// 固定 read 与 set-theme 契约，不启动真实 Tauri 运行时。

const { invokeMock, bootstrapMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
	bootstrapMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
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

async function mountView(query: string, harness = createHarness("light")): Promise<HTMLElement> {
	window.history.replaceState({}, "", `/?view=e2e-preferences&${query}`);
	bootstrapMock.mockResolvedValue({
		status: "ready",
		repositoryKind: "test-fake",
		service: harness.service,
		operations: harness.operations,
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
});

afterEach(() => {
	bootstrapMock.mockReset();
	document.body.replaceChildren();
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
