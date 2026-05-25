import { LogicalPosition } from "@tauri-apps/api/dpi";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";

export const PET_LAB_WINDOW_LABEL = "pet-lab";

const PET_LAB_WINDOW_DEFAULT_WIDTH = 1180;
const PET_LAB_WINDOW_DEFAULT_HEIGHT = 760;
const PET_LAB_WINDOW_MIN_WIDTH = 960;
const PET_LAB_WINDOW_MIN_HEIGHT = 640;
const PET_LAB_WINDOW_MAX_WIDTH = 1480;
const PET_LAB_WINDOW_MAX_HEIGHT = 1040;
const PET_LAB_WINDOW_WIDTH_RATIO = 0.82;
const PET_LAB_WINDOW_HEIGHT_RATIO = 0.86;

function clampWindowDimension(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

function resolveAvailableWindowDimension(
	...values: Array<number | undefined>
): number | null {
	for (const value of values) {
		if (typeof value === "number" && Number.isFinite(value) && value > 0) {
			return value;
		}
	}

	return null;
}

function buildPetLabUrl(): string {
	const labUrl = new URL(window.location.href);
	labUrl.searchParams.set("view", "lab");
	labUrl.searchParams.delete("section");
	return labUrl.toString();
}

function resolvePetLabWindowSize(): { width: number; height: number } {
	const availableWidth = resolveAvailableWindowDimension(
		window.screen?.availWidth,
		window.innerWidth,
	);
	const availableHeight = resolveAvailableWindowDimension(
		window.screen?.availHeight,
		window.innerHeight,
	);

	return {
		width:
			availableWidth === null
				? PET_LAB_WINDOW_DEFAULT_WIDTH
				: clampWindowDimension(
						Math.round(availableWidth * PET_LAB_WINDOW_WIDTH_RATIO),
						PET_LAB_WINDOW_MIN_WIDTH,
						PET_LAB_WINDOW_MAX_WIDTH,
					),
		height:
			availableHeight === null
				? PET_LAB_WINDOW_DEFAULT_HEIGHT
				: clampWindowDimension(
						Math.round(availableHeight * PET_LAB_WINDOW_HEIGHT_RATIO),
						PET_LAB_WINDOW_MIN_HEIGHT,
						PET_LAB_WINDOW_MAX_HEIGHT,
					),
	};
}

export async function openPetLabWindow(): Promise<void> {
	try {
		const existingWindow =
			await WebviewWindow.getByLabel(PET_LAB_WINDOW_LABEL);

		if (existingWindow) {
			await existingWindow.show();
			await existingWindow.setFocus();
			return;
		}

		const initialSize = resolvePetLabWindowSize();
		const labWindow = new WebviewWindow(PET_LAB_WINDOW_LABEL, {
			url: buildPetLabUrl(),
			title: "z-pet 桌宠实验室",
			width: initialSize.width,
			height: initialSize.height,
			minWidth: PET_LAB_WINDOW_MIN_WIDTH,
			minHeight: PET_LAB_WINDOW_MIN_HEIGHT,
			center: true,
			resizable: true,
			decorations: true,
			titleBarStyle: "overlay",
			hiddenTitle: true,
			trafficLightPosition: new LogicalPosition(16, 18),
			transparent: false,
			focus: true,
		});

		labWindow.once("tauri://created", () => {});
		labWindow.once("tauri://error", () => {});
	} catch {
		window.open(buildPetLabUrl(), "_blank", "noopener,noreferrer");
	}
}
