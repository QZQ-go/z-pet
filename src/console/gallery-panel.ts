import { openPetGalleryPreviewWindow } from "../shell/pet-gallery-preview-window";
import { installPetGalleryUploads } from "../gallery/pet-gallery-upload";
import type { PetGalleryItem, PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type {
	PetGalleryBatchDeleteSubmitOutcome,
	PetPreferencesOperations,
} from "../state/pet-preferences-service-operations";
import type { GalleryDeleteRequest } from "./surface-state";
import { findActionEditorPickerItemById } from "./action-editor";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
	createGalleryDetailWindowOptions,
	createGalleryItemId,
	createSuiteScopedGalleryItems,
	formatGalleryItemName,
	getGallerySelectableItemIds,
	type PetGalleryUsageFilter,
	type PetSystemGalleryItem,
} from "./panels";
import { createSelectMenuController } from "./select-menu";
import { collectGalleryAssetUsage } from "../gallery/pet-gallery-usage";

type GalleryCatalogItem = PetGalleryItem | PetSystemGalleryItem;

export interface MountGalleryPanelInteractionsOptions {
	root: HTMLElement;
	signal: AbortSignal;
	previewActions: HTMLButtonElement[];
	uploadInput: HTMLInputElement | null;
	toolbarMenuTrigger: HTMLButtonElement | null;
	toolbarMenu: HTMLElement | null;
	toolbarUploadAction: HTMLButtonElement | null;
	menuTriggers: HTMLButtonElement[];
	menus: HTMLElement[];
	menuActions: HTMLButtonElement[];
	usageFilterSelect: HTMLSelectElement | null;
	previousPageAction: HTMLButtonElement | null;
	nextPageAction: HTMLButtonElement | null;
	preferencesService: PetPreferencesOperations;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	createGalleryCatalog: () => {
		allItems: readonly GalleryCatalogItem[];
	};
	getOpenGalleryMenuId: () => string | null;
	setOpenGalleryMenuId: (menuId: string | null) => void;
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
	previewActions,
	uploadInput,
	toolbarMenuTrigger,
	toolbarMenu,
	toolbarUploadAction,
	menuTriggers,
	menus,
	menuActions,
	usageFilterSelect,
	previousPageAction,
	nextPageAction,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	createGalleryCatalog,
	getOpenGalleryMenuId,
	setOpenGalleryMenuId,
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
	let isToolbarMenuOpen = false;
	const usageFilterMenu = root.querySelector<HTMLElement>(
		"[data-gallery-usage-filter-menu]",
	);
	const { closeSelectMenus, mountSelectMenu } = createSelectMenuController({
		menus: usageFilterMenu ? [usageFilterMenu] : [],
	});
	const getSelectableFilteredIds = (): string[] => {
		const preferences = getPreferences();
		const suite = preferences.suiteLibrary.suites.find((item) => item.id === preferences.suiteLibrary.activeSuiteId);
		return suite ? getGallerySelectableItemIds(
			createSuiteScopedGalleryItems(suite),
			collectGalleryAssetUsage(preferences.suiteLibrary),
			getGalleryUsageFilter(),
		) : [];
	};
	const focusControl = (selector: string): void => {
		root.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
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
				title: outcome.status === "conflict" ? "图片库已发生变化" : "删除失败",
				message: outcome.status === "conflict"
					? "套组或图片引用已变化，请检查后重试。"
					: "图片没有删除，当前选择仍保留。",
			});
			return;
		}

		const { summary } = outcome;
		if (ownsCurrentRequest) {
			setGallerySelectionMode(false);
			syncMarkup();
			focusControl("[data-gallery-toolbar-menu-trigger]");
		} else {
			syncMarkup();
		}
		const message = [
			`${summary.removedCount} 张已移除`,
			...(summary.lockedCount ? [`${summary.lockedCount} 张正在被引用或属于系统图片`] : []),
			...(summary.missingCount ? [`${summary.missingCount} 张已不存在`] : []),
		].join("，");
		toastController.show({
			title: summary.removedCount > 0 ? "图片库已更新" : "没有图片被删除",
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
				title: "删除失败",
				message: "图片没有删除，当前选择仍保留。",
			});
		}
	};

	const syncGalleryMenuState = (): void => {
		toolbarMenuTrigger?.setAttribute(
			"aria-expanded",
			isToolbarMenuOpen ? "true" : "false",
		);
		if (toolbarMenu) {
			toolbarMenu.hidden = !isToolbarMenuOpen;
		}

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
		if (isToolbarMenuOpen) {
			return toolbarMenu;
		}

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
			toolbarMenuTrigger?.focus();
			return;
		}

		menuTriggers
			.find((trigger) => trigger.dataset.galleryMenuTrigger === menuId)
			?.focus();
	};

	const openGalleryDetailWindow = async (
		itemId: string | null,
	): Promise<void> => {
		const galleryItem = findActionEditorPickerItemById(
			createGalleryCatalog().allItems,
			itemId,
		);

		if (!galleryItem) {
			return;
		}

		setOpenGalleryMenuId(null);
		syncGalleryMenuState();
		await openPetGalleryPreviewWindow(
			createGalleryDetailWindowOptions(galleryItem, {
				gallerySystemItemNames: getPreferences().gallerySystemItemNames,
			}),
		);
	};

	const closeAllMenus = (): void => {
		isToolbarMenuOpen = false;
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
				target.closest("[data-gallery-toolbar-menu]") ||
				target.closest("[data-gallery-toolbar-menu-trigger]") ||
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
			const itemControl = target.closest<HTMLElement>("[data-gallery-selection-item]");
			const selectionToggle = target.closest<HTMLElement>("[data-gallery-selection-toggle]");
			if (itemControl || selectionToggle) {
				const itemId = (itemControl ?? selectionToggle)?.dataset.gallerySelectionItem ??
					(selectionToggle?.dataset.gallerySelectionToggle ?? "");
				if (itemId && getGallerySelectionMode()) {
					toggleGallerySelectedItemId(itemId);
					syncMarkup();
				}
				return;
			}
			if (!action) return;
			const actionType = action.dataset.gallerySelectionAction;
			if (actionType === "enter") {
				isToolbarMenuOpen = false;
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
				focusControl("[data-gallery-toolbar-menu-trigger]");
				return;
			}
			if (actionType === "clear") {
				clearGallerySelection();
				syncMarkup();
				return;
			}
			if (actionType === "select-all") {
				const ids = getSelectableFilteredIds();
				setGallerySelectedItemIds(Array.from(new Set([...getGallerySelectedItemIds(), ...ids])));
				syncMarkup();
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
			if (event.key !== "Escape") {
				return;
			}

			closeSelectMenus();
			const openMenuId = getOpenGalleryMenuId();
			const toolbarMenuWasOpen = isToolbarMenuOpen;
			closeAllMenus();
			if (openMenuId !== null || toolbarMenuWasOpen) {
				focusGalleryMenuTrigger(toolbarMenuWasOpen ? null : openMenuId);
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

	toolbarMenuTrigger?.addEventListener(
		"click",
		() => {
			closeSelectMenus();
			isToolbarMenuOpen = !isToolbarMenuOpen;
			setOpenGalleryMenuId(null);
			syncGalleryMenuState();
			if (isToolbarMenuOpen && toolbarMenu) {
				focusGalleryMenuItem(toolbarMenu);
			}
		},
		{ signal },
	);

	toolbarUploadAction?.addEventListener(
		"click",
		() => {
			closeSelectMenus();
			isToolbarMenuOpen = false;
			setOpenGalleryMenuId(null);
			syncGalleryMenuState();
			toolbarMenuTrigger?.focus();
			uploadInput?.click();
		},
		{ signal },
	);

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

	uploadInput?.addEventListener(
		"change",
		async () => {
			const files = Array.from(uploadInput.files ?? []);

			if (files.length === 0) {
				return;
			}
			const targetSuiteId = getPreferences().suiteLibrary.activeSuiteId;

			try {
				const uploadItems = await Promise.all(
					files.map(async (file) => ({
						id: createGalleryItemId(),
						name: formatGalleryItemName(file.name),
						originalImageName:
							file.name.trim().length > 0 ? file.name.trim() : "Uploaded image",
						userImageName: "",
						src: await readFileAsDataUrl(file),
					})),
				);
				const nextGalleryItems = await installPetGalleryUploads(uploadItems);

				const outcome = await applyLocalPreferenceUpdate(() =>
					preferencesService.appendSuiteGalleryItems(targetSuiteId, nextGalleryItems),
				);
				if (outcome.status !== "committed" && outcome.status !== "unchanged") {
					throw new Error("preferences commit failed");
				}
				setOpenGalleryMenuId(null);
				isToolbarMenuOpen = false;
				uploadInput.value = "";
				syncMarkup();
				toastController.show({
					title: "图片已加入图库",
					message: nextGalleryItems.length === 1
						? nextGalleryItems[0]?.originalImageName
						: `${nextGalleryItems.length} 张图片`,
					tone: "success",
				});
			} catch {
				uploadInput.value = "";
				toastController.show({
					title: "上传失败",
					message: "图片没有加入图库，请重新选择文件。",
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
				isToolbarMenuOpen = false;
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
							// 恢复到稳定的工具条入口，不抢用户已经移走的新焦点。
							const deleteFlowStillOwnsFocus = menuCard
								? menuCard.contains(document.activeElement)
								: false;
							syncMarkup();
							if (deleteFlowStillOwnsFocus) {
								// syncMarkup 已重挂交互：从当前 DOM 取稳定入口。
								root
									.querySelector<HTMLButtonElement>("[data-gallery-toolbar-menu-trigger]")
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
