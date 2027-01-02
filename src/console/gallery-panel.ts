import { createGalleryPanelCatalog } from "./action-editor-gallery-catalog-adapter";
import type { ActionEditorBlueprintSelection } from "./action-editor-assets-state";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import { filterGalleryClips } from "./clip-catalog";
import { mountClipPoster } from "./clip-poster";
import { openGalleryClipDetail } from "./gallery-clip-detail";
import { getConsoleGalleryPreferences } from "./preferences-projection";
import { isBuiltinPetSuite } from "../state/pet-preferences";
import { openPetGalleryPreviewWindow } from "../shell/pet-gallery-preview-window";
import { installPetGalleryUploads } from "../gallery/pet-gallery-upload";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type {
	PetGalleryBatchDeleteSubmitOutcome,
	PetPreferencesOperations,
} from "../state/pet-preferences-service-operations";
import type {
	GalleryDeleteRequest,
	PetGalleryMediaFilter,
	PetGallerySourceFilter,
	PetGalleryUsageFilter,
} from "./gallery-contract";
import { findActionEditorPickerItemById } from "./action-editor";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
	createGalleryDetailWindowOptions,
	createGalleryItemId,
	createSuiteScopedGalleryItems,
	formatGalleryItemName,
	getGallerySelectableItemIds,
	resolveActivePetSuite,
	resolveGalleryPanelItems,
	type PetSystemGalleryItem,
} from "./panels";
import { createSelectMenuController } from "./select-menu";
import { collectGalleryAssetUsage } from "../state/pet-gallery-usage";
import { bindComposingTextInput, restoreTextInputSelection } from "../text-input";

export interface MountGalleryPanelInteractionsOptions {
	root: HTMLElement;
	signal: AbortSignal;
	installedAssetRegistry?: InstalledAssetRegistry;
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	autoplay: boolean;
	setGalleryMediaFilter: (filter: PetGalleryMediaFilter) => void;
	navigateToBlueprint: (selection: ActionEditorBlueprintSelection) => void;
	previewActions: HTMLButtonElement[];
	uploadInput: HTMLInputElement | null;
	uploadTriggers: HTMLButtonElement[];
	searchInput: HTMLInputElement | null;
	sourceFilterSelect: HTMLSelectElement | null;
	menuTriggers: HTMLButtonElement[];
	menus: HTMLElement[];
	menuActions: HTMLButtonElement[];
	usageFilterSelect: HTMLSelectElement | null;
	previousPageAction: HTMLButtonElement | null;
	nextPageAction: HTMLButtonElement | null;
	pageActions: HTMLButtonElement[];
	preferencesService: PetPreferencesOperations;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	createGalleryCatalog: () => {
		systemItems: PetSystemGalleryItem[];
	};
	getOpenGalleryMenuId: () => string | null;
	setOpenGalleryMenuId: (menuId: string | null) => void;
	getGallerySourceFilter: () => PetGallerySourceFilter;
	setGallerySourceFilter: (filter: PetGallerySourceFilter) => void;
	getGallerySearchQuery: () => string;
	setGallerySearchQuery: (query: string) => void;
	getGalleryUsageFilter: () => PetGalleryUsageFilter;
	setGalleryUsageFilter: (filter: PetGalleryUsageFilter) => void;
	getGalleryPage: () => number;
	setGalleryPage: (page: number) => void;
	getGallerySelectionMode: () => boolean;
	setGallerySelectionMode: (enabled: boolean) => void;
	getGallerySelectedItemIds: () => readonly string[];
	setGallerySelectedItemIds: (itemIds: readonly string[]) => void;
	toggleGallerySelectedItemId: (itemId: string) => void;
	clearGallerySelection: () => void;
	getPendingGalleryDeleteRequest: () => GalleryDeleteRequest | null;
	setPendingGalleryDeleteRequest: (request: GalleryDeleteRequest | null) => void;
	getIsDeletingGalleryItems: () => boolean;
	setIsDeletingGalleryItems: (isDeleting: boolean) => void;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
}

function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();

		reader.addEventListener(
			"load",
			() => {
				if (typeof reader.result === "string") {
					resolve(reader.result);
					return;
				}

				reject(new Error("Unsupported file reader result"));
			},
			{ once: true },
		);
		reader.addEventListener(
			"error",
			() => reject(reader.error ?? new Error("Failed to read image file")),
			{ once: true },
		);
		reader.readAsDataURL(file);
	});
}

export function mountGalleryPanelInteractions({
	root,
	signal,
	installedAssetRegistry = {},
	installedAssetStoreIndex,
	autoplay,
	setGalleryMediaFilter,
	navigateToBlueprint,
	previewActions,
	uploadInput,
	uploadTriggers,
	searchInput,
	sourceFilterSelect,
	menuTriggers,
	menus,
	menuActions,
	usageFilterSelect,
	previousPageAction,
	nextPageAction,
	pageActions,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	createGalleryCatalog,
	getOpenGalleryMenuId,
	setOpenGalleryMenuId,
	getGallerySourceFilter,
	setGallerySourceFilter,
	getGallerySearchQuery,
	setGallerySearchQuery,
	getGalleryUsageFilter,
	setGalleryUsageFilter,
	getGalleryPage,
	setGalleryPage,
	getGallerySelectionMode,
	setGallerySelectionMode,
	getGallerySelectedItemIds,
	setGallerySelectedItemIds,
	toggleGallerySelectedItemId,
	clearGallerySelection,
	getPendingGalleryDeleteRequest,
	setPendingGalleryDeleteRequest,
	getIsDeletingGalleryItems,
	setIsDeletingGalleryItems,
	syncMarkup,
	toastController,
}: MountGalleryPanelInteractionsOptions): void {
	const sourceFilterMenu = root.querySelector<HTMLElement>(
		"[data-gallery-source-filter-menu]",
	);
	const usageFilterMenu = root.querySelector<HTMLElement>(
		"[data-gallery-usage-filter-menu]",
	);
	const { closeSelectMenus, mountSelectMenu } = createSelectMenuController({
		menus: [sourceFilterMenu, usageFilterMenu].filter(
			(menu): menu is HTMLElement => menu !== null,
		),
	});
	const getSelectableFilteredIds = (): string[] => {
		const preferences = getPreferences();
		const suite = preferences.suiteLibrary.suites.find((item) => item.id === preferences.suiteLibrary.activeSuiteId);
		return suite ? getGallerySelectableItemIds(
			createSuiteScopedGalleryItems(suite),
			collectGalleryAssetUsage(preferences.suiteLibrary),
			{
				usageFilter: getGalleryUsageFilter(),
				sourceFilter: getGallerySourceFilter(),
				searchQuery: getGallerySearchQuery(),
				preferencesSnapshot: getConsoleGalleryPreferences(preferences),
			},
		) : [];
	};
	const focusControl = (selector: string): void => {
		root.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
	};
	// 页头「批量选择」是选择态退出 / 删除完成后的稳定焦点落点。
	const focusGalleryHeaderEnterButton = (): void => {
		focusControl("[data-gallery-selection-action=\"enter\"]");
	};
	const matchesPendingRequest = (request: GalleryDeleteRequest): boolean => {
		const pending = getPendingGalleryDeleteRequest();
		return pending?.suiteId === request.suiteId && pending.itemIds.length === request.itemIds.length &&
			pending.itemIds.every((id, index) => id === request.itemIds[index]);
	};

	const closeGalleryDeleteDialog = (): void => {
		if (getIsDeletingGalleryItems()) {
			return;
		}
		setPendingGalleryDeleteRequest(null);
		syncMarkup();
		focusControl("[data-gallery-selection-delete]");
	};

	const reportBatchDeleteOutcome = (
		outcome: PetGalleryBatchDeleteSubmitOutcome,
		request: GalleryDeleteRequest,
	): void => {
		setIsDeletingGalleryItems(false);
		const ownsCurrentRequest = matchesPendingRequest(request) &&
			getPreferences().suiteLibrary.activeSuiteId === request.suiteId;
		if (outcome.status !== "committed" && outcome.status !== "unchanged") {
			// A stale response still has to release the busy flag, while the
			// current suite's selection and pending request remain untouched.
			syncMarkup();
			toastController.show({
				title: outcome.status === "conflict" ? "媒体库已发生变化" : "移出失败",
				message: outcome.status === "conflict"
					? "套组或图片引用已变化，请检查后重试。"
					: "图片没有移出，当前选择仍保留。",
			});
			return;
		}

		const { summary } = outcome;
		if (ownsCurrentRequest) {
			setGallerySelectionMode(false);
			syncMarkup();
			focusGalleryHeaderEnterButton();
		} else {
			syncMarkup();
		}
		const message = [
			`${summary.removedCount} 张已移除`,
			...(summary.lockedCount ? [`${summary.lockedCount} 张正在被引用或属于系统图片`] : []),
			...(summary.missingCount ? [`${summary.missingCount} 张已不存在`] : []),
		].join("，");
		toastController.show({
			title: summary.removedCount > 0 ? "媒体库已更新" : "没有图片被移出",
			message,
			...(summary.removedCount > 0 ? { tone: "success" as const } : {}),
		});
	};

	const confirmGalleryDelete = async (): Promise<void> => {
		const request = getPendingGalleryDeleteRequest();
		if (!request || getIsDeletingGalleryItems()) {
			return;
		}
		setIsDeletingGalleryItems(true);
		syncMarkup();
		try {
			let batchOutcome: PetGalleryBatchDeleteSubmitOutcome | undefined;
			await applyLocalPreferenceUpdate(async () => {
				batchOutcome = await preferencesService.deleteSuiteGalleryItems(request.suiteId, request.itemIds);
				return batchOutcome;
			});
			if (batchOutcome) reportBatchDeleteOutcome(batchOutcome, request);
		} catch {
			setIsDeletingGalleryItems(false);
			syncMarkup();
			toastController.show({
				title: "移出失败",
				message: "图片没有移出，当前选择仍保留。",
			});
		}
	};

	const syncGalleryMenuState = (): void => {
		menuTriggers.forEach((trigger) => {
			const targetId = trigger.dataset.galleryMenuTrigger;
			trigger.setAttribute(
				"aria-expanded",
				targetId && getOpenGalleryMenuId() === targetId ? "true" : "false",
			);
		});

		menus.forEach((menu) => {
			menu.hidden = menu.dataset.galleryMenu !== getOpenGalleryMenuId();
		});
	};

	const getOpenGalleryMenu = (): HTMLElement | null => {
		const openMenuId = getOpenGalleryMenuId();

		return openMenuId
			? menus.find((menu) => menu.dataset.galleryMenu === openMenuId) ?? null
			: null;
	};

	const focusGalleryMenuItem = (menu: HTMLElement): void => {
		menu.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
	};

	// 关闭菜单后焦点回到触发入口；通过 dataset 匹配 itemId，不把 id 拼进选择器。
	const focusGalleryMenuTrigger = (menuId: string | null): void => {
		if (menuId === null) {
			return;
		}

		menuTriggers
			.find((trigger) => trigger.dataset.galleryMenuTrigger === menuId)
			?.focus();
	};

	const preferences = getPreferences();
	const suite = resolveActivePetSuite(preferences.suiteLibrary);
	const catalog = createGalleryPanelCatalog(
		suite, createGalleryCatalog().systemItems, installedAssetRegistry, getConsoleGalleryPreferences(preferences),
	);
	// 详情窗口的浏览序列沿用图库当前筛选与排序，跨分页也能连续翻看，
	// 与卡片渲染共用 resolveGalleryPanelItems 的同一列表。
	const createGalleryPreviewSequence = (): ReturnType<typeof createGalleryDetailWindowOptions>[] => {
		const preferences = getPreferences();
		const preferencesSnapshot = getConsoleGalleryPreferences(preferences);
		const { filteredItems } = resolveGalleryPanelItems({
			...catalog,
			usage: collectGalleryAssetUsage(preferences.suiteLibrary),
			sourceFilter: getGallerySourceFilter(),
			usageFilter: getGalleryUsageFilter(),
			searchQuery: getGallerySearchQuery(),
			preferencesSnapshot,
		});

		return filteredItems.map(({ item }) =>
			createGalleryDetailWindowOptions(item, preferencesSnapshot),
		);
	};

	const openGalleryDetailWindow = async (
		itemId: string | null,
	): Promise<void> => {
		if (signal.aborted || getPreferences().suiteLibrary.activeSuiteId !== suite.id) return;
		const galleryItem = findActionEditorPickerItemById(
			[...catalog.galleryItems, ...catalog.systemItems],
			itemId,
		);

		if (!galleryItem) {
			return;
		}

		setOpenGalleryMenuId(null);
		syncGalleryMenuState();
		const options = createGalleryDetailWindowOptions(galleryItem, getConsoleGalleryPreferences(getPreferences()));
		const sequence = createGalleryPreviewSequence();
		await openPetGalleryPreviewWindow({
			...options,
			// 目标已不在当前筛选结果里时只带自己：窗口不提供可能误导的相邻跳转。
			sequence: sequence.some((entry) => entry.itemId === options.itemId)
				? sequence
				: [options],
		});
	};

	root.querySelectorAll<HTMLButtonElement>("[data-gallery-media-filter]").forEach(button => {
		button.addEventListener("click", () => {
			const filter = button.dataset.galleryMediaFilter;
			if (button.getAttribute("aria-pressed") === "true") return;
			if (filter !== "all" && filter !== "clip" && filter !== "image") return;
			setGalleryMediaFilter(filter);
			syncMarkup();
			focusControl(`[data-gallery-media-filter="${filter}"]`);
		}, { signal });
	});

	const sequence = filterGalleryClips(catalog.clips, {
		sourceFilter: getGallerySourceFilter(),
		usageFilter: getGalleryUsageFilter(),
		searchQuery: getGallerySearchQuery(),
	});
	const openMedia = (opener: HTMLButtonElement) => {
		if (signal.aborted || getPreferences().suiteLibrary.activeSuiteId !== suite.id) return;
		const id = opener.closest<HTMLElement>("[data-gallery-clip]")?.dataset.galleryClip;
		const initial = id ? sequence.find(item => item.id === id)
			: catalog.imagePortraits.get(opener.dataset.galleryPortrait ?? "");
		if (!initial) return;
		openGalleryClipDetail({
			root, signal, opener, initial, catalog, sequence, autoplay, navigateToBlueprint,
			registry: installedAssetRegistry, index: installedAssetStoreIndex,
			openImage: portrait => portrait.itemId ? openGalleryDetailWindow(portrait.itemId)
				: openPetGalleryPreviewWindow({
					suiteId: suite.id, itemId: null, editable: false, src: portrait.src,
					title: portrait.title, fallbackTitle: portrait.title, originalImageName: portrait.title,
				}),
		});
	};
	root.querySelectorAll<HTMLButtonElement>("[data-gallery-clip-open], [data-gallery-portrait]").forEach(button => {
		const canvas = button.querySelector<HTMLCanvasElement>("[data-gallery-poster]");
		if (canvas) {
			const id = button.closest<HTMLElement>("[data-gallery-clip]")?.dataset.galleryClip;
			const entry = sequence.find(item => item.id === id);
			if (entry) mountClipPoster(canvas, entry.clip, installedAssetRegistry, signal);
		}
		button.addEventListener("click", () => openMedia(button), { signal });
	});

	const closeAllMenus = (): void => {
		setOpenGalleryMenuId(null);
		syncGalleryMenuState();
	};

	root.addEventListener(
		"click",
		(event) => {
			const target = event.target;

			if (!(target instanceof Element)) {
				return;
			}

			if (
				target.closest("[data-gallery-menu]") ||
				target.closest("[data-gallery-menu-trigger]") ||
				target.closest("[data-gallery-source-filter-menu]") ||
				target.closest("[data-gallery-usage-filter-menu]")
			) {
				return;
			}

			closeSelectMenus();
			closeAllMenus();
		},
		{ signal },
	);

	root.addEventListener(
		"click",
		(event) => {
			const target = event.target;
			if (!(target instanceof Element)) return;
			const action = target.closest<HTMLElement>("[data-gallery-selection-action]");
			const selectionToggle = target.closest<HTMLElement>("[data-gallery-selection-toggle]");
			if (selectionToggle) {
				const itemId = selectionToggle.dataset.gallerySelectionToggle ?? "";
				if (itemId && getGallerySelectionMode()) {
					toggleGallerySelectedItemId(itemId);
					syncMarkup();
				}
				return;
			}
			if (!action) return;
			const actionType = action.dataset.gallerySelectionAction;
			if (actionType === "enter") {
				setOpenGalleryMenuId(null);
				setGallerySelectionMode(true);
				setGallerySelectedItemIds([]);
				syncGalleryMenuState();
				syncMarkup();
				focusControl("[data-gallery-selection-all-current]");
				return;
			}
			if (actionType === "exit") {
				setGallerySelectionMode(false);
				syncMarkup();
				focusGalleryHeaderEnterButton();
				return;
			}
			if (actionType === "clear") {
				clearGallerySelection();
				syncMarkup();
				focusControl("[data-gallery-selection-all-current]");
				return;
			}
			if (actionType === "select-all") {
				const ids = getSelectableFilteredIds();
				setGallerySelectedItemIds(Array.from(new Set([...getGallerySelectedItemIds(), ...ids])));
				syncMarkup();
				focusControl("[data-gallery-selection-all-current]");
				return;
			}
			if (actionType === "delete") {
				const itemIds = [...getGallerySelectedItemIds()];
				if (itemIds.length === 0 || getIsDeletingGalleryItems()) return;
				const suiteId = getPreferences().suiteLibrary.activeSuiteId;
				const request = { suiteId, itemIds } satisfies GalleryDeleteRequest;
				setPendingGalleryDeleteRequest(request);
				const dialog = root.querySelector<HTMLElement>("[data-gallery-delete-dialog]");
				if (dialog) dialog.hidden = false;
				syncMarkup();
				focusControl("[data-gallery-delete-dialog] [data-gallery-delete-cancel]");
				return;
			}
			if (actionType === "cancel") {
				closeGalleryDeleteDialog();
				return;
			}
			if (actionType === "confirm") {
				void confirmGalleryDelete();
			}
		},
		{ signal },
	);

	root.addEventListener(
		"keydown",
		(event) => {
			const dialog = root.querySelector<HTMLElement>("[data-gallery-delete-dialog]");
			if (!dialog || dialog.hidden) return;
			if (event.key === "Escape") {
				event.preventDefault();
				closeGalleryDeleteDialog();
				return;
			}
			if (event.key !== "Tab") return;
			const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
				"button:not(:disabled), [href], input:not(:disabled), [tabindex=\"0\"]",
			));
			if (controls.length === 0) return;
			const currentIndex = controls.indexOf(document.activeElement as HTMLElement);
			const nextIndex = event.shiftKey
				? (currentIndex <= 0 ? controls.length - 1 : currentIndex - 1)
				: (currentIndex === controls.length - 1 ? 0 : currentIndex + 1);
			event.preventDefault();
			controls[nextIndex]?.focus();
		},
		{ signal },
	);

	root.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || event.defaultPrevented) {
				// 弹窗打开时 Escape 已由删除确认弹窗的 handler 消费（含 preventDefault）。
				return;
			}

			closeSelectMenus();
			const openMenuId = getOpenGalleryMenuId();
			closeAllMenus();
			if (openMenuId !== null) {
				focusGalleryMenuTrigger(openMenuId);
				return;
			}
			if (getGallerySelectionMode()) {
				setGallerySelectionMode(false);
				syncMarkup();
				focusGalleryHeaderEnterButton();
			}
		},
		{ signal },
	);

	previewActions.forEach((action) => {
		action.addEventListener(
			"click",
			async () => {
				await openGalleryDetailWindow(action.dataset.galleryPreviewOpen ?? null);
			},
			{ signal },
		);
	});

	// 选择态预览：单击保留给选择，双击 / 卡片焦点下的 Enter、Space 打开预览。
	root.addEventListener(
		"dblclick",
		(event) => {
			const target = event.target;
			if (!(target instanceof Element)) return;
			const selectionToggle = target.closest<HTMLElement>("[data-gallery-selection-toggle]");
			if (!selectionToggle || !getGallerySelectionMode()) return;
			void openGalleryDetailWindow(selectionToggle.dataset.gallerySelectionToggle ?? null);
		},
		{ signal },
	);

	root.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			const target = event.target;
			if (!(target instanceof Element)) return;
			const selectionToggle = target.closest<HTMLElement>("[data-gallery-selection-toggle]");
			if (!selectionToggle || !getGallerySelectionMode()) return;
			// 阻止按键再触发按钮 click，避免预览同时切换选择。
			event.preventDefault();
			void openGalleryDetailWindow(selectionToggle.dataset.gallerySelectionToggle ?? null);
		},
		{ signal },
	);

	uploadTriggers.forEach((trigger) => {
		trigger.addEventListener(
			"click",
			() => {
				uploadInput?.click();
			},
			{ signal },
		);
	});

	if (searchInput) {
		bindComposingTextInput(searchInput, {
			signal,
			onCommit: (input, selection) => {
				if (input.value === getGallerySearchQuery()) return;
				setGallerySearchQuery(input.value);
				setGalleryPage(1);
				setOpenGalleryMenuId(null);
				syncMarkup();
				const nextSearchInput = root.querySelector<HTMLInputElement>("[data-gallery-search]");
				if (nextSearchInput) restoreTextInputSelection(nextSearchInput, selection);
			},
		});
	}

	sourceFilterSelect?.addEventListener(
		"change",
		() => {
			const nextFilter = sourceFilterSelect.value as PetGallerySourceFilter;

			if (nextFilter !== getGallerySourceFilter()) {
				setGallerySourceFilter(nextFilter);
				setGalleryPage(1);
				setOpenGalleryMenuId(null);
				syncMarkup();
				// 重挂后把焦点还给来源筛选 trigger，保持筛选切换的键盘连续性。
				focusControl("[data-gallery-source-filter-menu] [data-select-menu-trigger]");
			}
		},
		{ signal },
	);
	mountSelectMenu({
		menu: sourceFilterMenu,
		select: sourceFilterSelect,
		onBeforeOpen: () => {
			closeAllMenus();
		},
	});

	window.addEventListener(
		"keydown",
		(event) => {
			if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
				return;
			}

			const menu = getOpenGalleryMenu();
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

	usageFilterSelect?.addEventListener(
		"change",
		() => {
			const nextFilter = usageFilterSelect.value as PetGalleryUsageFilter;

			if (nextFilter !== getGalleryUsageFilter()) {
				setGalleryUsageFilter(nextFilter);
				setGalleryPage(1);
				setOpenGalleryMenuId(null);
				syncMarkup();
				focusControl("[data-gallery-usage-filter-menu] [data-select-menu-trigger]");
			}
		},
		{ signal },
	);
	mountSelectMenu({
		menu: usageFilterMenu,
		select: usageFilterSelect,
		onBeforeOpen: () => {
			closeAllMenus();
		},
	});

	previousPageAction?.addEventListener(
		"click",
		() => {
			setGalleryPage(getGalleryPage() - 1);
			setOpenGalleryMenuId(null);
			syncMarkup();
		},
		{ signal },
	);

	nextPageAction?.addEventListener(
		"click",
		() => {
			setGalleryPage(getGalleryPage() + 1);
			setOpenGalleryMenuId(null);
			syncMarkup();
		},
		{ signal },
	);

	pageActions.forEach((pageAction) => {
		pageAction.addEventListener(
			"click",
			() => {
				const targetPage = Number(pageAction.dataset.galleryPaginationPage);
				if (!Number.isFinite(targetPage)) {
					return;
				}
				setGalleryPage(targetPage);
				setOpenGalleryMenuId(null);
				syncMarkup();
			},
			{ signal },
		);
	});

	uploadInput?.addEventListener(
		"change",
		async () => {
			const files = Array.from(uploadInput.files ?? []);

			if (files.length === 0) {
				return;
			}
			const target = resolveActivePetSuite(getPreferences().suiteLibrary);
			if (isBuiltinPetSuite(target)) return;

			try {
				const uploadItems = await Promise.all(
					files.map(async (file) => ({
						id: createGalleryItemId(),
						suiteId: target.id,
						name: formatGalleryItemName(file.name),
						originalImageName:
							file.name.trim().length > 0 ? file.name.trim() : "Uploaded image",
						userImageName: "",
						src: await readFileAsDataUrl(file),
					})),
				);
				if (signal.aborted || getPreferences().suiteLibrary.activeSuiteId !== target.id) return;
				const nextGalleryItems = await installPetGalleryUploads(uploadItems);

				const outcome = await applyLocalPreferenceUpdate(() =>
					preferencesService.prependSuiteGalleryItems(target.id, nextGalleryItems),
				);
				if (outcome.status !== "committed" && outcome.status !== "unchanged") {
					throw new Error("preferences commit failed");
				}
				setOpenGalleryMenuId(null);
				setGalleryPage(1);
				uploadInput.value = "";
				syncMarkup();
				toastController.show({
					title: "图片已加入媒体库",
					message: nextGalleryItems.length === 1
						? nextGalleryItems[0]?.originalImageName
						: `${nextGalleryItems.length} 张图片`,
					tone: "success",
				});
			} catch {
				uploadInput.value = "";
				toastController.show({
					title: "上传失败",
					message: "图片没有加入媒体库，请重新选择文件。",
				});
			}
		},
		{ signal },
	);

	menuTriggers.forEach((trigger) => {
		trigger.addEventListener(
			"click",
			() => {
				const targetId = trigger.dataset.galleryMenuTrigger;

				if (!targetId) {
					return;
				}

				const willOpen = getOpenGalleryMenuId() !== targetId;
				closeSelectMenus();
				setOpenGalleryMenuId(willOpen ? targetId : null);
				syncGalleryMenuState();
				if (willOpen) {
					const menu = menus.find((candidate) => candidate.dataset.galleryMenu === targetId);
					if (menu) {
						focusGalleryMenuItem(menu);
					}
				}
			},
			{ signal },
		);
	});

	menuActions.forEach((action) => {
		action.addEventListener(
			"click",
			async () => {
				const actionType = action.dataset.galleryAction;
				const itemId = action.dataset.galleryItemId ?? null;
				if (actionType === "details") {
					setOpenGalleryMenuId(null);
					syncGalleryMenuState();
					focusGalleryMenuTrigger(itemId);
					await openGalleryDetailWindow(itemId);
					return;
				}

				if (actionType === "delete") {
					const galleryItem = getPreferences().galleryItems.find(
						(item) => item.id === itemId,
					);
					const menuCard = action.closest<HTMLElement>("[data-gallery-card]");
					setOpenGalleryMenuId(null);
					syncGalleryMenuState();
					focusGalleryMenuTrigger(itemId);
					// 提交确认后再刷新：异步提交窗口内 getPreferences() 仍是旧快照。
					void applyLocalPreferenceUpdate(() =>
						preferencesService.deleteGalleryItem(
							itemId ?? "",
						),
					).then((outcome) => {
						if (outcome.status === "committed" || outcome.status === "unchanged") {
							// 卡片会随 re-render 消失：只在删除流程仍持有焦点时
							// 恢复到稳定的页头入口，不抢用户已经移走的新焦点。
							const deleteFlowStillOwnsFocus = menuCard
								? menuCard.contains(document.activeElement)
								: false;
							syncMarkup();
							if (deleteFlowStillOwnsFocus) {
								// syncMarkup 已重挂交互：从当前 DOM 取稳定入口。
								root
									.querySelector<HTMLButtonElement>("[data-gallery-selection-action=\"enter\"]")
									?.focus();
							}
						}
					});
					if (galleryItem) {
						toastController.show({
							title: "已从当前套组移除",
							message: formatGalleryItemName(
								galleryItem.userImageName ||
								galleryItem.originalImageName ||
								galleryItem.name,
							),
							tone: "success",
						});
					}
					return;
				}

				setOpenGalleryMenuId(null);
				syncGalleryMenuState();
				focusGalleryMenuTrigger(itemId);
			},
			{ signal },
		);
	});
}
