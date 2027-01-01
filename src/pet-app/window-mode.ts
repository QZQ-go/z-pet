export type PetWindowMode = "small-window" | "single-display-overlay";

declare global {
	interface Window {
		__zpetPetWindowMode?: PetWindowMode;
		__zpetOrdinaryLaunch?: boolean;
		__zpetPetOverlayDevFixtures?: boolean;
		__zpetPetOverlaySessionId?: number;
	}
}

/** Only the native main window receives a mode. Browser previews stay local. */
export function isSingleDisplayPetOverlayMode(): boolean {
	return window.__zpetPetWindowMode === "single-display-overlay";
}

export function canUsePetOverlayDevFixtures(): boolean {
	return import.meta.env.DEV && isSingleDisplayPetOverlayMode()
		&& window.__zpetPetOverlayDevFixtures === true;
}

export function resolvePetOverlayViewportPoint(
	cursor: { x: number; y: number; space?: "logical" } | null,
	workArea: { origin: { x: number; y: number }; scaleFactor: number },
): { x: number; y: number } | null {
	if (!cursor || !Number.isFinite(workArea.scaleFactor) || workArea.scaleFactor <= 0) {
		return null;
	}
	const cursorScale = cursor.space === "logical" ? 1 : workArea.scaleFactor;
	return {
		x: cursor.x / cursorScale - workArea.origin.x,
		y: cursor.y / cursorScale - workArea.origin.y,
	};
}
