import {
	PET_TOUCH_BOUNCE_DURATION,
	PET_TOUCH_BOUNCE_STRENGTH,
	resolvePetTouchBouncePreferences,
	type PetTouchBounceSettingsPatch,
} from "../state/pet-touch-bounce-preferences";
import type { PetTouchBouncePreferences } from "../runtime/pet-runtime-contract";
import type { PetPreferences } from "../state/pet-preferences";
import type { PetPreferencesSubmitOutcome } from "../state/pet-preferences-repository-service";
import type { PetConsoleToastController } from "./pet-console-toast";

const settings = [
	{
		id: "strength",
		label: "轻弹力度",
		unit: "%",
		range: PET_TOUCH_BOUNCE_STRENGTH,
		key: "strengthPercent",
		preferenceKey: "touchBounceStrengthPercent",
	},
	{
		id: "duration",
		label: "轻弹时长",
		unit: " ms",
		range: PET_TOUCH_BOUNCE_DURATION,
		key: "durationMs",
		preferenceKey: "touchBounceDurationMs",
	},
] as const;

export function renderTouchBounceSettingsRows(preferences: PetTouchBouncePreferences): string {
	return settings.map(({ id, label, unit, range, key }) => {
		const inputId = `pet-console-touch-bounce-${id}`;
		const value = preferences[key];
		return `
			<div class="pet-ui-settings-row pet-console-advanced-row pet-console-touch-bounce-row">
				<div class="pet-ui-settings-row__copy">
					<label for="${inputId}"><strong>${label}</strong></label>
				</div>
				<div class="pet-ui-settings-row__actions pet-console-advanced-row__actions pet-console-setting-slider-actions">
					<input id="${inputId}" class="pet-console-setting-slider" type="range" min="${range.min}" max="${range.max}" step="${range.step}" value="${value}" aria-valuetext="${value}${unit}" data-touch-bounce-${id}>
					<output for="${inputId}" data-touch-bounce-${id}-value>${value}${unit}</output>
				</div>
			</div>
		`;
	}).join("");
}

export function mountTouchBounceSettings({ root, signal, getPreferences, save, toastController }: {
	root: HTMLElement;
	signal: AbortSignal;
	getPreferences: () => PetPreferences;
	save: (patch: PetTouchBounceSettingsPatch) => Promise<PetPreferencesSubmitOutcome>;
	toastController: PetConsoleToastController;
}): void {
	const reset = root.querySelector<HTMLButtonElement>("[data-touch-bounce-reset]");
	if (!reset) return;

	const controls = settings.map((setting) => {
		const slider = root.querySelector<HTMLInputElement>(`[data-touch-bounce-${setting.id}]`)!;
		const output = root.querySelector<HTMLOutputElement>(`[data-touch-bounce-${setting.id}-value]`)!;
		return { ...setting, slider, output };
	});
	const inputs = [...controls.map(({ slider }) => slider), reset];

	function syncReadout({ slider, output, unit }: typeof controls[number]): void {
		const text = `${slider.value}${unit}`;
		output.value = text;
		slider.setAttribute("aria-valuetext", text);
	}

	const commit = async (patch: PetTouchBounceSettingsPatch): Promise<void> => {
		if (reset.disabled) return;
		const focused = inputs.find((input) => input === document.activeElement);
		inputs.forEach((input) => { input.disabled = true; });
		let saved = false;
		try {
			const result = await save(patch);
			saved = result.status === "committed" || result.status === "unchanged";
		} catch {
			// Read back the confirmed snapshot below after a failed write.
		}
		if (signal.aborted) return;

		const confirmed = resolvePetTouchBouncePreferences(getPreferences());
		for (const control of controls) {
			control.slider.value = String(confirmed[control.key]);
			syncReadout(control);
		}
		inputs.forEach((input) => { input.disabled = false; });
		if (document.activeElement === document.body) focused?.focus();
		if (!saved) {
			toastController.show({ title: "保存失败", message: "轻弹设置未保存，请重试。" });
		}
	};

	for (const control of controls) {
		control.slider.addEventListener("input", () => syncReadout(control), { signal });
		control.slider.addEventListener("change", () => {
			void commit({ [control.preferenceKey]: control.slider.valueAsNumber });
		}, { signal });
	}
	reset.addEventListener("click", () => {
		void commit({
			touchBounceStrengthPercent: PET_TOUCH_BOUNCE_STRENGTH.defaultValue,
			touchBounceDurationMs: PET_TOUCH_BOUNCE_DURATION.defaultValue,
		});
	}, { signal });
}
