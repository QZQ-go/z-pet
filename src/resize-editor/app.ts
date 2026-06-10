import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { recordRendererDiagnostic } from "../diagnostics/local-diagnostic-producer";
import {
  MAX_RESIZE_CONFIGURABLE_PET_SCALE,
  resolvePetLayoutContract,
} from "../pet-app/layout";
import { renderPetSubjectStage } from "../runtime/pet-stage";
import { MIN_PET_SCALE, clampPetScale } from "../state/pet-preferences";
import {
  PET_RESIZE_EDITOR_APPLY_EVENT,
  PET_RESIZE_EDITOR_CANCEL_EVENT,
  PET_RESIZE_EDITOR_CLOSED_EVENT,
  PET_RESIZE_EDITOR_INIT_EVENT,
  PET_RESIZE_EDITOR_READY_EVENT,
  type PetResizeEditorApplyPayload,
  type PetResizeEditorInitPayload,
  type PetResizeEditorReadyPayload,
} from "./events";

type ResizeCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
type ResizeEditorInteractionMode = "slider" | "corner-handles";
type ResizeEditorDebugMode = "off" | "layout";

type LogicalPoint = { x: number; y: number };
type SliderControlsSafeAreaLogicalPx = {
  bottomInset: number;
  horizontalInset: number;
  height: number;
  topOffset: number;
};
type LogicalSize = { width: number; height: number };

const DEFAULT_RESIZE_EDITOR_INTERACTION_MODE: ResizeEditorInteractionMode =
  "slider";
const RESIZE_EDITOR_CURSOR_POLL_INTERVAL_MS = 80;
const RESIZE_EDITOR_INTERACTIVE_REGION_GRACE_PX = 10;
const RESIZE_EDITOR_CONTROL_COLUMN_HORIZONTAL_GRACE_PX = 18;
const RESIZE_EDITOR_CONTROL_COLUMN_VERTICAL_GRACE_PX = 44;
const RESIZE_EDITOR_POINTER_RELEASE_GRACE_MS = 120;
const DEFAULT_SLIDER_CONTROLS_SAFE_AREA_LOGICAL_PX: SliderControlsSafeAreaLogicalPx = {
  bottomInset: 12,
  horizontalInset: 12,
  height: 68,
  topOffset: 12,
};

const resizeCorners: ResizeCorner[] = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];

function resolveResizeEditableMaxScale(maxScale: number): number {
  return Math.min(
    MAX_RESIZE_CONFIGURABLE_PET_SCALE,
    Math.max(MIN_PET_SCALE, maxScale),
  );
}

function formatScaleLabel(scale: number, maxScale: number): string {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedScale = clampPetScale(scale, { max: effectiveMaxScale });

  return `${Math.round(clampedScale * 100)}%`;
}

function parseScaleLabel(text: string): number | null {
  const normalized = text.replace("%", "").trim();

  if (!/^\d{1,3}$/.test(normalized)) {
    return null;
  }

  const percentage = Number(normalized);
  return Number.isFinite(percentage) ? percentage : null;
}

function resolveScaleFromPercentage(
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

function resolvePercentageFromScale(scale: number, maxScale: number): number {
  const effectiveMaxScale = resolveResizeEditableMaxScale(maxScale);
  const clampedScale = clampPetScale(scale, { max: effectiveMaxScale });

  return Math.round(clampedScale * 100);
}

async function closeEditorWindow(): Promise<void> {
  try {
    const currentWindow = getCurrentWindow();

    try {
      await currentWindow.setIgnoreCursorEvents(true);
    } catch {
      // Closing is still the important recovery path.
    }

    await currentWindow.close();
  } catch {
    window.close();
  }
}

function isTauriRuntime(): boolean {
  return Boolean(
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ ||
      (globalThis as { __TAURI__?: unknown }).__TAURI__,
  );
}

function isFinitePhysicalPoint(value: unknown): value is LogicalPoint {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Partial<LogicalPoint>;
  return (
    typeof candidate.x === "number" &&
    typeof candidate.y === "number" &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y)
  );
}

async function readCursorPositionPhysicalPx(): Promise<LogicalPoint | null> {
  try {
    const position = await invoke<unknown>("cursor_position");
    return isFinitePhysicalPoint(position) ? position : null;
  } catch {
    return null;
  }
}

function resolveResizeEditorInteractionMode(): ResizeEditorInteractionMode {
  try {
    const mode = new URLSearchParams(window.location.search).get("resizeMode");
    return mode === "corner-handles"
      ? "corner-handles"
      : DEFAULT_RESIZE_EDITOR_INTERACTION_MODE;
  } catch {
    return DEFAULT_RESIZE_EDITOR_INTERACTION_MODE;
  }
}

function resolveResizeEditorDebugMode(): ResizeEditorDebugMode {
  try {
    const mode = new URLSearchParams(window.location.search).get("resizeDebug");
    return mode === "layout" ? "layout" : "off";
  } catch {
    return "off";
  }
}

function resolveManualResizeScaleFromScreenDelta(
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

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

function resolveVisibleOverlaySizeLogicalPx(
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

function resolveSubjectPositionFromAnchor({
  anchor,
  corner,
  scale,
}: {
  anchor: LogicalPoint;
  corner: ResizeCorner;
  scale: number;
}): LogicalPoint {
  const layout = resolvePetLayoutContract(scale, false);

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
  const layout = resolvePetLayoutContract(scale, false);
  const editingLayout = resolvePetLayoutContract(scale, true);
  const position = resolveSubjectPositionFromAnchor({ anchor, corner, scale });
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

function resolveMaxAnchoredSubjectScale({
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
  const layout = resolvePetLayoutContract(scale, false);
  const layoutAnchor = resolveBottomCenterSliderLayoutAnchor({
    payload,
    anchor,
    controlsSafeAreaLogicalPx,
  });
  const subjectLeft = layoutAnchor.x - layout.subjectFrameSize.width / 2;
  const subjectRight = layoutAnchor.x + layout.subjectFrameSize.width / 2;
  const subjectTop = layoutAnchor.y - layout.subjectFrameSize.height;
  const visibleOverlaySize = resolveVisibleOverlaySizeLogicalPx(payload);
  const safeControlsTop =
    visibleOverlaySize.height -
    controlsSafeAreaLogicalPx.bottomInset -
    controlsSafeAreaLogicalPx.height -
    controlsSafeAreaLogicalPx.topOffset;

  return (
    subjectLeft >= controlsSafeAreaLogicalPx.horizontalInset &&
    subjectRight <=
      visibleOverlaySize.width - controlsSafeAreaLogicalPx.horizontalInset &&
    subjectTop >= 0 &&
    layoutAnchor.y <= safeControlsTop
  );
}

function resolveBottomCenterSliderLayoutAnchor({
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

function resolveMaxBottomCenterSliderScale({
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
  const effectiveMaxScale =
    resolveResizeEditableMaxScale(requestedMaxScale);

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

export async function mountPetResizeEditorApp(
  root: HTMLElement,
): Promise<void> {
  let activePayload: PetResizeEditorInitPayload | null = null;
  let draftScale = 1;
  let hasSentTerminalEvent = false;
  let isScaleInputEditing = false;
  let isPointerSessionActive = false;
  let isEditorInteractive: boolean | null = null;
  let interactivityPollInFlight = false;
  let pendingInteractivityPoll = false;
  let pointerReleaseTimeoutId: number | null = null;
  const interactionMode = resolveResizeEditorInteractionMode();
  const debugMode = resolveResizeEditorDebugMode();
  let activeResizeSession: {
    corner: ResizeCorner;
    startScreenX: number;
    startScreenY: number;
    startScale: number;
    startSubjectFrameSize: { width: number; height: number };
    anchor: LogicalPoint;
  } | null = null;

  function resolveInitialBottomCenterAnchor(
    payload: PetResizeEditorInitPayload,
  ): LogicalPoint {
    const initialMainLeft =
      (payload.mainWindow.outerPositionPhysicalPx.x -
        payload.overlay.originPhysicalPx.x) /
      payload.overlay.scaleFactor;
    const initialMainTop =
      (payload.mainWindow.outerPositionPhysicalPx.y -
        payload.overlay.originPhysicalPx.y) /
      payload.overlay.scaleFactor;
    const initialLayout = resolvePetLayoutContract(payload.petScale, false);
    const initialAnchor = {
      x:
        initialMainLeft +
        initialLayout.subjectFrameOffset.x +
        initialLayout.subjectFrameSize.width / 2,
      y:
        initialMainTop +
        initialLayout.subjectFrameOffset.y +
        initialLayout.subjectFrameSize.height,
    };

    return initialAnchor;
  }

  async function setEditorInteractive(interactive: boolean): Promise<void> {
    if (isEditorInteractive === interactive) {
      return;
    }

    isEditorInteractive = interactive;

    if (!isTauriRuntime()) {
      return;
    }

    try {
      await getCurrentWindow().setIgnoreCursorEvents(!interactive);
    } catch {
      // Browser fallback: the standalone editor remains usable without native click-through.
    }
  }

  function resolveVisualGeometryForScale(
    payload: PetResizeEditorInitPayload,
    scale: number,
  ): { left: number; top: number; right: number; bottom: number } {
    const layout = resolvePetLayoutContract(scale, false);
    const source = payload.visualGeometryLogicalPx;

    if (!source || payload.petScale <= 0) {
      return {
        left: 0,
        top: 0,
        right: layout.subjectFrameSize.width,
        bottom: layout.subjectFrameSize.height,
      };
    }

    const scaleRatio = scale / payload.petScale;
    const clampHorizontal = (value: number): number =>
      clamp(value * scaleRatio, 0, layout.subjectFrameSize.width);
    const clampVertical = (value: number): number =>
      clamp(value * scaleRatio, 0, layout.subjectFrameSize.height);

    return {
      left: clampHorizontal(source.left),
      top: clampVertical(source.top),
      right: clampHorizontal(source.right),
      bottom: clampVertical(source.bottom),
    };
  }

  function isPointInsideDomRect(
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

  function getEditorControlColumnRect(): Pick<
    DOMRect,
    "left" | "top" | "right" | "bottom"
  > | null {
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

  function isPointInsideEditorControls(point: LogicalPoint): boolean {
    const controls = root.querySelector<HTMLElement>(
      "[data-resize-editor-controls]",
    );
    const controlColumn = getEditorControlColumnRect();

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
        root.querySelector<HTMLElement>(
          "[data-resize-editor-action='apply']",
        ),
        root.querySelector<HTMLElement>(
          "[data-resize-editor-action='cancel']",
        ),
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

  function isPointInsidePreviewVisual(
    point: LogicalPoint,
    payload: PetResizeEditorInitPayload,
  ): boolean {
    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );

    if (!subject) {
      return false;
    }

    const subjectPosition = readSubjectPosition(subject);
    const visualGeometry = resolveVisualGeometryForScale(payload, draftScale);

    return isPointInsideDomRect(
      point,
      {
        left: subjectPosition.x + visualGeometry.left,
        top: subjectPosition.y + visualGeometry.top,
        right: subjectPosition.x + visualGeometry.right,
        bottom: subjectPosition.y + visualGeometry.bottom,
      },
      4,
    );
  }

  function isPointInsideEditorInteractiveRegion(
    point: LogicalPoint,
    payload: PetResizeEditorInitPayload,
  ): boolean {
    return (
      isPointInsideEditorControls(point) ||
      isPointInsidePreviewVisual(point, payload)
    );
  }

  async function syncEditorInteractivityFromCursor(): Promise<void> {
    if (!isTauriRuntime()) {
      return;
    }

    if (interactivityPollInFlight) {
      pendingInteractivityPoll = true;
      return;
    }

    interactivityPollInFlight = true;

    try {
      if (hasSentTerminalEvent) {
        await setEditorInteractive(false);
        return;
      }

      if (!activePayload) {
        await setEditorInteractive(false);
        return;
      }

      if (activeResizeSession || isScaleInputEditing || isPointerSessionActive) {
        await setEditorInteractive(true);
        return;
      }

      const [cursorPosition, editorPosition] = await Promise.all([
        readCursorPositionPhysicalPx(),
        resolveCurrentOverlayOriginPhysicalPx(),
      ]);

      if (!cursorPosition || !editorPosition) {
        await setEditorInteractive(true);
        return;
      }

      const viewportPoint = {
        x:
          (cursorPosition.x - editorPosition.x) /
          activePayload.overlay.scaleFactor,
        y:
          (cursorPosition.y - editorPosition.y) /
          activePayload.overlay.scaleFactor,
      };

      await setEditorInteractive(
        isPointInsideEditorInteractiveRegion(viewportPoint, activePayload),
      );
    } finally {
      interactivityPollInFlight = false;
      if (pendingInteractivityPoll) {
        pendingInteractivityPoll = false;
        void syncEditorInteractivityFromCursor();
      }
    }
  }

  function syncSliderControlsPosition(
    payload: PetResizeEditorInitPayload,
    subjectPosition: LogicalPoint,
  ): void {
    if (interactionMode !== "slider") {
      return;
    }

    const controls = root.querySelector<HTMLElement>(
      "[data-resize-editor-controls]",
    );

    if (!controls) {
      return;
    }

    const visualGeometry = resolveVisualGeometryForScale(payload, draftScale);
    const controlsSafeAreaLogicalPx = resolveSliderControlsSafeAreaLogicalPx();
    const visibleOverlaySize = resolveVisibleOverlaySizeLogicalPx(payload);
    const measuredControlsWidth = controls.getBoundingClientRect().width;
    const controlsWidth = Math.max(
      0,
      Math.min(
        measuredControlsWidth > 0 ? measuredControlsWidth : 260,
        visibleOverlaySize.width - controlsSafeAreaLogicalPx.horizontalInset * 2,
      ),
    );
    const visualCenterX =
      subjectPosition.x + (visualGeometry.left + visualGeometry.right) / 2;
    const visualBottomY = subjectPosition.y + visualGeometry.bottom;
    const maxLeft =
      visibleOverlaySize.width -
      controlsSafeAreaLogicalPx.horizontalInset -
      controlsWidth / 2;
    const minLeft =
      controlsSafeAreaLogicalPx.horizontalInset + controlsWidth / 2;
    const maxTop =
      visibleOverlaySize.height -
      controlsSafeAreaLogicalPx.bottomInset -
      controlsSafeAreaLogicalPx.height;
    const nextLeft =
      controlsWidth > 0
        ? clamp(visualCenterX, minLeft, maxLeft)
        : visibleOverlaySize.width / 2;
    const nextTop = clamp(
      visualBottomY + controlsSafeAreaLogicalPx.topOffset,
      0,
      maxTop,
    );

    controls.style.left = `${Math.round(nextLeft)}px`;
    controls.style.top = `${Math.round(nextTop)}px`;
  }

  function formatDebugNumber(value: number): string {
    return Number.isFinite(value) ? value.toFixed(1) : "n/a";
  }

  function formatDebugRect(
    rect: Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height"> | null,
  ): string {
    if (!rect) {
      return "n/a";
    }

    return `l=${formatDebugNumber(rect.left)} t=${formatDebugNumber(rect.top)} r=${formatDebugNumber(rect.right)} b=${formatDebugNumber(rect.bottom)} w=${formatDebugNumber(rect.width)} h=${formatDebugNumber(rect.height)}`;
  }

  function syncDebugBox(
    name: string,
    rect: Pick<DOMRect, "left" | "top" | "width" | "height"> | null,
  ): void {
    const box = root.querySelector<HTMLElement>(
      `[data-resize-debug-box="${name}"]`,
    );

    if (!box) {
      return;
    }

    if (!rect || rect.width <= 0 || rect.height <= 0) {
      box.hidden = true;
      return;
    }

    box.hidden = false;
    box.style.left = `${Math.round(rect.left)}px`;
    box.style.top = `${Math.round(rect.top)}px`;
    box.style.width = `${Math.round(rect.width)}px`;
    box.style.height = `${Math.round(rect.height)}px`;
  }

  function syncResizeLayoutDebug(payload: PetResizeEditorInitPayload): void {
    if (debugMode !== "layout") {
      return;
    }

    const panel = root.querySelector<HTMLElement>("[data-resize-debug-panel]");
    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    const controls = root.querySelector<HTMLElement>(
      "[data-resize-editor-controls]",
    );

    if (!panel || !subject) {
      return;
    }

    const subjectPosition = readSubjectPosition(subject);
    const visualGeometry = resolveVisualGeometryForScale(payload, draftScale);
    const visibleOverlaySize = resolveVisibleOverlaySizeLogicalPx(payload);
    const subjectRect = subject.getBoundingClientRect();
    const controlsRect = controls?.getBoundingClientRect() ?? null;
    const visualRect = {
      left: subjectPosition.x + visualGeometry.left,
      top: subjectPosition.y + visualGeometry.top,
      width: Math.max(0, visualGeometry.right - visualGeometry.left),
      height: Math.max(0, visualGeometry.bottom - visualGeometry.top),
      right: subjectPosition.x + visualGeometry.right,
      bottom: subjectPosition.y + visualGeometry.bottom,
    };
    const windowRect = {
      left: 0,
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const controlsSafeAreaLogicalPx = resolveSliderControlsSafeAreaLogicalPx();
    const effectiveMaxScale = resolveEffectiveScaleMax(payload);
    const controlsOverflow = controlsRect
      ? {
          left: Math.max(0, -controlsRect.left),
          top: Math.max(0, -controlsRect.top),
          right: Math.max(0, controlsRect.right - window.innerWidth),
          bottom: Math.max(0, controlsRect.bottom - window.innerHeight),
        }
      : null;

    syncDebugBox("subject", subjectRect);
    syncDebugBox("visual", visualRect);
    syncDebugBox("controls", controlsRect);

    panel.textContent = [
      "resize debug: layout",
      `window.inner ${window.innerWidth}x${window.innerHeight}`,
      `payload.overlay logical ${payload.overlay.sizeLogicalPx.width}x${payload.overlay.sizeLogicalPx.height}`,
      `visible overlay logical ${visibleOverlaySize.width}x${visibleOverlaySize.height}`,
      `payload.overlay physical ${payload.overlay.sizePhysicalPx.width}x${payload.overlay.sizePhysicalPx.height} @${payload.overlay.scaleFactor}`,
      `main logical ${payload.mainWindow.outerSizeLogicalPx?.width ?? "n/a"}x${payload.mainWindow.outerSizeLogicalPx?.height ?? "n/a"}`,
      `scale draft=${formatDebugNumber(draftScale)} pet=${formatDebugNumber(payload.petScale)} max=${formatDebugNumber(payload.maxPetScale)} effectiveMax=${formatDebugNumber(effectiveMaxScale)}`,
      `controls safe h=${controlsSafeAreaLogicalPx.height} bottom=${controlsSafeAreaLogicalPx.bottomInset} gap=${controlsSafeAreaLogicalPx.topOffset}`,
      `subject ${formatDebugRect(subjectRect)}`,
      `visual ${formatDebugRect(visualRect)}`,
      `controls ${formatDebugRect(controlsRect)}`,
      controlsOverflow
        ? `controls overflow l=${formatDebugNumber(controlsOverflow.left)} t=${formatDebugNumber(controlsOverflow.top)} r=${formatDebugNumber(controlsOverflow.right)} b=${formatDebugNumber(controlsOverflow.bottom)}`
        : "controls overflow n/a",
      `window ${formatDebugRect(windowRect)}`,
    ].join("\n");
  }

  function resolveSubjectAnchorPoint(
    subjectPosition: LogicalPoint,
    scale: number,
    corner: ResizeCorner,
  ): LogicalPoint {
    const layout = resolvePetLayoutContract(scale, false);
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

  function resolveEffectiveScaleMax(
    payload: PetResizeEditorInitPayload,
  ): number {
    if (interactionMode !== "slider") {
      return payload.maxPetScale;
    }

    return resolveMaxBottomCenterSliderScale({
      payload,
      anchor: resolveInitialBottomCenterAnchor(payload),
      requestedMaxScale: payload.maxPetScale,
      controlsSafeAreaLogicalPx: resolveSliderControlsSafeAreaLogicalPx(),
    });
  }

  function recordResizeEditorGeometryDiagnostic(payload: PetResizeEditorInitPayload): void {
    if (interactionMode !== "slider") {
      return;
    }

    const anchor = resolveInitialBottomCenterAnchor(payload);
    const controlsSafeAreaLogicalPx = resolveSliderControlsSafeAreaLogicalPx();
    const effectiveMaxScale = resolveMaxBottomCenterSliderScale({
      payload,
      anchor,
      requestedMaxScale: payload.maxPetScale,
      controlsSafeAreaLogicalPx,
    });
    const effectiveMaxLayout = resolvePetLayoutContract(effectiveMaxScale, false);
    const maxLayout = resolvePetLayoutContract(
      resolveResizeEditableMaxScale(payload.maxPetScale),
      false,
    );
    const layoutAnchor = resolveBottomCenterSliderLayoutAnchor({
      payload,
      anchor,
      controlsSafeAreaLogicalPx,
    });
    const visibleOverlaySize = resolveVisibleOverlaySizeLogicalPx(payload);

    recordRendererDiagnostic({
      surface: "main",
      category: "resize-editor-effective-max-geometry",
      severity: "info",
      message: "resolved resize editor effective max scale",
      payload: {
        petScale: payload.petScale,
        requestedMaxScale: payload.maxPetScale,
        effectiveMaxScale,
        anchorX: anchor.x,
        anchorY: anchor.y,
        layoutAnchorX: layoutAnchor.x,
        layoutAnchorY: layoutAnchor.y,
        overlayWidth: payload.overlay.sizeLogicalPx.width,
        overlayHeight: payload.overlay.sizeLogicalPx.height,
        visibleOverlayWidth: visibleOverlaySize.width,
        visibleOverlayHeight: visibleOverlaySize.height,
        windowInnerWidth: window.innerWidth,
        windowInnerHeight: window.innerHeight,
        controlsBottomInset: controlsSafeAreaLogicalPx.bottomInset,
        controlsHeight: controlsSafeAreaLogicalPx.height,
        controlsTopOffset: controlsSafeAreaLogicalPx.topOffset,
        effectiveSubjectWidth: effectiveMaxLayout.subjectFrameSize.width,
        effectiveSubjectHeight: effectiveMaxLayout.subjectFrameSize.height,
        maxSubjectWidth: maxLayout.subjectFrameSize.width,
        maxSubjectHeight: maxLayout.subjectFrameSize.height,
      },
    });
  }

  function resolveSliderControlsSafeAreaLogicalPx(): SliderControlsSafeAreaLogicalPx {
    if (interactionMode !== "slider") {
      return DEFAULT_SLIDER_CONTROLS_SAFE_AREA_LOGICAL_PX;
    }

    const controls = root.querySelector<HTMLElement>(
      "[data-resize-editor-controls]",
    );
    const measuredHeight = controls?.getBoundingClientRect().height ?? 0;
    const height =
      Number.isFinite(measuredHeight) && measuredHeight > 0
        ? Math.max(
            DEFAULT_SLIDER_CONTROLS_SAFE_AREA_LOGICAL_PX.height,
            Math.ceil(measuredHeight),
          )
        : DEFAULT_SLIDER_CONTROLS_SAFE_AREA_LOGICAL_PX.height;

    return {
      ...DEFAULT_SLIDER_CONTROLS_SAFE_AREA_LOGICAL_PX,
      height,
    };
  }

  function syncSubjectPosition(
    subject: HTMLElement,
    payload: PetResizeEditorInitPayload,
    anchor: LogicalPoint | null = null,
  ): void {
    const initialAnchor = anchor ?? resolveInitialBottomCenterAnchor(payload);
    const draftLayout = resolvePetLayoutContract(draftScale, false);
    const draftEditingLayout = resolvePetLayoutContract(draftScale, true);
    const nextPosition =
      activeResizeSession && anchor
        ? resolveSubjectPositionFromAnchor({
            anchor: initialAnchor,
            corner: activeResizeSession.corner,
            scale: draftScale,
          })
        : {
            x: initialAnchor.x - draftLayout.subjectFrameSize.width / 2,
          y: initialAnchor.y - draftLayout.subjectFrameSize.height,
        };
    const effectiveOverlaySize =
      interactionMode === "slider"
        ? resolveVisibleOverlaySizeLogicalPx(payload)
        : payload.overlay.sizeLogicalPx;
    const maxLeft = effectiveOverlaySize.width - draftLayout.subjectFrameSize.width;
    const controlsSafeAreaLogicalPx = resolveSliderControlsSafeAreaLogicalPx();
    const bottomControlAllowance =
      interactionMode === "slider"
        ? controlsSafeAreaLogicalPx.bottomInset +
          controlsSafeAreaLogicalPx.height +
          controlsSafeAreaLogicalPx.topOffset
        : draftEditingLayout.controlAllowance.height;
    const maxTop =
      effectiveOverlaySize.height -
      draftLayout.subjectFrameSize.height -
      bottomControlAllowance;

    const clampedPosition = {
      x: Math.round(clamp(nextPosition.x, 0, maxLeft)),
      y: Math.round(clamp(nextPosition.y, 0, maxTop)),
    };

    subject.style.left = `${clampedPosition.x}px`;
    subject.style.top = `${clampedPosition.y}px`;
    syncSliderControlsPosition(payload, clampedPosition);
    syncResizeLayoutDebug(payload);
    if (interactionMode === "corner-handles" && !activeResizeSession) {
      clampSubjectDecorationsIntoOverlay(subject, payload);
    }
  }

  function clampSubjectDecorationsIntoOverlay(
    subject: HTMLElement,
    payload: PetResizeEditorInitPayload,
  ): void {
    const actions = subject.querySelector<HTMLElement>(".pet-resize-actions");

    if (!actions) {
      return;
    }

    const rootRect = root.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    const fallbackRootBottom =
      rootRect.height > 0
        ? rootRect.bottom
        : payload.overlay.sizeLogicalPx.height;
    const fallbackRootLeft = rootRect.width > 0 ? rootRect.left : 0;
    const fallbackRootRight =
      rootRect.width > 0 ? rootRect.right : payload.overlay.sizeLogicalPx.width;
    const overflowBottom = actionsRect.bottom - fallbackRootBottom;
    const overflowLeft = fallbackRootLeft - actionsRect.left;
    const overflowRight = actionsRect.right - fallbackRootRight;

    if (overflowBottom > 0) {
      const currentTop = Number.parseFloat(subject.style.top || "0") || 0;
      subject.style.top = `${Math.max(0, Math.round(currentTop - overflowBottom))}px`;
    }

    if (overflowLeft > 0) {
      const currentLeft = Number.parseFloat(subject.style.left || "0") || 0;
      subject.style.left = `${Math.round(currentLeft + overflowLeft)}px`;
    } else if (overflowRight > 0) {
      const currentLeft = Number.parseFloat(subject.style.left || "0") || 0;
      subject.style.left = `${Math.max(0, Math.round(currentLeft - overflowRight))}px`;
    }
  }

  function readSubjectPosition(subject: HTMLElement): LogicalPoint {
    return {
      x: Number.parseFloat(subject.style.left || "0") || 0,
      y: Number.parseFloat(subject.style.top || "0") || 0,
    };
  }

  async function resolveCurrentOverlayOriginPhysicalPx(): Promise<LogicalPoint | null> {
    if (!activePayload) {
      return null;
    }

    try {
      const currentPosition = await getCurrentWindow().outerPosition();
      return {
        x: Math.round(currentPosition.x),
        y: Math.round(currentPosition.y),
      };
    } catch {
      return activePayload.overlay.originPhysicalPx;
    }
  }

  async function resolvePreviewBottomCenterPhysicalPx(): Promise<LogicalPoint | null> {
    if (!activePayload) {
      return null;
    }

    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );

    if (!subject) {
      return null;
    }

    const position = readSubjectPosition(subject);
    const layout = resolvePetLayoutContract(draftScale, false);
    const overlayOriginPhysicalPx =
      await resolveCurrentOverlayOriginPhysicalPx();

    if (!overlayOriginPhysicalPx) {
      return null;
    }

    return {
      x: Math.round(
        overlayOriginPhysicalPx.x +
          (position.x + layout.subjectFrameSize.width / 2) *
            activePayload.overlay.scaleFactor,
      ),
      y: Math.round(
        overlayOriginPhysicalPx.y +
          (position.y + layout.subjectFrameSize.height) *
            activePayload.overlay.scaleFactor,
      ),
    };
  }

  function syncScaleUi(): void {
    if (!activePayload) {
      return;
    }

    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );
    const stage = root.querySelector<HTMLElement>("[data-embedded-pet-stage]");
    const scaleLabel = root.querySelector<HTMLElement>(
      "[data-resize-scale-label-value]",
    );
    const slider = root.querySelector<HTMLInputElement>(
      "[data-resize-editor-slider]",
    );

    if (!subject || !stage || !scaleLabel) {
      return;
    }

    draftScale = clampPetScale(draftScale, {
      max: resolveEffectiveScaleMax(activePayload),
    });
    const layout = resolvePetLayoutContract(draftScale, false);
    stage.style.setProperty("--pet-scale", String(draftScale));
    stage.style.setProperty(
      "--pet-subject-frame-width",
      `${layout.subjectFrameSize.width}px`,
    );
    stage.style.setProperty(
      "--pet-subject-frame-height",
      `${layout.subjectFrameSize.height}px`,
    );
    subject.style.setProperty("--pet-scale", String(draftScale));
    subject.style.setProperty(
      "--pet-subject-frame-width",
      `${layout.subjectFrameSize.width}px`,
    );
    subject.style.setProperty(
      "--pet-subject-frame-height",
      `${layout.subjectFrameSize.height}px`,
    );
    if (!isScaleInputEditing) {
      scaleLabel.textContent = formatScaleLabel(
        draftScale,
        resolveEffectiveScaleMax(activePayload),
      );
    }
    if (slider) {
      slider.value = String(
        resolvePercentageFromScale(
          draftScale,
          resolveEffectiveScaleMax(activePayload),
        ),
      );
    }
    syncSubjectPosition(
      subject,
      activePayload,
      activeResizeSession?.anchor ?? null,
    );
  }

  function emitReady(
    phase: PetResizeEditorReadyPayload["phase"],
    handoffId?: string,
  ): void {
    void emit(PET_RESIZE_EDITOR_READY_EVENT, { handoffId, phase });
  }

  function cancelEditor(): void {
    if (hasSentTerminalEvent) {
      return;
    }
    hasSentTerminalEvent = true;
    void emit(PET_RESIZE_EDITOR_CANCEL_EVENT, {
      handoffId: activePayload?.handoffId,
    }).finally(closeEditorWindow);
  }

  function setScaleInputEditing(isEditing: boolean): void {
    isScaleInputEditing = isEditing;
    const scaleLabel = root.querySelector<HTMLElement>(
      "[data-resize-scale-label]",
    );
    const scaleLabelValue = root.querySelector<HTMLElement>(
      "[data-resize-scale-label-value]",
    );

    if (!scaleLabel || !scaleLabelValue) {
      return;
    }

    if (isEditing) {
      scaleLabel.setAttribute("data-editing", "true");
      scaleLabelValue.setAttribute("contenteditable", "true");
      return;
    }

    scaleLabel.removeAttribute("data-editing");
    scaleLabelValue.setAttribute("contenteditable", "false");
  }

  function startScaleInputEditing(event: MouseEvent): void {
    if (!activePayload) {
      return;
    }

    const scaleLabelValue = root.querySelector<HTMLElement>(
      "[data-resize-scale-label-value]",
    );

    if (!scaleLabelValue) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    scaleLabelValue.textContent = String(
      resolvePercentageFromScale(
        draftScale,
        resolveEffectiveScaleMax(activePayload),
      ),
    );
    setScaleInputEditing(true);
    scaleLabelValue.focus();

    const selection = scaleLabelValue.ownerDocument.getSelection();
    const range = scaleLabelValue.ownerDocument.createRange();
    range.selectNodeContents(scaleLabelValue);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function finishScaleInputEditing(options: { commit: boolean }): void {
    if (!isScaleInputEditing || !activePayload) {
      return;
    }

    const scaleLabelValue = root.querySelector<HTMLElement>(
      "[data-resize-scale-label-value]",
    );
    if (options.commit && scaleLabelValue) {
      const percentage = parseScaleLabel(scaleLabelValue.textContent ?? "");
      if (percentage !== null) {
        draftScale = resolveScaleFromPercentage(
          percentage,
          resolveEffectiveScaleMax(activePayload),
        );
      }
    }

    setScaleInputEditing(false);
    syncScaleUi();
  }

  function handleScaleInputKeyDown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      finishScaleInputEditing({ commit: true });
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finishScaleInputEditing({ commit: false });
    }
  }

  function handleWindowMouseMove(event: MouseEvent): void {
    if (!activePayload || !activeResizeSession) {
      return;
    }

    draftScale = resolveManualResizeScaleFromScreenDelta(
      activeResizeSession.corner,
      activeResizeSession,
      { x: event.screenX, y: event.screenY },
      resolveMaxAnchoredSubjectScale({
        anchor: activeResizeSession.anchor,
        corner: activeResizeSession.corner,
        payload: activePayload,
        maxScale: activePayload.maxPetScale,
      }),
    );
    syncScaleUi();
  }

  function handleWindowMouseUp(): void {
    if (!activeResizeSession) {
      return;
    }

    activeResizeSession = null;
    window.removeEventListener("mousemove", handleWindowMouseMove);
    window.removeEventListener("mouseup", handleWindowMouseUp);
  }

  function startResizeDrag(corner: ResizeCorner, event: MouseEvent): void {
    if (!activePayload || event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    finishScaleInputEditing({ commit: true });
    const subject = root.querySelector<HTMLElement>(
      "[data-resize-editor-subject]",
    );

    if (!subject) {
      return;
    }

    activeResizeSession = {
      corner,
      startScreenX: event.screenX,
      startScreenY: event.screenY,
      startScale: draftScale,
      startSubjectFrameSize: resolvePetLayoutContract(draftScale, false)
        .subjectFrameSize,
      anchor: resolveSubjectAnchorPoint(
        readSubjectPosition(subject),
        draftScale,
        corner,
      ),
    };
    window.addEventListener("mousemove", handleWindowMouseMove);
    window.addEventListener("mouseup", handleWindowMouseUp);
  }

  async function startWindowDrag(event: MouseEvent): Promise<void> {
    if (event.button !== 0 || activeResizeSession) {
      return;
    }

    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }

    const card = root.querySelector<HTMLElement>(".pet-card");
    if (!card?.contains(target)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    finishScaleInputEditing({ commit: true });

    try {
      await getCurrentWindow().startDragging();
    } catch {
      // Browser fallback: the standalone editor is still usable without native dragging.
    }
  }

  function handlePointerSessionStart(): void {
    if (pointerReleaseTimeoutId !== null) {
      window.clearTimeout(pointerReleaseTimeoutId);
      pointerReleaseTimeoutId = null;
    }

    isPointerSessionActive = true;
    void setEditorInteractive(true);
  }

  function handlePointerSessionEnd(): void {
    if (!isPointerSessionActive) {
      return;
    }

    if (pointerReleaseTimeoutId !== null) {
      window.clearTimeout(pointerReleaseTimeoutId);
    }

    pointerReleaseTimeoutId = window.setTimeout(() => {
      pointerReleaseTimeoutId = null;
      isPointerSessionActive = false;
      void syncEditorInteractivityFromCursor();
    }, RESIZE_EDITOR_POINTER_RELEASE_GRACE_MS);
  }

  function handleWindowBlur(): void {
    handlePointerSessionEnd();
    void setEditorInteractive(false);
  }

  function handleWindowCursorMove(): void {
    if (activeResizeSession || isPointerSessionActive) {
      return;
    }

    void syncEditorInteractivityFromCursor();
  }

  function render(payload: PetResizeEditorInitPayload): void {
    activePayload = payload;
    draftScale = clampPetScale(payload.petScale, {
      max: resolveEffectiveScaleMax(payload),
    });
    activeResizeSession = null;
    isScaleInputEditing = false;
    root.innerHTML = `
			<div class="pet-resize-editor-root" data-resize-editor-mode="${interactionMode}">
				<div class="pet-resize-editor-subject" data-resize-editor-subject>
					${renderPetSubjectStage({
            visualSnapshot: payload.visualSnapshot,
            petScale: draftScale,
            label: "Desktop pet resize preview",
          })}
					<div class="pet-resize-overlay">
						<div class="pet-visual-frame" aria-hidden="true">
							${resizeCorners
                .map(
                  (corner) =>
                    `<button class="pet-resize-handle" type="button" aria-label="调整桌宠大小" data-resize-corner="${corner}"${interactionMode === "slider" ? " hidden" : ""}></button>`,
                )
                .join("")}
						</div>
						${
              interactionMode === "corner-handles"
                ? `
							<div class="pet-resize-actions">
								<div class="pet-resize-scale-label" data-resize-scale-label title="双击输入目标大小"><span class="pet-resize-scale-label__value" data-resize-scale-label-value role="textbox" aria-label="目标大小百分比" contenteditable="false"></span></div>
								<button class="pet-resize-action" type="button" data-resize-editor-action="apply">保存</button>
								<button class="pet-resize-action" type="button" data-resize-editor-action="cancel">取消</button>
							</div>
						`
                : ""
            }
					</div>
				</div>
				${
          interactionMode === "slider"
            ? `
					<div class="pet-resize-editor-controls" data-resize-editor-controls>
						<input class="pet-resize-editor-slider" type="range" min="50" max="100" step="1" data-resize-editor-slider />
						<div class="pet-resize-editor-toolbar" data-resize-editor-toolbar>
							<div class="pet-resize-scale-label" data-resize-scale-label title="双击输入目标大小"><span class="pet-resize-scale-label__value" data-resize-scale-label-value role="textbox" aria-label="目标大小百分比" contenteditable="false"></span></div>
							<button class="pet-resize-action" type="button" data-resize-editor-action="apply">保存</button>
							<button class="pet-resize-action" type="button" data-resize-editor-action="cancel">取消</button>
						</div>
					</div>
				`
            : ""
        }
				${
          debugMode === "layout"
            ? `
					<div class="pet-resize-editor-debug-boundary" aria-hidden="true"></div>
					<div class="pet-resize-editor-debug-box pet-resize-editor-debug-box--subject" data-resize-debug-box="subject" hidden></div>
					<div class="pet-resize-editor-debug-box pet-resize-editor-debug-box--visual" data-resize-debug-box="visual" hidden></div>
					<div class="pet-resize-editor-debug-box pet-resize-editor-debug-box--controls" data-resize-debug-box="controls" hidden></div>
					<pre class="pet-resize-editor-debug-panel" data-resize-debug-panel aria-live="off"></pre>
				`
            : ""
        }
			</div>
		`;
    root
      .querySelector<HTMLElement>("[data-resize-editor-action='apply']")
      ?.addEventListener("click", () => {
        if (!activePayload || hasSentTerminalEvent) {
          return;
        }
        hasSentTerminalEvent = true;
        const handoffId = activePayload.handoffId;
        void resolvePreviewBottomCenterPhysicalPx()
          .then((previewBottomCenterPhysicalPx) =>
            emit(PET_RESIZE_EDITOR_APPLY_EVENT, {
              handoffId,
              petScale: draftScale,
              ...(previewBottomCenterPhysicalPx
                ? { previewBottomCenterPhysicalPx }
                : {}),
            } satisfies PetResizeEditorApplyPayload),
          )
          .finally(closeEditorWindow);
      });
    root
      .querySelector<HTMLElement>("[data-resize-editor-action='cancel']")
      ?.addEventListener("click", cancelEditor);
    root
      .querySelector<HTMLElement>("[data-resize-scale-label]")
      ?.addEventListener("dblclick", startScaleInputEditing);
    root
      .querySelector<HTMLElement>("[data-resize-scale-label-value]")
      ?.addEventListener("keydown", handleScaleInputKeyDown);
    root
      .querySelector<HTMLElement>("[data-resize-scale-label-value]")
      ?.addEventListener("blur", () => {
        finishScaleInputEditing({ commit: true });
      });
    root
      .querySelector<HTMLInputElement>("[data-resize-editor-slider]")
      ?.addEventListener("input", (event) => {
        if (
          !activePayload ||
          !(event.currentTarget instanceof HTMLInputElement)
        ) {
          return;
        }
        finishScaleInputEditing({ commit: true });
        draftScale = resolveScaleFromPercentage(
          Number(event.currentTarget.value),
          resolveEffectiveScaleMax(activePayload),
        );
        syncScaleUi();
        void syncEditorInteractivityFromCursor();
      });
    if (interactionMode === "corner-handles") {
      root
        .querySelectorAll<HTMLElement>("[data-resize-corner]")
        .forEach((handle) => {
          handle.addEventListener("mousedown", (event) => {
            const corner = handle.dataset.resizeCorner as
              | ResizeCorner
              | undefined;
            if (corner) {
              startResizeDrag(corner, event);
            }
          });
        });
    }
    root
      .querySelector<HTMLElement>(".pet-card")
      ?.addEventListener("mousedown", (event) => {
        void startWindowDrag(event);
      });
    syncScaleUi();
    syncResizeLayoutDebug(payload);
    recordResizeEditorGeometryDiagnostic(payload);
    void syncEditorInteractivityFromCursor();
    requestAnimationFrame(() => {
      syncScaleUi();
      syncResizeLayoutDebug(payload);
      emitReady("preview", payload.handoffId);
    });
  }

  window.addEventListener("mousedown", handlePointerSessionStart, true);
  window.addEventListener("mouseup", handlePointerSessionEnd, true);
  window.addEventListener("blur", handleWindowBlur);
  window.addEventListener("mousemove", handleWindowCursorMove, true);
  window.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    cancelEditor();
  });
  window.addEventListener("resize", () => {
    if (activePayload) {
      syncScaleUi();
      syncResizeLayoutDebug(activePayload);
    }
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEditor();
    }
  });
  window.addEventListener("beforeunload", () => {
    if (hasSentTerminalEvent) {
      return;
    }
    hasSentTerminalEvent = true;
    void emit(PET_RESIZE_EDITOR_CLOSED_EVENT, {
      handoffId: activePayload?.handoffId,
    });
  });

  await listen<PetResizeEditorInitPayload>(
    PET_RESIZE_EDITOR_INIT_EVENT,
    (event) => {
      render(event.payload);
    },
  );
  root.innerHTML = '<div class="pet-resize-editor-root"></div>';
  if (isTauriRuntime()) {
    window.setInterval(() => {
      void syncEditorInteractivityFromCursor();
    }, RESIZE_EDITOR_CURSOR_POLL_INTERVAL_MS);
    void syncEditorInteractivityFromCursor();
  }
  emitReady("boot");
}
