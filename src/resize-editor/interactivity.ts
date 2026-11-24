import type { PetImageSize } from "../asset-store/pet-geometry";
import {
	resolvePetLegacyVisualRect,
	resolvePetVisualRect,
} from "../asset-store/pet-visual-scaling";
import type { PetResizeEditorVisualGeometryPayload } from "./events";
import type { ResizeEditorInteractionMode } from "./modes";
import type { LogicalPoint } from "./scale";

export const RESIZE_EDITOR_INTERACTIVE_REGION_GRACE_PX = 10;
export const RESIZE_EDITOR_CONTROL_COLUMN_HORIZONTAL_GRACE_PX = 18;
export const RESIZE_EDITOR_CONTROL_COLUMN_VERTICAL_GRACE_PX = 44;

export type ResizeEditorLogicalRect = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

export function resolvePreviewVisualRect(
  snapshot: PetResizeEditorVisualGeometryPayload,
  subjectFrameSize: PetImageSize,
  visualScale = 1,
): ResizeEditorLogicalRect {
  const geometry = snapshot.status === "ready" || snapshot.status === "fallback"
    ? snapshot.geometry
    : undefined;
  if (!geometry) {
    return {
      left: 0,
      top: 0,
      right: subjectFrameSize.width,
      bottom: subjectFrameSize.height,
    };
  }

  const visualRect = snapshot.status === "ready"
    ? resolvePetVisualRect(geometry, subjectFrameSize, visualScale)
    : resolvePetLegacyVisualRect(geometry, subjectFrameSize);
  return {
    left: visualRect.left,
    top: visualRect.top,
    right: visualRect.right,
    bottom: visualRect.bottom,
  };
}

export function isPointInsideDomRect(
  point: LogicalPoint,
  rect: Pick<DOMRect, "left" | "top" | "right" | "bottom">,
  paddingX = 0,
  paddingY = paddingX,
): boolean {
  return (
    point.x >= rect.left - paddingX &&
    point.x <= rect.right + paddingX &&
    point.y >= rect.top - paddingY &&
    point.y <= rect.bottom + paddingY
  );
}

function isVisibleElement(
  element: HTMLElement | undefined | null,
): element is HTMLElement {
  return Boolean(element && !element.hidden);
}

function getVisibleElementRect(
  element: HTMLElement | undefined | null,
): DOMRect | null {
  return isVisibleElement(element) ? element.getBoundingClientRect() : null;
}

function mergeRects(
  rects: Array<Pick<DOMRect, "left" | "top" | "right" | "bottom"> | null>,
): Pick<DOMRect, "left" | "top" | "right" | "bottom"> | null {
  const visibleRects = rects.filter(
    (
      rect,
    ): rect is Pick<DOMRect, "left" | "top" | "right" | "bottom"> =>
      Boolean(rect && rect.right > rect.left && rect.bottom > rect.top),
  );

  if (visibleRects.length === 0) {
    return null;
  }

  return {
    left: Math.min(...visibleRects.map((rect) => rect.left)),
    top: Math.min(...visibleRects.map((rect) => rect.top)),
    right: Math.max(...visibleRects.map((rect) => rect.right)),
    bottom: Math.max(...visibleRects.map((rect) => rect.bottom)),
  };
}

function isPointInsideElement(
  element: HTMLElement | undefined | null,
  point: LogicalPoint,
  padding = RESIZE_EDITOR_INTERACTIVE_REGION_GRACE_PX,
): boolean {
  return (
    isVisibleElement(element) &&
    isPointInsideDomRect(point, element.getBoundingClientRect(), padding)
  );
}

function getEditorControlColumnRect(
  root: HTMLElement,
): Pick<DOMRect, "left" | "top" | "right" | "bottom"> | null {
  const controls = root.querySelector<HTMLElement>(
    "[data-resize-editor-controls]",
  );
  const slider = root.querySelector<HTMLElement>(
    "[data-resize-editor-slider]",
  );
  const toolbar = root.querySelector<HTMLElement>(
    "[data-resize-editor-toolbar]",
  );
  const scaleLabel = root.querySelector<HTMLElement>(
    "[data-resize-scale-label]",
  );
  const applyAction = root.querySelector<HTMLElement>(
    "[data-resize-editor-action='apply']",
  );
  const cancelAction = root.querySelector<HTMLElement>(
    "[data-resize-editor-action='cancel']",
  );

  return mergeRects([
    getVisibleElementRect(controls),
    getVisibleElementRect(slider),
    getVisibleElementRect(toolbar),
    getVisibleElementRect(scaleLabel),
    getVisibleElementRect(applyAction),
    getVisibleElementRect(cancelAction),
  ]);
}

function isPointInsideEditorControls({
  root,
  interactionMode,
  point,
}: {
  root: HTMLElement;
  interactionMode: ResizeEditorInteractionMode;
  point: LogicalPoint;
}): boolean {
  const controls = root.querySelector<HTMLElement>(
    "[data-resize-editor-controls]",
  );
  const controlColumn = getEditorControlColumnRect(root);

  if (
    controlColumn &&
    isPointInsideDomRect(
      point,
      controlColumn,
      RESIZE_EDITOR_CONTROL_COLUMN_HORIZONTAL_GRACE_PX,
      RESIZE_EDITOR_CONTROL_COLUMN_VERTICAL_GRACE_PX,
    )
  ) {
    return true;
  }

  if (
    controls &&
    !controls.hidden &&
    isPointInsideDomRect(
      point,
      controls.getBoundingClientRect(),
      RESIZE_EDITOR_INTERACTIVE_REGION_GRACE_PX,
    )
  ) {
    return true;
  }

  if (interactionMode === "slider") {
    return [
      root.querySelector<HTMLElement>("[data-resize-editor-slider]"),
      root.querySelector<HTMLElement>("[data-resize-editor-toolbar]"),
      root.querySelector<HTMLElement>("[data-resize-scale-label]"),
      root.querySelector<HTMLElement>("[data-resize-editor-action='apply']"),
      root.querySelector<HTMLElement>("[data-resize-editor-action='cancel']"),
    ].some((element) => isPointInsideElement(element, point));
  }

  if (interactionMode !== "corner-handles") {
    return false;
  }

  return Array.from(
    root.querySelectorAll<HTMLElement>(
      "[data-resize-corner], [data-resize-editor-action], [data-resize-scale-label]",
    ),
  ).some((element) => {
    if (element.hidden) {
      return false;
    }

    return isPointInsideDomRect(
      point,
      element.getBoundingClientRect(),
      RESIZE_EDITOR_INTERACTIVE_REGION_GRACE_PX,
    );
  });
}

export function isPointInsideEditorInteractiveRegion({
  root,
  interactionMode,
  point,
  visualRect,
}: {
  root: HTMLElement;
  interactionMode: ResizeEditorInteractionMode;
  point: LogicalPoint;
  visualRect: ResizeEditorLogicalRect;
}): boolean {
  return (
    isPointInsideEditorControls({ root, interactionMode, point }) ||
    isPointInsideDomRect(point, visualRect, 4)
  );
}
