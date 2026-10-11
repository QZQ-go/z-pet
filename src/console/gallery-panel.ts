import { openPetGalleryPreviewWindow } from "../shell/pet-gallery-preview-window";
import { installPetGalleryUploads } from "../gallery/pet-gallery-upload";
import type { PetGalleryItem, PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import { findActionEditorPickerItemById } from "./action-editor";
import type { PetConsoleToastController } from "./pet-console-toast";
import type { PetGalleryUsageFilter } from "./panels";
import {
	createGalleryDetailWindowOptions,
	createGalleryItemId,
	formatGalleryItemName,
	type PetSystemGalleryItem,
} from "./panels";
import { createSelectMenuController } from "./select-menu";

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
