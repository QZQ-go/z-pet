import type { PetConsoleToastController } from "../pet-console-toast";
import { clampDividerPercent, type PetPreferences } from "../pet-preferences";
import type { PetPreferencesService } from "../pet-preferences-service";

export interface MountDividerPanelInteractionsOptions {
	dividerPreviewFrame: HTMLElement;
	dividerHandle: HTMLElement;
	preferencesService: PetPreferencesService;
	applyLocalPreferenceUpdate: (
		update: () => PetPreferences,
	) => PetPreferences;
	getPreferences: () => PetPreferences;
	syncDividerPanel: () => void;
	toastController: PetConsoleToastController;
}

export function syncDividerPanel({
	root,
	preferences,
}: {
	root: HTMLElement;
	preferences: PetPreferences;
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
	const shyAreaPercent = 100 - preferences.dividerPercent;

	dividerPreview?.style.setProperty(
		"--divider-percent",
		String(preferences.dividerPercent),
	);
	dividerHandle?.setAttribute(
		"aria-valuenow",
		String(preferences.dividerPercent),
	);
	dividerHandle?.setAttribute(
		"aria-valuetext",
		`Head area ${preferences.dividerPercent}%, Shy area ${shyAreaPercent}%`,
	);

	if (dividerHeadLabel) {
		dividerHeadLabel.textContent = `${preferences.dividerPercent}%`;
	}

	if (dividerBodyLabel) {
		dividerBodyLabel.textContent = `${shyAreaPercent}%`;
	}
}

export function mountDividerPanelInteractions({
	dividerPreviewFrame,
	dividerHandle,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	syncDividerPanel,
	toastController,
}: MountDividerPanelInteractionsOptions): () => void {
	let lastCommittedDividerPercentToast = getPreferences().dividerPercent;
	let isDraggingDivider = false;
	let detachDragListeners: (() => void) | null = null;

	const clearDragListeners = (): void => {
		detachDragListeners?.();
		detachDragListeners = null;
	};

	const getDividerPercentFromClientY = (clientY: number): number => {
		const rect = dividerPreviewFrame.getBoundingClientRect();

		if (rect.height <= 0) {
			return getPreferences().dividerPercent;
		}

		return clampDividerPercent(
			Math.round(((clientY - rect.top) / rect.height) * 100),
		);
	};

	const applyDividerPercent = (nextDividerPercent: number): void => {
		const clampedDividerPercent = clampDividerPercent(nextDividerPercent);

		if (clampedDividerPercent === getPreferences().dividerPercent) {
			return;
		}

		applyLocalPreferenceUpdate(() =>
			preferencesService.setDividerPercent(clampedDividerPercent),
		);
		syncDividerPanel();
	};

	const commitDividerPercentToast = (): void => {
		const nextDividerPercent = getPreferences().dividerPercent;

		if (nextDividerPercent === lastCommittedDividerPercentToast) {
			return;
		}

		lastCommittedDividerPercentToast = nextDividerPercent;
		toastController.show({
			title: "分区比例已保存",
			message: `Head area ${nextDividerPercent}%`,
			tone: "success",
		});
	};

	const stopDividerDrag = (): void => {
		if (!isDraggingDivider) {
			return;
		}

		isDraggingDivider = false;
		delete dividerPreviewFrame.dataset.dividerDragging;
		dividerHandle.setAttribute("aria-grabbed", "false");
		clearDragListeners();
		commitDividerPercentToast();
	};

	const handleDividerMouseMove = (event: MouseEvent): void => {
		if (!isDraggingDivider) {
			return;
		}

		event.preventDefault();
		applyDividerPercent(getDividerPercentFromClientY(event.clientY));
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
		applyDividerPercent(getDividerPercentFromClientY(event.clientY));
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
			nextDividerPercent = getPreferences().dividerPercent - step;
		} else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
			nextDividerPercent = getPreferences().dividerPercent + step;
		} else if (event.key === "PageUp") {
			nextDividerPercent = getPreferences().dividerPercent - 10;
		} else if (event.key === "PageDown") {
			nextDividerPercent = getPreferences().dividerPercent + 10;
		} else if (event.key === "Home") {
			nextDividerPercent = 0;
		} else if (event.key === "End") {
			nextDividerPercent = 100;
		}

		if (nextDividerPercent === null) {
			return;
		}

		event.preventDefault();
		applyDividerPercent(nextDividerPercent);
		commitDividerPercentToast();
	};

	dividerHandle.addEventListener("mousedown", startDividerDrag);
	dividerHandle.addEventListener("keydown", handleDividerKeydown);

	return () => {
		clearDragListeners();
	};
}
