import {
	createAppDataAssetGeometryResolver,
} from "../asset-store/pet-app-data-asset-geometry";
import { getHostedChatClient } from "../chat/hosted-chat";
import { mountPetApp } from "../pet-app";
import type { PetChatActionRuntimeBridge } from "../pet-app/chat-action-bridge";
import { attachDesktopReplyBubbleSurface } from "../pet-app/desktop-reply-bubble-surface";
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

	let setReplyBubble: ((bubble: HTMLElement | null) => void) | undefined;
	let preferencesService: PetPreferencesRepositoryService | undefined;
	let chatActionRuntime: PetChatActionRuntimeBridge | undefined;
	let activeReplyBubbleOverlay: HTMLElement | null = null;
	const petVisibilityListeners = new Set<(visible: boolean) => void>();
	const quickReplyExpressionLifecycle = createPetQuickReplyExpressionLifecycle();
	await mountPetApp(root, {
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
			for (const listener of petVisibilityListeners) listener(visible);
		},
		assetGeometryResolver: createAppDataAssetGeometryResolver(context.appDataAssetStoreDriver),
	});
	if (!preferencesService) return;
	const mountedPreferences = preferencesService;

	// ZP-2026-0076 Wave 3: desktop reply bubble consumes settled quick turns
	// and opens the full chat window at the persisted message. ZP-2026-0194:
	// settled full chat turns share it while the chat window stays collapsed.
	const detachReplyBubble = attachDesktopReplyBubbleSurface({
		preferencesService: mountedPreferences,
		listenHosted: hostedChat ? (onSettled) => attachHostedChatPetProjection({
			client: hostedChat,
			preferencesService: mountedPreferences,
			runtime: chatActionRuntime,
			onSettled,
		}) : undefined,
		quickReplyExpressionLifecycle,
		onPetVisibilityChanged(listener) {
			petVisibilityListeners.add(listener);
			return () => { petVisibilityListeners.delete(listener); };
		},
		onBubbleVisibilityChange: setReplyBubble,
		onInteractiveOverlayChange(element) {
			if (activeReplyBubbleOverlay) interactiveOverlays.delete(activeReplyBubbleOverlay);
			activeReplyBubbleOverlay = element;
			if (element) interactiveOverlays.add(element);
		},
		openChat: (target) => {
			void openPetChatWindow({ focusTarget: target });
		},
	});
	window.addEventListener("beforeunload", detachReplyBubble, { once: true });
}
