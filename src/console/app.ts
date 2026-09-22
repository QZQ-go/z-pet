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
import { bootstrapPetPreferences, createStorageBackedLegacyCandidate } from "../state/pet-preferences-bootstrap";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import { createTauriAppDataPreferencesRepository } from "../state/pet-preferences-tauri-repository";
import { mountConsoleLegacySelectionSurface } from "./legacy-recovery-panel";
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
import { createConsoleWindowShell } from "./window-shell";
import { mountConsoleNavigation } from "./navigation";
import { resolveConsolePreferencesStorage } from "./preferences-storage";
import { createConsolePreferencesState } from "./preferences-state";
import { mountPreferencesPersistenceErrorHandlers } from "./preferences-persistence-errors";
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
	createConsoleDiagnosticReportCopy,
} from "../diagnostics/local-diagnostics-copy";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { createSavedAiConfigurationDiagnostics } from "./ai-settings";

export { downloadSuitePackageArchive } from "./suite-package-actions";

function isActionAuthoringChildSection(section: PetConsoleSection): boolean {
	return (
		section === "assets" ||
		section === "action-editor" ||
		section === "action-create"
	);
}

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
	licenseNoticesRevealer?: () => Promise<void>;
}

async function revealBundledLicenseNotices(): Promise<void> {
	if (!hasTauriRuntime()) {
		throw new Error("Bundled license notices are only available in the installed app.");
	}

	const [{ resolveResource }, { revealItemInDir }] = await Promise.all([
		import("@tauri-apps/api/path"),
		import("@tauri-apps/plugin-opener"),
	]);
	const noticePath = await resolveResource("licenses/NOTICE.txt");
	await revealItemInDir(noticePath);
}

async function createDefaultAiFailureDiagnosticsProvider(
	storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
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

export async function mountPetConsoleApp(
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
		licenseNoticesRevealer = revealBundledLicenseNotices,
	}: MountPetConsoleAppOptions,
): Promise<() => void> {
	const url = new URL(window.location.href);
	const preferencesStorage = resolveConsolePreferencesStorage(storage);

	// preferences bootstrap：注入 storage（测试/浏览器开发）走 browser sandbox，
	// 否则 Tauri AppLocalData canonical。测试注入 storage 时由测试自行把
	// window.localStorage 桩到同一实例（legacy 候选采集读取 window.localStorage）。
	const injectedRepository = storage
		? createBrowserSandboxPreferencesRepository({
				storage: preferencesStorage as Pick<
					Storage,
					"getItem" | "setItem" | "removeItem"
				>,
			})
		: undefined;
	const bootstrap = await bootstrapPetPreferences({
		...(injectedRepository
			? {
					repository: injectedRepository,
					// 注入 storage 的窗口从同一 storage 采集 legacy 候选（种子与 canonical 同源）。
					legacyCandidate: createStorageBackedLegacyCandidate(
						preferencesStorage as Pick<Storage, "getItem">,
					),
				}
			: {}),
		installedAssetRegistry,
		onDiagnostic: (event) => {
			recordRendererDiagnostic({
				surface: "console",
				category: event.category,
				severity: "warn",
				message: event.message,
				payload: event.detail,
			});
		},
	});

	if (bootstrap.status === "needs-selection") {
		recordRendererDiagnostic({
			surface: "console",
			category: "pet-preferences-needs-selection",
			severity: "warn",
			message: "console preferences bootstrap awaits legacy candidate selection",
			payload: { pendingCandidates: bootstrap.pendingCandidates.length },
		});
		// 选择成功后 reload 重新 bootstrap；repository 与 bootstrap 同源（注入 storage
		// 时指向同一实例，Tauri 时为无状态命令封装）。
		const cleanupSelection = mountConsoleLegacySelectionSurface(root, {
			pendingCandidates: bootstrap.pendingCandidates,
			repository: injectedRepository ?? createTauriAppDataPreferencesRepository(),
		});
		return () => {
			cleanupSelection();
		};
	}

	if (bootstrap.status !== "ready") {
		recordRendererDiagnostic({
			surface: "console",
			category: "pet-preferences-bootstrap-failed",
			severity: "warn",
			message: "console preferences bootstrap failed; console stays read-only",
			payload: { status: bootstrap.status },
		});
		root.innerHTML = `
			<div class="console-bootstrap-failure" data-console-bootstrap-failure>
				<p>偏好设置暂不可用（${bootstrap.status}）。控制台保持只读，请重试或从备份恢复。</p>
			</div>
		`.trim();
		return () => {
			root.replaceChildren();
		};
	}

	const { service: preferencesRepositoryService, operations: preferencesService } = bootstrap;
	const { aiSettingsStore, aiConnectionTester, aiModelDiscoverer } =
		resolveConsoleAiSettingsWiring({
			preferencesStorage,
			aiSettingsStore: aiSettingsStoreOption,
			aiCredentialStore,
			aiConnectionTester: aiConnectionTesterOption,
			aiModelDiscoverer: aiModelDiscovererOption,
		});
	const consoleMarkupHost = document.createElement("div");
	const consoleToastHost = document.createElement("div");
	consoleMarkupHost.dataset.consoleMarkupHost = "true";
	consoleToastHost.dataset.consoleToastHost = "true";
	root.replaceChildren(consoleMarkupHost, consoleToastHost);
	const toastController = createPetConsoleToastController(consoleToastHost);
	const cleanupPersistenceErrors = mountPreferencesPersistenceErrorHandlers(() => {
		syncMarkup();
		toastController.show({
			title: "保存失败",
			message: "更改未保存，请释放存储空间后重试。",
			tone: "neutral",
		});
	});
	const initialSection = url.searchParams.get("section") ?? undefined;
	const preferencesState = createConsolePreferencesState({
		appearance,
		preferences: preferencesRepositoryService.getSnapshot()!,
	});
	const aiSettingsState = createConsoleAiSettingsState(
		aiSettingsStore.getSnapshot(),
	);
	const surfaceState = createConsoleSurfaceState({ initialSection });
	const windowShell = createConsoleWindowShell({ root, storage: preferencesStorage, initialSection: surfaceState.getSnapshot().activeSection });
	const actionEditorPanelState = createDefaultActionEditorPanelState();
	actionEditorPanelState.returnToBlueprint = isActionAuthoringChildSection(
		surfaceState.getSnapshot().activeSection,
	);
	let mountedSectionInteractions: MountedConsoleSectionInteractions =
		createEmptyMountedConsoleSectionInteractions();
	const actionEditorOncePreviewLifecycle =
		createActionEditorOncePreviewLifecycleController(root);

	function syncActionEditorPageForSection(section: PetConsoleSection): void {
		if (section === "assets") {
			actionEditorPanelState.activeAssetsPage = "list";
			return;
		}

		if (section === "action-editor") {
			actionEditorPanelState.activeAssetsPage = "advanced-editor";
			return;
		}

		if (section === "action-create") {
			actionEditorPanelState.activeAssetsPage = "create-group";
		}
	}

	const unsubscribePreferences = preferencesRepositoryService.subscribe(
		(nextPreferences) => {
			preferencesState.syncSnapshot(nextPreferences);

			if (preferencesState.isApplyingLocalPreferenceWrite()) {
				return;
			}

			syncMarkup();
		},
	);

	function renderCurrentConsoleMarkup(): string {
		windowShell.setSection(surfaceState.getSnapshot().activeSection);
		return renderConsoleMarkup({
			windowShell: windowShell.getSnapshot(),
			...createConsoleRenderModel({
				preferencesState,
				aiSettingsState,
				surfaceState,
				actionEditorPanelState,
				aiSettingsStore,
				aiCredentialStore,
				bundledGalleryItems,
				installedAssetStoreIndex,
				installedAssetRegistry,
			}),
		});
	}

	function syncMarkup(): void {
		const navigationHadFocus = root.contains(document.activeElement) && document.activeElement?.closest("[data-console-nav], [data-console-current-suite]");
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();

		consoleMarkupHost.innerHTML = renderCurrentConsoleMarkup();
		windowShell.syncAfterRender();
		if (navigationHadFocus) {
			const heading = root.querySelector<HTMLElement>("[data-console-workspace-header] h1");
			heading?.setAttribute("tabindex", "-1");
			heading?.focus({ preventScroll: true });
		}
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
				preferencesRepositoryService,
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
		mountLicenseNoticesAction();
	}

	function mountLicenseNoticesAction(): void {
		const revealAction = root.querySelector<HTMLButtonElement>(
			"[data-license-notices-reveal]",
		);

		revealAction?.addEventListener("click", () => {
			revealAction.disabled = true;
			void licenseNoticesRevealer()
				.then(() => {
					toastController.show({
						title: "许可证目录已打开",
						message: "已定位分发声明，完整授权文本位于同一目录。",
						tone: "success",
					});
				})
				.catch(() => {
					toastController.show({
						title: "无法打开许可证目录",
						message: "请重新安装应用，或从发布包中查看许可证文件。",
						tone: "neutral",
					});
				})
				.finally(() => {
					revealAction.disabled = false;
				});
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
					title: "无法复制诊断报告",
					message: "当前环境不可用剪贴板写入。",
					tone: "neutral",
				});
				return;
			}

			const provider = aiFailureDiagnosticsProvider
				?? (() => createDefaultAiFailureDiagnosticsProvider(preferencesStorage));
			const aiFailureDiagnosticsPromise = provider().then((diagnostics) => [
				...diagnostics,
			]);

			void aiFailureDiagnosticsPromise
				.then((aiFailureDiagnostics) =>
					createConsoleDiagnosticReportCopy("console", {
						aiConnectionDiagnostic:
							aiSettingsState.getSnapshot().aiConnectionDiagnostic,
						aiFailureDiagnostics,
						savedConfigurationDiagnostics: createSavedAiConfigurationDiagnostics({
							aiConfigurations: aiSettingsStore.getConfigurations(),
							aiCredentialStore,
						}),
					}),
				)
				.then((diagnostic) => clipboard.writeText(diagnostic))
				.then(() => {
					toastController.show({
						title: "诊断报告已复制",
						message: "已将脱敏报告复制到剪贴板。",
						tone: "success",
					});
				})
				.catch(() => {
					toastController.show({
						title: "诊断报告复制失败",
						message: "诊断报告生成或剪贴板写入失败。",
						tone: "neutral",
					});
				});
		});
	}

	syncActionEditorPageForSection(surfaceState.getSnapshot().activeSection);
	syncMarkup();

	const consoleNavigationRequestUnlisten = hasTauriRuntime()
		? import("@tauri-apps/api/webviewWindow")
				.then(({ WebviewWindow }) =>
					WebviewWindow.getCurrent().listen<PetConsoleNavigateEventPayload>(
						PET_CONSOLE_NAVIGATE_EVENT,
						(event) => {
							const section = event.payload?.section;

							if (
								!isPetConsoleSection(section) ||
								section === surfaceState.getSnapshot().activeSection
							) {
								return;
							}

							surfaceState.setActiveSection(section);
							surfaceState.setOpenGalleryMenuId(null);
							surfaceState.setOpenSuiteMenuId(null);
							surfaceState.setPendingDeleteSuiteId(null);
							actionEditorPanelState.openActionGroupMenuId = null;
							actionEditorPanelState.openMaterialMenuId = null;
							actionEditorPanelState.activeTriggerToken = null;
							actionEditorPanelState.returnToBlueprint =
								isActionAuthoringChildSection(section);
							resetActionEditorPickerState(actionEditorPanelState);
							syncActionEditorPageForSection(section);
							syncMarkup();
						},
					),
				)
				.catch(() => null)
		: Promise.resolve(null);

	// 跨窗口 preferences 同步由 repository service 的 revision 订阅承接；
	// 本层不再监听 legacy PREFERENCES_KEY storage 事件。

	return () => {
		windowShell.destroy();
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();
		void consoleNavigationRequestUnlisten.then((unlisten) => {
			unlisten?.();
		});
		unsubscribePreferences();
		preferencesRepositoryService.unmount();
		cleanupPersistenceErrors();
		toastController.destroy();
	};
}
