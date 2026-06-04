import type { PetConsoleToastController } from "./pet-console-toast";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import type { ImportedPetSuitePackageSummary } from "../suite/pet-suite-package-import";
import { canShowSuiteDeleteAction, resolveActivePetSuite } from "./panels";
import { projectPetSuitePolicy } from "../state/pet-preferences";
import type {
	PetSuitePackageImportFailureReason,
	PetSuitePackageExporter,
	PetSuitePackageImporter,
} from "./suite-package-actions";

const HATCH_SINGLE_IMAGE_REQUIRED_APPEARANCE_SLOTS = [
	"idle",
	"working",
	"rest-phone",
	"rest-tiptoe",
	"rest-popsicle",
	"rest-looking",
	"feedback-head-pat",
	"feedback-shy",
	"feedback-phone-call",
	"expression",
	"expression-singing",
	"expression-crying",
	"expression-angry",
	"expression-happy",
	"expression-sleepy",
	"expression-smug",
	"expression-confused",
] as const satisfies readonly PetVisualSlot[];

export interface MountSuitePanelInteractionsOptions {
	root: HTMLElement;
	signal: AbortSignal;
	addDefaultAction: HTMLButtonElement;
	importAction: HTMLButtonElement;
	hatchImportAction: HTMLButtonElement;
	exportAction: HTMLButtonElement;
	switchActions: HTMLButtonElement[];
	suiteMenuTriggers: HTMLButtonElement[];
	suiteMenus: HTMLElement[];
	suiteMenuActions: HTMLButtonElement[];
	deleteCancelActions: HTMLElement[];
	deleteConfirmAction: HTMLButtonElement | null;
	deleteDialog: HTMLElement | null;
	preferencesService: PetPreferencesService;
	applyLocalPreferenceUpdate: (
		update: () => PetPreferences,
	) => PetPreferences;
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
	refreshPreferences: () => PetPreferences;
}

export function mountSuitePanelInteractions({
	root,
	signal,
	addDefaultAction,
	importAction,
	hatchImportAction,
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
}: MountSuitePanelInteractionsOptions): void {
	const syncSuiteMenuState = (): void => {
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
	};

	root.addEventListener(
		"click",
		(event) => {
			const target = event.target;

			if (!(target instanceof Element) || getOpenSuiteMenuId() === null) {
				return;
			}

			if (
				target.closest("[data-suite-menu]") ||
				target.closest("[data-suite-menu-trigger]")
			) {
				return;
			}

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

			if (getPendingDeleteSuiteId() !== null) {
				setPendingDeleteSuiteId(null);
				syncMarkup();
				return;
			}

			if (getOpenSuiteMenuId() === null) {
				return;
			}

			setOpenSuiteMenuId(null);
			syncSuiteMenuState();
		},
		{ signal },
	);

	addDefaultAction.addEventListener("click", () => {
		const nextPreferences = applyLocalPreferenceUpdate(() =>
			preferencesService.addDefaultSuiteFromTemplate(),
		);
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

	const runSuitePackageImport = async (copy: {
			failedTitle: string;
			failedMessage: string;
			failedOpenMessage: string;
			failedArchiveMessage: string;
			failedRequiredAppearanceMessage: string;
			pendingAction: "import" | "hatch";
			pendingActionLabel: string;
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
		}): Promise<void> => {
		if (getIsImportingSuitePackage()) {
			return;
		}

		setIsImportingSuitePackage(true);
		setSuitePackageImportBusyState({
			root,
			importAction,
			hatchImportAction,
			pendingAction: copy.pendingAction,
			pendingActionLabel: copy.pendingActionLabel,
		});

		try {
			const preferencesBeforeImport = getPreferences();
			const importResult = await suitePackageImporter.importSuitePackage(
				preferencesBeforeImport,
				{
					refreshPreferences,
					requiredAppearanceSlots: copy.requiredAppearanceSlots,
				},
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

			if (importResult.status === "duplicate") {
				setOpenSuiteMenuId(null);
				setPendingDeleteSuiteId(null);
				syncMarkup();
				toastController.show({
					title: copy.duplicateTitle,
					message: copy.duplicateMessageWithSummary(importResult.summary),
				});
				return;
			}

			const importedSuite = resolveNewImportedSuite(
				preferencesBeforeImport,
				importResult.preferences,
			);
			applyLocalPreferenceUpdate(() =>
				preferencesService.replacePreferences(importResult.preferences),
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
			if (root.contains(hatchImportAction)) {
				hatchImportAction.disabled = false;
			}
			clearSuitePackageImportBusyState(root);
		}
	};

	importAction.addEventListener("click", () => {
		void runSuitePackageImport({
			failedTitle: "导入失败",
			failedMessage: "导入套组失败，请确认文件完整后重试。",
			failedOpenMessage: "无法读取 .zpet 文件，请确认文件未损坏后重试。",
			failedArchiveMessage: "套组包内容无效，请确认文件完整后重试。",
			failedRequiredAppearanceMessage:
				"套组包缺少必需素材槽位，请确认文件完整后重试。",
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
		});
	});

	hatchImportAction.addEventListener("click", () => {
		void runSuitePackageImport({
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
		});
	});

	exportAction.addEventListener("click", async () => {
		if (getIsExportingSuitePackage()) {
			return;
		}

		setIsExportingSuitePackage(true);
		exportAction.disabled = true;

		try {
			const exportResult = await suitePackageExporter.exportActiveSuite(
				getPreferences(),
			);

			if (exportResult.status === "failed") {
				toastController.show({
					title: "导出失败",
					message: "当前套组素材暂时无法打包，请稍后重试。",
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
				message: "当前套组素材暂时无法打包，请稍后重试。",
			});
		} finally {
			setIsExportingSuitePackage(false);
			if (root.contains(exportAction)) {
				exportAction.disabled = false;
			}
		}
	});

	switchActions.forEach((action) => {
		action.addEventListener("click", () => {
			const suiteId = action.dataset.suiteSwitch;

			if (!suiteId || suiteId === getPreferences().suiteLibrary.activeSuiteId) {
				return;
			}

			const nextPreferences = applyLocalPreferenceUpdate(() =>
				preferencesService.setActiveSuiteId(suiteId),
			);
			const nextSuite = resolveActivePetSuite(nextPreferences.suiteLibrary);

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

	suiteMenuTriggers.forEach((trigger) => {
		trigger.addEventListener("click", () => {
			const targetId = trigger.dataset.suiteMenuTrigger;

			if (!targetId) {
				return;
			}

			setOpenSuiteMenuId(getOpenSuiteMenuId() === targetId ? null : targetId);
			syncSuiteMenuState();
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
				const nextPreferences = applyLocalPreferenceUpdate(() =>
					preferencesService.resetActiveSuiteFromTemplate(),
				);
				const nextSuite = resolveActivePetSuite(nextPreferences.suiteLibrary);

				setOpenSuiteMenuId(null);
				setPendingDeleteSuiteId(null);
				resetActionEditorPickerState();
				clearGalleryMenu();
				syncMarkup();
				toastController.show({
					title: "已恢复默认",
					message: nextSuite.name,
					tone: "success",
				});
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
			setPendingDeleteSuiteId(null);
			syncMarkup();
		});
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
			setPendingDeleteSuiteId(null);
			syncMarkup();
			return;
		}

		applyLocalPreferenceUpdate(() => preferencesService.deleteSuite(suiteId));
		setOpenSuiteMenuId(null);
		setPendingDeleteSuiteId(null);
		resetActionEditorPickerState();
		syncMarkup();
		toastController.show({
			title: "套组已删除",
			message: suite.name,
			tone: "success",
		});
	});

	deleteDialog?.focus();
}

function resolveNewImportedSuite(
	beforeImport: PetPreferences,
	afterImport: PetPreferences,
): { id: string; name: string } | null {
	const existingSuiteIds = new Set(
		beforeImport.suiteLibrary.suites.map((suite) => suite.id),
	);
	const importedSuite = afterImport.suiteLibrary.suites.find(
		(suite) => !existingSuiteIds.has(suite.id),
	);
	const importedSuiteName = importedSuite?.name.trim();

	return importedSuite && importedSuiteName
		? { id: importedSuite.id, name: importedSuiteName }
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
	root.querySelector<HTMLButtonElement>('[data-console-nav="assets"]')?.focus();
}

function setSuitePackageImportBusyState({
	root,
	importAction,
	hatchImportAction,
	pendingAction,
	pendingActionLabel,
}: {
	root: HTMLElement;
	importAction: HTMLButtonElement;
	hatchImportAction: HTMLButtonElement;
	pendingAction: "import" | "hatch";
	pendingActionLabel: string;
}): void {
	const suitePanel = root.querySelector<HTMLElement>(
		'[data-console-panel="suite"]',
	);

	suitePanel?.setAttribute("aria-busy", "true");
	importAction.disabled = true;
	hatchImportAction.disabled = true;

	const pendingButton =
		pendingAction === "hatch" ? hatchImportAction : importAction;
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
	const previewCopy = summary.hasPreview ? "、含预览图" : "";

	return `含 ${summary.assetCount} 个素材、${summary.galleryItemCount} 个图库项${previewCopy}`;
}

function resolveSuitePackageImportFailureMessage(
	reason: PetSuitePackageImportFailureReason | undefined,
	copy: {
		failedMessage: string;
		failedOpenMessage: string;
		failedArchiveMessage: string;
		failedRequiredAppearanceMessage: string;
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

	return copy.failedMessage;
}
