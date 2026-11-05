import type { PetConsoleToastController } from "./pet-console-toast";
import type {
	AssistantSpaceAdminClient,
	SuiteSpaceProbe,
	SuiteSpaceProbeState,
} from "../assistant/assistant-space-client";
import { openPetAssistantSpaceWindow } from "../shell/pet-assistant-space-window";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	type AppDataAssetStoreDriver,
	refreshInstalledAssetRegistry,
	resolveInstalledAssetRegistryRefreshDriver,
} from "../asset-store/pet-app-data-asset-store";
import type { PetPreferences, PetSuite } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { ImportedPetSuitePackageSummary } from "../suite/pet-suite-package-import";
import { canShowSuiteDeleteAction, resolveActivePetSuite } from "./panels";
import { clearFloatingMenuPosition, positionFloatingMenu } from "./floating-menu";
import { projectPetSuitePolicy } from "../state/pet-preferences";
import {
	isInstallJobTerminal,
	type InstallJobSummary,
} from "../suite/pet-install-job-client";
import type {
	PetSuitePackageImportFailureReason,
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";

interface SuitePackageImportCopy {
	failedTitle: string;
	failedMessage: string;
	failedOpenMessage: string;
	failedArchiveMessage: string;
	failedRequiredAppearanceMessage: string;
	failedLegacyPackageVersionMessage?: string;
	pendingActionLabel: string;
	duplicateTitle: string;
	duplicateMessage: string;
	duplicateMessageWithSummary: (
		summary: ImportedPetSuitePackageSummary | undefined,
	) => string;
	successTitle: string;
	successMessage: string;
	successMessageWithSuiteName: (
		suiteName: string,
		summary: ImportedPetSuitePackageSummary | undefined,
	) => string;
}

export interface MountSuitePanelInteractionsOptions {
	root: HTMLElement;
	signal: AbortSignal;
	addDefaultAction: HTMLButtonElement;
	importAction: HTMLButtonElement;
	toolbarMenuTrigger: HTMLButtonElement;
	toolbarMenu: HTMLElement;
	switchActions: HTMLButtonElement[];
	suiteMenuTriggers: HTMLButtonElement[];
	suiteMenus: HTMLElement[];
	suiteMenuActions: HTMLButtonElement[];
	deleteCancelActions: HTMLElement[];
	deleteConfirmAction: HTMLButtonElement | null;
	deleteDialog: HTMLElement | null;
	preferencesService: PetPreferencesOperations;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	getOpenSuiteMenuId: () => string | null;
	setOpenSuiteMenuId: (menuId: string | null) => void;
	getPendingDeleteSuiteId: () => string | null;
	setPendingDeleteSuiteId: (suiteId: string | null) => void;
	getPendingDeleteSpaceProbe: () => SuiteSpaceProbeState | null;
	setPendingDeleteSpaceProbe: (probe: SuiteSpaceProbeState | null) => void;
	spaceAdminClient?: AssistantSpaceAdminClient;
	refreshSpaceManagement?: () => void;
	getRecentlyImportedSuiteId: () => string | null;
	setRecentlyImportedSuiteId: (suiteId: string | null) => void;
	clearGalleryMenu: () => void;
	resetActionEditorPickerState: () => void;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
	suitePackageExporter: PetSuitePackageExporter;
	suitePackageImporter: PetSuitePackageImporter;
	getIsImportingSuitePackage: () => boolean;
	setIsImportingSuitePackage: (isImporting: boolean) => void;
	getIsExportingSuitePackage: () => boolean;
	setIsExportingSuitePackage: (isExporting: boolean) => void;
	refreshPreferences: () => Promise<PetPreferences>;
	openAiSetup?: () => void;
	shouldOfferAiSetup?: () => boolean;
	installedAssetRegistry?: InstalledAssetRegistry;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver | null;
}

export function mountSuitePanelInteractions({
	root,
	signal,
	addDefaultAction,
	importAction,
	toolbarMenuTrigger,
	toolbarMenu,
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
	getPendingDeleteSpaceProbe,
	setPendingDeleteSpaceProbe,
	spaceAdminClient,
	refreshSpaceManagement,
	getRecentlyImportedSuiteId,
	setRecentlyImportedSuiteId,
	clearGalleryMenu,
	resetActionEditorPickerState,
	syncMarkup,
	toastController,
	suitePackageExporter,
	suitePackageImporter,
	getIsImportingSuitePackage,
	setIsImportingSuitePackage,
	getIsExportingSuitePackage,
	setIsExportingSuitePackage,
	refreshPreferences,
	openAiSetup,
	shouldOfferAiSetup,
	installedAssetRegistry,
	appDataAssetStoreDriver,
}: MountSuitePanelInteractionsOptions): void {
	let isToolbarMenuOpen = false;
	let openSuiteDetailsId: string | null = null;
	const activeInstallJobs = new Map<string, InstallJobSummary>();
	const handledInstallJobs = new Set<string>();
	let installJobPollTimer: ReturnType<typeof setInterval> | undefined;
	let isPollingInstallJobs = false;

	const renderInstallJobStatus = (): void => {
		const status = root.querySelector<HTMLElement>(
			'[data-console-workspace="suite"] [data-console-workspace-status]',
		);
		if (!status) return;

		const jobs = [...activeInstallJobs.values()].sort((left, right) => left.createdAt - right.createdAt);
		if (jobs.length === 0) {
			status.replaceChildren();
			status.classList.add("pet-console-workspace__status--empty");
			status.setAttribute("aria-hidden", "true");
			status.removeAttribute("aria-live");
			return;
		}

		status.classList.remove("pet-console-workspace__status--empty");
		status.removeAttribute("aria-hidden");
		status.setAttribute("aria-live", "polite");
		const list = document.createElement("div");
		list.className = "pet-console-suite-install-jobs";
		list.dataset.suiteInstallJobs = "";
		for (const job of jobs) {
			const row = document.createElement("div");
			row.className = "pet-ui-status-strip pet-console-suite-install-status";
			row.dataset.suiteInstallStatus = job.operationId;
			const label = document.createElement("span");
			label.className = "pet-ui-status-strip__label";
			label.textContent = installOriginLabel(job.origin);
			const meta = document.createElement("span");
			meta.className = "pet-ui-status-strip__meta";
			meta.textContent = installJobStatusLabel(job.status);
			row.append(label, meta);
			list.append(row);
		}
		status.replaceChildren(list);
	};

	const showInstallJobTerminalResult = async (job: InstallJobSummary): Promise<void> => {
		if (handledInstallJobs.has(job.operationId)) return;
		handledInstallJobs.add(job.operationId);
		if (job.status === "committed") {
			try {
				await refreshPreferences();
				await refreshPreferences();
				const refreshDriver = resolveInstalledAssetRegistryRefreshDriver(appDataAssetStoreDriver);
				if (installedAssetRegistry && refreshDriver) {
					await refreshInstalledAssetRegistry(installedAssetRegistry, refreshDriver).catch(() => 0);
				}
				setRecentlyImportedSuiteId(job.result?.suiteId ?? null);
				syncMarkup();
				focusImportedSuiteSwitchAction(root, job.result?.suiteId ?? null);
			} catch {
				// The native job is already committed; a delayed view refresh must not
				// turn the install result into a failure or trigger a second import.
			}
			const suiteName = job.result?.suiteName;
			toastController.show({
				title: job.origin === "hatch" ? "Hatch 桌宠已安装" : "套组已导入",
				message: suiteName
					? `已加入 ${suiteName}，当前桌宠未切换。`
					: "已加入套组库，当前桌宠未切换。",
				tone: "success",
			});
			return;
		}

		toastController.show({
			title: job.origin === "hatch" ? "Hatch 安装失败" : "套组导入失败",
			message: resolveInstallJobFailureMessage(job.errorCode),
		});
	};

	const refreshInstallJob = async (operationId: string): Promise<void> => {
		try {
			if (!suitePackageImporter.getInstallJobStatus) return;
			const job = await suitePackageImporter.getInstallJobStatus(operationId);
			if (!job || handledInstallJobs.has(operationId)) return;
			if (isInstallJobTerminal(job.status)) {
				activeInstallJobs.delete(operationId);
				renderInstallJobStatus();
				await showInstallJobTerminalResult(job);
				return;
			}
			const current = activeInstallJobs.get(operationId);
			if (!current || job.updatedAt > current.updatedAt || job.status !== current.status) {
				activeInstallJobs.set(operationId, job);
				renderInstallJobStatus();
			}
		} catch {
			// Keep the last persisted stage visible while the app is temporarily busy.
		}
	};

	const pollInstallJobs = async (): Promise<void> => {
		if (isPollingInstallJobs) return;
		isPollingInstallJobs = true;
		try {
			await Promise.all([...activeInstallJobs.keys()].map((operationId) => refreshInstallJob(operationId)));
		} finally {
			isPollingInstallJobs = false;
			if (activeInstallJobs.size === 0 && installJobPollTimer) {
				clearInterval(installJobPollTimer);
				installJobPollTimer = undefined;
			}
		}
	};

	const ensureInstallJobPolling = (): void => {
		if (installJobPollTimer || !suitePackageImporter.getInstallJobStatus) return;
		installJobPollTimer = setInterval(() => void pollInstallJobs(), 900);
	};

	const trackInstallJob = (job: InstallJobSummary): void => {
		activeInstallJobs.set(job.operationId, job);
		renderInstallJobStatus();
		ensureInstallJobPolling();
		void pollInstallJobs();
	};

	void suitePackageImporter.listActiveInstallJobs?.().then((jobs) => {
		if (signal.aborted) return;
		jobs.forEach((job) => activeInstallJobs.set(job.operationId, job));
		renderInstallJobStatus();
		if (activeInstallJobs.size > 0) {
			ensureInstallJobPolling();
			void pollInstallJobs();
		}
	}).catch(() => undefined);

	void suitePackageImporter.listenForInstallJobChanges?.((event) => {
		void refreshInstallJob(event.operationId);
	}).then((unlisten) => {
		if (signal.aborted) unlisten();
		else signal.addEventListener("abort", unlisten, { once: true });
	}).catch(() => undefined);

	signal.addEventListener("abort", () => {
		if (installJobPollTimer) clearInterval(installJobPollTimer);
		installJobPollTimer = undefined;
	}, { once: true });

	const updateSuiteMenuPosition = (): void => {
		suiteMenus.forEach((menu) => {
			if (menu.hidden) {
				clearSuiteMenuPosition(menu);
				return;
			}

			const suiteId = menu.dataset.suiteMenu;
			const trigger = suiteMenuTriggers.find(
				(candidate) => candidate.dataset.suiteMenuTrigger === suiteId,
			);

			if (trigger) {
				positionSuiteMenu(trigger, menu);
			}
		});
	};

	const getOpenSuiteMenu = (): HTMLElement | null => {
		if (isToolbarMenuOpen) {
			return toolbarMenu;
		}

		const openMenuId = getOpenSuiteMenuId();

		return openMenuId
			? suiteMenus.find((menu) => menu.dataset.suiteMenu === openMenuId) ?? null
			: null;
	};

	const focusSuiteMenuItem = (menu: HTMLElement): void => {
		menu.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
	};

	const focusSuiteMenuTrigger = (suiteId: string | null): void => {
		if (suiteId === null) {
			toolbarMenuTrigger.focus();
			return;
		}

		Array.from(root.querySelectorAll<HTMLButtonElement>("[data-suite-menu-trigger]"))
			.find((candidate) => candidate.dataset.suiteMenuTrigger === suiteId)
			?.focus();
	};

	const syncSuiteMenuState = (): void => {
		toolbarMenu.closest<HTMLElement>("[data-console-workspace-header]")?.setAttribute(
			"data-suite-toolbar-menu-open",
			isToolbarMenuOpen ? "true" : "false",
		);
		toolbarMenuTrigger.setAttribute(
			"aria-expanded",
			isToolbarMenuOpen ? "true" : "false",
		);
		toolbarMenu.hidden = !isToolbarMenuOpen;

		suiteMenuTriggers.forEach((trigger) => {
			const targetId = trigger.dataset.suiteMenuTrigger;
			trigger.setAttribute(
				"aria-expanded",
				targetId && getOpenSuiteMenuId() === targetId ? "true" : "false",
			);
		});

		suiteMenus.forEach((menu) => {
			menu.hidden = menu.dataset.suiteMenu !== getOpenSuiteMenuId();
		});

		updateSuiteMenuPosition();
	};

	const closeSuiteDetails = (restoreFocus = true): void => {
		if (!openSuiteDetailsId) {
			return;
		}

		const trigger = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-suite-details]"),
		).find((candidate) => candidate.dataset.suiteDetails === openSuiteDetailsId);
		const dialog = Array.from(
			root.querySelectorAll<HTMLElement>("[data-suite-details-dialog]"),
		).find((candidate) => candidate.dataset.suiteDetailsDialog === openSuiteDetailsId);
		if (dialog) {
			dialog.hidden = true;
		}
		openSuiteDetailsId = null;
		if (restoreFocus) {
			trigger?.focus();
		}
	};

	const openSuiteDetails = (suiteId: string): void => {
		closeSuiteDetails(false);
		const dialog = Array.from(
			root.querySelectorAll<HTMLElement>("[data-suite-details-dialog]"),
		).find((candidate) => candidate.dataset.suiteDetailsDialog === suiteId);
		const dialogPanel = dialog?.querySelector<HTMLElement>("[role='dialog']");
		if (!dialog || !dialogPanel) {
			return;
		}

		dialog.hidden = false;
		openSuiteDetailsId = suiteId;
		dialogPanel.focus();
	};

	// 删除确认是模态：关闭后焦点回到发起删除的卡片菜单入口；同步渲染后的新 DOM
	// 通过 dataset 匹配 suiteId，不把 id 拼进选择器。
	const closeSuiteDeleteConfirmation = (restoreFocus = true): void => {
		const pendingSuiteId = getPendingDeleteSuiteId();
		if (pendingSuiteId === null) {
			return;
		}

		setPendingDeleteSuiteId(null);
		syncMarkup();
		if (restoreFocus) {
			focusSuiteMenuTrigger(pendingSuiteId);
		}
	};

	// 删除确认的空间状态来自原生三态探测；未确认不等于没有资料。
	const probeDeleteSpace = (suiteId: string): void => {
		if (getPendingDeleteSuiteId() !== suiteId) return;
		if (!spaceAdminClient) {
			setPendingDeleteSpaceProbe({
				suiteId,
				status: "unknown",
				spaceId: null,
				location: null,
				error: "浏览器预览无法确认本机空间状态。",
			});
			syncMarkup();
			return;
		}
		setPendingDeleteSpaceProbe({
			suiteId,
			status: "loading",
			spaceId: null,
			location: null,
			error: null,
		});
		syncMarkup();
		void spaceAdminClient.probeSuiteSpace(suiteId).then(
			(probe: SuiteSpaceProbe) => {
				if (getPendingDeleteSuiteId() !== suiteId) return;
				setPendingDeleteSpaceProbe({
					suiteId,
					status: probe.status,
					spaceId: probe.spaceId,
					location: probe.location,
					error: null,
				});
				syncMarkup();
			},
			() => {
				if (getPendingDeleteSuiteId() !== suiteId) return;
				setPendingDeleteSpaceProbe({
					suiteId,
					status: "unknown",
					spaceId: null,
					location: null,
					error: "空间状态确认失败，可在空间管理中查看。",
				});
				syncMarkup();
			},
		);
	};

	const viewDeleteSpace = (): void => {
		const suiteId = getPendingDeleteSuiteId();
		const probe = getPendingDeleteSpaceProbe();
		if (!suiteId || !probe?.spaceId) return;
		const suite = getPreferences().suiteLibrary.suites.find(
			(candidate) => candidate.id === suiteId,
		);
		void openPetAssistantSpaceWindow({
			spaceId: probe.spaceId,
			companionName: suite?.name ?? "桌宠",
			ownership: "attached",
		}).catch(() => {
			setPendingDeleteSpaceProbe({
				...probe,
				error: "空间窗口未能打开，请重试。",
			});
			syncMarkup();
		});
	};

	root.addEventListener("scroll", updateSuiteMenuPosition, {
		capture: true,
		signal,
	});
	window.addEventListener("resize", updateSuiteMenuPosition, { signal });

	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Tab") {
				return;
			}

			// 模态焦点圈：套组详情与删除确认都复用同一循环规则（参考 suite-details
			// 既有实现）；两个模态不同时打开，详情优先。
			const dialog = openSuiteDetailsId !== null
				? Array.from(
					root.querySelectorAll<HTMLElement>("[data-suite-details-dialog]"),
				).find((candidate) => candidate.dataset.suiteDetailsDialog === openSuiteDetailsId)
					?.querySelector<HTMLElement>("[role='dialog']")
				: getPendingDeleteSuiteId() !== null
					? root.querySelector<HTMLElement>("[data-suite-delete-dialog]")
					: null;
			if (!dialog) {
				return;
			}

			const controls = Array.from(
				dialog.querySelectorAll<HTMLElement>(
					'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
				),
			).filter((control) => control.getClientRects().length > 0 && !control.matches("[aria-hidden='true']"));
			const first = controls[0];
			const last = controls[controls.length - 1];
			if (!first || !last) {
				event.preventDefault();
				dialog.focus();
				return;
			}

			const activeElement = document.activeElement;
			const focusOutsideControls = activeElement === dialog || !dialog.contains(activeElement);
			if (event.shiftKey && (activeElement === first || focusOutsideControls)) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && (activeElement === last || focusOutsideControls)) {
				event.preventDefault();
				first.focus();
			}
		},
		{ capture: true, signal },
	);

	root.addEventListener(
		"click",
		(event) => {
			const target = event.target;

			if (
				!(target instanceof Element) ||
				(getOpenSuiteMenuId() === null && !isToolbarMenuOpen)
			) {
				return;
			}

			if (
				target.closest("[data-suite-menu]") ||
				target.closest("[data-suite-menu-trigger]") ||
				target.closest("[data-suite-toolbar-menu]") ||
				target.closest("[data-suite-toolbar-menu-trigger]")
			) {
				return;
			}

			isToolbarMenuOpen = false;
			setOpenSuiteMenuId(null);
			syncSuiteMenuState();
		},
		{ signal },
	);

	root.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape") {
				return;
			}

			if (openSuiteDetailsId !== null) {
				closeSuiteDetails();
				return;
			}

			if (getPendingDeleteSuiteId() !== null) {
				closeSuiteDeleteConfirmation();
				return;
			}

			if (getOpenSuiteMenuId() === null && !isToolbarMenuOpen) {
				return;
			}

			const openMenuId = getOpenSuiteMenuId();
			isToolbarMenuOpen = false;
			setOpenSuiteMenuId(null);
			syncSuiteMenuState();
			focusSuiteMenuTrigger(openMenuId);
		},
		{ signal },
	);

	root.addEventListener(
		"click",
		(event) => {
			const target = event.target;
			if (!(target instanceof Element)) {
				return;
			}

			const detailsTrigger = target.closest<HTMLButtonElement>("[data-suite-details]");
			if (detailsTrigger) {
				const suiteId = detailsTrigger.dataset.suiteDetails;
				if (suiteId) {
					openSuiteDetails(suiteId);
				}
				return;
			}

			if (target.closest("[data-suite-details-close]")) {
				closeSuiteDetails();
			}
		},
		{ signal },
	);

	toolbarMenuTrigger.addEventListener("click", () => {
		isToolbarMenuOpen = !isToolbarMenuOpen;
		setOpenSuiteMenuId(null);
		syncSuiteMenuState();
		if (isToolbarMenuOpen) {
			focusSuiteMenuItem(toolbarMenu);
		}
	});

	toolbarMenu.addEventListener("click", (event) => {
		if (
			!(event.target instanceof Element) ||
			!event.target.closest("[role='menuitem']")
		) {
			return;
		}

		isToolbarMenuOpen = false;
		syncSuiteMenuState();
		// 菜单项执行后回到工具条入口，避免隐藏菜单项把焦点丢回 body。
		toolbarMenuTrigger.focus();
	});

	window.addEventListener(
		"keydown",
		(event) => {
			if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
				return;
			}

			const menu = getOpenSuiteMenu();
			if (!menu?.contains(document.activeElement)) {
				return;
			}

			const items = Array.from(
				menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'),
			);
			if (items.length === 0) {
				return;
			}

			const currentIndex = items.indexOf(document.activeElement as HTMLElement);
			const nextIndex = event.key === "Home"
				? 0
				: event.key === "End"
					? items.length - 1
					: (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;

			event.preventDefault();
			items[nextIndex]?.focus();
		},
		{ signal },
	);

	addDefaultAction.addEventListener("click", () => {
		void applyLocalPreferenceUpdate(() =>
			preferencesService.addDefaultSuiteFromTemplate(),
		).then((outcome) => {
			if (outcome.status !== "committed" && outcome.status !== "unchanged") {
				toastController.show({ title: "添加失败", message: "默认套组未添加，请重试。" });
				return;
			}
			const nextPreferences = outcome.snapshot;
			const addedSuite = nextPreferences.suiteLibrary.suites[
				nextPreferences.suiteLibrary.suites.length - 1
			] ?? resolveActivePetSuite(nextPreferences.suiteLibrary);

			setOpenSuiteMenuId(null);
			setPendingDeleteSuiteId(null);
			clearGalleryMenu();
			resetActionEditorPickerState();
			syncMarkup();
			toastController.show({
				title: "已添加默认套组",
				message: addedSuite.name,
				tone: "success",
			});
		});
	});

	const runSuitePackageImport = async (
		copy: SuitePackageImportCopy,
	): Promise<void> => {
		if (getIsImportingSuitePackage()) {
			return;
		}

		setIsImportingSuitePackage(true);
		setSuitePackageImportBusyState({
			root,
			importAction,
			pendingActionLabel: copy.pendingActionLabel,
		});

		try {
			const preferencesBeforeImport = getPreferences();
			const importContext = {
				refreshPreferences,
			};
			const importResult = await suitePackageImporter.importSuitePackage(
				preferencesBeforeImport,
				importContext,
			);

			if (importResult.status === "cancelled") {
				return;
			}
			if (importResult.status === "pending") {
				trackInstallJob(importResult.job);
				return;
			}

			if (importResult.status === "failed") {
				toastController.show({
					title: copy.failedTitle,
					message: resolveSuitePackageImportFailureMessage(
						importResult.reason,
						copy,
					),
				});
				return;
			}

			// The shared install service commits the imported suite exactly once
			// (ADR 0010); this window only re-reads the canonical snapshot and
			// refreshes its surface.
			// A revision event (the install job itself or another window) can land
			// while an older reload is still in flight; joining that in-flight
			// reload would return the older snapshot. Reload once more so the
			// freshly committed install is guaranteed to be part of the read.
			await refreshPreferences();
			const preferencesAfterImport = await refreshPreferences();
			// The install wrote new package assets on disk after this window built
			// its registry snapshot. Suite avatars resolve through the registry, so
			// merge the new entries before re-rendering; otherwise the imported
			// suite shows an empty avatar until restart.
			const refreshDriver = resolveInstalledAssetRegistryRefreshDriver(appDataAssetStoreDriver);
			if (installedAssetRegistry && refreshDriver) {
				await refreshInstalledAssetRegistry(installedAssetRegistry, refreshDriver).catch(() => 0);
			}
			const importedSuite = resolveImportedPetSuite(
				preferencesAfterImport,
				importResult.importedSuiteId,
			);
			resetActionEditorPickerState();
			clearGalleryMenu();
			setOpenSuiteMenuId(null);
			setPendingDeleteSuiteId(null);
			setRecentlyImportedSuiteId(importedSuite?.id ?? null);
			syncMarkup();
			focusImportedSuiteSwitchAction(root, importedSuite?.id ?? null);
			toastController.show({
				title: copy.successTitle,
				message: importedSuite
					? copy.successMessageWithSuiteName(
							importedSuite.name,
							importResult.summary,
						)
					: copy.successMessage,
				tone: "success",
				...(importedSuite?.aiPersona && openAiSetup && (shouldOfferAiSetup?.() ?? true)
					? {
						action: {
							label: "补充 AI 配置",
							onClick: openAiSetup,
						},
					  }
					: {}),
			});
		} catch {
			toastController.show({
				title: copy.failedTitle,
				message: copy.failedMessage,
			});
		} finally {
			setIsImportingSuitePackage(false);
			if (root.contains(importAction)) {
				importAction.disabled = false;
			}
			clearSuitePackageImportBusyState(root);
		}
	};

	importAction.addEventListener("click", () => {
		const copy: SuitePackageImportCopy = {
			failedTitle: "导入失败",
			failedMessage: "导入桌宠包失败，请确认文件完整后重试。",
			failedOpenMessage: "无法读取桌宠包文件，请确认文件未损坏后重试。",
			failedArchiveMessage: "桌宠包内容无效，请确认文件完整后重试。",
			failedRequiredAppearanceMessage:
				"桌宠包缺少必需素材槽位，请确认文件完整后重试。",
			pendingActionLabel: "导入中…",
			duplicateTitle: "套组已存在",
			duplicateMessage: "没有重复导入，也没有修改当前桌宠。",
			duplicateMessageWithSummary: (summary) =>
				formatDuplicateSuitePackageMessage({
					actionLabel: "套组已存在",
					fallbackMessage: "没有重复导入，也没有修改当前桌宠。",
					summary,
				}),
			successTitle: "套组已导入",
			successMessage: "已导入套组，当前桌宠未切换。",
			successMessageWithSuiteName: (suiteName, summary) =>
				formatImportedSuiteSuccessMessage({
					actionLabel: "已导入",
					suiteName,
					summary,
				}),
		};

		void runSuitePackageImport(copy);
	});

	const runSuitePackageExport = async (suiteId: string): Promise<void> => {
		if (getIsExportingSuitePackage()) {
			return;
		}

		setIsExportingSuitePackage(true);

		try {
			const exportResult = await suitePackageExporter.exportSuite(
				getPreferences(),
				suiteId,
			);

			if (exportResult.status === "failed") {
				toastController.show({
					title: "导出失败",
					message: "该套组素材暂时无法打包，请稍后重试。",
				});
				return;
			}

			if (exportResult.status === "cancelled") {
				toastController.show({
					title: "已取消导出",
					message: "没有写入 .zpet 文件。",
				});
				return;
			}

			toastController.show({
				title: "套组已导出",
				message: exportResult.path,
				tone: "success",
			});
		} catch {
			toastController.show({
				title: "导出失败",
				message: "该套组素材暂时无法打包，请稍后重试。",
			});
		} finally {
			setIsExportingSuitePackage(false);
		}
	};

	switchActions.forEach((action) => {
		action.addEventListener("click", () => {
			const suiteId = action.dataset.suiteSwitch;

			if (!suiteId || suiteId === getPreferences().suiteLibrary.activeSuiteId) {
				return;
			}

			void applyLocalPreferenceUpdate(() =>
				preferencesService.setActiveSuiteId(suiteId),
			).then((outcome) => {
				if (outcome.status !== "committed" && outcome.status !== "unchanged") {
					toastController.show({ title: "切换失败", message: "套组未切换，请重试。" });
					return;
				}
				const nextSuite = resolveActivePetSuite(outcome.snapshot.suiteLibrary);

				resetActionEditorPickerState();
				clearGalleryMenu();
				setOpenSuiteMenuId(null);
				setPendingDeleteSuiteId(null);
				syncMarkup();
				if (suiteId === getRecentlyImportedSuiteId()) {
					setRecentlyImportedSuiteId(null);
					focusActionEditorNavigation(root);
				}
				toastController.show({
					title: "桌宠套组已切换",
					message: nextSuite.name,
					tone: "success",
				});
			});
		});
	});

	suiteMenuTriggers.forEach((trigger) => {
		trigger.addEventListener("click", () => {
			const targetId = trigger.dataset.suiteMenuTrigger;

			if (!targetId) {
				return;
			}

			const willOpen = getOpenSuiteMenuId() !== targetId;
			isToolbarMenuOpen = false;
			setOpenSuiteMenuId(willOpen ? targetId : null);
			syncSuiteMenuState();
			if (willOpen) {
				const menu = suiteMenus.find((candidate) => candidate.dataset.suiteMenu === targetId);
				if (menu) {
					focusSuiteMenuItem(menu);
				}
			}
		});
	});

	suiteMenuActions.forEach((action) => {
		action.addEventListener("click", () => {
			const actionType = action.dataset.suiteAction;
			const suiteId = action.dataset.suiteId;

			if (!suiteId) {
				return;
			}

			const suite = getPreferences().suiteLibrary.suites.find(
				(candidate) => candidate.id === suiteId,
			);

			if (!suite) {
				return;
			}

			if (actionType === "reset-from-template") {
				void applyLocalPreferenceUpdate(() =>
					preferencesService.resetActiveSuiteFromTemplate(),
				).then((outcome) => {
					if (outcome.status !== "committed" && outcome.status !== "unchanged") {
						toastController.show({ title: "恢复失败", message: "套组未恢复，请重试。" });
						return;
					}
					const nextSuite = resolveActivePetSuite(outcome.snapshot.suiteLibrary);

					setOpenSuiteMenuId(null);
					setPendingDeleteSuiteId(null);
					resetActionEditorPickerState();
					clearGalleryMenu();
					syncMarkup();
					focusSuiteMenuTrigger(suiteId);
					toastController.show({
						title: "已恢复默认",
						message: nextSuite.name,
						tone: "success",
					});
				});
				return;
			}

			if (actionType === "export") {
				setOpenSuiteMenuId(null);
				syncSuiteMenuState();
				focusSuiteMenuTrigger(suiteId);
				void runSuitePackageExport(suiteId);
				return;
			}

			if (actionType === "view-space") {
				setOpenSuiteMenuId(null);
				syncSuiteMenuState();
				focusSuiteMenuTrigger(suiteId);
				if (!spaceAdminClient) {
					toastController.show({
						title: "空间未打开",
						message: "请在桌面应用中查看空间。",
					});
					return;
				}
				void spaceAdminClient.probeSuiteSpace(suiteId).then(
					(probe) => {
						if (probe.status === "exists" && probe.spaceId) {
							void openPetAssistantSpaceWindow({
								spaceId: probe.spaceId,
								companionName: suite.name,
								ownership: "attached",
							}).catch(() => {
								toastController.show({
									title: "空间未打开",
									message: "空间窗口未能打开，请重试。",
								});
							});
							return;
						}
						toastController.show(
							probe.status === "absent"
								? {
										title: "还没有空间资料",
										message: "这只桌宠第一次实际工作后才会有空间。",
									}
								: {
										title: "无法确认空间位置",
										message: "可在空间管理中查看所有空间。",
									},
						);
					},
					() => {
						toastController.show({
							title: "无法确认空间位置",
							message: "可在空间管理中查看所有空间。",
						});
					},
				);
				return;
			}

			if (
				actionType !== "delete" ||
				!canShowSuiteDeleteAction(suite, getPreferences().suiteLibrary)
			) {
				return;
			}

			setOpenSuiteMenuId(null);
			setPendingDeleteSuiteId(suiteId);
			syncMarkup();
			probeDeleteSpace(suiteId);
		});
	});

	deleteCancelActions.forEach((action) => {
		action.addEventListener("click", () => {
			closeSuiteDeleteConfirmation();
		});
	});

	root.querySelectorAll<HTMLElement>("[data-suite-space-action]").forEach((action) => {
		action.addEventListener("click", () => {
			const suiteId = getPendingDeleteSuiteId();
			const probe = getPendingDeleteSpaceProbe();
			if (!suiteId || !probe) return;
			const kind = action.dataset.suiteSpaceAction;
			if (kind === "retry") {
				probeDeleteSpace(suiteId);
				return;
			}
			if (kind === "view") {
				viewDeleteSpace();
				return;
			}
			if (kind !== "copy" || !probe.location) return;
			const clipboard = navigator.clipboard;
			if (!clipboard?.writeText) {
				toastController.show({
					title: "无法复制位置",
					message: "当前环境不可用剪贴板写入。",
				});
				return;
			}
			void clipboard.writeText(probe.location).then(
				() => {
					toastController.show({
						title: "位置已复制",
						message: probe.location ?? "",
						tone: "success",
					});
				},
				() => {
					toastController.show({
						title: "无法复制位置",
						message: "当前环境不可用剪贴板写入。",
					});
				},
			);
		}, { signal });
	});

	deleteConfirmAction?.addEventListener("click", () => {
		const suiteId = deleteConfirmAction.dataset.suiteDeleteConfirm;
		if (!suiteId) {
			return;
		}

		const suite = getPreferences().suiteLibrary.suites.find(
			(candidate) => candidate.id === suiteId,
		);

		if (
			!suite ||
			!projectPetSuitePolicy(suite, getPreferences().suiteLibrary).canDelete
		) {
			closeSuiteDeleteConfirmation();
			return;
		}

		void applyLocalPreferenceUpdate(() => preferencesService.deleteSuite(suiteId)).then(
			async (outcome) => {
				if (outcome.status !== "committed" && outcome.status !== "unchanged") {
					// 提交未成功：保留确认框和已探测到的位置，就地允许重试。
					const probe = getPendingDeleteSpaceProbe();
					if (probe?.suiteId === suiteId) {
						setPendingDeleteSpaceProbe({
							...probe,
							error: "删除未提交，套组与空间均未改变，请重试。",
						});
						syncMarkup();
					}
					toastController.show({ title: "删除失败", message: "套组未删除，请重试。" });
					return;
				}
				const retained = await resolveRetainedSpace(suiteId);
				// 异步提交窗口内用户可能已把焦点移走：只在确认流程仍持有焦点
				// （焦点位于删除对话框内）时恢复到稳定的工具条入口，被删卡片
				// 的菜单入口已随 re-render 消失。
				const deleteFlowStillOwnsFocus = deleteDialog
					? deleteDialog.contains(document.activeElement)
					: false;
				setOpenSuiteMenuId(null);
				setPendingDeleteSuiteId(null);
				resetActionEditorPickerState();
				syncMarkup();
				refreshSpaceManagement?.();
				if (deleteFlowStillOwnsFocus) {
					// syncMarkup 已重挂交互：从当前 DOM 取稳定入口，而不是已被替换的旧引用。
					root
						.querySelector<HTMLButtonElement>("[data-suite-toolbar-menu-trigger]")
						?.focus();
				}
				if (retained.status === "exists" && retained.spaceId) {
					toastController.show({
						title: "桌宠已删除，资料已保留",
						message: suite.name,
						tone: "success",
						durationMs: 6000,
						action: {
							label: "查看保留空间",
							onClick: () => {
								void openPetAssistantSpaceWindow({
									spaceId: retained.spaceId!,
									companionName: suite.name,
									ownership: "preserved",
								}).catch(() => {
									toastController.show({
										title: "空间未打开",
										message: "可在空间管理的已保留列表查看。",
									});
								});
							},
						},
					});
					return;
				}
				toastController.show({
					title: "桌宠已删除",
					message:
						retained.status === "absent"
							? suite.name
							: "未能确认空间状态；可在空间管理中查看是否仍有资料。",
					tone: "success",
				});
			},
		);
	});

	/** 删除已提交后重新探测：只按目录事实报告保留结果，不套用删除前的结论。 */
	async function resolveRetainedSpace(suiteId: string): Promise<SuiteSpaceProbe> {
		if (spaceAdminClient) {
			try {
				return await spaceAdminClient.probeSuiteSpace(suiteId);
			} catch {
				// 回落到删除前已确认的结果，仍不猜测不存在的保留项。
			}
		}
		const probe = getPendingDeleteSpaceProbe();
		return {
			status: probe?.suiteId === suiteId ? probe.status : "unknown",
			spaceId: probe?.suiteId === suiteId ? probe.spaceId : null,
			location: probe?.location ?? null,
		} as SuiteSpaceProbe;
	}

	deleteDialog?.focus();
}

function clearSuiteMenuPosition(menu: HTMLElement): void {
	clearFloatingMenuPosition(menu);
}

function positionSuiteMenu(trigger: HTMLElement, menu: HTMLElement): void {
	positionFloatingMenu(trigger, menu);
}

function installOriginLabel(origin: string): string {
	if (origin === "hatch") return "Hatch 桌宠安装";
	if (origin === "assistant") return "助理桌宠安装";
	if (origin === "external") return "外部桌宠安装";
	return "桌宠包导入";
}

function installJobStatusLabel(status: string): string {
	if (status === "received") return "已接收，等待处理";
	if (status === "validating") return "正在校验桌宠包";
	if (status === "queued") return "校验完成，等待安装";
	if (status === "installing") return "正在安装素材并加入套组";
	return "正在处理安装任务";
}

function resolveInstallJobFailureMessage(code: string | undefined): string {
	if (code === "invalid-manifest" || code === "required-appearance-missing") {
		return "桌宠包内容无法识别或缺少必需素材，未加入套组。";
	}
	if (code === "revision-conflict") {
		return "本机设置刚有更新，安装未完成；请重新提交。";
	}
	if (code === "storage-failure") {
		return "本机数据保存失败，安装未完成。";
	}
	if (code === "install-queue-full") {
		return "安装队列已满，请稍后重试。";
	}
	return "桌宠包安装失败，当前桌宠未切换。";
}

function resolveImportedPetSuite(
	preferences: PetPreferences,
	importedSuiteId: string | undefined,
): PetSuite | null {
	if (importedSuiteId) {
		return (
			preferences.suiteLibrary.suites.find((suite) => suite.id === importedSuiteId) ??
			null
		);
	}

	// The shared install service appends the installed suite to the canonical
	// snapshot before this window re-reads it (ADR 0010).
	return preferences.suiteLibrary.suites[preferences.suiteLibrary.suites.length - 1] ?? null;
}

function focusImportedSuiteSwitchAction(
	root: HTMLElement,
	importedSuiteId: string | null,
): void {
	if (!importedSuiteId) {
		return;
	}

	const switchAction = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-suite-switch]"),
	).find((action) => action.dataset.suiteSwitch === importedSuiteId);

	switchAction?.focus();
}

function focusActionEditorNavigation(root: HTMLElement): void {
	root.querySelector<HTMLButtonElement>('[data-console-nav="blueprint"]')?.focus();
}

function setSuitePackageImportBusyState({
	root,
	importAction,
	pendingActionLabel,
}: {
	root: HTMLElement;
	importAction: HTMLButtonElement;
	pendingActionLabel: string;
}): void {
	const suitePanel = root.querySelector<HTMLElement>(
		'[data-console-panel="suite"]',
	);

	suitePanel?.setAttribute("aria-busy", "true");
	importAction.disabled = true;
	importAction.dataset.suitePackageIdleLabel = importAction.textContent ?? "";
	importAction.textContent = pendingActionLabel;
}

function clearSuitePackageImportBusyState(root: HTMLElement): void {
	root
		.querySelector<HTMLElement>('[data-console-panel="suite"]')
		?.removeAttribute("aria-busy");

	root
		.querySelectorAll<HTMLButtonElement>("[data-suite-package-idle-label]")
		.forEach((button) => {
			button.textContent = button.dataset.suitePackageIdleLabel ?? "";
			delete button.dataset.suitePackageIdleLabel;
		});
}

function formatImportedSuiteSuccessMessage({
	actionLabel,
	suiteName,
	summary,
}: {
	actionLabel: string;
	suiteName: string;
	summary: ImportedPetSuitePackageSummary | undefined;
}): string {
	const assetCount = summary?.assetCount;
	const galleryItemCount = summary?.galleryItemCount;

	if (
		!summary ||
		assetCount === undefined ||
		galleryItemCount === undefined ||
		assetCount < 0 ||
		galleryItemCount < 0
	) {
		return `${actionLabel}：${suiteName}。当前桌宠未切换。`;
	}

	return `${actionLabel}：${suiteName}。${formatImportedSuitePackageSummary(summary)}；当前桌宠未切换。`;
}

function formatDuplicateSuitePackageMessage({
	actionLabel,
	fallbackMessage,
	summary,
}: {
	actionLabel: string;
	fallbackMessage: string;
	summary: ImportedPetSuitePackageSummary | undefined;
}): string {
	const assetCount = summary?.assetCount;
	const galleryItemCount = summary?.galleryItemCount;
	const suiteName = summary?.suiteName.trim();

	if (
		!summary ||
		!suiteName ||
		assetCount === undefined ||
		galleryItemCount === undefined ||
		assetCount < 0 ||
		galleryItemCount < 0
	) {
		return fallbackMessage;
	}

	return `${actionLabel}：${suiteName}。${formatImportedSuitePackageSummary(summary)}；没有修改当前桌宠。`;
}

function formatImportedSuitePackageSummary(
	summary: ImportedPetSuitePackageSummary,
): string {
	const previewCopy = summary.hasPreview ? "、含预览图" : "、使用素材预览";
	const routeCopy =
		summary.routeCount !== undefined && summary.routeCount > 0
			? `、${summary.routeCount} 条动作链路`
			: "";
	const sourceCopy = summary.sourceKind
		? `来源：${formatSuitePackageSourceKind(summary.sourceKind)}；`
		: "";

	return `${sourceCopy}含 ${summary.assetCount} 个素材、${summary.galleryItemCount} 个图库项${routeCopy}${previewCopy}`;
}

function formatSuitePackageSourceKind(sourceKind: NonNullable<ImportedPetSuitePackageSummary["sourceKind"]>): string {
	if (sourceKind === "directory") {
		return "目录";
	}

	return sourceKind === "zip" ? ".zip" : ".zpet";
}

function resolveSuitePackageImportFailureMessage(
	reason: PetSuitePackageImportFailureReason | undefined,
	copy: {
		failedMessage: string;
		failedOpenMessage: string;
		failedArchiveMessage: string;
		failedRequiredAppearanceMessage: string;
		failedLegacyPackageVersionMessage?: string;
	},
): string {
	if (reason === "open-failed") {
		return copy.failedOpenMessage;
	}

	if (reason === "archive-invalid") {
		return copy.failedArchiveMessage;
	}

	if (reason === "required-appearance-missing") {
		return copy.failedRequiredAppearanceMessage;
	}

	if (reason === "legacy-package-version") {
		return copy.failedLegacyPackageVersionMessage ??
			"这份桌宠包是旧版格式（v1/v2），已不再支持直接导入。请使用 ops/convert-legacy-zpet.mjs 转换为当前格式后再导入。";
	}

	if (reason === "install-queue-full") {
		return "安装队列已满，请稍后重试";
	}

	if (reason === "storage-failure") {
		return "应用数据写入失败";
	}

	if (reason === "install-failed") {
		return "安装未完成，请重试";
	}

	if (
		reason === "missing-action-routes" ||
		reason === "invalid-action-routes" ||
		reason === "invalid-action-templates" ||
		reason === "invalid-manifest"
	) {
		return copy.failedArchiveMessage;
	}

	return copy.failedMessage;
}
