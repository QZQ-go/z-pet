import type { PetPreferences } from "../state/pet-preferences";
import { formatDuration } from "./rendering";

export function syncConsoleMetrics({
	root,
	preferences,
}: {
	root: ParentNode;
	preferences: PetPreferences;
}): void {
	const scaleMetric = root.querySelector<HTMLElement>(
		'[data-console-metric="scale"]',
	);
	const idleRestDelayMetric = root.querySelector<HTMLElement>(
		'[data-console-metric="idle-rest-delay"]',
	);
	const restDurationMetric = root.querySelector<HTMLElement>(
		'[data-console-metric="rest-duration"]',
	);
	const overrideCountMetric = root.querySelector<HTMLElement>(
		'[data-console-metric="override-count"]',
	);

	if (scaleMetric) {
		scaleMetric.textContent = `${preferences.petScale.toFixed(2)}x`;
	}

	if (idleRestDelayMetric) {
		idleRestDelayMetric.textContent = formatDuration(
			preferences.restConfig.idleRestDelayMs,
		);
	}

	if (restDurationMetric) {
		restDurationMetric.textContent = formatDuration(
			preferences.restConfig.restDurationMs,
		);
	}

	if (overrideCountMetric) {
		overrideCountMetric.textContent = String(
			Object.keys(preferences.appearanceSources).length,
		);
	}
}
