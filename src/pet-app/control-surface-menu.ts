const CONTEXT_MENU_SHADOW_SAFE_INSET_PX = 18;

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
