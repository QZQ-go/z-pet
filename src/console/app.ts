import {
	type AiCredentialStore,
	createMemoryAiCredentialStore,
} from "../ai/ai-credential-store";
import type { AiSettingsStore } from "../ai/ai-settings-store";
import {
	createConversationStoreFromPetChatHistoryStore,
} from "../chat/conversation-history-store-adapter";
import {
	createConversationTauriSqliteDriver,
	createConversationTauriSqliteStore,
} from "../chat/conversation-tauri-sqlite-store";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";
import {
	createStoragePetChatHistoryStore,
} from "../chat/pet-chat-history-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	type InstalledAssetStoreIndex,
} from "../asset-store/pet-installed-asset-store";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import { createPetConsoleToastController } from "./pet-console-toast";
import { PREFERENCES_KEY } from "../state/pet-preferences";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { renderConsoleMarkup } from "./app-rendering";
import { createConsoleRenderModel } from "./app-render-model";
import { createConsoleSectionInteractionMountOptions } from "./app-section-interaction-context";
import { createConsoleAiSettingsState } from "./ai-settings-state";
import { createActionEditorOncePreviewLifecycleController } from "./action-editor";
import {
	createDefaultActionEditorPanelState,
	resetActionEditorPickerState,
} from "./action-editor-panel";
import {
	cleanupMountedConsoleSectionInteractions,
	createEmptyMountedConsoleSectionInteractions,
	type MountedConsoleSectionInteractions,
	mountActiveConsoleSectionInteractions,
} from "./app-section-interactions";
import { mountConsoleNavigation } from "./navigation";
import { resolveConsolePreferencesStorage } from "./preferences-storage";
import { createConsolePreferencesState } from "./preferences-state";
import { createConsoleSurfaceState } from "./surface-state";
import {
	resolveConsoleAiSettingsWiring,
	type PetConsoleAiConnectionTester,
	type PetConsoleAiModelDiscoverer,
} from "./ai-settings-wiring";
import {
	PET_CONSOLE_NAVIGATE_EVENT,
	type PetConsoleNavigateEventPayload,
} from "../shell/pet-console-navigation";
import { isPetConsoleSection, type PetConsoleSection } from "./panels";
import {
	createDefaultSuitePackageExporter,
	createDefaultSuitePackageImporter,
	type PetSuitePackageExporter,
	type PetSuitePackageImporter,
} from "./suite-package-actions";
import {
	clearConsoleLocalDiagnostics,
	createConsoleDiagnosticReportCopy,
} from "../diagnostics/local-diagnostics-copy";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import type { PetPreferencesDiagnosticEvent } from "../state/pet-preferences";
import { createSavedAiConfigurationDiagnostics } from "./ai-settings";

export { downloadSuitePackageArchive } from "./suite-package-actions";

function hasTauriRuntime(): boolean {
	return "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
}

interface MountPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	storage?: Storage;
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	aiModelDiscoverer?: PetConsoleAiModelDiscoverer;
	aiFailureDiagnosticsProvider?: () => Promise<readonly AiFailureDiagnosticSummary[]>;
	bundledGalleryItems?: readonly BundledSystemGalleryItem[];
	suitePackageExporter?: PetSuitePackageExporter;
	suitePackageImporter?: PetSuitePackageImporter;
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	installedAssetRegistry?: InstalledAssetRegistry;
}

async function createDefaultAiFailureDiagnosticsProvider(
	storage: Pick<Storage, "getItem" | "setItem">,
): Promise<readonly AiFailureDiagnosticSummary[]> {
	if (hasTauriRuntime()) {
		const driver = createConversationTauriSqliteDriver();
		await driver.initialize();
		return createConversationTauriSqliteStore(driver).getAiFailureDiagnostics({
			limit: 10,
		});
	}

	return createConversationStoreFromPetChatHistoryStore(
		createStoragePetChatHistoryStore(storage),
	).getAiFailureDiagnostics({ limit: 10 });
}

export function mountPetConsoleApp(
	root: HTMLElement,
	{
		appearance,
		storage,
		aiSettingsStore: aiSettingsStoreOption,
		aiCredentialStore = createMemoryAiCredentialStore(),
		aiConnectionTester: aiConnectionTesterOption,
		aiModelDiscoverer: aiModelDiscovererOption,
		aiFailureDiagnosticsProvider,
		bundledGalleryItems = [],
		suitePackageExporter = createDefaultSuitePackageExporter(),
		suitePackageImporter = createDefaultSuitePackageImporter(),
		installedAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
		installedAssetRegistry,
	}: MountPetConsoleAppOptions,
): () => void {
	const url = new URL(window.location.href);
	const preferencesStorage = resolveConsolePreferencesStorage(storage);
	const { aiSettingsStore, aiConnectionTester, aiModelDiscoverer } =
		resolveConsoleAiSettingsWiring({
			preferencesStorage,
			aiSettingsStore: aiSettingsStoreOption,
			aiCredentialStore,
			aiConnectionTester: aiConnectionTesterOption,
			aiModelDiscoverer: aiModelDiscovererOption,
		});
	const preferencesService = createPetPreferencesService({
		installedAssetRegistry,
		onDiagnostic: recordConsolePreferencesDiagnostic,
		storage: preferencesStorage,
	});
	const consoleMarkupHost = document.createElement("div");
	const consoleToastHost = document.createElement("div");
	consoleMarkupHost.dataset.consoleMarkupHost = "true";
	consoleToastHost.dataset.consoleToastHost = "true";
	root.replaceChildren(consoleMarkupHost, consoleToastHost);
	const toastController = createPetConsoleToastController(consoleToastHost);
	const initialSection = url.searchParams.get("section") ?? undefined;
	const preferencesState = createConsolePreferencesState({
		appearance,
		preferences: preferencesService.getSnapshot(),
	});
	const aiSettingsState = createConsoleAiSettingsState(
		aiSettingsStore.getSnapshot(),
	);
	const surfaceState = createConsoleSurfaceState({ initialSection });
	const actionEditorPanelState = createDefaultActionEditorPanelState();
	let mountedSectionInteractions: MountedConsoleSectionInteractions =
		createEmptyMountedConsoleSectionInteractions();
	const actionEditorOncePreviewLifecycle =
		createActionEditorOncePreviewLifecycleController(root);
	let aiFailureDiagnosticsRequestId = 0;

	const unsubscribePreferences = preferencesService.subscribe(
		(nextPreferences) => {
			preferencesState.syncSnapshot(nextPreferences);

			if (preferencesState.isApplyingLocalPreferenceWrite()) {
				return;
			}

			syncMarkup();
		},
	);

	function syncMarkup(): void {
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();

		consoleMarkupHost.innerHTML = renderConsoleMarkup(
			createConsoleRenderModel({
				preferencesState,
				aiSettingsState,
				surfaceState,
				actionEditorPanelState,
				aiSettingsStore,
				aiCredentialStore,
				bundledGalleryItems,
				installedAssetStoreIndex,
			}),
		);
		actionEditorOncePreviewLifecycle.arm();

		mountConsoleNavigation({
			root,
			getActiveSection: () => surfaceState.getSnapshot().activeSection,
			setActiveSection: surfaceState.setActiveSection,
			setOpenGalleryMenuId: surfaceState.setOpenGalleryMenuId,
			setOpenSuiteMenuId: surfaceState.setOpenSuiteMenuId,
			setPendingDeleteSuiteId: surfaceState.setPendingDeleteSuiteId,
			actionEditorPanelState,
			syncMarkup,
		});

		mountedSectionInteractions = mountActiveConsoleSectionInteractions(
			createConsoleSectionInteractionMountOptions({
				root,
				appearance,
				bundledGalleryItems,
				installedAssetRegistry,
				preferencesService,
				preferencesStorage,
				preferencesState,
				aiSettingsStore,
				aiCredentialStore,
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
			}),
		);

		mountLocalDiagnosticCopyAction();
		mountLocalDiagnosticClearAction();
		refreshAiFailureDiagnosticsForAiPanel();
	}

	function refreshAiFailureDiagnosticsForAiPanel(): void {
		const activeSection = surfaceState.getSnapshot().activeSection;
		if (activeSection !== "ai" && activeSection !== "advanced") {
			return;
		}

		if (aiSettingsState.getSnapshot().aiFailureDiagnostics !== null) {
			return;
		}

		const requestId = ++aiFailureDiagnosticsRequestId;
		const provider = aiFailureDiagnosticsProvider
			?? (() => createDefaultAiFailureDiagnosticsProvider(preferencesStorage));

		void provider()
			.then((diagnostics) => {
				if (requestId !== aiFailureDiagnosticsRequestId) {
					return;
				}

				aiSettingsState.setAiFailureDiagnostics([...diagnostics].slice(0, 1));
				syncMarkup();
			})
			.catch(() => {
				if (requestId !== aiFailureDiagnosticsRequestId) {
					return;
				}

				aiSettingsState.setAiFailureDiagnostics([]);
				syncMarkup();
		});
	}

	function mountLocalDiagnosticCopyAction(): void {
		const copyAction = root.querySelector<HTMLButtonElement>(
			"[data-local-diagnostic-copy]",
		);

		copyAction?.addEventListener("click", () => {
			const clipboard = navigator.clipboard;

			if (!clipboard?.writeText) {
				toastController.show({
					title: "无法导出诊断",
					message: "当前环境不可用剪贴板写入。",
					tone: "neutral",
				});
				return;
			}

			const provider = aiFailureDiagnosticsProvider
				?? (() => createDefaultAiFailureDiagnosticsProvider(preferencesStorage));
			const currentAiState = aiSettingsState.getSnapshot();
			const aiFailureDiagnosticsPromise =
				currentAiState.aiFailureDiagnostics === null
					? provider().then((diagnostics) => [...diagnostics])
					: Promise.resolve([...currentAiState.aiFailureDiagnostics]);

			void aiFailureDiagnosticsPromise
				.then((aiFailureDiagnostics) =>
					createConsoleDiagnosticReportCopy("console", {
						aiConnectionDiagnostic:
							aiSettingsState.getSnapshot().aiConnectionDiagnostic,
						aiFailureDiagnostics,
						savedConfigurationDiagnostics: createSavedAiConfigurationDiagnostics({
							aiConfigurations: aiSettingsStore.getConfigurations(),
							activeConfigurationId: aiSettingsStore.getActiveConfigurationId(),
							aiCredentialStore,
						}),
					}),
				)
				.then((diagnostic) => clipboard.writeText(diagnostic))
				.then(() => {
					toastController.show({
						title: "诊断已导出",
						message: "已导出脱敏诊断报告到剪贴板。",
						tone: "success",
					});
				})
				.catch(() => {
					toastController.show({
						title: "诊断导出失败",
						message: "诊断报告生成或剪贴板写入失败。",
						tone: "neutral",
					});
				});
		});
	}

	function mountLocalDiagnosticClearAction(): void {
		const clearAction = root.querySelector<HTMLButtonElement>(
			"[data-local-diagnostic-clear]",
		);

		clearAction?.addEventListener("click", () => {
			void clearConsoleLocalDiagnostics()
				.then((status) => {
					syncMarkup();
					toastController.show({
						title: "诊断已清除",
						message:
							status === "ok"
								? "已清除最近本机诊断。"
								: "已清除前端本机诊断；native 诊断当前不可用。",
						tone: status === "ok" ? "success" : "neutral",
					});
				})
				.catch(() => {
					toastController.show({
						title: "诊断清除失败",
						message: "本机诊断清除时发生错误。",
						tone: "neutral",
					});
				});
		});
	}

	syncMarkup();

	const consoleNavigationRequestUnlisten = hasTauriRuntime()
		? import("@tauri-apps/api/webviewWindow")
				.then(({ WebviewWindow }) =>
					WebviewWindow.getCurrent().listen<PetConsoleNavigateEventPayload>(
						PET_CONSOLE_NAVIGATE_EVENT,
						(event) => {
							const section = event.payload?.section;

							if (!isPetConsoleSection(section)) {
								return;
							}

							const currentSection = surfaceState.getSnapshot().activeSection;
							if (section === currentSection) {
								return;
							}

							surfaceState.setActiveSection(section as PetConsoleSection);
							surfaceState.setOpenGalleryMenuId(null);
							surfaceState.setOpenSuiteMenuId(null);
							surfaceState.setPendingDeleteSuiteId(null);
							actionEditorPanelState.openActionGroupMenuId = null;
							resetActionEditorPickerState(actionEditorPanelState);
							syncMarkup();
						},
					),
				)
				.catch(() => null)
		: Promise.resolve(null);

	const handleStorage = (event: StorageEvent): void => {
		if (event.key && event.key !== PREFERENCES_KEY) {
			return;
		}

		preferencesService.reloadFromStorage();
	};

	window.addEventListener("storage", handleStorage);

	return () => {
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();
		void consoleNavigationRequestUnlisten.then((unlisten) => {
			unlisten?.();
		});
		unsubscribePreferences();
		window.removeEventListener("storage", handleStorage);
		toastController.destroy();
	};
}

function recordConsolePreferencesDiagnostic(
	event: PetPreferencesDiagnosticEvent,
): void {
	recordRendererDiagnostic({
		surface: "console",
		category: event.category,
		severity: "warn",
		message: event.message,
		error: event.reason,
		payload: event.payload,
	});
}
