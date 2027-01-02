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

function showUserGallery(root: HTMLElement): void {
	const select = root.querySelector<HTMLSelectElement>("[data-gallery-source-filter]")!;
	select.value = "user";
	select.dispatchEvent(new Event("change", { bubbles: true }));
}

function expectNoPrivateStorage(read: { mock: { calls: readonly (readonly unknown[])[] } }, write: { mock: { calls: readonly (readonly unknown[])[] } }): void {
	for (const spy of [read, write]) expect(spy.mock.calls.filter(([key]) => key !== "z-pet:local-diagnostic-events")).toEqual([]);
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
		if (scenario.id === "space-management") {
			await flushMicrotasks(6);
			expect(root.querySelector("[data-space-management-modal]")).not.toBeNull();
			// 共享工作区只占一条（ZP-2026-0181），其后是各桌宠的专属工作区。
			expect(root.querySelectorAll("[data-space-management-row]")).toHaveLength(5);
			expect(root.querySelector('[data-space-management-group="shared"] [data-space-management-row]')?.textContent).toContain("共享工作区");
			expect(root.querySelector('[data-space-management-group="shared"]')?.textContent).toContain("所有桌宠共用 · 1 只桌宠");
			expect(root.querySelector('[data-space-management-row][data-space-ownership="attached"]')?.textContent).toContain("猫娘小Z");
			const menuTrigger = root.querySelector<HTMLButtonElement>("[data-space-management-menu-trigger]")!;
			menuTrigger.click();
			expect(root.querySelector("[data-space-management-menu]")?.hasAttribute("hidden")).toBe(false);
			const modal = root.querySelector("[data-space-management-modal]")!;
			const escape = () => modal.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
			escape();
			expect(root.querySelector("[data-space-management-menu]")?.hasAttribute("hidden")).toBe(true);
			escape();
			expect(root.querySelector("[data-space-management-modal]")).toBeNull();
			expect(document.activeElement).toBe(root.querySelector("[data-space-management-open]"));
		} else if (scenario.id === "suite-list") {
			expect(root.querySelectorAll("[data-suite-card]")).toHaveLength(7);
			expect(root.querySelector('[data-suite-card="smoke-suite-3"]')?.textContent).toContain("无预览");
		} else if (scenario.id === "gallery-assets") {
			showUserGallery(root);
			// 「用户资产」视图：9 张用户图，其中 1 张被外观引用（使用中）。
			expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(9);
			expect(
				root.querySelector('[data-gallery-item-id="smoke-gallery-phone-alt"] [data-gallery-lock-badge]')?.textContent,
			).toBe("使用中");
			expect(root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')).not.toBeNull();
			// 用户套组内只有未被引用的图片可以选中。
			root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')!.click();
			expect(root.querySelectorAll("[data-gallery-selection-toggle]")).toHaveLength(8);
			// 切到内置后，系统素材只供预览。
			root.querySelector<HTMLButtonElement>('[data-console-nav="suite"]')!.click();
			root.querySelector<HTMLButtonElement>('[data-suite-switch="default-suite"]')!.click();
			await vi.waitFor(() => expect(root.querySelector('[data-suite-card="default-suite"]')?.getAttribute("data-suite-active")).toBe("true"));
			root.querySelector<HTMLButtonElement>('[data-console-nav="gallery"]')!.click();
			expect(root.querySelector('[data-gallery-upload], [data-gallery-selection-action]')).toBeNull();
			const sourceSelect = root.querySelector<HTMLSelectElement>(
				"[data-gallery-source-filter]",
			);
			expect(sourceSelect).not.toBeNull();
			sourceSelect!.value = "system";
			sourceSelect!.dispatchEvent(new Event("change", { bubbles: true }));
			expect(root.querySelectorAll("[data-gallery-clip]")).toHaveLength(7);
			expect(root.querySelectorAll("[data-gallery-preview-open]")).toHaveLength(17);
			root.querySelector<HTMLButtonElement>('[data-gallery-media-filter="image"]')!.click();
			expect(root.querySelector("[data-gallery-clip]")).toBeNull();
			expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(24);
			expect(root.querySelectorAll("[data-gallery-selection-toggle]")).toHaveLength(0);
			expect(root.querySelectorAll("[data-gallery-preview-open]")).toHaveLength(24);
		} else if (scenario.id === "gallery-clips") {
			expect(root.querySelectorAll("[data-gallery-clip]")).toHaveLength(6);
			expect(root.querySelector('[data-gallery-clip="butterfly"]')?.textContent).toContain("玩手机 / 扑蝴蝶");
			expect(root.querySelector("[data-gallery-portrait]")?.textContent).toContain("5 段短片");
		} else if (scenario.id === "gallery-pages") {
			showUserGallery(root);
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
				expect(root.querySelector("[data-action-templates-material-browser]")).toBeNull();
				expect(root.querySelectorAll("[data-action-templates-current-material]")).toHaveLength(0);
			usage.value = "smoke-disabled-only";
			usage.dispatchEvent(new Event("change", { bubbles: true }));
			expect(root.querySelectorAll("[data-action-templates-current-material]")).toHaveLength(0);
			// 停用素材的「仅预览」注脚不再常驻注解区，常规态无元信息行。
			expect(root.querySelector("[data-action-templates-detail] .console-action-templates__note-meta")).toBeNull();
		} else if (scenario.id === "blueprint-notices") {
			root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="user-feedback"]')!.click();
			root.querySelector<HTMLButtonElement>("[data-action-workflow-notices-trigger]")!.click();
			const panel = root.querySelector<HTMLElement>("[data-action-workflow-notices-panel]")!;
			expect(panel.hidden).toBe(false);
			expect(panel.textContent).toContain("AI 情绪 · 害羞");
			expect(panel.textContent).toContain("等待回复思考");
			expect(panel.textContent).toContain("动作提醒");
			expect(panel.querySelector("[data-action-workflow-notice-action]")).not.toBeNull();
		} else if (scenario.id.startsWith("blueprint-pool-")) {
			root.querySelector<HTMLButtonElement>('[data-action-workflow-state-option="free-activity"]')!.click();
			expect(root.querySelector('[data-action-workflow-state-option="free-activity"]')?.getAttribute("aria-selected")).toBe("true");
			if (scenario.id === "blueprint-pool-empty") {
				expect(root.querySelectorAll("[data-action-workflow-node]")).toHaveLength(0);
			} else if (scenario.id === "blueprint-pool-small") {
				expect(root.querySelectorAll("[data-action-workflow-node]")).toHaveLength(2);
			} else if (scenario.id === "blueprint-pool-materials") {
				expect(root.querySelectorAll("[data-action-workflow-node]")).toHaveLength(1);
				const action = root.querySelector<HTMLButtonElement>('[data-action-workflow-node="smoke-expression-1"]')!;
				expect(action.textContent).toContain("素材 19 张");
				action.click();
				const images = root.querySelectorAll<HTMLImageElement>("[data-action-workflow-preview-material] img");
				expect(images).toHaveLength(19);
				expect(new Set(Array.from(images, (image) => image.src)).size).toBe(19);
			} else {
				expect(root.querySelector('button[data-action-workflow-edge-trigger="trigger-pet-click.head"]')).not.toBeNull();
			}
		} else if (scenario.id === "assistant-skills") {
			await vi.waitFor(() => {
				expect(root.querySelector("[data-console-workspace-header] [data-skills-header-count]")?.textContent).toBe("39 个 Skill · 38 个可用");
			});
			expect(root.querySelectorAll(".pet-assistant-skills__skill-row")).toHaveLength(39);
			expect(root.textContent).not.toContain("管理助理可以发现");
			expect(root.textContent).not.toContain("原生 Skill 不是隔离环境");
			root.querySelector<HTMLButtonElement>("[data-skills-toggle-external]")!.click();
			await vi.waitFor(() => {
				expect(root.querySelector("[data-console-workspace-header] [data-skills-header-count]")?.textContent).toBe("3 个 Skill · 2 个可用");
			});
			expect(root.querySelectorAll(".pet-assistant-skills__skill-row")).toHaveLength(3);
		} else if (scenario.id === "ai-empty") {
			expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(0);
			root.querySelector<HTMLButtonElement>('[data-ai-settings-form-open="create"]')!.click();
			expect(root.querySelector("[data-ai-service-preset-search]")).toBe(document.activeElement);
		} else if (scenario.id === "ai-edit") {
			expect(root.querySelector("[data-ai-settings-dialog]")).not.toBeNull();
			root.querySelector("[data-ai-settings-dialog]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
			await flushMicrotasks(12);
			expect(root.querySelector("[data-ai-settings-dialog]")).toBeNull();
			expect(document.activeElement?.getAttribute("data-ai-model-action")).toBe("edit");
		} else if (scenario.id === "ai-models") {
			expect(root.querySelector("[data-ai-model-management-section]")).not.toBeNull();
		} else if (scenario.id === "ai-overview") {
			expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(5);
			expect(root.querySelector("[data-ai-add-model]")).not.toBeNull();
		} else if (scenario.id === "ai-single") {
			expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(1);
			expect(root.querySelector('[data-ai-model-action="toggle"]')?.getAttribute("aria-checked")).toBe("true");
		} else if (scenario.id === "ai-accounts") {
			expect(root.querySelectorAll('[data-ai-model-row][data-model-id="deepseek-chat"]')).toHaveLength(2);
			expect(root.querySelectorAll('[data-ai-model-reorder-handle]')).toHaveLength(2);
			expect(root.querySelector("[data-ai-model-overview]")?.textContent).toContain("新对话使用排在最前的可用模型");
		} else if (scenario.id === "ai-disabled") {
			expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(2);
			expect(root.querySelector('[data-ai-model-row][data-enabled="false"]')?.textContent).toContain("已停用");
			expect(root.querySelectorAll('[data-ai-model-status="failure"]')).toHaveLength(1);
		} else if (scenario.id === "ai-zero-service") {
			expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(0);
			root.querySelector<HTMLButtonElement>("[data-ai-manage-services]")!.click();
			expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);
		} else {
			expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(13);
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
		expectNoPrivateStorage(read, write);
	});

	it.each(["ai-empty", "suite-list", "action-templates"])("seeds dark %s in isolated preferences and resets without the query", async (scenario) => {
		const read = vi.spyOn(Storage.prototype, "getItem");
		const write = vi.spyOn(Storage.prototype, "setItem");
		const root = await mount(`scenario=${scenario}&section=general&theme=dark`);
		expect(document.documentElement.dataset.petTheme).toBe("dark");
		const select = root.querySelector<HTMLSelectElement>("[data-theme-preference-select]")!;
		expect(select.value).toBe("dark");
		select.value = "light";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		await flushMicrotasks(12);
		expect(document.documentElement.dataset.petTheme).toBe("light");
		cleanups.pop()!();
		await mount(`scenario=${scenario}&section=general&theme=invalid`);
		expect(document.documentElement.dataset.petTheme).toBe("light");
		expectNoPrivateStorage(read, write);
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
		expectNoPrivateStorage(read, write);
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
		// 选择态包含可选和已锁定的用户图片；刷新（重挂）恢复初始种子。
		const root = await mount("section=gallery");
		showUserGallery(root);
		expect(root.querySelector('[data-console-workspace="gallery"]')).not.toBeNull();
		expect(root.querySelector("[data-gallery-empty]")).toBeNull();
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(9);
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')!.click();
		expect(root.querySelectorAll("[data-gallery-selection-toggle]")).toHaveLength(8);
		cleanups.pop()!();
		const next = await mount("section=gallery");
		showUserGallery(next);
		expect(next.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(9);
		expect(next.querySelector("[data-gallery-selection-toolbar]")).toBeNull();
	});

	it("preserves the legacy entry and falls back for an unknown scenario", async () => {
		const root = await mount("scenario=unknown&section=ai");
		expect(root.querySelectorAll("[data-ai-model-row]")).toHaveLength(2);
		expect(root.textContent).toContain("Local endpoint");
	});
});
