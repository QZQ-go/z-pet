import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import { createPetImageManager } from "../asset-store/pet-image-manager";
import { createPetRuntime, type PetRuntime } from "../runtime/pet-runtime";
import { DEFAULT_PET_SCHEDULER_CONFIG } from "../runtime/pet-runtime-contract";
import { createPetState } from "../runtime/pet-state";
import { renderPetSubjectStage } from "../runtime/pet-stage";
import type { PetPreferences } from "../state/pet-preferences";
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
	resolvePetStageViewportLayout,
	type PetStageViewportLayout,
	type PetStageViewportRect,
	type PetStageViewportVisualBounds,
} from "../runtime/pet-stage-viewport";

export interface PetChatCompanionStageSnapshot {
	handoffId?: string;
	appearance: PetAppearanceConfig;
	preferences: PetPreferences;
	petScale?: number;
}

export interface PetChatCompanionStageController {
	runtime: PetRuntime;
	emitReady(handoffId: string): Promise<void>;
	getAvailableActionTokens(): readonly string[];
	getTriggerBindings(): PetRuntimeTriggerBindings;
	copyStageDiagnostics(): string;
	destroy(): void;
}

export interface MountPetChatCompanionStageOptions {
	snapshot?: PetChatCompanionStageSnapshot;
	emit?: PetChatHandoffEmit;
	stageDiagnosticsStore?: PetStageDiagnosticsStore;
	isStageDebugEnabled?: () => boolean;
}

export interface PetChatCompanionStageFitInput {
	containerWidth: number;
	containerHeight: number;
	visualBounds?: PetStageViewportVisualBounds;
}

export interface PetChatCompanionStageFit {
	scale: number;
	subjectFrameWidth: number;
	subjectFrameHeight: number;
	layout: PetStageViewportLayout;
	stageMode: PetChatCompanionStageMode;
}

export type PetChatCompanionStageMode = "full" | "compact" | "hidden";

const CHAT_COMPANION_STAGE_FIT = {
	reservedInsetRatioX: 0.1,
	reservedInsetTopRatio: 0.04,
	reservedInsetBottomRatio: 0.16,
	minScale: 0.62,
	maxScale: 1.6,
	hiddenScaleThreshold: 0.36,
};

function resolvePetChatCompanionStageMode(layout: PetStageViewportLayout): PetChatCompanionStageMode {
	if (!layout.fits || layout.scale < CHAT_COMPANION_STAGE_FIT.hiddenScaleThreshold) {
		return "hidden";
	}

	return layout.isBelowMinScale ? "compact" : "full";
}

export function resolvePetChatCompanionStageFit({
	containerWidth,
	containerHeight,
	visualBounds = DEFAULT_PET_VISUAL_GEOMETRY.bounds,
}: PetChatCompanionStageFitInput): PetChatCompanionStageFit | undefined {
	if (containerWidth <= 0 || containerHeight <= 0) {
		return undefined;
	}

	const layout = resolvePetStageViewportLayout({
		viewportWidth: containerWidth,
		viewportHeight: containerHeight,
		subjectBaseWidth: PET_STAGE_BASE_WIDTH_PX,
		subjectBaseHeight: PET_STAGE_BASE_HEIGHT_PX,
		visualBounds,
			visualGeometryStatus: "fallback",
			minScale: CHAT_COMPANION_STAGE_FIT.minScale,
			maxScale: CHAT_COMPANION_STAGE_FIT.maxScale,
			minScalePolicy: "prefer-contain",
			fitMode: "contain",
			anchor: "bottom-center",
			reservedInsets: {
				left: containerWidth * (CHAT_COMPANION_STAGE_FIT.reservedInsetRatioX / 2),
				right: containerWidth * (CHAT_COMPANION_STAGE_FIT.reservedInsetRatioX / 2),
				top: containerHeight * CHAT_COMPANION_STAGE_FIT.reservedInsetTopRatio,
				bottom: containerHeight * CHAT_COMPANION_STAGE_FIT.reservedInsetBottomRatio,
			},
		});

	return {
		scale: layout.scale,
			subjectFrameWidth: Math.round(layout.subjectFrameWidth),
			subjectFrameHeight: Math.round(layout.subjectFrameHeight),
			layout,
			stageMode: resolvePetChatCompanionStageMode(layout),
		};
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
		"--pet-chat-companion-fit-scale",
	] as const) {
		values[name] = shellStyle?.getPropertyValue(name) ?? "";
	}

	return values;
}

function createCompanionStageFitController(
	host: HTMLElement,
	stage: HTMLElement,
	{
		traceStore = defaultStageDiagnosticsStore,
		isStageDebugEnabled: resolveStageDebugEnabled = () => isPetStageDebugEnabled({ storage: window.localStorage }),
	}: {
		traceStore?: PetStageDiagnosticsStore;
		isStageDebugEnabled?: () => boolean;
	} = {},
) {
	const stageShell = host.closest<HTMLElement>("[data-chat-companion-stage]");
	let previousScale: number | undefined;
	let lastFitReason: PetStageFitTraceReason = "mount";

	function applyFit(reason: PetStageFitTraceReason = lastFitReason): void {
		lastFitReason = reason;
		const rect = host.getBoundingClientRect();
		const fit = resolvePetChatCompanionStageFit({
			containerWidth: rect.width,
			containerHeight: rect.height,
		});

		if (!fit) {
			return;
		}

		stage.style.setProperty("--pet-scale", fit.scale.toFixed(3));
		stage.style.setProperty("--pet-subject-frame-width", `${fit.subjectFrameWidth}px`);
		stage.style.setProperty("--pet-subject-frame-height", `${fit.subjectFrameHeight}px`);
		stage.style.setProperty("--pet-stage-offset-x", `${fit.layout.offsetX.toFixed(3)}px`);
		stage.style.setProperty("--pet-stage-offset-y", `${fit.layout.offsetY.toFixed(3)}px`);
		stageShell?.style.setProperty("--pet-chat-companion-fit-width", `${fit.subjectFrameWidth}px`);
		stageShell?.style.setProperty("--pet-chat-companion-fit-height", `${fit.subjectFrameHeight}px`);
			stageShell?.style.setProperty("--pet-chat-companion-fit-scale", fit.scale.toFixed(3));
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
	}

	applyFit("mount");

	function handleWindowResize() {
		applyFit("window-resize");
	}

	if (typeof ResizeObserver === "undefined") {
		window.addEventListener("resize", handleWindowResize);
		return {
			destroy() {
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
		destroy() {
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

export async function mountPetChatCompanionStage(
	host: HTMLElement,
	{
		snapshot,
		emit,
		stageDiagnosticsStore = defaultStageDiagnosticsStore,
		isStageDebugEnabled: isStageDebugEnabledOption,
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
		const {
			appearance,
			appearanceSources,
		} = createPetAppAppearanceSnapshotFromPreferences({
			baseAppearance: snapshot.appearance,
			preferences: snapshot.preferences,
		});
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

		const fitController = createCompanionStageFitController(host, stage, {
			traceStore: stageDiagnosticsStore,
			isStageDebugEnabled: isStageDebugEnabledOption,
		});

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
			triggerBindings: runtimeProjection.triggerBindings,
			actionGroups: runtimeProjection.actionGroups,
			freeActivityActionGroups: runtimeProjection.freeActivityActionGroups,
			availableActionGroupModes: runtimeProjection.availableActionGroupModes,
			dividerPercent: snapshot.preferences.dividerPercent,
			enableCardClickFeedback: false,
		});

		runtime.attach();
		host.dataset.companionStageStatus = "ready";
		host.dataset.companionStageAppearanceSlots = Object.keys(appearanceSources).length.toString();

		if (snapshot.handoffId) {
			await emitStageReady(snapshot.handoffId);
		}

		return {
			runtime,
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
				host.dataset.companionStageStatus = "destroyed";
				host.innerHTML = "";
			},
		};
	} catch (error) {
		host.dataset.companionStageStatus = "failed";
		await emitStageFailed(snapshot.handoffId, error instanceof Error ? error.message : "stage-mount-failed", emit);
		return null;
	}
}
