import {
	persistAppDataAssetTransparentBounds,
} from "../asset-store/pet-app-data-asset-store";
import { mountPetApp } from "../pet-app";
import { attachDesktopReplyBubbleSurface } from "../pet-app/desktop-reply-bubble-surface";
import { openPetChatWindow } from "../shell/pet-chat-window";
import { createDefaultPetBootstrapContext } from "./default-pet-context";
import { readPerformancePowerModeOverride } from "./performance-power-mode-override";

export async function mountMainPetView(root: HTMLElement): Promise<void> {
	const interactiveOverlays = new Set<HTMLElement>();
	const [context, performancePowerModeOverride] = await Promise.all([
		createDefaultPetBootstrapContext(),
		readPerformancePowerModeOverride(),
	]);

	await mountPetApp(root, {
		appearance: context.appearance,
		installedAssetRegistry: context.installedAssetRegistry,
		performancePowerModeOverride,
		interactiveOverlays,
		persistComputedAssetGeometry(event) {
			return persistAppDataAssetTransparentBounds(context.appDataAssetStoreDriver, {
				assetId: event.assetId,
				alphaThreshold: event.alphaThreshold,
				bounds: event.geometry.bounds,
			}).then(() => undefined);
		},
	});

	// ZP-2026-0076 Wave 3: desktop reply bubble consumes settled quick turns
	// and opens the full chat window at the persisted message.
	attachDesktopReplyBubbleSurface({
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
