// @vitest-environment jsdom

import { PetDiscovery } from "./pet-discovery";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createConsoleAiSettingsState } from "./ai-settings-state";
import { createDefaultActionEditorPanelState } from "./action-editor-panel";
import { createConsoleSectionInteractionMountOptions } from "./app-section-interaction-context";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import { createConsolePreferencesState } from "./preferences-state";
import { createConsoleSurfaceState } from "./surface-state";
import { createStorageStub, createTestAppearance } from "./test-helpers";
import * as runtimeEnvironment from "../pet-app/runtime-environment";

const { recordRendererDiagnosticMock } = vi.hoisted(() => ({
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

describe("console app section interaction context", () => {
	afterEach(() => {
		recordRendererDiagnosticMock.mockClear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("projects live controllers into active section interaction options", async () => {
		const root = document.createElement("div");
		const appearance = createTestAppearance();
		const preferences = createDefaultPetPreferences();
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const bootstrap = await bootstrapPetPreferences({
			repository: createBrowserSandboxPreferencesRepository({ storage }),
		});
		if (bootstrap.status !== "ready") {
			throw new Error(`preferences bootstrap failed: ${bootstrap.status}`);
		}
		const preferencesRepositoryService = bootstrap.service;
		const preferencesService = bootstrap.operations;
		const preferencesState = createConsolePreferencesState({
			appearance,
			preferences,
		});
		// 模拟 app.ts 的接线：repository 发布新快照时同步进本地投影状态。
		preferencesRepositoryService.subscribe((nextPreferences) => {
			preferencesState.syncSnapshot(nextPreferences);
		});
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiSettingsState = createConsoleAiSettingsState(
			aiSettingsStore.getSnapshot(),
		);
		aiSettingsState.setIsTestingAiConnection(true);
		const surfaceState = createConsoleSurfaceState({
			initialSection: "suite",
		});
		surfaceState.setOpenSuiteMenuId("suite-1");
		surfaceState.setRecentlyImportedSuiteId("suite-imported");
		surfaceState.setIsImportingSuitePackage(true);
		const actionEditorPanelState = createDefaultActionEditorPanelState();
		actionEditorPanelState.openActionGroupMenuId = "rest-phone";
		const syncMarkup = vi.fn();
		const actionEditorOncePreviewLifecycle = {
			arm: vi.fn(),
			clear: vi.fn(),
		};
		const toastController = {
			show: vi.fn(() => "toast-1"),
			dismiss: vi.fn(),
			clear: vi.fn(),
			destroy: vi.fn(),
		};
		const suitePackageExporter = {
			exportSuite: vi.fn(),
		};
		const suitePackageImporter = {
			importSuitePackage: vi.fn(),
		};
		const aiConnectionTester = vi.fn();
		const aiModelDiscoverer = vi.fn();

		const options = createConsoleSectionInteractionMountOptions({
			root,
			appearance,
			bundledGalleryItems: [],
			installedAssetRegistry: undefined,
			preferencesService,
			preferencesRepositoryService,
			preferencesStorage: storage,
			preferencesState,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			aiConnectionTester,
			aiModelDiscoverer,
			aiSettingsState,
			surfaceState,
			actionEditorPanelState,
			petDiscovery: new PetDiscovery(),
			suitePackageExporter,
			suitePackageImporter,
			syncMarkup,
			actionEditorOncePreviewLifecycle,
			toastController,
		});

		expect(options.activeSection).toBe("suite");
		expect(options.appearanceConfig).toEqual(
			preferencesState.getAppearanceConfig(),
		);
		expect(options.traitsDraft).toEqual(preferencesState.getTraitsDraft());
		expect(options.aiSettingsFormDraft).toEqual(
			aiSettingsState.getSnapshot().aiSettingsFormDraft,
		);
		expect(options.setAiSettingsFormHasDraftApiKey).toBe(
			aiSettingsState.setAiSettingsFormHasDraftApiKey,
		);
		expect(options.aiModelDiscoverer).toBe(aiModelDiscoverer);
		expect(options.isDiscoveringAiModels).toBe(false);
		expect(options.isTestingAiConnection).toBe(true);
		expect(options.getOpenSuiteMenuId()).toBe("suite-1");
		expect(options.getRecentlyImportedSuiteId()).toBe("suite-imported");
		expect(options.getIsImportingSuitePackage()).toBe(true);
		expect(options.actionEditorPanelState.openActionGroupMenuId).toBe(
			"rest-phone",
		);

		options.setOpenGalleryMenuId("gallery-1");
		options.setRecentlyImportedSuiteId(null);
		options.setTraitsDraft({
			...options.traitsDraft,
			name: "Draft name",
		});
		options.setIsExportingSuitePackage(true);
		options.syncMarkup();

		expect(surfaceState.getSnapshot().openGalleryMenuId).toBe("gallery-1");
		expect(surfaceState.getSnapshot().recentlyImportedSuiteId).toBeNull();
		expect(preferencesState.getTraitsDraft().name).toBe("Draft name");
		expect(surfaceState.getSnapshot().isExportingSuitePackage).toBe(true);
		expect(syncMarkup).toHaveBeenCalledTimes(1);

		const latestOutcome = await preferencesService.setConfiguredPetScale(1.2);
		const refreshedPreferences = await options.refreshPreferences();
		const latestSnapshot = latestOutcome.snapshot!;

		expect(refreshedPreferences.petScale).toBe(latestSnapshot.petScale);
		expect(preferencesState.getPreferences().petScale).toBe(
			latestSnapshot.petScale,
		);

		const catalog = options.createGalleryCatalog();

		expect(catalog.systemItems.length).toBeGreaterThan(0);

		vi.spyOn(runtimeEnvironment, "resolvePlatformOs").mockReturnValue("mac");
		expect(options.getPerformanceProfile().powerMode).toBe("default");
		preferencesState.syncSnapshot({ ...refreshedPreferences, performancePowerMode: "low-power" });
		expect(options.getPerformanceProfile()).toMatchObject({
			platform: "mac",
			powerMode: "low-power",
			visualEffects: { mode: "reduced" },
		});
		expect(options.getPerformanceProfile().visualEffects.disabledLoopEffectPresets).toContain("soft-opacity-breath");
	});

	it("keeps the last good snapshot when manual refresh hits a corrupt canonical", async () => {
		const root = document.createElement("div");
		const appearance = createTestAppearance();
		const preferences = createDefaultPetPreferences();
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const bootstrap = await bootstrapPetPreferences({
			repository: createBrowserSandboxPreferencesRepository({ storage }),
		});
		if (bootstrap.status !== "ready") {
			throw new Error(`preferences bootstrap failed: ${bootstrap.status}`);
		}
		const preferencesRepositoryService = bootstrap.service;
		const preferencesService = bootstrap.operations;
		const preferencesState = createConsolePreferencesState({
			appearance,
			preferences,
		});
		const aiSettingsStore = createMemoryAiSettingsStore();
		const aiSettingsState = createConsoleAiSettingsState(
			aiSettingsStore.getSnapshot(),
		);
		const surfaceState = createConsoleSurfaceState({
			initialSection: "suite",
		});

		const options = createConsoleSectionInteractionMountOptions({
			root,
			appearance,
			bundledGalleryItems: [],
			installedAssetRegistry: undefined,
			preferencesService,
			preferencesRepositoryService,
			preferencesStorage: storage,
			preferencesState,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			aiConnectionTester: vi.fn(),
			aiModelDiscoverer: vi.fn(),
			aiSettingsState,
			surfaceState,
			actionEditorPanelState: createDefaultActionEditorPanelState(),
			petDiscovery: new PetDiscovery(),
			suitePackageExporter: { exportSuite: vi.fn() },
			suitePackageImporter: { importSuitePackage: vi.fn() },
			syncMarkup: vi.fn(),
			actionEditorOncePreviewLifecycle: {
				arm: vi.fn(),
				clear: vi.fn(),
			},
			toastController: {
				show: vi.fn(() => "toast-1"),
				dismiss: vi.fn(),
				clear: vi.fn(),
				destroy: vi.fn(),
			},
		});

		storage.setItem("z-pet:preferences:sandbox", "{not-json");

		const refreshedPreferences = await options.refreshPreferences();

		expect(refreshedPreferences.petScale).toBe(1);
	});
});
