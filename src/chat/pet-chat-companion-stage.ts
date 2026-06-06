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
	destroy(): void;
}

export interface MountPetChatCompanionStageOptions {
	snapshot?: PetChatCompanionStageSnapshot;
	emit?: PetChatHandoffEmit;
}

export interface PetChatCompanionStageFitInput {
	containerWidth: number;
	containerHeight: number;
}

export interface PetChatCompanionStageFit {
	scale: number;
	subjectFrameWidth: number;
	subjectFrameHeight: number;
}

const CHAT_COMPANION_STAGE_FIT = {
	widthFillRatio: 0.9,
	heightFillRatio: 0.86,
	railStageScaleRatio: 0.88,
	minScale: 0.62,
	maxBaseScale: 1.8,
	maxScale: 1.6,
	visualWidthRatio: 0.786789 - 0.206671,
	visualHeightRatio: 0.955199 - 0.07334,
};

export function resolvePetChatCompanionStageFit({
	containerWidth,
	containerHeight,
}: PetChatCompanionStageFitInput): PetChatCompanionStageFit | undefined {
	if (containerWidth <= 0 || containerHeight <= 0) {
		return undefined;
	}

	const widthScale = (containerWidth * CHAT_COMPANION_STAGE_FIT.widthFillRatio)
		/ (PET_STAGE_BASE_WIDTH_PX * CHAT_COMPANION_STAGE_FIT.visualWidthRatio);
	const heightScale = (containerHeight * CHAT_COMPANION_STAGE_FIT.heightFillRatio)
		/ (PET_STAGE_BASE_HEIGHT_PX * CHAT_COMPANION_STAGE_FIT.visualHeightRatio);
	const baseScale = Math.min(CHAT_COMPANION_STAGE_FIT.maxBaseScale, Math.min(widthScale, heightScale));
	const fittedScale = baseScale * CHAT_COMPANION_STAGE_FIT.railStageScaleRatio;
	const scale = Math.min(
		CHAT_COMPANION_STAGE_FIT.maxScale,
		Math.max(CHAT_COMPANION_STAGE_FIT.minScale, fittedScale),
	);

	return {
		scale,
		subjectFrameWidth: Math.round(PET_STAGE_BASE_WIDTH_PX * scale),
		subjectFrameHeight: Math.round(PET_STAGE_BASE_HEIGHT_PX * scale),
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

function createCompanionStageFitController(host: HTMLElement, stage: HTMLElement) {
	const stageShell = host.closest<HTMLElement>("[data-chat-companion-stage]");

	function applyFit(): void {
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
		stageShell?.style.setProperty("--pet-chat-companion-fit-width", `${fit.subjectFrameWidth}px`);
		stageShell?.style.setProperty("--pet-chat-companion-fit-height", `${fit.subjectFrameHeight}px`);
		stageShell?.style.setProperty("--pet-chat-companion-fit-scale", fit.scale.toFixed(3));
	}

	applyFit();

	if (typeof ResizeObserver === "undefined") {
		return {
			destroy() {},
		};
	}

	const observer = new ResizeObserver(() => {
		applyFit();
	});
	observer.observe(host);

	return {
		destroy() {
			observer.disconnect();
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

		const fitController = createCompanionStageFitController(host, stage);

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
