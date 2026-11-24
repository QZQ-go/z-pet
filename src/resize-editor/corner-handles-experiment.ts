import { resolvePetLayoutContract } from "../pet-app/layout";
import { MIN_PET_SCALE, clampPetScale } from "../state/pet-preferences";
import type { PetVisualCalibration } from "../asset-store/pet-visual-scaling";
import type { PetResizeEditorInitPayload } from "./events";
import {
  resolveResizeEditableMaxScale,
  type LogicalPoint,
} from "./scale";

export type ResizeCorner =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export interface ResizeCornerDragSession {
  corner: ResizeCorner;
  startScreenX: number;
  startScreenY: number;
  startScale: number;
  startSubjectFrameSize: { width: number; height: number };
  anchor: LogicalPoint;
}

export const resizeCorners: ResizeCorner[] = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];

export function resolveManualResizeScaleFromScreenDelta(
  corner: ResizeCorner,
  dragStart: {
    startScreenX: number;
    startScreenY: number;
    startScale: number;
    startSubjectFrameSize: { width: number; height: number };
  },
  pointerPosition: { x: number; y: number },
  maxScale: number,
): number {
  const horizontalSign = corner.endsWith("left") ? -1 : 1;
  const verticalSign = corner.startsWith("top") ? -1 : 1;
  const pointerDelta = {
    x: (pointerPosition.x - dragStart.startScreenX) * horizontalSign,
    y: (pointerPosition.y - dragStart.startScreenY) * verticalSign,
  };
  const scaleDeltaFromWidth =
    pointerDelta.x / dragStart.startSubjectFrameSize.width;
  const scaleDeltaFromHeight =
    pointerDelta.y / dragStart.startSubjectFrameSize.height;
  const combinedScaleDelta =
    Math.abs(scaleDeltaFromWidth) >= Math.abs(scaleDeltaFromHeight)
      ? scaleDeltaFromWidth
      : scaleDeltaFromHeight;

  return clampPetScale(dragStart.startScale + combinedScaleDelta, {
    max: resolveResizeEditableMaxScale(maxScale),
  });
}

export function resolveSubjectPositionFromAnchor({
  anchor,
  corner,
  scale,
  visualCalibration,
}: {
  anchor: LogicalPoint;
  corner: ResizeCorner;
  scale: number;
  visualCalibration?: PetVisualCalibration;
}): LogicalPoint {
  const layout = resolvePetLayoutContract(scale, false, undefined, visualCalibration);

  return {
    x: anchor.x - (corner.endsWith("left") ? layout.subjectFrameSize.width : 0),
    y:
      anchor.y -
      (corner.startsWith("top") ? layout.subjectFrameSize.height : 0),
  };
}

function canFitAnchoredSubjectScale({
  anchor,
  corner,
  payload,
  scale,
}: {
  anchor: LogicalPoint;
  corner: ResizeCorner;
  payload: PetResizeEditorInitPayload;
  scale: number;
}): boolean {
  const layout = resolvePetLayoutContract(scale, false, undefined, payload.visualCalibration);
  const editingLayout = resolvePetLayoutContract(scale, true, undefined, payload.visualCalibration);
  const position = resolveSubjectPositionFromAnchor({
    anchor,
    corner,
    scale,
    visualCalibration: payload.visualCalibration,
  });
  const subjectRight = position.x + layout.subjectFrameSize.width;
  const subjectBottom = position.y + layout.subjectFrameSize.height;
  const controlBottom = subjectBottom + editingLayout.controlAllowance.height;

  return (
    position.x >= 0 &&
    position.y >= 0 &&
    subjectRight <= payload.overlay.sizeLogicalPx.width &&
    controlBottom <= payload.overlay.sizeLogicalPx.height
  );
}

export function resolveMaxAnchoredSubjectScale({
  anchor,
  corner,
  payload,
  maxScale,
}: {
  anchor: LogicalPoint;
  corner: ResizeCorner;
  payload: PetResizeEditorInitPayload;
  maxScale: number;
}): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);

  if (
    canFitAnchoredSubjectScale({
      anchor,
      corner,
      payload,
      scale: effectiveMaxScale,
    })
  ) {
    return effectiveMaxScale;
  }

  let low = MIN_PET_SCALE;
  let high = effectiveMaxScale;

  for (let iteration = 0; iteration < 24; iteration += 1) {
    const candidate = (low + high) / 2;

    if (
      canFitAnchoredSubjectScale({
        anchor,
        corner,
        payload,
        scale: candidate,
      })
    ) {
      low = candidate;
      continue;
    }

    high = candidate;
  }

  return clampPetScale(low, { max: effectiveMaxScale });
}

export function resolveSubjectAnchorPoint(
  subjectPosition: LogicalPoint,
  scale: number,
  corner: ResizeCorner,
  visualCalibration?: PetVisualCalibration,
): LogicalPoint {
  const layout = resolvePetLayoutContract(scale, false, undefined, visualCalibration);
  const oppositeCorner = {
    "top-left": "bottom-right",
    "top-right": "bottom-left",
    "bottom-left": "top-right",
    "bottom-right": "top-left",
  }[corner] as ResizeCorner;

  return {
    x:
      subjectPosition.x +
      (oppositeCorner.endsWith("left") ? 0 : layout.subjectFrameSize.width),
    y:
      subjectPosition.y +
      (oppositeCorner.startsWith("top") ? 0 : layout.subjectFrameSize.height),
  };
}
