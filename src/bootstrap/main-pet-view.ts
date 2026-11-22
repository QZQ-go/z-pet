import {
	createAppDataAssetGeometryResolver,
} from "../asset-store/pet-app-data-asset-geometry";
import { mountPetApp } from "../pet-app";
import { attachDesktopReplyBubbleSurface } from "../pet-app/desktop-reply-bubble-surface";
import { createPetQuickReplyExpressionLifecycle } from "../pet-app/quick-reply-expression-lifecycle";
import { openPetChatWindow } from "../shell/pet-chat-window";
import type { PetPreferencesRepositoryService } from "../state/pet-preferences-repository-service";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { readPerformancePowerModeOverride } from "./performance-power-mode-override";

export async function mountMainPetView(root: HTMLElement): Promise<void> {
	const interactiveOverlays = new Set<HTMLElement>();
	const [context, performancePowerModeOverride] = await Promise.all([
		createDefaultPetBootstrapContext(),
		readPerformancePowerModeOverride(),
	]);

	let setReplyBubble: ((bubble: HTMLElement | null) => void) | undefined;
	let preferencesService: PetPreferencesRepositoryService | undefined;
	const quickReplyExpressionLifecycle = createPetQuickReplyExpressionLifecycle();
	await mountPetApp(root, {
		onReplyBubblePlacementReady(set) { setReplyBubble = set; },
		onPreferencesReady(service) { preferencesService = service; },
		appearance: context.appearance,
		installedAssetRegistry: context.installedAssetRegistry,
		performancePowerModeOverride,
		interactiveOverlays,
		quickReplyExpressionLifecycle,
		assetGeometryResolver: createAppDataAssetGeometryResolver(context.appDataAssetStoreDriver),
	});
	if (!preferencesService) return;

	// ZP-2026-0076 Wave 3: desktop reply bubble consumes settled quick turns
	// and opens the full chat window at the persisted message.
	const detachReplyBubble = attachDesktopReplyBubbleSurface({
		preferencesService,
		quickReplyExpressionLifecycle,
		onBubbleVisibilityChange: setReplyBubble,
		onInteractiveOverlayChange(element) {
			if (element) interactiveOverlays.add(element);
			else {
				interactiveOverlays.clear();
			}
		},
		openChat: (target) => {
			void openPetChatWindow({ focusTarget: target });
		},
	});
	window.addEventListener("beforeunload", detachReplyBubble, { once: true });
}
