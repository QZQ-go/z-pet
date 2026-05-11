import type { PetConsoleToastController } from "../pet-console-toast";
import {
	clampIdleRestDelayMs,
	clampRestDurationMs,
	type PetPreferences,
} from "../pet-preferences";
import type { PetPreferencesService } from "../pet-preferences-service";
import { formatDuration } from "./rendering";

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
