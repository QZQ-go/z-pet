import {
	createDesktopPetActionEditorModel,
	type PetActionEditorActionGroup,
	type PetActionEditorCreatedActionGroupInput,
	type PetActionEditorSuiteActionGroupInput,
	type PetActionGroupSetting,
} from "./suite/pet-action-editor-model";
import {
	createPetStageVisualSnapshot,
	type PetAppearanceConfig,
	type PetVisualSlot,
} from "./pet-appearance";
import {
	applySavedAppearanceSources,
	createAppearancePreviewSources,
	createCustomizedSlots,
	createSuiteScopedAppearanceSources,
	PET_VISUAL_SLOTS,
} from "./state/pet-appearance-preferences";
import {
	createPetAssetGeometryResolver,
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from "./asset-store/pet-asset-geometry";
import type {
	ComputedPetAssetGeometryEvent,
	PetAssetGeometryMetadata,
} from "./asset-store/pet-asset-geometry";
import type { InstalledAssetRegistry } from "./asset-store/pet-asset-registry";
import { listenToPetChatActionSuggestions } from "./chat/pet-chat-action-events";
import { dispatchPetChatActionSuggestedToRuntime } from "./chat/pet-chat-action-runtime-adapter";
import { openPetChatWindow } from "./shell/pet-chat-window";
import { openPetConsoleWindow } from "./shell/pet-console-window";
import {
	createPetControlSurface,
	type ResizeCorner,
} from "./pet-control-surface";
import {
	DEFAULT_PET_VISUAL_GEOMETRY,
	loadPetVisualGeometry,
} from "./asset-store/pet-geometry";
import { createAlphaHitTester, type PetHitTester } from "./runtime/pet-hit-test";
import { createPetImageManager } from "./asset-store/pet-image-manager";
import {
	areLogicalSizesEqual,
	PET_STAGE_BASE_HEIGHT_PX,
	PET_STAGE_BASE_WIDTH_PX,
	resolveMaxPetScaleForScreenHeight,
	resolvePetLayoutContract,
	resolvePetScaleFromWindowSize,
	resolvePetWindowLayout,
} from "./pet-layout";
import {
	clampPetScale,
	clampRestDurationMs,
	MIN_PET_SCALE,
	PREFERENCES_KEY,
} from "./state/pet-preferences";
import { createPetPreferencesService } from "./state/pet-preferences-service";
import { createPetRuntime } from "./runtime/pet-runtime";
import type {
	PetRuntimeAvailableActionGroupMode,
	PetRuntimeClickFeedbackMode,
	PetRuntimeRestConfig,
} from "./runtime/pet-runtime-contract";
import { renderPetStage } from "./runtime/pet-stage";
import { createPetState, type PetMode } from "./runtime/pet-state";
import { createPetVisualFrameController } from "./asset-store/pet-visual-frame";
import {
	createPetWindowController,
	type LogicalPointValue,
	type LogicalSizeValue,
	type PetWindowController,
	type PetWindowResizeAnchor,
	type PhysicalPoint,
} from "./shell/pet-window";

interface MountPetAppOptions {
	appearance: PetAppearanceConfig;
	hitTester?: PetHitTester;
	windowController?: PetWindowController;
	storage?: Storage;
	installedAssetRegistry?: InstalledAssetRegistry;
	persistComputedAssetGeometry?: (event: {
		assetId: string;
		alphaThreshold: number;
		geometry: ComputedPetAssetGeometryEvent["geometry"];
	}) => Promise<void> | void;
}

export { resolvePetLayoutContract } from "./pet-layout";

const CURSOR_POLL_INTERVAL_MS = 100;
export const PET_VISUAL_FRAME_ALPHA_THRESHOLD =
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD;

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

function resolveResizeAnchorFromActiveCorner(
	corner: ResizeCorner,
): PetWindowResizeAnchor {
	switch (corner) {
		case "top-left":
			return "bottom-right";
		case "top-right":
			return "bottom-left";
		case "bottom-left":
			return "top-right";
		case "bottom-right":
			return "top-left";
	}
}

function resolveSubjectFrameAnchorPoint(
	petScale: number,
	isEditing: boolean,
	anchor: PetWindowResizeAnchor,
): LogicalPointValue {
	const contract = resolvePetLayoutContract(petScale, isEditing);
	const left = contract.subjectFrameOffset.x;
	const top = contract.subjectFrameOffset.y;
	const right = left + contract.subjectFrameSize.width;
	const bottom = top + contract.subjectFrameSize.height;

	switch (anchor) {
		case "top-left":
			return { x: left, y: top };
		case "top-right":
			return { x: right, y: top };
		case "bottom-left":
			return { x: left, y: bottom };
		case "bottom-center":
			return { x: left + contract.subjectFrameSize.width / 2, y: bottom };
		case "bottom-right":
			return { x: right, y: bottom };
	}
}

function resolveCenteredSubjectFrameAnchorPoint(
	windowSize: LogicalSizeValue,
	petScale: number,
	anchor: PetWindowResizeAnchor,
): LogicalPointValue {
	const { subjectFrameSize } = resolvePetLayoutContract(petScale, true);
	const left = (windowSize.width - subjectFrameSize.width) / 2;
	const top = (windowSize.height - subjectFrameSize.height) / 2;
	const right = left + subjectFrameSize.width;
	const bottom = top + subjectFrameSize.height;

	switch (anchor) {
		case "top-left":
			return { x: left, y: top };
		case "top-right":
			return { x: right, y: top };
		case "bottom-left":
			return { x: left, y: bottom };
		case "bottom-center":
			return { x: left + subjectFrameSize.width / 2, y: bottom };
		case "bottom-right":
			return { x: right, y: bottom };
	}
}

function resolveInstalledAssetGeometryMetadata(
	imageUrl: string,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
): PetAssetGeometryMetadata | undefined {
	if (!installedAssetRegistry) {
		return undefined;
	}

	return Object.values(installedAssetRegistry).find((entry) =>
		entry.src === imageUrl || entry.hitTestSrc === imageUrl
	)?.geometryMetadata;
}

function resolveInstalledAssetIdForImageUrl(
	imageUrl: string,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
): string | null {
	if (!installedAssetRegistry) {
		return null;
	}

	const entry = Object.values(installedAssetRegistry).find((candidate) =>
		candidate.src === imageUrl || candidate.hitTestSrc === imageUrl
	);

	return entry?.type === "user" ? entry.assetId : null;
}

export function createPetRuntimeProjection({
	appearanceSources,
	actionEditorActionGroupSettings,
	actionGroups,
	createdActionGroups = [],
	removedActionEditorActionGroupIds = [],
}: {
	appearanceSources: Partial<Record<PetVisualSlot, string>>;
	actionEditorActionGroupSettings: Partial<
		Record<PetVisualSlot, PetActionGroupSetting>
	>;
	actionGroups?: PetActionEditorSuiteActionGroupInput[];
	createdActionGroups?: PetActionEditorCreatedActionGroupInput[];
	removedActionEditorActionGroupIds?: string[];
}): {
	freeActivityActionGroups: PetActionEditorActionGroup[];
	availableActionGroupModes: PetRuntimeAvailableActionGroupMode[];
	selectedAppliedActionIds: Partial<Record<PetVisualSlot, string | null>>;
} {
	const actionEditorModel = createDesktopPetActionEditorModel({
		appearanceSources,
		actionGroupSettings: actionEditorActionGroupSettings,
		actionGroups,
		createdActionGroups,
		removedActionEditorActionGroupIds,
	});

	const availableActionGroupModes = Array.from(
		new Set(
			actionEditorModel.actionGroups.map(
				(actionGroup) => actionGroup.slot,
			),
		),
	);

	return {
		freeActivityActionGroups: actionEditorModel.actionGroups.filter(
			(actionGroup) => actionGroup.summary.stateGroupId === "free-activity",
		),
		availableActionGroupModes,
		selectedAppliedActionIds: actionEditorModel.actionGroups.reduce<
			Partial<Record<PetVisualSlot, string | null>>
		>((selectedAppliedActionIds, actionGroup) => {
			selectedAppliedActionIds[actionGroup.slot] =
				actionGroup.summary.runtimeSelectedAppliedActionId;
			return selectedAppliedActionIds;
		}, {}),
	};
}

const REST_DURATION_OVERRIDE_SLOTS = [
	"rest-phone",
	"rest-tiptoe",
	"rest-popsicle",
	"rest-looking",
] as const satisfies readonly PetMode[];

const CLICK_FEEDBACK_DURATION_OVERRIDE_SLOTS = [
	"feedback-head-pat",
	"feedback-shy",
] as const satisfies readonly PetMode[];

function resolveRestDurationOverrides(
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetMode, number>> {
	return REST_DURATION_OVERRIDE_SLOTS.reduce<Partial<Record<PetMode, number>>>(
		(overrides, slot) => {
			const durationMs = actionGroupSettings[slot]?.durationMs;

			if (typeof durationMs === "number" && Number.isFinite(durationMs)) {
				overrides[slot] = clampRestDurationMs(durationMs);
			}

			return overrides;
		},
		{},
	);
}

function resolveClickFeedbackDurationOverrides(
	actionGroupSettings: Partial<Record<PetVisualSlot, PetActionGroupSetting>>,
): Partial<Record<PetRuntimeClickFeedbackMode, number>> {
	return CLICK_FEEDBACK_DURATION_OVERRIDE_SLOTS.reduce<
		Partial<Record<PetRuntimeClickFeedbackMode, number>>
	>((overrides, slot) => {
		const durationMs = actionGroupSettings[slot]?.durationMs;

		if (typeof durationMs === "number" && Number.isFinite(durationMs)) {
			overrides[slot] = clampRestDurationMs(durationMs);
		}

		return overrides;
	}, {});
}

function areRestConfigsEqual(
	left: PetRuntimeRestConfig,
	right: PetRuntimeRestConfig,
): boolean {
	return (
		left.idleRestDelayMs === right.idleRestDelayMs &&
		left.idleRestDelayJitterMs === right.idleRestDelayJitterMs &&
		left.restDurationMs === right.restDurationMs &&
		left.restDurationJitterMs === right.restDurationJitterMs
	);
}

function resolveScreenAvailableRect(): {
	left: number;
	top: number;
	width: number;
	height: number;
} | null {
	const screenWithPosition = window.screen as Screen & {
		availLeft?: unknown;
		availTop?: unknown;
	};
	const width =
		Number.isFinite(window.screen?.availWidth) && window.screen.availWidth > 0
			? window.screen.availWidth
			: window.screen?.width;
	const height =
		Number.isFinite(window.screen?.availHeight) && window.screen.availHeight > 0
			? window.screen.availHeight
			: window.screen?.height;

	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width <= 0 ||
		height <= 0
	) {
		return null;
	}

	return {
		left:
			typeof screenWithPosition.availLeft === "number" &&
			Number.isFinite(screenWithPosition.availLeft)
				? screenWithPosition.availLeft
				: 0,
		top:
			typeof screenWithPosition.availTop === "number" &&
			Number.isFinite(screenWithPosition.availTop)
				? screenWithPosition.availTop
				: 0,
		width,
		height,
	};
}

function isPetWindowPositionVisibleOnCurrentScreen(
	position: PhysicalPoint,
	windowSize: LogicalSizeValue,
): boolean {
	const screenRect = resolveScreenAvailableRect();

	if (!screenRect) {
		return true;
	}

	const windowLeft = position.x;
	const windowTop = position.y;
	const windowRight = position.x + windowSize.width;
	const windowBottom = position.y + windowSize.height;
	const screenRight = screenRect.left + screenRect.width;
	const screenBottom = screenRect.top + screenRect.height;

	return (
		windowLeft >= screenRect.left &&
		windowTop >= screenRect.top &&
		windowRight <= screenRight &&
		windowBottom <= screenBottom
	);
}

function resolveFallbackWindowPosition(windowSize: LogicalSizeValue): PhysicalPoint | null {
	const screenRect = resolveScreenAvailableRect();

	if (!screenRect) {
		return null;
	}

	return {
		x: Math.round(screenRect.left + Math.max(0, (screenRect.width - windowSize.width) / 2)),
		y: Math.round(screenRect.top + Math.max(0, (screenRect.height - windowSize.height) / 2)),
	};
}

export function mountPetApp(
	root: HTMLElement,
	{
		appearance,
		hitTester,
		installedAssetRegistry,
		persistComputedAssetGeometry,
		windowController = createPetWindowController(),
		storage,
	}: MountPetAppOptions,
): void {
	const preferencesStorage = resolveStorage(storage);
	const preferencesService = createPetPreferencesService({
		installedAssetRegistry,
		storage: preferencesStorage,
	});
	const initialPreferences = preferencesService.getSnapshot();
	const state = createPetState();
	const maxPetScale = resolveMaxPetScaleForScreenHeight(
		window.screen?.availHeight ?? 0,
	);
	const shouldDeferNativeResizeCorrection = isWindowsTauriRuntime();
	const initialPetScale = clampPetScale(initialPreferences.petScale, {
		max: maxPetScale,
	});
	let activeRuntimeProjection = createPetRuntimeProjection({
		appearanceSources: initialPreferences.appearanceSources,
		actionEditorActionGroupSettings:
			initialPreferences.actionEditorActionGroupSettings,
		createdActionGroups: initialPreferences.createdActionGroups,
		actionGroups: initialPreferences.actionGroups,
		removedActionEditorActionGroupIds:
			initialPreferences.removedActionEditorActionGroupIds ?? [],
	});
	let activeRestConfig = { ...initialPreferences.restConfig };
	let activeAppearanceSources = createSuiteScopedAppearanceSources({
		appearanceSources: initialPreferences.appearanceSources,
		suiteLibrary: initialPreferences.suiteLibrary,
	});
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
	const savedWindowPosition =
		initialPreferences.localAppState.petWindowPosition &&
		isPetWindowPositionVisibleOnCurrentScreen(
			initialPreferences.localAppState.petWindowPosition,
			resolvePetWindowLayout(initialPetScale, false),
		)
			? initialPreferences.localAppState.petWindowPosition
			: undefined;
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
	const chatAction = root.querySelector<HTMLElement>(
		'[data-action="open-chat"]',
	);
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
		!chatAction ||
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
	const mountedChatAction = chatAction;
	const mountedResizeOverlay = resizeOverlay;
	const mountedResizeAction = resizeAction;
	const mountedSettingsAction = settingsAction;
	const mountedCloseWindowAction = closeWindowAction;
	const mountedSaveResizeAction = saveResizeAction;
	const mountedCancelResizeAction = cancelResizeAction;
	const mountedResizeHandles = resizeHandles;
	let lastAppliedWindowLayout: LogicalSizeValue | null = null;
	let pendingInitialWindowPosition = savedWindowPosition
		? { ...savedWindowPosition }
		: null;
	let pendingInitialWindowPositionSource: "legacy" | "shell" | null =
		savedWindowPosition ? "legacy" : null;
	let initialShellWindowStateResolved = false;
	const initialShellWindowStatePromise = (windowController
		.loadSavedWindowOuterPosition?.() ?? Promise.resolve(null))
		.catch(() => null)
		.then((shellWindowPosition) => {
			initialShellWindowStateResolved = true;
			if (shellWindowPosition) {
				pendingInitialWindowPosition = shellWindowPosition;
				pendingInitialWindowPositionSource = "shell";
			}
			return shellWindowPosition;
		}) ?? Promise.resolve(null);
	let pendingInitialWindowReveal = true;
	const visualFrameController = createPetVisualFrameController({
		root,
		stage: mountedStage,
		resizeOverlay: mountedResizeOverlay,
		subjectFrame: mountedSubjectFrame,
		getVisibleImage: getVisiblePetImage,
	});
	const assetGeometryResolver = createPetAssetGeometryResolver({
		loadVisualGeometry: loadPetVisualGeometry,
		onComputedGeometry(event) {
			const assetId = resolveInstalledAssetIdForImageUrl(
				event.imageUrl,
				installedAssetRegistry,
			);

			if (!assetId) {
				return;
			}

			void persistComputedAssetGeometry?.({
				assetId,
				alphaThreshold: event.alphaThreshold,
				geometry: event.geometry,
			});
		},
	});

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

	function getVisiblePetImage(): HTMLImageElement | null {
		if (mountedCard.classList.contains("pet-card--back-visible")) {
			return mountedBackImage ?? mountedFrontImage;
		}

		return mountedFrontImage ?? mountedBackImage;
	}

	function applyPetScale(scale: number): void {
		currentPetScale = scale;
		applySharedStyleProperty("--pet-scale", String(scale));
		applySubjectFrameSize(scale);
		visualFrameController.applyMeasuredVisualFrame();
	}

	function refreshVisualBounds(mode: PetMode = currentMode): void {
		visualFrameController.refreshVisualBounds({
			mode,
			resolveSnapshot: (nextMode) => {
				const snapshot = activeImageManager.resolveSnapshot(nextMode);
				return {
					...snapshot,
					geometryMetadata: resolveInstalledAssetGeometryMetadata(
						snapshot.hitTestSrc,
						installedAssetRegistry,
					),
				};
			},
			alphaThreshold: PET_VISUAL_FRAME_ALPHA_THRESHOLD,
			resolveGeometry: assetGeometryResolver.resolve,
			stageBaseSize: {
				width: PET_STAGE_BASE_WIDTH_PX,
				height: PET_STAGE_BASE_HEIGHT_PX,
			},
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
		const shouldRevealInitialWindow = !isEditing && pendingInitialWindowReveal;
		if (shouldRevealInitialWindow) {
			pendingInitialWindowReveal = false;
		}

		const revealInitialWindow = async (): Promise<void> => {
			if (!initialShellWindowStateResolved) {
				await initialShellWindowStatePromise;
			}
			const initialWindowPosition = shouldRevealInitialWindow
				? pendingInitialWindowPosition
				: null;
			const shouldMigrateInitialWindowPosition =
				shouldRevealInitialWindow &&
				pendingInitialWindowPositionSource === "legacy";
			if (shouldRevealInitialWindow) {
				pendingInitialWindowPosition = null;
				pendingInitialWindowPositionSource = null;
			}
			lastAppliedWindowLayout = nextLayout;
			if (initialWindowPosition) {
				if (shouldMigrateInitialWindowPosition) {
					await windowController.saveWindowOuterPosition?.(
						initialWindowPosition,
					);
				}
				await windowController.setWindowOuterPosition?.(
					initialWindowPosition,
				);
			} else if (shouldRevealInitialWindow) {
				const fallbackWindowPosition = resolveFallbackWindowPosition(nextLayout);
				if (fallbackWindowPosition) {
					await windowController.setWindowOuterPosition?.(
						fallbackWindowPosition,
					);
					await windowController.saveWindowOuterPosition?.(
						fallbackWindowPosition,
					);
				} else {
					await windowController.centerWindow?.();
				}
			}
			if (shouldRevealInitialWindow) {
				await windowController.showWindow?.();
			}
		};

		if (areLogicalSizesEqual(lastAppliedWindowLayout, nextLayout)) {
			if (shouldRevealInitialWindow) {
				void revealInitialWindow().catch(() => {});
			}
			return;
		}

		const previousLayout = lastAppliedWindowLayout;
		lastAppliedWindowLayout = nextLayout;

		const resizePromise =
			isEditing &&
			activeResizeCorner &&
			previousLayout &&
			windowController.syncWindowSizeKeepingPoint
				? windowController.syncWindowSizeKeepingPoint(
						nextLayout,
						{
							current: resolveCenteredSubjectFrameAnchorPoint(
								previousLayout,
								petScale,
								resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							),
							next: resolveSubjectFrameAnchorPoint(
								petScale,
								isEditing,
								resolveResizeAnchorFromActiveCorner(activeResizeCorner),
							),
						},
					)
				: isEditing &&
						activeResizeCorner &&
						windowController.syncWindowSizeKeepingAnchor
					? windowController.syncWindowSizeKeepingAnchor(
							nextLayout,
							resolveResizeAnchorFromActiveCorner(activeResizeCorner),
						)
				: (windowController.syncWindowSizeKeepingCenter?.(nextLayout) ??
					windowController.syncWindowSizeKeepingBottomCenter(nextLayout));

		void resizePromise
			.catch(() => {})
			.then(revealInitialWindow);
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
		restDurationOverrides: resolveRestDurationOverrides(
			initialPreferences.actionEditorActionGroupSettings,
		),
		feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
			initialPreferences.actionEditorActionGroupSettings,
		),
		selectedAppliedActionIds: activeRuntimeProjection.selectedAppliedActionIds,
		freeActivityActionGroups: activeRuntimeProjection.freeActivityActionGroups,
		availableActionGroupModes: activeRuntimeProjection.availableActionGroupModes,
		dividerPercent: initialPreferences.dividerPercent,
		onModeChanged(mode) {
			currentMode = mode;
			refreshVisualBounds(mode);
		},
	});

	function applyPreferencesSnapshot(
		nextPreferences: typeof initialPreferences,
	): void {
		const previousRestConfig = activeRestConfig;
		activeRestConfig = { ...nextPreferences.restConfig };
		activeAppearanceSources = createSuiteScopedAppearanceSources({
			appearanceSources: nextPreferences.appearanceSources,
			suiteLibrary: nextPreferences.suiteLibrary,
		});
		activeRuntimeProjection = createPetRuntimeProjection({
			appearanceSources: nextPreferences.appearanceSources,
			actionEditorActionGroupSettings:
				nextPreferences.actionEditorActionGroupSettings,
			createdActionGroups: nextPreferences.createdActionGroups,
			actionGroups: nextPreferences.actionGroups,
			removedActionEditorActionGroupIds:
				nextPreferences.removedActionEditorActionGroupIds ?? [],
		});
		const nextAppearance = applySavedAppearanceSources(
			appearance,
			activeAppearanceSources,
		);

		activeAppearance = nextAppearance;
		activeImageManager.updateAppearance(nextAppearance);

		if (!hitTester) {
			activeHitTester = createAlphaHitTester({
				resolveSnapshot: (slot) => activeImageManager.resolveSnapshot(slot),
			});
		}

		if (!areRestConfigsEqual(previousRestConfig, nextPreferences.restConfig)) {
			void runtime.dispatch({
				type: "update-rest-config",
				restConfig: nextPreferences.restConfig,
			});
		}
		void runtime.dispatch({
			type: "update-rest-duration-overrides",
			restDurationOverrides: resolveRestDurationOverrides(
				nextPreferences.actionEditorActionGroupSettings,
			),
		});
		void runtime.dispatch({
			type: "update-feedback-duration-overrides",
			feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
				nextPreferences.actionEditorActionGroupSettings,
			),
		});
		void runtime.dispatch({
			type: "update-selected-applied-actions",
			selectedAppliedActionIds:
				activeRuntimeProjection.selectedAppliedActionIds,
		});
		void runtime.dispatch({
			type: "update-free-activity-action-groups",
			freeActivityActionGroups:
				activeRuntimeProjection.freeActivityActionGroups,
		});
		void runtime.dispatch({
			type: "update-available-action-group-modes",
			availableActionGroupModes:
				activeRuntimeProjection.availableActionGroupModes,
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
		if (controlSurface.isResizeEditing()) {
			return;
		}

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

	preferencesService.subscribe((nextPreferences) => {
		applyPreferencesSnapshot(nextPreferences);
	});

	void listenToPetChatActionSuggestions((event) => {
		void dispatchPetChatActionSuggestedToRuntime(event, {
			availableActionTokens: activeRuntimeProjection.availableActionGroupModes,
			dispatchRuntimeCommand(command) {
				return runtime.dispatch(command);
			},
		}).catch(() => {});
	}).catch(() => {});

	const controlSurface = createPetControlSurface({
		card: mountedCard,
		contextMenu: mountedContextMenu,
		chatAction: mountedChatAction,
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
		resolveAppearancePreviewSources() {
			return createAppearancePreviewSources(activeAppearance);
		},
		maxPetScale,
		preferencesService,
		windowController,
		applyPetScale,
		syncWindowLayout,
		openChatWindow() {
			return openPetChatWindow();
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
	visualFrameController.applyVisualGeometry(DEFAULT_PET_VISUAL_GEOMETRY, {
		width: PET_STAGE_BASE_WIDTH_PX,
		height: PET_STAGE_BASE_HEIGHT_PX,
	});
	refreshVisualBounds(currentMode);

	void runtime.dispatch({ type: "set-interactive", interactive: false });
	void windowController.onFocusChanged(() => {});
	void windowController.onMoved?.((position) => {
		preferencesService.setPetWindowPosition(position);
		void windowController.saveWindowOuterPosition?.(position);
	});
	void windowController.onScaleChanged?.(() => {
		applyPetScale(currentPetScale);
		refreshVisualBounds(currentMode);
		window.dispatchEvent(new Event("resize"));
	});
	void windowController.onResized?.((size) => {
		if (!controlSurface.isResizeEditing()) {
			return;
		}

		const activeResizeCorner = controlSurface.getActiveResizeCorner();
		if (shouldDeferNativeResizeCorrection && activeResizeCorner) {
			return;
		}

		const nextScale = resolvePetScaleFromWindowSize(size, maxPetScale, true);
		controlSurface.syncResizePreviewScale(nextScale);

		const expectedLayout = resolvePetWindowLayout(nextScale, true);
		if (areLogicalSizesEqual(size, expectedLayout)) {
			lastAppliedWindowLayout = expectedLayout;
			return;
		}

		const correction =
			activeResizeCorner && windowController.syncWindowSizeKeepingAnchor
				? windowController.syncWindowSizeKeepingAnchor(
						expectedLayout,
						resolveResizeAnchorFromActiveCorner(activeResizeCorner),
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

		preferencesService.reloadFromStorage();
	});

	window.setInterval(() => {
		void runtime.syncInteractivityFromCursor();
	}, CURSOR_POLL_INTERVAL_MS);
}
