export interface MountedPetAppElements {
	stage: HTMLElement;
	card: HTMLElement;
	subjectFrame: HTMLElement;
	frontFace: HTMLElement | null;
	backFace: HTMLElement | null;
	frontImage: HTMLImageElement | null;
	backImage: HTMLImageElement | null;
	contextMenu: HTMLElement;
	hoverActions: HTMLElement;
	quickInputAction: HTMLElement;
	quickInputHint: HTMLElement;
	chatAction: HTMLElement;
	labAction: HTMLElement | null;
	resizeAction: HTMLElement;
	settingsAction: HTMLElement;
	hidePetAction: HTMLElement;
	closeWindowAction: HTMLElement;
	resizeOverlay: HTMLElement;
	resizeScaleLabel: HTMLElement;
	saveResizeAction: HTMLElement;
	cancelResizeAction: HTMLElement;
	resizeHandles: HTMLElement[];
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
	const hoverActions = root.querySelector<HTMLElement>(".pet-hover-actions");
	const quickInputAction = root.querySelector<HTMLElement>(
		'[data-action="open-quick-input"]',
	);
	const quickInputHint = root.querySelector<HTMLElement>(".pet-hover-actions__hint");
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
	if (
		!stage ||
		!card ||
		!subjectFrame ||
		!contextMenu ||
		!hoverActions ||
		!quickInputAction ||
		!quickInputHint ||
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
		hoverActions,
		quickInputAction,
		quickInputHint,
		chatAction,
		labAction,
		resizeAction,
		settingsAction,
		hidePetAction,
		closeWindowAction,
		resizeOverlay,
		resizeScaleLabel,
		saveResizeAction,
		cancelResizeAction,
		resizeHandles,
	};
}
