// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
	invoke: (...args: unknown[]) => invokeMock(...(args as [])),
}));

import {
	mountLegacyRecoveryPanelInteractions,
	renderLegacyRecoverySettingsGroup,
} from "./legacy-recovery-panel";
import { PREFERENCES_KEY } from "../state/pet-preferences-types";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import type { LegacyCandidateSummary } from "../state/pet-preferences-repository";

function candidateSummary(overrides: Record<string, unknown> = {}): LegacyCandidateSummary {
	return {
		candidateId: "v1-tauri-dev-origin-abc123def4567890",
		sourceCategory: "tauri-dev-origin",
		contentHash: "abc123def4567890",
		byteLength: 128,
		collectedAt: "2026-09-22T08:00:00Z",
		parseStatus: "parsed",
		suiteCount: 3,
		originNote: null,
		...overrides,
	};
}

function createStorageStub(values: Record<string, string> = {}): Storage {
	const map = new Map(Object.entries(values));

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

const cleanups: (() => void)[] = [];

afterEach(() => {
	cleanups.splice(0).forEach((cleanup) => cleanup());
	delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe("legacy recovery settings group", () => {
	it("renders an advanced group entry", () => {
		const markup = renderLegacyRecoverySettingsGroup();

		expect(markup).toContain('data-legacy-recovery-workspace');
		expect(markup).toContain("旧设置候选");
		expect(markup).toContain('data-legacy-recovery-open');
		// ZP-2026-0097.2/.3：旧设置分组与高级页共用 pet-ui-settings-* 组合；业务 class 保留语义钩子。
		expect(markup).toContain('class="pet-ui-settings-group pet-console-advanced-group"');
		expect(markup).toContain('class="pet-ui-settings-group__header pet-console-advanced-group__header"');
		expect(markup).toContain('class="pet-ui-settings-block pet-console-advanced-block"');
		expect(markup).toContain('class="pet-ui-settings-row pet-console-advanced-row"');
		expect(markup).toContain('class="pet-ui-settings-row__copy pet-console-advanced-row__copy"');
		expect(markup).toContain('class="pet-ui-settings-row__actions pet-console-advanced-row__actions"');
	});
});

describe("legacy recovery panel interactions", () => {
	beforeEach(() => {
		invokeMock.mockReset();
		(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke: invokeMock };
	});

	function setup(options: {
		legacyStorage?: Storage;
		replaceOutcome?: { status: string };
	} = {}) {
		const root = document.createElement("div");
		root.innerHTML = `<main>${renderLegacyRecoverySettingsGroup()}</main>`;
		document.body.append(root);

		const replacePreferences = vi.fn(
			async (_next: never, _options: { expectedRevision: number }) => (options.replaceOutcome ?? { status: "committed" }) as never,
		);
		const show = vi.fn(() => "toast");
		const onRestored = vi.fn();
		const cleanup = mountLegacyRecoveryPanelInteractions({
			root,
			toastController: { show },
			operations: { replacePreferences },
			readSnapshot: () => ({ revision: 7, preferences: createDefaultPetPreferences() }),
			onRestored,
		});
		cleanups.push(() => {
			cleanup();
			root.remove();
		});

		if (options.legacyStorage) {
			Object.defineProperty(window, "localStorage", {
				value: options.legacyStorage,
				configurable: true,
			});
			cleanups.push(() => {
				Object.defineProperty(window, "localStorage", {
					value: createStorageStub(),
					configurable: true,
				});
			});
		}

		const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
		const click = (selector: string) => get<HTMLButtonElement>(selector).click();
		return { root, replacePreferences, show, onRestored, get, click };
	}

	it("lists candidates with source, suites, and restore actions", async () => {
		invokeMock.mockResolvedValueOnce([
			candidateSummary(),
			candidateSummary({
				candidateId: "v1-manual-import-bad4567890123456",
				sourceCategory: "manual-import",
				parseStatus: "invalid-json",
				suiteCount: null,
				originNote: "old laptop",
			}),
		]);
		const { get, click } = setup();

		click("[data-legacy-recovery-open]");

		await vi.waitFor(() => {
			expect(get("[data-legacy-recovery-list]")).not.toBeNull();
		});

		// 窗口消费共享紧凑二级窗口与紧凑控件密度；焦点 / Escape 行为不受迁移影响。
		const dialog = get<HTMLElement>("[role=dialog]");
		expect(dialog.classList.contains("pet-ui-secondary-window--compact")).toBe(true);
		expect(dialog.classList.contains("pet-ui-compact-controls")).toBe(true);
		// ZP-2026-0097.3：按钮 32px / 0 12px / 13px 密度由共享 standard-actions 上下文承接。
		expect(dialog.classList.contains("pet-ui-standard-actions")).toBe(true);

		const rows = get("[data-legacy-recovery-list]").querySelectorAll("[data-legacy-candidate-id]");
		expect(rows).toHaveLength(2);
		expect(rows[0].textContent).toContain("开发构建");
		expect(rows[0].textContent).toContain("3 个套组");
		expect(rows[1].textContent).toContain("导入文件 · old laptop");
		expect(rows[1].textContent).toContain("内容损坏");

		const restoreButtons = get("[data-legacy-recovery-list]").querySelectorAll("[data-legacy-recovery-restore]");
		expect(restoreButtons).toHaveLength(1);
		expect(invokeMock).toHaveBeenCalledWith("preferences_list_legacy_candidates");
	});

	it("restores a candidate after inline confirmation", async () => {
		const summary = candidateSummary();
		invokeMock
			.mockResolvedValueOnce([summary])
			.mockResolvedValueOnce('{"petScale":1,"suiteLibrary":{"activeSuiteId":"s1","suites":[{"id":"s1","name":"n","galleryItems":[]}]}}');
		const { get, click, replacePreferences, onRestored, show } = setup();

		click("[data-legacy-recovery-open]");
		await vi.waitFor(() => expect(get("[data-legacy-recovery-restore]")).not.toBeNull());

		// 第一次点击只展示确认区，不提交。
		click("[data-legacy-recovery-restore]");
		expect(get("[data-legacy-recovery-confirm]").hidden).toBe(false);
		expect(replacePreferences).not.toHaveBeenCalled();

		click("[data-legacy-recovery-confirm-accept]");
		await vi.waitFor(() => expect(onRestored).toHaveBeenCalled());

		expect(replacePreferences).toHaveBeenCalledTimes(1);
		const restored = replacePreferences.mock.calls[0]?.[0] as { suiteLibrary: { suites: Array<{ id: string }> } } | undefined;
		expect(replacePreferences.mock.calls[0]?.[1]).toEqual({ expectedRevision: 7 });
		expect(restored?.suiteLibrary.suites.map((suite) => suite.id)).toEqual(["default-suite", "s1"]);
		expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: "旧设置已恢复" }));
	});

	it("asks for re-confirmation on revision conflict", async () => {
		const summary = candidateSummary();
		invokeMock
			.mockResolvedValueOnce([summary])
			.mockResolvedValueOnce('{"petScale":1,"suiteLibrary":{"activeSuiteId":"s1","suites":[{"id":"s1","name":"n","galleryItems":[]}]}}')
			.mockResolvedValueOnce([summary]);
		const { get, click, show, onRestored } = setup({
			replaceOutcome: { status: "conflict" },
		});

		click("[data-legacy-recovery-open]");
		await vi.waitFor(() => expect(get("[data-legacy-recovery-restore]")).not.toBeNull());
		click("[data-legacy-recovery-restore]");
		click("[data-legacy-recovery-confirm-accept]");

		await vi.waitFor(() => {
			expect(get("[data-legacy-recovery-error]").hidden).toBe(false);
		});
		expect(get("[data-legacy-recovery-error]").textContent).toContain("重新确认");
		expect(onRestored).not.toHaveBeenCalled();
		expect(show).not.toHaveBeenCalledWith(expect.objectContaining({ title: "旧设置已恢复" }));
	});

	it("imports a candidate file and refreshes the list", async () => {
		invokeMock
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce({ status: "archived", summary: candidateSummary() })
			.mockResolvedValueOnce([candidateSummary()]);

		const { root, get, click, show } = setup();
		click("[data-legacy-recovery-open]");
		await vi.waitFor(() => expect(get("[data-legacy-recovery-body]").textContent).toContain("暂无留档候选"));

		const fileInput = root.querySelector<HTMLInputElement>("[data-legacy-recovery-file-input]")!;
		const file = new File(
			[
				JSON.stringify({
					kind: "z-pet-legacy-preferences-candidate",
					key: PREFERENCES_KEY,
					raw: '{"petScale":2}',
					origin: "tauri://old",
					exportedAt: "2026-09-22T00:00:00Z",
				}),
			],
			"candidate.json",
			{ type: "application/json" },
		);
		Object.defineProperty(fileInput, "files", { value: [file] });
		fileInput.dispatchEvent(new Event("change", { bubbles: true }));

		await vi.waitFor(() => expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: "候选已导入" })));
		expect(invokeMock).toHaveBeenCalledWith("preferences_import_legacy_candidate", {
			input: { raw: '{"petScale":2}', originNote: "tauri://old" },
		});
		await vi.waitFor(() => expect(get("[data-legacy-recovery-restore]")).not.toBeNull());
	});

	it("exports the current origin candidate as a download", async () => {
		invokeMock.mockResolvedValueOnce([]);
		const createObjectURL = vi.fn(() => "blob:mock");
		const revokeObjectURL = vi.fn();
		Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
		Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
		cleanups.push(() => {
			delete (URL as { createObjectURL?: unknown }).createObjectURL;
			delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
		});

		const { get, click, show } = setup({
			legacyStorage: createStorageStub({ [PREFERENCES_KEY]: '{"petScale":1}' }),
		});

		click("[data-legacy-recovery-open]");
		await vi.waitFor(() => expect(get("[data-legacy-recovery-body]").textContent).toContain("暂无留档候选"));

		click("[data-legacy-recovery-export]");
		expect(createObjectURL).toHaveBeenCalled();
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock");
		expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: "候选已导出" }));
	});

	it("shows a sandbox notice outside the desktop app", async () => {
		delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
		const { get, click } = setup();

		click("[data-legacy-recovery-open]");

		await vi.waitFor(() => {
			expect(get("[data-legacy-recovery-body]").textContent).toContain("只在桌面应用中可用");
		});
		expect(invokeMock).not.toHaveBeenCalled();
	});
});
