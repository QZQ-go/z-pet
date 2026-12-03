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
import type { InstallJobSummary } from "../suite/pet-install-job-client";
import type {
	AssistantSpaceAdminClient,
	AssistantSpaceList,
} from "../assistant/assistant-space-client";
import { sanitizeRestConfig } from "../state/pet-preferences-sanitizers";
import { loadPetPreferences,
	DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
 } from "../state/pet-preferences";
import { mountPetConsoleApp } from "./app";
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

const { openPetAssistantSpaceWindowMock } = vi.hoisted(() => ({
	openPetAssistantSpaceWindowMock: vi.fn(async () => undefined),
}));

vi.mock("../shell/pet-assistant-space-window", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../shell/pet-assistant-space-window")>();
	return { ...actual, openPetAssistantSpaceWindow: openPetAssistantSpaceWindowMock };
});

function createImportedSuiteFixture(id: string, name: string) {
	return {
		id,
		name,
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		appearanceRefs: {},
		actionEditorActionGroupSettings: {},
		createdActionGroups: [],
		galleryItems: [],
	};
}

describe("suite-panel", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		openPetAssistantSpaceWindowMock.mockClear();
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

	it("changes and remembers idle motion on a non-active suite card", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openSuitePanel(root);

		const otherCard = root.querySelector<HTMLElement>('[data-suite-card="suite-bunny"]')!;
		otherCard.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')!.click();
		otherCard.querySelector<HTMLButtonElement>('[data-suite-action="idle-motion-style"][data-suite-idle-motion-style="vertical"]')!.click();
		await vi.waitFor(() => {
			expect(root.querySelector('[data-suite-card="suite-bunny"] [data-suite-idle-motion-style="vertical"]')?.getAttribute("aria-checked")).toBe("true");
		});

		expect(root.querySelector('[data-suite-card="default-suite"] [data-suite-idle-motion-style="sway"]')?.getAttribute("aria-checked")).toBe("true");
		expect(root.querySelector('[data-suite-card="suite-bunny"] [data-suite-idle-motion-style="vertical"]')?.getAttribute("aria-checked")).toBe("true");
		expect(root.querySelector('[data-suite-card="suite-bunny"] [data-suite-idle-motion-style="sway"]')?.getAttribute("aria-checked")).toBe("false");

		root.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')!.click();
		expect(root.querySelector('[data-suite-card="suite-bunny"] [data-suite-idle-motion-style="vertical"]')?.getAttribute("aria-checked")).toBe("true");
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
		expect(root.querySelector('[data-suite-import]')?.textContent?.trim()).toBe("导入桌宠包");
		expect(root.querySelector('[data-suite-toolbar-menu] [data-suite-import]')).toBeNull();
		expect(root.querySelector('[data-suite-import-directory]')).toBeNull();
		expect(root.querySelector('[data-suite-hatch-import]')).toBeNull();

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

	it("offers one valid recovery snapshot and disables a corrupt one", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => {
			const bunny = preferences.suiteLibrary.suites.find((suite) => suite.id === "suite-bunny")!;
			return {
				...preferences,
				suiteRecoverySlots: {
					["suite-bunny"]: {
						suite: { ...bunny, name: "棉花兔旧版", packageMetadata: { id: "bunny", name: "棉花兔旧版", author: "Author", version: "1.0", description: "" } },
						savedAt: "2026-11-21T00:00:00.000Z",
					},
				},
				suiteRecoveryCorruptSuiteIds: ["default-suite"],
			};
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openSuitePanel(root);
		root.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')?.click();
		const restore = root.querySelector<HTMLButtonElement>('[data-suite-action="restore-package"][data-suite-id="suite-bunny"]');
		expect(restore?.disabled).toBe(false);
		expect(restore?.title).toContain("棉花兔旧版");

		root.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="default-suite"]')?.click();
		const corrupt = root.querySelector<HTMLButtonElement>('[data-suite-action="restore-package"][data-suite-id="default-suite"]');
		expect(corrupt?.disabled).toBe(true);
		expect(corrupt?.textContent).toContain("上一版本损坏");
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
		expect(toolbarItems).toHaveLength(1);
		expect(toolbarMenu.hidden).toBe(false);
		expect(document.activeElement).toBe(toolbarItems[0]);

		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "ArrowDown", bubbles: true,
		}));
		expect(document.activeElement).toBe(toolbarItems[0]);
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
		// 未注入空间客户端：不承诺“资料已保留”，只报告删除完成与未确认状态。
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "桌宠已删除",
			message: "未能确认空间状态；可在空间管理中查看是否仍有资料。",
			tone: "success",
		});
	});

	it("keeps an active suite delete open and offers a retry when handoff stop is not confirmed", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		const suiteHandoff = {
			begin: vi.fn(async (_oldSuiteId: string, _targetSuiteId: string, token: string) => ({ token, requestIds: ["request-old"] })),
			listActiveRequestIds: vi.fn(async () => ["request-old"]),
			stopRequest: vi.fn(async () => { throw new Error("request-stop-timeout"); }),
			end: vi.fn(async () => {}),
		};

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage, suiteHandoff });
		openSuitePanel(root);
		openSuiteDeleteDialog(root);
		await flushMicrotasks(6);
		root.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")?.click();
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe("suite-bunny");
		expect(root.querySelector("[data-suite-delete-dialog]")?.textContent).toContain("交接停止未确认");
		const failure = toastCalls().find((toast) => toast.title === "桌宠未删除");
		expect(failure).toMatchObject({ message: "旧任务停止未获确认，当前桌宠身份已保留。" });
		expect(failure?.action?.label).toBe("重试");
		failure?.action?.onClick();
		await flushMicrotasks(12);
		expect(suiteHandoff.stopRequest).toHaveBeenCalledTimes(2);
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
		const importSuitePackage = vi.fn(async () => {
			// 模拟共享安装服务的单次提交（ADR 0010）：控制台只提交，不再自行落盘。
			commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						createImportedSuiteFixture("suite-imported", "导入的桌宠"),
					],
				},
			}));

			return {
				status: "imported" as const,
				importedSuiteId: "suite-imported",
				preferences: readSandboxPreferences(storage),
			};
		});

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

	it("confirms package replacement against an explicit suite and captured revision", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		const prepareSuitePackageUpgrade = vi.fn(async () => ({
			status: "prepared" as const,
			token: "review-token",
			payloadSha256: "c".repeat(64),
			summary: {
				packageName: "棉花兔",
				suiteName: "棉花兔新版",
				author: "Author",
				version: "2.0",
				assetCount: 4,
				galleryItemCount: 4,
				routeCount: 2,
				hasPreview: false,
			},
		}));
		const confirmSuitePackageUpgrade = vi.fn(async (_preferences, suiteId: string) => ({
			status: "imported" as const,
			importedSuiteId: suiteId,
			preferences: readSandboxPreferences(storage),
		}));

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "cancelled" as const })),
				prepareSuitePackageUpgrade,
				confirmSuitePackageUpgrade,
			},
		});
		openSuitePanel(root);
		root.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-suite-action="upgrade"][data-suite-id="suite-bunny"]')?.click();
		await flushMicrotasks(20);
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(prepareSuitePackageUpgrade).toHaveBeenCalled();
		let dialog = root.querySelector<HTMLElement>("[data-suite-package-confirm-modal] [role='dialog']");
		expect(dialog?.textContent).toContain("作者");
		expect(dialog?.textContent).toContain("Author");
		expect(dialog?.textContent).toContain("2.0");
		expect(dialog?.textContent).toContain("本机对这些内容的编辑会被覆盖");
		expect(prepareSuitePackageUpgrade).toHaveBeenCalledWith(
			expect.objectContaining({ suiteLibrary: expect.objectContaining({ activeSuiteId: "default-suite" }) }),
			"suite-bunny",
		);
		const cancel = dialog?.querySelector<HTMLButtonElement>("button");
		expect(document.activeElement).toBe(cancel);
		const confirmAction = dialog?.querySelector<HTMLButtonElement>(".pet-ui-button--primary");
		confirmAction?.focus();
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
		expect(document.activeElement).toBe(cancel);
		confirmAction?.click();
		await flushMicrotasks(20);
		expect(confirmSuitePackageUpgrade).toHaveBeenCalledWith(
			expect.any(Object),
			"suite-bunny",
			"review-token",
			expect.any(Number),
			"c".repeat(64),
			expect.objectContaining({ refreshPreferences: expect.any(Function) }),
		);
		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe("default-suite");
		expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: "桌宠升级已完成" }));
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
			geometryMetadata: {
				assetIdentity: {
					assetId: "user:imported/pkg-1/avatar-1",
					indexedSrc: "asset://localhost/imported/pkg-1/avatar-1.png",
				},
			},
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

	it.each([
		["install-queue-full", "安装队列已满，请稍后重试"],
		["storage-failure", "应用数据写入失败"],
		["install-failed", "安装未完成，请重试"],
	] as const)("reports install job failure %s with shared guidance", async (reason, message) => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async () => ({
			status: "failed" as const,
			reason,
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
			message,
		});
	});

	it("imports repeated suite packages as new local copies", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const importSuitePackage = vi.fn(async () => {
			const preferencesBeforeImport = loadPetPreferences(storage);
			const { aiPersona: _importedCopyPersona, ...importedCopyBase } =
				preferencesBeforeImport.suiteLibrary.suites[0] ?? {};
			const importedSuite = {
				...importedCopyBase,
				id: "suite-1",
				name: "Imported Copy",
				provenance: { type: "imported" as const },
			};

			// 模拟共享安装服务的单次提交（ADR 0010）。
			commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => ({
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [...preferences.suiteLibrary.suites, importedSuite],
				},
			}));

			return {
				status: "imported" as const,
				importedSuiteId: importedSuite.id,
				summary: {
					suiteName: "Imported Copy",
					assetCount: 1,
					galleryItemCount: 1,
					hasPreview: false,
				},
				preferences: readSandboxPreferences(storage),
			};
		});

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
			activeSuiteId: "default-suite",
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
		if (!importButton) {
			throw new Error("Expected suite import button to mount");
		}

		importButton.click();
		importButton.click();

		expect(importSuitePackage).toHaveBeenCalledTimes(1);
		expect(importButton.disabled).toBe(true);
		expect(importButton.textContent?.trim()).toBe("导入中…");
		expect(
			root
				.querySelector<HTMLElement>('[data-console-panel="suite"]')
				?.getAttribute("aria-busy"),
		).toBe("true");

		resolveImport({ status: "cancelled" });
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		expect(importButton.disabled).toBe(false);
		expect(importButton.textContent?.trim()).toBe("导入桌宠包");
		expect(
			root
				.querySelector<HTMLElement>('[data-console-panel="suite"]')
				?.getAttribute("aria-busy"),
		).toBeNull();
	});

	it("shows persisted install stages and reports a terminal failure only after the job fails", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		let job: InstallJobSummary = {
			operationId: "op-progress",
			requestId: "request-progress",
			instanceId: "instance-progress",
			origin: "console",
			sourceKind: "zpet",
			payloadSha256: "a".repeat(64),
			payloadBytes: 128,
			contentPolicyVersion: 1,
			plannedSuiteId: "suite-progress",
			packageInstanceId: "install-progress",
			status: "received",
			attempt: 0,
			createdAt: 1,
			updatedAt: 1,
		};
		let onChanged: ((event: { operationId: string; status: string }) => void) | undefined;
		const dispose = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "pending" as const, job })),
				listActiveInstallJobs: vi.fn(async () => []),
				getInstallJobStatus: vi.fn(async () => job),
				listenForInstallJobChanges: vi.fn(async (listener) => {
					onChanged = listener;
					return () => undefined;
				}),
			},
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(20);
		const status = root.querySelector<HTMLElement>(
			'[data-console-workspace="suite"] [data-console-workspace-status]',
		);
		expect(status?.getAttribute("aria-live")).toBe("polite");
		expect(status?.textContent).toContain("已接收，等待处理");
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "导入失败" }),
		);

		job = { ...job, status: "installing", updatedAt: 2 };
		onChanged?.({ operationId: job.operationId, status: job.status });
		await flushMicrotasks(16);
		expect(status?.textContent).toContain("正在安装素材并加入套组");

		job = { ...job, status: "failed", errorCode: "invalid-manifest", updatedAt: 3 };
		onChanged?.({ operationId: job.operationId, status: job.status });
		await flushMicrotasks(20);
		expect(status?.classList.contains("pet-console-workspace__status--empty")).toBe(true);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组导入失败",
			message: "桌宠包内容无法识别或缺少必需素材，未加入套组。",
		});
		dispose();
	});

	it("hydrates active jobs once when re-entering the suite panel and cleans up one poll timer", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		let resolveActiveJobs!: (jobs: InstallJobSummary[]) => void;
		const activeJobs = new Promise<InstallJobSummary[]>((resolve) => {
			resolveActiveJobs = resolve;
		});
		const job: InstallJobSummary = {
			operationId: "op-reenter",
			requestId: "request-reenter",
			instanceId: "instance-reenter",
			origin: "console",
			sourceKind: "zpet",
			payloadSha256: "b".repeat(64),
			payloadBytes: 128,
			contentPolicyVersion: 1,
			plannedSuiteId: "suite-reenter",
			packageInstanceId: "install-reenter",
			status: "queued",
			attempt: 0,
			createdAt: 1,
			updatedAt: 1,
		};
		const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
		const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
		const dispose = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: {
				importSuitePackage: vi.fn(async () => ({ status: "pending" as const, job })),
				listActiveInstallJobs: vi.fn(() => activeJobs),
				getInstallJobStatus: vi.fn(async () => job),
				listenForInstallJobChanges: vi.fn(async () => () => undefined),
			},
		});
		openSuitePanel(root);
		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await flushMicrotasks(20);

		resolveActiveJobs([job]);
		await flushMicrotasks(20);
		const status = root.querySelector<HTMLElement>(
			'[data-console-workspace="suite"] [data-console-workspace-status]',
		);
		expect(status?.textContent).toContain("校验完成，等待安装");
		const pollIntervalCalls = setIntervalSpy.mock.calls
			.map((call, index) => ({ call, result: setIntervalSpy.mock.results[index]?.value }))
			.filter(({ call }) => call[1] === 900);
		expect(pollIntervalCalls).toHaveLength(1);

		const pollTimer = pollIntervalCalls[0]?.result;
		dispose();
		expect(clearIntervalSpy.mock.calls.some(([timer]) => timer === pollTimer)).toBe(true);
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
							soul: { personality: "温柔 70\n毒舌 10\n幽默 40\n话痨 55" },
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
							soul: { personality: "温柔 25\n毒舌 65\n幽默 82\n话痨 40" },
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
		// 套组卡片默认静止：controller 未判定可见前不启用基础 idle driver。
		expect(
			bunnyCard
				.querySelector("[data-suite-preview-stage]")
				?.getAttribute("data-suite-preview-motion"),
		).toBe("paused");
		expect(
			bunnyCard.querySelector("[data-suite-preview-stage]")?.hasAttribute("data-pet-applied-action-id"),
		).toBe(false);
		expect(
			bunnyCard.querySelector("[data-suite-preview-stage]")?.hasAttribute("data-pet-effect-presets"),
		).toBe(false);
		expect(
			bunnyCard.querySelectorAll("[data-suite-preview-frame]"),
		).toHaveLength(1);
		expect(
			bunnyCard.querySelector<HTMLImageElement>("[data-suite-preview-frame]")
				?.getAttribute("src"),
		).toBe("data:image/png;base64,bunny-idle");
		expect(bunnyCard.querySelector(".pet-console-suite-card__status")?.textContent).toBe("当前使用");
		const bunnyContent = bunnyCard.querySelector<HTMLElement>(".pet-console-suite-card__content");
		expect(bunnyContent?.textContent).toContain("3 张图片 · 18 个动作组");
		expect(bunnyContent?.textContent).not.toContain("本地创建");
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
		expect(detailsDialog?.textContent).toContain("2 / 3 核心素材");
		expect(detailsDialog?.textContent).toContain("2 KB");
		expect(detailsDialog?.textContent).toContain("最大 256px");
		detailsTrigger?.click();
		expect(detailsDialog?.hidden).toBe(false);
		root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(detailsDialog?.hidden).toBe(true);
		const foxContent = foxCard.querySelector<HTMLElement>(".pet-console-suite-card__content");
		expect(foxContent?.textContent).toContain("2 张图片 · 17 个动作组");
		expect(foxContent?.textContent).not.toContain("导入包");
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
		expect(root.querySelector<HTMLTextAreaElement>('[data-traits-setting="personality"]')?.value).toContain("幽默 82");
		expect(root.querySelector<HTMLTextAreaElement>('[data-traits-setting="memorySummary"]')?.value).toBe("");
	});


	const SPACE_ID = "a".repeat(12);

	function createSpaceAdminClient(
		overrides: Partial<AssistantSpaceAdminClient> = {},
	): AssistantSpaceAdminClient {
		return {
			listSpaces: vi.fn(async () => ({
				canonical: "ready" as const,
				revision: 1,
				spaces: [],
				truncated: false,
				unreadableCount: 0,
			})),
			probeSuiteSpace: vi.fn(async () => ({
				status: "absent" as const,
				binding: "dedicated" as const,
				spaceId: SPACE_ID,
				location: null,
			})),
			spaceSnapshot: vi.fn(),
			openSpaceFolder: vi.fn(async () => undefined),
			openSpaceResult: vi.fn(async () => undefined),
			revealSpaceResult: vi.fn(async () => undefined),
			...overrides,
		} as unknown as AssistantSpaceAdminClient;
	}

	function openSuiteDeleteDialog(root: HTMLElement): void {
		root
			.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')
			?.click();
		root
			.querySelector<HTMLElement>('[data-suite-card="suite-bunny"]')
			?.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
			?.click();
	}

	function toastCalls(): Array<{
		title?: string;
		message?: string;
		tone?: string;
		action?: { label: string; onClick(): void };
	}> {
		const calls = toastControllerShowMock.mock.calls as unknown as Array<
			[Record<string, unknown>]
		>;
		return calls.map(
			(call) => call[0] as { title?: string; message?: string; tone?: string; action?: { label: string; onClick(): void } },
		);
	}

	it("only promises retained files when the native probe confirms a space", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		const spaceAdminClient = createSpaceAdminClient({
			probeSuiteSpace: vi.fn(async () => ({
				status: "exists" as const,
				binding: "dedicated" as const,
				spaceId: SPACE_ID,
				location: "/spaces/a/workspace",
			})),
		});
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			spaceAdminClient,
		});
		openSuitePanel(root);

		openSuiteDeleteDialog(root);
		await flushMicrotasks(6);
		const dialog = root.querySelector<HTMLElement>("[data-suite-delete-dialog]");
		if (!dialog) throw new Error("Expected suite delete confirmation dialog to mount");
		expect(dialog.textContent).toContain("这只桌宠的专属工作区会保留在本机");
		expect(dialog.textContent).toContain("可在「空间管理 → 已保留」查看");
		expect(dialog.textContent).not.toContain("还没有专属工作区");
		expect(dialog.textContent).not.toContain("确认助理空间状态");
		expect(spaceAdminClient.probeSuiteSpace).toHaveBeenCalledWith("suite-bunny");
		expect(dialog.querySelector("[data-suite-space-action='copy']")).not.toBeNull();

		dialog.querySelector<HTMLButtonElement>("[data-suite-open-workspace]")?.click();
		await flushMicrotasks(4);
		expect(openPetAssistantSpaceWindowMock).toHaveBeenCalledWith({
			spaceId: SPACE_ID,
			companionName: "棉花兔",
			ownership: "attached",
			binding: "dedicated",
		});

		root.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")?.click();
		await flushMicrotasks(18);
		const retained = toastCalls().find(
			(toast) => toast.title === "桌宠已删除，资料已保留",
		);
		expect(retained).toMatchObject({ message: "棉花兔", tone: "success" });
		expect(typeof retained?.action?.onClick).toBe("function");
		retained?.action?.onClick();
		await flushMicrotasks(3);
		expect(openPetAssistantSpaceWindowMock).toHaveBeenLastCalledWith({
			spaceId: SPACE_ID,
			companionName: "棉花兔",
			ownership: "preserved",
			binding: "dedicated",
		});
	});

	it("reports a shared workspace as untouched instead of retained for the deleted pet", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		const spaceAdminClient = createSpaceAdminClient({
			probeSuiteSpace: vi.fn(async () => ({
				status: "exists" as const,
				binding: "shared" as const,
				spaceId: "shared",
				location: "/users/example/.zpet/workspace",
			})),
		});
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			spaceAdminClient,
		});
		openSuitePanel(root);

		openSuiteDeleteDialog(root);
		await flushMicrotasks(6);
		const dialog = root.querySelector<HTMLElement>("[data-suite-delete-dialog]");
		if (!dialog) throw new Error("Expected suite delete confirmation dialog to mount");
		// 共享工作区不属于任何一只桌宠：删除确认不承诺“已保留”，也不说没有工作区。
		expect(dialog.textContent).toContain("这只桌宠使用共享工作区");
		expect(dialog.textContent).not.toContain("已保留");
		expect(dialog.textContent).not.toContain("专属工作区");
		expect(dialog.textContent).not.toContain("还没有共享工作区");
		expect(dialog.querySelector("[data-suite-open-workspace]")?.textContent).toBe("查看共享工作区");

		root.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")?.click();
		await flushMicrotasks(18);
		const toast = toastCalls().find((call) => call.title === "桌宠已删除，共享工作区不受影响");
		expect(toast).toMatchObject({ message: "其中的文件继续供其他桌宠使用。", tone: "success" });
		expect(toastCalls().some((call) => call.title === "桌宠已删除，资料已保留")).toBe(false);
		expect(typeof toast?.action?.onClick).toBe("function");
		toast?.action?.onClick();
		await flushMicrotasks(3);
		expect(openPetAssistantSpaceWindowMock).toHaveBeenLastCalledWith({
			spaceId: "shared",
			companionName: "棉花兔",
			ownership: "shared",
			binding: "shared",
		});
	});

	it("does not invent a retained space when the probe confirms none", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		const spaceAdminClient = createSpaceAdminClient();
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			spaceAdminClient,
		});
		openSuitePanel(root);

		openSuiteDeleteDialog(root);
		await flushMicrotasks(6);
		const dialog = root.querySelector<HTMLElement>("[data-suite-delete-dialog]");
		if (!dialog) throw new Error("Expected suite delete confirmation dialog to mount");
		expect(dialog.textContent).toContain("还没有专属工作区");
		expect(dialog.textContent).not.toContain("资料会保留");
		expect(dialog.querySelector("[data-suite-open-workspace]")).toBeNull();

		root.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")?.click();
		await flushMicrotasks(18);
		expect(toastCalls()).toContainEqual({
			title: "桌宠已删除",
			message: "棉花兔",
			tone: "success",
		});
		expect(openPetAssistantSpaceWindowMock).not.toHaveBeenCalled();
	});

	it("refreshes an open space management list after suite deletion", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		const spaceId = SPACE_ID;
		const makeList = (ownership: "attached" | "preserved"): AssistantSpaceList => ({
			canonical: "ready",
			revision: ownership === "attached" ? 1 : 2,
			spaces: [{
				spaceId,
				binding: "dedicated",
				shortId: spaceId.slice(0, 8),
				suites: [],
				suiteId: ownership === "attached" ? "suite-bunny" : null,
				name: "棉花兔",
				ownership,
				reason: null,
				workspacePath: "/spaces/a/workspace",
				lastActivityAt: Date.UTC(2026, 9, 31, 12, 30),
				activityCoverage: "exact",
				registeredAt: null,
				viewable: true,
			}],
			truncated: false,
			unreadableCount: 0,
		});
		let listCall = 0;
		const listSpaces = vi.fn(async () => makeList(listCall++ === 0 ? "attached" : "preserved"));
		const spaceAdminClient = createSpaceAdminClient({
			listSpaces,
			probeSuiteSpace: vi.fn(async () => ({
				status: "exists" as const,
				binding: "dedicated" as const,
				spaceId,
				location: "/spaces/a/workspace",
			})),
		});
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			spaceAdminClient,
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-space-management-open]")?.click();
		await flushMicrotasks(12);
		expect(root.querySelector('[data-space-ownership="attached"]')).not.toBeNull();

		openSuiteDeleteDialog(root);
		await flushMicrotasks(6);
		root.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")?.click();
		await flushMicrotasks(24);

		expect(listSpaces).toHaveBeenCalledTimes(2);
		expect(root.querySelector('[data-space-ownership="attached"]')).toBeNull();
		expect(root.querySelector('[data-space-ownership="preserved"]')).not.toBeNull();
	});

	it("keeps an unconfirmed space state retryable instead of treating it as absent", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage, "suite-bunny");
		const probeSuiteSpace = vi
			.fn()
			.mockRejectedValueOnce(new Error("native unavailable"))
			.mockResolvedValue({
				status: "absent",
				binding: "dedicated" as const,
				spaceId: SPACE_ID,
				location: null,
			});
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			spaceAdminClient: createSpaceAdminClient({ probeSuiteSpace }),
		});
		openSuitePanel(root);

		openSuiteDeleteDialog(root);
		await flushMicrotasks(6);
		let dialog = root.querySelector<HTMLElement>("[data-suite-delete-dialog]");
		if (!dialog) throw new Error("Expected suite delete confirmation dialog to mount");
		expect(dialog.textContent).toContain("暂时无法确认助理工作区状态");
		expect(dialog.textContent).toContain("工作区状态确认失败");
		expect(dialog.querySelector("[data-suite-open-workspace]")).toBeNull();
		expect(dialog.querySelector("[data-suite-space-action='copy']")).toBeNull();
		const retry = dialog.querySelector<HTMLButtonElement>(
			"[data-suite-space-action='retry']",
		);
		expect(retry).not.toBeNull();

		retry?.click();
		await flushMicrotasks(8);
		dialog = root.querySelector<HTMLElement>("[data-suite-delete-dialog]");
		expect(dialog?.textContent).toContain("还没有专属工作区");
		expect(dialog?.textContent).not.toContain("工作区状态确认失败");
	});

	it("opens the selected suite space from its card menu without switching pets", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			spaceAdminClient: createSpaceAdminClient({
				probeSuiteSpace: vi.fn(async () => ({
					status: "exists" as const,
					binding: "dedicated" as const,
					spaceId: SPACE_ID,
					location: "/spaces/a/workspace",
				})),
			}),
		});
		openSuitePanel(root);
		const activeBefore = readSandboxPreferences(storage).suiteLibrary.activeSuiteId;

		root
			.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-bunny"]')
			?.click();
		root
			.querySelector<HTMLButtonElement>(
				'[data-suite-action="view-space"][data-suite-id="suite-bunny"]',
			)
			?.click();
		await flushMicrotasks(10);

		expect(openPetAssistantSpaceWindowMock).toHaveBeenCalledWith({
			spaceId: SPACE_ID,
			companionName: "棉花兔",
			ownership: "attached",
			binding: "dedicated",
		});
		expect(readSandboxPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			activeBefore,
		);
	});

	it("opens space management from the suite header and keeps its entry at zero spaces", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedTwoSuitePreferences(storage);
		const listSpaces = vi.fn(async () => ({
			canonical: "ready" as const,
			revision: 2,
			spaces: [],
			truncated: false,
			unreadableCount: 0,
		}));
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			spaceAdminClient: createSpaceAdminClient({ listSpaces }),
		});
		openSuitePanel(root);

		const entry = root.querySelector<HTMLButtonElement>(
			"[data-space-management-open]",
		);
		expect(entry?.textContent).toBe("空间管理");
		// 管理套组菜单不重复承载空间管理。
		expect(
			root.querySelector("[data-suite-toolbar-menu]")?.textContent,
		).not.toContain("空间管理");

		entry?.click();
		await flushMicrotasks(12);
		expect(listSpaces).toHaveBeenCalledOnce();
		const modal = root.querySelector<HTMLElement>("[data-space-management-modal]");
		expect(modal).not.toBeNull();
		expect(modal?.textContent).toContain("还没有空间资料");

		root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(root.querySelector("[data-space-management-modal]")).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector("[data-space-management-open]"),
		);
	});

});
