import type { LogicalPointValue, LogicalSizeValue } from '../shell/pet-window';
import { resolvePetLayoutContract, type PetLayoutContract } from './layout';

export const CONTEXT_MENU_SHADOW_SAFE_INSET_PX = 18;

export interface ContextMenuWorkArea extends LogicalPointValue, LogicalSizeValue {}

export interface PetContextControlsLayout {
  position: LogicalPointValue;
  size: LogicalSizeValue;
  buttonSize: number;
  offsets: Array<LogicalPointValue & { from: LogicalPointValue; order: number }>;
}

export interface PetContextControlsLayoutOptions {
  arrangement?: 'automatic' | 'single-column';
  preferSide?: 'left' | 'right';
}

/** The stage publishes the current sprite's alpha bounds relative to its subject frame. */
export function readMenuVisualBounds(
  card: HTMLElement,
  layout: PetLayoutContract,
  petScale: number,
): ContextMenuWorkArea {
  const frame = card.getBoundingClientRect();
  const { x, y } = frame.width && frame.height
    ? { x: frame.left, y: frame.top }
    : layout.subjectFrameOffset;
  const style = card.closest<HTMLElement>('.pet-stage')?.style;
  const [left, top, right, bottom] = ['left', 'top', 'right', 'bottom']
    .map((edge) => Number.parseFloat(style?.getPropertyValue(`--pet-visual-${edge}-px`) ?? ''));
  if (right > left && bottom > top && [left, top, right, bottom].every(Number.isFinite)) {
    return { x: x + left, y: y + top, width: right - left, height: bottom - top };
  }
  const frameWidth = frame.width || layout.subjectFrameSize.width;
  const frameHeight = frame.height || layout.subjectFrameSize.height;
  const width = layout.visualCalibration ? layout.visualCalibration.visibleWidth * petScale : frameWidth;
  const height = layout.visualCalibration ? layout.visualCalibration.visibleHeight * petScale : frameHeight;
  return { x: x + (frameWidth - width) / 2, y: y + frameHeight - height, width, height };
}

/** All coordinates are CSS pixels in the current window. Offsets follow DOM/action order. */
export function resolvePetContextControlsLayout(
  pet: ContextMenuWorkArea,
  work: ContextMenuWorkArea,
  count: number,
  options: PetContextControlsLayoutOptions = {},
): PetContextControlsLayout {
  const inset = CONTEXT_MENU_SHADOW_SAFE_INSET_PX;
  const left = work.x + inset;
  const top = work.y + inset;
  const right = work.x + work.width - inset;
  const bottom = work.y + work.height - inset;
  const centerX = pet.x + pet.width / 2;
  const centerY = pet.y + pet.height / 2;
  const spaceLeft = pet.x - left;
  const spaceRight = right - pet.x - pet.width;
  const spaceAbove = pet.y - top;
  const spaceBelow = bottom - pet.y - pet.height;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

  // Try full-size controls first. With both sides constrained, use the longer
  // free strip above/below the silhouette before reducing the target size.
  function arrange(size: number, gap: number, clearance: number): LogicalPointValue[] | undefined {
    const pitch = size + gap;
    const extent = (n: number) => n * pitch - gap;
    const column = (x: number, n: number) => {
      const y = clamp(centerY - extent(n) / 2, top, bottom - extent(n));
      return Array.from({ length: n }, (_, i) => ({ x, y: y + i * pitch }));
    };
    const leftX = Math.min(pet.x - clearance - size, right - size);
    const rightX = Math.max(pet.x + pet.width + clearance, left);
    const fitsLeft = spaceLeft >= clearance + size;
    const fitsRight = spaceRight >= clearance + size;
    const fitsPreferred = options.preferSide === 'left' ? fitsLeft : fitsRight;
    const canUsePreferred = options.preferSide !== undefined && fitsPreferred;
    const split = Math.ceil(count / 2);
    if (options.arrangement === 'single-column') {
      if (extent(count) > bottom - top) return;
      const useRight = canUsePreferred
        ? options.preferSide === 'right'
        : fitsRight && (!fitsLeft || spaceRight >= spaceLeft);
      const x = fitsLeft || fitsRight
        ? (useRight ? rightX : leftX)
        : clamp(centerX - size / 2, left, right - size);
      return column(x, count);
    }
    if (fitsLeft && fitsRight && count > 1 && extent(split) <= bottom - top) {
      return [...column(leftX, split), ...column(rightX, count - split)];
    }
    if ((fitsLeft || fitsRight) && extent(count) <= bottom - top) {
      return column(fitsRight ? rightX : leftX, count);
    }
    if (Math.max(spaceAbove, spaceBelow) >= clearance + size && extent(count) <= right - left) {
      const x = clamp(centerX - extent(count) / 2, left, right - extent(count));
      const y = spaceAbove >= spaceBelow ? pet.y - clearance - size : pet.y + pet.height + clearance;
      return Array.from({ length: count }, (_, i) => ({ x: x + i * pitch, y }));
    }
    // A short monitor may only have space for two columns on the same side.
    if (extent(split) <= bottom - top && Math.max(spaceLeft, spaceRight) >= clearance + extent(2)) {
      const x = fitsRight && spaceRight >= spaceLeft ? rightX : leftX - pitch;
      return [...column(x, split), ...column(x + pitch, count - split)];
    }
  }

  let buttonSize = 40;
  let points = arrange(buttonSize, 10, 16);
  if (!points) {
    buttonSize = 32;
    points = arrange(buttonSize, 6, 6);
  }
  if (!points && options.arrangement === 'single-column') {
    buttonSize = Math.max(1, Math.min(32, Math.floor((bottom - top - (count - 1) * 2) / count)));
    points = arrange(buttonSize, 2, 0);
  }
  if (!points) {
    // An oversized sprite can leave only a sliver on all four edges. Fit
    // the largest remaining strip, retaining all actions even at minimum scale.
    const room = Math.max(spaceLeft, spaceRight, spaceAbove, spaceBelow);
    buttonSize = Math.max(1, Math.min(32, Math.floor(room), Math.floor(Math.max(right - left, bottom - top) / count) - 2));
    points = arrange(buttonSize, 2, 0);
    if (!points) {
      // No free strip exists (the pet itself fills the viewport).
      const vertical = bottom - top >= right - left;
      points = Array.from({ length: count }, (_, i) => ({
        x: vertical ? left : left + i * (buttonSize + 2),
        y: vertical ? top + i * (buttonSize + 2) : top,
      }));
    }
  }
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  // A column can swap sides or become a row. Fold towards the silhouette
  // from the final placement, staggering each column independently.
  const row = count > 1 && ys.every(top => top === y);
  const distance = buttonSize * 0.4;
  const orders = new Map<number, number>();
  return {
    position: { x, y },
    size: { width: Math.max(...xs) - x + buttonSize, height: Math.max(...ys) - y + buttonSize },
    buttonSize,
    offsets: points.map(p => {
      const column = row ? 0 : p.x;
      const order = orders.get(column) ?? 0;
      orders.set(column, order + 1);
      const from = row
        ? { x: 0, y: p.y < centerY ? distance : -distance }
        : { x: p.x < centerX ? distance : -distance, y: 0 };
      return { x: p.x - x, y: p.y - y, from, order };
    }),
  };
}

/** Keep the discs fixed. Only the outer label gutter needs extra native canvas. */
export function layoutFirstMeetingMenu(controls: PetContextControlsLayout, work: ContextMenuWorkArea) {
  const { position, size, buttonSize, offsets } = controls;
  // Three 12px characters, padding, border and the gap to the disc.
  const gutter = 66;
  const { from } = offsets[0];
  if (!from.x) {
    // A horizontal rail leaves no room between neighbours. Show one label
    // at a time, towards the interior of the screen.
    return { controls, side: from.y > 0 ? 'bottom' : 'top', compact: true };
  }
  const left = from.x > 0;
  const space = left ? position.x - work.x : work.x + work.width - position.x - size.width;
  const sameSideColumns = offsets.some(offset => offset.x !== offsets[0].x && offset.from.x === from.x);
  if (sameSideColumns || space < gutter + CONTEXT_MENU_SHADOW_SAFE_INSET_PX || buttonSize < 30) {
    return { controls, side: left ? 'right' : 'left', compact: true };
  }
  const shift = left ? gutter : 0;
  return {
    side: left ? 'left' : 'right',
    compact: false,
    controls: {
      buttonSize,
      position: { x: position.x - shift, y: position.y },
      size: { width: size.width + gutter, height: size.height },
      offsets: offsets.map(offset => ({ ...offset, x: offset.x + shift })),
    },
  };
}

/** Both overlays are pinned to the same subject, possibly on opposite sides. */
export function combinePetOverlayLayouts(first: PetLayoutContract, second: PetLayoutContract): PetLayoutContract {
  const { width, height } = first.subjectFrameSize;
  const left = Math.max(first.safeInsets.left, second.safeInsets.left);
  const right = Math.max(first.safeInsets.right, second.safeInsets.right);
  const top = Math.max(first.safeInsets.top, second.safeInsets.top);
  const bottom = Math.max(first.safeInsets.bottom, second.safeInsets.bottom);
  return {
    ...first,
    safeInsets: { left, right, top, bottom },
    subjectFrameOffset: { x: left, y: top },
    subjectFrameCenter: { x: left + width / 2, y: top + height / 2 },
    windowSize: { width: left + width + right, height: top + height + bottom },
  };
}

/** Grow only the canvas edges the overlay needs, keeping the subject's screen point fixed. */
export function fitPetOverlayInWindow(
  origin: LogicalPointValue,
  size: LogicalSizeValue,
	currentLayout: Pick<PetLayoutContract, "subjectFrameOffset" | "visualCalibration">,
  petScale: number,
	visualCalibration?: PetLayoutContract["visualCalibration"],
  work?: ContextMenuWorkArea,
): { layout: PetLayoutContract; position: LogicalPointValue } {
	const calibration = visualCalibration ?? currentLayout.visualCalibration;
	const idle = resolvePetLayoutContract(petScale, false, 'idle', calibration);
  const idleOrigin = {
    x: currentLayout.subjectFrameOffset.x - idle.subjectFrameOffset.x,
    y: currentLayout.subjectFrameOffset.y - idle.subjectFrameOffset.y,
  };
  // Rebuild from idle. At the work-area edge, clip only the extra shadow
  // padding. AppKit otherwise moves the window down below the menu bar on
  // each resize, including the resize caused by that very correction.
  const pad = CONTEXT_MENU_SHADOW_SAFE_INSET_PX;
  const left = Math.floor(Math.min(idleOrigin.x, Math.max(work?.x ?? -Infinity, origin.x - pad)));
  const top = Math.floor(Math.min(idleOrigin.y, Math.max(work?.y ?? -Infinity, origin.y - pad)));
  const right = Math.ceil(Math.max(idleOrigin.x + idle.windowSize.width,
    Math.min(work ? work.x + work.width : Infinity, origin.x + size.width + pad)));
  const bottom = Math.ceil(Math.max(idleOrigin.y + idle.windowSize.height,
    Math.min(work ? work.y + work.height : Infinity, origin.y + size.height + pad)));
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
