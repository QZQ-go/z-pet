import {
  resolveContainedImageRect,
  type PetImageSize,
  type PetVisualGeometry,
} from "./pet-geometry";

export const PET_TARGET_VISIBLE_HEIGHT_PX = 400;

/** Visible envelope at petScale 1 after the suite's baseline calibration. */
export interface PetVisualCalibration {
  visibleWidth: number;
  visibleHeight: number;
}

export interface PetVisualTransform {
  scale: number;
  translateX: number;
  translateY: number;
}

export interface PetVisualRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function resolvePetVisualScale(
  geometry: PetVisualGeometry,
  subjectBaseSize: PetImageSize,
  targetVisibleHeight = PET_TARGET_VISIBLE_HEIGHT_PX,
): number {
  const image = resolveContainedImageRect(subjectBaseSize, geometry.imageSize);
  const visibleHeight =
    image.height * (geometry.bounds.bottom - geometry.bounds.top);

  if (
    !Number.isFinite(visibleHeight) ||
    visibleHeight <= 0 ||
    !Number.isFinite(targetVisibleHeight) ||
    targetVisibleHeight <= 0
  ) {
    return 1;
  }

  return targetVisibleHeight / visibleHeight;
}

export function resolvePetVisualCalibration(
  geometry: PetVisualGeometry,
  subjectBaseSize: PetImageSize,
  targetVisibleHeight = PET_TARGET_VISIBLE_HEIGHT_PX,
): PetVisualCalibration {
  const image = resolveContainedImageRect(subjectBaseSize, geometry.imageSize);
  const boundsWidth = geometry.bounds.right - geometry.bounds.left;
  const boundsHeight = geometry.bounds.bottom - geometry.bounds.top;
  const visibleHeight = image.height * boundsHeight;
  const scale = resolvePetVisualScale(
    geometry,
    subjectBaseSize,
    targetVisibleHeight,
  );
  if (!Number.isFinite(visibleHeight) || visibleHeight <= 0 || boundsWidth <= 0) {
    return {
      visibleWidth: subjectBaseSize.width,
      visibleHeight: subjectBaseSize.height,
    };
  }
  return {
    visibleWidth: image.width * boundsWidth * scale,
    visibleHeight: visibleHeight * scale,
  };
}

export function resolvePetVisualTransform(
  geometry: PetVisualGeometry,
  subjectSize: PetImageSize,
  requestedScale: number,
): PetVisualTransform {
  const image = resolveContainedImageRect(subjectSize, geometry.imageSize);
  const scale = Number.isFinite(requestedScale) && requestedScale > 0
    ? requestedScale
    : 1;
  const visibleCenterX =
    image.left +
    image.width * (geometry.bounds.left + geometry.bounds.right) / 2;
  const visibleFootY = image.top + image.height * geometry.bounds.bottom;

  return {
    scale,
    translateX: subjectSize.width / 2 - visibleCenterX * scale,
    translateY: subjectSize.height - visibleFootY * scale,
  };
}

export function resolvePetVisualRect(
  geometry: PetVisualGeometry,
  subjectSize: PetImageSize,
  requestedScale: number,
): PetVisualRect {
  const image = resolveContainedImageRect(subjectSize, geometry.imageSize);
  const transform = resolvePetVisualTransform(
    geometry,
    subjectSize,
    requestedScale,
  );
  const width =
    image.width *
    (geometry.bounds.right - geometry.bounds.left) *
    transform.scale;
  const height =
    image.height *
    (geometry.bounds.bottom - geometry.bounds.top) *
    transform.scale;
  const left = (subjectSize.width - width) / 2;

  return {
    left,
    top: subjectSize.height - height,
    right: left + width,
    bottom: subjectSize.height,
    width,
    height,
  };
}

/** Geometry fallback keeps the original centered contain behavior until alpha bounds are available. */
export function resolvePetLegacyVisualRect(
  geometry: PetVisualGeometry,
  subjectSize: PetImageSize,
): PetVisualRect {
  const image = resolveContainedImageRect(subjectSize, geometry.imageSize);
  const width = image.width * (geometry.bounds.right - geometry.bounds.left);
  const height = image.height * (geometry.bounds.bottom - geometry.bounds.top);
  const left = image.left + image.width * geometry.bounds.left;
  const top = image.top + image.height * geometry.bounds.top;
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

export function applyPetVisualTransform(
  image: HTMLImageElement,
  geometry: PetVisualGeometry,
  subjectSize: PetImageSize,
  requestedScale: number,
): PetVisualRect {
  const transform = resolvePetVisualTransform(
    geometry,
    subjectSize,
    requestedScale,
  );
  image.style.transformOrigin = "0 0";
  image.style.transform = `translate(${transform.translateX}px, ${transform.translateY}px) scale(${transform.scale})`;

  return resolvePetVisualRect(geometry, subjectSize, requestedScale);
}
