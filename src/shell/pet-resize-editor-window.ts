import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { currentMonitor, monitorFromPoint, type Monitor } from "@tauri-apps/api/window";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import { emitPetResizeEditorEvent, PET_RESIZE_EDITOR_INIT_EVENT } from "../resize-editor/events";
import type { PhysicalPoint } from "./pet-window";
import { HTML5_DRAG_DROP_WEBVIEW_OPTIONS } from "./window-chrome-policy";

export const PET_RESIZE_EDITOR_WINDOW_LABEL = "pet-resize-editor";
export { PET_RESIZE_EDITOR_INIT_EVENT } from "../resize-editor/events";

export type ResizeEditorOverlayBoundsKind = "work-area" | "monitor-bounds";

export interface ResizeEditorPhysicalSize {
	width: number;
	height: number;
}

export interface ResizeEditorLogicalSize {
	width: number;
	height: number;
}

export interface ResizeEditorOverlayMetrics {
	originPhysicalPx: PhysicalPoint;
	sizePhysicalPx: ResizeEditorPhysicalSize;
	sizeLogicalPx: ResizeEditorLogicalSize;
	scaleFactor: number;
	boundsKind: ResizeEditorOverlayBoundsKind;
}

export interface ResizeEditorMainWindowMetrics {
	outerPositionPhysicalPx: PhysicalPoint;
	outerSizePhysicalPx: ResizeEditorPhysicalSize;
	outerSizeLogicalPx?: ResizeEditorLogicalSize;
	scaleFactor?: number;
}

export interface OpenPetResizeEditorWindowOptions {
	mainWindow: ResizeEditorMainWindowMetrics;
	initPayload?: unknown;
	boundsKind?: ResizeEditorOverlayBoundsKind;
	editorSizeLogicalPx?: ResizeEditorLogicalSize;
}

function buildPetResizeEditorUrl(): string {
	const editorUrl = new URL(window.location.href);
	editorUrl.searchParams.set("view", "pet-resize-editor");
	return editorUrl.toString();
}

function roundSize(value: number): number {
	return Math.max(1, Math.round(value));
}

function clamp(value: number, min: number, max: number): number {
	if (max < min) {
		return min;
	}

	return Math.min(max, Math.max(min, value));
}

function resolveMonitorPoint(mainWindow: ResizeEditorMainWindowMetrics): PhysicalPoint {
	return {
		x: Math.round(
			mainWindow.outerPositionPhysicalPx.x + mainWindow.outerSizePhysicalPx.width / 2,
		),
		y: Math.round(
			mainWindow.outerPositionPhysicalPx.y + mainWindow.outerSizePhysicalPx.height / 2,
		),
	};
}

function resolveOverlayMetricsFromMonitor(
	monitor: Monitor,
	boundsKind: ResizeEditorOverlayBoundsKind,
	mainWindow: ResizeEditorMainWindowMetrics,
	editorSizeLogicalPx?: ResizeEditorLogicalSize,
): ResizeEditorOverlayMetrics {
	const bounds = boundsKind === "work-area" ? monitor.workArea : monitor;
	const scaleFactor = Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0
		? monitor.scaleFactor
		: 1;
	const boundsOriginPhysical = {
		x: Math.round(bounds.position.x),
		y: Math.round(bounds.position.y),
	};
	const boundsSizePhysical = {
		width: roundSize(bounds.size.width),
		height: roundSize(bounds.size.height),
	};
	const boundsSizeLogical = {
		width: roundSize(bounds.size.width / scaleFactor),
		height: roundSize(bounds.size.height / scaleFactor),
	};

	if (!editorSizeLogicalPx) {
		return {
			originPhysicalPx: boundsOriginPhysical,
			sizePhysicalPx: boundsSizePhysical,
			sizeLogicalPx: boundsSizeLogical,
			scaleFactor,
			boundsKind,
		};
	}

	const mainScaleFactor =
		Number.isFinite(mainWindow.scaleFactor) && (mainWindow.scaleFactor ?? 0) > 0
			? mainWindow.scaleFactor ?? scaleFactor
			: scaleFactor;
	const mainSizeLogical = mainWindow.outerSizeLogicalPx ?? {
		width: mainWindow.outerSizePhysicalPx.width / mainScaleFactor,
		height: mainWindow.outerSizePhysicalPx.height / mainScaleFactor,
	};
	const mainCenterPhysical = {
		x:
			mainWindow.outerPositionPhysicalPx.x +
			(mainSizeLogical.width * mainScaleFactor) / 2,
		y:
			mainWindow.outerPositionPhysicalPx.y +
			(mainSizeLogical.height * mainScaleFactor) / 2,
	};
	const requestedSizeLogical = {
		width: roundSize(Math.max(mainSizeLogical.width, editorSizeLogicalPx.width)),
		height: roundSize(Math.max(mainSizeLogical.height, editorSizeLogicalPx.height)),
	};
	const overlaySizeLogical = {
		width: Math.min(requestedSizeLogical.width, boundsSizeLogical.width),
		height: Math.min(requestedSizeLogical.height, boundsSizeLogical.height),
	};
	const overlaySizePhysical = {
		width: roundSize(overlaySizeLogical.width * scaleFactor),
		height: roundSize(overlaySizeLogical.height * scaleFactor),
	};
	const centeredOriginPhysical = {
		x: Math.round(mainCenterPhysical.x - overlaySizePhysical.width / 2),
		y: Math.round(mainCenterPhysical.y - overlaySizePhysical.height / 2),
	};
	const originPhysicalPx = {
		x: clamp(
			centeredOriginPhysical.x,
			boundsOriginPhysical.x,
			boundsOriginPhysical.x + boundsSizePhysical.width - overlaySizePhysical.width,
		),
		y: clamp(
			centeredOriginPhysical.y,
			boundsOriginPhysical.y,
			boundsOriginPhysical.y + boundsSizePhysical.height - overlaySizePhysical.height,
		),
	};

	return {
		originPhysicalPx,
		sizePhysicalPx: overlaySizePhysical,
		sizeLogicalPx: overlaySizeLogical,
		scaleFactor,
		boundsKind,
	};
}

export async function resolveResizeEditorOverlayMetrics(
	mainWindow: ResizeEditorMainWindowMetrics,
	boundsKind: ResizeEditorOverlayBoundsKind = "work-area",
	editorSizeLogicalPx?: ResizeEditorLogicalSize,
): Promise<ResizeEditorOverlayMetrics | null> {
	const monitorPoint = resolveMonitorPoint(mainWindow);
	const monitor = await monitorFromPoint(monitorPoint.x, monitorPoint.y)
		?? await currentMonitor();

	if (!monitor) {
		return null;
	}

	return resolveOverlayMetricsFromMonitor(
		monitor,
		boundsKind,
		mainWindow,
		editorSizeLogicalPx,
	);
}

export async function isPetResizeEditorWindowOpen(): Promise<boolean> {
	try {
		return Boolean(await WebviewWindow.getByLabel(PET_RESIZE_EDITOR_WINDOW_LABEL));
	} catch {
		return false;
	}
}

export async function openPetResizeEditorWindow({
	mainWindow,
	initPayload,
	boundsKind = "work-area",
	editorSizeLogicalPx,
}: OpenPetResizeEditorWindowOptions): Promise<ResizeEditorOverlayMetrics | null> {
	const overlay = await resolveResizeEditorOverlayMetrics(
		mainWindow,
		boundsKind,
		editorSizeLogicalPx,
	);

	if (!overlay) {
		recordRendererDiagnostic({
			surface: "main",
			category: "resize-editor-monitor-unavailable",
			severity: "warn",
			message: "failed to resolve resize editor monitor",
			payload: {
				label: PET_RESIZE_EDITOR_WINDOW_LABEL,
				view: "pet-resize-editor",
			},
		});
		return null;
	}

	try {
		const existingWindow = await WebviewWindow.getByLabel(
			PET_RESIZE_EDITOR_WINDOW_LABEL,
		);

		if (existingWindow) {
			await existingWindow.show();
			await existingWindow.setFocus();
			if (initPayload !== undefined) {
				await emitPetResizeEditorEvent(PET_RESIZE_EDITOR_INIT_EVENT, initPayload);
			}
			return overlay;
		}

		const editorWindow = new WebviewWindow(PET_RESIZE_EDITOR_WINDOW_LABEL, {
			url: buildPetResizeEditorUrl(),
			title: "z-pet Resize Editor",
			x: Math.round(overlay.originPhysicalPx.x / overlay.scaleFactor),
			y: Math.round(overlay.originPhysicalPx.y / overlay.scaleFactor),
			width: overlay.sizeLogicalPx.width,
			height: overlay.sizeLogicalPx.height,
			...HTML5_DRAG_DROP_WEBVIEW_OPTIONS,
			resizable: false,
			decorations: false,
			transparent: true,
			alwaysOnTop: true,
			skipTaskbar: true,
			shadow: false,
			focus: true,
		});

		editorWindow.once("tauri://error", (error) => {
			recordRendererDiagnostic({
				surface: "main",
				category: "window-create-error",
				severity: "warn",
				message: "resize editor window creation failed",
				error,
				payload: {
					label: PET_RESIZE_EDITOR_WINDOW_LABEL,
					view: "pet-resize-editor",
				},
			});
		});
		return overlay;
	} catch (error) {
		recordRendererDiagnostic({
			surface: "main",
			category: "window-open-fallback",
			severity: "warn",
			message: "failed to open resize editor window",
			error,
			payload: {
				label: PET_RESIZE_EDITOR_WINDOW_LABEL,
				view: "pet-resize-editor",
			},
		});
		return null;
	}
}

export async function emitPetResizeEditorInitPayload(
	initPayload: unknown,
): Promise<boolean> {
	try {
		const existingWindow = await WebviewWindow.getByLabel(
			PET_RESIZE_EDITOR_WINDOW_LABEL,
		);

		if (!existingWindow) {
			return false;
		}

		await emitPetResizeEditorEvent(PET_RESIZE_EDITOR_INIT_EVENT, initPayload);
		return true;
	} catch (error) {
		recordRendererDiagnostic({
			surface: "main",
			category: "resize-editor-init-emit-failed",
			severity: "warn",
			message: "failed to emit resize editor init payload",
			error,
			payload: {
				label: PET_RESIZE_EDITOR_WINDOW_LABEL,
				view: "pet-resize-editor",
			},
		});
		return false;
	}
}

export async function closePetResizeEditorWindow(): Promise<void> {
	try {
		const existingWindow = await WebviewWindow.getByLabel(
			PET_RESIZE_EDITOR_WINDOW_LABEL,
		);

		await existingWindow?.close();
	} catch (error) {
		recordRendererDiagnostic({
			surface: "main",
			category: "window-close-fallback",
			severity: "warn",
			message: "resize editor window close failed",
			error,
			payload: {
				label: PET_RESIZE_EDITOR_WINDOW_LABEL,
				view: "pet-resize-editor",
			},
		});
	}
}
