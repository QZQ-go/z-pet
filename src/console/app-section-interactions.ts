import type { AiConnectionDiagnostic } from "../ai/ai-connection-diagnostic";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import type { AiSettingsSnapshot, AiSettingsStore } from "../ai/ai-settings-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { PetConsoleToastController } from "./pet-console-toast";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import type { ActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	type ActionEditorPanelState,
	createActionEditorGalleryCatalog,
	mountActionEditorPanelInteractions,
	resetActionEditorPickerState,
} from "./action-editor-panel";
import { mountAiSettingsPanelInteractions } from "./ai-settings-panel";
import {
	mountDividerPanelInteractions,
	syncDividerPanel as syncConsoleDividerPanel,
} from "./divider-panel";
import { mountGalleryPanelInteractions } from "./gallery-panel";
import { mountParametersPanelInteractions } from "./parameters-panel";
import type { PetConsoleSection } from "./panels";
import { mountSuitePanelInteractions } from "./suite-panel";
import type {
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";
import { mountTraitsPanelInteractions } from "./traits-panel";

type PetConsoleAiConnectionTester = (
	input: AiSettingsSnapshot,
) => Promise<AiConnectionDiagnostic>;

export interface MountedConsoleSectionInteractions {
	galleryRootEventsController: AbortController | null;
	suiteRootEventsController: AbortController | null;
	actionEditorPanelRootEventsController: AbortController | null;
	dividerPanelCleanup: (() => void) | null;
}

export function createEmptyMountedConsoleSectionInteractions(): MountedConsoleSectionInteractions {
	return {
		galleryRootEventsController: null,
		suiteRootEventsController: null,
		actionEditorPanelRootEventsController: null,
		dividerPanelCleanup: null,
	};
}

export function cleanupMountedConsoleSectionInteractions(
	mounted: MountedConsoleSectionInteractions,
): void {
	mounted.galleryRootEventsController?.abort();
	mounted.suiteRootEventsController?.abort();
	mounted.actionEditorPanelRootEventsController?.abort();
	mounted.dividerPanelCleanup?.();

	mounted.galleryRootEventsController = null;
	mounted.suiteRootEventsController = null;
	mounted.actionEditorPanelRootEventsController = null;
	mounted.dividerPanelCleanup = null;
}

export interface MountActiveConsoleSectionInteractionsOptions {
	root: HTMLElement;
	activeSection: PetConsoleSection;
	appearance: PetAppearanceConfig;
	appearanceConfig: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	preferencesService: PetPreferencesService;
	applyLocalPreferenceUpdate: (
		update: () => PetPreferences,
	) => PetPreferences;
	getPreferences: () => PetPreferences;
	syncMarkup: () => void;
	syncConsoleMetrics: () => void;
	toastController: PetConsoleToastController;
	traitsDraft: ReturnType<typeof import("./persona").createPetTraitsDraftFromPersona>;
	setTraitsDraft: (
		traitsDraft: ReturnType<
			typeof import("./persona").createPetTraitsDraftFromPersona
		>,
	) => void;
	aiSettingsStore: AiSettingsStore;
	aiCredentialStore: AiCredentialStore;
	aiConnectionTester: PetConsoleAiConnectionTester;
	aiSettingsFormDraft: AiSettingsSnapshot;
	isTestingAiConnection: boolean;
	setAiSettings: (aiSettings: AiSettingsSnapshot) => void;
	setAiSettingsFormDraft: (aiSettingsFormDraft: AiSettingsSnapshot) => void;
	setAiConnectionDiagnostic: (
		aiConnectionDiagnostic: AiConnectionDiagnostic | null,
	) => void;
	setIsTestingAiConnection: (isTestingAiConnection: boolean) => void;
	createGalleryCatalog: (
		preferencesSnapshot?: PetPreferences,
	) => ReturnType<typeof createActionEditorGalleryCatalog>;
	getOpenGalleryMenuId: () => string | null;
	setOpenGalleryMenuId: (menuId: string | null) => void;
	getOpenSuiteMenuId: () => string | null;
	setOpenSuiteMenuId: (menuId: string | null) => void;
	getPendingDeleteSuiteId: () => string | null;
	setPendingDeleteSuiteId: (suiteId: string | null) => void;
	actionEditorPanelState: ActionEditorPanelState;
	suitePackageExporter: PetSuitePackageExporter;
	suitePackageImporter: PetSuitePackageImporter;
	getIsImportingSuitePackage: () => boolean;
	setIsImportingSuitePackage: (isImportingSuitePackage: boolean) => void;
	getIsExportingSuitePackage: () => boolean;
	setIsExportingSuitePackage: (isExportingSuitePackage: boolean) => void;
	refreshPreferences: () => PetPreferences;
	actionEditorOncePreviewLifecycle: ActionEditorOncePreviewLifecycleController;
	preferencesStorage: Pick<Storage, "getItem" | "setItem">;
}

export function mountActiveConsoleSectionInteractions({
	root,
	activeSection,
	appearance,
	appearanceConfig,
	bundledGalleryItems,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	syncMarkup,
	syncConsoleMetrics,
	toastController,
	traitsDraft,
	setTraitsDraft,
	aiSettingsStore,
	aiCredentialStore,
	aiConnectionTester,
	aiSettingsFormDraft,
	isTestingAiConnection,
	setAiSettings,
	setAiSettingsFormDraft,
	setAiConnectionDiagnostic,
	setIsTestingAiConnection,
	createGalleryCatalog,
	getOpenGalleryMenuId,
	setOpenGalleryMenuId,
	getOpenSuiteMenuId,
	setOpenSuiteMenuId,
	getPendingDeleteSuiteId,
	setPendingDeleteSuiteId,
	actionEditorPanelState,
	suitePackageExporter,
	suitePackageImporter,
	getIsImportingSuitePackage,
	setIsImportingSuitePackage,
	getIsExportingSuitePackage,
	setIsExportingSuitePackage,
	refreshPreferences,
	actionEditorOncePreviewLifecycle,
	preferencesStorage,
}: MountActiveConsoleSectionInteractionsOptions): MountedConsoleSectionInteractions {
	const mounted = createEmptyMountedConsoleSectionInteractions();

	if (activeSection === "traits") {
		mountTraitsPanelInteractions({
			root,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			initialTraitsDraft: traitsDraft,
			setTraitsDraft,
		});
	}

	if (activeSection === "ai") {
		mountAiSettingsPanelInteractions({
			root,
			aiSettingsStore,
			aiCredentialStore,
			aiConnectionTester,
			initialAiSettingsFormDraft: aiSettingsFormDraft,
			initialIsTestingAiConnection: isTestingAiConnection,
			setAiSettings,
			setAiSettingsFormDraft,
			setAiConnectionDiagnostic,
			setIsTestingAiConnection,
			syncMarkup,
			toastController,
		});
	}

	if (activeSection === "suite") {
		const suitePanel = root.querySelector<HTMLElement>(
			'[data-console-panel="suite"]',
		);
		const addDefaultAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-add-default]",
		);
		const importAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-import]",
		);
		const exportAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-export]",
		);
		const switchActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-suite-switch]"),
		);
		const suiteMenuTriggers = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-suite-menu-trigger]"),
		);
		const suiteMenus = Array.from(
			root.querySelectorAll<HTMLElement>("[data-suite-menu]"),
		);
		const suiteMenuActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-suite-action]"),
		);
		const deleteCancelActions = Array.from(
			root.querySelectorAll<HTMLElement>("[data-suite-delete-cancel]"),
		);
		const deleteConfirmAction = root.querySelector<HTMLButtonElement>(
			"[data-suite-delete-confirm]",
		);
		const deleteDialog = root.querySelector<HTMLElement>(
			"[data-suite-delete-dialog]",
		);

		if (!suitePanel || !addDefaultAction || !exportAction || !importAction) {
			throw new Error("Console pet suite controls failed to mount");
		}

		mounted.suiteRootEventsController = new AbortController();
		mountSuitePanelInteractions({
			root,
			signal: mounted.suiteRootEventsController.signal,
			addDefaultAction,
			importAction,
			exportAction,
			switchActions,
			suiteMenuTriggers,
			suiteMenus,
			suiteMenuActions,
			deleteCancelActions,
			deleteConfirmAction,
			deleteDialog,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			getOpenSuiteMenuId,
			setOpenSuiteMenuId,
			getPendingDeleteSuiteId,
			setPendingDeleteSuiteId,
			clearGalleryMenu: () => {
				setOpenGalleryMenuId(null);
			},
			resetActionEditorPickerState: () => {
				resetActionEditorPickerState(actionEditorPanelState);
			},
			syncMarkup,
			toastController,
			suitePackageExporter,
			suitePackageImporter,
			getIsImportingSuitePackage,
			setIsImportingSuitePackage,
			getIsExportingSuitePackage,
			setIsExportingSuitePackage,
		});
	}

	if (activeSection === "parameters") {
		const idleRestDelayInput = root.querySelector<HTMLInputElement>(
			'[data-setting="idle-rest-delay"]',
		);
		const restDurationInput = root.querySelector<HTMLInputElement>(
			'[data-setting="rest-duration"]',
		);
		const resetAllAction = root.querySelector<HTMLElement>(
			'[data-action="reset-all"]',
		);

		if (!idleRestDelayInput || !restDurationInput || !resetAllAction) {
			throw new Error("Console parameter controls failed to mount");
		}

		mountParametersPanelInteractions({
			root,
			idleRestDelayInput,
			restDurationInput,
			resetAllAction,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			syncConsoleMetrics,
			syncMarkup,
			toastController,
		});
	}

	if (activeSection === "gallery") {
		const galleryPanel = root.querySelector<HTMLElement>(
			'[data-console-panel="gallery"]',
		);
		const galleryUploadInput = root.querySelector<HTMLInputElement>(
			"[data-gallery-upload]",
		);
		const previewActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-gallery-preview-open]"),
		);
		const menuTriggers = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-gallery-menu-trigger]"),
		);
		const menus = Array.from(
			root.querySelectorAll<HTMLElement>("[data-gallery-menu]"),
		);
		const menuActions = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-gallery-action]"),
		);
		if (!galleryPanel) {
			throw new Error("Console gallery controls failed to mount");
		}

		mounted.galleryRootEventsController = new AbortController();
		mountGalleryPanelInteractions({
			root,
			signal: mounted.galleryRootEventsController.signal,
			previewActions,
			uploadInput: galleryUploadInput,
			menuTriggers,
			menus,
			menuActions,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			createGalleryCatalog,
			getOpenGalleryMenuId,
			setOpenGalleryMenuId,
			syncMarkup,
		});
	}

	if (activeSection === "divider") {
		const dividerPreviewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>(
			"[data-divider-handle]",
		);

		if (!dividerPreviewFrame || !dividerHandle) {
			throw new Error("Console divider controls failed to mount");
		}

		mounted.dividerPanelCleanup = mountDividerPanelInteractions({
			dividerPreviewFrame,
			dividerHandle,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			syncDividerPanel: () =>
				syncConsoleDividerPanel({
					root,
					preferences: getPreferences(),
				}),
			toastController,
		});
	}

	if (activeSection === "assets") {
		mounted.actionEditorPanelRootEventsController = new AbortController();
		mountActionEditorPanelInteractions({
			root,
			signal: mounted.actionEditorPanelRootEventsController.signal,
			state: actionEditorPanelState,
			appearance,
			getAppearanceConfig: () => appearanceConfig,
			bundledGalleryItems,
			preferencesService,
			applyLocalPreferenceUpdate,
			getPreferences,
			refreshPreferences,
			syncMarkup,
			toastController,
			actionEditorOncePreviewLifecycle,
			preferencesStorage,
		});
	}

	return mounted;
}
