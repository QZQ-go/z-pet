// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { loadPetPreferences } from "../state/pet-preferences";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	createStorageStub,
	createTestAppearance,
	openGalleryPanel,
	openSuitePanel,
} from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";
import { DEFAULT_SYSTEM_ASSET_IDS } from "../asset-store/pet-asset-registry";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import type { PetGalleryItem } from "../state/pet-preferences";
import * as galleryUpload from "../gallery/pet-gallery-upload";
import {
	createBlankSuite,
	setActiveSuiteInPreferences,
} from "../state/pet-preferences-service-state";
import { commitSandboxPreferencesFromAnotherWindow } from "../pet-app/test-helpers";
import { renderGalleryPanel } from "./panels";

const {
	openPetGalleryPreviewWindowMock,
	createPetConsoleToastControllerMock,
	toastControllerShowMock,
} = vi.hoisted(() => {
	const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

	return {
		openPetGalleryPreviewWindowMock: vi.fn(async () => undefined),
		createPetConsoleToastControllerMock: vi.fn(() => ({
			show: toastControllerShowMock,
			dismiss: vi.fn(),
			clear: vi.fn(),
			destroy: vi.fn(),
		})),
		toastControllerShowMock,
	};
});

vi.mock("../shell/pet-gallery-preview-window", () => ({
	openPetGalleryPreviewWindow: openPetGalleryPreviewWindowMock,
}));

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

function openSystemGalleryPreview(
	root: HTMLElement,
	slot = "idle",
): HTMLButtonElement {
	const trigger = root.querySelector<HTMLButtonElement>(
		`[data-gallery-origin="system"] [data-gallery-preview-open="${slot}"]`,
	);

	if (!trigger) {
		throw new Error(`Expected gallery preview trigger for ${slot} to mount`);
	}

	trigger.click();
	return trigger;
}

function expectActiveDefaultSuiteGalleryProjection(
	galleryItems: readonly PetGalleryItem[] | undefined,
): void {
	expect(galleryItems?.map((item) => item.assetId)).toEqual(
		Object.values(DEFAULT_SYSTEM_ASSET_IDS),
	);
}

function getUserGalleryItems(galleryItems: readonly PetGalleryItem[]): PetGalleryItem[] {
	return galleryItems.filter((item) => !item.assetId);
}

function createDefaultBundledTestAppearance() {
	return createDefaultPetAppearanceConfig(DEFAULT_BUNDLED_PET_ASSET_SOURCES);
}

describe("gallery-panel", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		openPetGalleryPreviewWindowMock.mockReset();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("renders batch selection controls with protected gallery members disabled", () => {
		const root = document.createElement("div");
		root.innerHTML = renderGalleryPanel({
			systemItems: [],
			galleryItems: [
				{
					id: "free",
					name: "Free",
					originalImageName: "free.webp",
					userImageName: "",
					src: "/free.webp",
					assetId: "user:free",
				},
				{
					id: "locked",
					name: "Locked",
					originalImageName: "locked.webp",
					userImageName: "",
					src: "/locked.webp",
					assetId: "user:locked",
				},
				{
					id: "system",
					name: "System",
					originalImageName: "system.webp",
					userImageName: "",
					src: "/system.webp",
					assetId: "system:bundled/test",
				},
			],
			usage: {
				byAssetId: {
					"user:locked": { active: true, locked: true, references: [] },
				},
				bySrc: {},
			},
			openMenuId: null,
			usageFilter: "all",
			activePage: 1,
			selectionMode: true,
			selectionSuiteId: "suite-1",
			selectedItemIds: ["free"],
			pendingDeleteRequest: { suiteId: "suite-1", itemIds: ["free"] },
			isDeletingGalleryItems: false,
			activeSuiteName: "Test suite",
			preferencesSnapshot: { gallerySystemItemNames: {} },
		});

		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 1 项");
		expect(root.querySelector("[data-gallery-toolbar]")?.getAttribute("data-gallery-selectable-ids")).toBe("free");
		expect(root.querySelector<HTMLInputElement>('[data-gallery-selection-item="free"]')?.checked).toBe(true);
		expect(root.querySelector<HTMLInputElement>('[data-gallery-selection-item="locked"]')?.disabled).toBe(true);
		expect(root.querySelector<HTMLInputElement>('[data-gallery-selection-item="system"]')?.disabled).toBe(true);
		expect(root.querySelector("[data-gallery-delete-modal]")?.textContent).toContain("Test suite");
		expect(root.querySelector("[data-gallery-delete-confirm]")?.textContent).toContain("确认删除");
	});

	it("selects across pages and confirms one frozen gallery deletion request", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const galleryItems = Array.from({ length: 26 }, (_, index) => ({
			id: `candidate-${index + 1}`,
			name: `Candidate ${index + 1}`,
			originalImageName: `candidate-${index + 1}.webp`,
			userImageName: "",
			src: `/candidate-${index + 1}.webp`,
			suiteId: "batch-suite",
		}));
		const preferences = loadPetPreferences(storage);
		const suite = { ...createBlankSuite(preferences, "Batch suite"), id: "batch-suite", galleryItems };
		await seedSandboxPreferences(storage, {
			...preferences,
			...suite,
			suiteLibrary: { activeSuiteId: suite.id, suites: [suite] },
			localAppState: { ...preferences.localAppState, galleryItems },
		});
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);
		root.querySelector<HTMLButtonElement>("[data-gallery-toolbar-menu-trigger]")?.click();
		root.querySelector<HTMLButtonElement>("[data-gallery-toolbar-select]")?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-toggle="candidate-1"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-pagination="next"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-toggle="candidate-26"]')?.click();
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 2 项");
		root.querySelector<HTMLButtonElement>("[data-gallery-selection-select-all]")?.click();
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 26 项");
		root.querySelector<HTMLButtonElement>("[data-gallery-selection-delete]")?.click();
		expect(root.querySelector("[data-gallery-delete-dialog]")?.textContent).toContain("删除 26 项图片");
		expect(document.activeElement).toBe(root.querySelector("[data-gallery-delete-dialog] [data-gallery-delete-cancel]"));
		root.querySelector<HTMLButtonElement>("[data-gallery-delete-dialog] [data-gallery-delete-cancel]")?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		expect(root.querySelector("[data-gallery-delete-dialog]")).toBeNull();
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 26 项");
		expect(document.activeElement).toBe(root.querySelector("[data-gallery-selection-delete]"));
		root.querySelector<HTMLButtonElement>("[data-gallery-selection-delete]")?.click();
		root.querySelector<HTMLButtonElement>("[data-gallery-delete-confirm]")?.click();
		await flushMicrotasks(16);
		expect(root.querySelector("[data-gallery-selection-toolbar]")).toBeNull();
		expect(readSandboxPreferences(storage).suiteLibrary.suites[0].galleryItems).toEqual([]);
		expect(toastControllerShowMock).toHaveBeenLastCalledWith(expect.objectContaining({ title: "图片库已更新" }));
	});

	it("renders the gallery as a flat image-first grid with centered captions and read-only system menus", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "安静待机",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			gallerySystemItemNames: {
				idle: "默认待机姿势",
			},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			installedAssetRegistry: {
				"user:gallery-27": {
					type: "user",
					assetId: "user:gallery-27",
					src: "data:image/png;base64,gallery-27",
					hitTestSrc: "data:image/png;base64,gallery-27",
				},
			},
		});

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryToolbarMenuTrigger = root.querySelector<HTMLElement>(
			"[data-gallery-toolbar-menu-trigger]",
		);
		const galleryUploadAction = root.querySelector<HTMLElement>(
			"[data-gallery-upload-action]",
		);
		const galleryLibrary = root.querySelector<HTMLElement>("[data-gallery-library]");
		const galleryGrid = root.querySelector<HTMLElement>("[data-gallery-grid]");
		const idleMenuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-gallery-menu-trigger="idle"]',
		);
		const userPreview = root.querySelector<HTMLButtonElement>(
			'[data-gallery-preview-open="gallery-1"]',
		);
		const userMenuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-gallery-menu-trigger="gallery-1"]',
		);

		expect(galleryPanel).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(root.querySelector("[data-gallery-toolbar]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-toolbar-summary]")).toBeNull();
		expect(root.querySelector("[data-gallery-usage-filter]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-usage-filter-menu]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-pagination-controls]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("全部图片 · 1-19 / 19 项");
		expect(galleryToolbarMenuTrigger).not.toBeNull();
		expect(galleryUploadAction).not.toBeNull();
		expect(galleryUploadAction?.querySelector("[data-gallery-upload]")).not.toBeNull();
		expect(galleryLibrary).not.toBeNull();
		expect(root.querySelector("[data-gallery-meta]")).toBeNull();
		expect(root.querySelector("[data-gallery-inspector]")).toBeNull();
		expect(galleryGrid).not.toBeNull();
		expect(root.querySelector("[data-gallery-actions]")).toBeNull();
		expect(root.querySelector("[data-gallery-content]")).toBeNull();
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(19);
		expect(root.querySelectorAll("[data-gallery-caption]")).toHaveLength(19);
		expect(root.querySelectorAll('[data-gallery-origin="user"]')).toHaveLength(
			1,
		);
		expect(
			root.querySelectorAll('[data-gallery-origin="system"]'),
		).toHaveLength(18);
		const systemLockBadges = root.querySelectorAll(
			'[data-gallery-origin="system"] [data-gallery-lock-badge]',
		);
		expect(root.querySelectorAll("[data-gallery-system-badge]")).toHaveLength(
			0,
		);
		expect(systemLockBadges).toHaveLength(18);
		expect(systemLockBadges[0]?.textContent).toBe("locked");
		expect(systemLockBadges[0]?.hasAttribute("title")).toBe(false);
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-origin="system"] [data-gallery-lock-hint]',
			)?.textContent,
		).toBe("系统内置图片，不能删除");
		expect(root.querySelectorAll("[data-gallery-menu-trigger]")).toHaveLength(
			19,
		);
		expect(idleMenuTrigger?.classList.contains("pet-ui-menu-trigger")).toBe(true);
		expect(userMenuTrigger?.classList.contains("pet-ui-menu-trigger")).toBe(true);
		expect(root.querySelectorAll("[data-gallery-preview-open]")).toHaveLength(
			19,
		);
		expect(
			root.querySelectorAll(".pet-gallery-card__preview-hint"),
		).toHaveLength(0);
		expect(userPreview?.hasAttribute("aria-describedby")).toBe(false);
		expect(root.querySelector("[data-gallery-reimport]")).toBeNull();
		expect(root.querySelector("[data-gallery-delete]")).toBeNull();
		const userCaption = root.querySelector<HTMLElement>(
			'[data-gallery-item-id="gallery-1"] [data-gallery-caption]',
		);
		expect(userCaption).not.toBeNull();
		expect(userCaption?.textContent).toBe("安静待机");
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-item-id="idle"] [data-gallery-caption]',
			)?.textContent,
		).toBe("默认待机姿势");
		expect(userPreview?.getAttribute("aria-label")).toBe("预览 安静待机");
		expect(root.querySelector(".pet-gallery-card__status")).toBeNull();
		expect(root.textContent).not.toContain(
			"系统图片和用户图片都支持独立命名；预览与详情统一进入独立详情窗口。",
		);
		expect(root.textContent).not.toContain(
			"轻点图片可查看预览；更多操作暂为 UI 占位。",
		);
		expect(root.textContent).not.toContain("点击预览");
		expect(
			root.querySelector(
				'[data-gallery-origin="user"] [data-gallery-system-badge]',
			),
		).toBeNull();

		if (!idleMenuTrigger || !userPreview || !userMenuTrigger) {
			throw new Error("Expected gallery preview and menu triggers to mount");
		}

		idleMenuTrigger.click();

		const idleMenu = root.querySelector<HTMLElement>(
			'[data-gallery-menu="idle"]',
		);

		expect(idleMenu).not.toBeNull();
		expect(idleMenu?.hidden).toBe(false);
		expect(
			root.querySelector(
				'[data-gallery-action="details"][data-gallery-item-id="idle"]',
			),
		).not.toBeNull();
		expect(
			root.querySelector(
				'[data-gallery-action="delete"][data-gallery-item-id="idle"]',
			),
		).toBeNull();

		await flushMicrotasks(12);
		const preferencesBeforePreview = readSandboxPreferences(storage);

		userPreview.click();

		expect(readSandboxPreferences(storage)).toEqual(preferencesBeforePreview);
		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledWith({
			itemId: "gallery-1",
			src: "data:image/png;base64,gallery-idle",
			title: "安静待机",
			fallbackTitle: "Quiet idle",
			originalImageName: "quiet-idle.png",
			editable: true,
		});
		expect(root.querySelector("[data-gallery-preview-overlay]")).toBeNull();

		userMenuTrigger.click();

		const detailsAction = root.querySelector<HTMLButtonElement>(
			'[data-gallery-action="details"][data-gallery-item-id="gallery-1"]',
		);
		const deleteAction = root.querySelector<HTMLButtonElement>(
			'[data-gallery-action="delete"][data-gallery-item-id="gallery-1"]',
		);

		expect(detailsAction).not.toBeNull();
		expect(deleteAction).not.toBeNull();

		detailsAction?.click();

		expect(openPetGalleryPreviewWindowMock).toHaveBeenNthCalledWith(2, {
			itemId: "gallery-1",
			src: "data:image/png;base64,gallery-idle",
			title: "安静待机",
			fallbackTitle: "Quiet idle",
			originalImageName: "quiet-idle.png",
			editable: true,
		});
		expect(root.querySelector("[data-gallery-feedback]")).toBeNull();

		userMenuTrigger.click();

		deleteAction?.click();

		await flushMicrotasks(12);
		expectActiveDefaultSuiteGalleryProjection(readSandboxPreferences(storage).galleryItems);
		expect(readSandboxPreferences(storage).appearanceSources).toEqual(DEFAULT_BUNDLED_PET_ASSET_SOURCES);
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).toBeNull();
		expect(root.querySelector("[data-gallery-feedback]")).toBeNull();
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "暂不支持删除" }),
		);
	});

	it("prefers user-defined, then original, then legacy names for gallery captions and preview labels", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-user-name",
					name: "Legacy name",
					originalImageName: "original-name.webp",
					userImageName: "用户命名",
					src: "data:image/png;base64,user-name",
				},
				{
					id: "gallery-original-name",
					name: "Legacy fallback",
					originalImageName: "camera-roll.webp",
					userImageName: "",
					src: "data:image/png;base64,original-name",
				},
				{
					id: "gallery-legacy-name",
					name: "Only legacy",
					originalImageName: "",
					userImageName: "",
					src: "data:image/png;base64,legacy-name",
				},
			],
			gallerySystemItemNames: {
				idle: "默认待机姿势",
			},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openGalleryPanel(root);

		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-item-id="gallery-user-name"] [data-gallery-caption]',
			)?.textContent,
		).toBe("用户命名");
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-item-id="idle"] [data-gallery-caption]',
			)?.textContent,
		).toBe("默认待机姿势");
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-item-id="gallery-original-name"] [data-gallery-caption]',
			)?.textContent,
		).toBe("Legacy fallback");
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-item-id="gallery-legacy-name"] [data-gallery-caption]',
			)?.textContent,
		).toBe("Only legacy");
		expect(
			root
				.querySelector<HTMLButtonElement>(
					'[data-gallery-preview-open="gallery-user-name"]',
				)
				?.getAttribute("aria-label"),
		).toBe("预览 用户命名");
		expect(
			root
				.querySelector<HTMLButtonElement>('[data-gallery-preview-open="idle"]')
				?.getAttribute("aria-label"),
		).toBe("预览 默认待机姿势");
		expect(
			root.querySelector<HTMLImageElement>(
				'[data-gallery-item-id="gallery-original-name"] .pet-gallery-card__image',
			)?.alt,
		).toBe("Legacy fallback");

		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-preview-open="gallery-user-name"]',
			)
			?.click();
		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-preview-open="gallery-original-name"]',
			)
			?.click();
		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-preview-open="gallery-legacy-name"]',
			)
			?.click();

		expect(openPetGalleryPreviewWindowMock).toHaveBeenNthCalledWith(1, {
			itemId: "gallery-user-name",
			src: "data:image/png;base64,user-name",
			title: "用户命名",
			fallbackTitle: "Legacy name",
			originalImageName: "original-name.webp",
			editable: true,
		});
		expect(openPetGalleryPreviewWindowMock).toHaveBeenNthCalledWith(2, {
			itemId: "gallery-original-name",
			src: "data:image/png;base64,original-name",
			title: "Legacy fallback",
			fallbackTitle: "Legacy fallback",
			originalImageName: "camera-roll.webp",
			editable: true,
		});
		expect(openPetGalleryPreviewWindowMock).toHaveBeenNthCalledWith(3, {
			itemId: "gallery-legacy-name",
			src: "data:image/png;base64,legacy-name",
			title: "Only legacy",
			fallbackTitle: "Only legacy",
			originalImageName: "Only legacy",
			editable: true,
		});
	});

	it("renders bundled gallery-only system images without binding them to runtime slots", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createDefaultBundledTestAppearance(),
			storage,
			bundledGalleryItems: [
				{
					id: "bundled-greeting-phone-call",
					title: "Q版小舞（触发态-打电话）",
					description: "导入到系统图库，暂不接入运行时。",
					src: "/bundled-phone-call.webp",
				},
			],
		});

		openGalleryPanel(root);

		expect(
			root.querySelectorAll('[data-gallery-origin="system"]'),
		).toHaveLength(19);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(19);
		expect(
			root.querySelector(
				'[data-gallery-preview-open="bundled-greeting-phone-call"]',
			),
		).not.toBeNull();
		expect(
			root.querySelector(
				'[data-gallery-menu-trigger="bundled-greeting-phone-call"]',
			),
		).not.toBeNull();
		expect(
			root.querySelector(
				'[data-gallery-action="delete"][data-gallery-item-id="bundled-greeting-phone-call"]',
			),
		).toBeNull();
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(19);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(0);
		expect(
			root.querySelector<HTMLImageElement>(
				'[data-gallery-item-id="bundled-greeting-phone-call"] .pet-gallery-card__image',
			)?.alt,
		).toBe("Q版小舞（触发态-打电话）");
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-item-id="bundled-greeting-phone-call"] [data-gallery-caption]',
			)?.textContent,
		).toBe("Q版小舞（触发态-打电话）");
	});

	it("hides bundled system images that duplicate runtime slot sources", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createDefaultBundledTestAppearance(),
			storage,
			bundledGalleryItems: [
				{
					id: "bundled-xiaoz-rest-phone",
					title: "小Z（休息态-玩手机）",
					description: "系统内置小 Z 素材。",
					src: DEFAULT_BUNDLED_PET_ASSET_SOURCES["rest-phone"],
				},
				{
					id: "bundled-xiaoz-rest-phone-2",
					title: "小Z（休息态-玩手机-2）",
					description: "系统内置小 Z 素材。",
					src: "/pet-xiaoz-rest-phone-2.webp",
				},
			],
		});

		openGalleryPanel(root);

		expect(
			root.querySelector('[data-gallery-preview-open="rest-phone"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-gallery-preview-open="bundled-xiaoz-rest-phone"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-gallery-preview-open="bundled-xiaoz-rest-phone-2"]'),
		).not.toBeNull();
		expect(root.querySelectorAll('[data-gallery-origin="system"]')).toHaveLength(19);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(19);
	});

	it("dismisses an open gallery menu on outside click and Escape", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		document.body.append(root);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "安静待机",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const userMenuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-gallery-menu-trigger="gallery-1"]',
		);

		if (!userMenuTrigger) {
			throw new Error("Expected user gallery menu trigger to mount");
		}

		userMenuTrigger.click();
		expect(
			root.querySelector<HTMLElement>('[data-gallery-menu="gallery-1"]')
				?.hidden,
		).toBe(false);

		root.querySelector<HTMLElement>(".pet-console-sidebar__intro")?.click();
		expect(
			root.querySelector<HTMLElement>('[data-gallery-menu="gallery-1"]')
				?.hidden,
		).toBe(true);

		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-menu-trigger="gallery-1"]',
			)
			?.click();
		expect(
			root.querySelector<HTMLElement>('[data-gallery-menu="gallery-1"]')
				?.hidden,
		).toBe(false);

		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-menu-trigger="gallery-1"]',
			)
			?.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
			);
		expect(
			root.querySelector<HTMLElement>('[data-gallery-menu="gallery-1"]')
				?.hidden,
		).toBe(true);
	});

	it("moves keyboard focus into gallery menus, skips disabled items and restores triggers", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		// suite-1-gallery-idle 被动作组引用：删除项 disabled，方向键须跳过。
		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "suite-1-gallery-idle",
								name: "idle",
								originalImageName: "idle.webp",
								userImageName: "",
								src: "/idle.webp",
								assetId: "user:imported/pkg-1/idle",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openGalleryPanel(root);

		const itemTrigger = root.querySelector<HTMLButtonElement>(
			'[data-gallery-menu-trigger="suite-1-gallery-idle"]',
		);
		if (!itemTrigger) {
			throw new Error("Expected gallery menu trigger to mount");
		}

		itemTrigger.click();

		const menu = root.querySelector<HTMLElement>(
			'[data-gallery-menu="suite-1-gallery-idle"]',
		);
		if (!menu) {
			throw new Error("Expected gallery menu to mount");
		}
		const detailsAction = menu.querySelector<HTMLButtonElement>(
			'[data-gallery-action="details"]',
		);
		const deleteAction = menu.querySelector<HTMLButtonElement>(
			'[data-gallery-action="delete"]',
		);
		if (!detailsAction || !deleteAction) {
			throw new Error("Expected gallery menu items to mount");
		}

		expect(menu.hidden).toBe(false);
		expect(deleteAction.disabled).toBe(true);
		expect(document.activeElement).toBe(detailsAction);

		detailsAction.dispatchEvent(new KeyboardEvent("keydown", {
			key: "ArrowDown", bubbles: true,
		}));
		expect(document.activeElement).toBe(detailsAction);

		detailsAction.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape", bubbles: true,
		}));
		expect(menu.hidden).toBe(true);
		expect(document.activeElement).toBe(itemTrigger);

		const toolbarTrigger = root.querySelector<HTMLButtonElement>(
			"[data-gallery-toolbar-menu-trigger]",
		);
		if (!toolbarTrigger) {
			throw new Error("Expected gallery toolbar menu trigger to mount");
		}
		toolbarTrigger.click();

		const toolbarMenu = root.querySelector<HTMLElement>("[data-gallery-toolbar-menu]");
		if (!toolbarMenu) {
			throw new Error("Expected gallery toolbar menu to mount");
		}
		expect(toolbarMenu.hidden).toBe(false);
		expect(document.activeElement).toBe(
			toolbarMenu.querySelector<HTMLButtonElement>('[role="menuitem"]'),
		);

		document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape", bubbles: true,
		}));
		expect(toolbarMenu.hidden).toBe(true);
		expect(document.activeElement).toBe(toolbarTrigger);
	});

	it("returns focus to the gallery toolbar entry after an owned delete flow", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "suite-1-gallery-unused",
								name: "unused",
								originalImageName: "unused.webp",
								userImageName: "",
								src: "/unused.webp",
								assetId: "user:imported/pkg-1/unused",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openGalleryPanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-menu-trigger="suite-1-gallery-unused"]',
			)
			?.click();
		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-action="delete"][data-gallery-item-id="suite-1-gallery-unused"]',
			)
			?.click();

		// 菜单立即关闭并回到触发入口；提交完成后卡片消失，焦点交给稳定入口。
		expect(
			root.querySelector<HTMLElement>('[data-gallery-menu="suite-1-gallery-unused"]')
				?.hidden,
		).toBe(true);
		expect(document.activeElement).toBe(
			root.querySelector('[data-gallery-menu-trigger="suite-1-gallery-unused"]'),
		);

		await flushMicrotasks(12);

		expect(
			root.querySelector('[data-gallery-item-id="suite-1-gallery-unused"]'),
		).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector("[data-gallery-toolbar-menu-trigger]"),
		);
	});

	it("toggles gallery menus without rebuilding the gallery DOM", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		document.body.append(root);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const galleryGrid = root.querySelector<HTMLElement>("[data-gallery-grid]");
		const galleryCard = root.querySelector<HTMLElement>(
			'[data-gallery-item-id="gallery-1"]',
		);
		const galleryMenu = root.querySelector<HTMLElement>(
			'[data-gallery-menu="gallery-1"]',
		);
		const galleryTrigger = root.querySelector<HTMLButtonElement>(
			'[data-gallery-menu-trigger="gallery-1"]',
		);

		if (!galleryGrid || !galleryCard || !galleryMenu || !galleryTrigger) {
			throw new Error("Expected gallery DOM nodes to mount");
		}

		galleryTrigger.click();

		expect(root.querySelector("[data-gallery-grid]")).toBe(galleryGrid);
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).toBe(
			galleryCard,
		);
		expect(root.querySelector('[data-gallery-menu="gallery-1"]')).toBe(
			galleryMenu,
		);
		expect(root.querySelector('[data-gallery-menu-trigger="gallery-1"]')).toBe(
			galleryTrigger,
		);
		expect(galleryMenu.hidden).toBe(false);
		expect(galleryTrigger.getAttribute("aria-expanded")).toBe("true");
		// ZP-2026-0097.5 第二批：图库菜单项接共享 pet-ui-menu__item，删除为 --danger。
		const galleryMenuItems = Array.from(galleryMenu.querySelectorAll("[role='menuitem']"));
		expect(galleryMenuItems.length).toBeGreaterThan(0);
		for (const item of galleryMenuItems) {
			expect(item.classList.contains("pet-ui-menu__item")).toBe(true);
			expect(item.classList.contains("pet-context-menu__action")).toBe(false);
		}
		expect(
			galleryMenu.querySelector('[data-gallery-action="delete"]')?.classList.contains("pet-ui-menu__item--danger"),
		).toBe(true);

		root.querySelector<HTMLElement>(".pet-console-sidebar__intro")?.click();

		expect(root.querySelector("[data-gallery-grid]")).toBe(galleryGrid);
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).toBe(
			galleryCard,
		);
		expect(root.querySelector('[data-gallery-menu="gallery-1"]')).toBe(
			galleryMenu,
		);
		expect(root.querySelector('[data-gallery-menu-trigger="gallery-1"]')).toBe(
			galleryTrigger,
		);
		expect(galleryMenu.hidden).toBe(true);
		expect(galleryTrigger.getAttribute("aria-expanded")).toBe("false");
	});

	it("keeps upload persistence in the gallery and routes new actions through placeholder menus", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		class MockFileReader {
			result: string | ArrayBuffer | null = null;
			private listeners = new Map<string, Array<() => void>>();

			addEventListener(type: string, listener: () => void): void {
				const existing = this.listeners.get(type) ?? [];
				existing.push(listener);
				this.listeners.set(type, existing);
			}

			readAsDataURL(): void {
				this.result = "data:image/png;base64,gallery-upload";
				for (const listener of this.listeners.get("load") ?? []) {
					listener();
				}
			}
		}

		vi.stubGlobal("FileReader", MockFileReader);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryUploadAction = root.querySelector<HTMLElement>(
			"[data-gallery-upload-action]",
		);
		const galleryLibrary = root.querySelector<HTMLElement>("[data-gallery-library]");
		const galleryGrid = root.querySelector<HTMLElement>("[data-gallery-grid]");

		expect(galleryPanel).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(root.querySelector("[data-gallery-toolbar]")).not.toBeNull();
		expect(root.querySelector('[data-console-summary="gallery"]')).toBeNull();
		expect(root.querySelector("[data-gallery-usage-filter]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("全部图片 · 1-18 / 18 项");
		expect(galleryUploadAction).not.toBeNull();
		expect(galleryLibrary).not.toBeNull();
		expect(root.querySelector("[data-gallery-inspector]")).toBeNull();
		expect(galleryGrid).not.toBeNull();
		expect(root.querySelector("[data-gallery-actions]")).toBeNull();
		expect(root.querySelector("[data-gallery-content]")).toBeNull();
		expect(
			root.querySelectorAll('[data-gallery-origin="system"]'),
		).toHaveLength(18);
		expect(root.querySelectorAll("[data-gallery-system-badge]")).toHaveLength(
			0,
		);
		expect(
			root.querySelectorAll(
				'[data-gallery-origin="system"] [data-gallery-lock-badge]',
			),
		).toHaveLength(18);
		expect(root.querySelectorAll("[data-gallery-menu-trigger]")).toHaveLength(
			18,
		);
		expect(root.querySelector("[data-gallery-caption]")).not.toBeNull();

		if (!galleryUploadAction || !galleryGrid) {
			throw new Error("Expected gallery upload action and grid to mount");
		}

		const uploadInput = root.querySelector<HTMLInputElement>(
			"[data-gallery-upload]",
		);

		if (!uploadInput) {
			throw new Error("Expected gallery upload input to mount");
		}

		Object.defineProperty(uploadInput, "files", {
			configurable: true,
			value: [new File(["gallery"], "quiet-room.png", { type: "image/png" })],
		});

		uploadInput.dispatchEvent(new Event("change", { bubbles: true }));
		await new Promise((resolve) => setTimeout(resolve, 0));
		await flushMicrotasks(12);
		await flushMicrotasks(12);

		const uploadedPreferences = readSandboxPreferences(storage);
		const uploadedUserItems = getUserGalleryItems(uploadedPreferences.galleryItems);

		expect(uploadedPreferences.appearanceSources).toEqual(DEFAULT_BUNDLED_PET_ASSET_SOURCES);
		expect(uploadedUserItems).toHaveLength(1);
		expect(uploadedUserItems[0]).toMatchObject({
			name: "quiet-room",
			originalImageName: "quiet-room.png",
			userImageName: "",
			src: "data:image/png;base64,gallery-upload",
		});
		expect(
			root.querySelector<HTMLElement>(
				`[data-gallery-item-id="${uploadedUserItems[0]?.id}"] [data-gallery-caption]`,
			)?.textContent,
		).toBe("quiet-room");
		expect(
			root
				.querySelector('[data-console-nav="gallery"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]'),
		).toHaveLength(1);
		expect(
			root.querySelectorAll(
				'[data-gallery-card][data-gallery-origin="system"]',
			),
		).toHaveLength(18);
		expect(root.querySelector("[data-gallery-delete]")).toBeNull();

		const uploadedItemId = uploadedUserItems[0]?.id;

		if (!uploadedItemId) {
			throw new Error("Expected uploaded gallery item to have an id");
		}

		root
			.querySelector<HTMLButtonElement>(
				`[data-gallery-menu-trigger="${uploadedItemId}"]`,
			)
			?.click();

		const detailsAction = root.querySelector<HTMLButtonElement>(
			`[data-gallery-action="details"][data-gallery-item-id="${uploadedItemId}"]`,
		);

		expect(detailsAction).not.toBeNull();

		detailsAction?.click();

		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledWith({
			itemId: uploadedItemId,
			src: "data:image/png;base64,gallery-upload",
			title: "quiet-room",
			fallbackTitle: "quiet-room",
			originalImageName: "quiet-room.png",
			editable: true,
		});
		await flushMicrotasks(12);
		expect(getUserGalleryItems(readSandboxPreferences(storage).galleryItems)).toHaveLength(1);
		expect(readSandboxPreferences(storage).appearanceSources).toEqual(DEFAULT_BUNDLED_PET_ASSET_SOURCES);
		expect(root.querySelector("[data-gallery-feedback]")).toBeNull();
		expect(
			root
				.querySelector('[data-console-nav="gallery"]')
				?.getAttribute("aria-current"),
		).toBe("page");
	});

	it("adds completed uploads to the original suite after the active suite changes", async () => {
		class MockFileReader extends EventTarget {
			result = "data:image/png;base64,upload";
			readAsDataURL(): void { this.dispatchEvent(new Event("load")); }
		}
		vi.stubGlobal("FileReader", MockFileReader);
		let finishUpload!: (items: PetGalleryItem[]) => void;
		const upload = vi.spyOn(galleryUpload, "installPetGalleryUploads").mockImplementation(
			() => new Promise((resolve) => { finishUpload = resolve; }),
		);
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const unmount = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);
		await flushMicrotasks(12);
		const originalSuiteId = readSandboxPreferences(storage).suiteLibrary.activeSuiteId;
		const input = root.querySelector<HTMLInputElement>("[data-gallery-upload]")!;
		Object.defineProperty(input, "files", { value: [new File(["image"], "upload.png", { type: "image/png" })] });
		input.dispatchEvent(new Event("change"));
		await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce());

		// 模拟另一窗口并发创建并激活新套组：直接推进 sandbox canonical revision。
		commitSandboxPreferencesFromAnotherWindow(storage, (preferences) => {
			const suite = createBlankSuite(preferences, "Another suite");
			return setActiveSuiteInPreferences(
				{
					...preferences,
					suiteLibrary: {
						...preferences.suiteLibrary,
						suites: [...preferences.suiteLibrary.suites, suite],
					},
				},
				suite.id,
			);
		});
		const activeSuiteId = readSandboxPreferences(storage).suiteLibrary.activeSuiteId;
		finishUpload([{ ...upload.mock.calls[0][0][0], assetId: "user:upload/upload", src: "asset://local/uploads/upload.png" }]);
		await vi.waitFor(() => expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: "图片已加入图库" })));

		const preferences = readSandboxPreferences(storage);
		expect(preferences.suiteLibrary.activeSuiteId).toBe(activeSuiteId);
		expect(preferences.galleryItems).not.toContainEqual(expect.objectContaining({ assetId: "user:upload/upload" }));
		expect(preferences.suiteLibrary.suites.find((suite) => suite.id === originalSuiteId)?.galleryItems).toContainEqual(
			expect.objectContaining({ assetId: "user:upload/upload", src: "asset://local/uploads/upload.png", suiteId: originalSuiteId }),
		);
		unmount();
	});

	it("opens a system gallery image preview in a standalone window", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const preferencesBeforePreview = loadPetPreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openGalleryPanel(root);

		openSystemGalleryPreview(root);

		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledWith({
			itemId: "idle",
			src: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
			title: "待机默认",
			fallbackTitle: "待机默认",
			originalImageName: "pet-xiaoz-idle.webp",
			editable: true,
		});
		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage)).toEqual(preferencesBeforePreview);
		expect(root.querySelector("[data-gallery-preview-overlay]")).toBeNull();
	});


	it("does not render active appearance fallback as main gallery items for non-default suites", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "default-suite",
				suites: [
					{
						id: "default-suite",
						name: "Default",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
					{
						id: "suite-ganyu",
						name: "甘雨套组",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "data:image/png;base64,ganyu-idle",
							working: "data:image/png;base64,ganyu-working",
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		const switchToGanyu = root.querySelector<HTMLButtonElement>(
			'[data-suite-switch="suite-ganyu"]',
		);

		if (!switchToGanyu) {
			throw new Error("Expected Ganyu suite switch button to mount");
		}

		switchToGanyu.click();
		await flushMicrotasks(12);
		openGalleryPanel(root);

		expect(root.querySelector('[data-gallery-item-id="idle"]')).toBeNull();
		expect(root.querySelector('[data-gallery-item-id="working"]')).toBeNull();
		expect(root.querySelector('[data-gallery-origin="system"]')).toBeNull();
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(0);
	});


	it("shows only the active Ganyu suite library instead of mixing XiaoWu and Ganyu images", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-xiaowu-idle",
					name: "Q版小舞待机",
					originalImageName: "Q版小舞.webp",
					userImageName: "",
					src: "data:image/png;base64,xiaowu-idle",
				},
				{
					id: "ganyu-gallery-idle",
					name: "Q版甘雨",
					originalImageName: "Q版甘雨.webp",
					userImageName: "",
					src: "data:image/png;base64,ganyu-idle",
					suiteId: "user-ganyu-suite",
				},
			],
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "default-suite",
				suites: [
					{
						id: "default-suite",
						name: "Default",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
					{
						id: "user-ganyu-suite",
						name: "Q版甘雨",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "data:image/png;base64,ganyu-idle",
						},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:upload/ganyu-idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			bundledGalleryItems: [
				{
					id: "bundled-xiaowu-phone-call",
					title: "Q版小舞（触发态-打电话）",
					description: "小舞图库项",
					src: "/xiaowu-phone-call.webp",
				},
			],
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-suite-switch="user-ganyu-suite"]',
			)
			?.click();
		await flushMicrotasks(12);
		openGalleryPanel(root);

		expect(
			root.querySelector('[data-gallery-item-id="ganyu-gallery-idle"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-gallery-item-id="gallery-xiaowu-idle"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-gallery-item-id="bundled-xiaowu-phone-call"]'),
		).toBeNull();
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(0);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(1);
	});


	it("scopes uploaded gallery images by active suite id for future pet suites", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-default-idle",
					name: "Default idle",
					originalImageName: "default-idle.webp",
					userImageName: "",
					src: "data:image/png;base64,default-idle",
				},
				{
					id: "gallery-luna-idle",
					name: "Luna idle",
					originalImageName: "luna-idle.webp",
					userImageName: "",
					src: "data:image/png;base64,luna-idle",
					suiteId: "suite-luna",
				},
			],
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "default-suite",
				suites: [
					{
						id: "default-suite",
						name: "Default",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
					{
						id: "suite-luna",
						name: "Luna",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {
							idle: "data:image/png;base64,luna-idle",
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLButtonElement>('[data-suite-switch="suite-luna"]')
			?.click();
		await flushMicrotasks(12);
		openGalleryPanel(root);

		expect(
			root.querySelector('[data-gallery-item-id="gallery-luna-idle"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-gallery-item-id="gallery-default-idle"]'),
		).toBeNull();
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(0);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(1);
	});


	it("renders the gallery from the active suite material library only", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-b",
				suites: [
					{
						id: "suite-a",
						name: "Suite A",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "a-idle",
								name: "idle",
								originalImageName: "a.webp",
								userImageName: "",
								src: "/a.webp",
								assetId: "user:imported/pkg-a/idle",
								suiteId: "suite-a",
							},
						],
					},
					{
						id: "suite-b",
						name: "Suite B",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "b-idle",
								name: "idle",
								originalImageName: "b.webp",
								userImageName: "",
								src: "/b.webp",
								assetId: "user:imported/pkg-b/idle",
								suiteId: "suite-b",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		expect(
			root.querySelector(
				'[data-gallery-origin="user"][data-gallery-item-id="b-idle"]',
			),
		).not.toBeNull();
		expect(root.querySelector('[data-gallery-item-id="a-idle"]')).toBeNull();
		expect(root.querySelector('[data-gallery-origin="system"]')).toBeNull();
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(0);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(1);
	});


	it("marks non-deletable current-suite gallery materials as locked", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "suite-1-gallery-idle",
								name: "idle",
								originalImageName: "idle.webp",
								userImageName: "",
								src: "/idle.webp",
								assetId: "user:imported/pkg-1/idle",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		const lockBadge = root.querySelector<HTMLElement>(
			'[data-gallery-item-id="suite-1-gallery-idle"] [data-gallery-lock-badge]',
		);

		expect(lockBadge?.textContent).toBe("locked");
		expect(lockBadge?.hasAttribute("title")).toBe(false);
		const lockHint = root.querySelector<HTMLElement>(
			'[data-gallery-item-id="suite-1-gallery-idle"] [data-gallery-lock-hint]',
		);

		expect(lockHint?.textContent).toBe(
			"正在被Imported Pet的默认动作组引用，先到动作编辑解除引用后可删除",
		);
		expect(lockBadge?.getAttribute("aria-describedby")).toBe(lockHint?.id);
		expect(root.textContent).not.toContain("active");
	});


	it("disables deleting locked active-suite gallery materials with an explanatory title", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {
							idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
						},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "suite-1-gallery-idle",
								name: "idle",
								originalImageName: "idle.webp",
								userImageName: "",
								src: "/idle.webp",
								assetId: "user:imported/pkg-1/idle",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		const deleteAction = root.querySelector<HTMLButtonElement>(
			'[data-gallery-action="delete"][data-gallery-item-id="suite-1-gallery-idle"]',
		);

		expect(deleteAction).not.toBeNull();
		expect(deleteAction?.disabled).toBe(true);
		expect(deleteAction?.getAttribute("title")).toBe(
			"正在被Imported Pet的默认动作组引用，先到动作编辑解除引用后可删除",
		);
	});


	it("removes an unlocked active-suite gallery card through the delete action", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "suite-1-gallery-unused",
								name: "unused",
								originalImageName: "unused.webp",
								userImageName: "",
								src: "/unused.webp",
								assetId: "user:imported/pkg-1/unused",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		expect(
			root.querySelector('[data-gallery-item-id="suite-1-gallery-unused"]'),
		).not.toBeNull();

		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-menu-trigger="suite-1-gallery-unused"]',
			)
			?.click();
		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-action="delete"][data-gallery-item-id="suite-1-gallery-unused"]',
			)
			?.click();

		await flushMicrotasks(12);
		expect(
			root.querySelector('[data-gallery-item-id="suite-1-gallery-unused"]'),
		).toBeNull();
		expect(getUserGalleryItems(readSandboxPreferences(storage).galleryItems)).toEqual([]);
			expect(
				readSandboxPreferences(storage).suiteLibrary.suites[0]?.galleryItems,
			).toEqual([]);
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "已从当前套组移除",
				message: "unused",
				tone: "success",
			});
		});

		it("keeps the gallery unchanged and reports upload failures", async () => {
			class FailingFileReader extends EventTarget {
				result: string | ArrayBuffer | null = null;
				error = new Error("reader failed");

			readAsDataURL(): void {
					queueMicrotask(() => {
						this.dispatchEvent(new Event("error"));
					});
				}
			}

			vi.stubGlobal("FileReader", FailingFileReader);

			const root = document.createElement("div");
			const storage = createStorageStub();
		  vi.stubGlobal("localStorage", storage);

			await seedSandboxPreferences(storage, {
				petScale: 1,
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {},
				actionEditorActionGroupSettings: {},
				galleryItems: [
					{
						id: "gallery-1",
						name: "Quiet idle",
						originalImageName: "quiet-idle.png",
						userImageName: "",
						src: "data:image/png;base64,gallery-idle",
					},
				],
				dividerPercent: 50,
			});

			await mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});
			openGalleryPanel(root);

			const uploadInput = root.querySelector<HTMLInputElement>("[data-gallery-upload]");
			if (!uploadInput) {
				throw new Error("Expected gallery upload input to mount");
			}

			Object.defineProperty(uploadInput, "files", {
				configurable: true,
				value: [new File(["broken"], "broken.png", { type: "image/png" })],
			});
			uploadInput.dispatchEvent(new Event("change", { bubbles: true }));
			await flushMicrotasks(12);
			await flushMicrotasks(12);
			await flushMicrotasks(12);
			await new Promise((resolve) => setTimeout(resolve, 0));

			expect(getUserGalleryItems(readSandboxPreferences(storage).galleryItems)).toHaveLength(1);
			expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).not.toBeNull();
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "上传失败",
				message: "图片没有加入图库，请重新选择文件。",
			});
		});


		it("does not duplicate user gallery assets as system gallery cards when they share the same image", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		  vi.stubGlobal("localStorage", storage);

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "suite-1-gallery-idle",
					name: "idle",
					originalImageName: "idle.webp",
					userImageName: "",
					src: "/idle.webp",
					suiteId: "suite-1",
				},
				{
					id: "suite-1-gallery-working",
					name: "working",
					originalImageName: "working.webp",
					userImageName: "",
					src: "/working.webp",
					suiteId: "suite-1",
				},
			],
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "default-suite",
						name: "Default",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openGalleryPanel(root);

		expect(
			root.querySelector(
				'[data-gallery-origin="user"][data-gallery-item-id="suite-1-gallery-idle"]',
			),
		).not.toBeNull();
		expect(
			root.querySelector(
				'[data-gallery-origin="user"][data-gallery-item-id="suite-1-gallery-working"]',
			),
		).not.toBeNull();
		expect(
			root.querySelector(
				'[data-gallery-origin="system"][data-gallery-item-id="idle"]',
			),
		).toBeNull();
		expect(
			root.querySelector(
				'[data-gallery-origin="system"][data-gallery-item-id="working"]',
			),
		).toBeNull();
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(0);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(2);
	});

	it("paginates gallery items and filters by action group usage with a select", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const galleryItems = Array.from({ length: 30 }, (_, index) => {
			const itemNumber = index + 1;

			return {
				id: `gallery-${itemNumber}`,
				name: `Gallery ${itemNumber}`,
				originalImageName: `gallery-${itemNumber}.webp`,
				userImageName: "",
				src: `data:image/png;base64,gallery-${itemNumber}`,
				assetId: `user:gallery-${itemNumber}`,
				suiteId: "suite-1",
			};
		});

		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [
					{
						id: "suite-1",
						name: "Imported Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [
							{
								id: "rest-phone",
								name: "手机动作",
								stateGroupId: "free-activity",
								visualSlot: "rest-phone",
								assetRef: {
									type: "user",
									assetId: "user:gallery-27",
								},
								imageSrc: "data:image/png;base64,gallery-27",
								durationMs: 7000,
								selectedAppliedActionId: null,
							},
						],
						actionGroupMaterialPools: [
							{
								actionGroupId: "rest-phone",
								coverAssetRef: {
									type: "user",
									assetId: "user:gallery-27",
								},
								materialRefs: [
									{
										assetRef: {
											type: "user",
											assetId: "user:gallery-27",
										},
										enabled: true,
										label: "Gallery 27",
									},
								],
							},
						],
						galleryItems,
					},
				],
			},
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openGalleryPanel(root);

		const filterSelect = root.querySelector<HTMLSelectElement>(
			"[data-gallery-usage-filter]",
		);
		const nextPageAction = root.querySelector<HTMLButtonElement>(
			'[data-gallery-pagination="next"]',
		);

		expect(filterSelect).not.toBeNull();
		expect(root.querySelector("[data-gallery-usage-filter-menu]")).not.toBeNull();
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(24);
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).not.toBeNull();
		expect(root.querySelector('[data-gallery-item-id="gallery-27"]')).toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("全部图片 · 1-24 / 30 项");
		expect(root.querySelector("[data-gallery-pagination-status]")?.textContent).toBe("第 1/2 页");

		nextPageAction?.click();

		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(6);
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).toBeNull();
		expect(root.querySelector('[data-gallery-item-id="gallery-27"]')).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("全部图片 · 25-30 / 30 项");
		expect(root.querySelector("[data-gallery-pagination-status]")?.textContent).toBe("第 2/2 页");

		const updatedFilterSelect = root.querySelector<HTMLSelectElement>(
			"[data-gallery-usage-filter]",
		);

		if (!updatedFilterSelect) {
			throw new Error("Expected gallery usage filter to mount");
		}

		const updatedFilterTrigger = root.querySelector<HTMLButtonElement>(
			"[data-gallery-usage-filter-menu] [data-select-menu-trigger]",
		);
		updatedFilterTrigger?.click();
		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-usage-filter-menu] [data-select-menu-value="action-group-used"]',
			)
			?.click();

		expect(updatedFilterSelect.value).toBe("action-group-used");
		expect(
			root.querySelector<HTMLElement>(
				"[data-gallery-usage-filter-menu] [data-select-menu-trigger]",
			)?.textContent,
		).toContain("动作组使用");
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(1);
		expect(root.querySelector('[data-gallery-item-id="gallery-27"]')).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("动作组使用 · 1-1 / 1 项");
		expect(root.querySelector("[data-gallery-pagination-status]")?.textContent).toBe("第 1/1 页");
	});

});
