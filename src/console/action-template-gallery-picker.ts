import type { PetAppearanceConfig, PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetGalleryItem, PetPreferences } from "../state/pet-preferences";
import type { ActionEditorPickerCatalog } from "./action-editor-gallery-catalog-adapter";
import {
	findActionEditorPickerItemById,
	mountActionEditorPickerInteractions,
	renderActionEditorPicker,
	resolveActionEditorPickerViewModel,
} from "./action-editor-picker";
import type { PetSystemGalleryItem } from "./panels";
import { PET_CONSOLE_UI_CLASSES as ui } from "./ui-classes";

type GalleryItem = PetGalleryItem | PetSystemGalleryItem;

export function openActionTemplateGalleryPicker({
	root, slot, appearance, imageSrc, selectedItemId, getCatalog, getPreferences, onSelect, onClose,
}: {
	root: HTMLElement;
	slot: PetVisualSlot;
	appearance: PetAppearanceConfig;
	imageSrc: string | null;
	selectedItemId?: string | null;
	getCatalog: () => ActionEditorPickerCatalog;
	getPreferences: () => Pick<PetPreferences, "gallerySystemItemNames">;
	onSelect: (item: GalleryItem) => void;
	onClose: () => void;
}): () => void {
	const returnFocus = document.activeElement;
	const parent = root.closest<HTMLElement>(".pet-console-shell") ?? root;
	const controller = new AbortController();
	const modal = document.createElement("div");
	modal.className = `${ui.secondaryWindowModal} pet-action-editor-picker-modal console-action-templates__gallery-modal`;
	modal.dataset.actionTemplatesGalleryModal = "";
	let searchQuery = "";
	let currentItemId: string | null = null;
	let closed = false;
	const canSelectItem = (item: GalleryItem): boolean => item.src.trim().length > 0;
	const showUnavailableImage = (): void => {
		const error = modal.querySelector<HTMLElement>("[data-action-templates-gallery-error]")!;
		error.textContent = "图片已不可用，请重新选择。";
		error.hidden = false;
	};
	const catalog = getCatalog();
	modal.innerHTML = `
		<div class="${ui.secondaryWindowScrim}" data-action-templates-gallery-close></div>
		<section class="${ui.secondaryWindow} console-action-templates__gallery-dialog" role="dialog" aria-modal="true" aria-labelledby="action-template-gallery-title" tabindex="-1">
			<header class="${ui.secondaryWindowHeader}">
				<h2 class="${ui.secondaryWindowTitle}" id="action-template-gallery-title">选择预览图片</h2>
				<button class="${ui.secondaryWindowClose}" type="button" data-action-templates-gallery-close aria-label="关闭图片选择">&#215;</button>
			</header>
			<div class="${ui.secondaryWindowBody}">
				${renderActionEditorPicker({
					slot, appearance, actionSummary: "", appliedImageSrc: imageSrc, appliedItemId: selectedItemId ?? undefined,
					...catalog, searchQuery, currentItemId, preferencesSnapshot: getPreferences(),
					variant: "secondary-window", showHeader: false, canSelectItem, fallbackToFirstItem: false,
				})}
			</div>
			<footer class="${ui.secondaryWindowFooter}">
				<p class="console-action-templates__gallery-error" data-action-templates-gallery-error role="alert" hidden></p>
				<button class="${ui.buttonGhost}" type="button" data-action-templates-gallery-close>取消</button>
			</footer>
		</section>`;
	const background = [...parent.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
	const previousInert = background.map((child) => child.hasAttribute("inert"));
	background.forEach((child) => child.setAttribute("inert", ""));
	parent.append(modal);
	const close = (restoreFocus = true): void => {
		if (closed) return;
		closed = true;
		controller.abort();
		modal.remove();
		background.forEach((child, index) => { if (!previousInert[index]) child.removeAttribute("inert"); });
		onClose();
		if (restoreFocus && returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
	};
	const pickerRoot = modal.querySelector<HTMLElement>("[data-action-editor-picker]")!;
	const search = modal.querySelector<HTMLInputElement>("[data-action-editor-picker-search]")!;
	search.setAttribute("aria-label", "搜索图片");
	search.placeholder = "搜索图片";
	mountActionEditorPickerInteractions({
		pickerRoot, pickerSearchInput: search,
		getSearchQuery: () => searchQuery,
		setSearchQuery: (query) => { searchQuery = query; },
		getCurrentItemId: () => currentItemId,
		setCurrentItemId: (itemId) => { currentItemId = itemId; },
		getPreferencesSnapshot: getPreferences,
		canSelectItem,
		resolvePickerState: () => resolveActionEditorPickerViewModel({
			slot, appearance, appliedImageSrc: imageSrc, appliedItemId: selectedItemId ?? undefined, ...getCatalog(),
			searchQuery, currentItemId, preferencesSnapshot: getPreferences(), fallbackToFirstItem: false,
		}),
		onSelectItem: (itemId) => {
			if (closed) return;
			const item = findActionEditorPickerItemById(getCatalog().allItems, itemId);
			if (!item || !canSelectItem(item)) {
				showUnavailableImage();
				return;
			}
			close();
			onSelect(item);
		},
	});
	modal.addEventListener("click", (event) => {
		const button = event.target instanceof Element
			? event.target.closest<HTMLButtonElement>("[data-action-editor-picker-item]")
			: null;
		if (!button || button.disabled) return;
		const item = findActionEditorPickerItemById(getCatalog().allItems, button.dataset.actionEditorPickerItem ?? null);
		if (!item || !canSelectItem(item)) {
			event.stopImmediatePropagation();
			showUnavailableImage();
		}
	}, { capture: true, signal: controller.signal });
	modal.addEventListener("click", (event) => {
		if (event.target instanceof Element && event.target.closest("[data-action-templates-gallery-close]")) close();
	}, { signal: controller.signal });
	window.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopImmediatePropagation();
			close();
			return;
		}
		if (event.key !== "Tab") return;
		const controls = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
		const first = controls[0];
		const last = controls[controls.length - 1];
		if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement as HTMLElement))) {
			event.preventDefault();
			last?.focus();
		} else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement as HTMLElement))) {
			event.preventDefault();
			first?.focus();
		}
	}, { capture: true, signal: controller.signal });
	search.focus();
	return () => close(false);
}
