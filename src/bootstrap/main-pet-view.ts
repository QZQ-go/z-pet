import {
	createAppDataAssetGeometryResolver,
} from "../asset-store/pet-app-data-asset-geometry";
import { mountPetApp } from "../pet-app";
import { attachDesktopReplyBubbleSurface } from "../pet-app/desktop-reply-bubble-surface";
import { openPetChatWindow } from "../shell/pet-chat-window";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { readPerformancePowerModeOverride } from "./performance-power-mode-override";
import { DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS } from "../state/pet-preferences-types";

export async function mountMainPetView(root: HTMLElement): Promise<void> {
	const interactiveOverlays = new Set<HTMLElement>();
	const [context, performancePowerModeOverride] = await Promise.all([
		createDefaultPetBootstrapContext(),
		readPerformancePowerModeOverride(),
	]);

	let setReplyBubble: ((bubble: HTMLElement | null) => void) | undefined;
	let getReplyBubbleTtlMs = () => DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS * 1_000;
	await mountPetApp(root, {
		onReplyBubblePlacementReady(set) { setReplyBubble = set; },
		onPreferencesReady(service) {
			getReplyBubbleTtlMs = () =>
				(service.getSnapshot()?.replyBubbleDurationSeconds ?? DEFAULT_PET_REPLY_BUBBLE_DURATION_SECONDS) * 1_000;
		},
		appearance: context.appearance,
		installedAssetRegistry: context.installedAssetRegistry,
		performancePowerModeOverride,
		interactiveOverlays,
		assetGeometryResolver: createAppDataAssetGeometryResolver(context.appDataAssetStoreDriver),
	});

	// ZP-2026-0076 Wave 3: desktop reply bubble consumes settled quick turns
	// and opens the full chat window at the persisted message.
	attachDesktopReplyBubbleSurface({
		getTtlMs: () => getReplyBubbleTtlMs(),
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
}
