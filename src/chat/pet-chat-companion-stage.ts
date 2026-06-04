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
