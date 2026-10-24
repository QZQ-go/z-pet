import type { PetConsoleToastController } from "./pet-console-toast";
import { isTauri } from "@tauri-apps/api/core";
import { createTauriAssistantClient } from "../assistant/assistant-client";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	type AppDataAssetStoreDriver,
	refreshInstalledAssetRegistry,
	resolveInstalledAssetRegistryRefreshDriver,
} from "../asset-store/pet-app-data-asset-store";
import type { PetPreferences, PetSuite } from "../state/pet-preferences";
import type { PetKnowledgeSkill } from "../ai/pet-knowledge-skill";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import type { ImportedPetSuitePackageSummary } from "../suite/pet-suite-package-import";
import { canShowSuiteDeleteAction, resolveActivePetSuite } from "./panels";
import { projectPetSuitePolicy } from "../state/pet-preferences";
import { createPetTraitsDraftFromPersona, parseExampleLines } from "./persona";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import { HATCH_SINGLE_IMAGE_REQUIRED_APPEARANCE_SLOTS } from "../hatch/hatch-generation-task";
import type {
	OpenedPetSuitePackageReview,
	PetSuitePackageImportFailureReason,
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";

interface HatchPackageReviewState {
	openedPackage: OpenedPetSuitePackageReview;
	previewUrl: HatchPackageReviewPreviewUrl | null;
	copy: SuitePackageImportCopy;
	cancelFocusAction: HTMLButtonElement;
}

interface HatchPackageReviewPreviewUrl {
	url: string;
	kind: NonNullable<OpenedPetSuitePackageReview["preview"]>["kind"];
	assetId?: string;
}

interface SuitePackageImportCopy {
	failedTitle: string;
	failedMessage: string;
	failedOpenMessage: string;
	failedArchiveMessage: string;
	failedRequiredAppearanceMessage: string;
	failedLegacyPackageVersionMessage?: string;
	pendingAction: "import" | "directory" | "hatch";
	pendingActionLabel: string;
	importKind?: "file" | "directory";
	requiredAppearanceSlots?: readonly PetVisualSlot[];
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
	importDirectoryAction: HTMLButtonElement;
	hatchImportAction: HTMLButtonElement;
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
	importDirectoryAction,
	hatchImportAction,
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
	let hatchPackageReview: HatchPackageReviewState | null = null;
	let isToolbarMenuOpen = false;
	let openSuiteDetailsId: string | null = null;

	const saveImportedSuite = async (before: PetPreferences, imported: PetPreferences, importedSuiteId?: string): Promise<PetSuite> => {
		const suite = resolveNewImportedSuite(before, imported, importedSuiteId);
		if (!suite) throw new Error("Imported package did not contain a new suite");
		const outcome = await applyLocalPreferenceUpdate(() => preferencesService.appendImportedSuite(suite));
		if (outcome.status !== "committed" && outcome.status !== "unchanged") {
			throw new Error("Imported suite could not be saved");
		}
		// The import installed new package assets on disk after this window
		// built its registry snapshot. Suite avatars resolve through the
		// registry, so merge the new entries before the caller re-renders;
		// otherwise the imported suite shows an empty avatar until restart.
		const refreshDriver = resolveInstalledAssetRegistryRefreshDriver(appDataAssetStoreDriver);
		if (installedAssetRegistry && refreshDriver) {
			await refreshInstalledAssetRegistry(installedAssetRegistry, refreshDriver).catch(() => 0);
		}
		return outcome.snapshot.suiteLibrary.suites[outcome.snapshot.suiteLibrary.suites.length - 1];
	};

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

	const closeHatchPackageReview = (): void => {
		if (hatchPackageReview?.previewUrl) {
			URL.revokeObjectURL(hatchPackageReview.previewUrl.url);
		}

		hatchPackageReview = null;
		root
			.querySelector<HTMLElement>("[data-suite-hatch-review]")
			?.remove();
	};

	const cancelHatchPackageReview = (): void => {
		const cancelFocusAction = hatchPackageReview?.cancelFocusAction;
		closeHatchPackageReview();
		cancelFocusAction?.focus();
	};

	const showHatchPackageReview = (
		openedPackage: OpenedPetSuitePackageReview,
		copy: SuitePackageImportCopy,
		cancelFocusAction: HTMLButtonElement,
	): void => {
		closeHatchPackageReview();

		const previewUrl = createHatchPackageReviewPreviewUrl(openedPackage);
		hatchPackageReview = { openedPackage, previewUrl, copy, cancelFocusAction };

		const review = document.createElement("div");
		review.className = `${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-console-hatch-review-modal`;
		review.dataset.suiteHatchReview = "true";
		review.setAttribute("role", "presentation");
		review.innerHTML = renderHatchPackageReview(openedPackage, previewUrl, copy);

		root.append(review);
		review.querySelector<HTMLElement>("[data-suite-hatch-confirm]")?.focus();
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

			if (hatchPackageReview) {
				cancelHatchPackageReview();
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
			importDirectoryAction,
			hatchImportAction,
			pendingAction: copy.pendingAction,
			pendingActionLabel: copy.pendingActionLabel,
		});

		try {
			const preferencesBeforeImport = getPreferences();
			const importContext = {
				refreshPreferences,
				requiredAppearanceSlots: copy.requiredAppearanceSlots,
			};
			const importResult = copy.importKind === "directory" && suitePackageImporter.importSuitePackageDirectory
				? await suitePackageImporter.importSuitePackageDirectory(
						preferencesBeforeImport,
						importContext,
					)
				: await suitePackageImporter.importSuitePackage(
						preferencesBeforeImport,
						importContext,
					);

			if (importResult.status === "cancelled") {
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

			const importedSuite = await saveImportedSuite(
				preferencesBeforeImport,
				importResult.preferences,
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
			[importDirectoryAction, hatchImportAction].forEach((action) => {
				if (root.contains(action)) {
					action.disabled = false;
				}
			});
			clearSuitePackageImportBusyState(root);
		}
	};

	const openSuitePackageReview = async ({
		copy,
		openReview,
		cancelFocusAction,
	}: {
		copy: SuitePackageImportCopy;
		openReview: () => Promise<
			Awaited<ReturnType<NonNullable<PetSuitePackageImporter["openSuitePackageForReview"]>>>
		>;
		cancelFocusAction: HTMLButtonElement;
	}): Promise<void> => {
		if (getIsImportingSuitePackage()) {
			return;
		}

		setIsImportingSuitePackage(true);
		setSuitePackageImportBusyState({
			root,
			importAction,
			importDirectoryAction,
			hatchImportAction,
			pendingAction: copy.pendingAction,
			pendingActionLabel: "读取中…",
		});

		try {
			const openResult = await openReview();
			if (openResult.status === "cancelled") {
				return;
			}

			if (openResult.status === "failed") {
				toastController.show({
					title: copy.failedTitle,
					message: resolveSuitePackageImportFailureMessage(
						openResult.reason,
						copy,
					),
				});
				return;
			}

			showHatchPackageReview(openResult.package, copy, cancelFocusAction);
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
			[importDirectoryAction, hatchImportAction].forEach((action) => {
				if (root.contains(action)) {
					action.disabled = false;
				}
			});
			clearSuitePackageImportBusyState(root);
		}
	};

	const runReviewedSuitePackageImport = async (
		openedPackage: OpenedPetSuitePackageReview,
		copy: SuitePackageImportCopy,
	): Promise<void> => {
		if (getIsImportingSuitePackage() || !suitePackageImporter.importOpenedSuitePackage) {
			return;
		}

		setIsImportingSuitePackage(true);
		setSuitePackageImportBusyState({
			root,
			importAction,
			importDirectoryAction,
			hatchImportAction,
			pendingAction: copy.pendingAction,
			pendingActionLabel: copy.pendingActionLabel,
		});

		try {
			const preferencesBeforeImport = getPreferences();
			const importResult = await suitePackageImporter.importOpenedSuitePackage(
				preferencesBeforeImport,
				openedPackage,
				{
					refreshPreferences,
					requiredAppearanceSlots: copy.requiredAppearanceSlots,
					trustImportedPersona: resolveReviewedPersonaTrust(root),
					trustImportedKnowledgeSkill: resolveReviewedKnowledgeTrust(root),
				},
			);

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

			if (importResult.status === "cancelled") {
				return;
			}

			const importedSuite = await saveImportedSuite(
				preferencesBeforeImport,
				importResult.preferences,
				importResult.importedSuiteId,
			);
			closeHatchPackageReview();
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
			[importDirectoryAction, hatchImportAction].forEach((action) => {
				if (root.contains(action)) {
					action.disabled = false;
				}
			});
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
			pendingAction: "import",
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

		if (
			!suitePackageImporter.openSuitePackageForReview ||
			!suitePackageImporter.importOpenedSuitePackage
		) {
			void runSuitePackageImport(copy);
			return;
		}

		void openSuitePackageReview({
			copy,
			cancelFocusAction: importAction,
			openReview: () => suitePackageImporter.openSuitePackageForReview?.()
				?? Promise.resolve({ status: "failed" as const }),
		});
	});

	importDirectoryAction.addEventListener("click", () => {
		const copy: SuitePackageImportCopy = {
			failedTitle: "导入失败",
			failedMessage: "导入桌宠包目录失败，请确认目录完整后重试。",
			failedOpenMessage: "无法读取桌宠包目录，请确认目录未损坏后重试。",
			failedArchiveMessage: "桌宠包目录内容无效，请确认目录完整后重试。",
			failedRequiredAppearanceMessage:
				"桌宠包目录缺少必需素材槽位，请确认目录完整后重试。",
			pendingAction: "directory",
			pendingActionLabel: "导入中…",
			importKind: "directory",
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

		if (
			!suitePackageImporter.openSuitePackageDirectoryForReview ||
			!suitePackageImporter.importOpenedSuitePackage
		) {
			void runSuitePackageImport(copy);
			return;
		}

		void openSuitePackageReview({
			copy,
			cancelFocusAction: importDirectoryAction,
			openReview: () => suitePackageImporter.openSuitePackageDirectoryForReview?.()
				?? Promise.resolve({ status: "failed" as const }),
		});
	});

	hatchImportAction.addEventListener("click", () => {
		const copy: SuitePackageImportCopy = {
			failedTitle: "安装失败",
			failedMessage: "生成结果无法安装，请确认 .zpet 文件完整后重试。",
			failedOpenMessage: "无法读取 Hatch .zpet，请重新打包生成结果后重试。",
			failedArchiveMessage: "Hatch .zpet 内容无效，请重新运行 QA 和 package 后重试。",
			failedRequiredAppearanceMessage:
				"Hatch .zpet 缺少必需动作素材，请重新运行 QA 和 package 后重试。",
			pendingAction: "hatch",
			pendingActionLabel: "安装中…",
			requiredAppearanceSlots: HATCH_SINGLE_IMAGE_REQUIRED_APPEARANCE_SLOTS,
			duplicateTitle: "Hatch 桌宠已存在",
			duplicateMessage: "没有重复安装，也没有修改当前桌宠。",
			duplicateMessageWithSummary: (summary) =>
				formatDuplicateSuitePackageMessage({
					actionLabel: "Hatch 桌宠已存在",
					fallbackMessage: "没有重复安装，也没有修改当前桌宠。",
					summary,
				}),
			successTitle: "Hatch 桌宠已安装",
			successMessage: "已安装生成结果，当前桌宠未切换。",
			successMessageWithSuiteName: (suiteName, summary) =>
				formatImportedSuiteSuccessMessage({
					actionLabel: "已安装",
					suiteName,
					summary,
				}),
		};

		if (
			!suitePackageImporter.openSuitePackageForReview ||
			!suitePackageImporter.importOpenedSuitePackage
		) {
			void runSuitePackageImport(copy);
			return;
		}

		void openSuitePackageReview({
			copy,
			cancelFocusAction: hatchImportAction,
			openReview: () => suitePackageImporter.openSuitePackageForReview?.({
				requiredAppearanceSlots: HATCH_SINGLE_IMAGE_REQUIRED_APPEARANCE_SLOTS,
			})
				?? Promise.resolve({ status: "failed" as const }),
		});
	});

	root.addEventListener(
		"click",
		(event) => {
			const target = event.target;
			if (!(target instanceof Element)) {
				return;
			}

			if (target.closest("[data-suite-hatch-cancel]")) {
				cancelHatchPackageReview();
				return;
			}

			if (!target.closest("[data-suite-hatch-confirm]") || !hatchPackageReview) {
				return;
			}

			void runReviewedSuitePackageImport(
				hatchPackageReview.openedPackage,
				hatchPackageReview.copy,
			);
		},
		{ signal },
	);

	signal.addEventListener("abort", closeHatchPackageReview, { once: true });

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

			if (
				actionType !== "delete" ||
				!canShowSuiteDeleteAction(suite, getPreferences().suiteLibrary)
			) {
				return;
			}

			setOpenSuiteMenuId(null);
			setPendingDeleteSuiteId(suiteId);
			syncMarkup();
		});
	});

	deleteCancelActions.forEach((action) => {
		action.addEventListener("click", () => {
			closeSuiteDeleteConfirmation();
		});
	});

	root.querySelector<HTMLButtonElement>("[data-suite-open-workspace]")?.addEventListener("click", async (event) => {
		const button = event.currentTarget as HTMLButtonElement;
		const suiteId = button.dataset.suiteOpenWorkspace;
		if (!suiteId) return;
		button.disabled = true;
		try {
			if (!isTauri()) throw new Error("desktop-required");
			await createTauriAssistantClient().openWorkspace(suiteId);
		} catch {
			toastController.show({ title: "空间未打开", message: "请在桌面应用中打开助理空间。", tone: "neutral" });
		} finally {
			button.disabled = false;
		}
	}, { signal });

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
			(outcome) => {
				if (outcome.status !== "committed" && outcome.status !== "unchanged") {
					toastController.show({ title: "删除失败", message: "套组未删除，请重试。" });
					return;
				}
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
				if (deleteFlowStillOwnsFocus) {
					// syncMarkup 已重挂交互：从当前 DOM 取稳定入口，而不是已被替换的旧引用。
					root
						.querySelector<HTMLButtonElement>("[data-suite-toolbar-menu-trigger]")
						?.focus();
				}
				toastController.show({
					title: "套组已删除",
					message: suite.name,
					tone: "success",
				});
			},
		);
	});

	deleteDialog?.focus();
}

const SUITE_MENU_VIEWPORT_MARGIN = 8;
const SUITE_MENU_TRIGGER_OFFSET = 6;

function clearSuiteMenuPosition(menu: HTMLElement): void {
	menu.style.removeProperty("left");
	menu.style.removeProperty("top");
}

function positionSuiteMenu(trigger: HTMLElement, menu: HTMLElement): void {
	const triggerRect = trigger.getBoundingClientRect();
	const menuRect = menu.getBoundingClientRect();
	const viewportWidth =
		window.innerWidth || document.documentElement.clientWidth || 0;
	const viewportHeight =
		window.innerHeight || document.documentElement.clientHeight || 0;
	const menuWidth = menuRect.width || menu.offsetWidth;
	const menuHeight = menuRect.height || menu.offsetHeight;

	const maxLeft = Math.max(
		SUITE_MENU_VIEWPORT_MARGIN,
		viewportWidth - menuWidth - SUITE_MENU_VIEWPORT_MARGIN,
	);
	const left = clamp(
		triggerRect.right - menuWidth,
		SUITE_MENU_VIEWPORT_MARGIN,
		maxLeft,
	);

	const preferredTop = triggerRect.bottom + SUITE_MENU_TRIGGER_OFFSET;
	const topAbove = triggerRect.top - menuHeight - SUITE_MENU_TRIGGER_OFFSET;
	const maxTop = Math.max(
		SUITE_MENU_VIEWPORT_MARGIN,
		viewportHeight - menuHeight - SUITE_MENU_VIEWPORT_MARGIN,
	);
	const top =
		preferredTop > maxTop && topAbove >= SUITE_MENU_VIEWPORT_MARGIN
			? topAbove
			: clamp(preferredTop, SUITE_MENU_VIEWPORT_MARGIN, maxTop);

	menu.style.left = `${Math.round(left)}px`;
	menu.style.top = `${Math.round(top)}px`;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

function resolveNewImportedSuite(
	beforeImport: PetPreferences,
	afterImport: PetPreferences,
	importedSuiteId?: string,
): PetSuite | null {
	if (importedSuiteId) {
		return afterImport.suiteLibrary.suites.find((suite) => suite.id === importedSuiteId) ?? null;
	}
	const existingSuiteIds = new Set(
		beforeImport.suiteLibrary.suites.map((suite) => suite.id),
	);
	// Importers append the installed suite after the snapshot they refreshed before installation.
	const importedSuite = afterImport.suiteLibrary.suites[afterImport.suiteLibrary.suites.length - 1];
	const importedSuiteName = importedSuite?.name.trim();

	return importedSuite && importedSuiteName && !existingSuiteIds.has(importedSuite.id)
		? importedSuite
		: null;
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
	importDirectoryAction,
	hatchImportAction,
	pendingAction,
	pendingActionLabel,
}: {
	root: HTMLElement;
	importAction: HTMLButtonElement;
	importDirectoryAction: HTMLButtonElement;
	hatchImportAction: HTMLButtonElement;
	pendingAction: "import" | "directory" | "hatch";
	pendingActionLabel: string;
}): void {
	const suitePanel = root.querySelector<HTMLElement>(
		'[data-console-panel="suite"]',
	);

	suitePanel?.setAttribute("aria-busy", "true");
	importAction.disabled = true;
	importDirectoryAction.disabled = true;
	hatchImportAction.disabled = true;

	const pendingButton =
		pendingAction === "hatch"
			? hatchImportAction
			: pendingAction === "directory"
				? importDirectoryAction
				: importAction;
	pendingButton.dataset.suitePackageIdleLabel = pendingButton.textContent ?? "";
	pendingButton.textContent = pendingActionLabel;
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

function createHatchPackageReviewPreviewUrl(
	openedPackage: OpenedPetSuitePackageReview,
): HatchPackageReviewPreviewUrl | null {
	if (!openedPackage.preview) {
		return null;
	}

	return {
		url: URL.createObjectURL(
			new Blob([openedPackage.preview.bytes], {
				type: openedPackage.preview.mime,
			}),
		),
		kind: openedPackage.preview.kind,
		assetId: openedPackage.preview.assetId,
	};
}

function renderHatchPackageReview(
	openedPackage: OpenedPetSuitePackageReview,
	previewUrl: HatchPackageReviewPreviewUrl | null,
	copy: SuitePackageImportCopy,
): string {
	const summary = openedPackage.summary;
	const suiteName = summary.suiteName.trim() || "桌宠包";
	const actionVerb = copy.pendingAction === "hatch" ? "安装" : "导入";
	const packageName = summary.packageName?.trim() || summary.packageId || "未命名包";
	const author = summary.author?.trim() || "未知作者";
	const version = summary.version?.trim() || "未标版本";
	const sourceKind = summary.sourceKind
		? formatSuitePackageSourceKind(summary.sourceKind)
		: "桌宠包";
	const previewAlt = previewUrl?.kind === "asset-fallback"
		? `${suiteName} 的素材预览`
		: `${suiteName} 的包预览`;
	const previewMarkup = previewUrl
		? `<img class="pet-console-hatch-review__image" src="${escapeHtml(previewUrl.url)}" alt="${escapeHtml(previewAlt)}" data-suite-hatch-preview />`
		: `<div class="pet-console-hatch-review__empty" data-suite-hatch-preview-empty>这个桌宠包没有可显示的图片。</div>`;

	return `
		<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim}" type="button" aria-label="取消导入审阅" data-suite-hatch-cancel></button>
		<section class="${PET_CONSOLE_UI_CLASSES.secondaryWindow} pet-console-hatch-review" role="dialog" aria-modal="true" aria-labelledby="suite-hatch-review-title" tabindex="-1">
			<header class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader}">
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCopy}">
					<p class="${PET_CONSOLE_UI_CLASSES.secondaryWindowEyebrow}">Package Review</p>
					<h3 class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}" id="suite-hatch-review-title">${escapeHtml(suiteName)}</h3>
				</div>
				<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowClose}" type="button" aria-label="关闭导入审阅" data-suite-hatch-cancel>×</button>
			</header>
			<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody} pet-console-hatch-review__body">
				<div class="pet-console-hatch-review__media">
					${previewMarkup}
				</div>
				<div class="pet-console-hatch-review__copy">
					<dl class="pet-console-hatch-review__meta" data-suite-hatch-review-meta>
						<div>
							<dt>包名</dt>
							<dd>${escapeHtml(packageName)}</dd>
						</div>
						<div>
							<dt>作者</dt>
							<dd>${escapeHtml(author)}</dd>
						</div>
						<div>
							<dt>版本</dt>
							<dd>${escapeHtml(version)}</dd>
						</div>
						<div>
							<dt>来源</dt>
							<dd>${escapeHtml(sourceKind)}</dd>
						</div>
						<div>
							<dt>素材</dt>
							<dd>${escapeHtml(`${summary.assetCount} 个素材`)}</dd>
						</div>
						<div>
							<dt>图库</dt>
							<dd>${escapeHtml(`${summary.galleryItemCount} 个图库项`)}</dd>
						</div>
					</dl>
					${openedPackage.persona
						? renderHatchPackageReviewPersona(openedPackage.persona, suiteName)
						: ""}
					${openedPackage.knowledgeSkill
						? renderHatchPackageReviewKnowledge(openedPackage.knowledgeSkill)
						: ""}
					<p data-suite-hatch-review-summary>${escapeHtml(formatImportedSuitePackageSummary(summary))}。确认后会安装为新的本地套组，当前桌宠不会自动切换。</p>
				</div>
			</div>
			<footer class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooter} pet-console-hatch-review__actions">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-suite-hatch-cancel>取消</button>
				<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-suite-hatch-confirm>确认${actionVerb}</button>
			</footer>
		</section>
	`.trim();
}

function resolveReviewedPersonaTrust(root: HTMLElement): boolean {
	return Boolean(
		root.querySelector<HTMLInputElement>("[data-suite-hatch-persona-trust]")
			?.checked,
	);
}

function resolveReviewedKnowledgeTrust(root: HTMLElement): boolean {
	return Boolean(
		root.querySelector<HTMLInputElement>("[data-suite-hatch-knowledge-trust]")
			?.checked,
	);
}

const KNOWLEDGE_SPOILER_LABELS: Record<NonNullable<PetKnowledgeSkill["spoilerPolicy"]>, string> = {
	safe: "避免剧透",
	mixed: "部分剧透",
	full: "完整剧透",
};

function renderHatchPackageReviewKnowledge(
	knowledgeSkill: NonNullable<OpenedPetSuitePackageReview["knowledgeSkill"]>,
): string {
	const spoilerLabel = knowledgeSkill.spoilerPolicy
		? KNOWLEDGE_SPOILER_LABELS[knowledgeSkill.spoilerPolicy]
		: "未标记";
	const source = knowledgeSkill.source ?? "未注明";
	const summaryMeta = `${source} · ${spoilerLabel} · ${knowledgeSkill.text.length} 字`;

	return `
		<section class="pet-console-hatch-review__persona" data-suite-hatch-review-knowledge aria-labelledby="suite-hatch-review-knowledge-title">
			<div class="pet-console-hatch-review__persona-head">
				<details class="pet-ui-disclosure pet-console-hatch-review__disclosure">
					<summary class="pet-ui-disclosure__summary">
						<span class="pet-console-hatch-review__persona-copy">
							<span class="pet-console-hatch-review__persona-eyebrow">Knowledge</span>
							<strong class="pet-console-hatch-review__persona-title" id="suite-hatch-review-knowledge-title">检查并启用角色知识</strong>
							<span class="pet-console-hatch-review__persona-summary">${escapeHtml(summaryMeta)}</span>
						</span>
					</summary>
					<div class="pet-ui-disclosure__body pet-console-hatch-review__disclosure-body">
						<dl class="pet-console-hatch-review__meta">
							<div>
								<dt>来源</dt>
								<dd>${escapeHtml(source)}</dd>
							</div>
							<div>
								<dt>剧透等级</dt>
								<dd>${escapeHtml(spoilerLabel)}</dd>
							</div>
						</dl>
						<div class="pet-console-hatch-review__persona-text" data-suite-hatch-review-knowledge-text>${escapeHtml(knowledgeSkill.text)}</div>
						<p class="pet-console-hatch-review__persona-note">包内角色知识来自分享者，启用后仅作为只读资料按需注入聊天上下文，不会执行其中内容，也不新增任何文件权限；原桌宠的私人记忆和助理空间不会随包导入。</p>
					</div>
				</details>
				<label class="pet-console-hatch-review__persona-toggle">
					<input type="checkbox" data-suite-hatch-knowledge-trust checked />
					<span>启用</span>
				</label>
			</div>
		</section>
	`.trim();
}

function renderHatchPackageReviewPersona(
	persona: NonNullable<OpenedPetSuitePackageReview["persona"]>,
	suiteName: string,
): string {
	const traitsDraft = createPetTraitsDraftFromPersona(persona);
	const personaName = traitsDraft.name.trim() || suiteName;
	const shortDescription = traitsDraft.shortDescription.trim();
	const coreTraits = traitsDraft.coreTraits.trim();
	const relationshipToUser = traitsDraft.relationshipToUser.trim();
	const tone = traitsDraft.tone.trim();
	const exampleLines = parseExampleLines(traitsDraft.exampleLines);
	const personaVoiceLength = [coreTraits, relationshipToUser, tone]
		.join("")
		.length;
	const summaryParts = [
		personaName,
		shortDescription ? `身份简介 ${shortDescription.length} 字` : "",
		personaVoiceLength > 0 ? `性格与语气 ${personaVoiceLength} 字` : "",
		exampleLines.length > 0 ? `示例台词 ${exampleLines.length} 条` : "",
	].filter(Boolean);

	return `
		<section class="pet-console-hatch-review__persona" data-suite-hatch-review-persona aria-labelledby="suite-hatch-review-persona-title">
			<div class="pet-console-hatch-review__persona-head">
				<details class="pet-ui-disclosure pet-console-hatch-review__disclosure">
					<summary class="pet-ui-disclosure__summary">
						<span class="pet-console-hatch-review__persona-copy">
							<span class="pet-console-hatch-review__persona-eyebrow">Persona</span>
							<strong class="pet-console-hatch-review__persona-title" id="suite-hatch-review-persona-title">检查并启用人格</strong>
							<span class="pet-console-hatch-review__persona-summary">${escapeHtml(summaryParts.join(" · "))}</span>
						</span>
					</summary>
					<div class="pet-ui-disclosure__body pet-console-hatch-review__disclosure-body">
						<dl class="pet-console-hatch-review__meta">
							<div>
								<dt>名字</dt>
								<dd>${escapeHtml(personaName)}</dd>
							</div>
							${shortDescription ? `
							<div>
								<dt>身份简介</dt>
								<dd>${escapeHtml(shortDescription)}</dd>
							</div>` : ""}
							${coreTraits ? `
							<div class="pet-console-hatch-review__persona-soul">
								<dt>性格</dt>
								<dd>${escapeHtml(coreTraits)}</dd>
							</div>` : ""}
							${relationshipToUser ? `
							<div>
								<dt>与用户的关系</dt>
								<dd>${escapeHtml(relationshipToUser)}</dd>
							</div>` : ""}
							${tone ? `
							<div>
								<dt>语气</dt>
								<dd>${escapeHtml(tone)}</dd>
							</div>` : ""}
							${exampleLines.length > 0 ? `
							<div class="pet-console-hatch-review__persona-examples">
								<dt>示例台词</dt>
								<dd>
									<ul class="pet-console-hatch-review__persona-example-list">${exampleLines
										.map((line) => `<li>${escapeHtml(line)}</li>`)
										.join("")}</ul>
								</dd>
							</div>` : ""}
						</dl>
						<p class="pet-console-hatch-review__persona-note">包内人格来自分享者，启用后作为这只桌宠的 AI 人设；原桌宠的私人记忆不会随包导入。</p>
					</div>
				</details>
				<label class="pet-console-hatch-review__persona-toggle">
					<input type="checkbox" data-suite-hatch-persona-trust checked />
					<span>启用</span>
				</label>
			</div>
		</section>
	`.trim();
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
			"这份桌宠包是旧版格式（v1），已不再支持直接导入。请使用 ops/convert-legacy-zpet.mjs 转换为 v2 后再导入。";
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
