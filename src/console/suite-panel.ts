import type { PetDiscovery } from "./pet-discovery";
import type { PetConsoleToastController } from "./pet-console-toast";
import type {
	AssistantSpaceAdminClient,
	SuiteSpaceProbe,
	SuiteSpaceProbeState,
} from "../assistant/assistant-space-client";
import { openPetAssistantSpaceWindow } from "../shell/pet-assistant-space-window";
import type { PetIdleMotionStyle } from "../runtime/pet-idle-motion-style";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	type AppDataAssetStoreDriver,
	refreshInstalledAssetRegistry,
	resolveInstalledAssetRegistryRefreshDriver,
} from "../asset-store/pet-app-data-asset-store";
import type { PetPreferences, PetSuite } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import { PetSuiteHandoffError } from "../state/pet-preferences-service-operations";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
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
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

const FOCUSABLE_SUITE_MENU_ITEMS = ':is([role="menuitem"], [role="menuitemradio"]):not(:disabled)';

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
	preferencesRepositoryService?: Pick<PetPreferencesRepositoryService, "readSnapshot">;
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
	petDiscovery: PetDiscovery;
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
	preferencesRepositoryService,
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
	petDiscovery,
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
		const busySuiteIds = new Set([...activeInstallJobs.values()]
			.filter((job) => job.operationKind === "upgrade" || job.operationKind === "restore")
			.map((job) => job.plannedSuiteId));
		root.querySelectorAll<HTMLButtonElement>("[data-suite-action='upgrade'], [data-suite-action='restore-package']")
			.forEach((action) => {
				const busy = action.dataset.suiteId ? busySuiteIds.has(action.dataset.suiteId) : false;
				const corrupt = action.dataset.suiteRecoveryCorrupt === "true";
				action.disabled = busy || corrupt;
				if (busy) action.title = "该桌宠有版本操作正在进行";
				else if (corrupt) action.title = "恢复快照无法读取";
				else action.removeAttribute("title");
			});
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
			label.textContent = installOriginLabel(job.origin, job.operationKind);
			const meta = document.createElement("span");
			meta.className = "pet-ui-status-strip__meta";
			meta.textContent = installJobStatusLabel(job.status, job.operationKind);
			row.append(label, meta);
			list.append(row);
		}
		status.replaceChildren(list);
	};

	const showInstallJobTerminalResult = async (job: InstallJobSummary): Promise<void> => {
		if (handledInstallJobs.has(job.operationId)) return;
		handledInstallJobs.add(job.operationId);
		const download = petDiscovery.finish(job.operationId);
		if (download === "duplicate") return;
		if (job.status === "committed") {
			if (job.operationKind === "upgrade" || job.operationKind === "restore") {
				try {
					await refreshSuiteAfterInstall();
				} catch {
					// The persisted job remains authoritative if the view refresh lags.
				}
				toastController.show({
					title: job.operationKind === "upgrade" ? "桌宠升级已完成" : "上一版本已恢复",
					message: job.result?.suiteName ?? "当前套组已更新。",
					tone: "success",
				});
				return;
			}
			const suiteId = job.result?.suiteId;
			try {
				await refreshSuiteAfterInstall();
			} catch {
				// A delayed view refresh must not turn a committed job into a failure.
			}
			if (download) {
				const name = job.result?.suiteName ?? "新桌宠";
				let message = name;
				if (suiteId && download.expectedActiveSuiteId) {
					// Installation never changes the active suite. Only this console's
					// explicit “下载并换上” intent may attempt one non-interrupting handoff.
					const result = await applyLocalPreferenceUpdate(() => preferencesService.setActiveSuiteId(suiteId, {
						onlyIfIdle: true, expectedActiveSuiteId: download.expectedActiveSuiteId,
					})).catch(() => null);
					if (getPreferences().suiteLibrary.activeSuiteId === suiteId) {
						resetActionEditorPickerState();
						clearGalleryMenu();
						setOpenSuiteMenuId(null);
						setPendingDeleteSuiteId(null);
						petDiscovery.leave();
						syncMarkup();
						toastController.show({ title: "已换上" + name, tone: "success" });
						return;
					}
					message = result?.status === "conflict" && result.reason === "suite-busy"
						? "当前桌宠正在工作，任务结束后可手动切换。"
						: "已保留当前桌宠，可稍后手动切换。";
				}
				toastController.show({ title: "已加入我的桌宠", message, tone: "success" });
				return;
			}
			setRecentlyImportedSuiteId(suiteId ?? null);
			focusImportedSuiteSwitchAction(root, suiteId ?? null);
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

		if (download) syncMarkup();
		toastController.show({
			title: download ? "桌宠安装失败"
				: job.operationKind === "upgrade" ? "桌宠升级失败"
				: job.operationKind === "restore" ? "版本恢复失败"
					: job.origin === "hatch" ? "Hatch 安装失败" : "套组导入失败",
			message: resolveInstallJobFailureMessage(job.errorCode, job.operationKind),
		});
	};

	const refreshInstallJob = async (operationId: string): Promise<void> => {
		try {
			if (!suitePackageImporter.getInstallJobStatus) return;
			const job = await suitePackageImporter.getInstallJobStatus(operationId);
			if (signal.aborted || !job || handledInstallJobs.has(operationId)) return;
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

	petDiscovery.mount({
		root, signal, getPreferences, toast: toastController,
		async dismiss() {
			const outcome = await applyLocalPreferenceUpdate(() => preferencesService.dismissPetRecommendations());
			return outcome.status === "committed" || outcome.status === "unchanged";
		},
		track(job) {
			if (isInstallJobTerminal(job.status)) void showInstallJobTerminalResult(job);
			else trackInstallJob(job);
		},
	});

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
		menu.querySelector<HTMLElement>(FOCUSABLE_SUITE_MENU_ITEMS)?.focus();
	};

	const focusSuiteMenuTrigger = (suiteId: string | null): void => {
		if (suiteId === null) {
			toolbarMenuTrigger.focus();
			return;
		}

		Array.from(root.querySelectorAll<HTMLButtonElement>("[data-suite-menu-trigger]"))
			.find((candidate) => candidate.dataset.suiteMenuTrigger === suiteId)
			?.focus({ preventScroll: true });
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
				binding: null,
				spaceId: null,
				location: null,
				error: "浏览器预览无法确认本机工作区状态。",
			});
			syncMarkup();
			return;
		}
		setPendingDeleteSpaceProbe({
			suiteId,
			status: "loading",
			binding: null,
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
					binding: probe.binding,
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
					binding: null,
					spaceId: null,
					location: null,
					error: "工作区状态确认失败，可在空间管理中查看。",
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
			...(probe.binding ? { binding: probe.binding } : {}),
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
				menu.querySelectorAll<HTMLElement>(FOCUSABLE_SUITE_MENU_ITEMS),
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

	async function refreshSuiteAfterInstall(): Promise<void> {
		await refreshPreferences();
		await refreshPreferences();
		const refreshDriver = resolveInstalledAssetRegistryRefreshDriver(appDataAssetStoreDriver);
		if (installedAssetRegistry && refreshDriver) {
			await refreshInstalledAssetRegistry(installedAssetRegistry, refreshDriver).catch(() => 0);
		}
		syncMarkup();
	}

	const showPackageReplacementOutcome = async (
		result: Awaited<ReturnType<NonNullable<PetSuitePackageImporter["confirmSuitePackageUpgrade"]>>>,
		successTitle: string,
	): Promise<void> => {
		if (result.status === "pending") {
			trackInstallJob(result.job);
			return;
		}
		if (result.status === "failed") {
			toastController.show({ title: "桌宠版本操作失败", message: resolveInstallJobFailureMessage(result.reason) });
			return;
		}
		if (result.status !== "imported") return;
		await refreshSuiteAfterInstall();
		toastController.show({
			title: successTitle,
			message: result.importedSuiteId ? getPreferences().suiteLibrary.suites.find((suite) => suite.id === result.importedSuiteId)?.name ?? "当前套组" : "当前套组",
			tone: "success",
		});
	};

	const runSuitePackageUpgrade = async (suiteId: string): Promise<void> => {
		if (getIsImportingSuitePackage()) return;
		if ([...activeInstallJobs.values()].some((job) => job.plannedSuiteId === suiteId &&
			(job.operationKind === "upgrade" || job.operationKind === "restore"))) {
			toastController.show({ title: "版本操作进行中", message: "请等待这只桌宠当前的版本操作完成。" });
			return;
		}
		const importer = suitePackageImporter;
		if (!importer.prepareSuitePackageUpgrade || !importer.confirmSuitePackageUpgrade || !preferencesRepositoryService) {
			toastController.show({ title: "无法升级", message: "当前环境不支持桌宠包升级。" });
			return;
		}
		setIsImportingSuitePackage(true);
		try {
			const initial = preferencesRepositoryService.readSnapshot();
			let target = initial?.preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId);
			if (!initial || !target || !projectPetSuitePolicy(target, initial.preferences.suiteLibrary).canEdit) {
				toastController.show({ title: "无法升级", message: "目标桌宠已变化，请刷新后重试。" });
				return;
			}
			const prepared = await importer.prepareSuitePackageUpgrade(initial.preferences, suiteId);
			if (prepared.status === "cancelled") return;
			if (prepared.status === "failed") {
				toastController.show({
					title: "无法读取桌宠包",
					message: prepared.reason === "required-appearance-missing"
						? "桌宠包缺少必需素材槽位。"
						: "桌宠包内容无效或暂时无法读取。",
				});
				return;
			}
			const reviewed = preferencesRepositoryService.readSnapshot();
			const reviewedTarget = reviewed?.preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId);
			if (!reviewed || !reviewedTarget || !projectPetSuitePolicy(reviewedTarget, reviewed.preferences.suiteLibrary).canEdit) {
				importer.discardPreparedSuitePackageUpgrade?.(prepared.token);
				toastController.show({ title: "升级未提交", message: "目标桌宠已变化，请重新读取后再试。" });
				return;
			}
			target = reviewedTarget;
			const metadata = prepared.summary;
			const accepted = await showSuitePackageConfirmation({
				root,
				signal,
				title: `将「${target.name}」升级为「${metadata.suiteName || metadata.packageName || "新桌宠版本"}」？`,
				facts: [
					["包名称", metadata.packageName || metadata.suiteName || "未填写"],
					["作者", metadata.author || "未填写"],
					["版本", metadata.version || "未填写"],
				],
				description: "升级会整包替换外观、动作、图库、人设与其他包管理内容；本机对这些内容的编辑会被覆盖。套组 ID 和当前使用状态保持不变，并保留一份可恢复版本。",
				confirmLabel: "升级桌宠",
			});
			if (!accepted) {
				importer.discardPreparedSuitePackageUpgrade?.(prepared.token);
				const afterCancel = preferencesRepositoryService.readSnapshot();
				if (afterCancel && afterCancel.revision !== reviewed.revision) {
					toastController.show({ title: "升级未提交", message: "目标桌宠状态已变化，请重新读取后再试。" });
				}
				return;
			}
			const latest = preferencesRepositoryService.readSnapshot();
			const latestTarget = latest?.preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId);
			if (!latest || latest.revision !== reviewed.revision || !latestTarget || !projectPetSuitePolicy(latestTarget, latest.preferences.suiteLibrary).canEdit) {
				importer.discardPreparedSuitePackageUpgrade?.(prepared.token);
				toastController.show({ title: "升级未提交", message: "目标桌宠已变化，请重新读取后再试。" });
				return;
			}
			const result = await importer.confirmSuitePackageUpgrade(latest.preferences, suiteId, prepared.token, reviewed.revision, prepared.payloadSha256, { refreshPreferences });
			await showPackageReplacementOutcome(result, "桌宠升级已完成");
		} catch {
			toastController.show({ title: "升级失败", message: "桌宠包未替换，请稍后重试。" });
		} finally {
			setIsImportingSuitePackage(false);
		}
	};

	const runSuitePackageRestore = async (suiteId: string): Promise<void> => {
		const importer = suitePackageImporter;
		if ([...activeInstallJobs.values()].some((job) => job.plannedSuiteId === suiteId &&
			(job.operationKind === "upgrade" || job.operationKind === "restore"))) {
			toastController.show({ title: "版本操作进行中", message: "请等待这只桌宠当前的版本操作完成。" });
			return;
		}
		const snapshot = preferencesRepositoryService?.readSnapshot();
		const target = snapshot?.preferences.suiteLibrary.suites.find((suite) => suite.id === suiteId);
		const recovery = snapshot?.preferences.suiteRecoverySlots[suiteId]?.suite;
		if (!snapshot || !target || !recovery || !importer.restorePreviousSuitePackage) {
			toastController.show({ title: "无法恢复", message: "没有可用的上一版本。" });
			return;
		}
		const version = recovery.packageMetadata?.version;
		const accepted = await showSuitePackageConfirmation({
			root,
			signal,
			title: `将「${target.name}」恢复为「${recovery.name}」？`,
			facts: [["恢复版本", version ? `${recovery.name} · ${version}` : recovery.name]],
			description: "当前版本会进入唯一恢复槽，可再次切换回来。套组 ID 和当前使用状态保持不变。",
			confirmLabel: "恢复上一版本",
		});
		if (!accepted) {
			const afterCancel = preferencesRepositoryService?.readSnapshot();
			if (afterCancel && afterCancel.revision !== snapshot.revision) {
				toastController.show({ title: "恢复未提交", message: "目标桌宠状态已变化，请重新读取后再试。" });
			}
			return;
		}
		const latest = preferencesRepositoryService?.readSnapshot();
		if (!latest || latest.revision !== snapshot.revision || !latest.preferences.suiteRecoverySlots[suiteId]) {
			toastController.show({ title: "恢复未提交", message: "恢复版本已变化，请重新读取后再试。" });
			return;
		}
		try {
			const result = await importer.restorePreviousSuitePackage(latest.preferences, suiteId, latest.revision);
			await showPackageReplacementOutcome(result, "上一版本已恢复");
		} catch {
			toastController.show({ title: "恢复失败", message: "桌宠未改变，请稍后重试。" });
		}
	};

	const saveSuiteIdleMotionStyle = async (suiteId: string, style: PetIdleMotionStyle): Promise<void> => {
		const motionOptions = suiteMenuActions.filter((action) => action.dataset.suiteAction === "idle-motion-style");
		motionOptions.forEach((option) => { option.disabled = true; });
		try {
			const outcome = await applyLocalPreferenceUpdate(() => preferencesService.setSuiteIdleMotionStyle(suiteId, style));
			if (outcome.status === "committed" || outcome.status === "unchanged") {
				const focusedTrigger = document.activeElement instanceof HTMLElement &&
					document.activeElement.dataset.suiteMenuTrigger === suiteId;
				const scrollTop = root.querySelector<HTMLElement>("[data-console-main-scroll]")?.scrollTop;
				syncMarkup();
				const main = root.querySelector<HTMLElement>("[data-console-main-scroll]");
				if (main && scrollTop !== undefined) main.scrollTop = scrollTop;
				if (focusedTrigger) focusSuiteMenuTrigger(suiteId);
				return;
			}
		} catch {
			// The confirmed preference remains selected when a write fails.
		} finally {
			motionOptions.forEach((option) => { option.disabled = false; });
		}
		toastController.show({ title: "保存失败", message: "静息动效未更改，请重试。" });
	};

	switchActions.forEach((action) => {
		action.addEventListener("click", () => {
			const suiteId = action.dataset.suiteSwitch;

			if (!suiteId || suiteId === getPreferences().suiteLibrary.activeSuiteId) {
				return;
			}

			void switchSuite(suiteId);
		});
	});

	async function switchSuite(suiteId: string): Promise<void> {
		const outcome = await applyLocalPreferenceUpdate(() => preferencesService.setActiveSuiteId(suiteId)).catch((error) => {
			const handoff = error instanceof PetSuiteHandoffError;
			const committed = handoff && error.phase === 'release';
			toastController.show({
				title: committed ? "桌宠已切换" : handoff ? "桌宠交接未完成" : "切换失败",
				message: committed ? "旧桌宠交接尚未完成，请重试清理。" : "当前桌宠身份保留，请重试切换。",
				durationMs: 10_000,
				action: { label: "重试", onClick: () => { void switchSuite(suiteId); } },
			});
			return undefined;
		});
		if (!outcome) return;
		if (outcome.status !== "committed" && outcome.status !== "unchanged") {
			toastController.show({
				title: "切换失败",
				message: "当前桌宠身份保留，请重试切换。",
				durationMs: 10_000,
				action: { label: "重试", onClick: () => { void switchSuite(suiteId); } },
			});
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
	}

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

			if (actionType === "idle-motion-style") {
				const style = action.dataset.suiteIdleMotionStyle;
				if (action.disabled || (style !== "sway" && style !== "vertical")) return;
				setOpenSuiteMenuId(null);
				syncSuiteMenuState();
				focusSuiteMenuTrigger(suiteId);
				if (action.getAttribute("aria-checked") !== "true") void saveSuiteIdleMotionStyle(suiteId, style);
				return;
			}

			if (actionType === "upgrade") {
				setOpenSuiteMenuId(null);
				syncSuiteMenuState();
				focusSuiteMenuTrigger(suiteId);
				void runSuitePackageUpgrade(suiteId);
				return;
			}

			if (actionType === "restore-package") {
				setOpenSuiteMenuId(null);
				syncSuiteMenuState();
				focusSuiteMenuTrigger(suiteId);
				void runSuitePackageRestore(suiteId);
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
								ownership: probe.binding === "shared" ? "shared" : "attached",
								...(probe.binding ? { binding: probe.binding } : {}),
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
					// 共享工作区不属于被删除的桌宠：如实说明它不受影响，而不是报告“资料已保留”。
					const shared = retained.binding === "shared";
					toastController.show({
						title: shared ? "桌宠已删除，共享工作区不受影响" : "桌宠已删除，资料已保留",
						message: shared ? "其中的文件继续供其他桌宠使用。" : suite.name,
						tone: "success",
						durationMs: 6000,
						action: {
							label: shared ? "查看共享工作区" : "查看保留空间",
							onClick: () => {
								void openPetAssistantSpaceWindow({
									spaceId: retained.spaceId!,
									companionName: suite.name,
									ownership: shared ? "shared" : "preserved",
									binding: shared ? "shared" : "dedicated",
								}).catch(() => {
									toastController.show({
										title: "空间未打开",
										message: shared ? "可在空间管理的共享工作区分组查看。" : "可在空间管理的已保留列表查看。",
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
		).catch(async (error: unknown) => {
			if (!(error instanceof PetSuiteHandoffError)) {
				const probe = getPendingDeleteSpaceProbe();
				if (probe?.suiteId === suiteId) {
					setPendingDeleteSpaceProbe({ ...probe, error: "删除交接未完成，当前桌宠与空间均保留，请重试。" });
					syncMarkup();
				}
				toastController.show({ title: "删除未完成", message: "当前桌宠与空间均保留，请重试。" });
				return;
			}

			if (error.phase === "release") {
				setPendingDeleteSuiteId(null);
				setPendingDeleteSpaceProbe(null);
				syncMarkup();
				toastController.show({
					title: "桌宠已删除",
					message: "新桌宠已启用，旧任务清理尚未完成。",
					durationMs: 10_000,
					action: {
						label: "重试清理",
						onClick: () => {
							void refreshPreferences().then((latest) =>
								applyLocalPreferenceUpdate(() => preferencesService.setActiveSuiteId(latest.suiteLibrary.activeSuiteId)),
							).then((outcome) => {
								if (outcome.status === "committed" || outcome.status === "unchanged") {
									toastController.show({ title: "旧任务清理已完成", message: "当前桌宠身份保持不变。", tone: "success" });
								} else {
									toastController.show({ title: "清理仍未完成", message: "当前桌宠身份保持不变，请稍后重试。" });
								}
							}).catch(() => {
								toastController.show({ title: "清理仍未完成", message: "当前桌宠身份保持不变，请稍后重试。" });
							});
						},
					},
				});
				return;
			}

			const probe = getPendingDeleteSpaceProbe();
			if (probe?.suiteId === suiteId) {
				setPendingDeleteSpaceProbe({
					...probe,
					error: error.phase === "stop" || error.phase === "verify"
						? "交接停止未确认，当前桌宠与空间均保留。请重试删除。"
						: "套组删除未提交，当前桌宠与空间均保留。请重试删除。",
				});
				syncMarkup();
			}
			toastController.show({
				title: "桌宠未删除",
				message: error.phase === "stop" || error.phase === "verify"
					? "旧任务停止未获确认，当前桌宠身份已保留。"
					: "套组删除未提交，当前桌宠身份已保留。",
				durationMs: 10_000,
					action: { label: "重试", onClick: () => root.querySelector<HTMLButtonElement>("[data-suite-delete-confirm]")?.click() },
			});
		});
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
			binding: probe?.suiteId === suiteId ? probe.binding : null,
			spaceId: probe?.suiteId === suiteId ? probe.spaceId : null,
			location: probe?.location ?? null,
		} as SuiteSpaceProbe;
	}

	deleteDialog?.focus();
}

function clearSuiteMenuPosition(menu: HTMLElement): void {
	clearFloatingMenuPosition(menu);
}

function showSuitePackageConfirmation({
	root,
	signal,
	title,
	facts,
	description,
	confirmLabel,
}: {
	root: HTMLElement;
	signal: AbortSignal;
	title: string;
	facts: readonly [string, string][];
	description: string;
	confirmLabel: string;
}): Promise<boolean> {
	if (signal.aborted) return Promise.resolve(false);
	return new Promise((resolve) => {
		const restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const modal = document.createElement("div");
		modal.className = "pet-ui-modal pet-console-suite-package-confirm";
		modal.dataset.suitePackageConfirmModal = "";
		const scrim = document.createElement("div");
		scrim.className = "pet-ui-modal__scrim";
		const panel = document.createElement("section");
		panel.className = "pet-ui-dialog pet-console-suite-package-confirm__dialog";
		panel.setAttribute("role", "dialog");
		panel.setAttribute("aria-modal", "true");
		panel.setAttribute("aria-labelledby", "suite-package-confirm-title");
		panel.tabIndex = -1;
		const copy = document.createElement("div");
		copy.className = "pet-ui-dialog__copy";
		const eyebrow = document.createElement("p");
		eyebrow.className = "pet-ui-dialog__eyebrow";
		eyebrow.textContent = "桌宠包更新";
		const heading = document.createElement("h3");
		heading.className = "pet-ui-dialog__title";
		heading.id = "suite-package-confirm-title";
		heading.textContent = title;
		const details = document.createElement("dl");
		details.className = "pet-ui-description-list";
		for (const [label, value] of facts) {
			const row = document.createElement("div");
			const term = document.createElement("dt");
			term.textContent = label;
			const definition = document.createElement("dd");
			definition.textContent = value;
			row.append(term, definition);
			details.append(row);
		}
		const descriptionText = document.createElement("p");
		descriptionText.className = "pet-ui-dialog__body";
		descriptionText.textContent = description;
		copy.append(eyebrow, heading, details, descriptionText);
		const actions = document.createElement("div");
		actions.className = "pet-ui-dialog__actions pet-ui-dialog__actions--comfortable";
		const cancel = document.createElement("button");
		cancel.type = "button";
		cancel.className = PET_CONSOLE_UI_CLASSES.buttonGhost;
		cancel.textContent = "取消";
		const confirm = document.createElement("button");
		confirm.type = "button";
		confirm.className = PET_CONSOLE_UI_CLASSES.buttonPrimary;
		confirm.textContent = confirmLabel;
		actions.append(cancel, confirm);
		panel.append(copy, actions);
		modal.append(scrim, panel);
		root.append(modal);

		let settled = false;
		const finish = (accepted: boolean): void => {
			if (settled) return;
			settled = true;
			modal.remove();
			signal.removeEventListener("abort", onAbort);
			window.removeEventListener("keydown", onKeyDown, true);
			if (restoreFocus && root.contains(restoreFocus)) restoreFocus.focus();
			resolve(accepted);
		};
		const onAbort = (): void => finish(false);
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === "Escape") {
				event.preventDefault();
				finish(false);
				return;
			}
			if (event.key !== "Tab") return;
			const controls = [cancel, confirm].filter((control) => !control.disabled);
			if (event.shiftKey && document.activeElement === controls[0]) {
				event.preventDefault();
				controls[controls.length - 1]?.focus();
			} else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) {
				event.preventDefault();
				controls[0]?.focus();
			}
		};
		cancel.addEventListener("click", () => finish(false));
		confirm.addEventListener("click", () => finish(true));
		scrim.addEventListener("click", () => finish(false));
		window.addEventListener("keydown", onKeyDown, true);
		signal.addEventListener("abort", onAbort, { once: true });
		cancel.focus();
	});
}

function positionSuiteMenu(trigger: HTMLElement, menu: HTMLElement): void {
	positionFloatingMenu(trigger, menu);
}

function installOriginLabel(origin: string, operationKind?: InstallJobSummary["operationKind"]): string {
	if (!operationKind || operationKind === "install") {
		if (origin === "hatch") return "Hatch 桌宠安装";
		if (origin === "assistant") return "助理桌宠安装";
		if (origin === "external") return "外部桌宠安装";
		return "桌宠包导入";
	}
	if (operationKind === "upgrade") return "桌宠包升级";
	if (operationKind === "restore") return "上一版本恢复";
	return "桌宠包操作";
}

function installJobStatusLabel(status: string, operationKind?: InstallJobSummary["operationKind"]): string {
	if (!operationKind || operationKind === "install") {
		if (status === "received") return "已接收，等待处理";
		if (status === "validating") return "正在校验桌宠包";
		if (status === "queued") return "校验完成，等待安装";
		if (status === "installing") return "正在安装素材并加入套组";
		return "正在处理安装任务";
	}
	const action = operationKind === "upgrade" ? "升级" : operationKind === "restore" ? "恢复" : "导入";
	if (status === "received") return "已接收，等待处理";
	if (status === "validating") return operationKind === "restore" ? "正在检查恢复版本" : "正在校验桌宠包";
	if (status === "queued") return `已校验，等待${action}`;
	if (status === "installing") return operationKind === "restore" ? "正在提交版本交换" : `正在${action}桌宠并安装素材`;
	return `正在处理${action}任务`;
}

function resolveInstallJobFailureMessage(code: string | undefined, operationKind?: InstallJobSummary["operationKind"]): string {
	if (code === "payload-hash-mismatch") return "确认后的桌宠包内容发生变化，没有提交操作；请重新选择并确认。";
	if (code === "recovery-slot-corrupt") return "上一版本恢复数据损坏，当前桌宠保持不变。";
	if (code === "recovery-slot-unavailable") return "没有可用的上一版本，当前桌宠保持不变。";
	if (code === "invalid-manifest" || code === "required-appearance-missing") {
		return operationKind === "upgrade"
			? "桌宠包内容无法识别或缺少必需素材，当前桌宠未改变。"
			: "桌宠包内容无法识别或缺少必需素材，未加入套组。";
	}
	if (code === "revision-conflict") {
		return operationKind === "restore" ? "套组状态已变化，恢复未提交；请重新读取后重试。"
			: operationKind === "upgrade" ? "套组状态已变化，升级未提交；请重新读取后重试。"
				: "本机设置刚有更新，安装未完成；请重新提交。";
	}
	if (code === "storage-failure") {
		return "本机数据保存失败，安装未完成。";
	}
	if (code === "install-queue-full") {
		return "安装队列已满，请稍后重试。";
	}
	if (code === "suite-not-found") return "目标桌宠已不存在，当前数据未改变。";
	return operationKind === "restore" ? "版本恢复失败，当前桌宠未改变。"
		: operationKind === "upgrade" ? "桌宠升级失败，当前桌宠未改变。"
			: "桌宠包安装失败，当前桌宠未切换。";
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

	if (reason === "newer-package-version") {
		return "这份桌宠包使用了更新的格式，请升级到支持该格式的 Z-Pet 版本后再导入。";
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
		reason === "invalid-speech-pose" ||
		reason === "invalid-manifest"
	) {
		return copy.failedArchiveMessage;
	}

	return copy.failedMessage;
}
