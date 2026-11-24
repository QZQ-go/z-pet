import type { PetStageVisualSnapshot } from "../asset-store/pet-appearance";
import type { PetAssetGeometryStatus } from "../asset-store/pet-asset-geometry";
import type { PetVisualGeometry } from "../asset-store/pet-geometry";
import type { PetVisualCalibration } from "../asset-store/pet-visual-scaling";
import type {
	ResizeEditorLogicalSize,
	ResizeEditorOverlayMetrics,
	ResizeEditorPhysicalSize,
} from "../shell/pet-resize-editor-window";
import type { PhysicalPoint } from "../shell/pet-window";
import { emitAuthenticatedChatEvent, listenAuthenticatedChatEvent } from "../shell/pet-chat-event-relay";
import { createWindowHandoffId } from "../shell/window-handoff-id";

export const PET_RESIZE_EDITOR_READY_EVENT = "pet-resize-editor:ready";
export const PET_RESIZE_EDITOR_INIT_EVENT = "pet-resize-editor:init";
export const PET_RESIZE_EDITOR_APPLY_EVENT = "pet-resize-editor:apply";
export const PET_RESIZE_EDITOR_CANCEL_EVENT = "pet-resize-editor:cancel";
export const PET_RESIZE_EDITOR_CLOSED_EVENT = "pet-resize-editor:closed";

export function emitPetResizeEditorEvent(eventName: string, payload: unknown): Promise<void> {
  const isInit = eventName === PET_RESIZE_EDITOR_INIT_EVENT;
  return emitAuthenticatedChatEvent(eventName, {
    ...(payload as Record<string, unknown>),
    sourceWindow: isInit ? "main" : "pet-resize-editor",
    targetWindow: isInit ? "pet-resize-editor" : "main",
    transportId: createWindowHandoffId(),
  });
}

export function listenPetResizeEditorEvent<T>(eventName: string, handler: (event: { payload: T }) => void): Promise<() => void> {
  return listenAuthenticatedChatEvent(eventName, (event) => handler({ payload: event.payload as T }));
}

export interface PetResizeEditorMainWindowPayload {
	outerPositionPhysicalPx: PhysicalPoint;
	outerSizePhysicalPx: ResizeEditorPhysicalSize;
	outerSizeLogicalPx: ResizeEditorLogicalSize;
	scaleFactor: number;
}

export type PetResizeEditorVisualGeometryPayload =
	| { status: "ready"; geometry: PetVisualGeometry }
	| { status: "fallback"; geometry?: PetVisualGeometry }
	| { status: Exclude<PetAssetGeometryStatus, "ready" | "fallback"> };

export interface PetResizeEditorInitPayload {
	handoffId: string;
	petScale: number;
	visualScale?: number;
	visualCalibration?: PetVisualCalibration;
	maxPetScale: number;
	visualSnapshot: PetStageVisualSnapshot;
	suiteName?: string;
	mainWindow: PetResizeEditorMainWindowPayload;
	overlay: ResizeEditorOverlayMetrics;
	visualGeometry: PetResizeEditorVisualGeometryPayload;
}

export interface PetResizeEditorReadyPayload {
	handoffId?: string;
	phase: "boot" | "preview";
}

export interface PetResizeEditorApplyPayload {
	handoffId: string;
	petScale: number;
	previewBottomCenterPhysicalPx?: PhysicalPoint;
}

export interface PetResizeEditorCancelPayload {
	handoffId?: string;
}
