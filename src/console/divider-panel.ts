import type { PetConsoleToastController } from "./pet-console-toast";
import { clampDividerPercent, type PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetPreferencesOperations } from "../state/pet-preferences-service-operations";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import type { PetTouchBouncePreferences } from "../runtime/pet-runtime-contract";
import { mountTouchBounceSettings, renderTouchBounceSettingsRows } from "./touch-bounce-settings";

const DIVIDER_WINDOW_TITLE_ID = "pet-console-divider-title";
const DIVIDER_HINT_ID = "pet-console-divider-hint";

function formatDividerValueText(dividerPercent: number): string {
	const normalizedPercent = clampDividerPercent(dividerPercent);
	return `头部区域 ${normalizedPercent}%，身体区域 ${100 - normalizedPercent}%`;
}

export function formatDividerSummary(dividerPercent: number): string {
	return `头部 ${clampDividerPercent(dividerPercent)}%，其余归身体`;
}

export function renderDividerSettingsGroup({
	dividerPercent,
	touchBounce,
}: {
	dividerPercent: number;
	touchBounce: PetTouchBouncePreferences;
}): string {
	return `
			<section class="pet-ui-settings-group pet-console-advanced-group" data-divider-workspace>
				<div class="pet-ui-settings-group__header pet-console-advanced-group__header pet-console-pet-interaction-header">
					<h2>桌宠交互</h2>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" aria-label="恢复默认轻弹设置" data-touch-bounce-reset>恢复默认</button>
				</div>
				<div class="pet-ui-settings-block pet-console-advanced-block">
					<div class="pet-ui-settings-row pet-console-advanced-row">
						<div class="pet-ui-settings-row__copy pet-console-advanced-row__copy">
							<strong>点击区域划分</strong>
							<span data-divider-summary>${formatDividerSummary(dividerPercent)}</span>
						</div>
						<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions">
							<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" type="button" data-divider-open>调整</button>
						</div>
					</div>
					${renderTouchBounceSettingsRows(touchBounce)}
				</div>
			</section>
	`.trim();
}

function renderDividerCalibrationWindow({
	dividerPercent,
	idlePreviewSrc,
}: {
	dividerPercent: number;
	idlePreviewSrc: string;
}): string {
	const shyAreaPercent = 100 - dividerPercent;
	const escapedPreviewSrc = escapeHtml(idlePreviewSrc);

	return `
			<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowScrim}" data-divider-close></div>
			<div
				class="${PET_CONSOLE_UI_CLASSES.secondaryWindowCompact} ${PET_CONSOLE_UI_CLASSES.compactControls} pet-ui-standard-actions pet-console-divider-window"
				role="dialog"
				aria-modal="true"
				aria-labelledby="${DIVIDER_WINDOW_TITLE_ID}"
				tabindex="-1"
			>
				<header class="${PET_CONSOLE_UI_CLASSES.secondaryWindowHeader}">
					<h2 id="${DIVIDER_WINDOW_TITLE_ID}" class="${PET_CONSOLE_UI_CLASSES.secondaryWindowTitle}">点击区域划分</h2>
					<button class="${PET_CONSOLE_UI_CLASSES.secondaryWindowClose}" type="button" data-divider-close aria-label="关闭点击区域划分窗口">×</button>
				</header>
				<div class="${PET_CONSOLE_UI_CLASSES.secondaryWindowBody}">
					<div class="pet-console-divider-editor" data-divider-editor>
						<div class="pet-console-divider-preview" data-divider-preview style="--divider-percent: ${dividerPercent}">
							<div class="pet-console-divider-preview__frame" data-divider-preview-frame>
								<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--head" aria-hidden="true"></div>
								<div class="pet-console-divider-preview__zone pet-console-divider-preview__zone--body" aria-hidden="true"></div>
								<img class="pet-console-divider-preview__image" src="${escapedPreviewSrc}" alt="当前桌宠静息预览" draggable="false" />
								<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--head" data-divider-preview-head>
									<span>头部</span>
									<strong>${dividerPercent}%</strong>
								</div>
								<div class="pet-console-divider-preview__copy pet-console-divider-preview__copy--body" data-divider-preview-body>
									<span>身体</span>
									<strong>${shyAreaPercent}%</strong>
								</div>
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
									aria-valuetext="${formatDividerValueText(dividerPercent)}"
									aria-grabbed="false"
									aria-describedby="${DIVIDER_HINT_ID}"
								></div>
							</div>
						</div>
						<p class="pet-console-divider-preview__hint" id="${DIVIDER_HINT_ID}">桌宠静息时，点击上半身或下半身会按交互蓝图中的绑定回应。拖动横线可调整分界，也可聚焦横线后用 ↑ / ↓ 或 PageUp / PageDown 调整。</p>
					</div>
				</div>
				<footer class="${PET_CONSOLE_UI_CLASSES.secondaryWindowFooter}">
					<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-divider-cancel>取消</button>
					<button class="${PET_CONSOLE_UI_CLASSES.buttonPrimary}" type="button" data-divider-save>保存</button>
				</footer>
			</div>
	`.trim();
}

export interface MountDividerPanelInteractionsOptions {
	root: HTMLElement;
	/** 参照图：当前套组的 idle 素材。 */
	idlePreviewSrc: string;
	preferencesService: PetPreferencesOperations;
	applyLocalPreferenceUpdate: (
		update: () => Promise<PetPreferencesSubmitOutcome>,
	) => Promise<PetPreferencesSubmitOutcome>;
	getPreferences: () => PetPreferences;
	/** 保存成功后由页头刷新设置行摘要并把焦点还回入口。 */
	onSaved: () => void;
	toastController: PetConsoleToastController;
}

export function mountDividerPanelInteractions({
	root,
	idlePreviewSrc,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	onSaved,
	toastController,
}: MountDividerPanelInteractionsOptions): () => void {
	const controller = new AbortController();
	mountTouchBounceSettings({
		root,
		signal: controller.signal,
		getPreferences,
		save: (patch) => applyLocalPreferenceUpdate(() => preferencesService.setTouchBouncePreferences(patch)),
		toastController,
	});
	let modal: HTMLElement | null = null;
	let draftDividerPercent = clampDividerPercent(getPreferences().dividerPercent);
	let isDraggingDivider = false;
	let detachDragListeners: (() => void) | null = null;
	let returnFocus: HTMLElement | null = null;
	let restoreBackground: (() => void) | null = null;

	const query = <T extends HTMLElement>(selector: string): T | null =>
		modal?.querySelector<T>(selector) ?? null;

	const clearDragListeners = (): void => {
		detachDragListeners?.();
		detachDragListeners = null;
	};

	const stopDividerDrag = (): void => {
		if (!isDraggingDivider) {
			return;
		}

		isDraggingDivider = false;
		const previewFrame = query<HTMLElement>("[data-divider-preview-frame]");
		delete previewFrame?.dataset.dividerDragging;
		query<HTMLElement>("[data-divider-handle]")?.setAttribute("aria-grabbed", "false");
		clearDragListeners();
	};

	const syncDividerDraft = (): void => {
		const dividerPreview = query<HTMLElement>("[data-divider-preview]");
		const dividerHandle = query<HTMLElement>("[data-divider-handle]");
		const headLabel = query<HTMLElement>("[data-divider-preview-head] strong");
		const bodyLabel = query<HTMLElement>("[data-divider-preview-body] strong");
		const shyAreaPercent = 100 - draftDividerPercent;

		dividerPreview?.style.setProperty("--divider-percent", String(draftDividerPercent));
		dividerHandle?.setAttribute("aria-valuenow", String(draftDividerPercent));
		dividerHandle?.setAttribute("aria-valuetext", formatDividerValueText(draftDividerPercent));

		if (headLabel) {
			headLabel.textContent = `${draftDividerPercent}%`;
		}

		if (bodyLabel) {
			bodyLabel.textContent = `${shyAreaPercent}%`;
		}
	};

	const getDividerPercentFromClientY = (clientY: number): number => {
		const rect = query<HTMLElement>("[data-divider-preview-frame]")?.getBoundingClientRect();

		if (!rect || rect.height <= 0) {
			return draftDividerPercent;
		}

		return clampDividerPercent(
			Math.round(((clientY - rect.top) / rect.height) * 100),
		);
	};

	const applyDividerDraft = (nextDividerPercent: number): void => {
		const clampedDividerPercent = clampDividerPercent(nextDividerPercent);

		if (clampedDividerPercent === draftDividerPercent) {
			return;
		}

		draftDividerPercent = clampedDividerPercent;
		syncDividerDraft();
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
		const previewFrame = query<HTMLElement>("[data-divider-preview-frame]");
		if (previewFrame) {
			previewFrame.dataset.dividerDragging = "true";
		}
		query<HTMLElement>("[data-divider-handle]")?.setAttribute("aria-grabbed", "true");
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
		}

		if (nextDividerPercent === null) {
			return;
		}

		event.preventDefault();
		applyDividerDraft(nextDividerPercent);
	};

	const close = ({
		restoreFocus = true,
	}: {
		restoreFocus?: boolean;
	} = {}): void => {
		stopDividerDrag();
		modal?.remove();
		modal = null;
		restoreBackground?.();
		restoreBackground = null;
		const focusTarget = returnFocus;
		returnFocus = null;

		if (restoreFocus && focusTarget?.isConnected) {
			focusTarget.focus();
		}
	};

	// 保存只在显式点击「保存」时写盘；无改动直接关闭，不发无意义的成功提示。
	const saveDividerDraft = (): void => {
		const persistedDividerPercent = clampDividerPercent(getPreferences().dividerPercent);
		const nextDividerPercent = draftDividerPercent;

		if (nextDividerPercent === persistedDividerPercent) {
			close();
			return;
		}

		const focusTarget = returnFocus;
		close({ restoreFocus: false });
		void applyLocalPreferenceUpdate(() =>
			preferencesService.setDividerPercent(nextDividerPercent),
		).then((outcome) => {
			if (outcome.status === "committed" || outcome.status === "unchanged") {
				toastController.show({
					title: "分区比例已保存",
					message: `头部区域 ${nextDividerPercent}%`,
					tone: "success",
				});
				onSaved();
				return;
			}

			toastController.show({
				title: "保存失败",
				message: "点击区域划分没有保存，请重试。",
				tone: "neutral",
			});
			if (focusTarget?.isConnected) {
				focusTarget.focus();
			}
		});
	};

	const open = (trigger: HTMLElement): void => {
		if (modal) {
			return;
		}

		returnFocus = trigger;
		draftDividerPercent = clampDividerPercent(getPreferences().dividerPercent);
		modal = document.createElement("div");
		modal.className = `${PET_CONSOLE_UI_CLASSES.secondaryWindowModal} pet-console-divider-modal`;
		modal.dataset.dividerModal = "";
		modal.innerHTML = renderDividerCalibrationWindow({
			dividerPercent: draftDividerPercent,
			idlePreviewSrc,
		});
		const background = [...root.children].filter(
			(child): child is HTMLElement => child instanceof HTMLElement,
		);
		const previousInert = background.map((child) => child.hasAttribute("inert"));
		background.forEach((child) => child.setAttribute("inert", ""));
		restoreBackground = () =>
			background.forEach((child, index) => {
				if (!previousInert[index]) {
					child.removeAttribute("inert");
				}
			});
		root.append(modal);

		const dividerHandle = query<HTMLElement>("[data-divider-handle]");
		dividerHandle?.addEventListener("mousedown", startDividerDrag);
		dividerHandle?.addEventListener("keydown", handleDividerKeydown);
		modal.addEventListener("click", (event) => {
			if (!(event.target instanceof Element)) {
				return;
			}

			if (event.target.closest("[data-divider-save]")) {
				saveDividerDraft();
				return;
			}

			if (
				event.target.closest("[data-divider-cancel]") ||
				event.target.closest("[data-divider-close]")
			) {
				close();
			}
		});
		syncDividerDraft();
		query<HTMLElement>("[role=dialog]")?.focus();
	};

	root.querySelector<HTMLElement>("[data-divider-open]")?.addEventListener(
		"click",
		(event) => {
			open(event.currentTarget as HTMLElement);
		},
		{ signal: controller.signal },
	);

	window.addEventListener(
		"keydown",
		(event) => {
			if (!modal) {
				return;
			}

			if (event.key === "Escape") {
				event.preventDefault();
				event.stopImmediatePropagation();
				close();
				return;
			}

			if (event.key !== "Tab") {
				return;
			}

			const controls = [
				...modal.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]'),
			].filter((control) => !control.closest("[hidden]"));
			const first = controls[0];
			const last = controls[controls.length - 1];

			if (!first) {
				event.preventDefault();
				query<HTMLElement>("[role=dialog]")?.focus();
				return;
			}

			if (
				event.shiftKey &&
				(document.activeElement === first ||
					!controls.includes(document.activeElement as HTMLElement))
			) {
				event.preventDefault();
				last.focus();
				return;
			}

			if (
				!event.shiftKey &&
				(document.activeElement === last ||
					!controls.includes(document.activeElement as HTMLElement))
			) {
				event.preventDefault();
				first.focus();
			}
		},
		{ capture: true, signal: controller.signal },
	);

	return () => {
		controller.abort();
		close({ restoreFocus: false });
	};
}
