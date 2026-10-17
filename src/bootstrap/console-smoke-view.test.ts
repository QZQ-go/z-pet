// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPetPreferences } from "../state/pet-preferences";
import { createConsoleSmokeFixtures } from "./console-smoke-fixtures";
import { CONSOLE_SMOKE_SCENARIOS, consoleSmokeScenarioHref } from "./console-smoke-scenarios";
import { mountConsoleSmokeView } from "./console-smoke-view";
import { flushMicrotasks } from "../pet-app/test-helpers";

const cleanups: (() => void)[] = [];
async function mount(query: string): Promise<HTMLElement> {
	window.history.replaceState({}, "", query.startsWith("?") ? query : `/?view=console-smoke&${query}`);
	const root = document.createElement("div");
	document.body.append(root);
	cleanups.push(await mountConsoleSmokeView(root));
	return root;
}

afterEach(() => {
	cleanups.splice(0).forEach((cleanup) => cleanup());
	document.body.replaceChildren();
	window.history.replaceState({}, "", "/");
	vi.restoreAllMocks();
});

describe("console smoke scenarios", () => {
	it.each(CONSOLE_SMOKE_SCENARIOS)("opens $id through its advertised URL", async (scenario) => {
		const root = await mount(consoleSmokeScenarioHref(scenario.id));
		expect(root.querySelector(`[data-console-workspace="${scenario.section}"]`)).not.toBeNull();
		if (scenario.id === "suite-list") {
			expect(root.querySelectorAll("[data-suite-card]")).toHaveLength(7);
			expect(root.querySelector('[data-suite-card="smoke-suite-3"]')?.textContent).toContain("无预览");
		} else if (scenario.id === "gallery-assets") {
			// 默认「用户资产」视图：9 张用户图，其中 1 张被素材池引用（使用中）。
			expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(9);
			expect(
				root.querySelector('[data-gallery-item-id="smoke-gallery-phone-alt"] [data-gallery-lock-badge]')?.textContent,
			).toBe("使用中");
			expect(root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')).not.toBeNull();
			// 选择态下可选 / 锁定 / 系统来源卡片齐全。
			root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')!.click();
			expect(root.querySelectorAll("[data-gallery-selection-toggle]")).toHaveLength(8);
			// smoke fixtures 带 bundled 系统素材：18 个槽位 + bundled 项去重后 24 张。
			const sourceSelect = root.querySelector<HTMLSelectElement>(
				"[data-gallery-source-filter]",
			);
			expect(sourceSelect).not.toBeNull();
			sourceSelect!.value = "system";
			sourceSelect!.dispatchEvent(new Event("change", { bubbles: true }));
			expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(24);
			expect(root.querySelectorAll("[data-gallery-selection-toggle]")).toHaveLength(0);
			expect(root.querySelectorAll("[data-gallery-preview-open]")).toHaveLength(24);
		} else if (scenario.id === "gallery-pages") {
			// 三页用户资产（24/24/10）：分页控件展示页码、边界禁用与直跳。
			expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(24);
			expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("用户资产 · 1-24 / 58 项");
			expect(root.querySelectorAll("[data-gallery-pagination-page]")).toHaveLength(3);
			expect(root.querySelector('[data-gallery-pagination="previous"]')?.hasAttribute("disabled")).toBe(true);
			root.querySelector<HTMLButtonElement>('[data-gallery-pagination-page="3"]')!.click();
			expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(10);
			expect(root.querySelector('[data-gallery-pagination-page][aria-current="page"]')?.textContent).toBe("3");
			expect(root.querySelector('[data-gallery-pagination="next"]')?.hasAttribute("disabled")).toBe(true);
		} else if (scenario.id === "action-templates") {
			expect(root.querySelectorAll("[data-action-templates-current-template]")).toHaveLength(3);
			const template = root.querySelector<HTMLButtonElement>('[data-action-templates-current-template="user/smoke-material-browser"]')!;
			expect(template.textContent).toContain("3 处使用");
			template.click();
			const usage = root.querySelector<HTMLSelectElement>("[data-action-templates-usage]")!;
			expect(Array.from(usage.options).map((option) => option.value)).toEqual(["smoke-phone", "smoke-feedback", "smoke-disabled-only"]);
			expect(root.querySelectorAll("[data-action-templates-current-material]")).toHaveLength(3);
			expect(root.querySelector("[data-action-templates-material-browser]")?.textContent).toContain("已停用");
			const images = root.querySelectorAll<HTMLImageElement>("[data-action-templates-current-material] img");
			expect(images[0].src).toBe(images[2].src);
			usage.value = "smoke-disabled-only";
			usage.dispatchEvent(new Event("change", { bubbles: true }));
			expect(root.querySelectorAll("[data-action-templates-current-material]")).toHaveLength(0);
			expect(root.querySelector("[data-action-templates-detail]")?.textContent).toContain("已停用 / 仅预览");
		} else if (scenario.id === "ai-empty") {
			expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(0);
			root.querySelector<HTMLButtonElement>('[data-ai-settings-form-open="create"]')!.click();
			expect(root.querySelector("[data-ai-service-preset-search]")).toBe(document.activeElement);
		} else if (scenario.id === "ai-edit") {
			expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
			root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			expect(document.activeElement?.hasAttribute("data-ai-configuration-edit")).toBe(true);
		} else if (scenario.id === "ai-models") {
			expect(root.querySelector("[data-ai-model-management-section]")).not.toBeNull();
		} else if (scenario.id === "ai-overview") {
			expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(5);
			expect(root.querySelector('[data-ai-settings-page-open="models"]')?.getAttribute("aria-current")).toBe("page");
		} else {
			expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(3);
		}
	});

	it("keeps fixture edits local and restores fresh data on remount", async () => {
		const read = vi.spyOn(Storage.prototype, "getItem");
		const write = vi.spyOn(Storage.prototype, "setItem");
		const root = await mount("scenario=suite-list");
		root.querySelector<HTMLButtonElement>('[data-suite-switch="smoke-suite-1"]')!.click();
		await flushMicrotasks(12);
		expect(root.querySelector('[data-suite-card="smoke-suite-1"]')?.getAttribute("data-suite-active")).toBe("true");
		cleanups.pop()!();
		const next = await mount("scenario=suite-list");
		expect(next.querySelector('[data-suite-card="smoke-suite-1"]')?.getAttribute("data-suite-active")).toBe("false");
		expect(read).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
	});

	it.each(["ai-empty", "suite-list", "action-templates"])("seeds dark %s in isolated preferences and resets without the query", async (scenario) => {
		const read = vi.spyOn(Storage.prototype, "getItem");
		const write = vi.spyOn(Storage.prototype, "setItem");
		const root = await mount(`scenario=${scenario}&section=advanced&theme=dark`);
		expect(document.documentElement.dataset.petTheme).toBe("dark");
		const select = root.querySelector<HTMLSelectElement>("[data-theme-preference-select]")!;
		expect(select.value).toBe("dark");
		select.value = "light";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);
		expect(document.documentElement.dataset.petTheme).toBe("light");
		cleanups.pop()!();
		await mount(`scenario=${scenario}&section=advanced&theme=invalid`);
		expect(document.documentElement.dataset.petTheme).toBe("light");
		expect(read).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
	});

	it("keeps AI results and credentials in each fixture instance", async () => {
		const fixture = await createConsoleSmokeFixtures("ai-list");
		const [local, configured, missing] = fixture.aiSettingsStore.getConfigurations();
		expect((await fixture.aiConnectionTester(local)).ok).toBe(true);
		expect((await fixture.aiConnectionTester(configured)).ok).toBe(true);
		expect((await fixture.aiConnectionTester(missing)).errorKind).toBe("missing-credential");
		expect((await fixture.aiModelDiscoverer(configured)).models.map((model) => model.id))
			.toEqual(["discovered-companion", "discovered-vision"]);
		fixture.aiSettingsStore.deleteConfiguration(configured.id);
		fixture.aiCredentialStore.setCredential("openai", "local-edit");
		const fresh = await createConsoleSmokeFixtures("ai-list");
		expect(fresh.aiSettingsStore.getConfigurations()).toHaveLength(3);
		expect(fresh.aiCredentialStore.getCredential("openai")).toBeUndefined();
		expect(loadPetPreferences(fresh.storage).suiteLibrary.suites).toHaveLength(1);
	});

	it("preserves blueprint pan locally after navigating away from a scene", async () => {
		const read = vi.spyOn(Storage.prototype, "getItem");
		const write = vi.spyOn(Storage.prototype, "setItem");
		const root = await mount("scenario=suite-list");
		root.querySelector<HTMLButtonElement>('[data-console-nav="blueprint"]')!.click();
		root.querySelector("[data-action-workflow-graph]")!.dispatchEvent(
			new WheelEvent("wheel", { bubbles: true, deltaX: 24, deltaY: 60 }),
		);
		root.querySelector<HTMLButtonElement>('[data-console-nav="suite"]')!.click();
		root.querySelector<HTMLButtonElement>('[data-console-nav="blueprint"]')!.click();
		expect(root.querySelector<HTMLElement>(".pet-action-workflow__graph-size")!.style.transform)
			.toBe("translate(-24px, -60px)");
		expect(read).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
	});

	it("supports section overrides and sidebar state without losing the scene", async () => {
		const root = await mount("scenario=suite-list&section=gallery&sidebar=collapsed");
		expect(root.querySelector('[data-console-workspace="gallery"]')).not.toBeNull();
		expect(root.querySelector("[data-console-sidebar-toggle]")?.getAttribute("aria-expanded")).toBe("false");
		const expanded = await mount("scenario=ai-list&sidebar=expanded");
		expect(expanded.querySelector("[data-console-sidebar-toggle]")?.getAttribute("aria-expanded")).toBe("true");
	});

	it("seeds user gallery assets for the plain gallery smoke URL", async () => {
		// ?view=console-smoke&section=gallery（无 scenario）也要能看到普通网格，
		// 选择态可选 / 锁定 / 系统卡片齐全；刷新（重挂）恢复初始种子。
		const root = await mount("section=gallery");
		expect(root.querySelector('[data-console-workspace="gallery"]')).not.toBeNull();
		expect(root.querySelector("[data-gallery-empty]")).toBeNull();
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(9);
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')!.click();
		expect(root.querySelectorAll("[data-gallery-selection-toggle]")).toHaveLength(8);
		cleanups.pop()!();
		const next = await mount("section=gallery");
		expect(next.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(9);
		expect(next.querySelector("[data-gallery-selection-toolbar]")).toBeNull();
	});

	it("preserves the legacy entry and falls back for an unknown scenario", async () => {
		const root = await mount("scenario=unknown&section=ai");
		expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(2);
		expect(root.textContent).toContain("Local endpoint");
	});
});
