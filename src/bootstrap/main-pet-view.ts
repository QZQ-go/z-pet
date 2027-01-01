import {
	createAppDataAssetGeometryResolver,
} from "../asset-store/pet-app-data-asset-geometry";
import { getHostedChatClient } from "../chat/hosted-chat";
import { mountPetApp } from "../pet-app";
import type { PetChatActionRuntimeBridge } from "../pet-app/chat-action-bridge";
import type { SetReplyBubble } from "../pet-app/reply-bubble-placement";
import { attachDesktopReplyBubbleSurface } from "../pet-app/desktop-reply-bubble-surface";
import { createDesktopPetInteractions } from "../pet-app/desktop-pet-interactions";
import { createDesktopPetLineSurface } from "../pet-app/desktop-pet-line-surface";
import { createPetFirstMeeting, type FirstMeetingStage, type PetFirstMeeting } from "../pet-app/first-meeting";
import { createFirstMeetingSurface } from "../pet-app/first-meeting-bubble";
import type { PetRuntimePlaybackEvent } from "../runtime/pet-runtime-contract";
import { consumeFirstMeeting, isFirstMeetingPet, listenFirstMeetingReplay } from "../shell/pet-first-meeting";
import { cancelFirstMeetingInput, listenFirstMeetingInput, openPetQuickInputSurface } from "../shell/pet-quick-input-window";
import { tauriPetVisibilityReasonController } from "../shell/pet-visibility-reason";
import { isTauriRuntime } from "../shell/runtime-environment";
import { trackPetInteractionOccupancy, petInteractionHost } from "../shell/pet-interaction";
import { attachHostedChatPetProjection } from "../pet-app/hosted-chat-pet-projection";
import { createPetQuickReplyExpressionLifecycle } from "../pet-app/quick-reply-expression-lifecycle";
import { openPetChatWindow } from "../shell/pet-chat-window";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { readPerformancePowerModeOverride } from "./performance-power-mode-override";

export async function mountMainPetView(root: HTMLElement): Promise<void> {
	const interactiveOverlays = new Set<HTMLElement>();
	const [context, performancePowerModeOverride, hostedChat] = await Promise.all([
		createDefaultPetBootstrapContext({ resolveInstalledAssets: false }),
		readPerformancePowerModeOverride(),
		getHostedChatClient(),
	]);

	let setReplyBubble: SetReplyBubble | undefined;
	let interactions: ReturnType<typeof createDesktopPetInteractions> | undefined;
	let hostVisible = true;
	let meeting: PetFirstMeeting | undefined;
	let meetingStage: FirstMeetingStage | undefined;
	let earlyTouches: PetRuntimePlaybackEvent[] | undefined;
	let opening = 0;
	let startupInterrupted = false;
	function interruptMeeting() {
		startupInterrupted = true;
		opening++;
		earlyTouches = undefined;
		meeting?.onDismiss();
	}
	let preferencesService: PetPreferencesRepositoryService | undefined;
	let chatActionRuntime: PetChatActionRuntimeBridge | undefined;
	let activeReplyBubbleOverlay: HTMLElement | null = null;
	const petVisibilityListeners = new Set<(visible: boolean) => void>();
	const quickReplyExpressionLifecycle = createPetQuickReplyExpressionLifecycle();
	await mountPetApp(root, {
		createFirstMeeting(stage) {
			meetingStage = stage;
			meeting = createPetFirstMeeting({
				stage,
				present: createFirstMeetingSurface((element, speech) => setReplyBubble?.(element, speech), interactiveOverlays),
				open: openPetQuickInputSurface,
				cancel: cancelFirstMeetingInput,
				checkInputs: () => { void stopInterrupts.refresh(); },
			});
			return meeting;
		},
		onInstallIntent: interruptMeeting,
		onPlaybackEvent(event) {
			if (earlyTouches && event.selection.userTouch) earlyTouches.push(event);
			else interactions?.handle(event);
		},
		onInteractionInterrupt: () => interactions?.interrupt(),
		onReplyBubblePlacementReady(set) { setReplyBubble = set; },
		onPreferencesReady(service) {
			preferencesService = service;
			if (window.__zpetOrdinaryLaunch && service.getSnapshot()?.firstMeetingPending) earlyTouches = [];
		},
		onChatActionRuntimeReady(bridge) { chatActionRuntime = bridge; },
		appearance: context.appearance,
		installedAssetRegistry: context.installedAssetRegistry,
		ensureInstalledAssetsForSuite: context.resolveSuiteAssets,
		refreshInstalledAssetsOnLoad: false,
		convergeSuiteGalleryOnLoad: false,
		performancePowerModeOverride,
		interactiveOverlays,
		quickReplyExpressionLifecycle,
		onPetVisibilityChanged(visible) {
			hostVisible = visible;
			if (!visible) interruptMeeting();
			interactions?.setVisible(visible && !document.hidden);
			for (const listener of petVisibilityListeners) listener(visible);
		},
		assetGeometryResolver: createAppDataAssetGeometryResolver(context.appDataAssetStoreDriver),
	});
	if (!preferencesService) return;
	const mountedPreferences = preferencesService;
	const initialPreferences = mountedPreferences.getSnapshot();
	if (!initialPreferences || !setReplyBubble) return;
	interactions = createDesktopPetInteractions({
		initialPreferences,
		host: petInteractionHost,
		present: createDesktopPetLineSurface(setReplyBubble),
	});
	const updateVisibility = () => {
		if (document.hidden) interruptMeeting();
		interactions?.setVisible(hostVisible && !document.hidden);
	};
	// WKWebView can still report the initial, hidden backing window for a
	// frame after show(). Only a subsequent hide is a dismissal.
	interactions.setVisible(hostVisible && !document.hidden);
	document.addEventListener("visibilitychange", updateVisibility);
	const stopPreferences = mountedPreferences.subscribe(snapshot => {
		if (!isFirstMeetingPet(snapshot)) interruptMeeting();
		interactions?.update(snapshot);
	});
	let turnActive = false;
	let replyVisible = false;
	let inputVisible = false;
	const syncOccupancy = () => {
		if (turnActive || replyVisible) interruptMeeting();
		interactions?.setOccupied(turnActive || replyVisible || inputVisible);
	};
	const stopInterrupts = trackPetInteractionOccupancy(visible => {
		inputVisible = visible;
		syncOccupancy();
	}, (chat, quick) => meeting?.inputsChecked(chat, quick));

	// One host subscription drives the pet's pose, activity and settled replies.
	const detachReplyBubble = attachDesktopReplyBubbleSurface({
		preferencesService: mountedPreferences,
		listenHosted: hostedChat ? (onSettled, onActivity) => attachHostedChatPetProjection({
			client: hostedChat,
			preferencesService: mountedPreferences,
			runtime: chatActionRuntime,
			onSettled,
			onActivity,
			onActiveChange(active) {
				turnActive = active;
				syncOccupancy();
			},
		}) : undefined,
		quickReplyExpressionLifecycle,
		onPetVisibilityChanged(listener) {
			petVisibilityListeners.add(listener);
			return () => { petVisibilityListeners.delete(listener); };
		},
		onBubbleVisibilityChange(element, speech) {
			replyVisible = !!element;
			syncOccupancy();
			setReplyBubble?.(element, speech);
		},
		onInteractiveOverlayChange(element) {
			// A quick reply owns the slot while its first expression is still settling.
			if (element && !element.hidden) {
				replyVisible = true;
				syncOccupancy();
			}
			if (activeReplyBubbleOverlay) interactiveOverlays.delete(activeReplyBubbleOverlay);
			activeReplyBubbleOverlay = element;
			if (element) interactiveOverlays.add(element);
		},
		openChat: (target) => {
			void openPetChatWindow({ focusTarget: target });
		},
	});
	const results = listenFirstMeetingInput(result => meeting?.received(result)).catch(() => undefined);
	const replay = listenFirstMeetingReplay(() => { void beginMeeting(false); }).catch(() => undefined);
	async function beginMeeting(first: boolean) {
		const attempt = ++opening;
		try {
			// The marker is consumed even when another launch intent owns this start.
			if (first && (!await consumeFirstMeeting(mountedPreferences) || !window.__zpetOrdinaryLaunch || startupInterrupted)) return;
			if (!meetingStage || !meeting || attempt !== opening || !await results) return;
			if (first && document.hidden) {
				await new Promise<void>(resolve => {
					const visible = () => {
						document.removeEventListener("visibilitychange", visible);
						clearTimeout(timeout);
						resolve();
					};
					const timeout = setTimeout(visible, 2_000);
					document.addEventListener("visibilitychange", visible);
				});
			}
			const [ready, free, presence] = await Promise.all([
				meetingStage.prepare(), stopInterrupts.refresh(),
				isTauriRuntime() ? tauriPetVisibilityReasonController.readPresenceSnapshot() : undefined,
			]);
			if (!ready || !free || attempt !== opening || document.hidden || !hostVisible || inputVisible || turnActive || replyVisible) return;
			if (presence && (!presence.mainWindowVisible || presence.chatWindowOpen || presence.visibilityReason !== "visible")) return;
			const current = mountedPreferences.getSnapshot();
			if (!current || !isFirstMeetingPet(current)) return;
			interactions?.interrupt();
			meeting.start(current.suiteLibrary.activeSuiteId, earlyTouches);
		} catch {
			// Missing geometry, image or host state must never promote a fallback to a first run.
			if (attempt === opening) meeting?.onDismiss();
		} finally {
			if (attempt === opening) earlyTouches = undefined;
		}
	}
	window.addEventListener("beforeunload", () => {
		interruptMeeting();
		void replay.then(stop => stop?.());
		void results.then(stop => stop?.());
		document.removeEventListener("visibilitychange", updateVisibility);
		stopInterrupts();
		stopPreferences();
		interactions?.dispose();
		detachReplyBubble();
	}, { once: true });
	await beginMeeting(true);
}
