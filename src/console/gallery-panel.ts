import { openPetGalleryPreviewWindow } from "../shell/pet-gallery-preview-window";
import type { PetGalleryItem, PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import { findActionEditorPickerItemById } from "./action-editor";
import type { PetConsoleToastController } from "./pet-console-toast";
import {
	createGalleryDetailWindowOptions,
	createGalleryItemId,
	formatGalleryItemName,
	type PetSystemGalleryItem,
} from "./panels";

type GalleryCatalogItem = PetGalleryItem | PetSystemGalleryItem;

export interface MountGalleryPanelInteractionsOptions {
	root: HTMLElement;
	signal: AbortSignal;
	previewActions: HTMLButtonElement[];
	uploadInput: HTMLInputElement | null;
	menuTriggers: HTMLButtonElement[];
	menus: HTMLElement[];
	menuActions: HTMLButtonElement[];
	preferencesService: PetPreferencesService;
	applyLocalPreferenceUpdate: (
		update: () => PetPreferences,
	) => PetPreferences;
	getPreferences: () => PetPreferences;
	createGalleryCatalog: () => {
		allItems: readonly GalleryCatalogItem[];
	};
	getOpenGalleryMenuId: () => string | null;
	setOpenGalleryMenuId: (menuId: string | null) => void;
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
	menuTriggers,
	menus,
	menuActions,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	createGalleryCatalog,
	getOpenGalleryMenuId,
	setOpenGalleryMenuId,
	syncMarkup,
	toastController,
}: MountGalleryPanelInteractionsOptions): void {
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

	root.addEventListener(
		"click",
		(event) => {
			const target = event.target;

			if (!(target instanceof Element) || getOpenGalleryMenuId() === null) {
				return;
			}

			if (
				target.closest("[data-gallery-menu]") ||
				target.closest("[data-gallery-menu-trigger]")
			) {
				return;
			}

			setOpenGalleryMenuId(null);
			syncGalleryMenuState();
		},
		{ signal },
	);

	root.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || getOpenGalleryMenuId() === null) {
				return;
			}

			setOpenGalleryMenuId(null);
			syncGalleryMenuState();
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

	uploadInput?.addEventListener(
		"change",
		async () => {
			const files = Array.from(uploadInput.files ?? []);

			if (files.length === 0) {
				return;
			}

			try {
				const nextGalleryItems = await Promise.all(
					files.map(async (file) => ({
						id: createGalleryItemId(),
						name: formatGalleryItemName(file.name),
						originalImageName:
							file.name.trim().length > 0 ? file.name.trim() : "Uploaded image",
						userImageName: "",
						src: await readFileAsDataUrl(file),
					})),
				);

				applyLocalPreferenceUpdate(() =>
					preferencesService.setGalleryItems([
						...getPreferences().galleryItems,
						...nextGalleryItems,
					]),
				);
				setOpenGalleryMenuId(null);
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

				setOpenGalleryMenuId(
					getOpenGalleryMenuId() === targetId ? null : targetId,
				);
				syncGalleryMenuState();
			},
			{ signal },
		);
	});

	menuActions.forEach((action) => {
		action.addEventListener(
			"click",
			async () => {
				const actionType = action.dataset.galleryAction;
				if (actionType === "details") {
					await openGalleryDetailWindow(action.dataset.galleryItemId ?? null);
					return;
				}

				if (actionType === "delete") {
					const galleryItem = getPreferences().galleryItems.find(
						(item) => item.id === action.dataset.galleryItemId,
					);
					applyLocalPreferenceUpdate(() =>
						preferencesService.deleteGalleryItem(
							action.dataset.galleryItemId ?? "",
						),
					);
					setOpenGalleryMenuId(null);
					syncMarkup();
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
			},
			{ signal },
		);
	});
}
