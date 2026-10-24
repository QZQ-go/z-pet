// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

// Stable fixture identities keep these tests focused on suite content and UI.
// The production allocator and deletion isolation are covered in pet-suite-local-id.test.ts.
vi.mock('../state/pet-suite-local-id', () => ({
  createPetSuiteLocalId(existingIds: Iterable<string>) {
    const existing = new Set(existingIds);
    let index = 1;
    while (existing.has(`suite-${index}`)) index += 1;
    return `suite-${index}`;
  },
}));
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { sanitizeRestConfig } from "../state/pet-preferences-sanitizers";
import { loadPetPreferences,
	DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
 } from "../state/pet-preferences";
import { mountPetConsoleApp } from "./app";
import type {
	OpenedPetSuitePackageReview,
	PetSuitePackageImporter,
} from "./suite-package-actions";
import {
	createStorageStub,
	createTestAppearance,
	openSuitePanel,
	seedTwoSuitePreferences,
} from "./test-helpers";
import { commitSandboxPreferencesFromAnotherWindow, readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";

const { createPetConsoleToastControllerMock, toastControllerShowMock } =
	vi.hoisted(() => {
		const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

		return {
			createPetConsoleToastControllerMock: vi.fn(() => ({
				show: toastControllerShowMock,
				dismiss: vi.fn(),
				clear: vi.fn(),
				destroy: vi.fn(),
			})),
			toastControllerShowMock,
		};
	});

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

function createOpenedHatchPackageReview(
	overrides: Partial<OpenedPetSuitePackageReview> = {},
): OpenedPetSuitePackageReview {
	const base: OpenedPetSuitePackageReview = {
		packageId: "imported-123-hatch",
		bytes: new Uint8Array([1, 2, 3]),
		summary: {
			sourceKind: "zpet",
			packageName: "Hatch Package",
			packageId: "hatch-package",
			author: "Z-Pet",
			version: "1.0.0",
			suiteName: "Hatch 小Z",
			assetCount: 17,
			galleryItemCount: 18,
			routeCount: 2,
			hasPreview: true,
		},
		preview: {
			kind: "package-preview",
			mime: "image/webp",
			bytes: new Uint8Array([7, 8, 9]),
			size: 3,
		},
	};

	return {
		...base,
		...overrides,
		summary: {
			...base.summary,
			...overrides.summary,
		},
	};
}

describe("suite-panel", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
		document.body.replaceChildren();
	});

	it("keeps keyboard focus inside suite details from the initial dialog focus", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const trigger = root.querySelector<HTMLButtonElement>("[data-suite-details]")!;
		trigger.click();
		const modal = root.querySelector<HTMLElement>("[data-suite-details-dialog]:not([hidden])")!;
		const dialog = modal.querySelector<HTMLElement>("[role='dialog']")!;
		// 详情弹窗接共享 dialog 骨架与 pet-ui-description-list：eyebrow / 标题在 copy 区，
		// 键值行在 body，单一关闭操作收在 header。
		expect(dialog.querySelector(".pet-ui-dialog__copy .pet-ui-dialog__eyebrow")).not.toBeNull();
		expect(dialog.querySelector(".pet-ui-dialog__title")).not.toBeNull();
		expect(dialog.querySelector(".pet-ui-dialog__body .pet-ui-description-list")).not.toBeNull();
		const controls = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button"));
		for (const control of controls) {
			// jsdom has no layout; the close button is visible in the real dialog.
			const rect = control.getBoundingClientRect();
			vi.spyOn(control, "getClientRects").mockReturnValue(
				Object.assign([rect], { item: () => rect }),
			);
		}
		const pressTab = (shiftKey = false): void => {
			document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
				key: "Tab", shiftKey, bubbles: true, cancelable: true,
			}));
		};

		expect(document.activeElement).toBe(dialog);
		pressTab(true);
		expect(document.activeElement).toBe(controls[controls.length - 1]);
		pressTab();
		expect(document.activeElement).toBe(controls[0]);
		pressTab(true);
		expect(document.activeElement).toBe(controls[controls.length - 1]);
		dialog.focus();
		pressTab();
		expect(document.activeElement).toBe(controls[0]);
		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape", bubbles: true,
		}));
		expect(modal.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
	});

	it("shows suite management actions from suite policy", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const defaultCard = root.querySelector<HTMLElement>(
			'[data-suite-card="default-suite"]',
		);
		const bunnyCard = root.querySelector<HTMLElement>(
			'[data-suite-card="suite-bunny"]',
		);

		if (!defaultCard || !bunnyCard) {
			throw new Error("Expected both suite cards to mount");
		}

		expect(defaultCard.classList.contains("pet-ui-surface-card")).toBe(true);
		// ZP-2026-0097.5 第二批：卡选中态 / 焦点环与选中 tag 由共享变体承接。
		expect(defaultCard.classList.contains("pet-ui-surface-card--selectable")).toBe(true);
		expect(
			defaultCard.querySelector(".pet-console-suite-card__status")?.classList.contains("pet-ui-tag--selected"),
		).toBe(true);
		expect(
			root.querySelector("[data-console-workspace-header] [data-console-workspace-actions] [data-suite-toolbar-menu-trigger]"),
		).not.toBeNull();

		const defaultTrigger = defaultCard.querySelector<HTMLButtonElement>(
			'[data-suite-menu-trigger="default-suite"]',
		);
		if (!defaultTrigger) {
			throw new Error("Expected template-seeded suite menu controls to mount");
		}

		expect(defaultTrigger.classList.contains("pet-ui-menu-trigger")).toBe(true);

		defaultTrigger.click();

		expect(
			defaultCard.querySelector('[data-suite-action="reset-from-template"]')?.textContent?.trim(),
		).toBe("恢复默认");
		expect(
			defaultCard.querySelector('[data-suite-action="delete"]')?.textContent?.trim(),
		).toBe("删除套组");
		// ZP-2026-0097.5 第二批：菜单项接共享 pet-ui-menu__item，危险项带 --danger。
		defaultCard.querySelectorAll("[data-suite-menu] [role='menuitem']").forEach((item) => {
			expect(item.classList.contains("pet-ui-menu__item")).toBe(true);
			expect(item.classList.contains("pet-context-menu__action")).toBe(false);
		});
		expect(
			defaultCard.querySelector('[data-suite-action="delete"]')?.classList.contains("pet-ui-menu__item--danger"),
		).toBe(true);

		const trigger = bunnyCard.querySelector<HTMLButtonElement>(
			'[data-suite-menu-trigger="suite-bunny"]',
		);
		const menu = bunnyCard.querySelector<HTMLElement>(
			'[data-suite-menu="suite-bunny"]',
		);

		if (!trigger || !menu) {
			throw new Error("Expected deletable suite menu controls to mount");
		}

		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(menu.hidden).toBe(true);

		trigger.click();

		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		expect(menu.hidden).toBe(false);
		expect(
			menu.querySelector('[data-suite-action="delete"]')?.textContent?.trim(),
		).toBe("删除套组");
	});

	it("positions suite card menus inside the viewport", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const trigger = root.querySelector<HTMLButtonElement>(
			'[data-suite-menu-trigger="suite-bunny"]',
		);
		const menu = root.querySelector<HTMLElement>(
			'[data-suite-menu="suite-bunny"]',
		);

		if (!trigger || !menu) {
			throw new Error("Expected suite menu controls to mount");
		}

		vi.spyOn(window, "innerWidth", "get").mockReturnValue(180);
		vi.spyOn(window, "innerHeight", "get").mockReturnValue(160);
		vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 118,
			width: 30,
			height: 30,
			top: 118,
			right: 30,
			bottom: 148,
			left: 0,
			toJSON: () => ({}),
		});
		vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 132,
			height: 72,
			top: 0,
			right: 132,
			bottom: 72,
			left: 0,
			toJSON: () => ({}),
		});

		trigger.click();

		expect(menu.hidden).toBe(false);
		expect(menu.style.getPropertyValue("left")).toBe("8px");
		expect(menu.style.getPropertyValue("top")).toBe("40px");
	});

	it("keeps the suite toolbar and card menus mutually exclusive", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const toolbarTrigger = root.querySelector<HTMLButtonElement>("[data-suite-toolbar-menu-trigger]");
		const toolbarMenu = root.querySelector<HTMLElement>("[data-suite-toolbar-menu]");
		const cardTrigger = root.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]');
		const cardMenu = root.querySelector<HTMLElement>('[data-suite-menu="suite-bunny"]');
		if (!toolbarTrigger || !toolbarMenu || !cardTrigger || !cardMenu) {
			throw new Error("Expected suite toolbar and card menu controls to mount");
		}

		toolbarTrigger.click();
		expect(toolbarMenu.hidden).toBe(false);
		expect(
			root.querySelector("[data-console-workspace-header]")?.getAttribute("data-suite-toolbar-menu-open"),
		).toBe("true");
		expect(cardMenu.hidden).toBe(true);

		cardTrigger.click();
		expect(toolbarMenu.hidden).toBe(true);
		expect(
			root.querySelector("[data-console-workspace-header]")?.getAttribute("data-suite-toolbar-menu-open"),
		).toBe("false");
		expect(toolbarTrigger.getAttribute("aria-expanded")).toBe("false");
		expect(cardMenu.hidden).toBe(false);

		toolbarTrigger.click();
		expect(toolbarMenu.hidden).toBe(false);
		expect(
			root.querySelector("[data-console-workspace-header]")?.getAttribute("data-suite-toolbar-menu-open"),
		).toBe("true");
		expect(cardMenu.hidden).toBe(true);
		expect(cardTrigger.getAttribute("aria-expanded")).toBe("false");
	});

	it("moves keyboard focus into suite menus and restores the trigger on Escape", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const toolbarTrigger = root.querySelector<HTMLButtonElement>("[data-suite-toolbar-menu-trigger]")!;
		toolbarTrigger.click();

		const toolbarMenu = root.querySelector<HTMLElement>("[data-suite-toolbar-menu]")!;
		const toolbarItems = Array.from(
			toolbarMenu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
		);
		expect(toolbarMenu.hidden).toBe(false);
		expect(document.activeElement).toBe(toolbarItems[0]);

		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "ArrowDown", bubbles: true,
		}));
		expect(document.activeElement).toBe(toolbarItems[1]);
		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "End", bubbles: true,
		}));
		expect(document.activeElement).toBe(toolbarItems[toolbarItems.length - 1]);
		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Home", bubbles: true,
		}));
		expect(document.activeElement).toBe(toolbarItems[0]);

		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape", bubbles: true,
		}));
		expect(toolbarMenu.hidden).toBe(true);
		expect(document.activeElement).toBe(toolbarTrigger);

		const cardTrigger = root.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')!;
		cardTrigger.click();

		const cardMenu = root.querySelector<HTMLElement>('[data-suite-menu="suite-bunny"]')!;
		expect(cardMenu.hidden).toBe(false);
		expect(document.activeElement).toBe(
			cardMenu.querySelector<HTMLButtonElement>('[role="menuitem"]'),
		);

		cardTrigger.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape", bubbles: true,
		}));
		expect(cardMenu.hidden).toBe(true);
		expect(document.activeElement).toBe(cardTrigger);
	});

	it("keeps suite delete confirmation modal focus inside and restores entry focus", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const openDeleteDialog = (): HTMLElement => {
			root
				.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')
				?.click();
			root
				.querySelector<HTMLElement>('[data-suite-card="suite-bunny"]')
				?.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
				?.click();

			const dialog = root.querySelector<HTMLElement>("[data-suite-delete-dialog]");
			if (!dialog) {
				throw new Error("Expected suite delete confirmation dialog to mount");
			}
			return dialog;
		};

		const dialog = openDeleteDialog();
		expect(document.activeElement).toBe(dialog);
		// ZP-2026-0097.5 第二批：删除确认内容接共享 dialog copy / title / body，
		// footer 使用 actions--comfortable，确认按钮为 danger。
		expect(dialog.querySelector(".pet-ui-dialog__copy .pet-ui-dialog__eyebrow")).not.toBeNull();
		expect(dialog.querySelector(".pet-ui-dialog__title")).not.toBeNull();
		expect(dialog.querySelector(".pet-ui-dialog__body")).not.toBeNull();
		expect(
			dialog.querySelector(".pet-ui-dialog__actions")?.classList.contains("pet-ui-dialog__actions--comfortable"),
		).toBe(true);
		const confirmAction = root.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")!;
		expect(confirmAction.classList.contains("pet-ui-button--danger")).toBe(true);
		expect(confirmAction.classList.contains("pet-ui-button--primary")).toBe(false);

		const controls = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button"));
		for (const control of controls) {
			const rect = control.getBoundingClientRect();
			vi.spyOn(control, "getClientRects").mockReturnValue(
				Object.assign([rect], { item: () => rect }),
			);
		}
		const pressTab = (shiftKey = false): void => {
			document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
				key: "Tab", shiftKey, bubbles: true, cancelable: true,
			}));
		};

		pressTab();
		expect(document.activeElement).toBe(controls[0]);
		pressTab(true);
		expect(document.activeElement).toBe(controls[controls.length - 1]);
		pressTab();
		expect(document.activeElement).toBe(controls[0]);

		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape", bubbles: true,
		}));
		expect(root.querySelector("[data-suite-delete-dialog]")).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-suite-menu-trigger="suite-bunny"]'),
		);

		openDeleteDialog();
		root
			.querySelector<HTMLElement>("[data-suite-delete-dialog]")
			?.querySelector<HTMLButtonElement>("[data-suite-delete-cancel]")
			?.click();
		expect(root.querySelector("[data-suite-delete-dialog]")).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-suite-menu-trigger="suite-bunny"]'),
		);

		openDeleteDialog();
		root
			.querySelector<HTMLElement>("[data-suite-delete-dialog]")
			?.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")
			?.click();
		await flushMicrotasks(12);

		expect(root.querySelector('[data-suite-card="suite-bunny"]')).toBeNull();
		// 被删卡片的菜单入口随 re-render 消失：确认流程仍持有焦点时回到工具条入口。
		expect(document.activeElement).toBe(
			root.querySelector("[data-suite-toolbar-menu-trigger]"),
		);
	});

	it("resets the active template-seeded suite from the suite panel", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		let preferences = readSandboxPreferences(storage);
		preferences = {
			...preferences,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 15_000,
			},
			appearanceSources: {
				idle: "data:image/png;base64,custom-idle",
			},
			suiteLibrary: {
				...preferences.suiteLibrary,
				suites: preferences.suiteLibrary.suites.map((suite) =>
					suite.id === "default-suite"
						? {
							...suite,
							restConfig: {
								...DEFAULT_PET_REST_CONFIG,
								idleRestDelayMs: 15_000,
							},
							appearanceSources: {
								idle: "data:image/png;base64,custom-idle",
							},
						}
						: suite,
				),
			},
		};
		commitSandboxPreferencesFromAnotherWindow(storage, () => preferences);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-suite-menu-trigger="default-suite"]',
			)
			?.click();
		root
			.querySelector<HTMLButtonElement>('[data-suite-action="reset-from-template"]')
			?.click();
		await flushMicrotasks(12);

		const persistedPreferences = readSandboxPreferences(storage);
		expect(persistedPreferences.suiteLibrary.suites[0]).toMatchObject({
			id: "default-suite",
			name: "猫娘小Z",
			appearanceSources: {},
		});
		// legacy restConfig 不再落盘；消费投影应恢复默认值。
		expect(
			sanitizeRestConfig(persistedPreferences.suiteLibrary.suites[0]?.restConfig),
		).toEqual(DEFAULT_PET_REST_CONFIG);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "已恢复默认",
			message: "猫娘小Z",
			tone: "success",
		});
	});

	it("adds a fresh default suite from the suite panel without switching to it", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		let preferences = readSandboxPreferences(storage);
		preferences = {
			...preferences,
			suiteLibrary: {
				activeSuiteId: "suite-bunny",
				suites: preferences.suiteLibrary.suites.filter(
					(suite) => suite.id !== "default-suite",
				),
			},
		};
		commitSandboxPreferencesFromAnotherWindow(storage, () => preferences);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const addDefaultButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-add-default]",
		);
		if (!addDefaultButton) {
			throw new Error("Expected add default suite button to mount");
		}

		addDefaultButton.click();
		await flushMicrotasks(12);

		const persistedPreferences = readSandboxPreferences(storage);
		expect(persistedPreferences.suiteLibrary.activeSuiteId).toBe("suite-bunny");
		expect(persistedPreferences.suiteLibrary.suites.map((suite) => suite.id)).toEqual([
			"suite-bunny",
			"suite-1",
		]);
		expect(persistedPreferences.suiteLibrary.suites[1]).toMatchObject({
			id: "suite-1",
			name: "猫娘小Z",
			provenance: {
				type: "template-seeded",
				templateId: "default-pet",
				templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
			},
		});
		expect(root.querySelector('[data-suite-card="suite-1"]')).not.toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "已添加默认套组",
			message: "猫娘小Z",
			tone: "success",
		});
	});

	it("confirms suite deletion and falls back when deleting the active suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-suite-menu-trigger="suite-bunny"]',
			)
			?.click();
		root
			.querySelector<HTMLElement>('[data-suite-card="suite-bunny"]')
			?.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
			?.click();

		const dialog = root.querySelector<HTMLElement>(
			"[data-suite-delete-dialog]",
		);
		const modal = root.querySelector<HTMLElement>("[data-suite-delete-modal]");
		const suitePanel = root.querySelector<HTMLElement>(
			'[data-console-panel="suite"]',
		);
		if (!dialog) {
			throw new Error("Expected suite delete confirmation dialog to mount");
		}
		if (!modal || !suitePanel) {
			throw new Error("Expected suite delete confirmation modal to mount");
		}

		expect(modal.contains(dialog)).toBe(true);
		expect(suitePanel.querySelector("[data-suite-delete-dialog]")).toBeNull();
		expect(dialog.textContent).toContain("棉花兔");
		expect(dialog.textContent).toContain("删除后会自动切换到其他套组");

		dialog
			.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")
			?.click();
		await flushMicrotasks(12);

		const persistedPreferences = readSandboxPreferences(storage);
		expect(persistedPreferences.suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(
			persistedPreferences.suiteLibrary.suites.map((suite) => suite.id),
		).toEqual(["default-suite"]);
		expect(root.querySelector('[data-suite-card="suite-bunny"]')).toBeNull();
		expect(root.querySelector("[data-suite-delete-dialog]")).toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已删除",
			message: "棉花兔",
			tone: "success",
		});
	});

	it("cancels suite deletion without changing preferences", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		const beforePreferences = readSandboxPreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-suite-menu-trigger="suite-bunny"]',
			)
			?.click();
		root
			.querySelector<HTMLElement>('[data-suite-card="suite-bunny"]')
			?.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
			?.click();

		const dialog = root.querySelector<HTMLElement>(
			"[data-suite-delete-dialog]",
		);
		if (!dialog) {
			throw new Error("Expected suite delete confirmation dialog to mount");
		}

		dialog
			.querySelector<HTMLButtonElement>("[data-suite-delete-cancel]")
			?.click();

		expect(readSandboxPreferences(storage)).toEqual(beforePreferences);
		expect(
			root.querySelector('[data-suite-card="suite-bunny"]'),
		).not.toBeNull();
		expect(root.querySelector("[data-suite-delete-dialog]")).toBeNull();
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "套组已删除" }),
		);
	});

	it("removes suite panel root listeners when the console unmounts", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);

		const dispose = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-suite-menu-trigger="suite-bunny"]',
			)
			?.click();
		root
			.querySelector<HTMLElement>('[data-suite-card="suite-bunny"]')
			?.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
			?.click();

		const dialog = root.querySelector<HTMLElement>(
			"[data-suite-delete-dialog]",
		);
		if (!dialog) {
			throw new Error("Expected suite delete confirmation dialog to mount");
		}

		dispose();
		root.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);

		expect(root.querySelector("[data-suite-delete-dialog]")).toBe(dialog);
	});

	it("exports the selected pet suite from its card menu and reports success", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const exportSuite = vi.fn(async () => ({
			status: "saved" as const,
			path: "/Users/example/Downloads/棉花兔.zpet",
		}));

		await seedTwoSuitePreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageExporter: { exportSuite },
		});
		openSuitePanel(root);

		const exportButton = root
			.querySelector<HTMLElement>('[data-suite-card="suite-bunny"]')
			?.querySelector<HTMLButtonElement>('[data-suite-action="export"]');

		if (!exportButton) {
			throw new Error("Expected suite card export action to mount");
		}

		exportButton.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(exportSuite).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({ activeSuiteId: "default-suite" }),
			}),
			"suite-bunny",
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已导出",
			message: "/Users/example/Downloads/棉花兔.zpet",
			tone: "success",
		});
	});

	it("reports export failure without changing the active pet suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const exportSuite = vi.fn(async () => ({
			status: "failed" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageExporter: { exportSuite },
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLElement>('[data-suite-card="default-suite"]')
			?.querySelector<HTMLButtonElement>('[data-suite-action="export"]')
			?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(exportSuite).toHaveBeenCalledWith(
			expect.anything(),
			"default-suite",
		);
		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "导出失败",
			message: "该套组素材暂时无法打包，请稍后重试。",
		});
	});

	it("reports when suite package export is cancelled before writing", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const exportSuite = vi.fn(async () => ({
			status: "cancelled" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageExporter: { exportSuite },
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLElement>('[data-suite-card="default-suite"]')
			?.querySelector<HTMLButtonElement>('[data-suite-action="export"]')
			?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "已取消导出",
			message: "没有写入 .zpet 文件。",
		});
	});

	it("imports a pet suite from the suite panel without switching the active suite", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-imported",
							name: "导入的桌宠",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		const importButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-import]",
		);
		if (!importButton) {
			throw new Error("Expected suite import button to mount");
		}

		importButton.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const persistedPreferences = readSandboxPreferences(storage);
		expect(importSuitePackage).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({
					activeSuiteId: "default-suite",
				}),
			}),
			expect.objectContaining({
				refreshPreferences: expect.any(Function),
				requiredAppearanceSlots: undefined,
			}),
		);
		expect(persistedPreferences.suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(
			root.querySelector('[data-suite-card="suite-imported"]'),
		).not.toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-suite-switch="suite-imported"]'),
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已导入",
			message: "已导入：导入的桌宠。当前桌宠未切换。",
			tone: "success",
		});
	});

	it("merges imported suite assets into the runtime registry so avatars resolve after import", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-imported",
							name: "导入的桌宠",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		// 回归场景（ZP-2026-0071 验收）：导入把包资产落盘后，窗口的 registry
		// 快照不含新头像资产，属性页头像退化为未设置。导入保存路径必须就地
		// 合并新条目。
		const registry: Record<string, unknown> = {};
		const appDataAssetStoreDriver = {
			async readIndexJson() {
				return JSON.stringify({
					version: 1,
					assets: [
						{
							assetId: "user:imported/pkg-1/avatar-1",
							src: "asset://localhost/imported/pkg-1/avatar-1.png",
							mime: "image/png",
							size: 4,
							source: "imported",
							packageId: "pkg-1",
						},
					],
				});
			},
			async writeIndexJson() {},
			async writeAssetFile(path: string) {
				return path;
			},
			async deleteAssetFile() {},
			async resolveAssetFilePath(path: string) {
				return `/abs/${path}`;
			},
			assetPathToSrc: (path: string) => `asset://resolved${path}`,
		};

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
			installedAssetRegistry: registry as never,
			appDataAssetStoreDriver: appDataAssetStoreDriver as never,
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(registry["user:imported/pkg-1/avatar-1"]).toEqual({
			type: "user",
			assetId: "user:imported/pkg-1/avatar-1",
			src: "asset://resolved/abs/imported/pkg-1/avatar-1.png",
			hitTestSrc: "asset://resolved/abs/imported/pkg-1/avatar-1.png",
		});
	});

	it("imports a pet suite directory from the suite panel without switching the active suite", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn();
		const importSuitePackageDirectory = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-directory-imported",
							name: "目录桌宠",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage,
				importSuitePackageDirectory,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import-directory]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const persistedPreferences = readSandboxPreferences(storage);
		expect(importSuitePackage).not.toHaveBeenCalled();
		expect(importSuitePackageDirectory).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({
					activeSuiteId: "default-suite",
				}),
			}),
			expect.objectContaining({
				refreshPreferences: expect.any(Function),
				requiredAppearanceSlots: undefined,
			}),
		);
		expect(persistedPreferences.suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(
			root.querySelector('[data-suite-card="suite-directory-imported"]'),
		).not.toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已导入",
			message: "已导入：目录桌宠。当前桌宠未切换。",
			tone: "success",
		});
	});

	it("installs a hatch-generated zpet package without switching the active suite", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage: PetSuitePackageImporter["importSuitePackage"] =
			vi.fn(async (preferences) => ({
			status: "imported" as const,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-hatch",
							name: "Hatch 小Z",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		const hatchImportButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-hatch-import]",
		);
		if (!hatchImportButton) {
			throw new Error("Expected hatch import button to mount");
		}

		expect(hatchImportButton.textContent?.trim()).toBe("安装 Hatch 结果");

		hatchImportButton.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const persistedPreferences = readSandboxPreferences(storage);
		expect(importSuitePackage).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({
					activeSuiteId: "default-suite",
				}),
			}),
			expect.objectContaining({
				refreshPreferences: expect.any(Function),
				requiredAppearanceSlots: expect.arrayContaining([
					"idle",
					"working",
					"rest-looking",
					"expression-confused",
				]),
			}),
		);
		expect(
			vi.mocked(importSuitePackage).mock.calls[0]?.[1]?.requiredAppearanceSlots,
		).toHaveLength(17);
		expect(persistedPreferences.suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(root.querySelector('[data-suite-card="suite-hatch"]')).not.toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-suite-switch="suite-hatch"]'),
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "Hatch 桌宠已安装",
			message:
				"已安装：Hatch 小Z。含 17 个素材、18 个图库项、含预览图；当前桌宠未切换。",
			tone: "success",
		});
	});

	it("shows a hatch package contact sheet review before installing", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const openedPackage = createOpenedHatchPackageReview();
		const objectUrl = "blob:hatch-preview";
		const createObjectURL = vi.fn(() => objectUrl);
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);

		const openSuitePackageForReview: NonNullable<
			PetSuitePackageImporter["openSuitePackageForReview"]
		> = vi.fn(async () => ({
			status: "opened" as const,
			package: openedPackage,
		}));
		const importOpenedSuitePackage: NonNullable<
			PetSuitePackageImporter["importOpenedSuitePackage"]
		> = vi.fn(async (preferences, reviewedPackage) => ({
			status: "imported" as const,
			summary: reviewedPackage.summary,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-hatch",
							name: "Hatch 小Z",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview,
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const review = root.querySelector<HTMLElement>("[data-suite-hatch-review]");
		expect(review).not.toBeNull();
		expect(review?.classList.contains("pet-ui-secondary-window-modal")).toBe(
			true,
		);
		expect(review?.querySelector(".pet-ui-secondary-window")).not.toBeNull();
		expect(
			root.querySelector("[data-suite-workspace]")?.contains(review),
		).toBe(false);
		expect(openSuitePackageForReview).toHaveBeenCalledWith(
			expect.objectContaining({
				requiredAppearanceSlots: expect.arrayContaining([
					"idle",
					"working",
					"expression-confused",
				]),
			}),
		);
		expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
		expect(
			root.querySelector<HTMLImageElement>("[data-suite-hatch-preview]")?.src,
		).toBe(objectUrl);
		expect(
			root.querySelector("[data-suite-hatch-preview-kind]"),
		).toBeNull();
		expect(
			root
				.querySelector<HTMLElement>("[data-suite-hatch-review-summary]")
				?.textContent,
		).toContain("来源：.zpet；含 17 个素材、18 个图库项、2 条动作链路、含预览图");
		expect(
			root
				.querySelector<HTMLElement>("[data-suite-hatch-review-meta]")
				?.textContent,
		).toContain("Hatch Package");
		expect(
			root
				.querySelector<HTMLElement>("[data-suite-hatch-review-meta]")
				?.textContent,
		).toContain("Z-Pet");
		expect(importOpenedSuitePackage).not.toHaveBeenCalled();

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-confirm]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importOpenedSuitePackage).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({
					activeSuiteId: "default-suite",
				}),
			}),
			openedPackage,
			expect.objectContaining({
				refreshPreferences: expect.any(Function),
				requiredAppearanceSlots: expect.any(Array),
			}),
		);
		expect(root.querySelector("[data-suite-hatch-review]")).toBeNull();
		expect(revokeObjectURL).toHaveBeenCalledWith(objectUrl);
		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(root.querySelector('[data-suite-card="suite-hatch"]')).not.toBeNull();
	});

	it("cancels hatch package review without installing", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const objectUrl = "blob:hatch-preview";
		const createObjectURL = vi.fn(() => objectUrl);
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const importOpenedSuitePackage = vi.fn(async () => ({
			status: "cancelled" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview: vi.fn(async () => ({
					status: "opened" as const,
					package: createOpenedHatchPackageReview(),
				})),
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		root.querySelector<HTMLButtonElement>("[data-suite-hatch-cancel]")?.click();

		expect(importOpenedSuitePackage).not.toHaveBeenCalled();
		expect(root.querySelector("[data-suite-hatch-review]")).toBeNull();
		expect(revokeObjectURL).toHaveBeenCalledWith(objectUrl);
		expect(readSandboxPreferences(storage).suiteLibrary.suites).toHaveLength(1);
	});

	it("closes hatch package review with Escape without installing", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const objectUrl = "blob:hatch-preview";
		const OriginalURL = URL;
		const createObjectURL = vi.fn(() => objectUrl);
		const revokeObjectURL = vi.fn();
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const importOpenedSuitePackage = vi.fn(async () => ({
			status: "cancelled" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview: vi.fn(async () => ({
					status: "opened" as const,
					package: createOpenedHatchPackageReview(),
				})),
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		root.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);

		expect(importOpenedSuitePackage).not.toHaveBeenCalled();
		expect(root.querySelector("[data-suite-hatch-review]")).toBeNull();
		expect(revokeObjectURL).toHaveBeenCalledWith(objectUrl);
		expect(readSandboxPreferences(storage).suiteLibrary.suites).toHaveLength(1);
	});

	it("reviews and enables the package persona before importing", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const openedPackage = createOpenedHatchPackageReview({
			persona: {
				schemaVersion: 1,
				identity: {
					name: "小火花",
					shortDescription: "会陪主人赶工的打气小精灵",
				},
				soul: { coreTraits: ["温柔", "元气"] },
				speechStyle: {
					tone: "元气",
					exampleLines: ["今天也一起加油吧。", "累了就先靠一会儿。"],
				},
			},
		});
		const objectUrl = "blob:persona-preview";
		const createObjectURL = vi.fn(() => objectUrl);
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const openSuitePackageForReview: NonNullable<
			PetSuitePackageImporter["openSuitePackageForReview"]
		> = vi.fn(async () => ({
			status: "opened" as const,
			package: openedPackage,
		}));
		const importOpenedSuitePackage: NonNullable<
			PetSuitePackageImporter["importOpenedSuitePackage"]
		> = vi.fn(async (preferences, reviewedPackage) => ({
			status: "imported" as const,
			summary: reviewedPackage.summary,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-imported",
							name: "Imported Archive Pet",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview,
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const personaSection = root.querySelector<HTMLElement>(
			"[data-suite-hatch-review-persona]",
		);
		const personaToggle = root.querySelector<HTMLInputElement>(
			"[data-suite-hatch-persona-trust]",
		);

		expect(personaSection).not.toBeNull();
		expect(personaToggle?.checked).toBe(true);
		expect(personaSection?.querySelector<HTMLDetailsElement>("details")?.open).toBe(false);
		expect(personaSection?.querySelector("summary")?.textContent).toContain("身份简介 12 字");
		expect(personaSection?.querySelector("summary")?.textContent).toContain("示例台词 2 条");
		expect(personaSection?.textContent).toContain("检查并启用人格");
		expect(personaSection?.textContent).toContain("小火花");
		expect(personaSection?.textContent).toContain("会陪主人赶工的打气小精灵");
		expect(personaSection?.textContent).toContain("性格与语气");
		expect(personaSection?.textContent).toContain("今天也一起加油吧。");
		expect(personaSection?.textContent).toContain("私人记忆不会随包导入");
		personaSection?.querySelector<HTMLDetailsElement>("details summary")?.click();
		expect(personaSection?.querySelector<HTMLDetailsElement>("details")?.open).toBe(true);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-confirm]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importOpenedSuitePackage).toHaveBeenCalledWith(
			expect.anything(),
			openedPackage,
			expect.objectContaining({ trustImportedPersona: true }),
		);
	});

	it("can disable the package persona during review before importing", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const openedPackage = createOpenedHatchPackageReview({
			persona: {
				schemaVersion: 1,
				identity: { name: "小火花" },
				soul: { coreTraits: ["温柔"] },
				speechStyle: { tone: "元气" },
			},
		});
		const objectUrl = "blob:persona-preview";
		const createObjectURL = vi.fn(() => objectUrl);
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const importOpenedSuitePackage: NonNullable<
			PetSuitePackageImporter["importOpenedSuitePackage"]
		> = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-imported",
							name: "Imported Archive Pet",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview: vi.fn(async () => ({
					status: "opened" as const,
					package: openedPackage,
				})),
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const personaToggle = root.querySelector<HTMLInputElement>(
			"[data-suite-hatch-persona-trust]",
		);
		expect(personaToggle).not.toBeNull();
		personaToggle?.click();

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-confirm]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importOpenedSuitePackage).toHaveBeenCalledWith(
			expect.anything(),
			openedPackage,
			expect.objectContaining({ trustImportedPersona: false }),
		);
	});

	it("reviews and enables the package knowledge skill before importing", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const openedPackage = createOpenedHatchPackageReview({
			knowledgeSkill: {
				schemaVersion: 1,
				kind: "lore",
				text: "# 星穹列车\n\n流萤在星穹列车上担任见习队员。",
				source: "作者手记",
				spoilerPolicy: "mixed",
			},
		});
		const createObjectURL = vi.fn(() => "blob:knowledge-preview");
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const importOpenedSuitePackage: NonNullable<
			PetSuitePackageImporter["importOpenedSuitePackage"]
		> = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-imported",
							name: "Imported Archive Pet",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview: vi.fn(async () => ({
					status: "opened" as const,
					package: openedPackage,
				})),
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const knowledgeSection = root.querySelector<HTMLElement>(
			"[data-suite-hatch-review-knowledge]",
		);
		const knowledgeToggle = root.querySelector<HTMLInputElement>(
			"[data-suite-hatch-knowledge-trust]",
		);

		expect(knowledgeSection).not.toBeNull();
		expect(knowledgeToggle?.checked).toBe(true);
		expect(knowledgeSection?.querySelector<HTMLDetailsElement>("details")?.open).toBe(false);
		expect(knowledgeSection?.querySelector("summary")?.textContent).toContain("部分剧透");
		expect(knowledgeSection?.textContent).toContain("检查并启用角色知识");
		expect(knowledgeSection?.textContent).toContain("作者手记");
		expect(knowledgeSection?.textContent).toContain("部分剧透");
		expect(knowledgeSection?.textContent).toContain("字");
		expect(knowledgeSection?.textContent).toContain("只读资料");
		expect(knowledgeSection?.textContent).toContain("不会执行其中内容");
		knowledgeSection?.querySelector<HTMLDetailsElement>("details summary")?.click();
		expect(knowledgeSection?.querySelector<HTMLDetailsElement>("details")?.open).toBe(true);
		expect(knowledgeSection?.querySelector("[data-suite-hatch-review-knowledge-text]")?.textContent).toContain("流萤");

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-confirm]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importOpenedSuitePackage).toHaveBeenCalledWith(
			expect.anything(),
			openedPackage,
			expect.objectContaining({ trustImportedKnowledgeSkill: true }),
		);
	});

	it("can disable the package knowledge skill during review before importing", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const openedPackage = createOpenedHatchPackageReview({
			knowledgeSkill: {
				schemaVersion: 1,
				kind: "lore",
				text: "虚构角色档案。",
			},
		});
		const createObjectURL = vi.fn(() => "blob:knowledge-disable-preview");
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const importOpenedSuitePackage: NonNullable<
			PetSuitePackageImporter["importOpenedSuitePackage"]
		> = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-imported",
							name: "Imported Archive Pet",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview: vi.fn(async () => ({
					status: "opened" as const,
					package: openedPackage,
				})),
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const knowledgeToggle = root.querySelector<HTMLInputElement>(
			"[data-suite-hatch-knowledge-trust]",
		);
		expect(knowledgeToggle).not.toBeNull();
		knowledgeToggle?.click();

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-confirm]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importOpenedSuitePackage).toHaveBeenCalledWith(
			expect.anything(),
			openedPackage,
			expect.objectContaining({ trustImportedKnowledgeSkill: false }),
		);
	});

	it("shows a package asset fallback when no package preview is present", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const objectUrl = "blob:hatch-asset-fallback";
		const createObjectURL = vi.fn(() => objectUrl);
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const openSuitePackageForReview = vi.fn(async () => ({
			status: "opened" as const,
			package: createOpenedHatchPackageReview({
				summary: {
					suiteName: "Hatch 小Z",
					assetCount: 17,
					galleryItemCount: 17,
					routeCount: 0,
					hasPreview: false,
				},
				preview: {
					kind: "asset-fallback",
					mime: "image/webp",
					bytes: new Uint8Array([1, 2, 3]),
					size: 3,
					assetId: "idle",
				},
			}),
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				openSuitePackageForReview,
				importOpenedSuitePackage: vi.fn(async () => ({
					status: "cancelled" as const,
				})),
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(
			root.querySelector<HTMLImageElement>("[data-suite-hatch-preview]")?.src,
		).toBe(objectUrl);
		expect(
			root.querySelector("[data-suite-hatch-preview-kind]"),
		).toBeNull();
		expect(
			root
				.querySelector<HTMLElement>("[data-suite-hatch-review-summary]")
				?.textContent,
		).toContain("来源：.zpet；含 17 个素材、17 个图库项、使用素材预览");
	});

	it("reviews package directory imports before creating a local suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const objectUrl = "blob:directory-preview";
		const createObjectURL = vi.fn(() => objectUrl);
		const revokeObjectURL = vi.fn();
		const OriginalURL = URL;
		class MockURL extends OriginalURL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		}
		vi.stubGlobal("URL", MockURL);
		const openedPackage = createOpenedHatchPackageReview({
			bytes: undefined,
			entries: {
				"manifest.json": new Uint8Array([1, 2, 3]),
			},
			summary: {
				sourceKind: "directory",
				packageName: "Directory Package",
				packageId: "directory-package",
				author: "Suite Author",
				version: "2.0.0",
				suiteName: "目录桌宠",
				assetCount: 3,
				galleryItemCount: 4,
				routeCount: 1,
				hasPreview: true,
			},
		});
		const openSuitePackageDirectoryForReview: NonNullable<
			PetSuitePackageImporter["openSuitePackageDirectoryForReview"]
		> = vi.fn(async () => ({
			status: "opened" as const,
			package: openedPackage,
		}));
		const importOpenedSuitePackage: NonNullable<
			PetSuitePackageImporter["importOpenedSuitePackage"]
		> = vi.fn(async (preferences, reviewedPackage) => ({
			status: "imported" as const,
			summary: reviewedPackage.summary,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-directory",
							name: "目录桌宠",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				importSuitePackageDirectory: vi.fn(async () => ({
					status: "cancelled" as const,
				})),
				openSuitePackageDirectoryForReview,
				importOpenedSuitePackage,
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import-directory]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(openSuitePackageDirectoryForReview).toHaveBeenCalledTimes(1);
		expect(
			root
				.querySelector<HTMLElement>("[data-suite-hatch-review-summary]")
				?.textContent,
		).toContain("来源：目录；含 3 个素材、4 个图库项、1 条动作链路、含预览图");
		expect(
			root
				.querySelector<HTMLElement>("[data-suite-hatch-review-meta]")
				?.textContent,
		).toContain("Directory Package");

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-confirm]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importOpenedSuitePackage).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({
					activeSuiteId: "default-suite",
				}),
			}),
			openedPackage,
			expect.objectContaining({
				refreshPreferences: expect.any(Function),
			}),
		);
		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(root.querySelector('[data-suite-card="suite-directory"]')).not.toBeNull();
		expect(revokeObjectURL).toHaveBeenCalledWith(objectUrl);
	});

	it("imports hatch packages from refreshed preferences to preserve concurrent updates", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async (_preferences, context) => {
			const latestPreferences = await context?.refreshPreferences?.();

			if (!latestPreferences) {
				throw new Error("Expected import context to refresh preferences");
			}

			return {
				status: "imported" as const,
				preferences: {
					...latestPreferences,
					suiteLibrary: {
						...latestPreferences.suiteLibrary,
						suites: [
							...latestPreferences.suiteLibrary.suites,
							{
								id: "suite-hatch",
								name: "Hatch 小Z",
								restConfig: DEFAULT_PET_REST_CONFIG,
								appearanceSources: {},
								appearanceRefs: {},
								actionEditorActionGroupSettings: {},
								createdActionGroups: [],
								galleryItems: [],
							},
						],
					},
				},
			};
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		// 模拟另一窗口并发提交：直接推进 sandbox canonical revision。
		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			petScale: 1.4,
		}));

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const persistedPreferences = readSandboxPreferences(storage);
		expect(persistedPreferences.petScale).toBe(1.4);
		expect(persistedPreferences.suiteLibrary.suites.map((suite) => suite.id)).toEqual([
			"default-suite",
			"suite-hatch",
		]);
	});

	it("focuses the action editor navigation after switching to the imported hatch suite", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-hatch",
							name: "Hatch 小Z",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
							galleryItems: [],
						},
					],
				},
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const switchAction = root.querySelector<HTMLButtonElement>(
			'[data-suite-switch="suite-hatch"]',
		);
		if (!switchAction) {
			throw new Error("Expected imported suite switch button to mount");
		}

		switchAction.click();
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			"suite-hatch",
		);
		expect(document.activeElement).toBe(
			root.querySelector('[data-console-nav="blueprint"]'),
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "桌宠套组已切换",
			message: "Hatch 小Z",
			tone: "success",
		});
	});

	it("reports import failure when no new suite can be identified", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "导入失败",
			message: "导入桌宠包失败，请确认文件完整后重试。",
		});
	});

	it("does not show an error when suite package import is cancelled", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async () => ({
			status: "cancelled" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "导入失败" }),
		);
	});

	it("reports suite package import failure without switching the active suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async () => ({
			status: "failed" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "导入失败",
			message: "导入桌宠包失败，请确认文件完整后重试。",
		});
	});

	it("reports suite package open failures with a specific message", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async () => ({
			status: "failed" as const,
			reason: "open-failed" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "导入失败",
			message: "无法读取桌宠包文件，请确认文件未损坏后重试。",
		});
	});

	it("reports invalid hatch packages with QA and package guidance", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async () => ({
			status: "failed" as const,
			reason: "archive-invalid" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "安装失败",
			message: "Hatch .zpet 内容无效，请重新运行 QA 和 package 后重试。",
		});
	});

	it("reports incomplete hatch package coverage with QA and package guidance", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async () => ({
			status: "failed" as const,
			reason: "required-appearance-missing" as const,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "安装失败",
			message: "Hatch .zpet 缺少必需动作素材，请重新运行 QA 和 package 后重试。",
		});
	});

	it("imports repeated suite packages as new local copies", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const preferencesBeforeImport = loadPetPreferences(storage);
		const { aiPersona: _importedCopyPersona, ...importedCopyBase } =
			preferencesBeforeImport.suiteLibrary.suites[0] ?? {};
		const importedPreferences = {
			...preferencesBeforeImport,
			suiteLibrary: {
				activeSuiteId: preferencesBeforeImport.suiteLibrary.activeSuiteId,
				suites: [
					...preferencesBeforeImport.suiteLibrary.suites,
					{
						...importedCopyBase,
						id: "suite-1",
						name: "Imported Copy",
						provenance: { type: "imported" as const },
					},
				],
			},
		};
		const importSuitePackage = vi.fn(async () => ({
			status: "imported" as const,
			preferences: importedPreferences,
			summary: {
				suiteName: "Imported Copy",
				assetCount: 1,
				galleryItemCount: 1,
				hasPreview: false,
			},
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).suiteLibrary).toMatchObject({
			activeSuiteId: importedPreferences.suiteLibrary.activeSuiteId,
			suites: [
				expect.objectContaining({ id: "default-suite" }),
				expect.objectContaining({
					id: "suite-1",
					name: "Imported Copy",
					provenance: { type: "imported" },
				}),
			],
		});
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已导入",
			message:
				"已导入：Imported Copy。含 1 个素材、1 个图库项、使用素材预览；当前桌宠未切换。",
			tone: "success",
		});
	});

	it("installs repeated hatch packages as new local copies", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const preferencesBeforeImport = loadPetPreferences(storage);
		const { aiPersona: _hatchCopyPersona, ...hatchCopyBase } =
			preferencesBeforeImport.suiteLibrary.suites[0] ?? {};
		const importedPreferences = {
			...preferencesBeforeImport,
			suiteLibrary: {
				activeSuiteId: preferencesBeforeImport.suiteLibrary.activeSuiteId,
				suites: [
					...preferencesBeforeImport.suiteLibrary.suites,
					{
						...hatchCopyBase,
						id: "suite-1",
						name: "Hatch 小Z",
						provenance: { type: "imported" as const },
					},
				],
			},
		};
		const importSuitePackage = vi.fn(async () => ({
			status: "imported" as const,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
			preferences: importedPreferences,
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-hatch-import]")?.click();
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).suiteLibrary).toMatchObject({
			activeSuiteId: importedPreferences.suiteLibrary.activeSuiteId,
			suites: [
				expect.objectContaining({ id: "default-suite" }),
				expect.objectContaining({
					id: "suite-1",
					name: "Hatch 小Z",
					provenance: { type: "imported" },
				}),
			],
		});
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "Hatch 桌宠已安装",
			message:
				"已安装：Hatch 小Z。含 17 个素材、18 个图库项、含预览图；当前桌宠未切换。",
			tone: "success",
		});
	});

	it("prevents duplicate suite imports while one import is pending", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		let resolveImport: (value: { status: "cancelled" }) => void = () => {
			throw new Error("Import promise resolver was not initialized");
		};
		const importSuitePackage = vi.fn(
			() =>
				new Promise<{ status: "cancelled" }>((resolve) => {
					resolveImport = resolve;
				}),
		);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		const importButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-import]",
		);
		const hatchImportButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-hatch-import]",
		);
		const importDirectoryButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-import-directory]",
		);
		if (!importButton) {
			throw new Error("Expected suite import button to mount");
		}
		if (!hatchImportButton || !importDirectoryButton) {
			throw new Error("Expected hatch import button to mount");
		}

		importButton.click();
		hatchImportButton.click();

		expect(importSuitePackage).toHaveBeenCalledTimes(1);
		expect(importButton.disabled).toBe(true);
		expect(importDirectoryButton.disabled).toBe(true);
		expect(hatchImportButton.disabled).toBe(true);
		expect(importButton.textContent?.trim()).toBe("导入中…");
		expect(hatchImportButton.textContent?.trim()).toBe("安装 Hatch 结果");
		expect(
			root
				.querySelector<HTMLElement>('[data-console-panel="suite"]')
				?.getAttribute("aria-busy"),
		).toBe("true");

		resolveImport({ status: "cancelled" });
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importButton.disabled).toBe(false);
		expect(importDirectoryButton.disabled).toBe(false);
		expect(hatchImportButton.disabled).toBe(false);
		expect(importButton.textContent?.trim()).toBe("导入文件");
		expect(
			root
				.querySelector<HTMLElement>('[data-console-panel="suite"]')
				?.getAttribute("aria-busy"),
		).toBeNull();
	});

	it("labels the hatch install action while a hatch package import is pending", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		let resolveImport: (value: { status: "cancelled" }) => void = () => {
			throw new Error("Import promise resolver was not initialized");
		};
		const importSuitePackage = vi.fn(
			() =>
				new Promise<{ status: "cancelled" }>((resolve) => {
					resolveImport = resolve;
				}),
		);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		const importButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-import]",
		);
		const hatchImportButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-hatch-import]",
		);
		const importDirectoryButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-import-directory]",
		);
		if (!importButton || !hatchImportButton || !importDirectoryButton) {
			throw new Error("Expected suite import buttons to mount");
		}

		hatchImportButton.click();

		expect(importSuitePackage).toHaveBeenCalledTimes(1);
		expect(importButton.disabled).toBe(true);
		expect(importDirectoryButton.disabled).toBe(true);
		expect(hatchImportButton.disabled).toBe(true);
		expect(importButton.textContent?.trim()).toBe("导入文件");
		expect(hatchImportButton.textContent?.trim()).toBe("安装中…");
		expect(
			root
				.querySelector<HTMLElement>('[data-console-panel="suite"]')
				?.getAttribute("aria-busy"),
		).toBe("true");

		resolveImport({ status: "cancelled" });
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importButton.disabled).toBe(false);
		expect(hatchImportButton.disabled).toBe(false);
		expect(hatchImportButton.textContent?.trim()).toBe("安装 Hatch 结果");
		expect(
			root
				.querySelector<HTMLElement>('[data-console-panel="suite"]')
				?.getAttribute("aria-busy"),
		).toBeNull();
	});

	it("renders a pet suite module that lists the active suite and switches through preferences service", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const installedAssetStoreIndex: InstalledAssetStoreIndex = {
			version: 1,
			assets: [
				{
					assetId: "user:upload/bunny-gallery",
					src: "data:image/png;base64,bunny-gallery",
					mime: "image/png",
					size: 2048,
					imageSize: { width: 256, height: 128 },
					source: "upload",
				},
				{
					assetId: "user:imported/fox-pack/fox-gallery",
					src: "data:image/webp;base64,fox-gallery",
					mime: "image/webp",
					size: 4096,
					imageSize: { width: 512, height: 384 },
					source: "imported",
					packageId: "fox-pack",
				},
			],
		};

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,bunny-idle",
				working: "data:image/png;base64,bunny-working",
			},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "bunny-wave",
					name: "挥手",
					stateGroupId: "user-feedback",
					visualSlot: "feedback-shy",
					durationMs: 1500,
					selectedAppliedActionId: null,
				},
			],
			galleryItems: [
				{
					id: "bunny-gallery",
					assetId: "user:upload/bunny-gallery",
					name: "棉花兔图库",
					originalImageName: "bunny.png",
					userImageName: "bunny.png",
					src: "data:image/png;base64,bunny-gallery",
				},
			],
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-bunny",
				suites: [
					{
						id: "suite-bunny",
						name: "棉花兔",
						restConfig: {
							...DEFAULT_PET_REST_CONFIG,
							idleRestDelayMs: 12_000,
							restDurationMs: 4_500,
						},
						appearanceSources: {
							idle: "data:image/png;base64,bunny-idle",
							working: "data:image/png;base64,bunny-working",
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [
							{
								id: "bunny-wave",
								name: "挥手",
								stateGroupId: "user-feedback",
								visualSlot: "feedback-shy",
								durationMs: 1500,
								selectedAppliedActionId: null,
							},
						],
						galleryItems: [
							{
								id: "bunny-gallery",
								assetId: "user:upload/bunny-gallery",
								name: "棉花兔图库",
								originalImageName: "bunny.png",
								userImageName: "bunny.png",
								src: "data:image/png;base64,bunny-gallery",
							},
						],
						aiPersona: {
							schemaVersion: 1,
							identity: { name: "棉花兔" },
							soul: { coreTraits: ["温柔 70", "毒舌 10", "幽默 40", "话痨 55"] },
							speechStyle: { tone: "温柔 70 · 话痨 55" },
							memorySummary: "喜欢胡萝卜。",
						},
					},
					{
						id: "suite-fox",
						name: "夜巡狐",
						provenance: { type: "imported", packageId: "fox-pack" },
						// legacy restConfig 会被存储管线剥离；idle 延迟用 schedulerConfig 表达。
						schedulerConfig: {
							freeActivityDelayMs: 30_000,
							freeActivityDelayJitterMs: DEFAULT_PET_REST_CONFIG.idleRestDelayJitterMs,
						},
						appearanceSources: {
							working: "data:image/png;base64,fox-working",
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "fox-gallery",
								assetId: "user:imported/fox-pack/fox-gallery",
								name: "夜巡狐图库",
								originalImageName: "fox.png",
								userImageName: "fox.png",
								src: "data:image/webp;base64,fox-gallery",
							},
						],
						aiPersona: {
							schemaVersion: 1,
							identity: { name: "夜巡狐" },
							soul: { coreTraits: ["温柔 25", "毒舌 65", "幽默 82", "话痨 40"] },
							speechStyle: { tone: "幽默 82 · 毒舌 65" },
							memorySummary: "喜欢夜间巡逻。",
						},
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			installedAssetStoreIndex,
		});
		openSuitePanel(root);

		expect(root.querySelector('[data-console-panel="suite"]')).not.toBeNull();
		expect(root.querySelector("[data-suite-library]")).not.toBeNull();
		expect(root.querySelector("[data-suite-workspace]")).not.toBeNull();
		expect(root.querySelector("[data-suite-list]")).not.toBeNull();
		expect(root.querySelector("[data-suite-detail]")).toBeNull();
		expect(root.querySelector("[data-suite-active-name]")?.textContent).toBe(
			"棉花兔",
		);
		const suiteCards = Array.from(root.querySelectorAll("[data-suite-card]"));
		expect(suiteCards).toHaveLength(2);
		expect(suiteCards.map((card) => card.getAttribute("data-suite-card"))).toEqual([
			"suite-bunny",
			"suite-fox",
		]);
		const bunnyCard = root.querySelector<HTMLElement>(
			'[data-suite-card="suite-bunny"]',
		);
		const foxCard = root.querySelector<HTMLElement>(
			'[data-suite-card="suite-fox"]',
		);
		if (!bunnyCard || !foxCard) {
			throw new Error("Expected suite asset rows to mount");
		}
		expect(
			bunnyCard.getAttribute("data-suite-active"),
		).toBe("true");
		expect(
			bunnyCard.querySelector("[data-suite-preview-stage]"),
		).not.toBeNull();
		expect(
			bunnyCard.querySelectorAll("[data-suite-preview-frame]"),
		).toHaveLength(1);
		expect(
			bunnyCard.querySelector<HTMLImageElement>("[data-suite-preview-frame]")
				?.getAttribute("src"),
		).toBe("data:image/png;base64,bunny-idle");
		expect(bunnyCard.querySelector(".pet-console-suite-card__status")?.textContent).toBe("当前使用");
		const bunnyContent = bunnyCard.querySelector<HTMLElement>(".pet-console-suite-card__content");
		expect(bunnyContent?.textContent).toContain("本地创建 · 3 张图片 · 18 个动作组");
		expect(bunnyContent?.textContent).not.toContain("核心状态");
		expect(bunnyContent?.textContent).not.toContain("图库 1 项");
		expect(bunnyCard.querySelector(".pet-console-suite-card__coverage")).toBeNull();
		expect(bunnyCard.querySelector<HTMLButtonElement>(".pet-console-suite-card__active-action")?.disabled).toBe(true);
		expect(
			bunnyCard.querySelector<HTMLButtonElement>(
				'[data-suite-switch="suite-bunny"]',
			),
		).toBeNull();
		const detailsTrigger = bunnyCard.querySelector<HTMLButtonElement>("[data-suite-details]");
		const detailsDialog = bunnyCard.querySelector<HTMLElement>("[data-suite-details-dialog]");
		expect(detailsTrigger).not.toBeNull();
		expect(detailsDialog?.hidden).toBe(true);
		expect(detailsDialog?.textContent).toContain("3 张");
		expect(detailsDialog?.textContent).toContain("核心状态");
		expect(detailsDialog?.textContent).toContain("2 / 6 核心素材");
		expect(detailsDialog?.textContent).toContain("2 KB");
		expect(detailsDialog?.textContent).toContain("最大 256px");
		detailsTrigger?.click();
		expect(detailsDialog?.hidden).toBe(false);
		root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(detailsDialog?.hidden).toBe(true);
		const foxContent = foxCard.querySelector<HTMLElement>(".pet-console-suite-card__content");
		expect(foxContent?.textContent).toContain("导入包 · 2 张图片 · 17 个动作组");
		expect(foxContent?.textContent).not.toContain("图库 1 项");
		expect(foxContent?.textContent).not.toContain("WebP");
		const foxDetailsDialog = foxCard.querySelector<HTMLElement>("[data-suite-details-dialog]");
		expect(foxDetailsDialog?.textContent).toContain("4 KB");
		expect(foxDetailsDialog?.textContent).toContain("WebP");
		expect(foxDetailsDialog?.textContent).toContain("最大 512px");

		root
			.querySelector<HTMLButtonElement>('[data-suite-switch="suite-fox"]')
			?.click();

		await flushMicrotasks(12);
		const savedPreferences = readSandboxPreferences(storage);
		expect(savedPreferences.suiteLibrary.activeSuiteId).toBe("suite-fox");
		// legacy restConfig 不落盘；idle 延迟的现代承载是 schedulerConfig.freeActivityDelayMs。
		const foxSuite = savedPreferences.suiteLibrary.suites.find(
			(suite) => suite.id === "suite-fox",
		);
		expect(foxSuite?.schedulerConfig?.freeActivityDelayMs).toBe(30_000);
		expect(savedPreferences.appearanceSources).toEqual({
			working: "data:image/png;base64,fox-working",
		});
		expect(root.querySelector("[data-suite-active-name]")?.textContent).toBe(
			"夜巡狐",
		);
		expect(root.querySelector("[data-suite-detail]")).toBeNull();
		expect(
			Array.from(root.querySelectorAll("[data-suite-card]")).map((card) =>
				card.getAttribute("data-suite-card")
			),
		).toEqual(["suite-fox", "suite-bunny"]);
		expect(
			root
				.querySelector('[data-suite-card="suite-fox"]')
				?.getAttribute("data-suite-active"),
		).toBe("true");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "桌宠套组已切换",
			message: "夜巡狐",
			tone: "success",
		});

		// Switching rebuilds the suite cards. Details controls must continue to
		// work on the freshly rendered card instead of only the initial markup.
		const rerenderedFoxCard = root.querySelector<HTMLElement>(
			'[data-suite-card="suite-fox"]',
		);
		const rerenderedFoxDetailsTrigger = rerenderedFoxCard?.querySelector<HTMLButtonElement>(
			"[data-suite-details]",
		);
		const rerenderedFoxDetailsDialog = rerenderedFoxCard?.querySelector<HTMLElement>(
			"[data-suite-details-dialog]",
		);
		expect(rerenderedFoxDetailsTrigger).not.toBeNull();
		expect(rerenderedFoxDetailsDialog?.hidden).toBe(true);
		rerenderedFoxDetailsTrigger?.click();
		expect(rerenderedFoxDetailsDialog?.hidden).toBe(false);
		root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(rerenderedFoxDetailsDialog?.hidden).toBe(true);

		root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();
		expect(root.querySelector<HTMLInputElement>('[data-traits-setting="name"]')?.value).toBe("夜巡狐");
		expect(root.querySelector<HTMLTextAreaElement>('[data-traits-setting="coreTraits"]')?.value).toContain("幽默 82");
		expect(root.querySelector<HTMLTextAreaElement>('[data-traits-setting="memorySummary"]')?.value).toBe("喜欢夜间巡逻。");
	});

});
