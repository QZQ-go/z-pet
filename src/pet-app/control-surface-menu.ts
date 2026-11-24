import type { LogicalPointValue, LogicalSizeValue } from '../shell/pet-window';
import { resolvePetLayoutContract, type PetLayoutContract } from './layout';

export const CONTEXT_MENU_SHADOW_SAFE_INSET_PX = 18;
const CONTEXT_MENU_POINTER_GAP_PX = 6;

export interface ContextMenuWorkArea extends LogicalPointValue, LogicalSizeValue {}

function placeMenuAxis(pointer: number, size: number, start: number, extent: number): number {
  const inset = Math.min(CONTEXT_MENU_SHADOW_SAFE_INSET_PX, Math.max(0, (extent - size) / 2));
  const min = start + inset;
  const max = start + extent - size - inset;
  const after = pointer + CONTEXT_MENU_POINTER_GAP_PX;
  const before = pointer - size - CONTEXT_MENU_POINTER_GAP_PX;
  const preferred = after <= max ? after : before;
  return Math.max(min, Math.min(preferred, max));
}

/** All inputs are CSS pixels relative to the current window, including the work area. */
export function resolveContextMenuWindowLayout({
  pointer,
  menuSize,
  workArea,
  currentLayout,
  petScale,
}: {
  pointer: LogicalPointValue;
  menuSize: LogicalSizeValue;
  workArea: ContextMenuWorkArea;
  currentLayout: PetLayoutContract;
  petScale: number;
}): { layout: PetLayoutContract; position: LogicalPointValue } {
  const menuOrigin = {
    x: placeMenuAxis(pointer.x, menuSize.width, workArea.x, workArea.width),
    y: placeMenuAxis(pointer.y, menuSize.height, workArea.y, workArea.height),
  };
  return fitPetOverlayInWindow(menuOrigin, menuSize, currentLayout, petScale, currentLayout.visualCalibration);
}

/** Grow only the canvas edges the overlay needs, keeping the subject's screen point fixed. */
export function fitPetOverlayInWindow(
  origin: LogicalPointValue,
  size: LogicalSizeValue,
	currentLayout: Pick<PetLayoutContract, "subjectFrameOffset" | "visualCalibration">,
  petScale: number,
	visualCalibration?: PetLayoutContract["visualCalibration"],
): { layout: PetLayoutContract; position: LogicalPointValue } {
	const calibration = visualCalibration ?? currentLayout.visualCalibration;
	const idle = resolvePetLayoutContract(petScale, false, 'idle', calibration);
  const idleOrigin = {
    x: currentLayout.subjectFrameOffset.x - idle.subjectFrameOffset.x,
    y: currentLayout.subjectFrameOffset.y - idle.subjectFrameOffset.y,
  };
  // Rebuild from the idle canvas so repeated placements never accumulate padding.
  const left = Math.floor(Math.min(idleOrigin.x, origin.x - CONTEXT_MENU_SHADOW_SAFE_INSET_PX));
  const top = Math.floor(Math.min(idleOrigin.y, origin.y - CONTEXT_MENU_SHADOW_SAFE_INSET_PX));
  const right = Math.ceil(Math.max(idleOrigin.x + idle.windowSize.width,
    origin.x + size.width + CONTEXT_MENU_SHADOW_SAFE_INSET_PX));
  const bottom = Math.ceil(Math.max(idleOrigin.y + idle.windowSize.height,
    origin.y + size.height + CONTEXT_MENU_SHADOW_SAFE_INSET_PX));
  const subjectFrameOffset = {
    x: currentLayout.subjectFrameOffset.x - left,
    y: currentLayout.subjectFrameOffset.y - top,
  };
  return {
    position: { x: origin.x - left, y: origin.y - top },
    layout: {
      ...idle,
      windowSize: { width: right - left, height: bottom - top },
      subjectFrameOffset,
      subjectFrameCenter: {
        x: subjectFrameOffset.x + idle.subjectFrameSize.width / 2,
        y: subjectFrameOffset.y + idle.subjectFrameSize.height / 2,
      },
      safeInsets: {
        left: subjectFrameOffset.x,
        top: subjectFrameOffset.y,
        right: right - left - subjectFrameOffset.x - idle.subjectFrameSize.width,
        bottom: bottom - top - subjectFrameOffset.y - idle.subjectFrameSize.height,
      },
    },
  };
}

export function clampContextMenuAxis(
  position: number,
  size: number,
  viewportSize: number,
): number {
  const shadowSafeInset = Math.min(
    CONTEXT_MENU_SHADOW_SAFE_INSET_PX,
    Math.max(0, (viewportSize - size) / 2),
  );
  const minPosition = shadowSafeInset;
  const maxPosition = viewportSize - size - shadowSafeInset;

  if (maxPosition < minPosition) {
    return Math.max(0, Math.min(position, viewportSize - size));
  }

  return Math.max(minPosition, Math.min(position, maxPosition));
}
