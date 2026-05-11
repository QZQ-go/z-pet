import type { PetConsoleToastController } from "../pet-console-toast";
import {
	clampIdleRestDelayMs,
	clampRestDurationMs,
	type PetPreferences,
} from "../state/pet-preferences";
import type { PetPreferencesService } from "../state/pet-preferences-service";
import { formatDuration } from "./rendering";
import { renderConsoleMetrics } from "./panels";

export function renderParametersPanel({
	petScale,
	idleRestDelayMs,
	restDurationMs,
	customizedCount,
}: {
	petScale: number;
	idleRestDelayMs: number;
	restDurationMs: number;
	customizedCount: number;
}): string {
	return `
		<section class="pet-console-panel" data-console-panel="parameters">
			<div class="pet-console-section__header">
				<div class="pet-console-section__heading">
					<p class="pet-console-section__eyebrow">Rhythm</p>
					<h2>节奏控制</h2>
					<p class="pet-console-section__caption">微调桌宠何时进入摸鱼状态，以及每次停留多久后回到待机。</p>
				</div>
			</div>
			${renderConsoleMetrics({
				petScale,
				idleRestDelayMs,
				restDurationMs,
				customizedCount,
			})}
			<div class="pet-console-section__summary" data-console-summary="parameters">
				<p>先调整两条核心节奏滑杆；重置全部属于低频操作，收纳在下方高级设置中。</p>
			</div>
			<div class="pet-console-slider-grid" data-console-primary-controls="parameters">
				<label class="pet-console-field" for="console-idle-rest-delay">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">空闲切换频率</span>
						<output data-setting-output="idle-rest-delay">${formatDuration(idleRestDelayMs)}</output>
					</div>
					<input id="console-idle-rest-delay" data-setting="idle-rest-delay" type="range" min="5000" max="60000" step="1000" value="${idleRestDelayMs}" />
					<span class="pet-console-field__hint">控制桌宠从待机切换到休息循环的节奏。</span>
				</label>
				<label class="pet-console-field" for="console-rest-duration">
					<div class="pet-console-field__header">
						<span class="pet-console-field__title">摸鱼停留时长</span>
						<output data-setting-output="rest-duration">${formatDuration(restDurationMs)}</output>
					</div>
					<input id="console-rest-duration" data-setting="rest-duration" type="range" min="2000" max="20000" step="500" value="${restDurationMs}" />
					<span class="pet-console-field__hint">决定每次摸鱼动作维持多久后再回到待机姿态。</span>
				</label>
			</div>
			<details data-console-advanced="parameters">
				<summary>高级操作</summary>
				<p>恢复默认会清空当前运行中的素材覆盖，并将休息节奏恢复为预设值，同时保留当前缩放、分割线与图库内容。</p>
				<button class="pet-console-button pet-console-button--ghost" type="button" data-action="reset-all">恢复默认</button>
			</details>
		</section>
	`.trim();
}

export interface MountParametersPanelInteractionsOptions {
	root: HTMLElement;
	idleRestDelayInput: HTMLInputElement;
	restDurationInput: HTMLInputElement;
	resetAllAction: HTMLElement;
	preferencesService: PetPreferencesService;
	applyLocalPreferenceUpdate: (
		update: () => PetPreferences,
	) => PetPreferences;
	getPreferences: () => PetPreferences;
	syncConsoleMetrics: () => void;
	syncMarkup: () => void;
	toastController: PetConsoleToastController;
}

export function syncParametersPanel({
	root,
	preferences,
	syncConsoleMetrics,
}: {
	root: HTMLElement;
	preferences: PetPreferences;
	syncConsoleMetrics: () => void;
}): void {
	const idleRestDelayOutput = root.querySelector<HTMLOutputElement>(
		'[data-setting-output="idle-rest-delay"]',
	);
	const restDurationOutput = root.querySelector<HTMLOutputElement>(
		'[data-setting-output="rest-duration"]',
	);

	if (idleRestDelayOutput) {
		idleRestDelayOutput.textContent = formatDuration(
			preferences.restConfig.idleRestDelayMs,
		);
	}

	if (restDurationOutput) {
		restDurationOutput.textContent = formatDuration(
			preferences.restConfig.restDurationMs,
		);
	}

	syncConsoleMetrics();
}

export function mountParametersPanelInteractions({
	root,
	idleRestDelayInput,
	restDurationInput,
	resetAllAction,
	preferencesService,
	applyLocalPreferenceUpdate,
	getPreferences,
	syncConsoleMetrics,
	syncMarkup,
	toastController,
}: MountParametersPanelInteractionsOptions): void {
	let lastCommittedIdleRestDelayToastMs =
		getPreferences().restConfig.idleRestDelayMs;
	let lastCommittedRestDurationToastMs =
		getPreferences().restConfig.restDurationMs;

	const syncPanel = (): void => {
		syncParametersPanel({
			root,
			preferences: getPreferences(),
			syncConsoleMetrics,
		});
	};

	const handleRestConfigChange = (): void => {
		applyLocalPreferenceUpdate(() =>
			preferencesService.setRestConfig({
				...getPreferences().restConfig,
				idleRestDelayMs: clampIdleRestDelayMs(
					Number(idleRestDelayInput.value),
				),
				restDurationMs: clampRestDurationMs(Number(restDurationInput.value)),
			}),
		);
		syncPanel();
	};

	idleRestDelayInput.addEventListener("input", handleRestConfigChange);
	restDurationInput.addEventListener("input", handleRestConfigChange);
	idleRestDelayInput.addEventListener("change", () => {
		const nextIdleRestDelayMs = clampIdleRestDelayMs(
			Number(idleRestDelayInput.value),
		);

		if (nextIdleRestDelayMs === lastCommittedIdleRestDelayToastMs) {
			return;
		}

		lastCommittedIdleRestDelayToastMs = nextIdleRestDelayMs;
		toastController.show({
			title: "休息前等待已保存",
			message: formatDuration(nextIdleRestDelayMs),
			tone: "success",
		});
	});
	restDurationInput.addEventListener("change", () => {
		const nextRestDurationMs = clampRestDurationMs(
			Number(restDurationInput.value),
		);

		if (nextRestDurationMs === lastCommittedRestDurationToastMs) {
			return;
		}

		lastCommittedRestDurationToastMs = nextRestDurationMs;
		toastController.show({
			title: "休息时长已保存",
			message: formatDuration(nextRestDurationMs),
			tone: "success",
		});
	});

	resetAllAction.addEventListener("click", () => {
		applyLocalPreferenceUpdate(() =>
			preferencesService.resetSurfaceEditablePreferences(),
		);
		syncMarkup();
	});
}
