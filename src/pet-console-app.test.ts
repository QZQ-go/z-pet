// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "./ai/ai-credential-store";
import { AI_SETTINGS_KEY, createMemoryAiSettingsStore } from "./ai/ai-settings-store";
import type {
	PetActionEditorModel,
	PetActionEditorModelInput,
} from "./suite/pet-action-editor-model";
import { createDefaultPetAppearanceConfig } from "./pet-appearance";
import {
	downloadSuitePackageArchive,
	mountPetConsoleApp,
} from "./pet-console-app";
import { PET_MOTION_PRESET_ONCE_DURATIONS_MS } from "./runtime/pet-motion-contract";
import { loadPetPreferences, savePetPreferences } from "./state/pet-preferences";
import { DEFAULT_PET_REST_CONFIG } from "./runtime/pet-runtime-contract";

type CreateDesktopPetActionEditorModel = (
	input: PetActionEditorModelInput,
) => PetActionEditorModel;

const {
	openPetGalleryPreviewWindowMock,
	createDesktopPetActionEditorModelMock,
	createDesktopPetActionEditorModelActualRef,
	createPetConsoleToastControllerMock,
	toastControllerShowMock,
	toastControllerDismissMock,
	toastControllerClearMock,
	toastControllerDestroyMock,
} = vi.hoisted(() => {
	const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");
	const toastControllerDismissMock = vi.fn();
	const toastControllerClearMock = vi.fn();
	const toastControllerDestroyMock = vi.fn();

	return {
		openPetGalleryPreviewWindowMock: vi.fn(async () => undefined),
		createDesktopPetActionEditorModelMock: vi.fn(),
		createDesktopPetActionEditorModelActualRef: {
			current: null as null | CreateDesktopPetActionEditorModel,
		},
		createPetConsoleToastControllerMock: vi.fn(() => ({
			show: toastControllerShowMock,
			dismiss: toastControllerDismissMock,
			clear: toastControllerClearMock,
			destroy: toastControllerDestroyMock,
		})),
		toastControllerShowMock,
		toastControllerDismissMock,
		toastControllerClearMock,
		toastControllerDestroyMock,
	};
});

vi.mock("./shell/pet-gallery-preview-window", () => ({
	openPetGalleryPreviewWindow: openPetGalleryPreviewWindowMock,
}));

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

vi.mock("./suite/pet-action-editor-model", async (importOriginal) => {
	const actual = await importOriginal<typeof import("./suite/pet-action-editor-model")>();

	createDesktopPetActionEditorModelActualRef.current =
		actual.createDesktopPetActionEditorModel;
	createDesktopPetActionEditorModelMock.mockImplementation(
		actual.createDesktopPetActionEditorModel,
	);

	return {
		...actual,
		createDesktopPetActionEditorModel: createDesktopPetActionEditorModelMock,
	};
});

function createStorageStub(): Storage {
	const map = new Map<string, string>();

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

function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/idle.webp",
		working: "/working.webp",
		"rest-phone": "/rest-phone.webp",
		"rest-tiptoe": "/rest-tiptoe.webp",
		"rest-popsicle": "/rest-popsicle.webp",
		"rest-looking": "/rest-looking.webp",
		"feedback-head-pat": "/feedback-head-pat.webp",
		"feedback-shy": "/feedback-shy.webp",
		"feedback-phone-call": "/feedback-phone-call.webp",
	});
}

function openGalleryPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();
}

function openSuitePanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="suite"]')?.click();
}

function openAiPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="ai"]')?.click();
}

function getAiModelOptionValues(root: HTMLElement): string[] {
	const modelOptions = root.querySelector<HTMLDataListElement>(
		"datalist[id^='console-ai-model-options-']",
	);

	if (!modelOptions) {
		throw new Error("Expected AI model datalist to mount");
	}

	return Array.from(modelOptions.querySelectorAll<HTMLOptionElement>("option"))
		.map((option) => option.value);
}

function seedTwoSuitePreferences(
	storage: Storage,
	activeSuiteId = "default-suite",
): void {
	savePetPreferences(storage, {
		petScale: 1,
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		actionEditorActionGroupSettings: {},
		dividerPercent: 50,
		suiteLibrary: {
			activeSuiteId,
			suites: [
				{
					id: "default-suite",
					name: "默认桌宠",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
				{
					id: "suite-bunny",
					name: "棉花兔",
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
}

function openActionEditorAssetsPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
}

function getActionEditorActionCard(root: HTMLElement, slot: string): HTMLElement {
	const card = root.querySelector<HTMLElement>(
		`[data-action-editor-action-card="${slot}"]`,
	);

	if (!card) {
		throw new Error(`Expected ${slot} actionEditor card to mount`);
	}

	return card;
}

function getVisibleActionEditorActionCards(root: HTMLElement): HTMLElement[] {
	return Array.from(
		root.querySelectorAll<HTMLElement>("[data-action-editor-action-card]"),
	).filter((card) => !card.hidden);
}

function openRestPhoneActionEditorCard(root: HTMLElement): HTMLElement {
	openActionEditorAssetsPanel(root);

	return getActionEditorActionCard(root, "rest-phone");
}

function openActionEditorCreateGroupForm(root: HTMLElement): HTMLFormElement {
	openActionEditorAssetsPanel(root);

	const openButton = root.querySelector<HTMLButtonElement>(
		"[data-action-editor-create-group-open]",
	);

	if (!openButton) {
		throw new Error("Expected custom action-group open button to mount");
	}

	openButton.click();

	const form = root.querySelector<HTMLFormElement>(
		"[data-action-editor-create-group-form]",
	);

	if (!form) {
		throw new Error("Expected custom action-group form to mount");
	}

	return form;
}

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

function openRestPhoneActionEditorPicker(
	root: HTMLElement,
	triggerType: "choose-library" | "preview" = "choose-library",
): HTMLButtonElement {
	openActionEditorAssetsPanel(root);

	const selector =
		triggerType === "preview"
			? '[data-action-editor-preview-trigger="rest-phone"]'
			: '[data-action-editor-choose-library="rest-phone"]';
	const trigger = root.querySelector<HTMLButtonElement>(selector);

	if (!trigger) {
		throw new Error(
			`Expected rest-phone actionEditor ${triggerType} trigger to mount`,
		);
	}

	trigger.click();
	return trigger;
}

function expectActionEditorRuntimePreview(
	card: HTMLElement,
	expected: {
		actionEditorPreviewStage: "runtime-action" | "runtime-idle";
		runtimePreview: "action" | "idle";
		appliedActionId: string | null;
		playbackMode: "once" | "loop" | null;
		effectPresets: string;
	},
): HTMLElement {
	const sharedPreviewStage = card.querySelector<HTMLElement>(
		"[data-action-editor-preview-stage]",
	);
	const runtimePreview = card.querySelector<HTMLElement>(
		`[data-action-editor-runtime-preview="${expected.runtimePreview}"]`,
	);

	if (!sharedPreviewStage || !runtimePreview) {
		throw new Error("Expected actionEditor runtime preview stage to mount");
	}

	expect(card.querySelector("[data-action-review-preview-stage]")).toBeNull();
	expect(
		sharedPreviewStage.classList.contains(
			"pet-action-editor-action-card__preview-stage",
		),
	).toBe(true);
	expect(sharedPreviewStage.dataset.actionEditorPreviewStage).toBe(
		expected.actionEditorPreviewStage,
	);
	expect(sharedPreviewStage.contains(runtimePreview)).toBe(true);
	expect(runtimePreview.classList.contains("pet-stage")).toBe(true);
	expect(runtimePreview.dataset.actionEditorRuntimePreview).toBe(
		expected.runtimePreview,
	);

	if (expected.appliedActionId === null) {
		expect(
			runtimePreview.getAttribute("data-pet-applied-action-id"),
		).toBeNull();
	} else {
		expect(runtimePreview.dataset.petAppliedActionId).toBe(
			expected.appliedActionId,
		);
	}

	if (expected.playbackMode === null) {
		expect(runtimePreview.getAttribute("data-pet-playback-mode")).toBeNull();
	} else {
		expect(runtimePreview.dataset.petPlaybackMode).toBe(expected.playbackMode);
	}

	if (expected.effectPresets.length === 0) {
		expect(runtimePreview.getAttribute("data-pet-effect-presets")).toBeNull();
	} else {
		expect(runtimePreview.dataset.petEffectPresets).toBe(
			expected.effectPresets,
		);
	}

	expect(
		runtimePreview.querySelector(
			'[data-pet-motion-sublayer="overshoot-bounce"]',
		),
	).not.toBeNull();
	expect(
		runtimePreview.querySelector('[data-pet-motion-layer="tilt"]'),
	).not.toBeNull();
	expect(
		runtimePreview.querySelector('[data-pet-motion-layer="scale"]'),
	).not.toBeNull();

	return runtimePreview;
}

describe("pet-console-app", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		openPetGalleryPreviewWindowMock.mockReset();
		createDesktopPetActionEditorModelMock.mockReset();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		toastControllerDismissMock.mockClear();
		toastControllerClearMock.mockClear();
		toastControllerDestroyMock.mockClear();
		if (createDesktopPetActionEditorModelActualRef.current) {
			createDesktopPetActionEditorModelMock.mockImplementation(
				createDesktopPetActionEditorModelActualRef.current,
			);
		}
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("shows the suite delete menu only for deletable suites", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		seedTwoSuitePreferences(storage);

		mountPetConsoleApp(root, {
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

		expect(defaultCard.querySelector("[data-suite-menu-trigger]")).toBeNull();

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

	it("confirms suite deletion and falls back when deleting the active suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		seedTwoSuitePreferences(storage, "suite-bunny");

		mountPetConsoleApp(root, {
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
			.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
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
		await Promise.resolve();

		const persistedPreferences = loadPetPreferences(storage);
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

	it("cancels suite deletion without changing preferences", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		seedTwoSuitePreferences(storage);
		const beforePreferences = loadPetPreferences(storage);

		mountPetConsoleApp(root, {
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
			.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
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

		expect(loadPetPreferences(storage)).toEqual(beforePreferences);
		expect(
			root.querySelector('[data-suite-card="suite-bunny"]'),
		).not.toBeNull();
		expect(root.querySelector("[data-suite-delete-dialog]")).toBeNull();
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "套组已删除" }),
		);
	});

	it("removes suite panel root listeners when the console unmounts", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		seedTwoSuitePreferences(storage);

		const dispose = mountPetConsoleApp(root, {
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
			.querySelector<HTMLButtonElement>('[data-suite-action="delete"]')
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

	it("exports the active pet suite from the suite panel and reports success", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const exportActiveSuite = vi.fn(async () => ({
			status: "saved" as const,
			path: "/Users/qzq/Downloads/棉花兔.zpet",
		}));

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				idle: "data:image/webp;base64,AQID",
				working: "data:image/webp;base64,BAUG",
			},
			appearanceRefs: {
				idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
				working: { type: "user", assetId: "user:imported/pkg-1/working" },
			},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
			suiteLibrary: {
				activeSuiteId: "suite-bunny",
				suites: [
					{
						id: "suite-bunny",
						name: "棉花兔",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						aiPersona: {
							schemaVersion: 1,
							identity: { name: "棉花兔" },
							soul: { coreTraits: ["温柔 70", "毒舌 10", "幽默 40", "话痨 55"] },
							speechStyle: { tone: "温柔 70 · 话痨 55" },
							memorySummary: "喜欢胡萝卜。",
						},
					},
				],
			},
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageExporter: { exportActiveSuite },
		});
		openSuitePanel(root);

		const exportButton = root.querySelector<HTMLButtonElement>(
			"[data-suite-export]",
		);

		if (!exportButton) {
			throw new Error("Expected suite export button to mount");
		}

		exportButton.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(exportActiveSuite).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({ activeSuiteId: "suite-bunny" }),
			}),
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已导出",
			message: "/Users/qzq/Downloads/棉花兔.zpet",
			tone: "success",
		});
	});

	it("reports export failure without changing the active pet suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const exportActiveSuite = vi.fn(async () => ({
			status: "failed" as const,
		}));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageExporter: { exportActiveSuite },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-export]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(loadPetPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "导出失败",
			message: "当前套组素材暂时无法打包，请稍后重试。",
		});
	});

	it("reports when suite package export is cancelled before writing", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const exportActiveSuite = vi.fn(async () => ({
			status: "cancelled" as const,
		}));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageExporter: { exportActiveSuite },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-export]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "已取消导出",
			message: "没有写入 .zpet 文件。",
		});
	});

	it("imports a pet suite from the suite panel without switching the active suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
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

		mountPetConsoleApp(root, {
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
		await Promise.resolve();
		await Promise.resolve();

		const persistedPreferences = loadPetPreferences(storage);
		expect(importSuitePackage).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({
					activeSuiteId: "default-suite",
				}),
			}),
		);
		expect(persistedPreferences.suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(
			root.querySelector('[data-suite-card="suite-imported"]'),
		).not.toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已导入",
			message: "已导入套组，当前桌宠未切换。",
			tone: "success",
		});
	});

	it("does not show an error when suite package import is cancelled", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const importSuitePackage = vi.fn(async () => ({
			status: "cancelled" as const,
		}));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "导入失败" }),
		);
	});

	it("reports suite package import failure without switching the active suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const importSuitePackage = vi.fn(async () => ({
			status: "failed" as const,
		}));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(loadPetPreferences(storage).suiteLibrary.activeSuiteId).toBe(
			"default-suite",
		);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "导入失败",
			message: "导入套组失败，请确认文件完整后重试。",
		});
	});

	it("prevents duplicate suite imports while one import is pending", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		let resolveImport: (value: { status: "cancelled" }) => void = () => {
			throw new Error("Import promise resolver was not initialized");
		};
		const importSuitePackage = vi.fn(
			() =>
				new Promise<{ status: "cancelled" }>((resolve) => {
					resolveImport = resolve;
				}),
		);

		mountPetConsoleApp(root, {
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

		resolveImport({ status: "cancelled" });
		await Promise.resolve();
		await Promise.resolve();

		expect(importButton.disabled).toBe(false);
	});

	it("defers suite package blob cleanup until after the download click", async () => {
		vi.useFakeTimers();

		try {
			const objectUrl = "blob:zpet-export";
			const createObjectUrl = vi.fn(() => objectUrl);
			const revokeObjectUrl = vi.fn();
			const clickAnchor = vi
				.spyOn(HTMLAnchorElement.prototype, "click")
				.mockImplementation(() => undefined);
			const OriginalURL = URL;
			class MockURL extends OriginalURL {
				static createObjectURL = createObjectUrl;
				static revokeObjectURL = revokeObjectUrl;
			}

			vi.stubGlobal("URL", MockURL);

			downloadSuitePackageArchive(new Uint8Array([1, 2, 3]), "pet.zpet");

			expect(createObjectUrl).toHaveBeenCalledTimes(1);
			expect(clickAnchor).toHaveBeenCalledTimes(1);
			expect(revokeObjectUrl).not.toHaveBeenCalled();

			vi.runOnlyPendingTimers();

			expect(revokeObjectUrl).toHaveBeenCalledWith(objectUrl);
		} finally {
			vi.useRealTimers();
		}
	});

	it("ignores the removed nav active style demo query and renders the normal console shell", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&demo=nav-active-styles",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root.querySelector('[data-console-demo="nav-active-styles"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-console-panel="overview"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-summary="hero"]')).not.toBeNull();
		expect(root.querySelectorAll("[data-console-nav]")).toHaveLength(8);
		expect(
			root
				.querySelector('[data-console-nav="overview"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.textContent).toContain("Control Panel");
	});

	it("mounts one persistent toast host outside the rerendered console markup", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const toastHost = root.querySelector<HTMLElement>(
			"[data-console-toast-host]",
		);

		expect(toastHost).not.toBeNull();
		expect(createPetConsoleToastControllerMock).toHaveBeenCalledTimes(1);

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();
		root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();

		expect(root.querySelector("[data-console-toast-host]")).toBe(toastHost);
		expect(createPetConsoleToastControllerMock).toHaveBeenCalledTimes(1);
	});

	it("renders actionEditor action previews through runtime motion layers and runtime data attributes", () => {
		const root = document.createElement("div");

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
		});
		openActionEditorAssetsPanel(root);
		const card = getActionEditorActionCard(root, "rest-tiptoe");
		const runtimePreview = card.querySelector(
			'[data-action-editor-runtime-preview="action"]',
		);

		expect(runtimePreview).not.toBeNull();
		expect(runtimePreview?.getAttribute("data-pet-effect-presets")).toMatch(
			/\S/u,
		);
		expect(runtimePreview?.getAttribute("data-pet-playback-mode")).toMatch(
			/^(once|loop)$/u,
		);
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="frame"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="tilt"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="scale"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector('[data-pet-motion-layer="mask"]'),
		).not.toBeNull();
		expect(
			runtimePreview?.querySelector("[data-action-review-preview-stage]"),
		).toBeNull();
	});

	it("renders a summary-first overview with lightweight navigation and keeps divider access in the advanced section", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1.5,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,idle",
			},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const navItems = Array.from(
			root.querySelectorAll<HTMLElement>("[data-console-nav]"),
		);

		expect(navItems).toHaveLength(8);
		expect(
			navItems.map((item) =>
				item.querySelector("[data-console-nav-label]")?.textContent?.trim(),
			),
		).toEqual([
			"概览",
			"桌宠套组",
			"桌宠属性",
			"AI 设置",
			"动作编辑",
			"图片库",
			"节奏控制",
			"高级设置",
		]);
		expect(root.querySelector(".pet-console-shell")).not.toBeNull();
		expect(root.querySelector("[data-console-shell-layout]")).toBeNull();
		expect(root.querySelector(".pet-console-shell--overview")).toBeNull();
		expect(
			root
				.querySelector('[data-console-nav="overview"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root.querySelector('[data-console-panel="overview"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="assets"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="parameters"]')).toBeNull();
		expect(root.querySelector('[data-console-panel="divider"]')).toBeNull();
		expect(root.querySelector('[data-console-summary="hero"]')).not.toBeNull();
		expect(root.querySelectorAll("[data-console-summary-row]")).toHaveLength(8);
		expect(root.querySelector("[data-console-overview-grid]")).toBeNull();
		expect(root.textContent).toContain("Control Panel");
	});

	it("renders AI settings as a saved configuration form and list", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		});
		const aiCredentialStore = createMemoryAiCredentialStore({
			"openai-compatible": "stored-compatible-key",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});

		root.querySelector<HTMLElement>('[data-console-nav="ai"]')?.click();

		expect(root.querySelector('[data-console-panel="ai"]')).not.toBeNull();
		expect(root.querySelector('[data-ai-credential-status]')?.textContent).toContain("已保存本机 key");

		const providerSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		const modelInput = root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]');
		const baseUrlInput = root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]');
		const apiKeyInput = root.querySelector<HTMLInputElement>('[data-ai-credential-input]');
		const saveConfigAction = root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]");

		if (!providerSelect || !modelInput || !baseUrlInput || !apiKeyInput || !saveConfigAction) {
			throw new Error("Expected AI settings controls to mount");
		}

		expect(providerSelect.value).toBe("openai-compatible");
		expect(modelInput.value).toBe("local-model");
		expect(baseUrlInput.value).toBe("http://localhost:11434/v1");
		expect(root.querySelector('[data-ai-credential-action="save"]')).toBeNull();
		expect(root.querySelector('[data-ai-credential-action="delete"]')).toBeNull();
		expect(saveConfigAction.textContent).toContain("保存配置");

		providerSelect.value = "anthropic";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));
		expect(root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]')).toBeNull();
		modelInput.value = "claude-sonnet-4-5";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "openai-compatible",
			modelId: "local-model",
			baseURL: "http://localhost:11434/v1",
		});

		apiKeyInput.value = "new-anthropic-key";
		saveConfigAction.click();

		await vi.waitFor(() => expect(aiCredentialStore.getCredential("anthropic")).toBe("new-anthropic-key"));
		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
		});
		expect(root.querySelector('[data-ai-credential-status]')?.textContent).toContain("已保存本机 key");
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(2);
		expect(root.querySelector("[data-ai-configuration-card]")?.textContent).toContain("openai-compatible");
		expect(root.textContent).toContain("claude-sonnet-4-5");
	});

	it("renders AI settings with WeCode/OpenCode defaults", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="ai"]')?.click();

		const providerSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		const modelInput = root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]');
		const baseUrlInput = root.querySelector<HTMLInputElement>('[data-ai-setting="baseURL"]');

		if (!providerSelect || !modelInput || !baseUrlInput) {
			throw new Error("Expected AI settings controls to mount");
		}

		expect(providerSelect.value).toBe("openai-compatible");
		expect(modelInput.value).toBe("openai/gpt-5.5");
		expect(baseUrlInput.value).toBe("https://api.wecodemaster.com/v1");
		expect(root.textContent).toContain("默认配置仍是 WeCode / OpenAI-compatible；现在也支持 OpenCode Go");
		expect(root.textContent).toContain("WECODE_API_KEY");
		expect(root.textContent).toContain(
			"API key 默认保存在本机 ~/.zpet/credentials.json，不会触发系统钥匙串授权；该文件仍包含敏感明文，请勿分享。",
		);
	});

	it("renders OpenCode Go model suggestions and hides the Base URL field", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});

		root.querySelector<HTMLElement>('[data-console-nav="ai"]')?.click();

		const providerSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		const modelInput = root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]');
		const modelOptions = root.querySelector<HTMLDataListElement>("datalist[id^='console-ai-model-options-']");

		if (!providerSelect || !modelInput || !modelOptions) {
			throw new Error("Expected OpenCode Go AI controls to mount");
		}

		expect(providerSelect.value).toBe("opencode-go");
		expect(modelInput.value).toBe("kimi-k2.6");
		expect(root.querySelector('[data-ai-base-url-field]')).toBeNull();
		expect(modelOptions.innerHTML).toContain('deepseek-v4-pro');
		expect(modelOptions.innerHTML).toContain('deepseek-v4-flash');
		expect(modelOptions.innerHTML).toContain('qwen3.6-plus');
		expect(modelOptions.innerHTML).toContain('minimax-m2.7');
		expect(root.textContent).toContain("推荐从 kimi-k2.6、deepseek-v4-pro、deepseek-v4-flash、qwen3.6-plus 或 minimax-m2.7 开始");
		expect(root.textContent).toContain("OPENCODE_API_KEY / OPENCODE_GO_API_KEY");
		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
	});

	it("saves OpenCode Go settings, clears the key input, and reports success", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);

		const providerSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		if (!providerSelect) {
			throw new Error("Expected AI provider select to mount");
		}

		providerSelect.value = "opencode-go";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const modelInput = root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]');
		const apiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		const saveConfigAction = root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]");
		if (!modelInput || !apiKeyInput || !saveConfigAction) {
			throw new Error("Expected OpenCode Go save controls to mount");
		}

		modelInput.value = "qwen3.6-plus";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiKeyInput.value = "opencode-go-test-key";
		saveConfigAction.click();

		await vi.waitFor(() => expect(aiCredentialStore.getCredential("opencode-go")).toBe("opencode-go-test-key"));
		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "opencode-go",
			modelId: "qwen3.6-plus",
		});
		expect(root.querySelector<HTMLInputElement>("[data-ai-credential-input]")?.value).toBe("");
		expect(root.querySelector('[data-ai-credential-status]')?.textContent).toContain("已保存本机 key");
		expect(root.querySelectorAll("[data-ai-configuration-card]")).toHaveLength(1);
		expect(root.textContent).toContain("qwen3.6-plus");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "AI 配置已保存",
			message: "已更新默认 provider、模型和本机 key 状态。",
			tone: "success",
		});
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain("opencode-go-test-key");
	});

	it("reports OpenCode Go credential persistence failures without leaking the key", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiCredentialStore = createMemoryAiCredentialStore();
		const setCredential = vi.fn(async () => {
			throw new Error("raw provider body with opencode-go-failing-key");
		});
		aiCredentialStore.setCredential = setCredential;

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);

		const providerSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		if (!providerSelect) {
			throw new Error("Expected AI provider select to mount");
		}

		providerSelect.value = "opencode-go";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const modelInput = root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]');
		const apiKeyInput = root.querySelector<HTMLInputElement>("[data-ai-credential-input]");
		const saveConfigAction = root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]");
		if (!modelInput || !apiKeyInput || !saveConfigAction) {
			throw new Error("Expected OpenCode Go save controls to mount");
		}

		modelInput.value = "kimi-k2.6";
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		apiKeyInput.value = "opencode-go-failing-key";
		saveConfigAction.click();

		await vi.waitFor(() => {
			expect(toastControllerShowMock).toHaveBeenCalledWith({
				title: "AI 配置保存失败",
				message: "本机 key 暂时无法写入，请检查凭据存储权限后重试。",
			});
		});
		expect(setCredential).toHaveBeenCalledWith("opencode-go", "opencode-go-failing-key");
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(expect.objectContaining({
			title: "AI 配置已保存",
		}));
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain("opencode-go-failing-key");
		expect(JSON.stringify(toastControllerShowMock.mock.calls)).not.toContain("raw provider body");
	});

	it("keeps OpenCode Go model suggestions static without rendering model-list refresh status", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);

		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
		expect(root.textContent).not.toContain("获取失败或列表为空，已使用内置推荐模型");
		expect(root.textContent).not.toContain("正在获取 OpenCode Go 模型列表");
		expect(getAiModelOptionValues(root)).toEqual([
			"kimi-k2.6",
			"deepseek-v4-pro",
			"deepseek-v4-flash",
			"qwen3.6-plus",
			"minimax-m2.7",
			"glm-5.1",
		]);
	});

	it("uses static OpenCode Go recommendations when toggling away and back", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openAiPanel(root);

		const providerSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		if (!providerSelect) {
			throw new Error("Expected AI provider select to mount");
		}

		providerSelect.value = "opencode-go";
		providerSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(getAiModelOptionValues(root)).toContain("deepseek-v4-flash");

		const anthropicProviderSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		if (!anthropicProviderSelect) {
			throw new Error("Expected rerendered AI provider select to mount");
		}

		anthropicProviderSelect.value = "anthropic";
		anthropicProviderSelect.dispatchEvent(new Event("change", { bubbles: true }));
		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();

		const openCodeGoProviderSelect = root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]');
		if (!openCodeGoProviderSelect) {
			throw new Error("Expected rerendered AI provider select to mount");
		}

		openCodeGoProviderSelect.value = "opencode-go";
		openCodeGoProviderSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(root.querySelector("[data-ai-model-list-refresh-status]")).toBeNull();
		expect(getAiModelOptionValues(root)).toEqual([
			"kimi-k2.6",
			"deepseek-v4-pro",
			"deepseek-v4-flash",
			"qwen3.6-plus",
			"minimax-m2.7",
			"glm-5.1",
		]);
	});

	it("does not persist provider settings or credentials when showing static OpenCode Go models", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});
		const aiCredentialStore = createMemoryAiCredentialStore({
			"opencode-go": "stored-opencode-key",
		});
		const initialSnapshot = aiSettingsStore.getSnapshot();
		const initialConfigurations = aiSettingsStore.getConfigurations();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiCredentialStore,
		});
		openAiPanel(root);

		expect(getAiModelOptionValues(root)).toContain("deepseek-v4-flash");
		expect(aiSettingsStore.getSnapshot()).toEqual(initialSnapshot);
		expect(aiSettingsStore.getConfigurations()).toEqual(initialConfigurations);
		expect(aiCredentialStore.getCredential("opencode-go")).toBe("stored-opencode-key");
		expect(storage.getItem(AI_SETTINGS_KEY)).toBeNull();
	});

	it("escapes custom OpenCode Go model ids when saved settings appear in overview", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const maliciousModelId = '</span><img data-ai-model-xss src="x" />';
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "opencode-go",
			modelId: "kimi-k2.6",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
		});
		openAiPanel(root);

		const modelInput = root.querySelector<HTMLInputElement>('[data-ai-setting="modelId"]');
		const saveConfigAction = root.querySelector<HTMLButtonElement>("[data-ai-configuration-save]");
		if (!modelInput || !saveConfigAction) {
			throw new Error("Expected AI model input and save action to mount");
		}

		modelInput.value = maliciousModelId;
		modelInput.dispatchEvent(new Event("input", { bubbles: true }));
		saveConfigAction.click();
		await vi.waitFor(() => {
			expect(aiSettingsStore.getSnapshot().modelId).toBe(maliciousModelId);
		});

		root.querySelector<HTMLElement>('[data-console-nav="overview"]')?.click();

		expect(root.querySelector("[data-ai-model-xss]")).toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')?.textContent).toContain(maliciousModelId);
	});

	it("activates, tests, and deletes saved AI configurations from the configuration list", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const calls: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			providerId: "openai-compatible",
			modelId: "openai/gpt-5.5",
			baseURL: "https://api.wecodemaster.com/v1",
		});
		const anthropicConfig = aiSettingsStore.saveConfiguration({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			aiSettingsStore,
			aiConnectionTester(input) {
				calls.push(input);
				return Promise.resolve({
					ok: true,
					providerId: input.providerId,
					modelId: input.modelId,
					baseURL: "https://api.wecodemaster.com/v1?api_key=secret",
					endpointKind: "responses",
					credentialSource: "z-pet-local-file",
					statusCode: 200,
				});
			},
		});

		root.querySelector<HTMLElement>('[data-console-nav="ai"]')?.click();

		const activateAction = root.querySelector<HTMLButtonElement>(`[data-ai-configuration-activate="${anthropicConfig.id}"]`);
		const testAction = root.querySelector<HTMLButtonElement>(`[data-ai-configuration-test="${anthropicConfig.id}"]`);
		const deleteAction = root.querySelector<HTMLButtonElement>(`[data-ai-configuration-delete="${anthropicConfig.id}"]`);
		if (!activateAction || !testAction || !deleteAction) {
			throw new Error("Expected AI configuration actions to mount");
		}

		activateAction.click();

		expect(aiSettingsStore.getSnapshot()).toEqual({
			providerId: "anthropic",
			modelId: "claude-sonnet-4-5",
		});
		expect(root.querySelector<HTMLSelectElement>('[data-ai-setting="providerId"]')?.value).toBe("anthropic");

		testAction.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-ai-connection-diagnostic]")?.textContent).toContain("连接正常");
		});

		expect(calls).toEqual([
			{
				providerId: "anthropic",
				modelId: "claude-sonnet-4-5",
			},
		]);
		expect(root.querySelector("[data-ai-connection-diagnostic]")?.textContent).toContain("responses");
		expect(root.querySelector("[data-ai-connection-diagnostic]")?.textContent).toContain("z-pet-local-file");
		expect(root.querySelector("[data-ai-connection-diagnostic]")?.textContent).toContain("https://api.wecodemaster.com");
		expect(root.textContent).not.toContain("secret");

		deleteAction.click();
		expect(root.textContent).not.toContain("claude-sonnet-4-5");
	});

	it("switches to the pet-traits page and saves trait inputs to suite persona", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();

		expect(
			root
				.querySelector('[data-console-nav="traits"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="traits"]')).not.toBeNull();

		const nameInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="name"]',
		);
		const gentleInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="gentle"]',
		);
		const sharpInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="sharp"]',
		);
		const humorInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="humor"]',
		);
		const talkativeInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="talkative"]',
		);
		const preferenceInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="memorySummary"]',
		);

		if (
			!nameInput ||
			!gentleInput ||
			!sharpInput ||
			!humorInput ||
			!talkativeInput ||
			!preferenceInput
		) {
			throw new Error("Expected pet traits controls to mount");
		}

		nameInput.value = "阿桃";
		gentleInput.value = "82";
		sharpInput.value = "18";
		humorInput.value = "73";
		talkativeInput.value = "91";
		preferenceInput.value = "喜欢深夜聊天和夸夸。";

		nameInput.dispatchEvent(new Event("input", { bubbles: true }));
		gentleInput.dispatchEvent(new Event("input", { bubbles: true }));
		sharpInput.dispatchEvent(new Event("input", { bubbles: true }));
		humorInput.dispatchEvent(new Event("input", { bubbles: true }));
		talkativeInput.dispatchEvent(new Event("input", { bubbles: true }));
		preferenceInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(
			root.querySelector('[data-traits-display="name"]')?.textContent,
		).toContain("阿桃");
		expect(
			root.querySelector('[data-traits-output="gentle"]')?.textContent?.trim(),
		).toBe("82");
		expect(
			root.querySelector('[data-traits-output="sharp"]')?.textContent?.trim(),
		).toBe("18");
		expect(
			root.querySelector('[data-traits-output="humor"]')?.textContent?.trim(),
		).toBe("73");
		expect(
			root
				.querySelector('[data-traits-output="talkative"]')
				?.textContent?.trim(),
		).toBe("91");
		expect(
			root.querySelector('[data-traits-display="preference"]')?.textContent,
		).toContain("喜欢深夜聊天和夸夸。");

		const savedPreferences = loadPetPreferences(storage);
		expect(savedPreferences.aiPersona).toMatchObject({
			identity: { name: "阿桃" },
			soul: { coreTraits: ["温柔 82", "毒舌 18", "幽默 73", "话痨 91"] },
			speechStyle: { tone: "话痨 91 · 温柔 82" },
			memorySummary: "喜欢深夜聊天和夸夸。",
		});
		expect(savedPreferences.suiteLibrary.suites[0]?.aiPersona).toEqual(
			savedPreferences.aiPersona,
		);

		const rerenderedRoot = document.createElement("div");
		mountPetConsoleApp(rerenderedRoot, {
			appearance: createTestAppearance(),
			storage,
		});
		rerenderedRoot
			.querySelector<HTMLElement>('[data-console-nav="traits"]')
			?.click();
		expect(
			rerenderedRoot.querySelector<HTMLInputElement>(
				'[data-traits-setting="name"]',
			)?.value,
		).toBe("阿桃");
	});

	it("renders and saves sectioned AI persona fields in the traits panel", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();

		const speciesInput = root.querySelector<HTMLInputElement>('[data-traits-setting="species"]');
		const roleInput = root.querySelector<HTMLInputElement>('[data-traits-setting="role"]');
		const shortDescriptionInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="shortDescription"]');
		const relationshipInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="relationshipToUser"]');
		const boundariesInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="boundaries"]');
		const speechToneInput = root.querySelector<HTMLInputElement>('[data-traits-setting="speechTone"]');
		const catchphrasesInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="catchphrases"]');
		const exampleLinesInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="exampleLines"]');
		const memorySummaryInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="memorySummary"]');
		const preferredEmotionsInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="preferredEmotions"]');
		const actionBiasesInput = root.querySelector<HTMLTextAreaElement>('[data-traits-setting="actionBiases"]');
		const responseLengthSelect = root.querySelector<HTMLSelectElement>('[data-traits-setting="responseLength"]');

		if (
			!speciesInput ||
			!roleInput ||
			!shortDescriptionInput ||
			!relationshipInput ||
			!boundariesInput ||
			!speechToneInput ||
			!catchphrasesInput ||
			!exampleLinesInput ||
			!memorySummaryInput ||
			!preferredEmotionsInput ||
			!actionBiasesInput ||
			!responseLengthSelect
		) {
			throw new Error("Expected sectioned persona fields to mount");
		}

		speciesInput.value = "狐狸";
		roleInput.value = "夜间巡逻员";
		shortDescriptionInput.value = "总是在夜里守着桌面的机灵小狐狸。";
		relationshipInput.value = "把用户当作一起巡逻的搭档。";
		boundariesInput.value = "不假装能读取本机文件\n不替用户做危险决定";
		speechToneInput.value = "轻快、警觉、偶尔吐槽";
		catchphrasesInput.value = "巡逻开始\n尾巴雷达启动";
		exampleLinesInput.value = "我刚刚绕桌面巡了一圈，一切安全。\n要不要休息一下？";
		memorySummaryInput.value = "用户喜欢被叫队长。";
		preferredEmotionsInput.value = "curious\nhappy";
		actionBiasesInput.value = "巡逻时更常看向屏幕\n开心时摇尾巴";
		responseLengthSelect.value = "short";

		for (const control of [
			speciesInput,
			roleInput,
			shortDescriptionInput,
			relationshipInput,
			boundariesInput,
			speechToneInput,
			catchphrasesInput,
			exampleLinesInput,
			memorySummaryInput,
			preferredEmotionsInput,
			actionBiasesInput,
			responseLengthSelect,
		]) {
			control.dispatchEvent(new Event("input", { bubbles: true }));
		}

		const savedPreferences = loadPetPreferences(storage);
		expect(savedPreferences.aiPersona).toMatchObject({
			identity: {
				species: "狐狸",
				role: "夜间巡逻员",
				shortDescription: "总是在夜里守着桌面的机灵小狐狸。",
			},
			soul: {
				relationshipToUser: "把用户当作一起巡逻的搭档。",
				boundaries: ["不假装能读取本机文件", "不替用户做危险决定"],
			},
			speechStyle: {
				tone: "轻快、警觉、偶尔吐槽",
				catchphrases: ["巡逻开始", "尾巴雷达启动"],
				exampleLines: ["我刚刚绕桌面巡了一圈，一切安全。", "要不要休息一下？"],
			},
			behaviorHints: {
				preferredEmotions: ["curious", "happy"],
				actionBiases: ["巡逻时更常看向屏幕", "开心时摇尾巴"],
				responseLength: "short",
			},
			memorySummary: "用户喜欢被叫队长。",
		});
		expect(savedPreferences.suiteLibrary.suites[0]?.aiPersona).toEqual(savedPreferences.aiPersona);
	});

	it("renders a pet suite module that lists the active suite and switches through preferences service", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,bunny-idle",
			},
			actionEditorActionGroupSettings: {},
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
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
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
						restConfig: {
							...DEFAULT_PET_REST_CONFIG,
							idleRestDelayMs: 30_000,
							restDurationMs: 8_000,
						},
						appearanceSources: {
							working: "data:image/png;base64,fox-working",
						},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		expect(root.querySelector('[data-console-panel="suite"]')).not.toBeNull();
		expect(root.querySelector("[data-suite-library]")).not.toBeNull();
		expect(root.querySelector("[data-suite-active-name]")?.textContent).toBe(
			"棉花兔",
		);
		expect(root.querySelectorAll("[data-suite-card]")).toHaveLength(2);
		expect(
			root
				.querySelector('[data-suite-card="suite-bunny"]')
				?.getAttribute("data-suite-active"),
		).toBe("true");
		expect(
			root.querySelector('[data-suite-card="suite-bunny"]')?.textContent,
		).toContain("当前使用");

		root
			.querySelector<HTMLButtonElement>('[data-suite-switch="suite-fox"]')
			?.click();

		const savedPreferences = loadPetPreferences(storage);
		expect(savedPreferences.suiteLibrary.activeSuiteId).toBe("suite-fox");
		expect(savedPreferences.restConfig.idleRestDelayMs).toBe(30_000);
		expect(savedPreferences.appearanceSources).toEqual({
			working: "data:image/png;base64,fox-working",
		});
		expect(root.querySelector("[data-suite-active-name]")?.textContent).toBe(
			"夜巡狐",
		);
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

		root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();
		expect(root.querySelector<HTMLInputElement>('[data-traits-setting="name"]')?.value).toBe("夜巡狐");
		expect(root.querySelector<HTMLInputElement>('[data-traits-setting="humor"]')?.value).toBe("82");
		expect(root.querySelector<HTMLTextAreaElement>('[data-traits-setting="memorySummary"]')?.value).toBe("喜欢夜间巡逻。");
	});

	it("does not render active appearance fallback as main gallery items for non-default suites", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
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
		openGalleryPanel(root);

		expect(root.querySelector('[data-gallery-item-id="idle"]')).toBeNull();
		expect(root.querySelector('[data-gallery-item-id="working"]')).toBeNull();
		expect(root.querySelector('[data-gallery-origin="system"]')).toBeNull();
		expect(root.querySelector("[data-gallery-meta]")?.textContent).toContain(
			"System 0 · User 0",
		);
	});

	it("shows only the active Ganyu suite library instead of mixing XiaoWu and Ganyu images", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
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
		expect(root.querySelector("[data-gallery-meta]")?.textContent).toContain(
			"System 0 · User 1",
		);
	});

	it("scopes uploaded gallery images by active suite id for future pet suites", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openSuitePanel(root);

		root
			.querySelector<HTMLButtonElement>('[data-suite-switch="suite-luna"]')
			?.click();
		openGalleryPanel(root);

		expect(
			root.querySelector('[data-gallery-item-id="gallery-luna-idle"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-gallery-item-id="gallery-default-idle"]'),
		).toBeNull();
		expect(root.querySelector("[data-gallery-meta]")?.textContent).toContain(
			"System 0 · User 1",
		);
	});

	it("renders the gallery from the active suite material library only", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		expect(
			root.querySelector(
				'[data-gallery-origin="user"][data-gallery-item-id="b-idle"]',
			),
		).not.toBeNull();
		expect(root.querySelector('[data-gallery-item-id="a-idle"]')).toBeNull();
		expect(root.querySelector('[data-gallery-origin="system"]')).toBeNull();
		expect(root.querySelector("[data-gallery-meta]")?.textContent).toContain(
			"System 0 · User 1",
		);
	});

	it("marks non-deletable current-suite gallery materials as locked", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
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
			"当前有动作组正在使用，解除引用后可删除",
		);
		expect(lockBadge?.getAttribute("aria-describedby")).toBe(lockHint?.id);
		expect(root.textContent).not.toContain("active");
	});

	it("disables deleting locked active-suite gallery materials with an explanatory title", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openGalleryPanel(root);

		const deleteAction = root.querySelector<HTMLButtonElement>(
			'[data-gallery-action="delete"][data-gallery-item-id="suite-1-gallery-idle"]',
		);

		expect(deleteAction).not.toBeNull();
		expect(deleteAction?.disabled).toBe(true);
		expect(deleteAction?.getAttribute("title")).toBe(
			"当前有动作组正在使用，解除引用后可删除",
		);
	});

	it("removes an unlocked active-suite gallery card through the delete action", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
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

		expect(
			root.querySelector('[data-gallery-item-id="suite-1-gallery-unused"]'),
		).toBeNull();
		expect(loadPetPreferences(storage).galleryItems).toEqual([]);
		expect(
			loadPetPreferences(storage).suiteLibrary.suites[0]?.galleryItems,
		).toEqual([]);
	});

	it("does not duplicate user gallery assets as system gallery cards when they share the same image", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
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
		expect(root.querySelector("[data-gallery-meta]")?.textContent).toContain(
			"System 0 · User 2",
		);
	});

	it("honors the requested pet-suite section from the url", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=suite",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="suite"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="suite"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("opens the intended panel when clicking an overview summary row", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(root.querySelector("[data-console-shell-layout]")).toBeNull();

		const assetsSummaryRow = root.querySelector<HTMLElement>(
			'[data-console-summary-row][data-console-target="assets"]',
		);

		if (!assetsSummaryRow) {
			throw new Error("Expected overview summary row for assets to mount");
		}

		assetsSummaryRow.click();

		expect(root.querySelector("[data-console-shell-layout]")).toBeNull();
		expect(root.querySelector(".pet-console-shell--overview")).toBeNull();
		expect(
			root
				.querySelector('[data-console-nav="assets"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="assets"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("honors the requested console section from the url", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=gallery",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="gallery"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="gallery"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("honors the requested pet-traits section from the url", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=traits",
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="traits"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="traits"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});

	it("shows rhythm controls first and keeps advanced actions inside collapsed details", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		const panel = root.querySelector<HTMLElement>(
			'[data-console-panel="parameters"]',
		);
		const primaryControls = root.querySelector<HTMLElement>(
			'[data-console-primary-controls="parameters"]',
		);
		const summary = root.querySelector<HTMLElement>(
			'[data-console-summary="parameters"]',
		);

		expect(panel).not.toBeNull();
		expect(primaryControls).not.toBeNull();
		expect(summary).not.toBeNull();

		if (!summary || !primaryControls) {
			throw new Error(
				"Expected parameter summary and primary controls to mount",
			);
		}

		expect(
			summary.compareDocumentPosition(primaryControls) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();

		const advanced = root.querySelector<HTMLDetailsElement>(
			'[data-console-advanced="parameters"]',
		);
		const resetAllAction = root.querySelector<HTMLElement>(
			'[data-action="reset-all"]',
		);

		expect(advanced).not.toBeNull();
		expect(advanced?.open).toBe(false);
		expect(advanced?.querySelector("summary")).not.toBeNull();
		expect(resetAllAction).not.toBeNull();
		expect(advanced?.contains(resetAllAction as Node)).toBe(true);
	});

	it("switches to parameter management and renders the persisted runtime metrics and sliders", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1.5,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,idle",
			},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		expect(
			root
				.querySelector('[data-console-nav="parameters"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root.querySelector('[data-console-panel="parameters"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(
			root.querySelector('[data-console-metric="scale"]')?.textContent,
		).toBe("1.50x");
		expect(
			root.querySelector('[data-console-metric="idle-rest-delay"]')
				?.textContent,
		).toBe("12s");

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);
		const restDurationInput = root.querySelector<HTMLInputElement>(
			'[data-setting="rest-duration"]',
		);

		if (!idleRestDelayInput || !restDurationInput) {
			throw new Error("Expected console sliders to mount");
		}

		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));
		restDurationInput.value = "2500";
		restDurationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(loadPetPreferences(storage).restConfig).toMatchObject({
			idleRestDelayMs: 5000,
			restDurationMs: 2500,
		});
	});

	it("shows success toasts when rhythm parameters are committed with changed values", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);
		const restDurationInput = root.querySelector<HTMLInputElement>(
			'[data-setting="rest-duration"]',
		);

		if (!idleRestDelayInput || !restDurationInput) {
			throw new Error("Expected console sliders to mount");
		}

		idleRestDelayInput.value = "15000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));
		idleRestDelayInput.dispatchEvent(new Event("change", { bubbles: true }));
		restDurationInput.value = "2500";
		restDurationInput.dispatchEvent(new Event("input", { bubbles: true }));
		restDurationInput.dispatchEvent(new Event("change", { bubbles: true }));

		expect(toastControllerShowMock).toHaveBeenNthCalledWith(1, {
			title: "休息前等待已保存",
			message: "15s",
			tone: "success",
		});
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(2, {
			title: "休息时长已保存",
			message: "2.5s",
			tone: "success",
		});
	});

	it("keeps the active parameter section after a slider-driven rerender", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);

		if (!idleRestDelayInput) {
			throw new Error("Expected idle rest delay slider to mount");
		}

		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(
			root
				.querySelector('[data-console-nav="parameters"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(
			root.querySelector('[data-console-panel="parameters"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(
			root.querySelector('[data-setting="idle-rest-delay"]'),
		).not.toBeNull();
	});

	it("preserves externally written shared preferences when the console updates only rest settings", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		savePetPreferences(storage, {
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
			dividerPercent: 35,
		});

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);
		const restDurationInput = root.querySelector<HTMLInputElement>(
			'[data-setting="rest-duration"]',
		);

		if (!idleRestDelayInput || !restDurationInput) {
			throw new Error("Expected console sliders to mount");
		}

		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));
		restDurationInput.value = "2500";
		restDurationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(loadPetPreferences(storage)).toMatchObject({
			petScale: 1,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 5000,
				restDurationMs: 2500,
			},
			appearanceSources: {},
			gallerySystemItemNames: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 35,
		});
	});

	it("does not replace the active parameter slider node while dragging", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);

		if (!idleRestDelayInput) {
			throw new Error("Expected idle rest delay slider to mount");
		}

		idleRestDelayInput.focus();
		idleRestDelayInput.value = "5000";
		idleRestDelayInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector('[data-setting="idle-rest-delay"]')).toBe(
			idleRestDelayInput,
		);
		expect(document.activeElement).toBe(idleRestDelayInput);
	});

	it("reset-all clears asset overrides and rest config while preserving scale, divider percent, gallery items, and actionEditor action-group settings", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1.5,
			restConfig: {
				...DEFAULT_PET_REST_CONFIG,
				idleRestDelayMs: 12_000,
				restDurationMs: 4_500,
			},
			appearanceSources: {
				idle: "data:image/png;base64,idle",
				working: "data:image/png;base64,working",
			},
			actionEditorActionGroupSettings: {
				working: {
					durationMs: 6_500,
					selectedAppliedActionId: null,
				},
			},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "安静待机",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 35,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();

		const advanced = root.querySelector<HTMLDetailsElement>(
			'[data-console-advanced="parameters"]',
		);
		const resetAllButton = root.querySelector<HTMLButtonElement>(
			'[data-action="reset-all"]',
		);

		if (!advanced || !resetAllButton) {
			throw new Error("Expected advanced reset controls to mount");
		}

		advanced.open = true;
		resetAllButton.click();

		expect(loadPetPreferences(storage)).toMatchObject({
			petScale: 1.5,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			gallerySystemItemNames: {},
			actionEditorActionGroupSettings: {
				working: {
					durationMs: 6_500,
					selectedAppliedActionId: null,
				},
			},
			createdActionGroups: [],
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "安静待机",
					src: "data:image/png;base64,gallery-idle",
				},
			],
			dividerPercent: 35,
		});
	});

	it("renders the gallery as a flat image-first grid with centered captions and read-only system menus", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryToolbar = root.querySelector<HTMLElement>(
			"[data-gallery-toolbar]",
		);
		const galleryToolbarSummary = root.querySelector<HTMLElement>(
			"[data-gallery-toolbar-summary]",
		);
		const galleryMeta = root.querySelector<HTMLElement>("[data-gallery-meta]");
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
		expect(galleryToolbar).not.toBeNull();
		expect(galleryToolbarSummary).toBeNull();
		expect(galleryMeta).not.toBeNull();
		expect(galleryGrid).not.toBeNull();
		expect(root.querySelector("[data-gallery-actions]")).toBeNull();
		expect(root.querySelector("[data-gallery-content]")).toBeNull();
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(18);
		expect(root.querySelectorAll("[data-gallery-caption]")).toHaveLength(18);
		expect(root.querySelectorAll('[data-gallery-origin="user"]')).toHaveLength(
			1,
		);
		expect(
			root.querySelectorAll('[data-gallery-origin="system"]'),
		).toHaveLength(17);
		const systemLockBadges = root.querySelectorAll(
			'[data-gallery-origin="system"] [data-gallery-lock-badge]',
		);
		expect(root.querySelectorAll("[data-gallery-system-badge]")).toHaveLength(
			0,
		);
		expect(systemLockBadges).toHaveLength(17);
		expect(systemLockBadges[0]?.textContent).toBe("locked");
		expect(systemLockBadges[0]?.hasAttribute("title")).toBe(false);
		expect(
			root.querySelector<HTMLElement>(
				'[data-gallery-origin="system"] [data-gallery-lock-hint]',
			)?.textContent,
		).toBe("系统内置图片，不能删除");
		expect(root.querySelectorAll("[data-gallery-menu-trigger]")).toHaveLength(
			18,
		);
		expect(root.querySelectorAll("[data-gallery-preview-open]")).toHaveLength(
			18,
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
		expect(galleryMeta?.textContent).toContain("System 17 · User 1");
		expect(galleryToolbar?.textContent).toContain(
			"系统图片和用户图片都支持独立命名；预览与详情统一进入独立详情窗口。",
		);
		expect(galleryToolbar?.textContent).toContain("上传图片");
		expect(root.textContent).not.toContain(
			"轻点图片可查看预览；更多操作暂为 UI 占位。",
		);
		expect(root.textContent).not.toContain("点击预览");
		expect(root.textContent).toContain("统一平铺浏览 · 预览与详情共用独立窗口");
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

		const preferencesBeforePreview = loadPetPreferences(storage);

		userPreview.click();

		expect(loadPetPreferences(storage)).toEqual(preferencesBeforePreview);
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

		expect(loadPetPreferences(storage).galleryItems).toEqual([]);
		expect(loadPetPreferences(storage).appearanceSources).toEqual({});
		expect(root.querySelector('[data-gallery-item-id="gallery-1"]')).toBeNull();
		expect(root.querySelector("[data-gallery-feedback]")).toBeNull();
		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "暂不支持删除" }),
		);
	});

	it("prefers user-defined, then original, then legacy names for gallery captions and preview labels", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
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

	it("renders bundled gallery-only system images without binding them to runtime slots", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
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
		).toHaveLength(18);
		expect(root.querySelectorAll("[data-gallery-card]")).toHaveLength(18);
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
		expect(root.querySelector("[data-gallery-meta]")?.textContent).toContain(
			"System 18 · User 0",
		);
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

	it("dismisses an open gallery menu on outside click and Escape", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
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

	it("toggles gallery menus without rebuilding the gallery DOM", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryHeader = root.querySelector<HTMLElement>(
			"[data-gallery-toolbar]",
		);
		const galleryGrid = root.querySelector<HTMLElement>("[data-gallery-grid]");

		expect(galleryPanel).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(galleryPanel?.textContent).toContain("Gallery");
		expect(galleryPanel?.textContent).toContain("图片库");
		expect(root.querySelector('[data-console-summary="gallery"]')).toBeNull();
		expect(galleryHeader).not.toBeNull();
		expect(galleryGrid).not.toBeNull();
		expect(root.querySelector("[data-gallery-actions]")).toBeNull();
		expect(root.querySelector("[data-gallery-content]")).toBeNull();
		expect(
			root.querySelectorAll('[data-gallery-origin="system"]'),
		).toHaveLength(17);
		expect(root.querySelectorAll("[data-gallery-system-badge]")).toHaveLength(
			0,
		);
		expect(
			root.querySelectorAll(
				'[data-gallery-origin="system"] [data-gallery-lock-badge]',
			),
		).toHaveLength(17);
		expect(root.querySelectorAll("[data-gallery-menu-trigger]")).toHaveLength(
			17,
		);
		expect(root.querySelector("[data-gallery-caption]")).not.toBeNull();

		if (!galleryHeader || !galleryGrid) {
			throw new Error("Expected gallery toolbar and grid to mount");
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
		await Promise.resolve();
		await Promise.resolve();

		const uploadedPreferences = loadPetPreferences(storage);

		expect(uploadedPreferences.appearanceSources).toEqual({});
		expect(uploadedPreferences.galleryItems).toHaveLength(1);
		expect(uploadedPreferences.galleryItems[0]).toMatchObject({
			name: "quiet-room",
			originalImageName: "quiet-room.png",
			userImageName: "",
			src: "data:image/png;base64,gallery-upload",
		});
		expect(
			root.querySelector<HTMLElement>(
				`[data-gallery-item-id="${uploadedPreferences.galleryItems[0]?.id}"] [data-gallery-caption]`,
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
		).toHaveLength(17);
		expect(root.querySelector("[data-gallery-meta]")?.textContent).toContain(
			"System 17 · User 1",
		);
		expect(root.querySelector("[data-gallery-delete]")).toBeNull();

		const uploadedItemId = uploadedPreferences.galleryItems[0]?.id;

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
		expect(loadPetPreferences(storage).galleryItems).toHaveLength(1);
		expect(loadPetPreferences(storage).appearanceSources).toEqual({});
		expect(root.querySelector("[data-gallery-feedback]")).toBeNull();
		expect(
			root
				.querySelector('[data-console-nav="gallery"]')
				?.getAttribute("aria-current"),
		).toBe("page");
	});

	it("opens a system gallery image preview in a standalone window", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const preferencesBeforePreview = loadPetPreferences(storage);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openGalleryPanel(root);

		openSystemGalleryPreview(root);

		expect(openPetGalleryPreviewWindowMock).toHaveBeenCalledWith({
			itemId: "idle",
			src: "/idle.webp",
			title: "待机默认",
			fallbackTitle: "待机默认",
			originalImageName: "idle.webp",
			editable: true,
		});
		expect(loadPetPreferences(storage)).toEqual(preferencesBeforePreview);
		expect(root.querySelector("[data-gallery-preview-overlay]")).toBeNull();
	});

	it("switches to the divider page and renders the persisted divider preview around the idle asset", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 35,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

		expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
		expect(
			root.querySelector('[data-console-panel-tone="advanced"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-summary="divider"]')).toBeNull();
		expect(root.querySelector("[data-divider-direct-control]")).toBeNull();
		expect(root.textContent).not.toContain(
			"直接抓住预览中的细线向上或向下拖动",
		);
		const dividerHelp = root.querySelector<HTMLElement>("[data-divider-help]");
		const dividerHelpTooltip = root.querySelector<HTMLElement>(
			"[data-divider-help-tooltip]",
		);

		expect(dividerHelp?.textContent?.trim()).toBe("");
		expect(
			dividerHelp?.querySelector("[data-divider-help-icon]"),
		).not.toBeNull();
		expect(dividerHelp?.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
			"true",
		);
		expect(dividerHelp?.getAttribute("aria-label")).toBe("查看分割线拖动说明");
		expect(dividerHelp?.getAttribute("aria-describedby")).toBe(
			"console-divider-help-tooltip",
		);
		expect(dividerHelpTooltip?.getAttribute("role")).toBe("tooltip");
		expect(dividerHelpTooltip?.textContent).toContain(
			"把鼠标放到预览中的横线上拖动；键盘用户可聚焦横线后用 ↑ / ↓ 或 PageUp / PageDown 调整。",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		expect(dividerHandle?.getAttribute("role")).toBe("slider");
		expect(dividerHandle?.getAttribute("aria-orientation")).toBe("vertical");
		expect(dividerHandle?.getAttribute("aria-valuenow")).toBe("35");
		expect(dividerHandle?.getAttribute("aria-valuetext")).toBe(
			"Head area 35%, Shy area 65%",
		);
		expect(
			root.querySelector<HTMLInputElement>('[data-setting="divider-percent"]'),
		).toBeNull();
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("35");
		expect(
			root
				.querySelector<HTMLImageElement>("[data-divider-preview-image]")
				?.getAttribute("src"),
		).toBe("/idle.webp");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("Head pat");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("35%");
		expect(
			root.querySelector("[data-setting-output='divider-head']"),
		).toBeNull();
		expect(
			root.querySelector("[data-setting-output='divider-body']"),
		).toBeNull();
		expect(root.querySelector("[data-divider-readout]")).toBeNull();
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")
				?.textContent,
		).toContain("65%");
	});

	it("persists keyboard divider changes, updates the preview, and keeps the divider page active", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		dividerHandle.dispatchEvent(
			new KeyboardEvent("keydown", {
				bubbles: true,
				key: "PageUp",
			}),
		);
		for (let stepIndex = 0; stepIndex < 5; stepIndex += 1) {
			dividerHandle.dispatchEvent(
				new KeyboardEvent("keydown", {
					bubbles: true,
					key: "ArrowUp",
				}),
			);
		}

		expect(loadPetPreferences(storage).dividerPercent).toBe(35);
		expect(
			root
				.querySelector('[data-console-nav="divider"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="divider"]')).not.toBeNull();
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuenow")).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuetext")).toBe(
			"Head area 35%, Shy area 65%",
		);
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("35%");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")
				?.textContent,
		).toContain("65%");
	});

	it("lets users drag the preview divider line to persist the divider ratio directly", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected draggable divider preview controls to mount");
		}

		previewFrame.getBoundingClientRect = () =>
			({
				x: 0,
				y: 100,
				left: 0,
				top: 100,
				right: 320,
				bottom: 300,
				width: 320,
				height: 200,
				toJSON: () => ({}),
			}) satisfies DOMRect;

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 200,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientY: 170,
			}),
		);
		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

		expect(loadPetPreferences(storage).dividerPercent).toBe(35);
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuenow")).toBe("35");
		expect(dividerHandle.getAttribute("aria-valuetext")).toBe(
			"Head area 35%, Shy area 65%",
		);
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")
				?.textContent,
		).toContain("35%");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")
				?.textContent,
		).toContain("65%");
	});

	it("shows a success toast when the divider ratio is committed with a new value", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected divider drag controls to mount");
		}

		previewFrame.getBoundingClientRect = () =>
			({
				x: 0,
				y: 100,
				left: 0,
				top: 100,
				right: 320,
				bottom: 300,
				width: 320,
				height: 200,
				toJSON: () => ({}),
			}) satisfies DOMRect;

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 200,
			}),
		);
		expect(dividerHandle.getAttribute("aria-grabbed")).toBe("true");
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientY: 170,
			}),
		);
		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
		expect(dividerHandle.getAttribute("aria-grabbed")).toBe("false");

		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "分区比例已保存",
			message: "Head area 35%",
			tone: "success",
		});
	});

	it("does not replace the active divider handle node while dragging", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="divider"]')?.click();

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		previewFrame.getBoundingClientRect = () =>
			({
				x: 0,
				y: 100,
				left: 0,
				top: 100,
				right: 320,
				bottom: 300,
				width: 320,
				height: 200,
				toJSON: () => ({}),
			}) satisfies DOMRect;

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", {
				bubbles: true,
				button: 0,
				clientY: 200,
			}),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", {
				bubbles: true,
				clientY: 170,
			}),
		);

		expect(root.querySelector("[data-divider-handle]")).toBe(dividerHandle);
		expect(root.contains(dividerHandle)).toBe(true);

		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
	});

	it("renders 动作编辑 as a flat action-group card list with tags in the right-side meta stack", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		expect(root.textContent).toContain("动作编辑");
		expect(root.querySelector("[data-action-editor-state-group-entry]")).toBeNull();
		expect(
			root.querySelector('[data-action-editor-state-group-detail="free-activity"]'),
		).toBeNull();
		expect(root.querySelectorAll("[data-action-editor-action-card]")).toHaveLength(
			17,
		);
		expect(getVisibleActionEditorActionCards(root)).toHaveLength(5);
		const restPhoneCard = getActionEditorActionCard(root, "rest-phone");
		const expressionCard = getActionEditorActionCard(root, "expression");
		const expressionSingingCard = getActionEditorActionCard(root, "expression-singing");
		const restPhoneTag = restPhoneCard.querySelector<HTMLElement>(
			'[data-action-editor-state-tag="free-activity"]',
		);
		const restPhoneMetaStack = restPhoneCard.querySelector<HTMLElement>(
			".pet-action-editor-action-card__meta-stack",
		);

		expect(restPhoneTag).not.toBeNull();
		expect(restPhoneTag?.textContent).toBe("自由活动");
		expect(restPhoneMetaStack?.contains(restPhoneTag as Node)).toBe(true);
		expect(
			restPhoneCard
				.querySelector(".pet-action-editor-action-card__copy")
				?.contains(restPhoneTag as Node),
		).toBe(false);
		expect(
			restPhoneCard.querySelector(".pet-action-editor-action-card__state-meta"),
		).toBeNull();
		expect(
			restPhoneCard.querySelector('[data-settings-status="rest-phone"]')
				?.textContent,
		).toBe("Default");
		expect(
			restPhoneMetaStack?.querySelector('[data-settings-status="rest-phone"]'),
		).not.toBeNull();
		expect(
			root.querySelector(
				'[data-action-editor-action-card="rest-phone"] [data-action-editor-duration="rest-phone"]',
			),
		).not.toBeNull();
		expect(
			expressionCard.querySelector<HTMLElement>(
				'[data-action-editor-state-tag="expression"]',
			)?.textContent,
		).toBe("表情");
		expect(expressionCard.textContent).toContain("星星眼表情组");
		expect(expressionSingingCard.textContent).toContain("唱歌表情组");
	});

	it("renders non-default suite blank expression action previews as an empty state", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		seedTwoSuitePreferences(storage, "suite-bunny");

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const expressionCard = getActionEditorActionCard(root, "expression");
		const expressionImage = expressionCard.querySelector(
			'img[data-settings-preview="expression"]',
		);
		const emptyPreview = expressionCard.querySelector<HTMLElement>(
			'[data-action-editor-empty-preview="expression"]',
		);

		expect(expressionImage).toBeNull();
		expect(emptyPreview).not.toBeNull();
		expect(emptyPreview?.textContent).toContain("未配置素材");
	});

	it("paginates the actionEditor action-group list to five visible cards per page", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const nextPage = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-pagination="next"]',
		);
		const previousPage = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-pagination="previous"]',
		);
		const pageStatus = root.querySelector<HTMLElement>(
			"[data-action-editor-pagination-status]",
		);

		expect(root.querySelector("[data-action-editor-list-toolbar]")).not.toBeNull();
		expect(
			getVisibleActionEditorActionCards(root).map(
				(card) => card.dataset.actionEditorActionCard,
			),
		).toEqual([
			"idle",
			"rest-phone",
			"rest-tiptoe",
			"rest-popsicle",
			"rest-looking",
		]);
		expect(pageStatus?.textContent).toBe("第 1/4 页");
		expect(previousPage?.disabled).toBe(true);
		expect(nextPage?.disabled).toBe(false);

		nextPage?.click();

		expect(
			getVisibleActionEditorActionCards(root).map(
				(card) => card.dataset.actionEditorActionCard,
			),
		).toEqual([
			"feedback-head-pat",
			"feedback-shy",
			"feedback-phone-call",
			"expression",
			"expression-singing",
		]);
		expect(pageStatus?.textContent).toBe("第 2/4 页");
		expect(previousPage?.disabled).toBe(false);
		expect(nextPage?.disabled).toBe(false);

		nextPage?.click();

		expect(
			getVisibleActionEditorActionCards(root).map(
				(card) => card.dataset.actionEditorActionCard,
			),
		).toEqual([
			"expression-crying",
			"expression-angry",
			"expression-happy",
			"expression-sleepy",
			"expression-smug",
		]);
		expect(pageStatus?.textContent).toBe("第 3/4 页");
		expect(nextPage?.disabled).toBe(false);

		nextPage?.click();

		expect(
			getVisibleActionEditorActionCards(root).map(
				(card) => card.dataset.actionEditorActionCard,
			),
		).toEqual([
			"expression-confused",
			"working",
		]);
		expect(pageStatus?.textContent).toBe("第 4/4 页");
		expect(nextPage?.disabled).toBe(true);
	});

	it("filters actionEditor action groups by status group tags and resets pagination", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		root
			.querySelector<HTMLButtonElement>('[data-action-editor-pagination="next"]')
			?.click();

		const freeActivityFilter = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-state-filter="free-activity"]',
		);
		const expressionFilter = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-state-filter="expression"]',
		);
		const allFilter = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-state-filter="all"]',
		);
		const pageStatus = root.querySelector<HTMLElement>(
			"[data-action-editor-pagination-status]",
		);
		const resultSummary = root.querySelector<HTMLElement>(
			"[data-action-editor-list-summary]",
		);

		freeActivityFilter?.click();

		expect(freeActivityFilter?.getAttribute("aria-pressed")).toBe("true");
		expect(allFilter?.getAttribute("aria-pressed")).toBe("false");
		expect(
			getVisibleActionEditorActionCards(root).map(
				(card) => card.dataset.actionEditorActionCard,
			),
		).toEqual(["rest-phone", "rest-tiptoe", "rest-popsicle", "rest-looking"]);
		expect(pageStatus?.textContent).toBe("第 1/1 页");
		expect(resultSummary?.textContent).toBe("自由活动 · 4 项");
		expect(
			root.querySelector<HTMLButtonElement>(
				'[data-action-editor-pagination="previous"]',
			)?.disabled,
		).toBe(true);
		expect(
			root.querySelector<HTMLButtonElement>('[data-action-editor-pagination="next"]')
				?.disabled,
		).toBe(true);

		expressionFilter?.click();

		expect(expressionFilter?.getAttribute("aria-pressed")).toBe("true");
		expect(
			getVisibleActionEditorActionCards(root).map(
				(card) => card.dataset.actionEditorActionCard,
			),
		).toEqual([
			"expression",
			"expression-singing",
			"expression-crying",
			"expression-angry",
			"expression-happy",
		]);
		expect(resultSummary?.textContent).toBe("表情 · 8 项");

		allFilter?.click();

		expect(allFilter?.getAttribute("aria-pressed")).toBe("true");
		expect(getVisibleActionEditorActionCards(root)).toHaveLength(5);
		expect(resultSummary?.textContent).toBe("全部 · 17 项");
		expect(pageStatus?.textContent).toBe("第 1/4 页");
	});

	it("places actionEditor card reset beside the preview image action inside the hover overlay", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const card = getActionEditorActionCard(root, "idle");
		const previewActions = card.querySelector<HTMLElement>(
			"[data-action-editor-preview-actions]",
		);
		const chooseLibrary = card.querySelector<HTMLButtonElement>(
			'[data-action-editor-choose-library="idle"]',
		);
		const reset = card.querySelector<HTMLButtonElement>(
			'[data-action="reset-action-editor-asset"][data-slot="idle"]',
		);
		const toolbar = card.querySelector<HTMLElement>(
			".pet-action-editor-action-card__toolbar",
		);

		expect(previewActions).not.toBeNull();
		expect(chooseLibrary).not.toBeNull();
		expect(reset).not.toBeNull();
		expect(previewActions?.contains(chooseLibrary)).toBe(true);
		expect(previewActions?.contains(reset)).toBe(true);
		expect(toolbar?.contains(chooseLibrary)).not.toBe(true);
		expect(toolbar?.contains(reset)).not.toBe(true);
		expect(
			card
				.querySelector(".pet-action-editor-action-card__preview-shell")
				?.contains(previewActions),
		).toBe(true);
		expect(card.textContent).not.toContain("当前仅支持从图片库替换素材");
	});

	it("renders actionEditor cards and picker copy from layered action-group fields without flat aliases", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		createDesktopPetActionEditorModelMock.mockImplementation(() => ({
			actionGroups: [
				{
					id: "feedback-shy",
					slot: "feedback-shy",
					definition: {
						id: "feedback-shy",
						behaviorState: "user-feedback",
						visualSlot: "feedback-shy",
						name: "害羞反馈组",
						description: "用户触发害羞反馈时使用的动作。",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
					editable: {
						durationMs: 7000,
						selectedAppliedActionId: "panic-shake",
						isCustomized: true,
					},
					summary: {
						availableAppliedActions: [
							{ id: "smug-tilt", label: "得意歪头" },
							{ id: "panic-shake", label: "害羞抖动" },
						],
						defaultAppliedActionId: "smug-tilt",
						selectedAppliedActionId: "panic-shake",
						previewAppliedActionId: "panic-shake",
						selectedAppliedActionLabel: "害羞抖动",
						runtimeActionLabels: ["得意歪头", "害羞抖动"],
						runtimeActionSummary: "当前动作：害羞抖动",
						canSwitchAction: true,
						selectedTemplatePlaybackType: "once",
						selectedTemplatePlaybackLabel: "单次播放",
						selectedAppliedActionEffectPresets: "micro-tilt",
						previewTemplatePlaybackType: "once",
						previewAppliedActionEffectPresets: "micro-tilt",
						hasRuntimeAction: true,
						stateGroupId: "user-feedback",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
				},
			],
		}));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const actionCard = getActionEditorActionCard(root, "feedback-shy");
		const previewTrigger = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-preview-trigger="feedback-shy"]',
		);

		if (!previewTrigger) {
			throw new Error("Expected feedback-shy preview trigger to mount");
		}

		const stateTag = actionCard.querySelector<HTMLElement>(
			'[data-action-editor-state-tag="user-feedback"]',
		);
		const metaStack = actionCard.querySelector<HTMLElement>(
			".pet-action-editor-action-card__meta-stack",
		);

		expect(stateTag?.textContent).toBe("用户反馈");
		expect(metaStack?.contains(stateTag as Node)).toBe(true);
		expect(
			actionCard
				.querySelector(".pet-action-editor-action-card__copy")
				?.contains(stateTag as Node),
		).toBe(false);
		expect(actionCard.textContent).toContain("害羞反馈组");
		expect(
			actionCard.querySelector(".pet-action-editor-action-card__description")
				?.textContent,
		).toBe("用户触发害羞反馈时使用的动作。可打断当前状态，结束后回到原状态。");
		expect(
			actionCard.querySelector(".pet-action-editor-action-card__rule-summary"),
		).toBeNull();
		expect(actionCard.textContent).toContain("7s");
		expect(actionCard.textContent).toContain("当前动作：害羞抖动");
		expect(actionCard.textContent).toContain("播放类型");
		expect(actionCard.textContent).toContain("单次播放");
		expect(actionCard.textContent).toContain("Custom");
		expectActionEditorRuntimePreview(actionCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "panic-shake",
			playbackMode: "once",
			effectPresets: "micro-tilt",
		});

		previewTrigger.click();

		const pickerPage = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-page="feedback-shy"]',
		);

		expect(pickerPage).not.toBeNull();
		expect(pickerPage?.querySelector("h2")?.textContent).toBe("害羞反馈组");
		expect(pickerPage?.textContent).toContain("Action Editor / user-feedback");
		expect(pickerPage?.textContent).toContain(
			"为 feedback-shy 选择图片。当前动作：害羞抖动。",
		);
	});

	it("does not expose free-activity action-group creation from an action card", () => {
		const root = document.createElement("div");

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
		});

		openActionEditorAssetsPanel(root);
		const restPhoneCard = getActionEditorActionCard(root, "rest-phone");

		expect(
			root.querySelector('[data-action-editor-add-action-group="free-activity"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-action-editor-state-group-detail="free-activity"]'),
		).toBeNull();
		expect(
			restPhoneCard.querySelector('[data-action-editor-open-group="free-activity"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-action-editor-open-group="free-activity"]'),
		).toBeNull();
		expect(root.textContent).not.toContain("创建自由活动动作组");
		expect(root.textContent).not.toContain("查看自由活动详情");
	});

	it("opens the custom action-group form from the assets page top action", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const openButton = root.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-open]",
		);

		expect(openButton).not.toBeNull();
		expect(openButton?.textContent).toContain("增加动作组");

		openButton?.click();

		expect(
			root.querySelector("[data-action-editor-create-group-form]"),
		).not.toBeNull();
		expect(
			root.querySelector("[data-action-editor-create-group-state-group]"),
		).not.toBeNull();
		expect(root.querySelector("[data-action-editor-list-toolbar]")).toBeNull();
	});

	it("submits a custom free-activity action group after all built-in free-activity cards were removed", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			removedActionEditorActionGroupIds: [
				"rest-phone",
				"rest-tiptoe",
				"rest-popsicle",
				"rest-looking",
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!submitButton) {
			throw new Error("Expected custom action-group submit button to mount");
		}

		submitButton.click();

		expect(loadPetPreferences(storage).createdActionGroups).toHaveLength(1);
		expect(
			root.querySelector('[data-action-editor-action-card-source="user"]'),
		).not.toBeNull();
		expect(root.textContent).toContain("自由活动 · 1 项");
	});

	it("renders the custom action-group form as left preview, right parameters, and bottom submit", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const layout = form.querySelector<HTMLElement>(
			"[data-action-editor-create-group-layout]",
		);
		const previewColumn = form.querySelector<HTMLElement>(
			"[data-action-editor-create-group-preview-column]",
		);
		const parameterColumn = form.querySelector<HTMLElement>(
			"[data-action-editor-create-group-parameters]",
		);
		const previewTrigger = previewColumn?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-image-preview-trigger]",
		);
		const toolbar = form.querySelector<HTMLElement>(".pet-console-toolbar");
		const submitButton = toolbar?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!layout || !previewColumn || !parameterColumn || !previewTrigger || !toolbar || !submitButton) {
			throw new Error("Expected custom action-group split form layout to mount");
		}

		expect(form.classList.contains("pet-action-editor-create-group-page")).toBe(true);
		expect(layout.children[0]).toBe(previewColumn);
		expect(layout.children[1]).toBe(parameterColumn);
		expect(previewTrigger.classList.contains("pet-action-editor-action-card__preview-trigger")).toBe(true);
		expect(
			previewTrigger.querySelector(".pet-action-editor-action-card__preview-wrap"),
		).not.toBeNull();
		expect(
			previewTrigger.querySelector("[data-action-editor-preview-stage]"),
		).not.toBeNull();
		expect(
			previewTrigger.querySelector("[data-action-editor-runtime-preview]"),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-image-preview-trigger]"),
		).toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-name]"),
		).not.toBeNull();
		expect(
			parameterColumn
				.querySelector('[for="action-editor-create-group-name"]')
				?.classList.contains("pet-action-editor-create-group-page__name-field"),
		).toBe(true);
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-state-group]"),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-template]"),
		).not.toBeNull();
		expect(
			parameterColumn.querySelector("[data-action-editor-create-group-duration]"),
		).not.toBeNull();
		expect(form.lastElementChild).toBe(toolbar);
		expect(submitButton.textContent?.trim()).toBe("提交动作组");
	});

	it("updates the custom action-group preview when changing an action template", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const templateSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const initialPreviewImage = form.querySelector<HTMLImageElement>(
			"[data-action-editor-create-group-image-preview]",
		);

		if (!templateSelect || !initialPreviewImage) {
			throw new Error("Expected custom action-group template preview controls to mount");
		}

		expectActionEditorRuntimePreview(form, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "paw-tap",
			playbackMode: "once",
			effectPresets: "overshoot-bounce micro-tilt",
		});
		expect(initialPreviewImage.dataset.settingsPreview).toBe("rest-phone");
		const initialPreviewSrc = initialPreviewImage.src;

		templateSelect.value = "stretch-pop";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		const updatedForm = root.querySelector<HTMLFormElement>(
			"[data-action-editor-create-group-form]",
		);
		const updatedPreviewImage = updatedForm?.querySelector<HTMLImageElement>(
			"[data-action-editor-create-group-image-preview]",
		);
		const updatedTemplateSelect = updatedForm?.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);

		if (!updatedForm || !updatedPreviewImage || !updatedTemplateSelect) {
			throw new Error("Expected updated custom action-group form preview to mount");
		}

		expect(updatedTemplateSelect.value).toBe("stretch-pop");
		expectActionEditorRuntimePreview(updatedForm, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "stretch-pop",
			playbackMode: "once",
			effectPresets: "overshoot-bounce scale-pulse",
		});
		expect(updatedPreviewImage.dataset.settingsPreview).toBe("rest-phone");
		expect(updatedPreviewImage.src).toBe(initialPreviewSrc);
	});

	it("cancels the custom action-group form without saving", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const beforePreferences = loadPetPreferences(storage);
		const form = openActionEditorCreateGroupForm(root);
		const cancelButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-cancel]",
		);

		if (!cancelButton) {
			throw new Error("Expected custom action-group cancel button to mount");
		}

		cancelButton.click();

		expect(loadPetPreferences(storage)).toEqual(beforePreferences);
		expect(root.querySelector("[data-action-editor-create-group-form]")).toBeNull();
		expect(root.querySelector("[data-action-editor-list-toolbar]")).not.toBeNull();
	});

	it("locks created action groups to the free-activity state group", () => {
		const root = document.createElement("div");

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage: createStorageStub(),
		});
		const form = openActionEditorCreateGroupForm(root);
		const stateGroupSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-state-group]",
		);

		if (!stateGroupSelect) {
			throw new Error("Expected action-group state selector to mount");
		}

		expect(stateGroupSelect.disabled).toBe(true);
		expect(stateGroupSelect.value).toBe("free-activity");
		expect(
			form.querySelector('[for="action-editor-create-group-state-group"]')
				?.textContent,
		).toContain("归属状态组");
		expect(Array.from(stateGroupSelect.options).map((option) => option.value)).toEqual([
			"free-activity",
			"expression",
			"user-feedback",
		]);
		expect(Array.from(stateGroupSelect.options).map((option) => option.disabled)).toEqual([
			false,
			true,
			true,
		]);
		expect(form.querySelector("[data-action-editor-create-group-slot]")).toBeNull();
	});

	it("offers all runtime templates when creating a custom free-activity action group", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const templateSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!templateSelect || !submitButton) {
			throw new Error("Expected custom action-group form controls to mount");
		}

		expect(Array.from(templateSelect.options).map((option) => option.value)).toContain(
			"panic-shake",
		);
		expect(Array.from(templateSelect.options).map((option) => option.value)).toContain(
			"thinking-tilt",
		);

		templateSelect.value = "panic-shake";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		submitButton.click();

		expect(loadPetPreferences(storage).createdActionGroups[0]).toMatchObject({
			stateGroupId: "free-activity",
			visualSlot: "rest-phone",
			selectedAppliedActionId: "panic-shake",
		});
	});

	it("submits a custom free-activity action group through preferences and the action editor model", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-custom-rest",
					name: "自定义摸鱼图",
					originalImageName: "custom-rest.webp",
					userImageName: "",
					src: "data:image/png;base64,custom-rest",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const nameInput = form.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-name]",
		);
		const imagePreviewTrigger = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-image-preview-trigger]",
		);
		const stateGroupSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-state-group]",
		);
		const templateSelect = form.querySelector<HTMLSelectElement>(
			"[data-action-editor-create-group-template]",
		);
		const durationInput = form.querySelector<HTMLInputElement>(
			"[data-action-editor-create-group-duration]",
		);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (
			!nameInput ||
			!imagePreviewTrigger ||
			!stateGroupSelect ||
			!templateSelect ||
			!durationInput ||
			!submitButton
		) {
			throw new Error("Expected custom action-group form controls to mount");
		}

		nameInput.value = "摸鱼伸展";
		expect(stateGroupSelect.value).toBe("free-activity");
		templateSelect.value = "soft-breath";
		templateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		durationInput.value = "7500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		imagePreviewTrigger.click();

		expect(root.querySelector("[data-action-editor-create-group-form]")).toBeNull();
		expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();

		const customImageItem = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-picker-item="gallery-custom-rest"]',
		);

		if (!customImageItem) {
			throw new Error("Expected custom image picker item to mount");
		}

		customImageItem.click();

		const updatedForm = root.querySelector<HTMLFormElement>(
			"[data-action-editor-create-group-form]",
		);
		const updatedPreview = updatedForm?.querySelector<HTMLImageElement>(
			"[data-action-editor-create-group-image-preview]",
		);
		const updatedSubmitButton = updatedForm?.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!updatedForm || !updatedPreview || !updatedSubmitButton) {
			throw new Error("Expected custom action-group form to return after image pick");
		}

		expect(updatedPreview.src).toBe("data:image/png;base64,custom-rest");
		expect(updatedForm.querySelector("[data-action-editor-create-group-image]")).toBeNull();
		updatedSubmitButton.click();

		const savedGroup = loadPetPreferences(storage).createdActionGroups[0];

		expect(savedGroup).toMatchObject({
			name: "摸鱼伸展",
			stateGroupId: "free-activity",
			visualSlot: "rest-phone",
			imageSrc: "data:image/png;base64,custom-rest",
			durationMs: 7500,
			selectedAppliedActionId: "soft-breath",
		});
		expect(savedGroup?.id).toMatch(/^created-free-activity-/u);
		expect(loadPetPreferences(storage).appearanceSources["rest-phone"]).toBeUndefined();
		expect(root.querySelector("[data-action-editor-create-group-form]")).toBeNull();
		const createdCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="rest-phone"][data-action-editor-action-card-source="user"]',
		);

		expect(createdCard).not.toBeNull();
		expect(createdCard?.textContent).toContain("摸鱼伸展");
		expect(
			root.querySelector(
				'[data-action-editor-action-card-source="user"] img[src="data:image/png;base64,custom-rest"]',
			),
		).not.toBeNull();
	});

	it("renders created custom action-group cards with the shared editable controls", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		const form = openActionEditorCreateGroupForm(root);
		const submitButton = form.querySelector<HTMLButtonElement>(
			"[data-action-editor-create-group-submit]",
		);

		if (!submitButton) {
			throw new Error("Expected custom action-group submit button to mount");
		}

		submitButton.click();

		const createdCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-source="user"]',
		);

		if (!createdCard) {
			throw new Error("Expected created custom action-group card to mount");
		}

		const createdGroup = loadPetPreferences(storage).createdActionGroups[0];
		if (!createdGroup) {
			throw new Error("Expected created custom action group to persist");
		}

		expect(createdCard.dataset.actionEditorActionCardSource).toBe("user");
		expect(createdCard.dataset.actionEditorActionCardId).toBe(createdGroup.id);
		expect(
			createdCard.querySelector(
				`[data-settings-status="${createdGroup.id}"]`,
			)?.textContent?.trim(),
		).toBe("Custom");
		expect(createdCard.querySelector(".pet-action-editor-action-card__preview-shell")).not.toBeNull();
		expect(
			createdCard.querySelector(
				`[data-action-editor-duration="${createdGroup.id}"]`,
			),
		).not.toBeNull();
		expect(
			createdCard.querySelector(
				`[data-action-editor-action-template="${createdGroup.id}"]`,
			),
		).not.toBeNull();
		expect(
			createdCard.querySelector(
				`[data-action-editor-choose-library="${createdGroup.id}"]`,
			),
		).not.toBeNull();
		expect(createdCard.textContent).not.toContain("受控新增动作组");
		expect(createdCard.textContent).not.toContain("User");
	});

	it("persists user-created rest-phone edits by action group id without changing the system slot settings", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "data:image/png;base64,system-rest-phone",
			},
			actionEditorActionGroupSettings: {
				"rest-phone": {
					durationMs: 6500,
					selectedAppliedActionId: "paw-tap",
				},
			},
			createdActionGroups: [
				{
					id: "user-rest-phone-edit-test",
					name: "用户手机动作组",
					stateGroupId: "free-activity",
					visualSlot: "rest-phone",
					imageSrc: "data:image/png;base64,user-rest-phone-initial",
					durationMs: 7000,
					selectedAppliedActionId: "soft-breath",
				},
			],
			galleryItems: [
				{
					id: "gallery-user-rest-phone-next",
					name: "用户手机新图",
					originalImageName: "user-rest-phone-next.webp",
					userImageName: "",
					src: "data:image/png;base64,user-rest-phone-next",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const systemCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="rest-phone"][data-action-editor-action-card-source="system"]',
		);
		const userCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-id="user-rest-phone-edit-test"][data-action-editor-action-card-source="user"]',
		);
		const userDurationInput = userCard?.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="user-rest-phone-edit-test"]',
		);
		const userTemplateSelect = userCard?.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="user-rest-phone-edit-test"]',
		);
		const userChooseButton = userCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-choose-library="user-rest-phone-edit-test"]',
		);

		if (!systemCard || !userCard || !userDurationInput || !userTemplateSelect || !userChooseButton) {
			throw new Error("Expected system and user rest-phone controls to mount");
		}

		expect(systemCard.querySelector('[data-action-editor-duration="rest-phone"]')).not.toBeNull();
		expect(userCard.dataset.actionEditorActionCard).toBe("rest-phone");
		expect(userCard.dataset.actionEditorActionCardSource).toBe("user");

		userDurationInput.value = "8500";
		userDurationInput.dispatchEvent(new Event("input", { bubbles: true }));
		userTemplateSelect.value = "panic-shake";
		userTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));
		userChooseButton.click();

		const pickerItem = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-picker-item="gallery-user-rest-phone-next"]',
		);
		if (!pickerItem) {
			throw new Error("Expected user-created action group image picker item to mount");
		}

		pickerItem.click();

		const savedPreferences = loadPetPreferences(storage);
		expect(savedPreferences.createdActionGroups).toEqual([
			expect.objectContaining({
				id: "user-rest-phone-edit-test",
				visualSlot: "rest-phone",
				imageSrc: "data:image/png;base64,user-rest-phone-next",
				durationMs: 8500,
				selectedAppliedActionId: "panic-shake",
			}),
		]);
		expect(savedPreferences.actionEditorActionGroupSettings["rest-phone"]).toEqual({
			durationMs: 6500,
			selectedAppliedActionId: "paw-tap",
		});
		expect(savedPreferences.appearanceSources["rest-phone"]).toBe(
			"data:image/png;base64,system-rest-phone",
		);
		expect(
			root.querySelector(
				'[data-action-editor-action-card-id="user-rest-phone-edit-test"] img[src="data:image/png;base64,user-rest-phone-next"]',
			),
		).not.toBeNull();
	});

	it("shows action-group card menus while enabling delete for non-idle and user-created groups", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-delete-test",
					name: "可删除动作组",
					stateGroupId: "free-activity",
					visualSlot: "rest-phone",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const systemCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="rest-phone"][data-action-editor-action-card-source="system"]',
		);
		const feedbackCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="feedback-shy"][data-action-editor-action-card-source="system"]',
		);
		const userCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card-source="user"]',
		);

		const systemMenuTrigger = systemCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-action-group-menu-trigger="rest-phone"]',
		);
		const systemDeleteAction = systemCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="rest-phone"]',
		);
		const userDeleteAction = userCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="user-rest-delete-test"]',
		);
		const feedbackDeleteAction = feedbackCard?.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="feedback-shy"]',
		);

		expect(systemMenuTrigger).not.toBeNull();
		expect(systemDeleteAction).not.toBeNull();
		expect(systemDeleteAction?.disabled).toBe(false);
		expect(systemDeleteAction?.getAttribute("aria-disabled")).toBeNull();
		expect(systemDeleteAction?.getAttribute("title")).toBeNull();
		expect(feedbackDeleteAction).not.toBeNull();
		expect(feedbackDeleteAction?.disabled).toBe(false);
		expect(feedbackDeleteAction?.getAttribute("aria-disabled")).toBeNull();
		expect(feedbackDeleteAction?.getAttribute("title")).toBeNull();
		expect(
			userDeleteAction,
		).not.toBeNull();
		expect(userDeleteAction?.disabled).toBe(false);
		expect(
			userCard?.querySelector(
				'[data-action-editor-action-group-menu-trigger="user-rest-delete-test"]',
			),
		).not.toBeNull();
	});

	it("toggles and dismisses the user-created action-group card menu", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-menu-test",
					name: "菜单动作组",
					stateGroupId: "free-activity",
					visualSlot: "rest-phone",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const menuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-action-group-menu-trigger="user-rest-menu-test"]',
		);
		const menu = root.querySelector<HTMLElement>(
			'[data-action-editor-action-group-menu="user-rest-menu-test"]',
		);

		if (!menuTrigger || !menu) {
			throw new Error("Expected action group menu controls to mount");
		}

		expect(menu.hidden).toBe(true);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("false");

		menuTrigger.click();

		expect(menu.hidden).toBe(false);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("true");
		expect(menu.textContent).toContain("删除动作组");

		root.querySelector<HTMLElement>(".pet-console-sidebar__intro")?.click();

		expect(menu.hidden).toBe(true);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("false");

		menuTrigger.click();
		expect(menu.hidden).toBe(false);

		menuTrigger.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);

		expect(menu.hidden).toBe(true);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("false");
	});

	it("toggles the default system action-group card menu", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const menuTrigger = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-action-group-menu-trigger="idle"]',
		);
		const menu = root.querySelector<HTMLElement>(
			'[data-action-editor-action-group-menu="idle"]',
		);
		const deleteAction = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="idle"]',
		);

		if (!menuTrigger || !menu || !deleteAction) {
			throw new Error("Expected default action group menu controls to mount");
		}

		expect(menu.hidden).toBe(true);
		expect(deleteAction.disabled).toBe(true);

		menuTrigger.click();

		expect(menu.hidden).toBe(false);
		expect(menuTrigger.getAttribute("aria-expanded")).toBe("true");
		expect(menu.textContent).toContain("删除动作组");
	});

	it("deletes a user-created action group through the preferences service flow", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [
				{
					id: "user-rest-delete-test",
					name: "可删除动作组",
					stateGroupId: "free-activity",
					visualSlot: "rest-phone",
					imageSrc: "data:image/png;base64,user-rest-delete-test",
					durationMs: 6400,
					selectedAppliedActionId: null,
				},
			],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		root
			.querySelector<HTMLButtonElement>(
				'[data-action-editor-delete-action-group="user-rest-delete-test"]',
			)
			?.click();

		expect(loadPetPreferences(storage).createdActionGroups).toEqual([]);
		expect(
			root.querySelector(
				'[data-action-editor-delete-action-group="user-rest-delete-test"]',
			),
		).toBeNull();
		expect(root.textContent).not.toContain("可删除动作组");
	});

	it("deletes built-in non-idle action groups through the preferences service flow", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		const feedbackDeleteAction = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-delete-action-group="feedback-shy"]',
		);

		expect(feedbackDeleteAction).not.toBeNull();
		expect(feedbackDeleteAction?.disabled).toBe(false);

		feedbackDeleteAction?.click();

		expect(loadPetPreferences(storage).removedActionEditorActionGroupIds).toEqual([
			"feedback-shy",
		]);
		expect(
			root.querySelector(
				'[data-action-editor-action-card="feedback-shy"][data-action-editor-action-card-source="system"]',
			),
		).toBeNull();
		expect(
			root.querySelector('[data-action-editor-delete-action-group="idle"]'),
		).not.toBeNull();
	});

	it("does not expose the legacy free-activity add action outside the controlled form", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openActionEditorAssetsPanel(root);

		expect(
			root.querySelector('[data-action-editor-add-action-group="free-activity"]'),
		).toBeNull();
		expect(loadPetPreferences(storage).createdActionGroups).toHaveLength(0);
	});

	it("renders actionEditor action cards with always-visible controls instead of collapsed details", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);

		expect(root.querySelectorAll("[data-action-editor-action-group]")).toHaveLength(
			0,
		);
		expect(actionCard.querySelector("details")).toBeNull();
		expect(
			actionCard.querySelector('[data-action-editor-choose-library="rest-phone"]'),
		).not.toBeNull();
		expect(
			actionCard.querySelector('[data-action-editor-action-template="rest-phone"]'),
		).not.toBeNull();
		expect(actionCard.textContent).toContain(
			"修改后会在下次进入该动作组时生效",
		);
	});

	it("persists rest-phone card duration and selected template edits", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const chooseButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-choose-library="rest-phone"]',
		);
		const durationInput = actionCard.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);
		const actionTemplateSelect = actionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="rest-phone"]',
		);

		if (!chooseButton || !durationInput || !actionTemplateSelect) {
			throw new Error("Expected rest-phone actionEditor card controls to mount");
		}

		expect(chooseButton.textContent).toContain("更换图片");
		expect(actionTemplateSelect.disabled).toBe(false);
		expect(
			Array.from(actionTemplateSelect.options).map((option) =>
				option.textContent?.trim(),
			),
		).toEqual(["爪爪轻点", "静息"]);

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));
		actionTemplateSelect.value = "paw-tap";
		actionTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expect(
			loadPetPreferences(storage).actionEditorActionGroupSettings["rest-phone"],
		).toEqual({
			durationMs: 6500,
			selectedAppliedActionId: "paw-tap",
		});
		expect(
			root.querySelector('[data-action-editor-action-card="rest-phone"]'),
		).not.toBeNull();
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(1, {
			title: "停留时长已保存",
			message: "手机动作组 · 6.5s",
			tone: "success",
		});
		expect(toastControllerShowMock).toHaveBeenNthCalledWith(2, {
			title: "动作模板已保存",
			message: "爪爪轻点",
			tone: "success",
		});
	});

	it("deduplicates the duration toast when the same committed value dispatches change repeatedly", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const durationInput = actionCard.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);

		if (!durationInput) {
			throw new Error("Expected rest-phone actionEditor duration input to mount");
		}

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));
		durationInput.dispatchEvent(new Event("change", { bubbles: true }));

		expect(toastControllerShowMock).toHaveBeenCalledTimes(1);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "停留时长已保存",
			message: "手机动作组 · 6.5s",
			tone: "success",
		});
	});

	it("shows a toast when resetting a actionEditor asset back to default", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "data:image/png;base64,custom-rest-phone",
			},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const resetButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action="reset-action-editor-asset"][data-slot="rest-phone"]',
		);

		if (!resetButton) {
			throw new Error("Expected rest-phone reset button to mount");
		}

		resetButton.click();

		expect(
			loadPetPreferences(storage).appearanceSources["rest-phone"],
		).toBeUndefined();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "已恢复默认图片",
			message: "手机动作组",
			tone: "success",
		});
	});

	it("shows runtime-applied action labels in flat actionEditor cards and removes legacy action-type copy", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "smug-tilt",
				},
			},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		expect(getActionEditorActionCard(root, "rest-tiptoe").textContent).toContain(
			"当前模板：跳一跳",
		);
		expect(getActionEditorActionCard(root, "rest-tiptoe").textContent).toContain(
			"单次播放",
		);
		expect(getActionEditorActionCard(root, "feedback-shy").textContent).toContain(
			"当前模板：得意歪头",
		);
		expect(getActionEditorActionCard(root, "feedback-shy").textContent).toContain(
			"循环播放",
		);
		expect(getActionEditorActionCard(root, "feedback-shy").textContent).toContain(
			"动作模板",
		);
		expect(getActionEditorActionCard(root, "feedback-shy").textContent).toContain(
			"播放类型",
		);
		expect(getActionEditorActionCard(root, "feedback-shy").textContent).toContain(
			"修改后会在下次进入该动作组时生效",
		);
		expect(getActionEditorActionCard(root, "feedback-shy").textContent).toContain(
			"静息",
		);
		expect(
			getActionEditorActionCard(root, "feedback-shy").textContent,
		).not.toContain("动作类型（兼容字段）");
	});

	it("renders rest-phone with a registered single template instead of the old empty-action placeholder", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const restPhoneCard = getActionEditorActionCard(root, "rest-phone");
		const select = restPhoneCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="rest-phone"]',
		);

		if (!select) {
			throw new Error("Expected rest-phone actionEditor select to mount");
		}

		expect(restPhoneCard.textContent).toContain("动作模板");
		expect(
			restPhoneCard.querySelector('[data-action-editor-summary-meta="rest-phone"]')
				?.textContent,
		).toContain("当前模板：爪爪轻点");
		expect(
			restPhoneCard.querySelector("[data-action-editor-applied-action]"),
		).toBeNull();
		expect(restPhoneCard.textContent).not.toContain("当前没有可选动作");
		expect(
			Array.from(select.options).map((option) => option.textContent?.trim()),
		).toEqual(["爪爪轻点", "静息"]);
		expect(select.disabled).toBe(false);
	});

	it("renders real applied actions in the actionEditor dropdown and persists changes", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const select = getActionEditorActionCard(
			root,
			"feedback-shy",
		).querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		expect(
			Array.from(select?.options ?? []).map((option) =>
				option.textContent?.trim(),
			),
		).toEqual(["得意歪头", "害羞抖动", "静息"]);

		if (!select) {
			throw new Error("Expected feedback-shy select to mount");
		}

		select.value = "panic-shake";
		select.dispatchEvent(new Event("change", { bubbles: true }));

		expect(
			loadPetPreferences(storage).actionEditorActionGroupSettings["feedback-shy"],
		).toEqual({
			durationMs: 5000,
			selectedAppliedActionId: "panic-shake",
		});
	});

	it("updates the current actionEditor action card in place when changing an action template", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const actionEditorMain = root.querySelector<HTMLElement>(".pet-console-main");
		const actionCard = getActionEditorActionCard(root, "feedback-shy");
		const select = actionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const summaryMeta = actionCard.querySelector<HTMLElement>(
			'[data-action-editor-summary-meta="feedback-shy"]',
		);

		if (!actionEditorMain || !select || !summaryMeta) {
			throw new Error("Expected feedback-shy actionEditor card controls to mount");
		}

		actionEditorMain.scrollTop = 240;
		actionEditorMain.scrollLeft = 12;

		expect(summaryMeta.textContent).toContain("当前模板：得意歪头");
		expect(
			actionCard.querySelector("[data-action-editor-applied-action]"),
		).toBeNull();
		const runtimePreview = expectActionEditorRuntimePreview(actionCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "smug-tilt",
			playbackMode: "loop",
			effectPresets: "micro-tilt scale-pulse",
		});
		const playbackOutput = actionCard.querySelector<HTMLOutputElement>(
			'[data-action-editor-template-playback="feedback-shy"]',
		);

		if (!playbackOutput) {
			throw new Error("Expected template playback output to mount");
		}

		expect(playbackOutput.textContent).toBe("循环播放");
		const previousEffectPresets = runtimePreview.dataset.petEffectPresets;

		select.value = "panic-shake";
		select.focus();
		select.dispatchEvent(new Event("change", { bubbles: true }));

		const updatedActionEditorMain =
			root.querySelector<HTMLElement>(".pet-console-main");
		const updatedActionCard = getActionEditorActionCard(root, "feedback-shy");
		const updatedSelect = updatedActionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);
		const updatedSummaryMeta = updatedActionCard.querySelector<HTMLElement>(
			'[data-action-editor-summary-meta="feedback-shy"]',
		);
		const updatedPlaybackOutput =
			updatedActionCard.querySelector<HTMLOutputElement>(
				'[data-action-editor-template-playback="feedback-shy"]',
			);

		if (!updatedPlaybackOutput) {
			throw new Error("Expected template playback output to mount");
		}

		expect(updatedActionEditorMain).toBe(actionEditorMain);
		expect(updatedActionCard).toBe(actionCard);
		expect(updatedSelect).toBe(select);
		expect(updatedPlaybackOutput).toBe(playbackOutput);
		expect(updatedActionEditorMain?.scrollTop).toBe(240);
		expect(updatedActionEditorMain?.scrollLeft).toBe(12);
		expect(updatedSummaryMeta?.textContent).toContain("当前模板：害羞抖动");
		expect(
			updatedActionCard.querySelector("[data-action-editor-applied-action]"),
		).toBeNull();
		const updatedRuntimePreview = expectActionEditorRuntimePreview(
			updatedActionCard,
			{
				actionEditorPreviewStage: "runtime-action",
				runtimePreview: "action",
				appliedActionId: "panic-shake",
				playbackMode: "once",
				effectPresets: "alert-pop micro-tilt",
			},
		);
		expect(updatedRuntimePreview.dataset.petEffectPresets).not.toBe(
			previousEffectPresets,
		);
		expect(updatedPlaybackOutput.textContent).toBe("单次播放");
	});

	it("resets the shared panel scroll when switching to a different console section", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const actionEditorMain = root.querySelector<HTMLElement>(".pet-console-main");

		if (!actionEditorMain) {
			throw new Error("Expected actionEditor main to mount");
		}

		actionEditorMain.scrollTop = 240;
		actionEditorMain.scrollLeft = 12;

		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		const galleryMain = root.querySelector<HTMLElement>(".pet-console-main");

		expect(galleryMain?.scrollTop).toBe(0);
		expect(galleryMain?.scrollLeft).toBe(0);
	});

	it("renders idle as unbound by default and keeps the card out of the empty-state branch", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const idleCard = getActionEditorActionCard(root, "idle");

		expect(idleCard.textContent).toContain("可选模板：静息");
		expect(idleCard.textContent).not.toContain("当前没有可选动作");
		expect(
			idleCard.querySelector('[data-action-editor-summary-meta="idle"]')
				?.textContent,
		).toContain("可选模板：静息");
	});

	it("renders a multi-action select as enabled and populated from available applied actions", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const select = getActionEditorActionCard(
			root,
			"feedback-shy",
		).querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!select) {
			throw new Error("Expected feedback-shy actionEditor select to mount");
		}

		expect(select.disabled).toBe(false);
		expect(
			Array.from(select.options).map((option) => option.textContent?.trim()),
		).toEqual(["得意歪头", "害羞抖动", "静息"]);
	});

	it("persists actionEditor action select changes through preferencesService.setActionEditorActionGroupSetting", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "smug-tilt",
				},
			},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const select = getActionEditorActionCard(
			root,
			"feedback-shy",
		).querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!select) {
			throw new Error("Expected feedback-shy actionEditor select to mount");
		}

		select.value = "panic-shake";
		select.dispatchEvent(new Event("change", { bubbles: true }));

		expect(
			loadPetPreferences(storage).actionEditorActionGroupSettings["feedback-shy"],
		).toEqual({
			durationMs: 7000,
			selectedAppliedActionId: "panic-shake",
		});
	});

	it("keeps the layered action selected when duration sync runs", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		createDesktopPetActionEditorModelMock.mockImplementation(() => ({
			actionGroups: [
				{
					id: "feedback-shy",
					slot: "feedback-shy",
					definition: {
						id: "feedback-shy",
						behaviorState: "user-feedback",
						visualSlot: "feedback-shy",
						name: "害羞反馈组",
						description: "用户触发害羞反馈时使用的动作。",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
					editable: {
						durationMs: 7000,
						selectedAppliedActionId: "panic-shake",
						isCustomized: false,
					},
					summary: {
						availableAppliedActions: [
							{ id: "smug-tilt", label: "得意歪头" },
							{ id: "panic-shake", label: "害羞抖动" },
						],
						defaultAppliedActionId: "smug-tilt",
						selectedAppliedActionId: "panic-shake",
						previewAppliedActionId: "panic-shake",
						selectedAppliedActionLabel: "害羞抖动",
						runtimeActionLabels: ["得意歪头", "害羞抖动"],
						runtimeActionSummary: "当前动作：害羞抖动",
						canSwitchAction: true,
						selectedTemplatePlaybackType: "once",
						selectedTemplatePlaybackLabel: "单次播放",
						selectedAppliedActionEffectPresets: "micro-tilt",
						previewTemplatePlaybackType: "once",
						previewAppliedActionEffectPresets: "micro-tilt",
						hasRuntimeAction: true,
						stateGroupId: "user-feedback",
						stateGroupName: "用户反馈状态组",
						stateGroupTag: "用户反馈",
						stateGroupRuleSummary: "可打断当前状态，结束后回到原状态。",
					},
				},
			],
		}));

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const actionCard = getActionEditorActionCard(root, "feedback-shy");
		const durationInput = actionCard.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="feedback-shy"]',
		);
		const actionTemplateSelect = actionCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!durationInput || !actionTemplateSelect) {
			throw new Error("Expected feedback-shy actionEditor controls to mount");
		}

		expect(actionTemplateSelect.value).toBe("panic-shake");

		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(actionTemplateSelect.value).toBe("panic-shake");
	});

	it("renders idle as unbound by default while preserving its template candidates", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const idleCard = getActionEditorActionCard(root, "idle");
		const select = idleCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="idle"]',
		);

		if (!select) {
			throw new Error("Expected idle actionEditor select to mount");
		}

		expect(select.disabled).toBe(true);
		expect(select.value).toBe("");
		expect(
			Array.from(select.options).map((option) => option.textContent?.trim()),
		).toEqual(["默认待机", "静息"]);
		expect(idleCard.getAttribute("data-action-editor-uses-system-default")).toBe(
			"true",
		);
		expect(idleCard.textContent).not.toContain("当前没有可选动作");
		expect(idleCard.textContent).toContain("可选模板：静息");
	});

	it("renders a button-like actionEditor preview trigger with visual-only overlay copy", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		const actionCard = openRestPhoneActionEditorCard(root);
		const previewTrigger = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-preview-trigger="rest-phone"]',
		);
		const chooseButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action-editor-choose-library="rest-phone"]',
		);
		const previewActions = actionCard.querySelector<HTMLElement>(
			"[data-action-editor-preview-actions]",
		);
		const resetButton = actionCard.querySelector<HTMLButtonElement>(
			'[data-action="reset-action-editor-asset"][data-slot="rest-phone"]',
		);
		const previewImage = actionCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="rest-phone"]',
		);

		if (
			!previewTrigger ||
			!previewActions ||
			!chooseButton ||
			!resetButton ||
			!previewImage
		) {
			throw new Error("Expected rest-phone preview controls to mount");
		}

		expect(previewTrigger.tagName).toBe("BUTTON");
		expect(previewTrigger.getAttribute("type")).toBe("button");
		expect(previewTrigger.getAttribute("aria-label")).toContain("预览");
		expect(previewActions.contains(chooseButton)).toBe(true);
		expect(previewActions.contains(resetButton)).toBe(true);
		expect(
			actionCard
				.querySelector(".pet-action-editor-action-card__preview-shell")
				?.contains(previewActions),
		).toBe(true);
		expect(
			actionCard.querySelector("[data-action-editor-preview-overlay]"),
		).toBeNull();
		expect(previewImage.getAttribute("src")).toBe("/rest-phone.webp");
		expect(previewImage.getAttribute("alt")).toBe("手机动作组");
		expectActionEditorRuntimePreview(actionCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "paw-tap",
			playbackMode: "once",
			effectPresets: "overshoot-bounce micro-tilt",
		});
		expect(actionCard.textContent).toContain("单次播放");
		expect(chooseButton.textContent).toContain("更换图片");

		previewTrigger?.focus();

		expect(
			root.querySelector('[data-action-editor-preview-trigger="rest-phone"]'),
		).toBe(previewTrigger);
		expect(document.activeElement).toBe(previewTrigger);
		expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
	});

	it("renders a looping preview stage for actionEditor action groups with a loopable applied action", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "smug-tilt",
				},
			},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const shyCard = getActionEditorActionCard(root, "feedback-shy");
		const previewImage = shyCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="feedback-shy"]',
		);

		expectActionEditorRuntimePreview(shyCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "smug-tilt",
			playbackMode: "loop",
			effectPresets: "micro-tilt scale-pulse",
		});
		expect(previewImage?.getAttribute("src")).toBe("/feedback-shy.webp");
		expect(previewImage?.getAttribute("alt")).toBe("害羞反馈组");
	});

	it("renders the idle actionEditor preview with runtime idle motion inside the shared preview shell", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const idleCard = getActionEditorActionCard(root, "idle");
		const previewImage = idleCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="idle"]',
		);
		const runtimePreview = expectActionEditorRuntimePreview(idleCard, {
			actionEditorPreviewStage: "runtime-idle",
			runtimePreview: "idle",
			appliedActionId: null,
			playbackMode: null,
			effectPresets: "",
		});

		expect(idleCard.getAttribute("data-action-editor-system-role")).toBe(
			"baseline-fallback",
		);
		expect(
			runtimePreview.querySelector(
				'.pet-card__face[data-pet-face-visibility="visible"] .pet-image',
			),
		).toBe(previewImage);
		expect(
			previewImage?.classList.contains("pet-action-editor-action-card__preview"),
		).toBe(true);
		expect(previewImage?.classList.contains("pet-card__image--front")).toBe(
			true,
		);
		expect(previewImage?.classList.contains("pet-image")).toBe(true);
		expect(previewImage?.getAttribute("src")).toBe("/idle.webp");
		expect(previewImage?.getAttribute("alt")).toBe("默认动作组");
	});

	it("keeps the idle actionEditor preview on the live idle stage when soft-breath is explicitly selected", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				idle: {
					durationMs: 5000,
					selectedAppliedActionId: "soft-breath",
				},
			},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const idleCard = getActionEditorActionCard(root, "idle");

		expect(
			idleCard.querySelector("[data-action-review-preview-stage]"),
		).toBeNull();
		expect(
			idleCard.querySelector<HTMLElement>("[data-action-editor-preview-stage]")
				?.dataset.actionEditorPreviewStage,
		).toBe("runtime-idle");
		expect(
			idleCard.querySelector<HTMLElement>(
				'[data-action-editor-runtime-preview="idle"]',
			)?.dataset.petEffectPresets,
		).toBeUndefined();
	});

	it("renders a looping preview stage for free-activity groups that only have once-actions", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const tiptoeCard = getActionEditorActionCard(root, "rest-tiptoe");
		const previewImage = tiptoeCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="rest-tiptoe"]',
		);

		expectActionEditorRuntimePreview(tiptoeCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "stretch-pop",
			playbackMode: "once",
			effectPresets: "overshoot-bounce scale-pulse",
		});
		expect(
			tiptoeCard
				.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')
				?.getAttribute("data-action-editor-preview-loop-cadence"),
		).toBeNull();
		expect(tiptoeCard.textContent).toContain("单次播放");
		expect(previewImage?.getAttribute("src")).toBe("/rest-tiptoe.webp");
		expect(previewImage?.getAttribute("alt")).toBe("踮脚动作组");
	});

	it("cycles once-template actionEditor previews through action, idle hold, then action again", () => {
		vi.useFakeTimers();

		try {
			const root = document.createElement("div");
			const storage = createStorageStub();

			mountPetConsoleApp(root, {
				appearance: createTestAppearance(),
				storage,
			});

			openActionEditorAssetsPanel(root);

			const tiptoeCard = getActionEditorActionCard(root, "rest-tiptoe");
			const onceDurationMs =
				PET_MOTION_PRESET_ONCE_DURATIONS_MS["overshoot-bounce"];
			const cycleDurationMs = 4000;
			const getRuntimePreview = (): HTMLElement => {
				const preview = tiptoeCard.querySelector<HTMLElement>(
					"[data-action-editor-runtime-preview]",
				);

				if (!preview) {
					throw new Error("Expected actionEditor runtime preview to mount");
				}

				return preview;
			};

			expectActionEditorRuntimePreview(tiptoeCard, {
				actionEditorPreviewStage: "runtime-action",
				runtimePreview: "action",
				appliedActionId: "stretch-pop",
				playbackMode: "once",
				effectPresets: "overshoot-bounce scale-pulse",
			});
			expect(
				getRuntimePreview().getAttribute("data-action-editor-preview-action-id"),
			).toBe("stretch-pop");

			vi.advanceTimersByTime(onceDurationMs - 1);
			expect(getRuntimePreview().dataset.actionEditorRuntimePreview).toBe("action");
			expect(getRuntimePreview().dataset.petAppliedActionId).toBe(
				"stretch-pop",
			);

			vi.advanceTimersByTime(1);
			expect(getRuntimePreview().dataset.actionEditorRuntimePreview).toBe("idle");
			expect(
				getRuntimePreview().getAttribute("data-pet-applied-action-id"),
			).toBeNull();
			expect(
				getRuntimePreview().getAttribute("data-pet-playback-mode"),
			).toBeNull();
			expect(
				getRuntimePreview().getAttribute("data-pet-effect-presets"),
			).toBeNull();
			expect(
				tiptoeCard.querySelector<HTMLElement>("[data-action-editor-preview-stage]")
					?.dataset.actionEditorPreviewStage,
			).toBe("runtime-idle");

			vi.advanceTimersByTime(cycleDurationMs - onceDurationMs - 1);
			expect(getRuntimePreview().dataset.actionEditorRuntimePreview).toBe("idle");

			vi.advanceTimersByTime(1);
			expectActionEditorRuntimePreview(tiptoeCard, {
				actionEditorPreviewStage: "runtime-action",
				runtimePreview: "action",
				appliedActionId: "stretch-pop",
				playbackMode: "once",
				effectPresets: "overshoot-bounce scale-pulse",
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it("renders a looping preview stage for user-feedback groups that only have once-actions", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const headPatCard = getActionEditorActionCard(root, "feedback-head-pat");
		const previewImage = headPatCard.querySelector<HTMLImageElement>(
			'[data-settings-preview="feedback-head-pat"]',
		);

		expectActionEditorRuntimePreview(headPatCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "peek-out",
			playbackMode: "loop",
			effectPresets: "peek-hide-reveal micro-tilt",
		});
		expect(headPatCard.textContent).toContain("单次播放");
		expect(previewImage?.getAttribute("src")).toBe("/feedback-head-pat.webp");
		expect(previewImage?.getAttribute("alt")).toBe("摸头反馈组");
	});

	it("updates actionEditor preview playback mode when the selected template changes", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "smug-tilt",
				},
			},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);

		const shyCard = getActionEditorActionCard(root, "feedback-shy");
		const actionTemplateSelect = shyCard.querySelector<HTMLSelectElement>(
			'[data-action-editor-action-template="feedback-shy"]',
		);

		if (!actionTemplateSelect) {
			throw new Error("Expected feedback-shy actionEditor action select to mount");
		}

		expectActionEditorRuntimePreview(shyCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "smug-tilt",
			playbackMode: "loop",
			effectPresets: "micro-tilt scale-pulse",
		});
		expect(
			shyCard
				.querySelector<HTMLElement>('[data-action-editor-runtime-preview="action"]')
				?.getAttribute("data-action-editor-preview-loop-cadence"),
		).toBeNull();

		actionTemplateSelect.value = "panic-shake";
		actionTemplateSelect.dispatchEvent(new Event("change", { bubbles: true }));

		expectActionEditorRuntimePreview(shyCard, {
			actionEditorPreviewStage: "runtime-action",
			runtimePreview: "action",
			appliedActionId: "panic-shake",
			playbackMode: "once",
			effectPresets: "alert-pop micro-tilt",
		});
	});

	it("opens the actionEditor picker as an assets child page instead of switching to gallery selection mode", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
		expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
		expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
		expect(root.querySelector("[data-gallery-apply]")).toBeNull();
		expect(
			loadPetPreferences(storage).appearanceSources["rest-phone"],
		).toBeUndefined();
		expect(root.querySelector("[data-action-editor-state-group-entry]")).toBeNull();
	});

	it("opens the same actionEditor picker child page from the preview trigger without switching to gallery mode", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root, "preview");

		expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
		expect(
			root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
		).not.toBeNull();
		expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
		expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
		expect(root.querySelector("[data-gallery-apply]")).toBeNull();
	});

	it("shows the selected action context on the actionEditor picker page", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {
				"feedback-shy": {
					durationMs: 7000,
					selectedAppliedActionId: "panic-shake",
				},
			},
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openActionEditorAssetsPanel(root);
		getActionEditorActionCard(root, "feedback-shy")
			.querySelector<HTMLElement>(
				'[data-action-editor-choose-library="feedback-shy"]',
			)
			?.click();

		expect(root.textContent).toContain("当前模板：害羞抖动");
	});

	it("returns from the actionEditor picker child page to the flat actionEditor action list", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const backAction = root.querySelector<HTMLElement>(
			"[data-action-editor-picker-back]",
		);

		if (!backAction) {
			throw new Error("Expected actionEditor picker back action to mount");
		}

		backAction.click();

		expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
		expect(
			root.querySelector('[data-action-editor-action-card="rest-phone"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
	});

	it("opens the actionEditor picker child page with lightweight picker chrome without switching to gallery mode", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "/rest-phone.webp",
			},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
				{
					id: "gallery-2",
					name: "Happy pose",
					originalImageName: "happy-pose.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-happy",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const pickerHeading = root.querySelector<HTMLElement>(
			"[data-action-editor-picker] .pet-console-section__heading",
		);
		const pickerSearch = root.querySelector<HTMLInputElement>(
			"[data-action-editor-picker-search]",
		);
		const pickerSearchIcon = root.querySelector<SVGElement>(
			"[data-action-editor-picker-search-icon]",
		);

		expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
		expect(root.querySelector("[data-action-editor-picker-preview]")).toBeNull();
		expect(pickerSearch).not.toBeNull();
		expect(pickerSearchIcon).not.toBeNull();
		expect(
			root.querySelector(
				"[data-action-editor-picker] .pet-action-editor-picker__header [data-action-editor-picker-back]",
			),
		).not.toBeNull();
		expect(
			root.querySelector(
				".pet-action-editor-picker-page__header [data-action-editor-picker-back]",
			),
		).toBeNull();
		expect(
			root.querySelector<HTMLElement>("[data-action-editor-picker-back]")
				?.textContent,
		).toContain("返回动作组列表");
		expect(root.querySelector("[data-action-editor-picker-back] svg")).toBeNull();
		expect(root.querySelector("[data-action-editor-picker-feedback]")).toBeNull();
		expect(pickerHeading?.textContent).toContain("Picker / rest-phone");
		expect(pickerHeading?.textContent).toContain("轻量图片选择器");
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
		expect(
			root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
		).not.toBeNull();
		expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
	});

	it("updates the lightweight picker current item on hover without restoring the removed preview block", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "/rest-phone.webp",
			},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
				{
					id: "gallery-2",
					name: "Happy pose",
					originalImageName: "happy-pose.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-happy",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const appliedItem = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-1"]',
		);
		const item = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-2"]',
		);

		if (!appliedItem || !item) {
			throw new Error("Expected actionEditor picker items to mount");
		}

		expect(appliedItem.getAttribute("data-action-editor-picker-item-current")).toBe(
			"true",
		);
		expect(root.querySelector("[data-action-editor-picker-preview]")).toBeNull();

		item.dispatchEvent(new Event("mouseenter", { bubbles: true }));

		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-2"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("true");
		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-1"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("false");
		expect(root.querySelector("[data-action-editor-picker-preview]")).toBeNull();
	});

	it("resets the lightweight picker current item to the applied item when hover ends", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "data:image/png;base64,gallery-idle",
			},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
				{
					id: "gallery-2",
					name: "Happy pose",
					originalImageName: "happy-pose.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-happy",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const hoveredItem = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-2"]',
		);
		const appliedItem = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-1"]',
		);

		if (!hoveredItem || !appliedItem) {
			throw new Error("Expected actionEditor picker items to mount");
		}

		hoveredItem.dispatchEvent(new Event("mouseenter", { bubbles: true }));
		hoveredItem.dispatchEvent(new Event("mouseleave", { bubbles: true }));

		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-1"]')
				?.getAttribute("data-action-editor-picker-item-applied"),
		).toBe("true");
		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-1"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("true");
		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-2"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("false");
		expect(root.querySelector("[data-action-editor-picker-preview]")).toBeNull();
	});

	it("updates the lightweight picker current item on keyboard focus and resets it on blur", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "data:image/png;base64,gallery-idle",
			},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
				{
					id: "gallery-2",
					name: "Happy pose",
					originalImageName: "happy-pose.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-happy",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const appliedItem = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-1"]',
		);
		const focusedItem = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-2"]',
		);

		if (!appliedItem || !focusedItem) {
			throw new Error("Expected actionEditor picker items to mount");
		}

		focusedItem.dispatchEvent(new FocusEvent("focus", { bubbles: true }));

		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-2"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("true");
		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-1"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("false");

		root
			.querySelector<HTMLElement>('[data-action-editor-picker-item="gallery-2"]')
			?.dispatchEvent(new FocusEvent("blur", { bubbles: true }));

		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-1"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("true");
		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-2"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("false");
		expect(root.querySelector("[data-action-editor-picker-preview]")).toBeNull();
	});

	it("keeps actionEditor picker search focus and value while filtering results", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "/rest-phone.webp",
			},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
				{
					id: "gallery-2",
					name: "Happy pose",
					originalImageName: "happy-pose.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-happy",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const searchInput = root.querySelector<HTMLInputElement>(
			"[data-action-editor-picker-search]",
		);

		if (!searchInput) {
			throw new Error("Expected actionEditor picker search input to mount");
		}

		searchInput.focus();
		searchInput.value = "Happy";
		searchInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-action-editor-picker-search]")).toBe(
			searchInput,
		);
		expect(document.activeElement).toBe(searchInput);
		expect(searchInput.value).toBe("Happy");
		expect(
			root.querySelector('[data-action-editor-picker-item="gallery-2"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-action-editor-picker-item="gallery-1"]'),
		).toBeNull();
		expect(root.querySelector('[data-action-editor-picker-item="idle"]')).toBeNull();
	});

	it("keeps keyboard focus on the same picker item while current-item styling updates on focus", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "data:image/png;base64,gallery-idle",
			},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
				{
					id: "gallery-2",
					name: "Happy pose",
					originalImageName: "happy-pose.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-happy",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const pickerItem = root.querySelector<HTMLButtonElement>(
			'[data-action-editor-picker-item="gallery-2"]',
		);

		if (!pickerItem) {
			throw new Error("Expected actionEditor picker item to mount");
		}

		pickerItem.focus();

		expect(root.querySelector('[data-action-editor-picker-item="gallery-2"]')).toBe(
			pickerItem,
		);
		expect(document.activeElement).toBe(pickerItem);
		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-2"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("true");
		expect(
			root
				.querySelector('[data-action-editor-picker-item="gallery-1"]')
				?.getAttribute("data-action-editor-picker-item-current"),
		).toBe("false");
		expect(root.querySelector("[data-action-editor-picker-preview]")).toBeNull();
	});

	it("writes the chosen thumbnail back into the active actionEditor slot and closes the picker", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "/rest-phone.webp",
			},
			actionEditorActionGroupSettings: {},
			galleryItems: [
				{
					id: "gallery-1",
					name: "Quiet idle",
					originalImageName: "quiet-idle.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-idle",
				},
				{
					id: "gallery-2",
					name: "Happy pose",
					originalImageName: "happy-pose.png",
					userImageName: "",
					src: "data:image/png;base64,gallery-happy",
				},
			],
			dividerPercent: 50,
		});

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const item = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-2"]',
		);

		if (!item) {
			throw new Error("Expected actionEditor picker item to mount");
		}

		item.click();

		expect(loadPetPreferences(storage).appearanceSources["rest-phone"]).toBe(
			"data:image/png;base64,gallery-happy",
		);
		expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
		expect(
			root.querySelector('[data-action-editor-action-card="rest-phone"]'),
		).not.toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "图片已应用",
			message: "Happy pose",
			tone: "success",
		});
	});

	it("keeps the actionEditor picker child page open when apply fails after an external preference change", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "/rest-phone.webp",
			},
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const item = root.querySelector<HTMLElement>(
			'[data-action-editor-picker-item="gallery-1"]',
		);

		if (!item) {
			throw new Error("Expected actionEditor picker item to mount");
		}

		const before = loadPetPreferences(storage);
		const activeSuiteId = before.suiteLibrary.activeSuiteId;

		savePetPreferences(storage, {
			...before,
			galleryItems: [],
			localAppState: {
				...before.localAppState,
				galleryItems: [],
			},
			suiteLibrary: {
				...before.suiteLibrary,
				suites: before.suiteLibrary.suites.map((suite) =>
					suite.id === activeSuiteId ? { ...suite, galleryItems: [] } : suite,
				),
			},
		});

		item.click();

		expect(loadPetPreferences(storage).appearanceSources["rest-phone"]).toBe(
			before.appearanceSources["rest-phone"],
		);
		expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();
		expect(
			root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
		).not.toBeNull();
		expect(root.querySelector("[data-action-editor-picker-feedback]")).toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "应用失败",
			message: "所选图片已无法解析，请重新选择。",
		});
		expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
	});

	it("shows uploaded and system assets together inside the actionEditor picker child page", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		expect(
			root.querySelector('[data-action-editor-picker-item="idle"]'),
		).not.toBeNull();
		expect(
			root.querySelector('[data-action-editor-picker-item="gallery-1"]'),
		).not.toBeNull();
		expect(root.querySelector('[data-console-panel="gallery"]')).toBeNull();
		expect(
			root.querySelector('[data-action-editor-picker-page="rest-phone"]'),
		).not.toBeNull();
		expect(root.querySelector("[data-action-editor-action-card]")).toBeNull();
	});

	it("clears the embedded actionEditor picker state on ordinary sidebar navigation", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		expect(root.querySelector("[data-action-editor-picker]")).not.toBeNull();

		root.querySelector<HTMLElement>('[data-console-nav="parameters"]')?.click();
		root.querySelector<HTMLElement>('[data-console-nav="gallery"]')?.click();

		expect(root.querySelector('[data-console-panel="gallery"]')).not.toBeNull();
		expect(root.querySelector("[data-action-editor-picker]")).toBeNull();
		expect(root.querySelector("[data-gallery-upload]")).not.toBeNull();
		expect(root.querySelector("[data-gallery-selection-slot]")).toBeNull();
		expect(root.querySelector("[data-gallery-apply]")).toBeNull();
	});

	it("removes the embedded picker feedback region and keeps toast feedback external to the picker subtree", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		savePetPreferences(storage, {
			petScale: 1,
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {
				"rest-phone": "/rest-phone.webp",
			},
			actionEditorActionGroupSettings: {
				"rest-phone": {
					durationMs: 6500,
					selectedAppliedActionId: null,
				},
			},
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

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openRestPhoneActionEditorPicker(root);

		const toastHost = root.querySelector<HTMLElement>(
			"[data-console-toast-host]",
		);

		expect(root.querySelector("[data-action-editor-picker-feedback]")).toBeNull();
		expect(root.querySelector("[data-gallery-feedback]")).toBeNull();
		expect(toastHost).not.toBeNull();
	});

	it("keeps the active actionEditor action-group duration control mounted while editing", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		document.body.append(root);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();

		const actionCard = root.querySelector<HTMLElement>(
			'[data-action-editor-action-card="rest-phone"]',
		);
		const durationInput = root.querySelector<HTMLInputElement>(
			'[data-action-editor-duration="rest-phone"]',
		);

		if (!actionCard || !durationInput) {
			throw new Error("Expected actionEditor duration control to mount");
		}

		durationInput.focus();
		durationInput.value = "6500";
		durationInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector('[data-action-editor-duration="rest-phone"]')).toBe(
			durationInput,
		);
		expect(document.activeElement).toBe(durationInput);
		expect(root.querySelector('[data-action-editor-action-card="rest-phone"]')).toBe(
			actionCard,
		);
	});

	it("returns a cleanup function that unregisters the storage listener", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const addEventListenerSpy = vi.spyOn(window, "addEventListener");
		const removeEventListenerSpy = vi.spyOn(window, "removeEventListener");

		const cleanup = mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(typeof cleanup).toBe("function");

		cleanup?.();

		const storageListener = addEventListenerSpy.mock.calls.find(
			([type]) => type === "storage",
		)?.[1];
		expect(storageListener).toBeTypeOf("function");
		expect(removeEventListenerSpy).toHaveBeenCalledWith(
			"storage",
			storageListener,
		);
		expect(toastControllerDestroyMock).toHaveBeenCalledTimes(1);
	});
});
