import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { createPetImageManager } from "../asset-store/pet-image-manager";
import { createPetRuntime, type PetRuntime } from "../runtime/pet-runtime";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "../runtime/pet-runtime-contract";
import { createPetState } from "../runtime/pet-state";
import { renderPetSubjectStage } from "../runtime/pet-stage";
import type { PetPreferences } from "../state/pet-preferences";
import {
	DEFAULT_PET_CHAT_STAGE_PROFILE,
	type PetChatStageProfile,
} from "../state/pet-chat-stage-profile";
import { resolveSuiteAppearanceSources, type InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	createPetAssetGeometryResolver,
	type PetAssetGeometryResolver,
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from "../asset-store/pet-asset-geometry";
import { loadPetVisualGeometry, resolveContainedImageRect, type PetVisualGeometry } from "../asset-store/pet-geometry";
import { createPetAppAppearanceSnapshotFromPreferences } from "../pet-app/appearance-snapshot";
import {
	createPetRuntimeProjectionFromPreferences,
	resolveClickFeedbackDurationOverrides,
	resolveRestDurationOverrides,
} from "../pet-app/runtime-projection";
import {
	emitPetChatCompanionStageFailed,
	emitPetChatCompanionStageReady,
	type PetChatHandoffEmit,
} from "../shell/pet-chat-handoff";
import type { PetRuntimeTriggerBindings } from "../runtime/pet-runtime-contract";
import {
	PET_STAGE_BASE_HEIGHT_PX,
	PET_STAGE_BASE_WIDTH_PX,
} from "../pet-app/layout";
import { DEFAULT_PET_VISUAL_GEOMETRY } from "../asset-store/pet-geometry";
import {
	collectPetStageCssVariables,
	createPetStageDiagnosticsCopy,
	createPetStageDiagnosticsStore,
	createPetStageFitTraceEntry,
	isPetStageDebugEnabled,
	type PetStageDiagnosticsStore,
	type PetStageFitTraceReason,
} from "../runtime/pet-stage-diagnostics";
import {
	resolvePetStageViewportProfileLayout,
	type PetStageViewportLayout,
	type PetStageViewportProfileLayout,
	type PetStageViewportRect,
	type PetStageViewportVisualBounds,
	type PetStageViewportVisualGeometryStatus,
} from "../runtime/pet-stage-viewport";
import { resolveInstalledAssetGeometryMetadata } from "../pet-app/visual-geometry";

export interface PetChatCompanionStageSnapshot {
	handoffId?: string;
	appearance: PetAppearanceConfig;
	preferences: PetPreferences;
	petScale?: number;
	/** Resolves installed-asset geometry metadata for the mounted idle asset. */
	installedAssetRegistry?: InstalledAssetRegistry;
	assetGeometryResolver?: PetAssetGeometryResolver;
	refreshInstalledAssetRegistry?: () => Promise<number>;
}

export interface PetChatCompanionStageController {
	runtime: PetRuntime;
	emitReady(handoffId: string): Promise<void>;
	getAvailableActionTokens(): readonly string[];
	getTriggerBindings(): PetRuntimeTriggerBindings;
	copyStageDiagnostics(): string;
	setChatStageProfile(profile: PetChatStageProfile | undefined): void;
	refreshLayout(): void;
	getLayout(): PetStageViewportProfileLayout | undefined;
	prepareRecommendation(): void;
	getRecommendedOffsetY(): number | undefined;
	destroy(): void;
}

export interface MountPetChatCompanionStageOptions {
	snapshot?: PetChatCompanionStageSnapshot;
	emit?: PetChatHandoffEmit;
	stageDiagnosticsStore?: PetStageDiagnosticsStore;
	isStageDebugEnabled?: () => boolean;
	onLayoutChange?: () => void;
}

export interface PetChatCompanionStageFitInput {
	containerWidth: number;
	containerHeight: number;
	visualBounds?: PetStageViewportVisualBounds;
	visualGeometryStatus?: PetStageViewportVisualGeometryStatus;
	chatStage?: PetChatStageProfile;
}

export interface PetChatCompanionStageFit {
	scale: number;
	subjectFrameWidth: number;
	subjectFrameHeight: number;
	floor: {
		centerX: number;
		top: number;
		height: number;
		visualBottom: number;
	};
	layout: PetStageViewportProfileLayout;
	stageMode: PetChatCompanionStageMode;
}

export type PetChatCompanionStageMode = "full" | "compact" | "hidden";

const CHAT_COMPANION_STAGE_FIT = {
	reservedInsetRatioX: 0.1,
	reservedInsetTopRatio: 0.04,
	minScale: 0.62,
	maxScale: 1.6,
	hiddenScaleThreshold: 0.36,
};

const CHAT_COMPANION_STAGE_FLOOR = {
	full: {
		minHeight: 38,
		heightRatio: 0.1,
		maxHeight: 72,
	},
	compact: {
		minHeight: 18,
		heightRatio: 0.06,
		maxHeight: 34,
	},
	visualBottomOverlapRatio: 0.35,
	bottomMarginPx: 6,
};

function clampNumber(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function resolvePetChatCompanionStageMode(layout: PetStageViewportLayout): PetChatCompanionStageMode {
	if (!layout.fits || layout.scale < CHAT_COMPANION_STAGE_FIT.hiddenScaleThreshold) {
		return "hidden";
	}

	return layout.isBelowMinScale ? "compact" : "full";
}

function resolvePetChatCompanionStageFloor(
	layout: PetStageViewportLayout,
	stageMode: PetChatCompanionStageMode,
): PetChatCompanionStageFit["floor"] {
	const floorSize = stageMode === "compact"
		? CHAT_COMPANION_STAGE_FLOOR.compact
		: CHAT_COMPANION_STAGE_FLOOR.full;
	const height = clampNumber(
		layout.visualRect.height * floorSize.heightRatio,
		floorSize.minHeight,
		floorSize.maxHeight,
	);
	const visualBottom = layout.visualRect.y + layout.visualRect.height;

	return {
		centerX: layout.visualRect.x + layout.visualRect.width / 2,
		top: visualBottom - height * CHAT_COMPANION_STAGE_FLOOR.visualBottomOverlapRatio,
		height,
		visualBottom,
	};
}

function resolvePetChatCompanionStageReservedBottom(layout: PetStageViewportLayout): number {
	const stageMode = resolvePetChatCompanionStageMode(layout);
	const floor = resolvePetChatCompanionStageFloor(layout, stageMode);
	const floorBelowVisualBottom = floor.height * (1 - CHAT_COMPANION_STAGE_FLOOR.visualBottomOverlapRatio);

	return floorBelowVisualBottom + CHAT_COMPANION_STAGE_FLOOR.bottomMarginPx;
}

export function resolvePetChatCompanionStageFit({
	containerWidth,
	containerHeight,
	visualBounds = DEFAULT_PET_VISUAL_GEOMETRY.bounds,
	visualGeometryStatus = "fallback",
	chatStage = DEFAULT_PET_CHAT_STAGE_PROFILE,
}: PetChatCompanionStageFitInput): PetChatCompanionStageFit | undefined {
	if (containerWidth <= 0 || containerHeight <= 0) {
		return undefined;
	}

	const baseLayoutInput = {
		viewportWidth: containerWidth,
		viewportHeight: containerHeight,
		subjectBaseWidth: PET_STAGE_BASE_WIDTH_PX,
		subjectBaseHeight: PET_STAGE_BASE_HEIGHT_PX,
		visualBounds,
		visualGeometryStatus,
		minScale: CHAT_COMPANION_STAGE_FIT.minScale,
		maxScale: CHAT_COMPANION_STAGE_FIT.maxScale,
		minScalePolicy: "prefer-contain" as const,
		fitMode: "contain" as const,
		anchor: "bottom-center" as const,
		reservedInsets: {
			left: containerWidth * (CHAT_COMPANION_STAGE_FIT.reservedInsetRatioX / 2),
			right: containerWidth * (CHAT_COMPANION_STAGE_FIT.reservedInsetRatioX / 2),
			top: containerHeight * CHAT_COMPANION_STAGE_FIT.reservedInsetTopRatio,
			bottom: 0,
		},
		profile: {
			scaleMultiplier: chatStage.scaleMultiplier,
			offsetX: chatStage.offsetX,
			offsetY: chatStage.offsetY,
		},
		// A suite profile may shrink the subject below the auto minScale, but
		// never below the visibility threshold that hides the stage entirely.
		minProfileScale: CHAT_COMPANION_STAGE_FIT.hiddenScaleThreshold,
	};
	const initialLayout = resolvePetStageViewportProfileLayout(baseLayoutInput);
	const layout = resolvePetStageViewportProfileLayout({
		...baseLayoutInput,
		reservedInsets: {
			...baseLayoutInput.reservedInsets,
			bottom: resolvePetChatCompanionStageReservedBottom(initialLayout),
		},
	});
	const stageMode = resolvePetChatCompanionStageMode(layout);

	return {
		scale: layout.scale,
		subjectFrameWidth: Math.round(layout.subjectFrameWidth),
		subjectFrameHeight: Math.round(layout.subjectFrameHeight),
		floor: resolvePetChatCompanionStageFloor(layout, stageMode),
		layout,
		stageMode,
	};
}

/** Compare with the bottom anchor at the current multiplier and horizontal position. */
export function resolvePetChatStageRecommendedOffsetY(
	fit: PetChatCompanionStageFit,
	idle: PetStageViewportVisualBounds,
	actionTop: number,
): number | undefined {
	const { availableRect, visualRect, subjectFrameHeight, visualGeometryStatus } = fit.layout;
	if (fit.stageMode === "hidden" || visualGeometryStatus !== "ready" || availableRect.height <= 0) {
		return undefined;
	}
	const slack = Math.max(0, availableRect.height - visualRect.height);
	const actionVisualTop = visualRect.y + (actionTop - idle.top) * subjectFrameHeight;
	// Keep headroom for the existing vertical and tilt presets above the static action union.
	const motionHeadroom = 28 + subjectFrameHeight * 0.06;
	const safeTravel = Math.max(0, actionVisualTop - motionHeadroom);
	const travel = Math.min(0.4 * slack, safeTravel);
	return travel === 0 ? 0 : -travel / availableRect.height;
}

function createNoopControlSurface() {
	return {
		hasActivePointerGesture: () => false,
		isContextMenuOpen: () => false,
		isResizeEditing: () => false,
		consumeSuppressedClick: () => false,
		syncPointerProtection: () => {},
	};
}

function createNoopHitTester() {
	return {
		async isInteractiveAt() {
			return false;
		},
	};
}

function createNoopWindowController() {
	return {
		async setInteractive(): Promise<void> {},
		async getCursorPosition() {
			return null;
		},
		async getWindowOuterPosition() {
			return null;
		},
		async getScaleFactor() {
			return window.devicePixelRatio || 1;
		},
	};
}

const defaultStageDiagnosticsStore = createPetStageDiagnosticsStore();

function rectFromDomRect(rect: DOMRect): PetStageViewportRect {
	return {
		x: rect.x,
		y: rect.y,
		width: rect.width,
		height: rect.height,
	};
}

function readStageCssVariables(stage: HTMLElement, stageShell: HTMLElement | null): Record<string, string> {
	const values: Record<string, string> = {};
	const stageStyle = window.getComputedStyle(stage);
	const shellStyle = stageShell ? window.getComputedStyle(stageShell) : undefined;

	for (const name of [
		"--pet-scale",
		"--pet-subject-frame-width",
		"--pet-subject-frame-height",
	] as const) {
		values[name] = stageStyle.getPropertyValue(name);
	}

	for (const name of [
		"--pet-chat-companion-fit-width",
		"--pet-chat-companion-fit-height",
		"--pet-chat-companion-visual-width",
		"--pet-chat-companion-fit-scale",
		"--pet-chat-companion-floor-x",
		"--pet-chat-companion-floor-y",
		"--pet-chat-companion-floor-height",
		"--pet-chat-companion-visual-bottom",
	] as const) {
		values[name] = shellStyle?.getPropertyValue(name) ?? "";
	}

	return values;
}

function createCompanionStageFitController(
	host: HTMLElement,
	stage: HTMLElement,
	{
		chatStage,
		traceStore = defaultStageDiagnosticsStore,
		onLayoutChange,
		isStageDebugEnabled: resolveStageDebugEnabled = () => isPetStageDebugEnabled({ storage: window.localStorage }),
	}: {
		chatStage?: PetChatStageProfile;
		traceStore?: PetStageDiagnosticsStore;
		onLayoutChange?: () => void;
		isStageDebugEnabled?: () => boolean;
	} = {},
) {
	const stageShell = host.closest<HTMLElement>("[data-chat-companion-stage]");
	const fitStyleTarget = stageShell ?? host;
	let previousScale: number | undefined;
	let lastFitReason: PetStageFitTraceReason = "mount";
	// Geometry starts at the default fallback and is upgraded asynchronously
	// once the mounted idle asset resolves; fallback/pending geometry must
	// never hide the stage.
	let visualBounds: PetStageViewportVisualBounds = DEFAULT_PET_VISUAL_GEOMETRY.bounds;
	let visualGeometryStatus: PetStageViewportVisualGeometryStatus = "fallback";
	let destroyed = false;
	let currentChatStage = chatStage;
	let currentFit: PetChatCompanionStageFit | undefined;
	let recommendedOffsetY: number | undefined;
	let actionTop: number | undefined;

	function applyFit(reason: PetStageFitTraceReason = lastFitReason): void {
		if (destroyed) {
			return;
		}

		lastFitReason = reason;
		const rect = host.getBoundingClientRect();
		const profile = currentChatStage ?? DEFAULT_PET_CHAT_STAGE_PROFILE;
		const input = {
			containerWidth: host.clientWidth || rect.width,
			containerHeight: host.clientHeight || rect.height,
			visualBounds,
			visualGeometryStatus,
			chatStage: profile,
		};
		let fit = resolvePetChatCompanionStageFit(input);
		recommendedOffsetY = undefined;
		if (fit && actionTop !== undefined && !stageShell?.hasAttribute("inert")) {
			const bottomFit = profile.offsetY === 0 ? fit : resolvePetChatCompanionStageFit({
				...input, chatStage: { ...profile, offsetY: 0 },
			});
			if (bottomFit) {
				recommendedOffsetY = resolvePetChatStageRecommendedOffsetY(bottomFit, visualBounds, actionTop);
			}
			if (!currentChatStage && recommendedOffsetY) {
				fit = resolvePetChatCompanionStageFit({
					...input, chatStage: { ...profile, offsetY: recommendedOffsetY },
				});
			}
		}
		currentFit = fit;
		if (!fit) {
			onLayoutChange?.();
			return;
		}

		stage.style.setProperty("--pet-scale", fit.scale.toFixed(3));
		stage.style.setProperty("--pet-subject-frame-width", `${fit.subjectFrameWidth}px`);
		stage.style.setProperty("--pet-subject-frame-height", `${fit.subjectFrameHeight}px`);
		stage.style.setProperty("--pet-stage-offset-x", `${fit.layout.offsetX.toFixed(3)}px`);
		stage.style.setProperty("--pet-stage-offset-y", `${fit.layout.offsetY.toFixed(3)}px`);
		fitStyleTarget.style.setProperty("--pet-chat-companion-fit-width", `${fit.subjectFrameWidth}px`);
		fitStyleTarget.style.setProperty("--pet-chat-companion-fit-height", `${fit.subjectFrameHeight}px`);
		fitStyleTarget.style.setProperty("--pet-chat-companion-visual-width", `${fit.layout.visualRect.width}px`);
		fitStyleTarget.style.setProperty("--pet-chat-companion-fit-scale", fit.scale.toFixed(3));
		const floorOffsetRect = stageShell?.getBoundingClientRect();
		const floorOffsetX = host.offsetParent === stageShell
			? host.offsetLeft
			: floorOffsetRect ? rect.x - floorOffsetRect.x : 0;
		const floorOffsetY = host.offsetParent === stageShell
			? host.offsetTop
			: floorOffsetRect ? rect.y - floorOffsetRect.y : 0;
		fitStyleTarget.style.setProperty("--pet-chat-companion-floor-x", `${(fit.floor.centerX + floorOffsetX).toFixed(3)}px`);
		fitStyleTarget.style.setProperty("--pet-chat-companion-floor-y", `${(fit.floor.top + floorOffsetY).toFixed(3)}px`);
		fitStyleTarget.style.setProperty("--pet-chat-companion-floor-height", `${fit.floor.height.toFixed(3)}px`);
		fitStyleTarget.style.setProperty("--pet-chat-companion-visual-bottom", `${(fit.floor.visualBottom + floorOffsetY).toFixed(3)}px`);
		stageShell?.setAttribute("data-pet-stage-fit-status", fit.layout.fits ? "fit" : "unfit");
		stageShell?.setAttribute("data-pet-stage-fit-constrained-by", fit.layout.isConstrainedBy);
		stageShell?.setAttribute("data-pet-stage-visual-geometry-status", fit.layout.visualGeometryStatus ?? "fallback");
		stageShell?.setAttribute("data-pet-stage-fit-below-min-scale", fit.layout.isBelowMinScale ? "true" : "false");
		stageShell?.setAttribute("data-chat-companion-stage-mode", fit.stageMode);

		if (resolveStageDebugEnabled()) {
			const subjectFrame = stage.querySelector<HTMLElement>("[data-pet-subject-frame]");
			const image = stage.querySelector<HTMLImageElement>(".pet-card__face--front .pet-image:not([hidden]), .pet-card__face--back .pet-image:not([hidden]), .pet-image");
			const shell = stageShell?.closest<HTMLElement>("[data-chat-sidebar-collapsed]");
			const composer = shell?.querySelector<HTMLElement>("[data-chat-composer]");
			const messages = shell?.querySelector<HTMLElement>("[data-chat-messages]");
			const entry = createPetStageFitTraceEntry({
				surface: "chat-rail-stage",
				reason,
				viewportRect: rectFromDomRect(rect),
				layout: fit.layout,
				previousScale,
				runtimeRect: rectFromDomRect(stage.getBoundingClientRect()),
				subjectFrameRect: subjectFrame ? rectFromDomRect(subjectFrame.getBoundingClientRect()) : undefined,
				imageRect: image ? rectFromDomRect(image.getBoundingClientRect()) : undefined,
				postTransformVisualRect: image ? rectFromDomRect(image.getBoundingClientRect()) : undefined,
				stageMode: fit.stageMode,
				composerRect: composer ? rectFromDomRect(composer.getBoundingClientRect()) : undefined,
				messagesRect: messages ? rectFromDomRect(messages.getBoundingClientRect()) : undefined,
				messagesScrollHeight: messages?.scrollHeight,
				messagesClientHeight: messages?.clientHeight,
				viewportHeight: window.visualViewport?.height ?? window.innerHeight,
			});
			traceStore.append(entry);
			stageShell?.setAttribute("data-pet-stage-last-fit-reason", reason);
			stageShell?.setAttribute("data-pet-stage-last-fit-scale", fit.scale.toFixed(3));
			stageShell?.setAttribute(
				"data-pet-stage-css-variable-count",
				Object.keys(collectPetStageCssVariables(readStageCssVariables(stage, stageShell))).length.toString(),
			);
		}

		previousScale = fit.scale;
		onLayoutChange?.();
	}

	applyFit("mount");

	function applyVisualGeometry(next: {
		bounds: PetStageViewportVisualBounds;
		status: PetStageViewportVisualGeometryStatus;
	}): void {
		if (destroyed) {
			return;
		}

		visualBounds = next.bounds;
		visualGeometryStatus = next.status;
		applyFit("geometry-update");
	}

	function handleWindowResize() {
		applyFit("window-resize");
	}

	function setChatStageProfile(profile: PetChatStageProfile | undefined): void {
		currentChatStage = profile;
		applyFit("profile-update");
	}
	const refreshLayout = () => applyFit("visibility-change");
	const getLayout = () => currentFit?.layout;
	const setActionTop = (top: number) => {
		if (destroyed) return;
		actionTop = top;
		applyFit("geometry-update");
	};
	const getRecommendedOffsetY = () => destroyed || stageShell?.hasAttribute("inert") ? undefined : recommendedOffsetY;

	if (typeof ResizeObserver === "undefined") {
		window.addEventListener("resize", handleWindowResize);
		return {
			applyVisualGeometry,
			setChatStageProfile,
			refreshLayout,
			getLayout,
			setActionTop,
			getRecommendedOffsetY,
			destroy() {
				destroyed = true;
				window.removeEventListener("resize", handleWindowResize);
			},
		};
	}

	const observer = new ResizeObserver(() => {
		applyFit("resize-observer");
	});
	observer.observe(host);

	window.addEventListener("resize", handleWindowResize);

	return {
		applyVisualGeometry,
		setChatStageProfile,
		refreshLayout,
		getLayout,
		setActionTop,
		getRecommendedOffsetY,
		destroy() {
			destroyed = true;
			observer.disconnect();
			window.removeEventListener("resize", handleWindowResize);
		},
	};
}

async function emitStageFailed(
	handoffId: string | undefined,
	reason: string,
	emit: PetChatHandoffEmit | undefined,
): Promise<void> {
	if (!handoffId) {
		return;
	}

	await emitPetChatCompanionStageFailed({
		handoffId,
		sourceWindow: "pet-chat",
		targetWindow: "main",
		reason,
	}, { emit }).catch(() => {});
}

function resolveActiveSuiteChatStage(preferences: PetPreferences): PetChatStageProfile | undefined {
	const suiteLibrary = preferences.suiteLibrary;
	const activeSuite = suiteLibrary?.suites.find((suite) => suite.id === suiteLibrary.activeSuiteId)
		?? suiteLibrary?.suites[0];

	return activeSuite?.chatStage;
}

export function resolveChatStageAppearance(snapshot: PetChatCompanionStageSnapshot): PetAppearanceConfig {
	const { preferences } = snapshot;
	const { suites, activeSuiteId } = preferences.suiteLibrary;
	const suite = suites.find((candidate) => candidate.id === activeSuiteId) ?? suites[0];
	const appearanceSources = suite && snapshot.installedAssetRegistry
		? resolveSuiteAppearanceSources({
			appearanceSources: preferences.appearanceSources,
			appearanceRefs: suite.appearanceRefs,
			installedAssetRegistry: snapshot.installedAssetRegistry,
		})
		: preferences.appearanceSources;
	return createPetAppAppearanceSnapshotFromPreferences({
		baseAppearance: snapshot.appearance,
		preferences: { ...preferences, appearanceSources },
	}).appearance;
}

/**
 * Resolve the mounted idle asset's real visual geometry and hand it to the
 * fit controller. The idle-asset geometry acts as the suite-level reference
 * baseline: it is resolved once per mount so action switches cannot make
 * the stage jump between per-frame bounds. Failures keep the fallback
 * geometry instead of hiding the stage.
 */
export function resolvePetChatStageVisualBounds(geometry: PetVisualGeometry): PetStageViewportVisualBounds {
	// Asset bounds are normalized to the source image. CSS object-fit: contain
	// first letterboxes that image inside the 320 × 440 subject frame.
	const image = resolveContainedImageRect({ width: PET_STAGE_BASE_WIDTH_PX, height: PET_STAGE_BASE_HEIGHT_PX }, geometry.imageSize);
	return {
		left: (image.left + geometry.bounds.left * image.width) / PET_STAGE_BASE_WIDTH_PX,
		right: (image.left + geometry.bounds.right * image.width) / PET_STAGE_BASE_WIDTH_PX,
		top: (image.top + geometry.bounds.top * image.height) / PET_STAGE_BASE_HEIGHT_PX,
		bottom: (image.top + geometry.bounds.bottom * image.height) / PET_STAGE_BASE_HEIGHT_PX,
	};
}

export async function mountPetChatCompanionStage(
	host: HTMLElement,
	{
		snapshot,
		emit,
		stageDiagnosticsStore = defaultStageDiagnosticsStore,
		isStageDebugEnabled: isStageDebugEnabledOption,
		onLayoutChange,
	}: MountPetChatCompanionStageOptions = {},
): Promise<PetChatCompanionStageController | null> {
	if (!snapshot) {
		host.dataset.companionStageStatus = "missing";
		await emitStageFailed(undefined, "snapshot-missing", emit);
		return null;
	}

	async function emitStageReady(handoffId: string): Promise<void> {
		await emitPetChatCompanionStageReady({
			handoffId,
			sourceWindow: "pet-chat",
			targetWindow: "main",
			stage: "companion",
			supports: ["idle", "thinking", "emotion", "action", "error"],
		}, { emit });
	}

	try {
		const appearance = resolveChatStageAppearance(snapshot);
		const state = createPetState();
		const imageManager = createPetImageManager({ appearance });
		const initialAsset = imageManager.resolveSnapshot(state.mode);
		const runtimeProjection = createPetRuntimeProjectionFromPreferences(snapshot.preferences);
		const petScale = snapshot.petScale ?? Math.min(1.08, Math.max(0.72, snapshot.preferences.petScale));

		host.dataset.companionStageStatus = "mounting";
		host.innerHTML = renderPetSubjectStage({
			visualSnapshot: {
				mode: state.mode,
				frontAssetSrc: initialAsset.src,
				backAssetSrc: initialAsset.src,
			},
			petScale,
			label: "聊天内桌宠",
		});

		const stage = host.querySelector<HTMLElement>(".pet-stage");
		const card = host.querySelector<HTMLElement>(".pet-card");
		const frontFace = host.querySelector<HTMLElement>(".pet-card__face--front");
		const backFace = host.querySelector<HTMLElement>(".pet-card__face--back");

		if (!stage || !card) {
			throw new Error("embedded-stage-dom-missing");
		}

		const savedProfile = resolveActiveSuiteChatStage(snapshot.preferences);
		const fitController = createCompanionStageFitController(host, stage, {
			chatStage: savedProfile,
			traceStore: stageDiagnosticsStore,
			isStageDebugEnabled: isStageDebugEnabledOption,
			onLayoutChange,
		});

		const geometryResolver = snapshot.assetGeometryResolver
			?? createPetAssetGeometryResolver({ loadVisualGeometry: loadPetVisualGeometry });
		async function resolveGeometry(imageUrl: string) {
			const result = await geometryResolver.resolve({
				imageUrl,
				alphaThreshold: PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
				stageBaseSize: { width: PET_STAGE_BASE_WIDTH_PX, height: PET_STAGE_BASE_HEIGHT_PX },
				metadata: resolveInstalledAssetGeometryMetadata(imageUrl, snapshot?.installedAssetRegistry),
			});
			return {
				status: result.status,
				bounds: result.status === "ready"
					? resolvePetChatStageVisualBounds(result.geometry)
					: DEFAULT_PET_VISUAL_GEOMETRY.bounds,
			};
		}
		const idleGeometry = resolveGeometry(initialAsset.src);
		void idleGeometry.then(fitController.applyVisualGeometry).catch(() => {
			fitController.applyVisualGeometry({ status: "failed", bounds: DEFAULT_PET_VISUAL_GEOMETRY.bounds });
		});

		let measuringActions = false;
		function prepareRecommendation(): void {
			if (measuringActions) return;
			measuringActions = true;
			void measureActionTop().catch(() => {});
		}
		async function measureActionTop(): Promise<void> {
			const idle = await idleGeometry;
			if (idle.status !== "ready") return;
			const urls = new Set([
				...Object.values(appearance.assets).map((asset) => asset.src),
				...[...runtimeProjection.runtimeActionGroups, ...runtimeProjection.runtimeFreeActivityActionGroups]
					.flatMap((group) => [
						group.resolvedVisual?.src,
						...group.materialPool.enabledMaterials.map((material) => material.src),
					]),
			]);
			urls.delete(initialAsset.src);
			urls.delete(initialAsset.hitTestSrc);
			let top = idle.bounds.top;
			for (const url of urls) {
				if (!url) continue;
				const geometry = await resolveGeometry(url);
				if (geometry.status !== "ready") return;
				top = Math.min(top, geometry.bounds.top);
			}
			fitController.setActionTop(top);
		}

		if (!savedProfile) prepareRecommendation();

		const runtime = createPetRuntime({
			stage,
			card,
			frontFace: frontFace ?? undefined,
			backFace: backFace ?? undefined,
			controlSurface: createNoopControlSurface(),
			hitTester: createNoopHitTester(),
			windowController: createNoopWindowController(),
			state,
			imageManager,
			schedulerConfig: snapshot.preferences.schedulerConfig ?? DEFAULT_PET_SCHEDULER_CONFIG,
			restDurationOverrides: resolveRestDurationOverrides(
				snapshot.preferences.actionEditorActionGroupSettings,
			),
			feedbackDurationOverrides: resolveClickFeedbackDurationOverrides(
				snapshot.preferences.actionEditorActionGroupSettings,
			),
			selectedAppliedActionIds: runtimeProjection.selectedAppliedActionIds,
			templateDefinitions: runtimeProjection.actionTemplates,
			triggerBindings: runtimeProjection.triggerBindings,
			actionGroups: runtimeProjection.runtimeActionGroups,
			freeActivityActionGroups: runtimeProjection.runtimeFreeActivityActionGroups,
			availableActionGroupModes: runtimeProjection.availableActionGroupModes,
			dividerPercent: snapshot.preferences.dividerPercent,
			enableCardClickFeedback: false,
		});

		runtime.attach();
		host.dataset.companionStageStatus = "ready";
		host.dataset.companionStageAppearanceSlots = Object.keys(snapshot.preferences.appearanceSources).length.toString();

		if (snapshot.handoffId) {
			// The opener may still be registering the handoff; its request retries readiness.
			await emitStageReady(snapshot.handoffId).catch(() => undefined);
		}

		return {
			runtime,
			setChatStageProfile(profile) {
				fitController.setChatStageProfile(profile);
				if (!profile) prepareRecommendation();
			},
			refreshLayout: () => fitController.refreshLayout(),
			getLayout: fitController.getLayout,
			getRecommendedOffsetY: fitController.getRecommendedOffsetY,
			prepareRecommendation,
			emitReady: emitStageReady,
			getAvailableActionTokens() {
				return runtimeProjection.availableActionGroupModes;
			},
			getTriggerBindings() {
				return runtimeProjection.triggerBindings;
			},
			copyStageDiagnostics() {
				return createPetStageDiagnosticsCopy({
					store: stageDiagnosticsStore,
					surface: "chat-rail-stage",
				});
			},
			destroy() {
				fitController.destroy();
				runtime.detach();
				if (host.contains(stage)) {
					host.dataset.companionStageStatus = "destroyed";
					host.innerHTML = "";
				}
			},
		};
	} catch (error) {
		host.dataset.companionStageStatus = "failed";
		await emitStageFailed(snapshot.handoffId, error instanceof Error ? error.message : "stage-mount-failed", emit);
		return null;
	}
}
