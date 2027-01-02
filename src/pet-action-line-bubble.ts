import { locatePetSpeechPortrait } from "./asset-store/pet-speech-portrait";
import { samplePetPortrait } from "./asset-store/suite-avatar-image";
import type { PetActionLineBubblePlacement } from "./suite/pet-action-lines";

interface Size { width: number; height: number }
interface Rect extends Size { left: number; top: number }
interface Point { x: number; y: number }

export interface PetActionBubbleLayout {
  body: Rect;
  tip: Point;
  tailVisible: boolean;
  /** Local to the full body. The native window can move without changing the contour. */
  root: Point;
  radius: number;
}

export const SPEECH_TAIL_GAP = 18;
export const SPEECH_FIRST_LINE_OFFSET = 30;
const RADIUS = 18;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

/** The usual right-hand opening on an unobstructed desktop. This is a draft
 * starting point only. Never sample an already positioned cue. */
export function initialPetActionBubblePlacement(
  canvas: HTMLCanvasElement, frame: Rect, size: Size,
): PetActionLineBubblePlacement {
  let portrait;
  try {
    portrait = locatePetSpeechPortrait(samplePetPortrait(canvas));
  } catch {
    // A displayed frame can still be unreadable across asset origins.
  }
  const tip = { x: portrait?.right ?? 0.75, y: portrait?.y ?? 0.35 };
  return {
    tip,
    center: {
      x: clamp(tip.x + (SPEECH_TAIL_GAP + size.width / 2) / frame.width, -1, 2),
      y: clamp(tip.y + (size.height / 2 - SPEECH_FIRST_LINE_OFFSET) / frame.height, -1, 2),
    },
  };
}

/** Project from the already aligned canvas, including its transparent margins.
 * Workspace correction is deliberately absent from the author's preview. */
export function layoutPetActionBubble(
  frame: Rect, placement: PetActionLineBubblePlacement, size: Size, work?: Rect,
): PetActionBubbleLayout {
  const { width, height } = size;
  const body = {
    left: frame.left + placement.center.x * frame.width - width / 2,
    top: frame.top + placement.center.y * frame.height - height / 2,
    width, height,
  };
  const tip = {
    x: frame.left + placement.tip.x * frame.width,
    y: frame.top + placement.tip.y * frame.height,
  };
  if (work) {
    const right = work.left + work.width;
    const bottom = work.top + work.height;
    body.left = clamp(body.left, work.left, right - width);
    body.top = clamp(body.top, work.top, bottom - height);
    tip.x = clamp(tip.x, work.left, right);
    tip.y = clamp(tip.y, work.top, bottom);
  }

  const radius = Math.min(RADIUS, width / 2, height / 2);
  const dx = tip.x - body.left - width / 2;
  const dy = tip.y - body.top - height / 2;
  // A rounded rectangle is the set of points within radius of its inset
  // rectangle. Bisect the ray once per placement, including on the corner arcs.
  function inside(t: number) {
    const x = Math.max(0, Math.abs(dx) * t - width / 2 + radius);
    const y = Math.max(0, Math.abs(dy) * t - height / 2 + radius);
    return x * x + y * y <= radius * radius;
  }
  const tailVisible = radius > 0 && !inside(1);
  let start = 0;
  let end = 1;
  if (tailVisible) {
    for (let step = 0; step < 24; step++) {
      const mid = (start + end) / 2;
      if (inside(mid)) start = mid;
      else end = mid;
    }
  }
  const root = { x: width / 2 + dx * start, y: height / 2 + dy * start };
  return { body, tip, root, radius, tailVisible };
}

/** Keep the rounded corners fixed-size as the text box grows. A tail on a
 * straight edge divides just that edge, a corner attachment stays on its arc. */
function attachment(value: number, length: number, radius: number): string {
  const fraction = length > 2 * radius ? clamp((value - radius) / (length - 2 * radius), 0, 1) : 0.5;
  return `calc(${fraction * 100}% + ${value - length * fraction}px)`;
}

function tailPath({ body, root, radius }: PetActionBubbleLayout, dx: number, dy: number) {
  // Perpendicular to the contour normal, including when the ray meets a
  // rounded corner. Both ends tuck under the fill to avoid a hairline seam.
  const nx = (root.x - clamp(root.x, radius, body.width - radius)) / radius;
  const ny = (root.y - clamp(root.y, radius, body.height - radius)) / radius;
  const point = (along: number, across: number) =>
    `${along * nx - across * ny} ${along * ny + across * nx}`;
  return `M ${point(-4, -11)} Q ${point(3, -4)} ${dx} ${dy} Q ${point(6, 7)} ${point(-4, 11)} Z`;
}

function readBubbleSize(probe: HTMLElement): Size {
  // WebKit can round offsetWidth down enough to wrap the last ellipsis.
  const { width, height } = probe.getBoundingClientRect();
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

/** Find the smallest width that preserves the line count without clipping. */
export function measureCompactSpeechBubble(probe: HTMLElement, ink: HTMLElement, hint?: HTMLElement): Size {
  const { width, height } = readBubbleSize(probe);
  let low = 1;
  let high = width;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    probe.style.width = mid + "px";
    const fits = probe.offsetHeight <= height && ink.scrollWidth <= ink.clientWidth
      && (!hint || hint.scrollWidth <= hint.clientWidth);
    if (fits) high = mid;
    else low = mid + 1;
  }
  return { width: high, height };
}

/** The passive desktop line and authoring preview share exactly the same
 * typography and measuring surface, independent of any preview transforms. */
export function createPetActionLineBubble(doc: Document, text: string, announce = true) {
  const element = doc.createElement("div");
  element.className = "pet-reply-bubble-host pet-speech-bubble";
  element.dataset.petActionLine = "";
  element.dataset.petSpeech = "waiting";
  if (announce) {
    element.setAttribute("role", "status");
    element.setAttribute("aria-atomic", "true");
  }
  const content = doc.createElement("div");
  content.className = "pet-reply-bubble__open";
  content.setAttribute("aria-hidden", "true");
  const ink = doc.createElement("span");
  ink.className = "pet-reply-bubble__text";
  let tail: SVGSVGElement | undefined;
  content.append(ink);
  element.append(content);

  function measure(limit?: number, { compact = false }: { compact?: boolean } = {}): Size {
    const probe = doc.createElement("div");
    probe.className = element.className;
    if (element.lang) probe.lang = element.lang;
    probe.dataset.petSpeech = "waiting";
    probe.setAttribute("aria-hidden", "true");
    probe.inert = true;
    probe.style.visibility = "hidden";
    if (limit !== undefined) probe.style.setProperty("--pet-reply-max-width", Math.floor(limit) + "px");
    probe.append(content.cloneNode(true));
    const sample = probe.querySelector<HTMLElement>(".pet-reply-bubble__text")!;
    sample.textContent = text;
    doc.body.append(probe);
    try {
      return compact ? measureCompactSpeechBubble(probe, sample) : readBubbleSize(probe);
    } finally {
      probe.remove();
    }
  }

  function place(layout: PetActionBubbleLayout) {
    const { body, tip, root, radius, tailVisible } = layout;
    const { style } = element;
    element.dataset.petDirectedBubble = "";
    style.setProperty("--pet-reply-max-width", body.width + "px");
    style.left = body.left + root.x + "px";
    style.top = body.top + root.y + "px";
    style.setProperty("--pet-line-root-x", attachment(root.x, body.width, radius));
    style.setProperty("--pet-line-root-y", attachment(root.y, body.height, radius));
    const dx = tip.x - body.left - root.x;
    const dy = tip.y - body.top - root.y;
    style.transformOrigin = tailVisible ? dx + "px " + dy + "px" : "0 0";
    if (!tailVisible) {
      tail?.remove();
      return;
    }
    if (!tail) {
      tail = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      tail.setAttribute("aria-hidden", "true");
      tail.append(doc.createElementNS(tail.namespaceURI, "path"));
    }
    tail.firstElementChild!.setAttribute("d", tailPath(layout, dx, dy));
    if (!tail.parentElement) element.prepend(tail);
  }

  function show(prefix: string) {
    if (ink.textContent !== prefix) ink.textContent = prefix;
    if (element.dataset.petSpeech === "waiting") {
      element.dataset.petSpeech = "speaking";
      if (announce) element.setAttribute("aria-label", text);
    }
  }

  return { element, measure, place, show };
}
