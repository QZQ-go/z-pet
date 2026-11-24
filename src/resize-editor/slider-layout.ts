import { resolvePetLayoutContract } from "../pet-app/layout";
import { MIN_PET_SCALE, clampPetScale } from "../state/pet-preferences";
import type { PetResizeEditorInitPayload } from "./events";
import {
  resolveResizeEditableMaxScale,
  type LogicalPoint,
  type LogicalSize,
} from "./scale";

export type SliderControlsSafeAreaLogicalPx = {
  bottomInset: number;
  horizontalInset: number;
  height: number;
  topOffset: number;
};

export const DEFAULT_SLIDER_CONTROLS_SAFE_AREA_LOGICAL_PX: SliderControlsSafeAreaLogicalPx =
  {
    bottomInset: 12,
    horizontalInset: 12,
    height: 68,
    topOffset: 12,
  };

export function resolveVisibleOverlaySizeLogicalPx(
  payload: PetResizeEditorInitPayload,
): LogicalSize {
  const fallback = payload.overlay.sizeLogicalPx;
  const viewportWidth =
    typeof window === "undefined" ? fallback.width : window.innerWidth;
  const viewportHeight =
    typeof window === "undefined" ? fallback.height : window.innerHeight;

  return {
    width:
      Number.isFinite(viewportWidth) && viewportWidth > 0
        ? Math.min(fallback.width, viewportWidth)
        : fallback.width,
    height:
      Number.isFinite(viewportHeight) && viewportHeight > 0
        ? Math.min(fallback.height, viewportHeight)
        : fallback.height,
  };
}

export function resolveBottomCenterSliderLayoutAnchor({
  payload,
  anchor,
  controlsSafeAreaLogicalPx,
}: {
  payload: PetResizeEditorInitPayload;
  anchor: LogicalPoint;
  controlsSafeAreaLogicalPx: SliderControlsSafeAreaLogicalPx;
}): LogicalPoint {
  const visibleOverlaySize = resolveVisibleOverlaySizeLogicalPx(payload);
  const safeControlsTop =
    visibleOverlaySize.height -
    controlsSafeAreaLogicalPx.bottomInset -
    controlsSafeAreaLogicalPx.height -
    controlsSafeAreaLogicalPx.topOffset;

  return {
    x: anchor.x,
    y: Math.min(anchor.y, safeControlsTop),
  };
}

function canFitBottomCenterSliderScale({
  payload,
  anchor,
  scale,
  controlsSafeAreaLogicalPx,
}: {
  payload: PetResizeEditorInitPayload;
  anchor: LogicalPoint;
  scale: number;
  controlsSafeAreaLogicalPx: SliderControlsSafeAreaLogicalPx;
}): boolean {
  const layout = resolvePetLayoutContract(scale, false, undefined, payload.visualCalibration);
  const layoutAnchor = resolveBottomCenterSliderLayoutAnchor({
    payload,
    anchor,
    controlsSafeAreaLogicalPx,
  });
  const visibleWidth = payload.visualCalibration?.visibleWidth
    ? payload.visualCalibration.visibleWidth * scale
    : layout.subjectFrameSize.width;
  const visibleHeight = payload.visualCalibration?.visibleHeight
    ? payload.visualCalibration.visibleHeight * scale
    : layout.subjectFrameSize.height;
  const visibleLeft = layoutAnchor.x - visibleWidth / 2;
  const visibleTop = layoutAnchor.y - visibleHeight;
  const visibleOverlaySize = resolveVisibleOverlaySizeLogicalPx(payload);
  const safeControlsTop =
    visibleOverlaySize.height -
    controlsSafeAreaLogicalPx.bottomInset -
    controlsSafeAreaLogicalPx.height -
    controlsSafeAreaLogicalPx.topOffset;

  return (
    visibleLeft >= controlsSafeAreaLogicalPx.horizontalInset &&
    visibleLeft + visibleWidth <=
      visibleOverlaySize.width - controlsSafeAreaLogicalPx.horizontalInset &&
    visibleTop >= 0 &&
    layoutAnchor.y <= safeControlsTop
  );
}

export function resolveMaxBottomCenterSliderScale({
  payload,
  anchor,
  requestedMaxScale,
  controlsSafeAreaLogicalPx,
}: {
  payload: PetResizeEditorInitPayload;
  anchor: LogicalPoint;
  requestedMaxScale: number;
  controlsSafeAreaLogicalPx: SliderControlsSafeAreaLogicalPx;
}): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(requestedMaxScale);

  if (
    canFitBottomCenterSliderScale({
      payload,
      anchor,
      scale: effectiveMaxScale,
      controlsSafeAreaLogicalPx,
    })
  ) {
    return effectiveMaxScale;
  }

  let low = MIN_PET_SCALE;
  let high = effectiveMaxScale;

  for (let iteration = 0; iteration < 24; iteration += 1) {
    const candidate = (low + high) / 2;

    if (
      canFitBottomCenterSliderScale({
        payload,
        anchor,
        scale: candidate,
        controlsSafeAreaLogicalPx,
      })
    ) {
      low = candidate;
      continue;
    }

    high = candidate;
  }

  return clampPetScale(low, { max: effectiveMaxScale });
}
