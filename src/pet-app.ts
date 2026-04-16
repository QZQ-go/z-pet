import {
	createPetStageVisualSnapshot,
	getPetSlotBindings,
	type PetAppearanceConfig,
	type PetVisualSlot,
	replacePetAssetSource,
	resolveAssetForSlot,
} from "./pet-appearance";
import { openPetConsoleWindow } from "./pet-console-window";
import {
	createPetControlSurface,
	type ResizeCorner,
} from "./pet-control-surface";
import {
	DEFAULT_PET_VISUAL_GEOMETRY,
	loadPetVisualGeometry,
	type PetVisualGeometry,
	resolveContainedImageRect,
} from "./pet-geometry";
import { createAlphaHitTester, type PetHitTester } from "./pet-hit-test";
import { createPetImageManager } from "./pet-image-manager";
import {
	clampPetScale,
	loadPetPreferences,
	MAX_PET_SCALE,
	MIN_PET_SCALE,
	PREFERENCES_KEY,
} from "./pet-preferences";
import { createPetRuntime } from "./pet-runtime";
import { DEFAULT_PET_REST_CONFIG } from "./pet-runtime-contract";
import { renderPetStage } from "./pet-stage";
import { createPetState, type PetMode } from "./pet-state";
import {
	createPetWindowController,
	type LogicalPointValue,
	type LogicalSizeValue,
	type PetWindowController,
	type PetWindowResizeAnchor,
} from "./pet-window";

interface MountPetAppOptions {
	appearance: PetAppearanceConfig;
	hitTester?: PetHitTester;
	windowController?: PetWindowController;
	storage?: Storage;
}

export interface PetLayoutContract {
	safeInsets: {
		top: number;
		right: number;
		bottom: number;
		left: number;
	};
	controlAllowance: LogicalSizeValue;
	subjectFrameSize: LogicalSizeValue;
	subjectFrameOffset: LogicalPointValue;
	subjectFrameCenter: LogicalPointValue;
	windowSize: LogicalSizeValue;
}

const CURSOR_POLL_INTERVAL_MS = 100;
const PET_STAGE_BASE_WIDTH_PX = 320;
const PET_STAGE_BASE_HEIGHT_PX = 440;
const PET_LAYOUT_SAFE_INSET_PX = 72;
const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX = 76;
const PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX = 44;
export const PET_VISUAL_FRAME_ALPHA_THRESHOLD = 96;
const PET_VISUAL_PIXEL_PROPERTIES = [
	"--pet-visual-left-px",
	"--pet-visual-top-px",
	"--pet-visual-right-px",
	"--pet-visual-bottom-px",
] as const;
const PET_VISUAL_RATIO_PROPERTIES = [
	"--pet-visual-left-ratio",
	"--pet-visual-top-ratio",
	"--pet-visual-right-ratio",
	"--pet-visual-bottom-ratio",
] as const;
const PET_VISUAL_SLOTS: PetVisualSlot[] = [
	"idle",
	"working",
	"rest-phone",
	"rest-tiptoe",
	"rest-popsicle",
	"rest-looking",
	"feedback-head-pat",
	"feedback-shy",
	"feedback-phone-call",
];

function createFallbackStorage(): Pick<Storage, "getItem" | "setItem"> {
	const map = new Map<string, string>();

	return {
		getItem(key: string): string | null {
			return map.get(key) ?? null;
		},
		setItem(key: string, value: string): void {
			map.set(key, value);
		},
	};
}

function resolveStorage(
	candidate: Storage | undefined,
): Pick<Storage, "getItem" | "setItem"> {
	if (
		candidate &&
		typeof candidate.getItem === "function" &&
		typeof candidate.setItem === "function"
	) {
		return candidate;
	}

	const globalStorage = window.localStorage;

	if (
		globalStorage &&
		typeof globalStorage.getItem === "function" &&
		typeof globalStorage.setItem === "function"
	) {
		return globalStorage;
	}

	return createFallbackStorage();
}

export function resolvePetLayoutContract(
	petScale: number,
	isEditing: boolean,
): PetLayoutContract {
	const subjectFrameSize = {
		width: Math.round(PET_STAGE_BASE_WIDTH_PX * petScale),
		height: Math.round(PET_STAGE_BASE_HEIGHT_PX * petScale),
	} satisfies LogicalSizeValue;
	const controlAllowance = {
		width: 0,
		height: isEditing
			? Math.max(
					PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_MIN_PX,
					Math.round(PET_WINDOW_RESIZE_EDIT_TOP_CLEARANCE_PX * petScale),
				)
			: 0,
	} satisfies LogicalSizeValue;
	const windowSize = {
		width:
			subjectFrameSize.width +
			PET_LAYOUT_SAFE_INSET_PX * 2 +
			controlAllowance.width,
		height:
			subjectFrameSize.height +
			PET_LAYOUT_SAFE_INSET_PX * 2 +
			controlAllowance.height,
	} satisfies LogicalSizeValue;
	const subjectFrameOffset = {
		x: (windowSize.width - subjectFrameSize.width) / 2,
		y:
			(windowSize.height - subjectFrameSize.height - controlAllowance.height) /
			2,
	} satisfies LogicalPointValue;

	return {
		safeInsets: {
			top: PET_LAYOUT_SAFE_INSET_PX,
			right: PET_LAYOUT_SAFE_INSET_PX,
			bottom: PET_LAYOUT_SAFE_INSET_PX,
			left: PET_LAYOUT_SAFE_INSET_PX,
		},
		controlAllowance,
		subjectFrameSize,
		subjectFrameOffset,
		subjectFrameCenter: {
			x: subjectFrameOffset.x + subjectFrameSize.width / 2,
			y: subjectFrameOffset.y + subjectFrameSize.height / 2,
		},
		windowSize,
	};
}

function resolvePetWindowLayout(
	petScale: number,
	isEditing: boolean,
): LogicalSizeValue {
	return resolvePetLayoutContract(petScale, isEditing).windowSize;
}

function resolveMaxPetScaleForScreenHeight(screenHeight: number): number {
	if (!Number.isFinite(screenHeight) || screenHeight <= 0) {
		return MAX_PET_SCALE;
	}

	const maxScaleFromScreen = screenHeight / 2 / PET_STAGE_BASE_HEIGHT_PX;
	return Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, maxScaleFromScreen));
}

function isWindowsTauriRuntime(): boolean {
	if (typeof window === "undefined" || typeof navigator === "undefined") {
		return false;
	}

	const tauriRuntimePresent =
		"__TAURI_INTERNALS__" in window || "__TAURI__" in window;
	if (!tauriRuntimePresent) {
		return false;
	}

	const userAgent = navigator.userAgent || "";
	const platform = navigator.platform || "";
	return /win/i.test(userAgent) || /win/i.test(platform);
}

function areLogicalSizesEqual(
	left: LogicalSizeValue | null,
	right: LogicalSizeValue | null,
): boolean {
	return left?.width === right?.width && left?.height === right?.height;
}

function resolvePetScaleFromWindowSize(
	size: LogicalSizeValue,
	maxPetScale: number,
	isEditing: boolean,
): number {
	if (!Number.isFinite(size.width) || size.width <= 0) {
		return 1;
	}

	const subjectFrameWidth = size.width - PET_LAYOUT_SAFE_INSET_PX * 2;

	if (subjectFrameWidth <= 0) {
		return 1;
	}

	const widthBoundScale = clampPetScale(
		subjectFrameWidth / PET_STAGE_BASE_WIDTH_PX,
		{
			max: maxPetScale,
		},
	);

	if (!isEditing || !Number.isFinite(size.height) || size.height <= 0) {
		return widthBoundScale;
	}

	let minimumScale = MIN_PET_SCALE;
	let maximumScale = widthBoundScale;

	for (let iteration = 0; iteration < 24; iteration += 1) {
		const candidateScale = (minimumScale + maximumScale) / 2;
		const candidateLayout = resolvePetWindowLayout(candidateScale, true);

		if (candidateLayout.height <= size.height) {
			minimumScale = candidateScale;
			continue;
		}

		maximumScale = candidateScale;
	}

	return clampPetScale(minimumScale, {
		max: Math.min(maxPetScale, widthBoundScale),
	});
}

function applySavedAppearanceSources(
	baseAppearance: PetAppearanceConfig,
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
): PetAppearanceConfig {
	const slotBindings = getPetSlotBindings(baseAppearance);

	return Object.entries(appearanceSources).reduce(
		(appearanceConfig, [slot, source]) => {
			if (!source) {
				return appearanceConfig;
			}

			return replacePetAssetSource(
				appearanceConfig,
				slotBindings[slot as PetVisualSlot],
				{
					src: source,
					hitTestSrc: source,
				},
			);
		},
		baseAppearance,
	);
}

function createAppearancePreviewSources(
	appearance: PetAppearanceConfig,
): Record<PetVisualSlot, string> {
	return PET_VISUAL_SLOTS.reduce<Record<PetVisualSlot, string>>(
		(sources, slot) => {
			sources[slot] = resolveAssetForSlot(appearance, slot).src;
			return sources;
		},
		{
			idle: "",
			working: "",
			"rest-phone": "",
			"rest-tiptoe": "",
			"rest-popsicle": "",
			"rest-looking": "",
			"feedback-head-pat": "",
			"feedback-shy": "",
			"feedback-phone-call": "",
		},
	);
}

function createCustomizedSlots(
	appearanceSources: Partial<Record<PetVisualSlot, string>>,
): Partial<Record<PetVisualSlot, boolean>> {
	return PET_VISUAL_SLOTS.reduce<Partial<Record<PetVisualSlot, boolean>>>(
		(customizedSlots, slot) => {
			if (appearanceSources[slot]) {
				customizedSlots[slot] = true;
			}

			return customizedSlots;
		},
		{},
	);
}

export function mountPetApp(
	root: HTMLElement,
	{
		appearance,
		hitTester,
		windowController = createPetWindowController(),
		storage,
	}: MountPetAppOptions,
): void {
	const preferencesStorage = resolveStorage(storage);
	const initialPreferences = loadPetPreferences(preferencesStorage);
	const state = createPetState();
	const maxPetScale = resolveMaxPetScaleForScreenHeight(
		window.screen?.availHeight ?? 0,
	);
	const shouldDeferNativeResizeCorrection = isWindowsTauriRuntime();
	const initialPetScale = clampPetScale(initialPreferences.petScale, {
		max: maxPetScale,
	});
	let activeRestConfig = { ...initialPreferences.restConfig };
	let activeAppearanceSources = { ...initialPreferences.appearanceSources };
	let activeAppearance = applySavedAppearanceSources(
		appearance,
		activeAppearanceSources,
	);
	const activeImageManager = createPetImageManager({
		appearance: activeAppearance,
	});
	let activeHitTester =
		hitTester ??
		createAlphaHitTester({
			resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
		});
	let currentPetScale = initialPetScale;
	let currentMode: PetMode = state.mode;
	let currentVisualGeometry: PetVisualGeometry = DEFAULT_PET_VISUAL_GEOMETRY;
	let isVisualGeometryPending = false;
	let isVisualGeometryAvailable = true;
	let visualBoundsRequestId = 0;
	const initialAsset = activeImageManager.resolveSnapshot(state.mode);

	root.innerHTML = renderPetStage({
		visualSnapshot: createPetStageVisualSnapshot({
			mode: state.mode,
			frontAssetSrc: initialAsset.src,
			backAssetSrc: initialAsset.src,
		}),
		petScale: initialPetScale,
		settingsUi: {
			isOpen: false,
			idleRestDelayMs: activeRestConfig.idleRestDelayMs,
			restDurationMs: activeRestConfig.restDurationMs,
			appearancePreviewSources:
				createAppearancePreviewSources(activeAppearance),
			customizedSlots: createCustomizedSlots(activeAppearanceSources),
		},
		resizeUi: {
			isMenuOpen: false,
			menuX: 0,
			menuY: 0,
			isEditing: false,
			scaleLabel: "100%",
		},
	});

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
	const resizeAction = root.querySelector<HTMLElement>(
		'[data-action="resize"]',
	);
	const settingsAction = root.querySelector<HTMLElement>(
		'[data-action="open-settings"]',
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
		!resizeAction ||
		!settingsAction ||
		!closeWindowAction ||
		!resizeOverlay ||
		!resizeScaleLabel ||
		!saveResizeAction ||
		!cancelResizeAction ||
		resizeHandles.length === 0
	) {
		throw new Error("Pet stage failed to mount");
	}

	const mountedStage = stage;
	const mountedCard = card;
	const mountedSubjectFrame = subjectFrame;
	const mountedFrontImage = frontImage;
	const mountedBackImage = backImage;
	const mountedContextMenu = contextMenu;
	const mountedResizeOverlay = resizeOverlay;
	const mountedResizeAction = resizeAction;
	const mountedSettingsAction = settingsAction;
	const mountedCloseWindowAction = closeWindowAction;
	const mountedSaveResizeAction = saveResizeAction;
	const mountedCancelResizeAction = cancelResizeAction;
	const mountedResizeHandles = resizeHandles;
	let lastAppliedWindowLayout: LogicalSizeValue | null = null;

	function applySubjectFrameSize(scale: number): void {
		const { subjectFrameSize } = resolvePetLayoutContract(scale, false);
		const frameProperties: Array<[string, string]> = [
			["--pet-subject-frame-width", `${subjectFrameSize.width}px`],
			["--pet-subject-frame-height", `${subjectFrameSize.height}px`],
		];

		frameProperties.forEach(([property, value]) => {
			root.style.setProperty(property, value);
			mountedStage.style.setProperty(property, value);
		});
	}

	function applySharedStyleProperty(property: string, value: string): void {
		root.style.setProperty(property, value);
		mountedStage.style.setProperty(property, value);
	}

	function clearVisualPixelProperties(): void {
		PET_VISUAL_PIXEL_PROPERTIES.forEach((property) => {
			root.style.removeProperty(property);
			mountedStage.style.removeProperty(property);
		});
	}

	function clearVisualRatioProperties(): void {
		PET_VISUAL_RATIO_PROPERTIES.forEach((property) => {
			root.style.removeProperty(property);
			mountedStage.style.removeProperty(property);
		});
	}

	function setVisualGeometryAvailability(available: boolean): void {
		isVisualGeometryAvailable = available;

		if (available) {
			mountedResizeOverlay.removeAttribute("data-visual-geometry-unavailable");
			return;
		}

		mountedResizeOverlay.setAttribute(
			"data-visual-geometry-unavailable",
			"true",
		);
		clearVisualPixelProperties();
		clearVisualRatioProperties();
	}

	function setVisualGeometryPending(pending: boolean): void {
		isVisualGeometryPending = pending;

		if (pending) {
			mountedResizeOverlay.setAttribute("data-visual-geometry-pending", "true");
			clearVisualPixelProperties();
			return;
		}

		mountedResizeOverlay.removeAttribute("data-visual-geometry-pending");
	}

	function getVisiblePetImage(): HTMLImageElement | null {
		if (mountedCard.classList.contains("pet-card--back-visible")) {
			return mountedBackImage ?? mountedFrontImage;
		}

		return mountedFrontImage ?? mountedBackImage;
	}

	function applyMeasuredVisualFrame(
		geometry: PetVisualGeometry = currentVisualGeometry,
	): void {
		if (isVisualGeometryPending || !isVisualGeometryAvailable) {
			clearVisualPixelProperties();
			return;
		}

		const visibleImage = getVisiblePetImage();

		if (!visibleImage) {
			clearVisualPixelProperties();
			return;
		}

		const subjectFrameRect = mountedSubjectFrame.getBoundingClientRect();
		const imageRect = visibleImage.getBoundingClientRect();

		if (
			subjectFrameRect.width <= 0 ||
			subjectFrameRect.height <= 0 ||
			imageRect.width <= 0 ||
			imageRect.height <= 0
		) {
			clearVisualPixelProperties();
			return;
		}

		const containedRect = resolveContainedImageRect(
			{
				width: imageRect.width,
				height: imageRect.height,
			},
			geometry.imageSize,
		);

		if (containedRect.width <= 0 || containedRect.height <= 0) {
			clearVisualPixelProperties();
			return;
		}

		const imageOffsetLeft = imageRect.left - subjectFrameRect.left;
		const imageOffsetTop = imageRect.top - subjectFrameRect.top;
		const clampHorizontal = (value: number): number =>
			Math.min(subjectFrameRect.width, Math.max(0, value));
		const clampVertical = (value: number): number =>
			Math.min(subjectFrameRect.height, Math.max(0, value));

		const pixelProperties: Array<
			[(typeof PET_VISUAL_PIXEL_PROPERTIES)[number], number]
		> = [
			[
				"--pet-visual-left-px",
				clampHorizontal(
					imageOffsetLeft +
						containedRect.left +
						containedRect.width * geometry.bounds.left,
				),
			],
			[
				"--pet-visual-top-px",
				clampVertical(
					imageOffsetTop +
						containedRect.top +
						containedRect.height * geometry.bounds.top,
				),
			],
			[
				"--pet-visual-right-px",
				clampHorizontal(
					imageOffsetLeft +
						containedRect.left +
						containedRect.width * geometry.bounds.right,
				),
			],
			[
				"--pet-visual-bottom-px",
				clampVertical(
					imageOffsetTop +
						containedRect.top +
						containedRect.height * geometry.bounds.bottom,
				),
			],
		];

		pixelProperties.forEach(([property, value]) => {
			applySharedStyleProperty(property, `${value.toFixed(6)}px`);
		});
	}

	function applyPetScale(scale: number): void {
		currentPetScale = scale;
		applySharedStyleProperty("--pet-scale", String(scale));
		applySubjectFrameSize(scale);
		applyMeasuredVisualFrame();
	}

	function applyVisualGeometry(geometry: PetVisualGeometry): void {
		currentVisualGeometry = geometry;
		setVisualGeometryPending(false);
		setVisualGeometryAvailability(true);
		const renderedImageRect = resolveContainedImageRect(
			{
				width: PET_STAGE_BASE_WIDTH_PX,
				height: PET_STAGE_BASE_HEIGHT_PX,
			},
			geometry.imageSize,
		);

		const visualRatioProperties: Array<[string, number]> = [
			[
				"--pet-visual-left-ratio",
				(renderedImageRect.left +
					renderedImageRect.width * geometry.bounds.left) /
					PET_STAGE_BASE_WIDTH_PX,
			],
			[
				"--pet-visual-top-ratio",
				(renderedImageRect.top +
					renderedImageRect.height * geometry.bounds.top) /
					PET_STAGE_BASE_HEIGHT_PX,
			],
			[
				"--pet-visual-right-ratio",
				(renderedImageRect.left +
					renderedImageRect.width * geometry.bounds.right) /
					PET_STAGE_BASE_WIDTH_PX,
			],
			[
				"--pet-visual-bottom-ratio",
				(renderedImageRect.top +
					renderedImageRect.height * geometry.bounds.bottom) /
					PET_STAGE_BASE_HEIGHT_PX,
			],
		];

		visualRatioProperties.forEach(([property, value]) => {
			const serializedValue = Number(value).toFixed(6);
			applySharedStyleProperty(property, serializedValue);
		});

		applyMeasuredVisualFrame(geometry);
	}

	function refreshVisualBounds(mode: PetMode = currentMode): void {
		const requestId = visualBoundsRequestId + 1;
		visualBoundsRequestId = requestId;
		const resolvedAsset = activeImageManager.resolveSnapshot(mode);
		setVisualGeometryPending(true);

		void loadPetVisualGeometry(
			resolvedAsset.hitTestSrc,
			PET_VISUAL_FRAME_ALPHA_THRESHOLD,
		).then((geometry) => {
			if (requestId !== visualBoundsRequestId) {
				return;
			}

			if (!geometry) {
				setVisualGeometryPending(false);
				setVisualGeometryAvailability(false);
				return;
			}

			applyVisualGeometry(geometry);
		});
	}

	function syncWindowLayout({
		petScale,
		isEditing,
		wasEditing,
		activeResizeCorner,
	}: {
		petScale: number;
		isEditing: boolean;
		wasEditing: boolean;
		activeResizeCorner: ResizeCorner | null;
	}): void {
		const nextLayout = resolvePetWindowLayout(petScale, isEditing);
		if (isEditing !== wasEditing) {
			void windowController.setMinWindowSize?.(
				isEditing ? resolvePetWindowLayout(MIN_PET_SCALE, true) : null,
			);
		}

		if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
			return;
		}

		lastAppliedWindowLayout = nextLayout;

		const resizePromise =
			isEditing &&
			activeResizeCorner &&
			windowController.syncWindowSizeKeepingAnchor
				? windowController.syncWindowSizeKeepingAnchor(
						nextLayout,
						activeResizeCorner,
					)
				: (windowController.syncWindowSizeKeepingCenter?.(nextLayout) ??
					windowController.syncWindowSizeKeepingBottomCenter(nextLayout));

		void resizePromise
			.catch(() => {})
			.then(() => {
				lastAppliedWindowLayout = nextLayout;
			});
	}

	const runtime = createPetRuntime({
		stage: mountedStage,
		card: mountedCard,
		frontFace: frontFace ?? undefined,
		backFace: backFace ?? undefined,
		controlSurface: {
			hasActivePointerGesture: () => controlSurface.hasActivePointerGesture(),
			isContextMenuOpen: () => controlSurface.isContextMenuOpen(),
			isResizeEditing: () => controlSurface.isResizeEditing(),
			consumeSuppressedClick: () => controlSurface.consumeSuppressedClick(),
			syncPointerProtection: (pointer) =>
				controlSurface.syncPointerProtection(pointer),
		},
		hitTester: {
			isInteractiveAt(args) {
				return activeHitTester.isInteractiveAt(args);
			},
		},
		windowController,
		state,
		imageManager: activeImageManager,
		restConfig: activeRestConfig,
		dividerPercent: initialPreferences.dividerPercent,
		onModeChanged(mode) {
			currentMode = mode;
			refreshVisualBounds(mode);
		},
	});

	function refreshPreferencesFromStorage(): void {
		const nextPreferences = loadPetPreferences(preferencesStorage);
		activeRestConfig = { ...nextPreferences.restConfig };
		activeAppearanceSources = { ...nextPreferences.appearanceSources };
		const nextAppearance = applySavedAppearanceSources(
			appearance,
			nextPreferences.appearanceSources,
		);

		activeAppearance = nextAppearance;
		activeImageManager.updateAppearance(nextAppearance);

		if (!hitTester) {
			activeHitTester = createAlphaHitTester({
				resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
			});
		}

		void runtime.dispatch({
			type: "update-rest-config",
			restConfig: nextPreferences.restConfig,
		});
		void runtime.dispatch({
			type: "update-divider-percent",
			dividerPercent: nextPreferences.dividerPercent,
		});
		void runtime.dispatch({
			type: "update-appearance",
			appearance: nextAppearance,
		});
		refreshVisualBounds(currentMode);

		const nextScale = clampPetScale(nextPreferences.petScale, {
			max: maxPetScale,
		});
		if (Math.abs(nextScale - currentPetScale) > 0.0001) {
			applyPetScale(nextScale);
			syncWindowLayout({
				petScale: nextScale,
				isEditing: false,
				wasEditing: false,
				activeResizeCorner: null,
			});
		}
	}

	const controlSurface = createPetControlSurface({
		card: mountedCard,
		contextMenu: mountedContextMenu,
		resizeAction: mountedResizeAction,
		settingsAction: mountedSettingsAction,
		closeWindowAction: mountedCloseWindowAction,
		resizeOverlay: mountedResizeOverlay,
		resizeScaleLabel,
		saveResizeAction: mountedSaveResizeAction,
		cancelResizeAction: mountedCancelResizeAction,
		resizeHandles: mountedResizeHandles,
		settingsPanel: settingsPanel ?? undefined,
		closeSettingsAction: closeSettingsAction ?? undefined,
		resetSettingsAction: resetSettingsAction ?? undefined,
		idleRestDelayInput: idleRestDelayInput ?? undefined,
		idleRestDelayOutput: idleRestDelayOutput ?? undefined,
		restDurationInput: restDurationInput ?? undefined,
		restDurationOutput: restDurationOutput ?? undefined,
		appearancePreviews,
		appearanceStatusTexts,
		appearanceInputs,
		appearanceResetActions,
		initialPetScale,
		initialRestConfig: activeRestConfig,
		initialAppearanceSources: activeAppearanceSources,
		initialAppearancePreviewSources:
			createAppearancePreviewSources(activeAppearance),
		maxPetScale,
		preferencesStorage,
		windowController,
		applyPetScale,
		syncWindowLayout,
		applyRestConfig(restConfig) {
			activeRestConfig = { ...restConfig };
			void runtime.dispatch({ type: "update-rest-config", restConfig });
		},
		applyAppearanceSource(slot, source) {
			activeAppearanceSources = source
				? {
						...activeAppearanceSources,
						[slot]: source,
					}
				: (Object.fromEntries(
						Object.entries(activeAppearanceSources).filter(
							([currentSlot]) => currentSlot !== slot,
						),
					) as Partial<Record<PetVisualSlot, string>>);

			activeAppearance = applySavedAppearanceSources(
				appearance,
				activeAppearanceSources,
			);
			activeImageManager.updateAppearance(activeAppearance);

			if (!hitTester) {
				activeHitTester = createAlphaHitTester({
					resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
				});
			}

			void runtime.dispatch({
				type: "update-appearance",
				appearance: activeAppearance,
			});
			refreshVisualBounds(currentMode);
		},
		resetSettings() {
			activeRestConfig = { ...DEFAULT_PET_REST_CONFIG };
			activeAppearanceSources = {};
			activeAppearance = appearance;
			activeImageManager.updateAppearance(activeAppearance);

			if (!hitTester) {
				activeHitTester = createAlphaHitTester({
					resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
				});
			}

			void runtime.dispatch({
				type: "update-rest-config",
				restConfig: activeRestConfig,
			});
			void runtime.dispatch({
				type: "update-appearance",
				appearance: activeAppearance,
			});
			refreshVisualBounds(currentMode);
		},
		openSettingsWindow() {
			return openPetConsoleWindow();
		},
		dispatchRuntimeCommand(command) {
			void runtime.dispatch(command);
		},
	});

	runtime.attach();
	controlSurface.attach();
	applyVisualGeometry(DEFAULT_PET_VISUAL_GEOMETRY);
	refreshVisualBounds(currentMode);

	void runtime.dispatch({ type: "set-interactive", interactive: false });
	void windowController.onFocusChanged(() => {});
	void windowController.onResized?.((size) => {
		if (!controlSurface.isResizeEditing()) {
			return;
		}

		const minimumEditingLayout = resolvePetWindowLayout(MIN_PET_SCALE, true);
		const nextScale = resolvePetScaleFromWindowSize(size, maxPetScale, true);
		controlSurface.syncResizePreviewScale(nextScale);

		const expectedLayout = resolvePetWindowLayout(nextScale, true);
		if (areLogicalSizesEqual(size, expectedLayout)) {
			lastAppliedWindowLayout = expectedLayout;
			return;
		}

		const activeResizeCorner = controlSurface.getActiveResizeCorner();
		if (shouldDeferNativeResizeCorrection && activeResizeCorner) {
			if (
				size.width >= minimumEditingLayout.width &&
				size.height >= minimumEditingLayout.height
			) {
				lastAppliedWindowLayout = size;
				return;
			}

			const minimumCorrection =
				windowController.syncWindowSizeKeepingAnchor?.(
					minimumEditingLayout,
					activeResizeCorner as PetWindowResizeAnchor,
				) ??
				windowController.syncWindowSizeKeepingBottomCenter(
					minimumEditingLayout,
				);

			void minimumCorrection
				.catch(() => {})
				.then(() => {
					lastAppliedWindowLayout = minimumEditingLayout;
				});
			lastAppliedWindowLayout = size;
			return;
		}

		const correction =
			activeResizeCorner && windowController.syncWindowSizeKeepingAnchor
				? windowController.syncWindowSizeKeepingAnchor(
						expectedLayout,
						activeResizeCorner as PetWindowResizeAnchor,
					)
				: (windowController.syncWindowSizeKeepingCenter?.(expectedLayout) ??
					windowController.syncWindowSizeKeepingBottomCenter(expectedLayout));

		void correction
			.catch(() => {})
			.then(() => {
				lastAppliedWindowLayout = expectedLayout;
			});
	});

	window.addEventListener("storage", (event) => {
		if (event.key && event.key !== PREFERENCES_KEY) {
			return;
		}

		refreshPreferencesFromStorage();
	});

	window.setInterval(() => {
		void runtime.syncInteractivityFromCursor();
	}, CURSOR_POLL_INTERVAL_MS);
}
