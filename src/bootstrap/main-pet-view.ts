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
	let preferencesService: PetPreferencesRepositoryService | undefined;
	let chatActionRuntime: PetChatActionRuntimeBridge | undefined;
	let activeReplyBubbleOverlay: HTMLElement | null = null;
	const petVisibilityListeners = new Set<(visible: boolean) => void>();
	const quickReplyExpressionLifecycle = createPetQuickReplyExpressionLifecycle();
	await mountPetApp(root, {
		onPlaybackEvent: event => interactions?.handle(event),
		onInteractionInterrupt: () => interactions?.interrupt(),
		onReplyBubblePlacementReady(set) { setReplyBubble = set; },
		onPreferencesReady(service) { preferencesService = service; },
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
	const updateVisibility = () => interactions?.setVisible(hostVisible && !document.hidden);
	updateVisibility();
	document.addEventListener("visibilitychange", updateVisibility);
	const stopPreferences = mountedPreferences.subscribe(interactions.update);
	let turnActive = false;
	let replyVisible = false;
	let inputVisible = false;
	const syncOccupancy = () => interactions?.setOccupied(turnActive || replyVisible || inputVisible);
	const stopInterrupts = trackPetInteractionOccupancy(visible => {
		inputVisible = visible;
		syncOccupancy();
	});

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
	window.addEventListener("beforeunload", () => {
		document.removeEventListener("visibilitychange", updateVisibility);
		stopInterrupts();
		stopPreferences();
		interactions?.dispose();
		detachReplyBubble();
	}, { once: true });
}
