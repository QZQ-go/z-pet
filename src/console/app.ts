import { PetDiscovery } from "./pet-discovery";
import { createPetHubClient, type PetHubClient } from "./pet-hub-client";
import type { CompanionMemoryClient } from "../assistant/companion-memory";
import type { AiCredentialStore } from "../ai/ai-credential-store";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import {
	createBrowserLocalAiPersistenceOutcome,
	type AiPersistenceBootstrapHandle,
	type AiPersistenceDegraded,
	type AiPersistenceReady,
} from "../ai/ai-persistence-bootstrap";
import {
	createMemoryAiSettingsStore,
	type AiSettingsStore,
} from "../ai/ai-settings-store";
import {
	createConversationStoreFromPetChatHistoryStore,
} from "../chat/conversation-history-store-adapter";
import type { AiFailureDiagnosticSummary } from "../chat/conversation-store";
import {
	createStoragePetChatHistoryStore,
} from "../chat/pet-chat-history-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	type InstalledAssetStoreIndex,
} from "../asset-store/pet-installed-asset-store";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import {
	createTauriSpaceAdminClient,
	type AssistantSpaceAdminClient,
} from "../assistant/assistant-space-client";
import type { PetSkillRegistryClient } from "../skills/pet-skill-registry-client";
import {
	createConsoleSpaceManagementState,
	mountSpaceManagementInteractions,
} from "./space-management";
import { openPetAssistantSpaceWindow } from "../shell/pet-assistant-space-window";
import { createPetConsoleToastController } from "./pet-console-toast";
import { mountPetTheme } from "../pet-theme";
import { isBuiltinPetSuiteId } from "../state/pet-preferences";
import { bootstrapPetPreferences } from "../state/pet-preferences-bootstrap";
import type { PetSuiteHandoffHooks } from "../state/pet-preferences-service-operations";
import { createBrowserSandboxPreferencesRepository } from "../state/pet-preferences-browser-sandbox-repository";
import { renderConsoleMarkup } from "./app-rendering";
import { createConsoleRenderModel } from "./app-render-model";
import { createConsoleSectionInteractionMountOptions } from "./app-section-interaction-context";
import { createConsoleAiSettingsState } from "./ai-settings-state";
import { captureAiOverviewUiPosition, restoreAiOverviewUiPosition } from "./ai-settings-model-overview-interactions";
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
import { isPetConsoleSection, type PetConsoleSection } from "./section-contract";
import {
	createDefaultSuitePackageExporter,
	createDefaultSuitePackageImporter,
	type PetSuitePackageExporter,
	type PetSuitePackageImporter,
} from "./suite-package-actions";
import {
	createConsoleDiagnosticReport,
} from "../diagnostics/local-diagnostics-report";
import {
	saveDiagnosticReportFile,
	type SaveDiagnosticReportResult,
} from "../diagnostics/diagnostic-report-export";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
	acknowledgePreviousRunNotice,
	readPreviousRunNotice,
} from "../diagnostics/diagnostic-report-export";
import { createSavedAiConfigurationDiagnostics } from "./ai-settings";
import { createDefaultAiFirstRunSetupRecordStore } from "../ai/ai-first-run-setup-persistence";
import { hasAddedAiChatModel } from "../ai/ai-first-run-setup";
import packageMetadata from "../../package.json";
import {
	createAppUpdateService,
	type AppUpdateService,
} from "../update/app-update-service";
import { syncAppUpdateSettingsMarkup } from "./app-update-settings";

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
	/** 测试显式注入（ready 前提下的 store）；生产路径改传 aiPersistenceBootstrap。 */
	aiSettingsStore?: AiSettingsStore;
	aiCredentialStore?: AiCredentialStore;
	/**
	 * 生产 AI 持久化 bootstrap（ZP-2026-0084）：ready 提供 canonical stores，
	 * degraded 渲染只读失败表面并支持重试 / 晚到恢复。未注入 stores 且未
	 * 注入 storage 时必传；缺省时 AI 设置按降级只读处理，不回退内存实现。
	 */
	aiPersistenceBootstrap?: AiPersistenceBootstrapHandle;
	aiConnectionTester?: PetConsoleAiConnectionTester;
	aiModelDiscoverer?: PetConsoleAiModelDiscoverer;
	aiModelCatalogLoader?: import("../ai/ai-tauri-model-catalog-runner").AiModelCatalogRunner;
	aiFailureDiagnosticsProvider?: () => Promise<readonly AiFailureDiagnosticSummary[]>;
	diagnosticReportSaver?: (reportJson: string) => Promise<SaveDiagnosticReportResult>;
	bundledGalleryItems?: readonly BundledSystemGalleryItem[];
	petHubClient?: PetHubClient;
	suitePackageExporter?: PetSuitePackageExporter;
	suitePackageImporter?: PetSuitePackageImporter;
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	installedAssetRegistry?: InstalledAssetRegistry;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
	memoryClient?: CompanionMemoryClient | null;
	licenseNoticesRevealer?: () => Promise<void>;
	appUpdateService?: AppUpdateService;
	/** 空间管理客户端；桌面默认走原生，smoke / 测试可注入隔离实现。 */
	spaceAdminClient?: AssistantSpaceAdminClient;
	/** 原生套组切换交接边界；可注入确定性 hook 验证确认与重试流程。 */
	suiteHandoff?: PetSuiteHandoffHooks;
	/** Skill 注册表客户端；桌面默认走原生，smoke / 测试可注入隔离实现。 */
	skillRegistryClient?: PetSkillRegistryClient | null;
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
		return tauriInvoke<AiFailureDiagnosticSummary[]>(
			"diagnostics_get_ai_failure_summaries",
		);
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
		aiCredentialStore: aiCredentialStoreOption,
		aiPersistenceBootstrap,
		aiConnectionTester: aiConnectionTesterOption,
		aiModelDiscoverer: aiModelDiscovererOption,
		aiModelCatalogLoader: aiModelCatalogLoaderOption,
		aiFailureDiagnosticsProvider,
		diagnosticReportSaver = (json) => saveDiagnosticReportFile(json),
		bundledGalleryItems = [],
		petHubClient,
		suitePackageExporter = createDefaultSuitePackageExporter(),
		suitePackageImporter = createDefaultSuitePackageImporter(),
		installedAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
		installedAssetRegistry,
		suiteHandoff,
		appDataAssetStoreDriver,
		memoryClient,
		licenseNoticesRevealer = revealBundledLicenseNotices,
		appUpdateService: appUpdateServiceOption,
		spaceAdminClient: spaceAdminClientOption,
		skillRegistryClient,
	}: MountPetConsoleAppOptions,
): Promise<() => void> {
	const url = new URL(window.location.href);
	const preferencesStorage = resolveConsolePreferencesStorage(storage);
	const appUpdateService = appUpdateServiceOption ?? createAppUpdateService({
		currentVersion: packageMetadata.version,
	});

	// preferences bootstrap：注入 storage（测试/浏览器开发）走 browser sandbox，
	// 否则 Tauri AppLocalData canonical（legacy localStorage 不再自动采集，ZP-2026-0070）。
	const injectedRepository = storage
		? createBrowserSandboxPreferencesRepository({
				storage: preferencesStorage as Pick<
					Storage,
					"getItem" | "setItem" | "removeItem"
				>,
			})
		: undefined;
	const bootstrap = await bootstrapPetPreferences({
		...(injectedRepository ? { repository: injectedRepository } : {}),
		installedAssetRegistry,
		suiteHandoff,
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

	const unmountPetTheme = mountPetTheme(preferencesRepositoryService);

	// AI 持久化解析（ZP-2026-0084）：
	// 1. 显式注入 stores（测试）→ 直接使用；
	// 2. 注入 storage（浏览器 demo / 测试）→ 显式 browser-local，不是桌面事实源；
	// 3. 生产 bootstrap handle → canonical ready / degraded；
	// 4. 其余情况（调用方缺参）→ AI 设置只读降级，绝不隐式回退内存实现。
	let aiSettingsStore: AiSettingsStore | undefined;
	let aiCredentialStore: AiCredentialStore | undefined;
	let aiPersistenceFailureReason: string | undefined;
	let aiPersistenceRetryState: "pending" | "failed" | "timeout" | undefined;
	let lastAiPersistenceFailureSignature: string | undefined;
	let aiWiring: ReturnType<typeof resolveConsoleAiSettingsWiring> | undefined;
	let consoleDisposed = false;
	let aiSettingsMounted = false;
	let aiSettingsRenderQueued = false;
	let unsubscribeAiSettings: (() => void) | undefined;
	function recordAiPersistenceDegraded(outcome: AiPersistenceDegraded): void {
		const signature = `${outcome.reason}:${outcome.failureSource ?? ""}:${outcome.failureStage ?? ""}`;
		if (signature === lastAiPersistenceFailureSignature) return;
		lastAiPersistenceFailureSignature = signature;
		recordRendererDiagnostic({
			surface: "console",
			category: "ai-persistence-bootstrap-degraded",
			severity: "warn",
			message: "console AI persistence bootstrap degraded; AI settings stay read-only",
			payload: {
				reason: outcome.reason,
				failureSource: outcome.failureSource ?? "unknown",
				failureStage: outcome.failureStage ?? "unknown",
			},
		});
	}
	function subscribeAiSettings(store: AiSettingsStore): void {
		unsubscribeAiSettings?.();
		unsubscribeAiSettings = store.subscribe?.(() => {
			if (!aiSettingsMounted || consoleDisposed || aiSettingsRenderQueued) return;
			aiSettingsRenderQueued = true;
			queueMicrotask(() => {
				aiSettingsRenderQueued = false;
				if (consoleDisposed || aiSettingsStore !== store || surfaceState.getSnapshot().activeSection !== "ai") return;
				// Store notifications must not discard transient form inputs, especially an unsaved Key.
				const dialog = root.querySelector<HTMLElement>("[data-ai-settings-form]");
				const controls = Array.from(dialog?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input[id], textarea[id], select[id]") ?? []);
				const values = controls.map((control) => ({ id: control.id, value: control.value,
					checked: control instanceof HTMLInputElement ? control.checked : undefined }));
				const active = root.ownerDocument.activeElement;
				const focusedId = active instanceof HTMLElement && dialog?.contains(active) ? active.id : undefined;
				const selection = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
					? { start: active.selectionStart, end: active.selectionEnd } : undefined;
				const body = dialog?.querySelector<HTMLElement>(".pet-ai-config-dialog__body");
				const scrollTop = body?.scrollTop ?? 0;
				syncMarkup();
				const nextDialog = root.querySelector<HTMLElement>("[data-ai-settings-form]");
				for (const value of values) {
					const control = Array.from(nextDialog?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input[id], textarea[id], select[id]") ?? []).find((candidate) => candidate.id === value.id);
					if (!control) continue;
					control.value = value.value;
					if (control instanceof HTMLInputElement && value.checked !== undefined) control.checked = value.checked;
					if (control.hasAttribute("data-ai-credential-input")) control.dispatchEvent(new Event("input", { bubbles: true }));
				}
				const nextBody = nextDialog?.querySelector<HTMLElement>(".pet-ai-config-dialog__body");
				if (nextBody) nextBody.scrollTop = scrollTop;
				const nextFocus = Array.from(nextDialog?.querySelectorAll<HTMLElement>("[id]") ?? []).find((candidate) => candidate.id === focusedId);
				nextFocus?.focus({ preventScroll: true });
				if ((nextFocus instanceof HTMLInputElement || nextFocus instanceof HTMLTextAreaElement) && selection?.start != null) {
					nextFocus.setSelectionRange(selection.start, selection.end ?? selection.start);
				}
			});
		});
	}
	const aiFirstRunSetupRecordStore = await createDefaultAiFirstRunSetupRecordStore({
		browserStorage: preferencesStorage,
	});

	/**
	 * ZP-2026-0139：进入 AI 设置页时重读设置文件，让外部写入（Agent 脚本或手工编辑）
	 * 无需重启即可出现在页面上。best-effort：重读失败保留当前内存态，由后续写入路径兜底。
	 */
	function refreshAiSettingsOnActivation(section: PetConsoleSection): void {
		if (section !== "ai") return;
		void Promise.resolve(aiSettingsStore?.refresh?.()).catch(() => undefined);
	}

	function applyReadyAiPersistence(ready: {
		aiSettingsStore: AiSettingsStore;
		aiCredentialStore: AiCredentialStore;
	}): void {
		aiSettingsStore = ready.aiSettingsStore;
		subscribeAiSettings(ready.aiSettingsStore);
		aiCredentialStore = ready.aiCredentialStore;
		aiPersistenceFailureReason = undefined;
		aiWiring = resolveConsoleAiSettingsWiring({
			aiSettingsStore: ready.aiSettingsStore,
			aiCredentialStore: ready.aiCredentialStore,
			aiConnectionTester: aiConnectionTesterOption,
			aiModelDiscoverer: aiModelDiscovererOption,
			aiModelCatalogLoader: aiModelCatalogLoaderOption,
			});
	}

	if (aiSettingsStoreOption && aiCredentialStoreOption) {
		applyReadyAiPersistence({
			aiSettingsStore: aiSettingsStoreOption,
			aiCredentialStore: aiCredentialStoreOption,
		});
	} else if (storage && !aiPersistenceBootstrap) {
		// 注入 storage = 浏览器 demo / 测试语义：缺省的 store 显式取
		// browser-local（易失，非桌面事实源），已注入的 store 保持不变。
		const browserLocal = createBrowserLocalAiPersistenceOutcome(preferencesStorage);
		applyReadyAiPersistence({
			aiSettingsStore: aiSettingsStoreOption ?? browserLocal.aiSettingsStore,
			aiCredentialStore: aiCredentialStoreOption ?? browserLocal.aiCredentialStore,
		});
	} else {
		const outcome = aiPersistenceBootstrap?.getOutcome();
		if (outcome?.status === "ready") {
			applyReadyAiPersistence(outcome);
		} else {
			aiPersistenceFailureReason =
				outcome?.status === "degraded" ? outcome.reason : "load-failed";
			if (outcome?.status === "degraded") recordAiPersistenceDegraded(outcome);
		}
	}

	const consoleMarkupHost = document.createElement("div");
	const consoleToastHost = document.createElement("div");
	consoleMarkupHost.dataset.consoleMarkupHost = "true";
	consoleToastHost.dataset.consoleToastHost = "true";
	root.replaceChildren(consoleMarkupHost, consoleToastHost);
	const toastController = createPetConsoleToastController(consoleToastHost);
	const spaceAdminClient = spaceAdminClientOption
		?? (hasTauriRuntime() ? createTauriSpaceAdminClient() : undefined);
	const petDiscovery = new PetDiscovery(petHubClient ?? (hasTauriRuntime() ? createPetHubClient() : undefined));
	const spaceManagementState = createConsoleSpaceManagementState();
	let refreshSpaceManagement: (() => void) | undefined;
	let spaceManagementBinding: AbortController | undefined;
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
		installedAssetRegistry,
	});
	// degraded 时用默认空快照建状态：AI 面板只渲染失败表面，不消费该状态。
	let aiSettingsState = createConsoleAiSettingsState(
		aiSettingsStore?.getSnapshot() ?? createMemoryAiSettingsStore().getSnapshot(),
	);
	let pendingAiFirstRunSetup = url.searchParams.get("aiSetup") === "first-run";
	type AiSetupNavigation = Pick<PetConsoleNavigateEventPayload, "aiSetup" | "aiConfigurationId">;
	let pendingAiSetupNavigation: AiSetupNavigation | undefined;
	const initialAiSetup = url.searchParams.get("aiSetup");
	if (initialSection === "ai" && (initialAiSetup === "add-model" || initialAiSetup === "edit-service")) {
		pendingAiSetupNavigation = { aiSetup: initialAiSetup, aiConfigurationId: url.searchParams.get("aiConfigurationId") ?? undefined };
	}
	function openAiFirstRunModelSetup(): void {
		if (!aiSettingsStore || hasAddedAiChatModel(aiSettingsStore)
			|| aiSettingsState.getSnapshot().aiSettingsFormMode !== "closed") return;
		// Retain the origin for the deferred-on-close behavior; the editor is the only visible setup flow.
		aiSettingsState.setAiFirstRunSetupView("landing");
		aiSettingsState.setAiSettingsFormMode("create");
	}
	if (pendingAiFirstRunSetup && aiSettingsStore) {
		openAiFirstRunModelSetup();
		pendingAiFirstRunSetup = false;
	}
	/** 晚到 ready / 手动重试成功后重建 AI wiring 与状态并刷新。 */
	function restoreAiPersistence(ready: AiPersistenceReady): void {
		if (aiSettingsStore === ready.aiSettingsStore) {
			return;
		}
		applyReadyAiPersistence(ready);
		aiPersistenceRetryState = undefined;
		lastAiPersistenceFailureSignature = undefined;
		aiSettingsState = createConsoleAiSettingsState(ready.aiSettingsStore.getSnapshot());
		if (pendingAiFirstRunSetup) {
			openAiFirstRunModelSetup();
			pendingAiFirstRunSetup = false;
		}
		recordRendererDiagnostic({
			surface: "console",
			category: "ai-persistence-bootstrap-recovered",
			severity: "info",
			message: "console AI persistence became ready; AI settings re-enabled",
			payload: { origin: ready.origin },
		});
		syncMarkup();
	}

	const unsubscribeAiPersistence = aiPersistenceBootstrap?.subscribe((outcome) => {
		if (outcome.status === "ready") {
			restoreAiPersistence(outcome);
		} else {
			recordAiPersistenceDegraded(outcome);
			const reasonChanged = aiPersistenceFailureReason !== outcome.reason;
			aiPersistenceFailureReason = outcome.reason;
			if (aiSettingsStore) {
				// 重试后仍失败：回到只读失败表面。
				unsubscribeAiSettings?.();
				aiSettingsStore = undefined;
				aiCredentialStore = undefined;
				aiWiring = undefined;
			}
			if (reasonChanged && aiSettingsMounted && surfaceState.getSnapshot().activeSection === "ai") syncMarkup();
		}
	});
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
			const switched = preferencesState.getPreferences().suiteLibrary.activeSuiteId !== nextPreferences.suiteLibrary.activeSuiteId;
			preferencesState.syncSnapshot(nextPreferences);
			if (switched) {
				Object.assign(actionEditorPanelState, createDefaultActionEditorPanelState());
				surfaceState.setGalleryMediaFilter("all");
				surfaceState.setGallerySourceFilter("all");
				surfaceState.setGalleryUsageFilter("all");
				surfaceState.setGallerySearchQuery("");
			}

			// The suite panel restores focus after its own change. Other panels must drop
			// stale editing controls immediately if another window changes the active pet.
			const refreshAfterSwitch = switched && surfaceState.getSnapshot().activeSection !== "suite";
			if (!refreshAfterSwitch && preferencesState.isApplyingLocalPreferenceWrite()) {
				return;
			}

			syncMarkup();
			refreshSpaceManagement?.();
		},
	);

	function spaceManagementSignal(): AbortSignal {
		spaceManagementBinding?.abort();
		spaceManagementBinding = new AbortController();
		return spaceManagementBinding.signal;
	}

	function renderCurrentConsoleMarkup(): string {
		if (hasAddedAiChatModel(aiSettingsStore)) {
			aiSettingsState.setAiFirstRunSetupView(null);
		}
		// 直接打开内部编辑地址或在编辑中切回内置桌宠时，统一回到可试演的蓝图。
		if (isActionAuthoringChildSection(surfaceState.getSnapshot().activeSection) &&
			isBuiltinPetSuiteId(preferencesState.getPreferences().suiteLibrary.activeSuiteId)) {
			surfaceState.setActiveSection("blueprint");
		}
		// 管理面属于套组页；离开时关闭，避免其他 section 挂着一个失效的模态窗口。
		const section = surfaceState.getSnapshot().activeSection;
		if (section !== "suite") petDiscovery.leave();
		if (section !== "suite" && spaceManagementState.getSnapshot().open) {
			spaceManagementState.close();
		}
		windowShell.setSection(section);
		return renderConsoleMarkup({
			windowShell: windowShell.getSnapshot(),
			...createConsoleRenderModel({
				preferencesState,
				aiSettingsState,
				surfaceState,
				spaceManagementState,
				spaceManagementAvailable: Boolean(spaceAdminClient),
				actionEditorPanelState,
				aiSettingsStore,
				aiCredentialStore,
				aiPersistenceFailureReason,
				bundledGalleryItems,
				installedAssetStoreIndex,
				installedAssetRegistry,
				appUpdateService,
			}),
		});
	}

	function syncMarkup(): void {
		if (consoleDisposed) return;
		refreshSpaceManagement = undefined;
		const aiOverviewPosition = captureAiOverviewUiPosition(root);
		const navigationHadFocus = root.contains(document.activeElement) && document.activeElement?.closest("[data-console-nav], [data-console-current-suite]");
		const retryHadFocus = root.contains(document.activeElement) && document.activeElement?.hasAttribute("data-ai-persistence-retry");
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();
		spaceManagementBinding?.abort();

		consoleMarkupHost.innerHTML = renderCurrentConsoleMarkup();
		windowShell.syncAfterRender();
		syncAiPersistenceRetryFeedback();
		if (navigationHadFocus) {
			const heading = root.querySelector<HTMLElement>("[data-console-workspace-header] h1");
			const tab = root.querySelector<HTMLElement>("[data-hub-tab][aria-selected=true]");
			heading?.setAttribute("tabindex", "-1");
			(tab ?? heading)?.focus({ preventScroll: true });
		}
		actionEditorOncePreviewLifecycle.arm();

		mountConsoleNavigation({
			root,
			getActiveSection: () => surfaceState.getSnapshot().activeSection,
			setActiveSection: (section: PetConsoleSection) => {
				surfaceState.setActiveSection(section);
				refreshAiSettingsOnActivation(section);
			},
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
				installedAssetStoreIndex,
				appDataAssetStoreDriver,
				memoryClient,
				preferencesService,
				preferencesRepositoryService,
				preferencesStorage,
				preferencesState,
				aiSettingsStore,
				aiCredentialStore,
				aiConnectionTester: aiWiring?.aiConnectionTester,
				aiModelDiscoverer: aiWiring?.aiModelDiscoverer,
				aiModelCatalogLoader: aiWiring?.aiModelCatalogLoader,
				aiPersistenceFailure:
					aiPersistenceBootstrap && aiPersistenceFailureReason
						? {
							reason: aiPersistenceFailureReason,
							retry: () => { void retryAiPersistence(); },
						}
						: undefined,
				aiFirstRunSetupRecordStore,
				aiSettingsState,
				surfaceState,
				actionEditorPanelState,
				petDiscovery,
				suitePackageExporter,
				suitePackageImporter,
				syncMarkup,
				actionEditorOncePreviewLifecycle,
				toastController,
				spaceAdminClient,
				skillRegistryClient,
				refreshSpaceManagement: () => refreshSpaceManagement?.(),
			}),
		);

		refreshSpaceManagement = mountSpaceManagementInteractions({
			root,
			signal: spaceManagementSignal(),
			controller: spaceManagementState,
			client: spaceAdminClient,
			syncMarkup,
			toastController,
			openSpace: openPetAssistantSpaceWindow,
			copyText: (text) => {
				const clipboard = navigator.clipboard;
				if (!clipboard?.writeText) return Promise.reject(new Error("clipboard-unavailable"));
				return clipboard.writeText(text);
			},
		});

		mountLocalDiagnosticExportAction();
		restoreAiOverviewUiPosition(root, aiOverviewPosition);
		if (retryHadFocus && !root.querySelector('[role="dialog"]')) {
			root.querySelector<HTMLElement>("[data-ai-persistence-retry], [data-ai-add-model]")?.focus({ preventScroll: true });
		}
		mountLicenseNoticesAction();
		mountAppUpdateActions();
		if (pendingAiSetupNavigation && aiSettingsStore && surfaceState.getSnapshot().activeSection === "ai") {
			const { aiSetup, aiConfigurationId } = pendingAiSetupNavigation;
			pendingAiSetupNavigation = undefined;
			if (aiSettingsState.getSnapshot().aiSettingsFormMode === "closed") {
				const action = aiSetup === "add-model"
					? root.querySelector<HTMLButtonElement>("[data-ai-add-model]")
					: Array.from(root.querySelectorAll<HTMLButtonElement>("[data-ai-service-chip]"))
						.find((button) => button.dataset.aiConfigurationEdit === aiConfigurationId);
				action?.click();
			}
		}
	}

	function syncAiPersistenceRetryFeedback(): void {
		const retry = root.querySelector<HTMLButtonElement>("[data-ai-persistence-retry]");
		const detail = root.querySelector<HTMLElement>("[data-ai-persistence-default-detail]");
		const status = root.querySelector<HTMLElement>("[data-ai-persistence-retry-status]");
		if (!retry || !detail || !status) return;
		const pending = aiPersistenceRetryState === "pending";
		retry.setAttribute("aria-disabled", String(pending));
		retry.setAttribute("aria-busy", String(pending));
		detail.hidden = aiPersistenceRetryState !== undefined;
		switch (aiPersistenceRetryState) {
			case "pending":
				status.textContent = "正在重新加载本机 AI 配置…";
				break;
			case "failed":
				status.textContent = "重试后仍无法读取本机 AI 配置。可在「高级」中导出诊断报告。";
				break;
			case "timeout":
				status.textContent = "重试超时。读取成功后会自动恢复。";
				break;
			default:
				status.textContent = "";
		}
	}

	async function retryAiPersistence(): Promise<void> {
		if (!aiPersistenceBootstrap || aiPersistenceRetryState === "pending") return;
		aiPersistenceRetryState = "pending";
		syncAiPersistenceRetryFeedback();
		const outcome = await aiPersistenceBootstrap.retry();
		if (consoleDisposed) return;
		if (outcome.status === "degraded") {
			aiPersistenceRetryState = outcome.reason === "timeout" ? "timeout" : "failed";
			recordRendererDiagnostic({
				surface: "console",
				category: "ai-persistence-bootstrap-retry",
				severity: "warn",
				message: "console AI persistence retry did not become ready",
				payload: {
					reason: outcome.reason,
					failureSource: outcome.failureSource ?? "unknown",
					failureStage: outcome.failureStage ?? "unknown",
				},
			});
		}
		syncAiPersistenceRetryFeedback();
	}

	let appUpdateActionsBinding: AbortController | undefined;

	function mountAppUpdateActions(): void {
		// 可重复调用：原位刷新只替换动作按钮节点，重新绑定前先撤销旧监听，
		// 避免自动检查开关被叠加绑定。
		appUpdateActionsBinding?.abort();
		const controller = new AbortController();
		appUpdateActionsBinding = controller;
		const { signal } = controller;
		const checkAction = root.querySelector<HTMLButtonElement>("[data-app-update-check]");
		const downloadAction = root.querySelector<HTMLButtonElement>("[data-app-update-download]");
		const installAction = root.querySelector<HTMLButtonElement>("[data-app-update-install]");
		const autoCheckAction = root.querySelector<HTMLButtonElement>("[data-app-update-auto-check]");
		checkAction?.addEventListener("click", () => { void appUpdateService.checkForUpdates({ force: true }); }, { signal });
		downloadAction?.addEventListener("click", () => { void appUpdateService.downloadUpdate(); }, { signal });
		installAction?.addEventListener("click", () => { void appUpdateService.installUpdate(); }, { signal });
		autoCheckAction?.addEventListener("click", () => {
			const enabled = autoCheckAction.getAttribute("aria-checked") !== "true";
			appUpdateService.setAutoCheckEnabled(enabled);
		}, { signal });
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

	function mountLocalDiagnosticExportAction(): void {
		const exportAction = root.querySelector<HTMLButtonElement>(
			"[data-local-diagnostic-export]",
		);
		let exporting = false;

		const buildReport = async (): Promise<string> => {
			const provider = aiFailureDiagnosticsProvider
				?? (() => createDefaultAiFailureDiagnosticsProvider(preferencesStorage));
			let aiFailureDiagnostics: readonly AiFailureDiagnosticSummary[] = [];
			let aiFailureDiagnosticsStatus: "ok" | "unavailable" = "ok";
			try {
				aiFailureDiagnostics = await provider();
			} catch {
				aiFailureDiagnosticsStatus = "unavailable";
			}

			return createConsoleDiagnosticReport("console", {
				aiConnectionDiagnostic:
					aiSettingsState.getSnapshot().aiConnectionDiagnostic,
				aiFailureDiagnostics: [...aiFailureDiagnostics],
				aiFailureDiagnosticsStatus,
				savedConfigurationDiagnostics: (() => {
					try {
						return createSavedAiConfigurationDiagnostics({
							aiConfigurations: aiSettingsStore?.getConfigurations() ?? [],
							aiCredentialStore: aiCredentialStore ?? {
								getCredential: () => undefined,
								setCredential: () => undefined,
								deleteCredential: () => undefined,
								getCredentialStatus: () => ({ status: "missing" }),
								getSnapshot: () => ({}),
							},
						});
					} catch {
						return {
							status: "unavailable" as const,
							items: [],
							notes: ["已保存连接摘要不可用。"],
						};
					}
				})(),
			});
		};

		if (exportAction) {
			exportAction.addEventListener("click", () => {
				if (exporting) return;
				exporting = true;
				exportAction.disabled = true;
				void (async () => {
					try {
						const reportJson = await buildReport();
						const result = await diagnosticReportSaver(reportJson);
						if (result.status === "cancelled") return;
						if (
							result.status === "failed" &&
							result.reason === "save-dialog-unavailable" &&
							!hasTauriRuntime()
						) {
							toastController.show({
								title: "系统保存不可用",
								message: "当前环境无法使用系统保存对话框。请在桌面应用中导出。",
								tone: "neutral",
							});
							return;
						}
						if (result.status === "saved") {
							toastController.show({
								title: "诊断报告已导出",
								message: "文件已保存到所选位置。",
								tone: "success",
							});
							return;
						}
						throw new Error("diagnostic-report-save-failed");
					} catch {
						toastController.show({
							title: "诊断报告导出失败",
							message: "无法生成或保存报告，请重试。",
							tone: "neutral",
						});
					} finally {
						exporting = false;
						exportAction.disabled = false;
					}
				})();
			});
		}

		// 上次异常运行的非阻断提醒：诊断报告行内一行文案，按上次 runId
		// 去重，不在每个窗口重复出现（ZP-2026-0162 §6.3）。
		const noticeLine = root.querySelector<HTMLElement>(
			"[data-previous-run-notice]",
		);
		if (noticeLine) {
			void readPreviousRunNotice().then((notice) => {
				if (!notice || consoleDisposed) return;
				noticeLine.textContent =
					notice.classification === "panic-evidence"
						? "上次运行记录到 panic 并未正常退出；详情见导出的诊断报告。"
						: "上次未正常关闭，原因未确定；详情见导出的诊断报告。";
				noticeLine.hidden = false;
				acknowledgePreviousRunNotice(notice);
			});
		}
	}

	syncActionEditorPageForSection(surfaceState.getSnapshot().activeSection);
	// 更新快照是后台推送：整页 syncMarkup() 会替换主滚动域和已挂载交互，
	// 让“检查更新”把页面打回顶部、下载期间每块进度都清空滚动位置，
	// 还会丢掉未保存草稿（ZP-2026-0112 验收缺陷）。这里只在“关于”可见时
	// 原位刷新更新的两行；其他页面不渲染，切换页面时按当前快照重新渲染。
	const unsubscribeAppUpdate = appUpdateService.subscribe(() => {
		if (consoleDisposed) return;
		if (surfaceState.getSnapshot().activeSection !== "advanced") return;
		if (!syncAppUpdateSettingsMarkup(root, appUpdateService.getSnapshot())) return;
		mountAppUpdateActions();
	});
	appUpdateService.start();
	aiSettingsMounted = true;
	syncMarkup();

	const consoleNavigationRequestUnlisten = hasTauriRuntime()
		? import("@tauri-apps/api/webviewWindow")
				.then(({ WebviewWindow }) =>
					WebviewWindow.getCurrent().listen<PetConsoleNavigateEventPayload>(
						PET_CONSOLE_NAVIGATE_EVENT,
						(event) => {
							const section = event.payload?.section;

							if (
								!isPetConsoleSection(section)
							) {
								return;
							}
							const sectionChanged = section !== surfaceState.getSnapshot().activeSection;
							if (event.payload?.aiSetup === "first-run" && section === "ai") {
								if (aiSettingsStore) openAiFirstRunModelSetup();
								else pendingAiFirstRunSetup = true;
							}
							if (section === "ai" && (event.payload.aiSetup === "add-model" || event.payload.aiSetup === "edit-service")) {
								pendingAiSetupNavigation = event.payload;
							}
							if (!sectionChanged && !event.payload.aiSetup) {
								return;
							}

							surfaceState.setActiveSection(section);
							refreshAiSettingsOnActivation(section);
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
		consoleDisposed = true;
		refreshSpaceManagement = undefined;
		unsubscribeAiSettings?.();
		spaceManagementBinding?.abort();
		windowShell.destroy();
		cleanupMountedConsoleSectionInteractions(mountedSectionInteractions);
		actionEditorOncePreviewLifecycle.clear();
		void consoleNavigationRequestUnlisten.then((unlisten) => {
			unlisten?.();
		});
		unsubscribeAiPersistence?.();
		unsubscribePreferences();
		unsubscribeAppUpdate();
		appUpdateActionsBinding?.abort();
		appUpdateService.dispose();
		unmountPetTheme();
		preferencesRepositoryService.unmount();
		cleanupPersistenceErrors();
		toastController.destroy();
	};
}
