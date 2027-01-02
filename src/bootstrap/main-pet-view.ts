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
import { collectMountedPetAppElements } from "../pet-app/mounted-elements";
import { attachPetUpdateNotice } from "../pet-app/update-notice";
import type { PetRuntimePlaybackEvent } from "../runtime/pet-runtime-contract";
import { consumeFirstMeeting, isFirstMeetingPet, listenFirstMeetingReplay, waitForFirstMeetingVisibility } from "../shell/pet-first-meeting";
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
	let updateNotice: ReturnType<typeof attachPetUpdateNotice> | undefined;
	let bubbleOccupied = false;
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
		onReplyBubblePlacementReady(set) {
			setReplyBubble = (element, speech) => {
				// Includes action lines and first-meeting speech as well as hosted replies.
				bubbleOccupied = !!element;
				updateNotice?.refresh();
				set(element, speech);
			};
		},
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
			updateNotice?.refresh();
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
		updateNotice?.refresh();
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
	// Wait for the initial native input probe before presenting a restored candidate.
	let inputVisible = isTauriRuntime();
	const syncOccupancy = () => {
		updateNotice?.refresh();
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
	const replay = listenFirstMeetingReplay(expiresAt => beginMeeting(false, expiresAt)).catch(() => undefined);
	async function beginMeeting(first: boolean, expiresAt = Infinity): Promise<boolean> {
		const attempt = ++opening;
		const canStart = () => attempt === opening && Date.now() < expiresAt
			&& hostVisible && !inputVisible && !turnActive && !replyVisible;
		try {
			// The marker is consumed even when another launch intent owns this start.
			if (first && (!await consumeFirstMeeting(mountedPreferences) || !window.__zpetOrdinaryLaunch || startupInterrupted)) return false;
			if (!meetingStage || !meeting || attempt !== opening || !await results) return false;
			if (first && document.hidden) await waitForFirstMeetingVisibility("startup");
			const [ready, free, presence] = await Promise.all([
				meetingStage.prepare(), stopInterrupts.refresh(),
				isTauriRuntime() ? tauriPetVisibilityReasonController.readPresenceSnapshot() : undefined,
			]);
			if (!ready || !free || !canStart()) return false;
			if (presence && (!presence.mainWindowVisible || presence.chatWindowOpen || presence.visibilityReason !== "visible")) return false;
			if (!first && document.hidden && presence) {
				await waitForFirstMeetingVisibility("replay");
				if (!canStart()) return false;
			}
			if (document.hidden) return false;
			const current = mountedPreferences.getSnapshot();
			if (!current || !isFirstMeetingPet(current)) return false;
			interactions?.interrupt();
			meeting.start(current.suiteLibrary.activeSuiteId, earlyTouches);
			return meeting.active;
		} catch {
			// Missing geometry, image or host state must never promote a fallback to a first run.
			if (attempt === opening) meeting?.onDismiss();
			return false;
		} finally {
			if (attempt === opening) earlyTouches = undefined;
		}
	}
	let disposed = false;
	window.addEventListener("beforeunload", () => {
		disposed = true;
		updateNotice?.dispose();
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
	if (disposed) return;
	updateNotice = attachPetUpdateNotice(collectMountedPetAppElements(root), interactiveOverlays,
		() => !hostVisible || !!meeting?.active || bubbleOccupied || turnActive || replyVisible || inputVisible);
}
