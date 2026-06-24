import {
  MAX_RESIZE_CONFIGURABLE_PET_SCALE,
} from "../pet-app/layout";
import { MIN_PET_SCALE, clampPetScale } from "../state/pet-preferences";

export type LogicalPoint = { x: number; y: number };
export type LogicalSize = { width: number; height: number };

export function resolveResizeEditableMaxScale(maxScale: number): number {
  return Math.min(
    MAX_RESIZE_CONFIGURABLE_PET_SCALE,
    Math.max(MIN_PET_SCALE, maxScale),
  );
}

export function formatScaleLabel(scale: number, maxScale: number): string {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedScale = clampPetScale(scale, { max: effectiveMaxScale });

  return `${Math.round(clampedScale * 100)}%`;
}

export function parseScaleLabel(text: string): number | null {
  const normalized = text.replace("%", "").trim();

  if (!/^\d{1,3}$/.test(normalized)) {
    return null;
  }

  const percentage = Number(normalized);
  return Number.isFinite(percentage) ? percentage : null;
}

export function resolveScaleFromPercentage(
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

export function resolvePercentageFromScale(
  scale: number,
  maxScale: number,
): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedScale = clampPetScale(scale, { max: effectiveMaxScale });

  return Math.round(clampedScale * 100);
}
