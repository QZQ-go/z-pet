import type { PetConsoleToastController } from "./pet-console-toast";
import { clampDividerPercent, type PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export function renderDividerEditor({
	dividerPercent,
}: {
	dividerPercent: number;
}): string {
	const shyAreaPercent = 100 - dividerPercent;

	return `
		<div class="pet-console-divider-editor" data-divider-editor data-divider-preview-frame hidden>
			<div class="pet-console-divider-preview" data-divider-preview style="--divider-percent: ${dividerPercent}">
				<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--head" aria-hidden="true"></div>
				<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--body" aria-hidden="true"></div>
				<div
					class="pet-console-divider-preview__line"
					data-divider-handle
					role="slider"
					tabindex="0"
					aria-label="调整桌宠分割线"
					aria-orientation="vertical"
					aria-valuemin="0"
					aria-valuemax="100"
					aria-valuenow="${dividerPercent}"
					aria-valuetext="Head area ${dividerPercent}%, Shy area ${shyAreaPercent}%"
					aria-grabbed="false"
				></div>
				<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--head" data-divider-preview-head>
					<span>Head pat</span>
					<strong>${dividerPercent}%</strong>
				</div>
				<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--body" data-divider-preview-body>
					<span>Shy zone</span>
					<strong>${shyAreaPercent}%</strong>
				</div>
				<div class="pet-console-divider-editor__toolbar">
					<span class="pet-console-divider-preview__help" data-divider-help tabindex="0" aria-label="查看分割线拖动说明" aria-describedby="console-divider-help-tooltip"><svg data-divider-help-icon viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10 8.7v5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10" cy="5.9" r="1" fill="currentColor"/></svg></span>
					<span class="pet-console-divider-preview__tooltip" id="console-divider-help-tooltip" data-divider-help-tooltip role="tooltip">把鼠标放到预览中的横线上拖动；键盘用户可聚焦横线后用 ↑ / ↓ 或 PageUp / PageDown 调整。</span>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-divider-cancel>取消</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-divider-save>保存</button>
				</div>
			</div>
		</div>
	`.trim();
}

export interface MountDividerPanelInteractionsOptions {
	dividerPreviewFrame: HTMLElement;
	dividerHandle: HTMLElement;
	dividerEditor: HTMLElement;
	menuTrigger: HTMLButtonElement;
	menu: HTMLElement;
	openAction: HTMLButtonElement;
	cancelAction: HTMLButtonElement;
	saveAction: HTMLButtonElement;
	preferencesService: PetPreferencesOperations;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	toastController: PetConsoleToastController;
}

export function syncDividerPanel({
	root,
	dividerPercent,
}: {
	root: HTMLElement;
	dividerPercent: number;
}): void {
	const dividerPreview = root.querySelector<HTMLElement>(
		"[data-divider-preview]",
	);
	const dividerHandle = root.querySelector<HTMLElement>(
		"[data-divider-handle]",
	);
	const dividerHeadLabel = root.querySelector<HTMLElement>(
		"[data-divider-preview-head] strong",
	);
	const dividerBodyLabel = root.querySelector<HTMLElement>(
		"[data-divider-preview-body] strong",
	);
	const shyAreaPercent = 100 - dividerPercent;

	dividerPreview?.style.setProperty(
		"--divider-percent",
		String(dividerPercent),
	);
	dividerHandle?.setAttribute(
		"aria-valuenow",
		String(dividerPercent),
	);
	dividerHandle?.setAttribute(
		"aria-valuetext",
		`Head area ${dividerPercent}%, Shy area ${shyAreaPercent}%`,
	);

	if (dividerHeadLabel) {
		dividerHeadLabel.textContent = `${dividerPercent}%`;
	}

	if (dividerBodyLabel) {
		dividerBodyLabel.textContent = `${shyAreaPercent}%`;
	}
}

export function mountDividerPanelInteractions({
	dividerPreviewFrame,
	dividerHandle,
	dividerEditor,
	menuTrigger,
	menu,
	openAction,
	cancelAction,
	saveAction,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	toastController,
}: MountDividerPanelInteractionsOptions): () => void {
	let draftDividerPercent = getPreferences().dividerPercent;
	let isDraggingDivider = false;
	let detachDragListeners: (() => void) | null = null;

	const clearDragListeners = (): void => {
		detachDragListeners?.();
		detachDragListeners = null;
	};

	const getDividerPercentFromClientY = (clientY: number): number => {
		const rect = dividerPreviewFrame.getBoundingClientRect();

		if (rect.height <= 0) {
			return draftDividerPercent;
		}

		return clampDividerPercent(
			Math.round(((clientY - rect.top) / rect.height) * 100),
		);
	};

	const syncDividerDraft = (): void => {
		syncDividerPanel({
			root: dividerEditor,
			dividerPercent: draftDividerPercent,
		});
	};

	const applyDividerDraft = (nextDividerPercent: number): void => {
		const clampedDividerPercent = clampDividerPercent(nextDividerPercent);

		if (clampedDividerPercent === draftDividerPercent) {
			return;
		}

		draftDividerPercent = clampedDividerPercent;
		syncDividerDraft();
	};

	const setMenuOpen = (isOpen: boolean): void => {
		menu.hidden = !isOpen;
		menuTrigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
	};

	const setEditorOpen = (isOpen: boolean): void => {
		if (!isOpen) {
			stopDividerDrag();
		}

		dividerEditor.hidden = !isOpen;
		menuTrigger.hidden = isOpen;

		if (isOpen) {
			draftDividerPercent = getPreferences().dividerPercent;
			syncDividerDraft();
		}
	};

	const stopDividerDrag = (): void => {
		if (!isDraggingDivider) {
			return;
		}

		isDraggingDivider = false;
		delete dividerPreviewFrame.dataset.dividerDragging;
		dividerHandle.setAttribute("aria-grabbed", "false");
		clearDragListeners();
	};

	const handleDividerMouseMove = (event: MouseEvent): void => {
		if (!isDraggingDivider) {
			return;
		}

		event.preventDefault();
		applyDividerDraft(getDividerPercentFromClientY(event.clientY));
	};

	const handleDividerMouseUp = (event: MouseEvent): void => {
		if (!isDraggingDivider) {
			return;
		}

		event.preventDefault();
		stopDividerDrag();
	};

	const startDividerDrag = (event: MouseEvent): void => {
		if (event.button !== 0) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		clearDragListeners();
		isDraggingDivider = true;
		dividerPreviewFrame.dataset.dividerDragging = "true";
		dividerHandle.setAttribute("aria-grabbed", "true");
		applyDividerDraft(getDividerPercentFromClientY(event.clientY));
		window.addEventListener("mousemove", handleDividerMouseMove);
		window.addEventListener("mouseup", handleDividerMouseUp);
		detachDragListeners = () => {
			window.removeEventListener("mousemove", handleDividerMouseMove);
			window.removeEventListener("mouseup", handleDividerMouseUp);
		};
	};

	const handleDividerKeydown = (event: KeyboardEvent): void => {
		const step = event.shiftKey ? 10 : 1;
		let nextDividerPercent: number | null = null;

		if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
			nextDividerPercent = draftDividerPercent - step;
		} else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
			nextDividerPercent = draftDividerPercent + step;
		} else if (event.key === "PageUp") {
			nextDividerPercent = draftDividerPercent - 10;
		} else if (event.key === "PageDown") {
			nextDividerPercent = draftDividerPercent + 10;
		} else if (event.key === "Home") {
			nextDividerPercent = 0;
		} else if (event.key === "End") {
			nextDividerPercent = 100;
		} else if (event.key === "Escape") {
			event.preventDefault();
			setEditorOpen(false);
			menuTrigger.focus();
			return;
		}

		if (nextDividerPercent === null) {
			return;
		}

		event.preventDefault();
		applyDividerDraft(nextDividerPercent);
	};

	const saveDividerDraft = (): void => {
		const persistedDividerPercent = getPreferences().dividerPercent;

		if (draftDividerPercent !== persistedDividerPercent) {
			void applyLocalPreferenceUpdate(() =>
				preferencesService.setDividerPercent(draftDividerPercent),
			);
		}

		setEditorOpen(false);
		menuTrigger.focus();
		toastController.show({
			title: "分区比例已保存",
			message: `Head area ${draftDividerPercent}%`,
			tone: "success",
		});
	};

	const closeMenu = (): void => {
		setMenuOpen(false);
	};

	const handleMenuKeydown = (event: KeyboardEvent): void => {
		if (event.key === "Escape" && !menu.hidden) {
			event.preventDefault();
			event.stopPropagation();
			setMenuOpen(false);
			menuTrigger.focus();
		} else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
			event.preventDefault();
			setMenuOpen(true);
			openAction.focus();
		}
	};

	menuTrigger.addEventListener("click", (event) => {
		event.stopPropagation();
		setMenuOpen(menu.hidden);
	});
	menuTrigger.addEventListener("keydown", handleMenuKeydown);
	menu.addEventListener("keydown", handleMenuKeydown);
	openAction.addEventListener("click", () => {
		setMenuOpen(false);
		setEditorOpen(true);
		dividerHandle.focus();
	});
	cancelAction.addEventListener("click", () => {
		setEditorOpen(false);
		menuTrigger.focus();
	});
	saveAction.addEventListener("click", saveDividerDraft);
	dividerHandle.addEventListener("mousedown", startDividerDrag);
	dividerHandle.addEventListener("keydown", handleDividerKeydown);
	window.addEventListener("click", closeMenu);
	syncDividerDraft();

	return () => {
		clearDragListeners();
		window.removeEventListener("click", closeMenu);
	};
}
