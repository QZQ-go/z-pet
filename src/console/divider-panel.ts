import {
	type PetAppearanceConfig,
	resolveAssetForSlot,
} from "../asset-store/pet-appearance";
import type { PetConsoleToastController } from "./pet-console-toast";
import { clampDividerPercent, type PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";

export function renderDividerPanel({
	appearance,
	dividerPercent,
}: {
	appearance: PetAppearanceConfig;
	dividerPercent: number;
}): string {
	const idlePreviewSrc = resolveAssetForSlot(appearance, "idle").src;
	const shyAreaPercent = 100 - dividerPercent;

	return `
		<section class="pet-console-panel" data-console-panel="divider" data-console-panel-tone="advanced">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Advanced</p>
					<h2>高级设置</h2>
					<p class="pet-console-section__caption">这里收纳低频技术项。现在可以直接拖动待机预览里的分割线，并继续提供实时标签与本地持久化。</p>
				</div>
			</div>
			<div class="pet-console-divider-grid">
				<div class="pet-console-divider-preview" data-divider-preview style="--divider-percent: ${dividerPercent}">
					<span class="pet-console-divider-preview__help" data-divider-help tabindex="0" aria-label="查看分割线拖动说明" aria-describedby="console-divider-help-tooltip"><svg data-divider-help-icon viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10 8.7v5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10" cy="5.9" r="1" fill="currentColor"/></svg></span>
					<span class="pet-console-divider-preview__tooltip" id="console-divider-help-tooltip" data-divider-help-tooltip role="tooltip">把鼠标放到预览中的横线上拖动；键盘用户可聚焦横线后用 ↑ / ↓ 或 PageUp / PageDown 调整。</span>
					<p class="pet-console-asset-card__preview-label">Idle preview</p>
					<div class="pet-console-divider-preview__frame" data-divider-preview-frame>
						<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--head" aria-hidden="true"></div>
						<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--body" aria-hidden="true"></div>
						<img
							class="pet-console-divider-preview__image"
							data-divider-preview-image
							src="${idlePreviewSrc}"
							alt="Idle divider preview"
						/>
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
					</div>
				</div>
			</div>
		</section>
	`.trim();
}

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
