import { isSingleDisplayPetOverlayMode } from "./window-mode";
import { isTauriRuntime } from "./runtime-environment";

export type PetResizeStrategy =
	| "overlay-corner-handles"
	| "isolated-resize-editor"
	| "main-window-corner-handles-experiment";

export const PET_RESIZE_STRATEGY_OVERRIDE_STORAGE_KEY =
	"z-pet:resize-strategy";

const CORNER_HANDLE_STRATEGY_VALUES = new Set([
	"main-window-corner-handles-experiment",
	"main-window-corner-handles",
	"corner-handles",
]);

const ISOLATED_EDITOR_STRATEGY_VALUES = new Set([
	"isolated-resize-editor",
	"windows-resize-editor",
	"slider",
]);

function readResizeStrategyOverride(): string | null {
	if (typeof window === "undefined") {
		return null;
	}

	try {
		const params = new URLSearchParams(window.location.search);
		const queryValue =
			params.get("resizeStrategy") ?? params.get("petResizeStrategy");

		if (queryValue) {
			return queryValue;
		}

		return window.localStorage?.getItem(PET_RESIZE_STRATEGY_OVERRIDE_STORAGE_KEY)
			?? null;
	} catch {
		return null;
	}
}

function normalizeResizeStrategyOverride(
	value: string | null,
): PetResizeStrategy | null {
	const normalizedValue = value?.trim();

	if (!normalizedValue) {
		return null;
	}

	if (CORNER_HANDLE_STRATEGY_VALUES.has(normalizedValue)) {
		return "main-window-corner-handles-experiment";
	}

	if (ISOLATED_EDITOR_STRATEGY_VALUES.has(normalizedValue)) {
		return "isolated-resize-editor";
	}

	return null;
}

export function resolvePetResizeStrategy(): PetResizeStrategy {
	if (isSingleDisplayPetOverlayMode()) return "overlay-corner-handles";

	const explicitStrategy = normalizeResizeStrategyOverride(
		readResizeStrategyOverride(),
	);

	if (explicitStrategy) {
		return explicitStrategy;
	}

	return isTauriRuntime()
		? "isolated-resize-editor"
		: "main-window-corner-handles-experiment";
}
