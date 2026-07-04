import {
  clampPetScale,
  MIN_PET_SCALE,
} from "../state/pet-preferences";
import { MAX_RESIZE_CONFIGURABLE_PET_SCALE } from "./layout";

export type ResizeCorner =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export function formatResizeScaleLabel(scale: number, maxScale: number): string {
  return `${resolvePercentageFromResizeScale(scale, maxScale)}%`;
}

export function parseResizeScalePercentage(value: string): number | null {
  const normalizedValue = value.trim().replace(/%$/, "").trim();

  if (!/^\d+(?:\.\d+)?$/.test(normalizedValue)) {
    return null;
  }

  const percentage = Number(normalizedValue);
  return Number.isFinite(percentage) ? percentage : null;
}

export function resolveResizeEditableMaxScale(maxScale?: number): number {
  const requestedMaxScale =
    typeof maxScale === "number"
      ? maxScale
      : MAX_RESIZE_CONFIGURABLE_PET_SCALE;

  return Math.min(
    MAX_RESIZE_CONFIGURABLE_PET_SCALE,
    Math.max(MIN_PET_SCALE, requestedMaxScale),
  );
}

export function resolveScaleFromResizePercentage(
  percentage: number,
  maxScale: number,
): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedPercentage = Math.max(
    MIN_PET_SCALE * 100,
    Math.min(effectiveMaxScale * 100, percentage),
  );

  return clampPetScale(clampedPercentage / 100, { max: effectiveMaxScale });
}

export function resolvePercentageFromResizeScale(
  scale: number,
  maxScale: number,
): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  return Math.round(clampPetScale(scale, { max: effectiveMaxScale }) * 100);
}

export function clampConfiguredScaleForResizeEditing(
  scale: number,
  maxScale?: number,
): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedScale = clampPetScale(scale, { max: effectiveMaxScale });

  return Math.abs(clampedScale - effectiveMaxScale) < 0.0001
    ? effectiveMaxScale
    : clampedScale;
}

export function resolveManualResizeScaleFromScreenDelta({
  corner,
  dragStart,
  pointerPosition,
  maxPetScale,
}: {
  corner: ResizeCorner;
  dragStart: {
    startScreenX: number;
    startScreenY: number;
    startScale: number;
  };
  pointerPosition: { x: number; y: number };
  maxPetScale?: number;
}): number {
  const widthDelta = corner.endsWith("left")
    ? dragStart.startScreenX - pointerPosition.x
    : pointerPosition.x - dragStart.startScreenX;
  const heightDelta = corner.startsWith("top")
    ? dragStart.startScreenY - pointerPosition.y
    : pointerPosition.y - dragStart.startScreenY;
  const scaleDeltaFromWidth = widthDelta / 360;
  const scaleDeltaFromHeight = heightDelta / 480;
  const combinedScaleDelta =
    Math.abs(scaleDeltaFromWidth) >= Math.abs(scaleDeltaFromHeight)
      ? scaleDeltaFromWidth
      : scaleDeltaFromHeight;

  return clampConfiguredScaleForResizeEditing(
    dragStart.startScale + combinedScaleDelta,
    maxPetScale,
  );
}
