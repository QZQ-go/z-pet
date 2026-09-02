import type { PetVisualSlot } from "../asset-store/pet-appearance";
import { PET_VISUAL_SLOTS } from "../state/pet-appearance-preferences";

export interface MountedPetAppElements {
	stage: HTMLElement;
	card: HTMLElement;
	subjectFrame: HTMLElement;
	frontFace: HTMLElement | null;
	backFace: HTMLElement | null;
	frontImage: HTMLImageElement | null;
	backImage: HTMLImageElement | null;
	contextMenu: HTMLElement;
	chatAction: HTMLElement;
	labAction: HTMLElement | null;
	resizeAction: HTMLElement;
	settingsAction: HTMLElement;
	performancePowerModeAction: HTMLElement | null;
	toggleWorkingAction: HTMLElement | null;
	hidePetAction: HTMLElement;
	closeWindowAction: HTMLElement;
	resizeOverlay: HTMLElement;
	resizeScaleLabel: HTMLElement;
	saveResizeAction: HTMLElement;
	cancelResizeAction: HTMLElement;
	resizeHandles: HTMLElement[];
	settingsPanel: HTMLElement | null;
	closeSettingsAction: HTMLElement | null;
	resetSettingsAction: HTMLElement | null;
	idleRestDelayInput: HTMLInputElement | null;
	idleRestDelayOutput: HTMLOutputElement | null;
	restDurationInput: HTMLInputElement | null;
	restDurationOutput: HTMLOutputElement | null;
	performancePowerModeInputs: HTMLInputElement[];
	appearancePreviews: Partial<Record<PetVisualSlot, HTMLImageElement>>;
	appearanceStatusTexts: Partial<Record<PetVisualSlot, HTMLElement>>;
	appearanceInputs: Partial<Record<PetVisualSlot, HTMLInputElement>>;
	appearanceResetActions: Partial<Record<PetVisualSlot, HTMLElement>>;
}

export function collectMountedPetAppElements(
	root: HTMLElement,
): MountedPetAppElements {
	const stage = root.querySelector<HTMLElement>(".pet-stage");
	const card = root.querySelector<HTMLElement>(".pet-card");
	const subjectFrame = root.querySelector<HTMLElement>(
		"[data-pet-subject-frame]",
	);
	const frontFace = root.querySelector<HTMLElement>(".pet-card__face--front");
	const backFace = root.querySelector<HTMLElement>(".pet-card__face--back");
	const frontImage =
		frontFace?.querySelector<HTMLImageElement>(".pet-image") ?? null;
	const backImage =
		backFace?.querySelector<HTMLImageElement>(".pet-image") ?? null;
	const contextMenu = root.querySelector<HTMLElement>(".pet-context-menu");
	const chatAction = root.querySelector<HTMLElement>(
		'[data-action="open-chat"]',
	);
	const labAction = root.querySelector<HTMLElement>(
		'[data-action="open-lab"]',
	);
	const resizeAction = root.querySelector<HTMLElement>(
		'[data-action="resize"]',
	);
	const settingsAction = root.querySelector<HTMLElement>(
		'[data-action="open-settings"]',
	);
	const performancePowerModeAction = root.querySelector<HTMLElement>(
		'[data-action="toggle-low-power"]',
	);
	const toggleWorkingAction = root.querySelector<HTMLElement>(
		'[data-action="toggle-working"]',
	);
	const hidePetAction = root.querySelector<HTMLElement>(
		'[data-action="hide-pet"]',
	);

	const closeWindowAction = root.querySelector<HTMLElement>(
		'[data-action="close-window"]',
	);
	const resizeOverlay = root.querySelector<HTMLElement>(".pet-resize-overlay");
	const resizeScaleLabel = root.querySelector<HTMLElement>(
		"[data-resize-scale-label]",
	);
	const saveResizeAction = root.querySelector<HTMLElement>(
		'[data-action="save-resize"]',
	);
	const cancelResizeAction = root.querySelector<HTMLElement>(
		'[data-action="cancel-resize"]',
	);
	const resizeHandles = Array.from(
		root.querySelectorAll<HTMLElement>(".pet-resize-handle"),
	);
	const settingsPanel = root.querySelector<HTMLElement>(".pet-settings-panel");
	const closeSettingsAction = root.querySelector<HTMLElement>(
		'[data-action="close-settings"]',
	);
	const resetSettingsAction = root.querySelector<HTMLElement>(
		'[data-action="reset-settings"]',
	);
	const idleRestDelayInput = root.querySelector<HTMLInputElement>(
		'[data-setting="idle-rest-delay"]',
	);
	const idleRestDelayOutput = root.querySelector<HTMLOutputElement>(
		'[data-setting-output="idle-rest-delay"]',
	);
	const restDurationInput = root.querySelector<HTMLInputElement>(
		'[data-setting="rest-duration"]',
	);
	const restDurationOutput = root.querySelector<HTMLOutputElement>(
		'[data-setting-output="rest-duration"]',
	);
	const performancePowerModeInputs = Array.from(
		root.querySelectorAll<HTMLInputElement>(
			'[data-setting="performance-power-mode"]',
		),
	);
	const appearancePreviews = Object.fromEntries(
		PET_VISUAL_SLOTS.map((slot) => [
			slot,
			root.querySelector<HTMLImageElement>(`[data-settings-preview="${slot}"]`),
		]),
	) as Partial<Record<PetVisualSlot, HTMLImageElement>>;
	const appearanceStatusTexts = Object.fromEntries(
		PET_VISUAL_SLOTS.map((slot) => [
			slot,
			root.querySelector<HTMLElement>(`[data-settings-status="${slot}"]`),
		]),
	) as Partial<Record<PetVisualSlot, HTMLElement>>;
	const appearanceInputs = Object.fromEntries(
		PET_VISUAL_SLOTS.map((slot) => [
			slot,
			root.querySelector<HTMLInputElement>(`[data-settings-input="${slot}"]`),
		]),
	) as Partial<Record<PetVisualSlot, HTMLInputElement>>;
	const appearanceResetActions = Object.fromEntries(
		PET_VISUAL_SLOTS.map((slot) => [
			slot,
			root.querySelector<HTMLElement>(
				`[data-action="reset-asset"][data-slot="${slot}"]`,
			),
		]),
	) as Partial<Record<PetVisualSlot, HTMLElement>>;

	if (
		!stage ||
		!card ||
		!subjectFrame ||
		!contextMenu ||
		!chatAction ||
		!resizeAction ||
		!settingsAction ||
		!hidePetAction ||
		!closeWindowAction ||
		!resizeOverlay ||
		!resizeScaleLabel ||
		!saveResizeAction ||
		!cancelResizeAction ||
		resizeHandles.length === 0
	) {
		throw new Error("Pet stage failed to mount");
	}

	return {
		stage,
		card,
		subjectFrame,
		frontFace,
		backFace,
		frontImage,
		backImage,
		contextMenu,
		chatAction,
		labAction,
		resizeAction,
		settingsAction,
		performancePowerModeAction,
		toggleWorkingAction,
		hidePetAction,
		closeWindowAction,
		resizeOverlay,
		resizeScaleLabel,
		saveResizeAction,
		cancelResizeAction,
		resizeHandles,
		settingsPanel,
		closeSettingsAction,
		resetSettingsAction,
		idleRestDelayInput,
		idleRestDelayOutput,
		restDurationInput,
		restDurationOutput,
		performancePowerModeInputs,
		appearancePreviews,
		appearanceStatusTexts,
		appearanceInputs,
		appearanceResetActions,
	};
}
