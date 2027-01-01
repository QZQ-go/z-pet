import { listen as tauriListen, type UnlistenFn } from '@tauri-apps/api/event';
import { listenAuthenticatedChatEvent } from '../shell/pet-chat-event-relay';
import {
	isPetChatCompanionStageRequestPayload,
	PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT,
	type PetChatHandoffEmit,
	type PetChatHandoffListen,
} from '../shell/pet-chat-handoff';
import {
	isPetPresenceCommandPayload,
	PET_PRESENCE_COMMAND_EVENT,
} from '../shell/pet-presence-command';
import {
	mountPetChatCompanionStage,
	resolveChatStageAppearance,
	type PetChatCompanionStageController,
	type PetChatCompanionStageSnapshot,
} from './pet-chat-companion-stage';
import {
	createPetChatCompanionRuntimeBridge,
	type PetChatCompanionRuntimeBridge,
} from './pet-chat-companion-stage-runtime-bridge';
import type { AiChatTraceStore } from './pet-chat-observability';
import type { PetChatStageProfile } from '../state/pet-chat-stage-profile';
import { getActiveSuite } from '../state/pet-preferences-service-state';
import { resolveSuiteIdleMotionStyle } from '../state/pet-builtin-idle-motion';
import type { PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import { resolveInstalledAssetGeometryMetadata } from "../pet-app/visual-geometry";
import { resolveAssetForSlot } from "../asset-store/pet-appearance";
import type { PetStageViewportProfileLayout } from '../runtime/pet-stage-viewport';
import { DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import { resolvePetRuntimeSchedulerConfig } from '../state/pet-preferences-projection';

export interface PetChatCompanionStageLifecycleController {
	getMountKey(snapshot: PetChatCompanionStageSnapshot | undefined): string;
	getPreservedHost(snapshot: PetChatCompanionStageSnapshot | undefined, mountKey: string): HTMLElement | null;
	sync(snapshot: PetChatCompanionStageSnapshot | undefined, mountKey: string): Promise<void>;
	waitForMount(): Promise<void>;
	getRuntimeBridge(): PetChatCompanionRuntimeBridge | null;
	setChatStageProfile(profile: PetChatStageProfile | undefined): void;
	refreshLayout(): void;
	getLayout(): PetStageViewportProfileLayout | undefined;
	prepareRecommendation(): void;
	getRecommendedOffsetY(): number | undefined;
	dispose(): void;
	ensureStageRequestListener(snapshot: PetChatCompanionStageSnapshot | undefined): void;
	ensurePresenceCommandListener(snapshot: PetChatCompanionStageSnapshot | undefined): void;
}

export interface CreatePetChatCompanionStageLifecycleControllerOptions {
	root: HTMLElement;
	traceStore: AiChatTraceStore;
	emit?: PetChatHandoffEmit;
	stageRequestListen?: PetChatHandoffListen;
	presenceCommandListen?: PetChatHandoffListen;
	getIsPresenceFolded: () => boolean;
	onPresenceFoldedChange: (isFolded: boolean) => void;
	onLayoutChange?: () => void;
}

export function createPetChatCompanionStageLifecycleController({
	root,
	traceStore,
	emit,
	stageRequestListen,
	presenceCommandListen,
	getIsPresenceFolded,
	onPresenceFoldedChange,
	onLayoutChange,
}: CreatePetChatCompanionStageLifecycleControllerOptions): PetChatCompanionStageLifecycleController {
	let stageController: PetChatCompanionStageController | null = null;
	let disposed = false;
	let previewProfile: { profile: PetChatStageProfile | undefined } | undefined;
	let requestedIdleMotionStyle: PetIdleMotionStyle | undefined;
	let requestedSchedulerConfig = DEFAULT_PET_SCHEDULER_CONFIG;
	let runtimeBridge: PetChatCompanionRuntimeBridge | null = null;
	let mountKey = '';
	let stageHost: HTMLElement | null = null;
	let mountPromise: Promise<void> | null = null;
	let mountInFlightPromise: Promise<PetChatCompanionStageController | null> | null = null;
	let mountInFlightKey = '';
	let mountInFlightHost: HTMLElement | null = null;
	let stageRequestUnlisten: UnlistenFn | null = null;
	let stageRequestListenPromise: Promise<void> | null = null;
	let presenceCommandUnlisten: UnlistenFn | null = null;
	let presenceCommandListenPromise: Promise<void> | null = null;

	function syncRuntimePreferences(): void {
		stageController?.runtime.setIdleMotionStyle(requestedIdleMotionStyle);
		void stageController?.runtime.dispatch({
			type: 'update-scheduler-config', schedulerConfig: requestedSchedulerConfig,
		});
	}

	async function waitForMount(): Promise<void> {
		try {
			await mountPromise;
		} catch {
			// Mount failures are reflected on the stage host and should not break chat routing fallback.
		}
	}

	async function sync(
		snapshot: PetChatCompanionStageSnapshot | undefined,
		nextMountKey: string,
	): Promise<void> {
		if (disposed) return;
		const host = root.querySelector<HTMLElement>('[data-chat-companion-stage]');
		const runtimeHost = host?.querySelector<HTMLElement>('[data-chat-companion-stage-runtime]') ?? null;

		if (!host || !runtimeHost || !snapshot) {
			mountInFlightPromise = null;
			mountInFlightKey = '';
			mountInFlightHost = null;
			stageController?.destroy();
			stageController = null;
			runtimeBridge = null;
			mountKey = '';
			stageHost = null;
			return;
		}

		requestedIdleMotionStyle = resolveSuiteIdleMotionStyle(getActiveSuite(snapshot.preferences), snapshot.preferences);
		requestedSchedulerConfig = resolvePetRuntimeSchedulerConfig(snapshot.preferences);
		if (stageController && mountKey === nextMountKey && stageHost === host) {
			syncRuntimePreferences();
			return;
		}

		if (
			mountInFlightPromise
			&& mountInFlightKey === nextMountKey
			&& mountInFlightHost === host
		) {
			return;
		}

		stageController?.destroy();
		stageController = null;
		runtimeBridge = null;
		stageHost = host;
		mountKey = nextMountKey;
		const nextMountPromise = mountPetChatCompanionStage(runtimeHost, {
			snapshot,
			emit,
			onLayoutChange() {
				if (!disposed && mountKey === nextMountKey && stageHost === host) onLayoutChange?.();
			},
		});
		mountInFlightPromise = nextMountPromise;
		mountInFlightKey = nextMountKey;
		mountInFlightHost = host;
		const mountedController = await nextMountPromise;

		if (mountInFlightPromise !== nextMountPromise) {
			mountedController?.destroy();
			return;
		}

		host.dataset.companionStageStatus = runtimeHost.dataset.companionStageStatus ?? (mountedController ? 'ready' : 'failed');
		if (runtimeHost.dataset.companionStageAppearanceSlots) {
			host.dataset.companionStageAppearanceSlots = runtimeHost.dataset.companionStageAppearanceSlots;
		} else {
			delete host.dataset.companionStageAppearanceSlots;
		}
		mountInFlightPromise = null;
		mountInFlightKey = '';
		mountInFlightHost = null;
		stageController = mountedController;
		syncRuntimePreferences();
		if (previewProfile) stageController?.setChatStageProfile(previewProfile.profile);
		onLayoutChange?.();
		runtimeBridge = stageController
			? createPetChatCompanionRuntimeBridge({
					getAvailableActionTokens: () => stageController?.getAvailableActionTokens() ?? [],
					getActiveSuiteId: () => snapshot.preferences.suiteLibrary.activeSuiteId,
					getTriggerBindings: () => {
						const triggerBindings = stageController?.getTriggerBindings();
						if (!triggerBindings) {
							throw new Error('companion-stage-trigger-bindings-unavailable');
						}
						return triggerBindings;
					},
					dispatchRuntimeCommand(command) {
						if (!stageController) {
							throw new Error('companion-stage-runtime-unavailable');
						}
						return stageController.runtime.dispatch(command);
					},
					traceStore,
				})
			: null;
	}

	return {
		dispose() {
			disposed = true;
			mountInFlightPromise = null;
			stageController?.destroy();
			stageController = null;
			runtimeBridge = null;
			stageRequestUnlisten?.();
			presenceCommandUnlisten?.();
		},
		getMountKey(snapshot) {
			if (!snapshot) return '';
			const idle = resolveAssetForSlot(resolveChatStageAppearance(snapshot), 'idle');
			const identity = resolveInstalledAssetGeometryMetadata(idle.src, snapshot.installedAssetRegistry)?.assetIdentity;
			return JSON.stringify([snapshot.handoffId, snapshot.preferences.suiteLibrary.activeSuiteId,
				idle.src, identity?.assetId, identity?.sha256 ?? identity?.revision]);
		},

		setChatStageProfile(profile) {
			previewProfile = { profile };
			stageController?.setChatStageProfile(profile);
		},
		refreshLayout() { stageController?.refreshLayout(); },
		getLayout() { return stageController?.getLayout(); },
		prepareRecommendation() { stageController?.prepareRecommendation(); },
		getRecommendedOffsetY() { return stageController?.getRecommendedOffsetY(); },

		getPreservedHost(snapshot, nextMountKey) {
			return snapshot && stageHost && mountKey === nextMountKey
				? stageHost
				: null;
		},

		sync(snapshot, nextMountKey) {
			mountPromise = sync(snapshot, nextMountKey);
			return mountPromise;
		},

		waitForMount,

		getRuntimeBridge() {
			return runtimeBridge;
		},

		ensureStageRequestListener(snapshot) {
			if (!snapshot || stageRequestUnlisten || stageRequestListenPromise) {
				return;
			}

			const listen = stageRequestListen ?? listenAuthenticatedChatEvent;
			stageRequestListenPromise = listen(PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT, (event) => {
				if (!isPetChatCompanionStageRequestPayload(event.payload)) {
					return;
				}

				const { handoffId } = event.payload;
				void waitForMount()
					.then(() => stageController?.emitReady(handoffId))
					.catch(() => {});
			})
				.then((unlisten) => {
					if (disposed) unlisten();
					else stageRequestUnlisten = unlisten;
				})
				.catch(() => {});
		},

		ensurePresenceCommandListener(snapshot) {
			if (!snapshot || presenceCommandUnlisten || presenceCommandListenPromise) {
				return;
			}

			const listen = presenceCommandListen ?? tauriListen;
			presenceCommandListenPromise = listen(PET_PRESENCE_COMMAND_EVENT, (event) => {
				if (!isPetPresenceCommandPayload(event.payload)) {
					return;
				}
				if (event.payload.targetPresence !== 'chatDocked') {
					return;
				}

				const nextFolded = event.payload.command === 'hide';
				if (getIsPresenceFolded() === nextFolded) {
					return;
				}

				onPresenceFoldedChange(nextFolded);
			})
				.then((unlisten) => {
					if (disposed) unlisten();
					else presenceCommandUnlisten = unlisten;
				})
				.catch(() => {});
		},
	};
}
