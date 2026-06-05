import type { PetStageVisualSnapshot } from "../asset-store/pet-appearance";
import type {
	ResizeEditorLogicalSize,
	ResizeEditorOverlayMetrics,
	ResizeEditorPhysicalSize,
} from "../shell/pet-resize-editor-window";
import type { PhysicalPoint } from "../shell/pet-window";

export const PET_RESIZE_EDITOR_READY_EVENT = "pet-resize-editor:ready";
export const PET_RESIZE_EDITOR_INIT_EVENT = "pet-resize-editor:init";
export const PET_RESIZE_EDITOR_APPLY_EVENT = "pet-resize-editor:apply";
export const PET_RESIZE_EDITOR_CANCEL_EVENT = "pet-resize-editor:cancel";
export const PET_RESIZE_EDITOR_CLOSED_EVENT = "pet-resize-editor:closed";

export interface PetResizeEditorMainWindowPayload {
	outerPositionPhysicalPx: PhysicalPoint;
	outerSizePhysicalPx: ResizeEditorPhysicalSize;
	outerSizeLogicalPx: ResizeEditorLogicalSize;
	scaleFactor: number;
}

export interface PetResizeEditorVisualGeometryPayload {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export interface PetResizeEditorInitPayload {
	handoffId: string;
	petScale: number;
	maxPetScale: number;
	visualSnapshot: PetStageVisualSnapshot;
	suiteName?: string;
	mainWindow: PetResizeEditorMainWindowPayload;
	overlay: ResizeEditorOverlayMetrics;
	visualGeometryLogicalPx?: PetResizeEditorVisualGeometryPayload;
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
