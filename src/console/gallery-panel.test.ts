// @vitest-environment jsdom

import { getActiveSuite } from "../state/pet-preferences-service-state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { collectGalleryClips, filterGalleryClips } from "./clip-catalog";
import { createBuiltinPetSuite } from "../state/pet-system-suite-template";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import * as clipAssets from "../asset-store/pet-clip-assets";
import { loadPetPreferences } from "../state/pet-preferences";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	createStorageStub,
	seedEditableSuitePreferences,
	createTestAppearance,
	openGalleryPanel as openGalleryPanelDefault,
	openSuitePanel,
} from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";
import { DEFAULT_BUNDLED_PET_ASSET_SOURCES } from "../asset-store/pet-bundled-assets";
import type { PetGalleryItem } from "../state/pet-preferences";
import * as galleryUpload from "../gallery/pet-gallery-upload";
import {
	createBlankSuite,
	setActiveSuiteInPreferences,
} from "../state/pet-preferences-service-state";
import { commitSandboxPreferencesFromAnotherWindow } from "../pet-app/test-helpers";
import { renderGalleryPanel } from "./panels";

interface PreviewWindowCallOptions {
	suiteId: string;
	itemId: string | null;
	src: string;
	title: string;
	fallbackTitle: string;
	originalImageName: string;
	editable: boolean;
	sequence: { suiteId: string; itemId: string | null; src: string; title: string; editable: boolean }[];
}

const {
	openPetGalleryPreviewWindowMock,
	createPetConsoleToastControllerMock,
	toastControllerShowMock,
} = vi.hoisted(() => {
	const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

	return {
		openPetGalleryPreviewWindowMock: vi.fn(
			async (_options: PreviewWindowCallOptions) => undefined,
		),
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

function readPreviewWindowCall(index: number): PreviewWindowCallOptions {
	const call = openPetGalleryPreviewWindowMock.mock.calls[index]?.[0];

	if (!call) {
		throw new Error(`Expected gallery preview window call ${index + 1}`);
	}

	return call;
}

/** 详情窗口的浏览序列应与当前渲染出来的卡片顺序完全一致。 */
function expectPreviewSequenceToMatchRenderedCards(
	root: HTMLElement,
	call: PreviewWindowCallOptions,
): void {
	const renderedItemIds = Array.from(
		root.querySelectorAll<HTMLElement>("[data-gallery-preview-open]"),
	).map((element) => element.dataset.galleryPreviewOpen ?? null);

	expect(call.sequence.map((entry) => entry.itemId)).toEqual(renderedItemIds);
}

/** 走来源筛选下拉的原生 change 代理路径（与 select menu 选中触发的路径一致）。 */
function switchGallerySource(
	root: HTMLElement,
	filter: "user" | "system" | "all",
): void {
	const sourceSelect = root.querySelector<HTMLSelectElement>(
		"[data-gallery-source-filter]",
	);

	if (!sourceSelect) {
		throw new Error("Expected gallery source filter to mount");
	}

	sourceSelect.value = filter;
	sourceSelect.dispatchEvent(new Event("change", { bubbles: true }));
}

function openGalleryPanel(root: HTMLElement): void {
	openGalleryPanelDefault(root);
	switchGallerySource(root, "user");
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

	it("groups shared clips by ID, including disabled bindings, and filters by every referring action", () => {
		const suite = createBuiltinPetSuite();
		const group = (id: string) => suite.actionGroupsV2!.groups.find(candidate => candidate.id === id)!;
		const phone = group("rest-phone").visual.materialPool.materials[0];
		const ice = group("rest-popsicle").visual.materialPool.materials[0];
		phone.clipRef = { id: ice.clipRef!.id, enabled: false };
		ice.enabled = false;
		const headPat = collectGalleryClips(suite).find(entry => entry.bindings[0].headPat)!;
		// A flip cannot be attached to a head pat, even if its ID resolves.
		headPat.bindings[0].material.clipRef = { ...phone.clipRef };
		const shared = suite.clips![phone.clipRef.id];
		shared.pages = [{ type: "user", assetId: "user:imported/test/gallery-page" }];
		const catalog = collectGalleryClips(suite);
		expect(catalog).toHaveLength(5);
		const filters = { sourceFilter: "user", usageFilter: "action-group-used", searchQuery: "吃冰棍" } as const;
		const matches = filterGalleryClips(catalog, filters);
		expect(matches).toHaveLength(1);
		expect(matches[0].name).toBe("玩手机 / 吃冰棍");
		expect(matches[0].bindings.map(binding => binding.material)).toEqual([phone, ice]);
		expect(filterGalleryClips(catalog, { ...filters, sourceFilter: "system" })).toEqual([]);
		expect(filterGalleryClips(catalog, { ...filters, usageFilter: "action-group-unused" })).toEqual([]);
		group("rest-phone").lifecycle.state = "removed";
		ice.clipRef!.id = "missing";
		expect(collectGalleryClips(suite)).toHaveLength(4);
	});

	it("browses a portrait's clips, restores focus, and opens the referenced blueprint node", async () => {
		vi.spyOn(clipAssets, "createPetClipReaders").mockReturnValue(null);
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const dispose = await mountPetConsoleApp(root, { appearance: createDefaultBundledTestAppearance(), storage });
		openGalleryPanelDefault(root);
		const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
		const portrait = button('[data-gallery-portrait="idle"]');
		portrait.click();
		expect(root.querySelectorAll("[data-related-clip]")).toHaveLength(6);
		button('[data-related-clip="0"]').click();
		const detail = root.querySelector<HTMLElement>("[data-gallery-clip-detail]")!;
		expect(detail.textContent).toContain("玩手机");
		expect(detail.textContent).toContain("翻牌演出");
		expect(detail.textContent).toContain("24 fps");
		expect(detail.textContent).toContain("短片资源缺失");
		expect(detail.textContent).toContain("MB");
		expect(detail.querySelector("[data-gallery-clip-seek]")?.getAttribute("max")).toBe("240");
		button("[data-clip-next]").click();
		expect(detail.querySelector("h2")?.textContent).toBe("踮脚张望");
		detail.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(document.activeElement).toBe(portrait);
		expect(root.querySelector("[inert]")).toBeNull();
		button('[data-gallery-media-filter="clip"]').click();
		button('[data-gallery-clip="head-pat"] [data-gallery-clip-open]').click();
		expect(root.querySelector("[data-gallery-clip-detail]")?.textContent).toContain("2.5 秒");
		button("[data-gallery-clip-blueprint]").click();
		expect(root.querySelector('[data-action-workflow-state-option="user-feedback"]')?.getAttribute("aria-selected")).toBe("true");
		const selected = button('[data-action-workflow-node][aria-pressed="true"]');
		expect(selected.textContent).toContain("摸头");
		expect(document.activeElement).toBe(selected);
		dispose();
	});

	it("inspects appearance-only portraits without adding or editing an image member", async () => {
		vi.spyOn(clipAssets, "createPetClipReaders").mockReturnValue(null);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage);
		const root = document.createElement("div");
		document.body.append(root);
		const dispose = await mountPetConsoleApp(root, { appearance: createDefaultBundledTestAppearance(), storage });
		openGalleryPanelDefault(root);
		const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
		button('[data-gallery-media-filter="clip"]').click();
		expect(root.querySelector("[data-gallery-card], [data-gallery-upload-trigger], [data-gallery-selection-action]")).toBeNull();
		button("[data-gallery-clip-open]").click();
		button("[data-clip-portrait-link]").click();
		expect(root.querySelectorAll("[data-related-clip]")).toHaveLength(6);
		button("[data-portrait-open]").click();
		expect(readPreviewWindowCall(0)).toMatchObject({ itemId: null, editable: false, title: "待机默认" });
		expect(getActiveSuite(readSandboxPreferences(storage)).galleryItems).toHaveLength(0);
		dispose();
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
		// 选择态卡片是整卡 aria-pressed 切换按钮；锁定 / 系统卡不出选择控件，仍可预览。
		expect(
			root.querySelector('[data-gallery-selection-toggle="free"]')?.getAttribute("aria-pressed"),
		).toBe("true");
		expect(
			root.querySelector('[data-gallery-selection-toggle="locked"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-gallery-selection-toggle="system"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-gallery-preview-open="locked"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-gallery-preview-open="system"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-gallery-item-id="locked"]')?.classList.contains("pet-gallery-card--locked"),
		).toBe(true);
		expect(
			root.querySelector('[data-gallery-item-id="system"]')?.classList.contains("pet-gallery-card--locked"),
		).toBe(true);
		expect(
			root.querySelector('[data-gallery-item-id="locked"] [data-gallery-lock-badge]')?.textContent,
		).toBe("使用中");
		expect(
			root.querySelector('[data-gallery-item-id="system"] [data-gallery-lock-badge]')?.textContent,
		).toBe("系统");
		expect(root.querySelector("[data-gallery-delete-modal]")?.textContent).toContain("Test suite");
		expect(root.querySelector("[data-gallery-delete-confirm]")?.textContent).toContain("确认移出");
		expect(root.querySelector("[data-gallery-delete-modal]")?.textContent).toContain("底层图片文件会保留，其他套组不受影响");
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
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')?.click();
		expect(document.activeElement).toBe(root.querySelector("[data-gallery-selection-all-current]"));
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-toggle="candidate-1"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-pagination="next"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-toggle="candidate-26"]')?.click();
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 2 项");
		root.querySelector<HTMLButtonElement>("[data-gallery-selection-select-all]")?.click();
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 26 项");
		root.querySelector<HTMLButtonElement>("[data-gallery-selection-delete]")?.click();
		expect(root.querySelector("[data-gallery-delete-dialog]")?.textContent).toContain("移出 26 项图片");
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
		expect(getActiveSuite(readSandboxPreferences(storage)).galleryItems).toEqual([]);
		expect(toastControllerShowMock).toHaveBeenLastCalledWith(expect.objectContaining({ title: "媒体库已更新" }));
	});

	it("renders the gallery as a flat image-first grid with centered captions and editable user menus", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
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
		switchGallerySource(root, "user");

		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryHeaderEnterAction = root.querySelector<HTMLElement>(
			'[data-console-workspace-header] [data-gallery-selection-action="enter"]',
		);
		const galleryHeaderUploadTrigger = root.querySelector<HTMLElement>(
			'[data-console-workspace-header] [data-gallery-upload-trigger]',
		);
		const galleryLibrary = root.querySelector<HTMLElement>("[data-gallery-library]");
		const galleryGrid = root.querySelector<HTMLElement>("[data-gallery-grid]");

		expect(galleryPanel).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		// 显式筛选用户资产，只显示用户上传的 1 张。
		expect(root.querySelector("[data-gallery-toolbar]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-toolbar-summary]")).toBeNull();
		expect(root.querySelector("[data-gallery-search]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-usage-filter]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-usage-filter-menu]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-source-filter]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-source-filter-menu]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-pagination-controls]")).not.toBeNull();
		// 摘要与分页位于网格下方状态行，不再折进工具栏。
		expect(root.querySelector("[data-gallery-footer]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-toolbar] [data-gallery-pagination-controls]")).toBeNull();
		expect(root.querySelector("[data-gallery-footer] [data-gallery-list-summary]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("用户资产 · 1-1 / 1 项");
		expect(galleryHeaderEnterAction).not.toBeNull();
		expect(galleryHeaderUploadTrigger).not.toBeNull();
		expect(root.querySelector("[data-gallery-toolbar-menu-trigger]")).toBeNull();
		expect(galleryLibrary).not.toBeNull();
		expect(root.querySelector("[data-gallery-meta]")).toBeNull();
		expect(root.querySelector("[data-gallery-inspector]")).toBeNull();
		expect(galleryGrid).not.toBeNull();
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(1);
		expect(root.querySelectorAll("[data-gallery-caption]")).toHaveLength(1);
		expect(root.querySelectorAll('[data-gallery-origin="user"]')).toHaveLength(1);
		expect(root.querySelectorAll('[data-gallery-origin="system"]')).toHaveLength(0);

		switchGallerySource(root, "all");
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("全部素材 · 1-8 / 8 项");
		expect(root.querySelectorAll("[data-gallery-clip-open]")).toHaveLength(7);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(1);
		expect(root.querySelectorAll("[data-gallery-menu-trigger]")).toHaveLength(1);
		const userPreview = root.querySelector<HTMLButtonElement>(
			'[data-gallery-preview-open="gallery-1"]',
		);
		const userMenuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-gallery-menu-trigger="gallery-1"]',
		);
		expect(userMenuTrigger?.classList.contains("pet-ui-menu-trigger")).toBe(true);
		expect(root.querySelectorAll("[data-gallery-preview-open]")).toHaveLength(1);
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

		if (!userPreview || !userMenuTrigger) {
			throw new Error("Expected gallery preview and menu triggers to mount");
		}

		await flushMicrotasks(12);
		const preferencesBeforePreview = readSandboxPreferences(storage);

		userPreview.click();

		expect(readSandboxPreferences(storage)).toEqual(preferencesBeforePreview);
		const userPreviewCall = readPreviewWindowCall(0);
		expect(userPreviewCall).toMatchObject({
			suiteId: "user-suite",
			itemId: "gallery-1",
			src: "data:image/png;base64,gallery-idle",
			title: "安静待机",
			fallbackTitle: "Quiet idle",
			originalImageName: "quiet-idle.png",
			editable: true,
		});
		// 浏览序列跟随当前渲染顺序，跨张切换与卡片列表一致。
		expectPreviewSequenceToMatchRenderedCards(root, userPreviewCall);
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

		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledTimes(2);
		expect(readPreviewWindowCall(1)).toMatchObject({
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
		expect(getActiveSuite(readSandboxPreferences(storage)).galleryItems).toEqual([]);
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

		await seedEditableSuitePreferences(storage, {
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
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openGalleryPanel(root);
		switchGallerySource(root, "all");

		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-item-id="gallery-user-name"] [data-gallery-caption]',
			)?.textContent,
		).toBe("用户命名");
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

		expect(readPreviewWindowCall(0)).toMatchObject({
			itemId: "gallery-user-name",
			src: "data:image/png;base64,user-name",
			title: "用户命名",
			fallbackTitle: "Legacy name",
			originalImageName: "original-name.webp",
			editable: true,
		});
		expect(readPreviewWindowCall(1)).toMatchObject({
			itemId: "gallery-original-name",
			src: "data:image/png;base64,original-name",
			title: "Legacy fallback",
			fallbackTitle: "Legacy fallback",
			originalImageName: "camera-roll.webp",
			editable: true,
		});
		expect(readPreviewWindowCall(2)).toMatchObject({
			itemId: "gallery-legacy-name",
			src: "data:image/png;base64,legacy-name",
			title: "Only legacy",
			fallbackTitle: "Only legacy",
			originalImageName: "Only legacy",
			editable: true,
		});
		// 三次打开都基于同一份筛选结果：用户素材在前，系统素材随后，顺序与卡片一致。
		expect(
			readPreviewWindowCall(0).sequence.slice(0, 3).map((entry) => entry.itemId),
		).toEqual(["gallery-user-name", "gallery-original-name", "gallery-legacy-name"]);
		expectPreviewSequenceToMatchRenderedCards(root, readPreviewWindowCall(0));
		expect(readPreviewWindowCall(2).sequence.map((entry) => entry.itemId)).toEqual(
			readPreviewWindowCall(0).sequence.map((entry) => entry.itemId),
		);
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
		switchGallerySource(root, "all");

		expect(
			root.querySelectorAll('[data-gallery-origin="system"]'),
		).toHaveLength(16);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(16);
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
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(16);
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
					src: DEFAULT_BUNDLED_PET_ASSET_SOURCES["free-activity"],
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
		switchGallerySource(root, "all");

		expect(
			root.querySelector('[data-gallery-preview-open="default-suite-system-free-activity"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-gallery-preview-open="bundled-xiaoz-rest-phone"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-gallery-preview-open="bundled-xiaoz-rest-phone-2"]'),
		).not.toBeNull();
		expect(root.querySelectorAll('[data-gallery-origin="system"]')).toHaveLength(16);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(16);
	});

	it("dismisses an open gallery menu on outside click and Escape", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		document.body.append(root);

		await seedEditableSuitePreferences(storage, {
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
			root.querySelector('[data-gallery-selection-action="enter"]'),
		);
	});

	it("toggles gallery menus without rebuilding the gallery DOM", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		document.body.append(root);

		await seedEditableSuitePreferences(storage, {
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

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();
		switchGallerySource(root, "user");

		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryHeaderUploadTrigger = root.querySelector<HTMLButtonElement>(
			'[data-console-workspace-header] [data-gallery-upload-trigger]',
		);
		const galleryLibrary = root.querySelector<HTMLElement>("[data-gallery-library]");

		// 显式切到「用户资产」后没有用户图片：展示套组空态与上传主动作。
		expect(galleryPanel).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(root.querySelector("[data-gallery-toolbar]")).not.toBeNull();
		expect(root.querySelector('[data-console-summary="gallery"]')).toBeNull();
		expect(root.querySelector("[data-gallery-usage-filter]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("用户资产 · 0 项");
		expect(root.querySelector("[data-gallery-grid]")).toBeNull();
		expect(
			root.querySelector("[data-gallery-empty]")?.textContent,
		).toContain("还没有图片");
		expect(galleryHeaderUploadTrigger).not.toBeNull();
		expect(galleryLibrary).not.toBeNull();
		expect(root.querySelector("[data-gallery-inspector]")).toBeNull();

		if (!galleryHeaderUploadTrigger) {
			throw new Error("Expected gallery upload trigger to mount");
		}

		const uploadInput = root.querySelector<HTMLInputElement>(
			"[data-gallery-upload]",
		);

		if (!uploadInput) {
			throw new Error("Expected gallery upload input to mount");
		}

		// 页头上传入口直接触发隐藏 file input。
		const uploadInputClickSpy = vi.spyOn(uploadInput, "click");
		galleryHeaderUploadTrigger.click();
		expect(uploadInputClickSpy).toHaveBeenCalledOnce();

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
		// 切换到全部图片也只显示当前套组的资产。
		expect(
			root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]'),
		).toHaveLength(1);
		expect(root.querySelector("[data-gallery-empty]")).toBeNull();
		switchGallerySource(root, "all");
		expect(
			root.querySelectorAll(
				'[data-gallery-card][data-gallery-origin="system"]',
			),
		).toHaveLength(0);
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

		expect(readPreviewWindowCall(0)).toMatchObject({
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
		await seedEditableSuitePreferences(storage);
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
		await vi.waitFor(() => expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: "图片已加入媒体库" })));

		const preferences = readSandboxPreferences(storage);
		expect(preferences.suiteLibrary.activeSuiteId).toBe(activeSuiteId);
		expect(preferences.galleryItems).not.toContainEqual(expect.objectContaining({ assetId: "user:upload/upload" }));
		expect(preferences.suiteLibrary.suites.find((suite) => suite.id === originalSuiteId)?.galleryItems).toContainEqual(
			expect.objectContaining({ assetId: "user:upload/upload", src: "asset://local/uploads/upload.png", suiteId: originalSuiteId }),
		);
		unmount();
	});

	it("shows uploaded images first in batch order and returns to the first page", async () => {
		class MockFileReader extends EventTarget {
			result = "data:image/png;base64,Zmlyc3Q=";
			readAsDataURL(file: File): void {
				this.result = file.name === "first-new.png"
					? "data:image/png;base64,Zmlyc3Q="
					: "data:image/png;base64,c2Vjb25k";
				this.dispatchEvent(new Event("load"));
			}
		}
		vi.stubGlobal("FileReader", MockFileReader);
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const oldItems = Array.from({ length: 30 }, (_, index) => ({
			id: `old-gallery-${index + 1}`,
			name: `Old image ${index + 1}`,
			originalImageName: `old-${index + 1}.png`,
			userImageName: "",
			src: `data:image/png;base64,old-${index + 1}`,
		}));
		await seedSandboxPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-1",
				suites: [{
					id: "suite-1",
					name: "Upload test suite",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceRefs: {},
					appearanceSources: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: oldItems,
				}],
			},
		});
		const unmount = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);
		root.querySelector<HTMLButtonElement>('[data-gallery-pagination="next"]')?.click();
		expect(root.querySelector('[data-gallery-pagination-page][aria-current="page"]')?.textContent).toBe("2");
		const input = root.querySelector<HTMLInputElement>("[data-gallery-upload]")!;
		Object.defineProperty(input, "files", {
			value: [
				new File(["first"], "first-new.png", { type: "image/png" }),
				new File(["second"], "second-new.png", { type: "image/png" }),
			],
		});
		input.dispatchEvent(new Event("change"));
		await vi.waitFor(() => expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "图片已加入媒体库" }),
		));

		expect(getUserGalleryItems(readSandboxPreferences(storage).galleryItems)
			.map((item) => item.originalImageName).slice(0, 3)).toEqual([
			"first-new.png", "second-new.png", "old-1.png",
		]);
		expect(Array.from(root.querySelectorAll<HTMLElement>("[data-gallery-caption]"))
			.map((caption) => caption.textContent).slice(0, 3)).toEqual([
			"first-new", "second-new", "Old image 1",
		]);
		expect(root.querySelector('[data-gallery-pagination-page][aria-current="page"]')?.textContent).toBe("1");
		unmount();
	});

	it("shows just the declared system artwork of an imported copy alongside its editable uploads", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			gallerySystemItemNames: { "copy-idle": "旧命名" },
			galleryItems: [
				{
					id: "copy-idle", assetId: "system:default-pet/idle",
					assetRef: { type: "system", assetId: "default-pet/idle" },
					name: "副本待机", originalImageName: "idle.webp", userImageName: "", src: "",
				},
				{
					id: "copy-phone", assetId: "system:bundled/xiaoz-rest-phone-2",
					name: "副本手机", originalImageName: "phone.webp", userImageName: "", src: "",
				},
				{
					id: "copy-upload", name: "上传图片", originalImageName: "custom.webp",
					userImageName: "", src: "data:image/png;base64,custom",
				},
			],
		});
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanelDefault(root);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(2);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(1);
		expect(root.querySelector("[data-gallery-upload-trigger]")).not.toBeNull();
		openSystemGalleryPreview(root, "copy-idle");
		const preview = readPreviewWindowCall(0);
		expect(preview).toMatchObject({ suiteId: "user-suite", title: "副本待机", editable: true });
		expectPreviewSequenceToMatchRenderedCards(root, preview);
		expect(preview.sequence.every(item => item.suiteId === "user-suite" && item.editable)).toBe(true);
		expect(root.querySelector('[data-gallery-action="delete"][data-gallery-item-id="copy-idle"]')).toBeNull();
		cleanup();
	});

	it("keeps the official gallery and its standalone preview sequence read-only", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedSandboxPreferences(storage, {
			...loadPetPreferences(storage),
			gallerySystemItemNames: { idle: "旧的自定义名称" },
		});
		const preferencesBeforePreview = readSandboxPreferences(storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openGalleryPanelDefault(root);
		expect(root.querySelector("[data-gallery-upload-trigger], [data-gallery-upload]")).toBeNull();
		expect(root.querySelector("[data-gallery-selection-action]")).toBeNull();
		switchGallerySource(root, "system");
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(15);
		expect(root.querySelectorAll("[data-gallery-caption]")).toHaveLength(15);
		expect(root.querySelectorAll("[data-gallery-menu-trigger]")).toHaveLength(15);
		expect(root.querySelectorAll("[data-gallery-preview-open]")).toHaveLength(15);
		expect(root.querySelector('[data-gallery-item-id="idle"] [data-gallery-caption]')?.textContent).toBe("待机默认");
		const systemLockBadges = root.querySelectorAll(
			'[data-gallery-origin="system"] [data-gallery-lock-badge]',
		);
		expect(root.querySelectorAll("[data-gallery-system-badge]")).toHaveLength(
			0,
		);
		expect(systemLockBadges).toHaveLength(15);
		expect(systemLockBadges[0]?.textContent).toBe("系统");
		expect(systemLockBadges[0]?.hasAttribute("title")).toBe(false);
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-origin="system"] [data-gallery-lock-hint]',
			)?.textContent,
		).toBe("系统内置图片，不能删除");
		const idleMenuTrigger = root.querySelector<HTMLButtonElement>('[data-gallery-menu-trigger="idle"]')!;
		expect(idleMenuTrigger.classList.contains("pet-ui-menu-trigger")).toBe(true);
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

		expect(openSystemGalleryPreview(root).getAttribute("aria-label")).toBe("预览 待机默认");

		const systemPreviewCall = readPreviewWindowCall(0);
		expect(systemPreviewCall).toMatchObject({
			suiteId: "default-suite",
			itemId: "idle",
			src: DEFAULT_BUNDLED_PET_ASSET_SOURCES.idle,
			title: "待机默认",
			fallbackTitle: "待机默认",
			originalImageName: "pet-xiaoz-idle.webp",
			editable: false,
		});
		// 系统素材页签同样按当前渲染顺序给出浏览序列。
		expectPreviewSequenceToMatchRenderedCards(root, systemPreviewCall);
		expect(systemPreviewCall.sequence.every(item => item.suiteId === "default-suite" && !item.editable)).toBe(true);
		switchGallerySource(root, "user");
		expect(root.querySelector("[data-gallery-empty]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-upload-trigger], [data-gallery-upload]")).toBeNull();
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
		// 空图库展示套组空态 + 上传主动作，不用默认桌宠图填充。
		const emptyState = root.querySelector<HTMLElement>("[data-gallery-empty]");
		expect(emptyState?.textContent).toContain("甘雨套组」还没有图片");
		expect(emptyState?.querySelector("[data-gallery-upload-trigger]")).not.toBeNull();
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

		expect(lockBadge?.textContent).toBe("使用中");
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
				getActiveSuite(readSandboxPreferences(storage))?.galleryItems,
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

			await seedEditableSuitePreferences(storage, {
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
				message: "图片没有加入媒体库，请重新选择文件。",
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
								visualSlot: "free-activity",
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
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("用户资产 · 1-24 / 30 项");
		expect(root.querySelector('[data-gallery-pagination-page][aria-current="page"]')?.textContent).toBe("1");

		nextPageAction?.click();

		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(6);
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).toBeNull();
		expect(root.querySelector('[data-gallery-item-id="gallery-27"]')).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("用户资产 · 25-30 / 30 项");
		expect(root.querySelector('[data-gallery-pagination-page][aria-current="page"]')?.textContent).toBe("2");

		// 页码直跳回第一页。
		root.querySelector<HTMLButtonElement>('[data-gallery-pagination-page="1"]')?.click();
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(24);
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("用户资产 · 1-24 / 30 项");
		expect(root.querySelector('[data-gallery-pagination-page][aria-current="page"]')?.textContent).toBe("1");

		root.querySelector<HTMLButtonElement>('[data-gallery-pagination="next"]')?.click();
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(6);
		expect(root.querySelector('[data-gallery-item-id="gallery-27"]')).not.toBeNull();

		// 跨分页浏览：详情窗口的序列覆盖整个筛选结果，而不只是当前页的 6 张。
		root
			.querySelector<HTMLButtonElement>('[data-gallery-preview-open="gallery-27"]')
			?.click();
		const crossPagePreviewCall = readPreviewWindowCall(0);
		expect(crossPagePreviewCall.itemId).toBe("gallery-27");
		expect(crossPagePreviewCall.sequence).toHaveLength(30);
		expect(crossPagePreviewCall.sequence[0]?.itemId).toBe("gallery-1");
		expect(crossPagePreviewCall.sequence[26]?.itemId).toBe("gallery-27");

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
		).toContain("正在使用");
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(1);
		expect(root.querySelector('[data-gallery-item-id="gallery-27"]')).not.toBeNull();
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toBe("用户资产 · 1-1 / 1 项");
		expect(root.querySelectorAll("[data-gallery-pagination-page]")).toHaveLength(1);
		expect(root.querySelector('[data-gallery-pagination-page][aria-current="page"]')?.textContent).toBe("1");

		// 筛选同样收窄浏览序列：只剩命中项时序列里也只有它。
		root
			.querySelector<HTMLButtonElement>('[data-gallery-preview-open="gallery-27"]')
			?.click();
		expect(readPreviewWindowCall(1).sequence.map((entry) => entry.itemId)).toEqual([
			"gallery-27",
		]);
	});

	it("filters gallery items by search query across names and original file names", async () => {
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
								id: "suite-1-nap",
								name: "打盹",
								originalImageName: "nap.webp",
								userImageName: "",
								src: "data:image/png;base64,nap",
								suiteId: "suite-1",
							},
							{
								id: "suite-1-desk",
								name: "Desk cleanup",
								originalImageName: "整理桌面.webp",
								userImageName: "",
								src: "data:image/png;base64,desk",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(2);

		const searchInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
		if (!searchInput) {
			throw new Error("Expected gallery search input to mount");
		}

		searchInput.focus();
		searchInput.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
		searchInput.value = "da'ge'dun";
		searchInput.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
		expect(root.querySelector("[data-gallery-search]")).toBe(searchInput);
		expect(document.activeElement).toBe(searchInput);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(2);

		// 部分输入法在 compositionend 前发送 isComposing=false 的最终 input。
		searchInput.value = "打盹";
		searchInput.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: false }));
		expect(root.querySelector("[data-gallery-search]")).toBe(searchInput);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(2);
		searchInput.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "打盹" }));

		const filteredSearchInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(1);
		expect(root.querySelector('[data-gallery-item-id="suite-1-nap"]')).not.toBeNull();
		expect(root.querySelector('[data-gallery-item-id="suite-1-desk"]')).toBeNull();
		expect(filteredSearchInput?.value).toBe("打盹");
		// 组合提交后应用筛选并恢复焦点和实际光标位置。
		expect(document.activeElement).toBe(filteredSearchInput);
		expect(filteredSearchInput?.selectionStart).toBe("打盹".length);
		expect(filteredSearchInput?.selectionEnd).toBe("打盹".length);

		// 也匹配原始文件名，并清空恢复全部结果。
		const nextSearchInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
		nextSearchInput!.value = "NAP.webp";
		nextSearchInput!.setSelectionRange(1, 1);
		nextSearchInput!.dispatchEvent(new Event("input", { bubbles: true }));
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(1);
		expect(root.querySelector('[data-gallery-item-id="suite-1-nap"]')).not.toBeNull();
		const editedSearchInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
		expect(document.activeElement).toBe(editedSearchInput);
		expect(editedSearchInput?.selectionStart).toBe(1);
		expect(editedSearchInput?.selectionEnd).toBe(1);

		const clearSearchInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
		clearSearchInput!.value = "";
		clearSearchInput!.dispatchEvent(new Event("input", { bubbles: true }));
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(2);

		// 仅收到 InputEvent.isComposing 时也必须保留输入节点与现有结果。
		const noResultSearchInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
		noResultSearchInput!.value = "bu'cun'zai";
		noResultSearchInput!.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
		expect(root.querySelector("[data-gallery-search]")).toBe(noResultSearchInput);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(2);
		noResultSearchInput!.value = "不存在的图片";
		noResultSearchInput!.setSelectionRange(1, 3, "backward");
		noResultSearchInput!.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "不存在的图片" }));
		const noResultCommittedInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
		expect(noResultCommittedInput?.value).toBe("不存在的图片");
		expect(noResultCommittedInput?.selectionStart).toBe(1);
		expect(noResultCommittedInput?.selectionEnd).toBe(3);
		expect(noResultCommittedInput?.selectionDirection).toBe("backward");
		// 搜索无结果时展示安静空态，而不是上传 CTA。
		expect(root.querySelector("[data-gallery-grid]")).toBeNull();
		expect(root.querySelector("[data-gallery-empty]")?.textContent).toContain("没有匹配的素材");
		expect(
			root.querySelector("[data-gallery-empty] [data-gallery-upload-trigger]"),
		).toBeNull();
	});

	it("switches the gallery source filter and keeps focus on the filter trigger", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage, {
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

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanelDefault(root);

		// 首次进入默认展示当前套组的全部来源（ZP-2026-0126）。
		expect(
			root.querySelector<HTMLSelectElement>("[data-gallery-source-filter]")?.value,
		).toBe("all");
		expect(
			root.querySelector("[data-gallery-list-summary]")?.textContent,
		).toContain("全部素材");

		switchGallerySource(root, "user");

		// 显式切到「用户资产」后只保留用户图片。
		expect(
			root.querySelector<HTMLSelectElement>("[data-gallery-source-filter]")?.value,
		).toBe("user");
		expect(
			root.querySelector<HTMLElement>("[data-gallery-source-filter-menu] [data-select-menu-trigger]")
				?.textContent,
		).toContain("用户资产");
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(1);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(0);

		root
			.querySelector<HTMLButtonElement>("[data-gallery-source-filter-menu] [data-select-menu-trigger]")
			?.click();
		root
			.querySelector<HTMLButtonElement>(
				'[data-gallery-source-filter-menu] [data-select-menu-value="system"]',
			)
			?.click();

		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(0);
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="system"]')).toHaveLength(0);
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toContain("系统素材");
		expect(
			root.querySelector<HTMLSelectElement>("[data-gallery-source-filter]")?.value,
		).toBe("system");
		expect(
			root.querySelector<HTMLElement>("[data-gallery-source-filter-menu] [data-select-menu-trigger]")
				?.textContent,
		).toContain("系统素材");
		// 重挂后焦点回到来源筛选 trigger，保持键盘连续性。
		expect(document.activeElement).toBe(
			root.querySelector("[data-gallery-source-filter-menu] [data-select-menu-trigger]"),
		);

		switchGallerySource(root, "all");

		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(1);
		expect(root.querySelector("[data-gallery-list-summary]")?.textContent).toContain("全部素材");
		expect(document.activeElement).toBe(
			root.querySelector("[data-gallery-source-filter-menu] [data-select-menu-trigger]"),
		);
	});

	it("previews selection-mode cards with double click and keyboard while single click toggles", async () => {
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
								id: "suite-1-free",
								name: "free",
								originalImageName: "free.webp",
								userImageName: "",
								src: "/free.webp",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')?.click();

		// 选择态不渲染单卡 ⋯ 菜单；页头只剩「退出选择」。
		expect(root.querySelector("[data-gallery-menu-trigger]")).toBeNull();
		expect(root.querySelector('[data-gallery-selection-action="enter"]')).toBeNull();
		expect(root.querySelector("[data-gallery-selection-exit]")).not.toBeNull();

		const toggle = root.querySelector<HTMLButtonElement>(
			'[data-gallery-selection-toggle="suite-1-free"]',
		);
		if (!toggle) {
			throw new Error("Expected selection toggle to mount");
		}

		toggle.click();
		expect(root.querySelector('[data-gallery-selection-toggle="suite-1-free"]')?.getAttribute("aria-pressed")).toBe("true");
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 1 项");

		// 双击打开预览且不改变选择集合。
		const requeryToggle = root.querySelector<HTMLButtonElement>(
			'[data-gallery-selection-toggle="suite-1-free"]',
		)!;
		requeryToggle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		await flushMicrotasks(4);
		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledTimes(1);
		expect(root.querySelector('[data-gallery-selection-toggle="suite-1-free"]')?.getAttribute("aria-pressed")).toBe("true");

		// 卡片按钮焦点下 Enter / Space 预览，且不再触发 click 切换选择。
		const focusedToggle = root.querySelector<HTMLButtonElement>(
			'[data-gallery-selection-toggle="suite-1-free"]',
		)!;
		focusedToggle.focus();
		focusedToggle.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
		await flushMicrotasks(4);
		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledTimes(2);
		expect(root.querySelector('[data-gallery-selection-toggle="suite-1-free"]')?.getAttribute("aria-pressed")).toBe("true");

		focusedToggle.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
		await flushMicrotasks(4);
		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledTimes(3);
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 1 项");

		// 退出选择回到页头按钮并恢复浏览态控件。
		root.querySelector<HTMLButtonElement>("[data-gallery-selection-exit]")?.click();
		expect(root.querySelector("[data-gallery-selection-toolbar]")).toBeNull();
		expect(root.querySelector('[data-gallery-selection-action="enter"]')).not.toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-gallery-selection-action="enter"]'),
		);
	});

	it("exits gallery selection mode with Escape when no menu or dialog is open", async () => {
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
								id: "suite-1-free",
								name: "free",
								originalImageName: "free.webp",
								userImageName: "",
								src: "/free.webp",
								suiteId: "suite-1",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-toggle="suite-1-free"]')?.click();
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 1 项");

		root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

		expect(root.querySelector("[data-gallery-selection-toolbar]")).toBeNull();
		expect(root.querySelector('[data-gallery-selection-action="enter"]')).not.toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-gallery-selection-action="enter"]'),
		);

		// 弹窗打开时 Escape 只关弹窗，不退出选择态。
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-action="enter"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-selection-toggle="suite-1-free"]')?.click();
		root.querySelector<HTMLButtonElement>("[data-gallery-selection-delete]")?.click();
		expect(root.querySelector("[data-gallery-delete-dialog]")).not.toBeNull();

		root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

		expect(root.querySelector("[data-gallery-delete-dialog]")).toBeNull();
		expect(root.querySelector("[data-gallery-selection-toolbar]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-selection-count]")?.textContent).toContain("已选 1 项");
	});

	it("triggers the upload input from the empty gallery call to action", async () => {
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
				activeSuiteId: "suite-empty",
				suites: [
					{
						id: "suite-empty",
						name: "空图库套组",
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

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		const uploadInput = root.querySelector<HTMLInputElement>("[data-gallery-upload]");
		if (!uploadInput) {
			throw new Error("Expected gallery upload input to mount");
		}
		const emptyUploadTrigger = root.querySelector<HTMLButtonElement>(
			"[data-gallery-empty] [data-gallery-upload-trigger]",
		);
		if (!emptyUploadTrigger) {
			throw new Error("Expected empty gallery upload trigger to mount");
		}

		const uploadInputClickSpy = vi.spyOn(uploadInput, "click");
		emptyUploadTrigger.click();
		expect(uploadInputClickSpy).toHaveBeenCalledOnce();
	});

	it("hides avatar-derived gallery items from the suite gallery", async () => {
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
				activeSuiteId: "suite-avatar",
				suites: [
					{
						id: "suite-avatar",
						name: "头像套组",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						avatar: {
							schemaVersion: 1,
							assetRef: { type: "user", assetId: "user:upload/avatar-1" },
							source: {
								assetRef: { type: "user", assetId: "user:upload/avatar-source-1" },
								crop: { x: 0, y: 0, width: 1, height: 1 },
							},
						},
						createdActionGroups: [],
						galleryItems: [
							{
								id: "user:upload/avatar-1",
								assetRef: { type: "user", assetId: "user:upload/avatar-1" },
								assetId: "user:upload/avatar-1",
								name: "Avatar",
								originalImageName: "avatar.png",
								userImageName: "",
								src: "data:image/png;base64,avatar",
							},
							{
								id: "user:upload/avatar-source-1",
								assetRef: { type: "user", assetId: "user:upload/avatar-source-1" },
								assetId: "user:upload/avatar-source-1",
								name: "Avatar source",
								originalImageName: "avatar-source.png",
								userImageName: "",
								src: "data:image/png;base64,avatar-source",
							},
							{
								id: "user:upload/normal-1",
								assetRef: { type: "user", assetId: "user:upload/normal-1" },
								assetId: "user:upload/normal-1",
								name: "Normal",
								originalImageName: "normal.png",
								userImageName: "",
								src: "data:image/png;base64,normal",
							},
						],
					},
				],
			},
		});

		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		// 头像成品与裁切源在图库中不可见，普通用户图片照常展示。
		expect(root.querySelectorAll('[data-gallery-card][data-gallery-origin="user"]')).toHaveLength(1);
		expect(root.querySelector('[data-gallery-item-id="user:upload/avatar-1"]')).toBeNull();
		expect(root.querySelector('[data-gallery-item-id="user:upload/avatar-source-1"]')).toBeNull();
		expect(root.querySelector('[data-gallery-item-id="user:upload/normal-1"]')).not.toBeNull();
	});

});
