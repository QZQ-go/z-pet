// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { createConsoleAiSettingsState } from "./ai-settings-state";
import { createDefaultActionEditorPanelState } from "./action-editor-panel";
import { createConsoleSectionInteractionMountOptions } from "./app-section-interaction-context";
import { createConsolePreferencesState } from "./preferences-state";
import { createConsoleSurfaceState } from "./surface-state";
import { createStorageStub, createTestAppearance } from "./test-helpers";

const { recordRendererDiagnosticMock } = vi.hoisted(() => ({
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

describe("console app section interaction context", () => {
	afterEach(() => {
		recordRendererDiagnosticMock.mockClear();
	});

	it("projects live controllers into active section interaction options", () => {
		const root = document.createElement("div");
		const appearance = createTestAppearance();
		const preferences = createDefaultPetPreferences();
		const storage = createStorageStub();
		const preferencesService = createPetPreferencesService({ storage });
		const preferencesState = createConsolePreferencesState({
			appearance,
			preferences,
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
			exportActiveSuite: vi.fn(),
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
			preferencesStorage: storage,
			preferencesState,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			aiConnectionTester,
			aiModelDiscoverer,
			aiSettingsState,
			surfaceState,
			actionEditorPanelState,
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

		const latestPreferences = preferencesService.setPetScale(1.2);
		const refreshedPreferences = options.refreshPreferences();

		expect(refreshedPreferences.petScale).toBe(latestPreferences.petScale);
		expect(preferencesState.getPreferences().petScale).toBe(
			latestPreferences.petScale,
		);

		const catalog = options.createGalleryCatalog();

		expect(catalog.systemItems.length).toBeGreaterThan(0);
	});

	it("records a console diagnostic when manual preference refresh falls back from invalid storage", () => {
		const root = document.createElement("div");
		const appearance = createTestAppearance();
		const preferences = createDefaultPetPreferences();
		const storage = createStorageStub();
		const preferencesService = createPetPreferencesService({ storage });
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
			preferencesStorage: storage,
			preferencesState,
			aiSettingsStore,
			aiCredentialStore: createMemoryAiCredentialStore(),
			aiConnectionTester: vi.fn(),
			aiModelDiscoverer: vi.fn(),
			aiSettingsState,
			surfaceState,
			actionEditorPanelState: createDefaultActionEditorPanelState(),
			suitePackageExporter: { exportActiveSuite: vi.fn() },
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

		storage.setItem("z-pet:preferences", "{not-json");

		const refreshedPreferences = options.refreshPreferences();

		expect(refreshedPreferences.petScale).toBe(1);
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "preferences-storage-read",
			severity: "warn",
			message: "stored preferences could not be parsed",
			error: "SyntaxError",
			payload: {
				rawLength: 9,
			},
		});
	});
});
