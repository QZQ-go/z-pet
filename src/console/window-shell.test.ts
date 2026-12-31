// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance, seedEditableSuitePreferences } from "./test-helpers";

const disposers: Array<() => void> = [];
async function mount(storage = createStorageStub()) {
	vi.stubGlobal("localStorage", storage);
	const root = document.createElement("div");
	document.body.append(root);
	disposers.push(await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage }));
	return root;
}
function click(root: HTMLElement, selector: string) {
	const button = root.querySelector<HTMLButtonElement>(selector);
	expect(button).not.toBeNull();
	button!.click();
}
const collapsed = (root: HTMLElement) => root.querySelector(".pet-console-shell")?.getAttribute("data-console-sidebar-collapsed");

afterEach(() => {
	disposers.splice(0).forEach((dispose) => dispose());
	document.body.replaceChildren();
	window.history.replaceState({}, "", "/");
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("console window navigation", () => {
	it("keeps the sidebar expanded when entering the blueprint", async () => {
		const root = await mount();
		expect(collapsed(root)).toBe("false");
		const navigation = root.querySelector(".pet-console-nav")!.textContent;
		click(root, '[data-console-nav="ai"]');
		click(root, '[data-console-nav="blueprint"]');
		expect(collapsed(root)).toBe("false");
		expect(root.querySelector(".pet-console-nav")!.textContent).toBe(navigation);
		expect(root.querySelector("#pet-console-sidebar")!.hasAttribute("inert")).toBe(false);
		expect(root.querySelector("[data-console-sidebar-toggle]")!.getAttribute("aria-expanded")).toBe("true");
		expect(root.querySelectorAll("[data-console-window-toolbar] button")).toHaveLength(1);
		click(root, '[data-console-nav="ai"]');
		expect(root.querySelector('[data-console-workspace="ai"]')).not.toBeNull();
		expect(collapsed(root)).toBe("false");
		expect(root.querySelector("[data-console-back]")).toBeNull();
	});

	it("shares saved manual layout preferences across normal pages and blueprint visits", async () => {
		const storage = createStorageStub();
		storage.setItem("z-pet:console-layout:v1", JSON.stringify({ normalCollapsed: false, authoringCollapsed: false }));
		const root = await mount(storage);
		click(root, '[data-console-nav="blueprint"]');
		expect(collapsed(root)).toBe("false");
		click(root, '[data-console-nav="traits"]');
		expect(collapsed(root)).toBe("false");
		click(root, '[data-console-nav="blueprint"]');
		expect(collapsed(root)).toBe("false");
		window.history.replaceState({}, "", "/?view=console&section=blueprint");
		expect(collapsed(await mount(storage))).toBe("false");
		click(root, "[data-console-sidebar-toggle]");
		click(root, '[data-console-nav="traits"]');
		expect(collapsed(root)).toBe("true");
		click(root, '[data-console-nav="blueprint"]');
		expect(collapsed(root)).toBe("true");
		expect(collapsed(await mount(storage))).toBe("true");
		window.history.replaceState({}, "", "/?view=console&section=blueprint");
		const direct = await mount(storage);
		expect(collapsed(direct)).toBe("true");
		expect(direct.querySelector("[data-console-back]")).toBeNull();
	});

	it("keeps manual expansion through edits and child routes within the current authoring visit", async () => {
		const storage = createStorageStub();
		await seedEditableSuitePreferences(storage);
		const root = await mount(storage);
		click(root, '[data-console-nav="blueprint"]');
		click(root, "[data-console-sidebar-toggle]");
		click(root, "[data-console-sidebar-toggle]");
		const select = root.querySelector<HTMLSelectElement>("[data-action-workflow-state-select]")!;
		select.value = "expression";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		expect(collapsed(root)).toBe("false");
		click(root, "[data-action-workflow-create-action]");
		expect(collapsed(root)).toBe("false");
		click(root, '[data-console-workspace-header] [data-console-target="blueprint"]');
		expect(collapsed(root)).toBe("false");
	});

	it("keeps the mounted canvas, manual zoom, pan, selection and inspector while toggling", async () => {
		const storage = createStorageStub();
		await seedEditableSuitePreferences(storage);
		const root = await mount(storage);
		click(root, '[data-console-nav="blueprint"]');
		const select = root.querySelector<HTMLSelectElement>("[data-action-workflow-state-select]")!;
		select.value = "expression";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		click(root, '[data-action-workflow-node="expression-crying"]');
		click(root, "[data-action-workflow-zoom-in]");
		const viewport = root.querySelector<HTMLElement>("[data-action-workflow-graph-viewport]")!;
		viewport.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100, button: 0 }));
		window.dispatchEvent(new MouseEvent("pointermove", { clientX: 63, clientY: 81, buttons: 1 }));
		window.dispatchEvent(new MouseEvent("pointerup", { clientX: 63, clientY: 81 }));
		const inspector = root.querySelector<HTMLElement>("[data-action-workflow-inspector-host]")!;
		inspector.scrollTop = 23;
		const graph = root.querySelector<HTMLElement>("[data-action-workflow-graph]")!;
		const transform = graph.parentElement!.style.transform;
		const zoom = graph.style.transform;
		click(root, "[data-console-sidebar-toggle]");
		click(root, "[data-console-sidebar-toggle]");
		expect(root.querySelector("[data-action-workflow-graph-viewport]")).toBe(viewport);
		expect(root.querySelector("[data-action-workflow-inspector-host]")).toBe(inspector);
		expect(graph.parentElement!.style.transform).toBe(transform);
		expect(graph.style.transform).toBe(zoom);
		expect(inspector.scrollTop).toBe(23);
		expect(root.querySelector('[data-action-workflow-node="expression-crying"]')!.getAttribute("aria-pressed")).toBe("true");
		click(root, "[data-action-workflow-create-action]");
		expect(root.querySelector('[data-console-workspace="action-create"]')).not.toBeNull();
		click(root, '[data-console-workspace-header] [data-console-target="blueprint"]');
		expect(collapsed(root)).toBe("false");
		expect(root.querySelectorAll("[data-console-window-toolbar] button")).toHaveLength(1);
	});

	it("uses temporary overlay navigation with keyboard dismissal and restores wide layout preferences", async () => {
		const root = await mount();
		vi.stubGlobal("innerWidth", 820);
		window.dispatchEvent(new Event("resize"));
		expect(collapsed(root)).toBe("true");
		click(root, "[data-console-sidebar-toggle]");
		expect(root.querySelector("[data-console-main-scroll]")!.hasAttribute("inert")).toBe(true);
		expect(document.activeElement).toBe(root.querySelector('[data-console-nav="general"]'));
		const last = root.querySelector<HTMLElement>('[data-console-nav="advanced"]')!;
		last.focus();
		last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
		expect(document.activeElement).toBe(root.querySelector("[data-console-sidebar-toggle]"));
		root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(collapsed(root)).toBe("true");
		expect(root.querySelector("[data-console-main-scroll]")!.hasAttribute("inert")).toBe(false);
		click(root, "[data-console-sidebar-toggle]");
		click(root, '[data-console-nav="blueprint"]');
		expect(collapsed(root)).toBe("true");
		click(root, "[data-console-sidebar-toggle]");
		expect(root.querySelector("[data-console-main-scroll]")!.hasAttribute("inert")).toBe(true);
		vi.stubGlobal("innerWidth", 1100);
		window.dispatchEvent(new Event("resize"));
		expect(root.querySelector("[data-console-main-scroll]")!.hasAttribute("inert")).toBe(false);
		expect(collapsed(root)).toBe("false");
		click(root, '[data-console-nav="traits"]');
		expect(collapsed(root)).toBe("false");
	});

	it("keeps layout controls usable when saved layout is malformed or cannot be written", async () => {
		const storage = createStorageStub();
		storage.setItem("z-pet:console-layout:v1", "{broken");
		const root = await mount(storage);
		vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("full"); });
		click(root, "[data-console-sidebar-toggle]");
		expect(collapsed(root)).toBe("true");
		click(root, "[data-console-sidebar-toggle]");
		click(root, '[data-console-nav="blueprint"]');
		click(root, "[data-console-sidebar-toggle]");
		expect(collapsed(root)).toBe("true");
		click(root, "[data-console-sidebar-toggle]");
		expect(collapsed(root)).toBe("false");
	});
});
